package engine

import (
	"context"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/kear07/ghost-server/internal/provider"
	"github.com/kear07/ghost-server/internal/session"
)

// SessionSummarizer generates automatic summaries of completed sessions
// and saves them as persistent memories for cross-session continuity.
type SessionSummarizer struct {
	store      session.Store
	saveMemory func(m *session.Memory) error

	// minMessages is the minimum message count for a session to be summarized.
	minMessages int
}

// NewSessionSummarizer creates a summarizer with default settings.
func NewSessionSummarizer(store session.Store, saveFn func(*session.Memory) error) *SessionSummarizer {
	return &SessionSummarizer{
		store:       store,
		saveMemory:  saveFn,
		minMessages: 10,
	}
}

const sessionSummaryPrompt = `Analyze the conversation below and produce a concise summary in 2-4 sentences.
Focus on:
1. What was accomplished (features built, bugs fixed, decisions made)
2. Key technical decisions and their rationale
3. Any unfinished work or pending items

Do NOT include greetings, filler, or obvious context. Be specific — mention file names, tools, and concrete outcomes.
Write the summary as a single paragraph, in the same language the conversation used.

Conversation:
%s`

// SummarizeIfNeeded checks the most recent completed session and summarizes it
// if it meets the threshold. Called at the start of a new prompt to summarize
// the previous session. Returns true if a summary was generated.
func (s *SessionSummarizer) SummarizeIfNeeded(ctx context.Context, currentSessionID string, prov provider.Provider, modelID string) bool {
	// Get recent sessions to find the previous one
	sessions, err := s.store.ListSessions()
	if err != nil {
		slog.Debug("summarizer: failed to list sessions", "err", err)
		return false
	}

	// Find the most recent session that isn't the current one and isn't a sub-agent
	var prevSession *session.Session
	for _, sess := range sessions {
		if sess.ID != currentSessionID && sess.ParentID == "" {
			prevSession = sess
			break // sessions are ordered by most recent
		}
	}
	if prevSession == nil {
		return false
	}

	// Check if already summarized
	existing, _ := s.store.SearchMemories("session-summary:"+prevSession.ID, "summary", 1)
	if len(existing) > 0 {
		return false
	}

	// Check message count
	msgCount, err := s.store.CountMessages(prevSession.ID)
	if err != nil || msgCount < s.minMessages {
		return false
	}

	// Only summarize sessions from the last 24h
	if time.Since(prevSession.UpdatedAt) > 24*time.Hour {
		return false
	}

	// Get messages and their text parts
	messages, err := s.store.GetMessages(prevSession.ID)
	if err != nil {
		slog.Debug("summarizer: failed to get messages", "err", err)
		return false
	}

	// Collect message IDs for batch part fetch
	msgIDs := make([]string, len(messages))
	for i, m := range messages {
		msgIDs[i] = m.ID
	}
	parts, err := s.store.GetPartsForMessages(msgIDs)
	if err != nil {
		slog.Debug("summarizer: failed to get parts", "err", err)
		return false
	}

	// Group parts by message ID
	partsByMsg := make(map[string][]*session.Part)
	for _, p := range parts {
		partsByMsg[p.MessageID] = append(partsByMsg[p.MessageID], p)
	}

	// Build conversation text
	convText := buildConversationText(messages, partsByMsg, 8000)
	if len(convText) < 100 {
		return false // too little content
	}

	// Call LLM for summary
	summary, err := generateSummary(ctx, prov, modelID, convText)
	if err != nil {
		slog.Warn("summarizer: failed to generate summary", "err", err, "sessionID", prevSession.ID)
		return false
	}

	// Save as memory
	m := &session.Memory{
		ID:        fmt.Sprintf("sum_%d", time.Now().UnixNano()),
		Type:      "summary",
		Content:   summary,
		Tags:      fmt.Sprintf("session-summary:%s,%s", prevSession.ID, inferProjectTag(prevSession.Title)),
		SessionID: prevSession.ID,
		CreatedAt: time.Now().UTC(),
	}

	if err := s.saveMemory(m); err != nil {
		slog.Warn("summarizer: failed to save summary", "err", err)
		return false
	}

	slog.Info("session summarized",
		"sessionID", prevSession.ID,
		"messages", msgCount,
		"summaryLen", len(summary),
	)
	return true
}

func generateSummary(ctx context.Context, prov provider.Provider, modelID, convText string) (string, error) {
	prompt := fmt.Sprintf(sessionSummaryPrompt, convText)

	stream, err := prov.Complete(ctx, provider.CompletionRequest{
		Model: modelID,
		Messages: []provider.Message{
			{Role: "user", Content: prompt},
		},
	})
	if err != nil {
		return "", fmt.Errorf("summarizer LLM call: %w", err)
	}

	var sb strings.Builder
	var lastErr error
	for ev := range stream.Events {
		switch ev.Type {
		case provider.EventTextDelta:
			sb.WriteString(ev.Text)
		case provider.EventError:
			lastErr = ev.Error
		}
	}
	if lastErr != nil {
		return "", lastErr
	}

	result := strings.TrimSpace(sb.String())
	if result == "" {
		return "", fmt.Errorf("empty summary")
	}
	return result, nil
}

// buildConversationText creates a readable transcript from messages+parts.
func buildConversationText(messages []*session.Message, partsByMsg map[string][]*session.Part, maxChars int) string {
	var sb strings.Builder

	for _, msg := range messages {
		if msg.Role == "system" || msg.Agent == "compaction" {
			continue
		}

		prefix := "User"
		if msg.Role == "assistant" {
			prefix = "AI"
		}

		msgParts := partsByMsg[msg.ID]
		for _, p := range msgParts {
			if p.Type != "text" || strings.TrimSpace(p.Text) == "" {
				continue
			}

			text := p.Text
			// Truncate individual parts that are too long
			if len(text) > 500 {
				text = text[:500] + "..."
			}

			fmt.Fprintf(&sb, "[%s]: %s\n", prefix, text)

			if sb.Len() > maxChars {
				sb.WriteString("... (truncated)\n")
				return sb.String()
			}
		}
	}

	return sb.String()
}

// inferProjectTag extracts a project-relevant tag from the session title.
func inferProjectTag(title string) string {
	if title == "" {
		return "general"
	}
	words := strings.Fields(strings.ToLower(title))
	if len(words) > 3 {
		words = words[:3]
	}
	return strings.Join(words, "-")
}

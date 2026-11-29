package engine

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/kear07/ghost-server/internal/provider"
	"github.com/kear07/ghost-server/internal/session"
)

// PreferenceLearner passively observes user conversations and auto-detects
// behavioral preferences (e.g. "don't use emojis", "reply in Portuguese",
// "prefer concise answers"). Detected preferences are saved to the store
// and injected into future system prompts.
type PreferenceLearner struct {
	store PreferenceStore

	// messageThreshold is the minimum number of user messages in a session
	// before attempting preference extraction.
	messageThreshold int
}

// PreferenceStore defines the persistence methods for learned preferences.
type PreferenceStore interface {
	SavePreference(p *session.LearnedPreference) error
	ListPreferences() ([]*session.LearnedPreference, error)
	DismissPreference(id string) error
	FindPreferenceByKey(key string) (*session.LearnedPreference, error)
}

// NewPreferenceLearner creates a learner with sensible defaults.
func NewPreferenceLearner(store PreferenceStore) *PreferenceLearner {
	return &PreferenceLearner{
		store:            store,
		messageThreshold: 6,
	}
}

const preferenceExtractionPrompt = `You are analyzing a conversation to detect USER PREFERENCES and BEHAVIORAL RULES.

Look for patterns where the user:
1. Explicitly states a preference ("don't use emojis", "always reply in Portuguese")
2. Corrects the assistant multiple times about the same thing (repeated corrections = strong preference)
3. Expresses frustration about a behavior ("I already told you...", "stop doing X")
4. States how they like things done ("I prefer...", "always...", "never...")

For each preference found, output a JSON array of objects with:
- "key": short snake_case identifier (e.g. "no_emojis", "language_pt_br", "concise_answers")
- "value": human-readable description of the preference
- "category": one of "communication", "code_style", "workflow", "behavior"  
- "confidence": 1-100 (100 = explicitly stated, 50 = inferred from corrections, 30 = weak signal)
- "evidence": the quote or pattern that led to this detection

If NO preferences are detected, output an empty array: []

IMPORTANT:
- Only extract REAL preferences. Do not invent or assume.
- Ignore preferences about the current task (e.g. "make the button blue") — only extract GENERAL preferences about how the user wants to be treated across all conversations.
- Be conservative. When in doubt, don't include it.

Conversation (last messages):
%s

Output ONLY the JSON array, no explanation:`

// LearnFromSession analyzes recent messages in the current session and
// extracts any user preferences expressed. Called asynchronously after
// the agent completes a response.
func (pl *PreferenceLearner) LearnFromSession(ctx context.Context, sessionID string, fullStore session.Store, prov provider.Provider, modelID string) {
	// Count user messages in this session
	messages, err := fullStore.GetMessages(sessionID)
	if err != nil {
		return
	}

	userMsgCount := 0
	for _, m := range messages {
		if m.Role == "user" {
			userMsgCount++
		}
	}

	// Only analyze after enough conversation
	if userMsgCount < pl.messageThreshold {
		return
	}

	// Only run every 5th user message to avoid excessive LLM calls
	if userMsgCount%5 != 0 {
		return
	}

	// Build conversation text from recent messages
	msgIDs := make([]string, len(messages))
	for i, m := range messages {
		msgIDs[i] = m.ID
	}
	parts, err := fullStore.GetPartsForMessages(msgIDs)
	if err != nil {
		return
	}
	partsByMsg := make(map[string][]*session.Part)
	for _, p := range parts {
		partsByMsg[p.MessageID] = append(partsByMsg[p.MessageID], p)
	}

	// Take last ~20 messages for analysis
	convText := buildRecentConversation(messages, partsByMsg, 20, 6000)
	if len(convText) < 50 {
		return
	}

	// Call LLM to extract preferences
	extracted, err := extractPreferences(ctx, prov, modelID, convText)
	if err != nil {
		slog.Debug("preference learner: extraction failed", "err", err)
		return
	}

	if len(extracted) == 0 {
		return
	}

	// Save/update each extracted preference
	saved := 0
	for _, ep := range extracted {
		if ep.Key == "" || ep.Value == "" || ep.Confidence < 30 {
			continue
		}

		// Check if preference already exists
		existing, _ := pl.store.FindPreferenceByKey(ep.Key)
		if existing != nil {
			// Boost confidence if re-detected
			if ep.Confidence > existing.Confidence {
				existing.Confidence = ep.Confidence
				existing.Evidence = ep.Evidence
				existing.UpdatedAt = time.Now().UTC()
				_ = pl.store.SavePreference(existing)
			}
			continue
		}

		// New preference
		pref := &session.LearnedPreference{
			ID:         fmt.Sprintf("pref_%d", time.Now().UnixNano()),
			Key:        ep.Key,
			Value:      ep.Value,
			Category:   ep.Category,
			Confidence: ep.Confidence,
			Source:      "auto",
			Evidence:    ep.Evidence,
			SessionID:  sessionID,
			CreatedAt:  time.Now().UTC(),
			UpdatedAt:  time.Now().UTC(),
		}
		if err := pl.store.SavePreference(pref); err != nil {
			slog.Debug("preference learner: save failed", "key", ep.Key, "err", err)
			continue
		}
		saved++
	}

	if saved > 0 {
		slog.Info("preferences learned", "count", saved, "sessionID", sessionID)
	}
}

type extractedPref struct {
	Key        string `json:"key"`
	Value      string `json:"value"`
	Category   string `json:"category"`
	Confidence int    `json:"confidence"`
	Evidence   string `json:"evidence"`
}

func extractPreferences(ctx context.Context, prov provider.Provider, modelID, convText string) ([]extractedPref, error) {
	prompt := fmt.Sprintf(preferenceExtractionPrompt, convText)

	stream, err := prov.Complete(ctx, provider.CompletionRequest{
		Model: modelID,
		Messages: []provider.Message{
			{Role: "user", Content: prompt},
		},
	})
	if err != nil {
		return nil, fmt.Errorf("preference extraction LLM call: %w", err)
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
		return nil, lastErr
	}

	raw := strings.TrimSpace(sb.String())
	if raw == "" || raw == "[]" {
		return nil, nil
	}

	// Strip markdown fences if present
	raw = strings.TrimPrefix(raw, "```json")
	raw = strings.TrimPrefix(raw, "```")
	raw = strings.TrimSuffix(raw, "```")
	raw = strings.TrimSpace(raw)

	var prefs []extractedPref
	if err := json.Unmarshal([]byte(raw), &prefs); err != nil {
		return nil, fmt.Errorf("parse preferences: %w (raw: %.200s)", err, raw)
	}
	return prefs, nil
}

// buildRecentConversation takes the last N messages and formats them.
func buildRecentConversation(messages []*session.Message, partsByMsg map[string][]*session.Part, lastN, maxChars int) string {
	// Take last N messages
	start := 0
	if len(messages) > lastN {
		start = len(messages) - lastN
	}
	recent := messages[start:]

	var sb strings.Builder
	for _, msg := range recent {
		if msg.Role == "system" {
			continue
		}
		prefix := "User"
		if msg.Role == "assistant" {
			prefix = "AI"
		}
		for _, p := range partsByMsg[msg.ID] {
			if p.Type != "text" || strings.TrimSpace(p.Text) == "" {
				continue
			}
			text := p.Text
			if len(text) > 400 {
				text = text[:400] + "..."
			}
			fmt.Fprintf(&sb, "[%s]: %s\n", prefix, text)
			if sb.Len() > maxChars {
				return sb.String()
			}
		}
	}
	return sb.String()
}

// FormatPreferencesForPrompt loads active preferences and formats them
// for system prompt injection.
func (pl *PreferenceLearner) FormatPreferencesForPrompt() string {
	prefs, err := pl.store.ListPreferences()
	if err != nil || len(prefs) == 0 {
		return ""
	}

	var sb strings.Builder
	sb.WriteString("\n<learned-preferences>\n")
	sb.WriteString("These preferences were automatically learned from your conversations with this user. Follow them unless explicitly overridden.\n\n")

	for _, p := range prefs {
		fmt.Fprintf(&sb, "- [%s] %s (confidence: %d%%)\n", p.Category, p.Value, p.Confidence)
	}

	sb.WriteString("</learned-preferences>\n")
	return sb.String()
}

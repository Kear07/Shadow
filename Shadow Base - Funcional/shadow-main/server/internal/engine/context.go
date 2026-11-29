package engine

import (
	"context"
	"encoding/base64"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/kear07/ghost-server/internal/api"
	"github.com/kear07/ghost-server/internal/flags"
	"github.com/kear07/ghost-server/internal/imageutil"
	"github.com/kear07/ghost-server/internal/provider"
	"github.com/kear07/ghost-server/internal/session"
)

const (
	// defaultContextLimit is the default context window size (in tokens) when
	// not specified by the model. Conservative estimate for Copilot models.
	defaultContextLimit = 128_000

	// compactionThreshold is the fraction of the context window that triggers
	// compaction. At 90%, we allow much more context to be used before
	// compacting. Previous 80% value was too aggressive — combined with the
	// conservative charsPerToken estimate, it caused premature compaction
	// and context loss within the same interaction. (NITRO-198)
	compactionThreshold = 0.90

	// charsPerToken is a rough estimation ratio. Modern tokenizers (GPT-4,
	// Claude) average ~3.5-4.0 chars/token for mixed code/text. Using 4
	// for a balanced estimate — the previous value of 3 systematically
	// overestimated token counts by ~25%, causing premature compaction. (NITRO-198)
	charsPerToken = 4

	// minTruncationTokens is the minimum remaining token budget to bother
	// truncating an oversized boundary message. Below this threshold the
	// message is omitted entirely (too little room for meaningful content).
	minTruncationTokens = 500

	// compactionMaxTokens is the max tokens we send to the compaction LLM.
	// This must be well under the context limit to avoid 413 Payload Too Large.
	// We use ~62.5% of the default context (128k) to leave room for the system prompt,
	// output, and safety margin.
	compactionMaxTokens = 80_000

	// compactionToolResultLimit is the max chars for tool results during compaction.
	compactionToolResultLimit = 2000

	// recentMessagesToPreserve is the max number of recent messages to keep
	// verbatim after compaction. These messages are appended after the summary
	// so the agent retains immediate context and doesn't lose what it was doing. (NITRO-198)
	recentMessagesToPreserve = 6

	// recentTokenBudgetFraction is the fraction of the context limit reserved
	// for recent messages after compaction. If the recent messages exceed this
	// budget, they are trimmed (newest first kept, oldest dropped) until they
	// fit. This prevents a single huge tool result from blowing up the
	// compacted context and causing an immediate re-compaction or API error.
	recentTokenBudgetFraction = 0.30

	// Legacy values (compaction v1) — used when FlagIsEnableCompactionV2 is OFF.
	legacyCompactionThreshold = 0.80
)

// CompactionFlagReader is the interface used by ContextManager to check
// whether compaction v2 is enabled. Satisfied by flags.Manager.
// When nil, compaction v2 is assumed enabled (dev/test mode).
type CompactionFlagReader interface {
	IsEnabled(name flags.FlagName) bool
}

// CompactionStore is the minimal persistence interface needed by
// ContextManager. Satisfied by session.Store. Tests can provide a
// lightweight in-memory stub instead of spinning up SQLite.
type CompactionStore interface {
	GetMessages(sessionID string) ([]*session.Message, error)
	UpdateMessage(m *session.Message) error
	AddMessage(m *session.Message) error
	AddPart(p *session.Part) error
}

// ContextManager tracks token usage and triggers compaction when needed.
type ContextManager struct {
	hub                api.Broadcaster
	store              CompactionStore
	compactionPrompt   string // legacy prompt (v1)
	compactionPromptV2 string // v2 prompt with Original request field
	flagReader         CompactionFlagReader
	threshold          float64 // configurable compaction threshold (0.0-1.0)
	recentMessages     int     // configurable number of recent messages to preserve

	// Fallback provider/model used when compaction returns empty (refusal).
	// Configured via SetCompactionFallback. When unset, behaves as before:
	// empty summary → returns error to caller.
	fallbackProvider provider.Provider
	fallbackModelID  string
}

// NewContextManager creates a new ContextManager.
func NewContextManager(hub api.Broadcaster, store CompactionStore, compactionPrompt string, compactionPromptV2 string) *ContextManager {
	return &ContextManager{
		hub:                hub,
		store:              store,
		compactionPrompt:   compactionPrompt,
		compactionPromptV2: compactionPromptV2,
		threshold:          compactionThreshold,
		recentMessages:     recentMessagesToPreserve,
	}
}

// SetThreshold overrides the compaction threshold from config.
func (cm *ContextManager) SetThreshold(t float64) {
	if t > 0 && t <= 1.0 {
		cm.threshold = t
	}
}

// SetRecentMessages overrides the number of recent messages to preserve.
func (cm *ContextManager) SetRecentMessages(n int) {
	if n > 0 {
		cm.recentMessages = n
	}
}

// SetFlagReader configures the feature flag reader for compaction v2 gating.
func (cm *ContextManager) SetFlagReader(fr CompactionFlagReader) {
	cm.flagReader = fr
}

// SetCompactionFallback configures a fallback (provider, model) used when the
// primary compaction call returns an empty summary (typically caused by a
// safety classifier refusing to summarize sensitive content). The fallback is
// invoked exactly once per Compact call.
func (cm *ContextManager) SetCompactionFallback(p provider.Provider, modelID string) {
	cm.fallbackProvider = p
	cm.fallbackModelID = modelID
}

// UpdatePrompt replaces the compaction prompt at runtime.
func (cm *ContextManager) UpdatePrompt(prompt string) {
	cm.compactionPrompt = prompt
}

// isV2Enabled returns true when compaction v2 improvements are active.
// Defaults to true when no flag reader is configured (dev/test mode).
func (cm *ContextManager) isV2Enabled() bool {
	if cm.flagReader == nil {
		return true
	}
	return cm.flagReader.IsEnabled(flags.FlagIsEnableCompactionV2)
}

// EffectiveThreshold returns the compaction threshold based on config and flag state.
func (cm *ContextManager) EffectiveThreshold() float64 {
	if cm.isV2Enabled() {
		return cm.threshold
	}
	return legacyCompactionThreshold
}



// EstimateTokens returns a rough token count for a list of messages.
func EstimateTokens(messages []provider.Message) int {
	total := 0
	for _, m := range messages {
		// Content (plain text field)
		total += len(m.Content) / charsPerToken
		// ContentParts (multipart messages with text/images)
		for _, p := range m.ContentParts {
			if p.Text != "" {
				total += len(p.Text) / charsPerToken
			}
			if p.ImageURL != nil && p.ImageURL.URL != "" {
				// Try to get real dimensions from the data URI header for
				// accurate token estimation. After eager compression, images
				// are ≤2048px so cost is bounded.
				url := p.ImageURL.URL
				if strings.HasPrefix(url, "data:") {
					if _, b64data := imageutil.ParseDataURIForCompression(url); b64data != "" {
						// Decode only enough to read the image header.
						// 64KB base64 ≈ 48KB raw, more than enough for any header.
						prefix := b64data
						if len(prefix) > 65536 {
							prefix = prefix[:65536]
						}
						// Ensure prefix length is a multiple of 4 so base64
						// decoding doesn't fail on a truncated quantum.
						if rem := len(prefix) % 4; rem != 0 {
							prefix = prefix[:len(prefix)-rem]
						}
						if len(prefix) > 0 {
							if raw, err := base64.StdEncoding.DecodeString(prefix); err == nil {
								if w, h, err := imageutil.ImageConfigDimensions(raw); err == nil {
									total += imageutil.EstimateImageTokens(w, h)
									continue
								}
							}
						}
					}
				}
				// Fallback: fixed estimate for regular URLs or unparseable data URIs.
				total += 765
			}
		}
		// Role overhead
		total += 4
		// Tool calls
		for _, tc := range m.ToolCalls {
			total += len(tc.Function.Name) / charsPerToken
			total += len(tc.Function.Arguments) / charsPerToken
			total += 10 // overhead per tool call
		}
		// Tool call ID
		if m.ToolCallID != "" {
			total += 4
		}
	}
	return total
}

// GetContextLimit returns the effective prompt token limit for a model.
// Prefers max_prompt_tokens (the actual API limit) over the full context window.
// Falls back to defaultContextLimit if the model doesn't specify one.
func GetContextLimit(models []provider.Model, modelID string) int {
	for _, m := range models {
		if m.ID == modelID && m.Limit != nil {
			if m.Limit.Prompt > 0 {
				return m.Limit.Prompt
			}
			if m.Limit.Context > 0 {
				return m.Limit.Context
			}
		}
	}
	return defaultContextLimit
}

// NeedsCompaction checks if the current message history exceeds the
// compaction threshold for the given context limit.
func (cm *ContextManager) NeedsCompaction(messages []provider.Message, contextLimit int) bool {
	estimated := EstimateTokens(messages)
	threshold := int(float64(contextLimit) * cm.EffectiveThreshold())
	return estimated > threshold
}

// Compact summarizes the conversation and replaces old messages with a summary.
// It calls the LLM with the compaction prompt, marks old messages as compacted,
// and inserts a summary message.
func (cm *ContextManager) Compact(
	ctx context.Context,
	prov provider.Provider,
	modelID string,
	sessionID string,
	directory string,
	messages []provider.Message,
) ([]provider.Message, error) {
	if cm.compactionPrompt == "" {
		return messages, fmt.Errorf("no compaction prompt configured")
	}

	// Select prompt based on flag.
	activePrompt := cm.compactionPrompt
	if cm.isV2Enabled() && cm.compactionPromptV2 != "" {
		activePrompt = cm.compactionPromptV2
	}

	slog.Info("compacting conversation", "sessionID", sessionID, "messageCount", len(messages), "estimatedTokens", EstimateTokens(messages), "v2", cm.isV2Enabled())

	// Build flattened messages for compaction (skip system prompt, flatten tools)
	flattenedMsgs := flattenMessagesForCompaction(messages)

	// Apply sliding window if messages are too large for compaction request
	flattenedMsgs, omittedCount := applyCompactionWindow(flattenedMsgs, compactionMaxTokens)

	// Build the compaction request
	compactionMessages := []provider.Message{
		{Role: roleSystem, Content: activePrompt},
	}

	// If we omitted messages, add a note about it
	if omittedCount > 0 {
		compactionMessages = append(compactionMessages, provider.Message{
			Role:    "user",
			Content: fmt.Sprintf("[Note: %d earlier messages were omitted due to size. Summarize only the messages shown below.]", omittedCount),
		})
		slog.Info("compaction: applied sliding window", "omittedMessages", omittedCount, "keptMessages", len(flattenedMsgs))
	}

	compactionMessages = append(compactionMessages, flattenedMsgs...)

	// Ask the LLM to summarize
	compactionMessages = append(compactionMessages, provider.Message{
		Role:    "user",
		Content: "Please summarize the conversation above following the format specified in your system prompt.",
	})

	slog.Info("compaction: sending request", "messageCount", len(compactionMessages), "estimatedTokens", EstimateTokens(compactionMessages))

	stream, err := prov.Complete(ctx, provider.CompletionRequest{
		Messages:   compactionMessages,
		Model:      modelID,
		IsSubAgent: true, // compaction is background work, low priority
		// No tools for compaction
	})
	if err != nil {
		return messages, fmt.Errorf("compaction LLM call failed: %w", err)
	}

	// Collect the summary text
	var summary string
	for event := range stream.Events {
		switch event.Type {
		case provider.EventTextDelta:
			summary += event.Text
		case provider.EventError:
			return messages, fmt.Errorf("compaction stream error: %w", event.Error)
		}
	}

	if summary == "" {
		// Primary model returned nothing — commonly a safety refusal silently
		// dropped to empty stream. Try the configured fallback model once.
		if cm.fallbackProvider != nil && cm.fallbackModelID != "" {
			slog.Warn("compaction: primary returned empty, trying fallback model",
				"sessionID", sessionID,
				"primaryModel", modelID,
				"fallbackModel", cm.fallbackModelID,
			)
			if cm.hub != nil {
				cm.hub.Broadcast(directory, api.SSEEvent{
					Type: "fallback.triggered",
					Properties: map[string]any{
						"sessionID": sessionID,
						"reason":    "compaction_empty",
						"modelID":   cm.fallbackModelID,
					},
				})
			}
			fbStream, fbErr := cm.fallbackProvider.Complete(ctx, provider.CompletionRequest{
				Messages:   compactionMessages,
				Model:      cm.fallbackModelID,
				IsSubAgent: true,
			})
			if fbErr == nil {
				var fbSummary strings.Builder
				for ev := range fbStream.Events {
					if ev.Type == provider.EventTextDelta {
						fbSummary.WriteString(ev.Text)
					}
				}
				summary = fbSummary.String()
				slog.Info("compaction: fallback produced summary",
					"sessionID", sessionID,
					"summaryLength", len(summary),
				)
			} else {
				slog.Error("compaction: fallback also failed", "err", fbErr)
			}
		}
		if summary == "" {
			return messages, fmt.Errorf("compaction produced empty summary")
		}
	}

	slog.Info("compaction complete", "sessionID", sessionID, "summaryLength", len(summary))

	// Mark all existing non-system messages as compacted in the store
	existingMsgs, err := cm.store.GetMessages(sessionID)
	if err != nil {
		slog.Error("failed to load messages for compaction marking", "err", err)
	} else {
		for _, m := range existingMsgs {
			if !m.IsSummary {
				m.IsSummary = true
				if err := cm.store.UpdateMessage(m); err != nil {
					slog.Error("failed to mark message as compacted", "messageID", m.ID, "err", err)
				}
			}
		}
	}

	// V2: anchor + recent messages preservation (gated by FlagIsEnableCompactionV2).
	// When OFF, only the raw LLM summary is persisted (legacy behavior).
	finalSummary := summary
	if cm.isV2Enabled() {
		anchorText := findAnchorUserMessage(messages)
		if anchorText != "" {
			if len(anchorText) > 500 {
				anchorText = anchorText[:500] + "..."
			}
			finalSummary = fmt.Sprintf("%s%s\n\n%s", anchorPrefix, anchorText, summary)
			slog.Info("compaction: prepended anchor to summary", "anchorLength", len(anchorText))
		}
	}

	// Persist the summary as a new user message.
	// IsSummary=false so it's visible to both buildMessages and the frontend.
	// Agent=roleCompaction identifies it as a compaction summary.
	summaryMsgID := uuid.New().String()
	summaryMsg := &session.Message{
		ID:        summaryMsgID,
		SessionID: sessionID,
		Role:      "user",
		IsSummary: false,
		Agent:     roleCompaction,
		CreatedAt: time.Now().UTC(),
	}
	if err := cm.store.AddMessage(summaryMsg); err != nil {
		slog.Error("failed to persist summary message", "err", err)
	}

	summaryPart := &session.Part{
		ID:        uuid.New().String(),
		MessageID: summaryMsgID,
		SessionID: sessionID,
		Type:      "text",
		Text:      finalSummary,
		Synthetic: true,
	}
	if err := cm.store.AddPart(summaryPart); err != nil {
		slog.Error("failed to persist summary part", "err", err)
	}

	// Build new message list: system prompt + summary (with anchor) + recent messages.
	originalSystemPrompt := ""
	if len(messages) > 0 && messages[0].Role == roleSystem {
		originalSystemPrompt = messages[0].Content
	}

	compactedMessages := []provider.Message{
		{Role: roleSystem, Content: originalSystemPrompt},
		{Role: "user", Content: finalSummary},
	}

	// V2: preserve recent messages after compaction (gated by flag).
	if cm.isV2Enabled() {
		recentCtxLimit := GetContextLimit(prov.Models(), modelID)
		recentBudget := int(float64(recentCtxLimit) * recentTokenBudgetFraction)
		recentMsgs := findRecentMessages(messages, cm.recentMessages)

		if len(recentMsgs) > 0 {
			recentMsgs = trimRecentToBudget(recentMsgs, recentBudget)
			if len(recentMsgs) > 0 {
				compactedMessages = append(compactedMessages, recentMsgs...)
				slog.Info("compaction: preserved recent messages", "count", len(recentMsgs), "budget", recentBudget, "usedTokens", EstimateTokens(recentMsgs))
			}
		}
	}

	// Emit SSE event with both original and new token counts
	ctxLimit := GetContextLimit(prov.Models(), modelID)
	cm.hub.Broadcast(directory, api.SSEEvent{
		Type: "session.compacted",
		Properties: map[string]any{
			"sessionID":      sessionID,
			"summaryLength":  len(finalSummary),
			"originalTokens": EstimateTokens(messages),
			"newTokens":      EstimateTokens(compactedMessages),
			"contextLimit":   ctxLimit,
		},
	})

	return compactedMessages, nil
}

func truncate(s string, max int) string {
	if len(s) <= max {
		return s
	}
	return s[:max] + "..."
}

// flattenMessagesForCompaction converts messages to a simplified format for compaction.
// Tool messages become user messages, assistant tool calls are inlined as text.
// Images are stripped and replaced with placeholder text (they're too large for compaction).
func flattenMessagesForCompaction(messages []provider.Message) []provider.Message {
	var result []provider.Message
	for _, m := range messages {
		if m.Role == roleSystem {
			continue
		}
		switch {
		case m.Role == "tool":
			result = append(result, provider.Message{
				Role:    "user",
				Content: fmt.Sprintf("[Tool result from %s]: %s", m.Name, truncate(m.Content, compactionToolResultLimit)),
			})
		case m.Role == roleAssistant && len(m.ToolCalls) > 0:
			content := m.Content
			for _, tc := range m.ToolCalls {
				content += fmt.Sprintf("\n[Called tool %s with args: %s]", tc.Function.Name, truncate(tc.Function.Arguments, 500))
			}
			result = append(result, provider.Message{
				Role:    roleAssistant,
				Content: content,
			})
		case len(m.ContentParts) > 0:
			// Message has multipart content (text + images).
			// Extract text and replace images with placeholders.
			var textContent string
			imageCount := 0
			for _, part := range m.ContentParts {
				if part.Type == "text" && part.Text != "" {
					if textContent != "" {
						textContent += "\n"
					}
					textContent += part.Text
				} else if part.Type == "image_url" && part.ImageURL != nil {
					imageCount++
				}
			}
			if imageCount > 0 {
				if textContent != "" {
					textContent += "\n"
				}
				textContent += fmt.Sprintf("[%d image(s) attached - omitted for compaction]", imageCount)
			}
			if textContent != "" {
				result = append(result, provider.Message{
					Role:    m.Role,
					Content: textContent,
				})
			}
		default:
			result = append(result, m)
		}
	}
	return result
}

// applyCompactionWindow applies a sliding window to messages if they exceed maxTokens.
// Returns the windowed messages and the count of omitted messages.
// Keeps the most recent messages that fit within the token budget.
// Oversized boundary messages are truncated if at least minTruncationTokens of
// budget remain; otherwise they are omitted (too little room for useful content).
// This ensures the compaction LLM sees a contiguous conversation without gaps.
func applyCompactionWindow(messages []provider.Message, maxTokens int) ([]provider.Message, int) {
	totalTokens := EstimateTokens(messages)
	if totalTokens <= maxTokens {
		return messages, 0
	}

	// Start from the end and work backwards, keeping messages until we hit the limit.
	var kept []provider.Message
	currentTokens := 0

	for i := len(messages) - 1; i >= 0; i-- {
		msgTokens := EstimateTokens([]provider.Message{messages[i]})
		if currentTokens+msgTokens > maxTokens {
			// If this single message is oversized but we have room left,
			// truncate it rather than skipping (avoids gaps in conversation).
			remaining := maxTokens - currentTokens
			if remaining > minTruncationTokens { // only worth truncating if there's meaningful room
				maxChars := remaining * charsPerToken
				truncated := messages[i]
				if len(truncated.Content) > maxChars {
					truncated.Content = truncated.Content[:maxChars] + "\n[...truncated for compaction]"
				}
				kept = append(kept, truncated)
				// Don't update currentTokens precisely — we're at the limit anyway.
			}
			break // Stop here — everything before this is omitted.
		}
		kept = append(kept, messages[i])
		currentTokens += msgTokens
	}

	// Reverse to restore chronological order
	for i, j := 0, len(kept)-1; i < j; i, j = i+1, j-1 {
		kept[i], kept[j] = kept[j], kept[i]
	}

	omitted := len(messages) - len(kept)
	return kept, omitted
}

// trimRecentToBudget trims recent messages to fit within a token budget.
// It walks backwards (newest first) keeping messages until the budget is
// exhausted, then drops the rest. The result is in chronological order.
// After trimming, orphaned tool results are cleaned up.
func trimRecentToBudget(messages []provider.Message, maxTokens int) []provider.Message {
	totalTokens := EstimateTokens(messages)
	if totalTokens <= maxTokens {
		return messages
	}

	slog.Info("compaction: trimming recent messages to budget",
		"originalCount", len(messages),
		"originalTokens", totalTokens,
		"budget", maxTokens,
	)

	// Walk backwards, keep newest first.
	var kept []provider.Message
	currentTokens := 0
	for i := len(messages) - 1; i >= 0; i-- {
		msgTokens := EstimateTokens([]provider.Message{messages[i]})
		if currentTokens+msgTokens > maxTokens {
			break
		}
		kept = append(kept, messages[i])
		currentTokens += msgTokens
	}

	// Reverse to restore chronological order.
	for i, j := 0, len(kept)-1; i < j; i, j = i+1, j-1 {
		kept[i], kept[j] = kept[j], kept[i]
	}

	// Clean up any orphaned tool results created by the trim.
	kept = removeOrphanedToolResults(kept)

	slog.Info("compaction: trimmed recent messages",
		"keptCount", len(kept),
		"keptTokens", EstimateTokens(kept),
		"droppedCount", len(messages)-len(kept),
	)

	return kept
}

// anchorPrefix is the marker prepended to the anchor in the compaction summary.
// Used to detect and extract the anchor on re-compaction.
const anchorPrefix = "[CONTEXT — user's goal]: "

// findAnchorUserMessage returns the text of the LAST user message in the
// conversation (excluding system messages). This is the user's current intent —
// the most recent thing they asked for. It's deterministic and tracks intent
// changes: if the user pivots to a new task, the anchor updates automatically.
//
// On re-compaction, the first user message is the previous summary which starts
// with the anchorPrefix. We skip it and keep scanning for the last real user
// message. If only the summary exists (no new user messages after it), we
// extract the anchor text from the summary to avoid nesting.
//
// Returns empty string if no user message is found.
func findAnchorUserMessage(messages []provider.Message) string {
	var lastUserText string
	var lastNonSummaryUserText string

	for _, m := range messages {
		if m.Role == "user" && m.Content != "" {
			lastUserText = m.Content
			// Track last user message that is NOT a compaction summary.
			if !strings.HasPrefix(m.Content, anchorPrefix) {
				lastNonSummaryUserText = m.Content
			}
		}
	}

	// Prefer the last real user message (not a summary).
	if lastNonSummaryUserText != "" {
		return lastNonSummaryUserText
	}

	// All user messages are summaries — extract anchor from the last one.
	if lastUserText != "" && strings.HasPrefix(lastUserText, anchorPrefix) {
		afterPrefix := lastUserText[len(anchorPrefix):]
		if idx := strings.Index(afterPrefix, "\n\n"); idx >= 0 {
			return afterPrefix[:idx]
		}
		return afterPrefix
	}

	return lastUserText
}

// findRecentMessages returns the most recent non-system messages from the
// conversation tail (up to maxRecent). Orphaned tool results
// are cleaned up to prevent API errors.
func findRecentMessages(messages []provider.Message, maxRecent int) []provider.Message {
	var recent []provider.Message
	count := 0

	for i := len(messages) - 1; i >= 0 && count < maxRecent; i-- {
		m := messages[i]
		if m.Role == roleSystem {
			continue
		}
		recent = append(recent, m)
		count++
	}

	// Reverse to restore chronological order.
	for i, j := 0, len(recent)-1; i < j; i, j = i+1, j-1 {
		recent[i], recent[j] = recent[j], recent[i]
	}

	// Validate: remove orphaned tool results.
	recent = removeOrphanedToolResults(recent)

	return recent
}

// removeOrphanedToolResults removes tool messages whose ToolCallID doesn't match
// any ToolCall in an assistant message within the same slice. This prevents
// sending orphaned tool results to the API after compaction.
func removeOrphanedToolResults(messages []provider.Message) []provider.Message {
	// Build set of tool call IDs from assistant messages in this slice.
	validIDs := make(map[string]bool)
	for _, m := range messages {
		if m.Role == roleAssistant {
			for _, tc := range m.ToolCalls {
				validIDs[tc.ID] = true
			}
		}
	}

	var result []provider.Message
	for _, m := range messages {
		if m.Role == "tool" && m.ToolCallID != "" {
			if !validIDs[m.ToolCallID] {
				slog.Debug("compaction: dropping orphaned tool result from recent messages", "toolCallID", m.ToolCallID)
				continue
			}
		}
		result = append(result, m)
	}
	return result
}

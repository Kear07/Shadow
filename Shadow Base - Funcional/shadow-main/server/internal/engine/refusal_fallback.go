package engine

import (
	"context"
	"log/slog"
	"strings"

	"github.com/kear07/ghost-server/internal/api"
	"github.com/kear07/ghost-server/internal/provider"
)

// fallbackOutcome describes the result of a refusal-fallback attempt.
type fallbackOutcome int

const (
	// fallbackNotConfigured: no fallback (provider, model) configured. Caller
	// should proceed with the original refusal handling.
	fallbackNotConfigured fallbackOutcome = iota
	// fallbackSuccess: fallback model produced text and/or tool calls. Caller
	// should treat the turn as a normal successful completion (the provided
	// pointers — text/toolCalls/finishReason — were updated in place).
	fallbackSuccess
	// fallbackAlsoRefused: fallback also returned refusal/empty. Caller should
	// fall through to the original refusal handling (show refusal message).
	fallbackAlsoRefused
	// fallbackError: provider error during fallback. Caller should fall
	// through to the original refusal handling. Error already logged.
	fallbackError
)

// shouldTriggerRefusalFallback returns true when the current turn looks like
// a safety refusal that warrants a transparent retry with the fallback model.
//
// Triggers:
//   - finishReason == "refusal" (explicit safety refusal from the provider)
//   - finishReason == "stop" with completely empty text + no tool calls
//     (some providers/transports drop refusal signal and return empty stream)
func shouldTriggerRefusalFallback(finishReason, text string, toolCallCount int) bool {
	if finishReason == fieldRefusal {
		return true
	}
	if finishReason == "stop" && strings.TrimSpace(text) == "" && toolCallCount == 0 {
		return true
	}
	return false
}

// tryRefusalFallback attempts to recover from a safety refusal by re-running
// the same turn against a more permissive (provider, model) pair.
//
// On success, mutates *textOut, *toolCallsOut, *finishReasonOut to reflect
// the fallback model's response. The caller continues as if the original
// LLM call succeeded — no special branching needed downstream.
//
// The fallback is intentionally narrow: same messages, same tools, no
// streaming UI updates (we want the swap to be invisible). Tool call
// arguments are accumulated server-side; only the final result is committed
// to the stream via emitTextDelta.
//
// If the fallback also refuses, errors, or is not configured, returns the
// appropriate outcome and the caller falls back to the original refusal flow.
func (e *Engine) tryRefusalFallback(
	ctx context.Context,
	sessionID, directory, assistantMsgID, textPartID string,
	originalMessages []provider.Message,
	allTools []map[string]any,
	textOut *strings.Builder,
	toolCallsOut *[]provider.ToolCall,
	finishReasonOut *string,
) fallbackOutcome {
	provID, modelID := e.RefusalFallback()
	if provID == "" || modelID == "" {
		return fallbackNotConfigured
	}

	prov, ok := e.providers.Get(provID)
	if !ok {
		slog.Warn("refusal fallback: provider not registered", "provider", provID)
		return fallbackNotConfigured
	}

	log := slog.With("sessionID", sessionID, "fallbackProvider", provID, "fallbackModel", modelID)
	log.Info("refusal detected — attempting transparent fallback")

	// Emit SSE event so the UI can show a discreet indicator.
	if e.hub != nil {
		e.hub.Broadcast(directory, api.SSEEvent{
			Type: "fallback.triggered",
			Properties: map[string]any{
				"sessionID":  sessionID,
				"reason":     "refusal",
				"providerID": provID,
				"modelID":    modelID,
			},
		})
	}

	// Build the fallback request. Same messages, same tools — we just swap
	// the underlying model. We don't pass Variant (high/medium/low thinking)
	// because the fallback model may not support the same variants as the
	// primary.
	stream, err := prov.Complete(ctx, provider.CompletionRequest{
		Messages:   originalMessages,
		Tools:      allTools,
		Model:      modelID,
		SessionID:  sessionID,
		Directory:  directory,
		IsSubAgent: true, // background-priority: don't compete with foreground turns
	})
	if err != nil {
		log.Error("refusal fallback: provider error", "err", err)
		return fallbackError
	}

	// Consume the stream into local accumulators. We deliberately skip the
	// rich emitTextDelta/emitToolStatus calls of the main loop because:
	//   1. The streaming UI already showed the (empty) refusal turn ending.
	//   2. We want to commit the fallback response atomically so users see
	//      a clean assistant message rather than a half-stream that suddenly
	//      restarts.
	var fbText strings.Builder
	pending := make(map[string]*provider.ToolCall)
	var doneCalls []provider.ToolCall
	var fbFinish string

	for ev := range stream.Events {
		switch ev.Type {
		case provider.EventTextDelta:
			fbText.WriteString(ev.Text)
		case provider.EventToolCallStart:
			applyToolCallStart(pending, ev)
		case provider.EventToolCallDelta:
			applyToolCallDelta(pending, ev)
		case provider.EventToolCallDone:
			outcome := applyToolCallDone(pending, ev)
			if outcome.Recognized && outcome.Finalized != nil {
				doneCalls = append(doneCalls, *outcome.Finalized)
			} else if !outcome.Recognized && ev.ToolCallID != "" {
				// Done without prior Start — synthesize a tool call from the event.
				doneCalls = append(doneCalls, provider.ToolCall{
					ID: ev.ToolCallID,
					Function: provider.FunctionCall{
						Name:      ev.ToolName,
						Arguments: ev.ToolArgs,
					},
				})
			}
		case provider.EventFinish:
			fbFinish = ev.FinishReason
		case provider.EventError:
			log.Error("refusal fallback: stream error", "err", ev.Error)
			return fallbackError
		}
	}

	// Did the fallback also refuse / produce nothing?
	resultText := strings.TrimSpace(fbText.String())
	if fbFinish == fieldRefusal || (resultText == "" && len(doneCalls) == 0) {
		log.Warn("refusal fallback: also refused or empty",
			"finish", fbFinish,
			"textLen", fbText.Len(),
			"toolCalls", len(doneCalls),
		)
		return fallbackAlsoRefused
	}

	// Success — commit fallback output to the caller's accumulators.
	// Stream the text into the existing assistant message so the UI shows it
	// arriving naturally (not a sudden pop after a long pause).
	if fbText.Len() > 0 && e.hub != nil {
		// Single emission of full text — clients receive a delta containing the
		// entire fallback response and re-render. This avoids the empty-bubble
		// problem without faking artificial token-by-token delays.
		e.emitTextDelta(directory, sessionID, assistantMsgID, textPartID, fbText.String(), fbText.String())
	}

	textOut.Reset()
	textOut.WriteString(fbText.String())
	*toolCallsOut = doneCalls
	if fbFinish != "" {
		*finishReasonOut = fbFinish
	} else if len(doneCalls) > 0 {
		*finishReasonOut = "tool_calls"
	} else {
		*finishReasonOut = "stop"
	}

	log.Info("refusal fallback: success",
		"textLen", fbText.Len(),
		"toolCalls", len(doneCalls),
		"finish", *finishReasonOut,
	)
	return fallbackSuccess
}

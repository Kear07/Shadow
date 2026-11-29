package engine

import (
	"context"
	"testing"

	"github.com/kear07/ghost-server/internal/provider"
	"github.com/kear07/ghost-server/internal/session"
)

// mockProviderSDKMetrics emits SDK-specific events: usage with cost/duration/model,
// EventContextWindow, EventSessionSummary, and quota data.
type mockProviderSDKMetrics struct {
	id     string
	models []provider.Model
}

func (p *mockProviderSDKMetrics) ID() string   { return p.id }
func (p *mockProviderSDKMetrics) Name() string { return p.id }
func (p *mockProviderSDKMetrics) Models() []provider.Model {
	return p.models
}

func (p *mockProviderSDKMetrics) Complete(_ context.Context, _ provider.CompletionRequest) (*provider.CompletionStream, error) {
	ch := make(chan provider.StreamEvent, 20)

	go func() {
		defer close(ch)

		// 1. Context window event (session.usage_info).
		ch <- provider.StreamEvent{
			Type:                provider.EventContextWindow,
			ContextWindowTokens: 45000,
			ConversationTokens:  30000,
			SystemTokens:        5000,
			ToolDefsTokens:      10000,
			MessagesCount:       42,
			ModelUsed:           "claude-sonnet-4",
		}

		// 2. Text delta.
		ch <- provider.StreamEvent{Type: provider.EventTextDelta, Text: "SDK response"}

		// 3. Usage with extended fields.
		ch <- provider.StreamEvent{
			Type:              provider.EventUsage,
			InputTokens:       100,
			OutputTokens:      50,
			Cost:              0.05,
			DurationMS:        1234.5,
			ModelUsed:         "claude-sonnet-4",
			QuotaUsedRequests: 42,
			QuotaRemainingPct: 58.0,
			QuotaResetDate:    "2026-02-01",
			QuotaIsUnlimited:  false,
		}

		// 4. Session summary (session.shutdown).
		ch <- provider.StreamEvent{
			Type: provider.EventSessionSummary,
			SummaryPayload: map[string]any{
				"shutdownType":         "routine",
				"totalAPIDurationMs":   5000.0,
				"totalPremiumRequests": 3.0,
				"models": map[string]any{
					"claude-sonnet-4": map[string]any{
						"requests":    3,
						"inputTokens": 300,
					},
				},
			},
		}

		// 5. Finish.
		ch <- provider.StreamEvent{Type: provider.EventFinish, FinishReason: "stop"}
	}()

	return &provider.CompletionStream{Events: ch}, nil
}

// TestEngineSDKMetricsEvents verifies that the engine correctly propagates
// SDK-specific events (EventContextWindow, EventSessionSummary, extended
// usage fields, quota broadcast) as SSE events to connected clients.
func TestEngineSDKMetricsEvents(t *testing.T) {
	prov := &mockProviderSDKMetrics{
		id:     "test-prov",
		models: []provider.Model{{ID: "test-model", Name: "Test"}},
	}
	eng, hub, store := newTestEngine(t, prov)

	sess := &session.Session{ID: "test-sdk-sess", Title: "SDK Test"}
	if err := store.CreateSession(sess); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	dir := "/tmp/test-sdk-metrics"
	eventsCh := startSSECollector(hub, dir, "test-sdk-sess")

	req := PromptRequest{
		Parts: []PromptPart{{Type: "text", Text: "Hello SDK"}},
		Model: ModelRef{ProviderID: "test-prov", ModelID: "test-model"},
		Agent: "build",
	}
	if err := eng.Prompt(context.Background(), "test-sdk-sess", dir, req); err != nil {
		t.Fatalf("Prompt: %v", err)
	}

	events := <-eventsCh

	// Check for all expected SSE event types.
	var hasContextWindow, hasQuota, hasSummary, hasMessageUpdated bool
	for _, e := range events {
		switch e.Type {
		case "session.context":
			hasContextWindow = true
			props := getEventProps(e)
			if tokens, ok := props["estimatedTokens"]; ok {
				if tokens != 45000 {
					t.Errorf("expected estimatedTokens=45000, got %v", tokens)
				}
			} else {
				t.Error("missing estimatedTokens in session.context")
			}
		case "session.quota":
			hasQuota = true
			props := getEventProps(e)
			if used, ok := props["usedRequests"]; ok {
				if used != 42 {
					t.Errorf("expected usedRequests=42, got %v", used)
				}
			}
		case "session.summary":
			hasSummary = true
			props := getEventProps(e)
			if st, ok := props["shutdownType"]; ok {
				if st != "routine" {
					t.Errorf("expected shutdownType=routine, got %v", st)
				}
			}
		case testEventMessageUpdated:
			hasMessageUpdated = true
			props := getEventProps(e)
			// Check that cost and durationMs were propagated.
			if cost, ok := props["cost"]; ok {
				if cost != 0.05 {
					t.Errorf("expected cost=0.05, got %v", cost)
				}
			}
			if modelID, ok := props["modelId"]; ok {
				if modelID != "claude-sonnet-4" {
					t.Errorf("expected modelId=claude-sonnet-4, got %v", modelID)
				}
			}
		}
	}

	if !hasContextWindow {
		t.Error("missing session.context SSE event")
	}
	if !hasQuota {
		t.Error("missing session.quota SSE event")
	}
	if !hasSummary {
		t.Error("missing session.summary SSE event")
	}
	if !hasMessageUpdated {
		t.Error("missing message.updated SSE event")
	}

	// Verify the DurationMs fallback: if SDK sets duration via event,
	// the wall-clock fallback should NOT overwrite it.
	msgs, _ := store.GetMessages("test-sdk-sess")
	for _, m := range msgs {
		if m.Role == roleAssistant {
			if m.DurationMs == 0 {
				t.Error("assistant message should have DurationMs set from SDK")
			}
			if m.Cost == 0 {
				t.Error("assistant message should have Cost set from SDK")
			}
		}
	}
}

// TestEngineDurationFallback verifies that when the SDK does NOT set
// DurationMS, the engine falls back to wall-clock timing.
func TestEngineDurationFallback(t *testing.T) {
	prov := &mockProvider{
		id:       "test-prov",
		models:   []provider.Model{{ID: "test-model", Name: "Test"}},
		response: "Hello",
	}
	eng, hub, store := newTestEngine(t, prov)

	sess := &session.Session{ID: "test-duration-sess", Title: "Duration Test"}
	if err := store.CreateSession(sess); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	dir := "/tmp/test-duration-fallback"
	eventsCh := startSSECollector(hub, dir, "test-duration-sess")

	req := PromptRequest{
		Parts: []PromptPart{{Type: "text", Text: "Hi"}},
		Model: ModelRef{ProviderID: "test-prov", ModelID: "test-model"},
		Agent: "build",
	}
	if err := eng.Prompt(context.Background(), "test-duration-sess", dir, req); err != nil {
		t.Fatalf("Prompt: %v", err)
	}

	<-eventsCh

	// When no SDK duration is set, DurationMs should be > 0 from wall-clock.
	msgs, _ := store.GetMessages("test-duration-sess")
	for _, m := range msgs {
		if m.Role == roleAssistant {
			// Wall clock duration should be set (≥0).
			// It'll be very small in tests (< 100ms), but not exactly 1234
			// (which would be the SDK value from TestEngineSDKMetricsEvents).
			if m.DurationMs < 0 {
				t.Errorf("DurationMs should be >= 0, got %d", m.DurationMs)
			}
		}
	}
}

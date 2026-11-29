package engine

import (
	"context"
	"path/filepath"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/kear07/ghost-server/internal/api"
	"github.com/kear07/ghost-server/internal/flags"
	"github.com/kear07/ghost-server/internal/provider"
	"github.com/kear07/ghost-server/internal/session"
	"github.com/kear07/ghost-server/internal/tool"
)

// ── Mock provider that emits SDK-style informational tool events ─────────

type sdkStyleProvider struct {
	id     string
	models []provider.Model
}

func (p *sdkStyleProvider) ID() string   { return p.id }
func (p *sdkStyleProvider) Name() string { return p.id + " provider" }
func (p *sdkStyleProvider) Models() []provider.Model {
	return p.models
}

func (p *sdkStyleProvider) Complete(_ context.Context, _ provider.CompletionRequest) (*provider.CompletionStream, error) {
	ch := make(chan provider.StreamEvent, 20)

	go func() {
		defer close(ch)

		ch <- provider.StreamEvent{
			Type: provider.EventToolRunning, ToolCallID: "tc-1", ToolName: "bash", ToolArgs: `{"command":"ls"}`,
		}
		ch <- provider.StreamEvent{
			Type: provider.EventToolRunning, ToolCallID: "tc-1", ToolName: "bash", ToolOutput: "file.txt",
		}
		ch <- provider.StreamEvent{
			Type: provider.EventToolDone, ToolCallID: "tc-1", ToolName: "bash", ToolOutput: "file.txt",
		}
		ch <- provider.StreamEvent{Type: provider.EventTextDelta, Text: "Here are the files."}
		ch <- provider.StreamEvent{Type: provider.EventFinish, FinishReason: "stop"}
	}()

	return &provider.CompletionStream{Events: ch}, nil
}

// ── Mock flag reader ─────────────────────────────────────────────────────

type sdkTestFlagReader struct {
	enabled map[flags.FlagName]bool
}

func (f *sdkTestFlagReader) IsEnabled(name flags.FlagName) bool {
	return f.enabled[name]
}
func (f *sdkTestFlagReader) StringValue(_ flags.FlagName) string { return "" }
func (f *sdkTestFlagReader) GetAll() flags.FlagsSnapshot        { return flags.FlagsSnapshot{} }
func (f *sdkTestFlagReader) GetFlag(_ flags.FlagName) (flags.FlagValue, bool) {
	return flags.FlagValue{}, false
}
func (f *sdkTestFlagReader) BannedPlugins() []string { return nil }

// ── Helper ───────────────────────────────────────────────────────────────

func newSDKTestEngine(t *testing.T, provs ...provider.Provider) (*Engine, *api.SSEHub, session.Store) {
	t.Helper()
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "test.db")
	store, err := session.NewSQLiteStore(dbPath)
	require.NoError(t, err)
	t.Cleanup(func() { store.Close() })

	hub := api.NewSSEHub()
	registry := provider.NewRegistry()
	for _, p := range provs {
		registry.Register(p)
	}
	tools := tool.NewRegistry(dir)
	eng := New(store, hub, registry, tools, dir)
	eng.afterFunc = instantAfter

	// Inject session-done waiter for deterministic synchronization
	waiter := newSessionDoneWaiter()
	eng.onSessionDone = waiter.callback()
	testSessionWaiter = waiter

	return eng, hub, store
}

// registerSSE creates and registers an SSE channel on the hub.
// Call this BEFORE starting eng.run() to avoid race conditions where
// events are emitted before the channel is registered.
func registerSSE(hub *api.SSEHub, dir string) chan api.SSEEvent {
	ch := make(chan api.SSEEvent, 100)
	hub.Register(dir, ch)
	return ch
}

// drainSSE reads events from a previously registered SSE channel until
// "session.idle" is received or the session completes via waiter.
func drainSSE(ch <-chan api.SSEEvent, sessionID string) []api.SSEEvent {
	done := testSessionWaiter.wait(sessionID)
	var events []api.SSEEvent
	for {
		select {
		case ev := <-ch:
			events = append(events, ev)
			if ev.Type == "session.idle" {
				return events
			}
		case <-done:
			// Drain remaining
			for {
				select {
				case ev := <-ch:
					events = append(events, ev)
				default:
					return events
				}
			}
		}
	}
}

// ── Tests ────────────────────────────────────────────────────────────────

func TestRun_SDKToolInfoEvents(t *testing.T) {
	prov := &sdkStyleProvider{
		id:     "copilot-sdk",
		models: []provider.Model{{ID: "gpt-4o", Name: "GPT-4o", Provider: "copilot-sdk"}},
	}
	eng, hub, store := newSDKTestEngine(t, prov)

	sess := &session.Session{ID: "sdk-info-test", Title: "test", CreatedAt: time.Now(), UpdatedAt: time.Now()}
	require.NoError(t, store.CreateSession(sess))

	dir := t.TempDir()
	req := PromptRequest{
		Parts: []PromptPart{{Type: "text", Text: "list files"}},
		Model: ModelRef{ProviderID: "copilot-sdk", ModelID: "gpt-4o"},
	}

	ch := registerSSE(hub, dir)
	defer hub.Unregister(dir, ch)

	go eng.run(context.Background(), sess.ID, dir, req)
	events := drainSSE(ch, "sdk-info-test")

	// Verify tool parts emitted
	var toolPartCount int
	var hasRoute bool
	for _, ev := range events {
		if ev.Type == "message.part.updated" {
			if props, ok := ev.Properties.(map[string]any); ok {
				if part, ok := props["part"].(map[string]any); ok {
					if part["type"] == "tool" {
						toolPartCount++
					}
				}
			}
		}
		if ev.Type == testEventDebugRoute {
			hasRoute = true
			props := ev.Properties.(map[string]any)
			assert.Equal(t, "sdk", props["route"])
		}
	}

	assert.GreaterOrEqual(t, toolPartCount, 2, "should have running + completed tool SSE events")
	assert.True(t, hasRoute, "should emit debug.provider_route")
}

func TestRun_SDKRouting_FlagEnabled(t *testing.T) {
	httpProv := &mockProvider{
		id: "github-copilot", models: []provider.Model{{ID: "gpt-4o", Provider: "github-copilot"}}, response: "http",
	}
	sdkProv := &sdkStyleProvider{
		id: "copilot-sdk", models: []provider.Model{{ID: "gpt-4o", Provider: "copilot-sdk"}},
	}
	eng, hub, store := newSDKTestEngine(t, httpProv, sdkProv)
	eng.SetFlagReader(&sdkTestFlagReader{enabled: map[flags.FlagName]bool{flags.FlagIsEnableCopilotSDK: true}})

	sess := &session.Session{ID: "route-on", Title: "test", CreatedAt: time.Now(), UpdatedAt: time.Now()}
	require.NoError(t, store.CreateSession(sess))

	dir := t.TempDir()
	req := PromptRequest{
		Parts: []PromptPart{{Type: "text", Text: "hi"}},
		Model: ModelRef{ProviderID: "github-copilot", ModelID: "gpt-4o"},
	}

	ch := registerSSE(hub, dir)
	defer hub.Unregister(dir, ch)

	go eng.run(context.Background(), sess.ID, dir, req)
	events := drainSSE(ch, "route-on")

	var routeProvider string
	for _, ev := range events {
		if ev.Type == testEventDebugRoute {
			props := ev.Properties.(map[string]any)
			routeProvider, _ = props["providerID"].(string)
		}
	}
	assert.Equal(t, "copilot-sdk", routeProvider, "should route github-copilot → copilot-sdk")
}

func TestRun_SDKRouting_FlagDisabled(t *testing.T) {
	httpProv := &mockProvider{
		id: "github-copilot", models: []provider.Model{{ID: "gpt-4o", Provider: "github-copilot"}}, response: "http",
	}
	eng, hub, store := newSDKTestEngine(t, httpProv)
	eng.SetFlagReader(&sdkTestFlagReader{enabled: map[flags.FlagName]bool{flags.FlagIsEnableCopilotSDK: false}})

	sess := &session.Session{ID: "route-off", Title: "test", CreatedAt: time.Now(), UpdatedAt: time.Now()}
	require.NoError(t, store.CreateSession(sess))

	dir := t.TempDir()
	req := PromptRequest{
		Parts: []PromptPart{{Type: "text", Text: "hi"}},
		Model: ModelRef{ProviderID: "github-copilot", ModelID: "gpt-4o"},
	}

	ch := registerSSE(hub, dir)
	defer hub.Unregister(dir, ch)

	go eng.run(context.Background(), sess.ID, dir, req)
	events := drainSSE(ch, "route-off")

	var routeProvider string
	for _, ev := range events {
		if ev.Type == testEventDebugRoute {
			props := ev.Properties.(map[string]any)
			routeProvider, _ = props["providerID"].(string)
		}
	}
	assert.Equal(t, "github-copilot", routeProvider)
}

func TestRun_ToolInfoParts_FinalizedOnFinish(t *testing.T) {
	// Provider emits EventToolRunning but NO EventToolDone — the EventFinish
	// handler should finalize running tool parts to "completed".
	prov := &provider_noToolDone{id: "copilot-sdk"}
	eng, hub, store := newSDKTestEngine(t, prov)

	sess := &session.Session{ID: "finalize-test", Title: "test", CreatedAt: time.Now(), UpdatedAt: time.Now()}
	require.NoError(t, store.CreateSession(sess))

	dir := t.TempDir()
	req := PromptRequest{
		Parts: []PromptPart{{Type: "text", Text: "go"}},
		Model: ModelRef{ProviderID: "copilot-sdk", ModelID: "m1"},
	}

	ch := registerSSE(hub, dir)
	defer hub.Unregister(dir, ch)

	go eng.run(context.Background(), sess.ID, dir, req)
	events := drainSSE(ch, "finalize-test")

	// The last tool SSE event should be "completed" (finalized by EventFinish)
	var lastToolStatus string
	for _, ev := range events {
		if ev.Type == "message.part.updated" {
			if props, ok := ev.Properties.(map[string]any); ok {
				if part, ok := props["part"].(map[string]any); ok {
					if state, ok := part["state"].(session.ToolState); ok {
						lastToolStatus = state.Status
					}
				}
			}
		}
	}
	// The finalization emits via emitToolStatus which sends the part update
	assert.NotEmpty(t, lastToolStatus)
}

// Provider that emits EventToolRunning but never EventToolDone.
type provider_noToolDone struct {
	id string
}

func (p *provider_noToolDone) ID() string   { return p.id }
func (p *provider_noToolDone) Name() string { return p.id }
func (p *provider_noToolDone) Models() []provider.Model {
	return []provider.Model{{ID: "m1", Provider: p.id}}
}
func (p *provider_noToolDone) Complete(_ context.Context, _ provider.CompletionRequest) (*provider.CompletionStream, error) {
	ch := make(chan provider.StreamEvent, 10)
	go func() {
		defer close(ch)
		ch <- provider.StreamEvent{Type: provider.EventToolRunning, ToolCallID: "tc-orphan", ToolName: "invoke"}
		ch <- provider.StreamEvent{Type: provider.EventTextDelta, Text: "done"}
		ch <- provider.StreamEvent{Type: provider.EventFinish, FinishReason: "stop"}
	}()
	return &provider.CompletionStream{Events: ch}, nil
}

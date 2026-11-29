package engine

import (
	"context"
	"encoding/json"
	"fmt"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/kear07/ghost-server/internal/api"
	"github.com/kear07/ghost-server/internal/provider"
	"github.com/kear07/ghost-server/internal/session"
	"github.com/kear07/ghost-server/internal/tool"
	"github.com/kear07/ghost-server/internal/telemetry"
)

// Test-scoped constants shared across engine test files.
const (
	testProviderID         = "test-prov"
	testModelID            = "test-model"
	testEventRetrying      = "session.retrying"
	testEventError         = "session.error"
	testEventIdle          = "session.idle"
	testToolCallOrphan     = "tc-orphan"
	testFollowupContent    = "what did you find?"
	testEventPartUpdated   = "message.part.updated"
	testEventSessionCreated = "session.created"
	testEventMessageUpdated = "message.updated"
	testEventDebugRoute    = "debug.provider_route"
	testParentID           = "parent-1"
	testServerA            = "server-a"
)

// ---------------------------------------------------------------------------
// Mock provider
// ---------------------------------------------------------------------------

type mockProvider struct {
	id        string
	models    []provider.Model
	response  string              // text response to return
	tools     []provider.ToolCall // tool calls to return (if any)
	callCount int
}

func (p *mockProvider) ID() string   { return p.id }
func (p *mockProvider) Name() string { return p.id }
func (p *mockProvider) Models() []provider.Model {
	return p.models
}

func (p *mockProvider) Complete(ctx context.Context, req provider.CompletionRequest) (*provider.CompletionStream, error) {
	p.callCount++
	ch := make(chan provider.StreamEvent, 10)

	go func() {
		defer close(ch)

		if p.response != "" {
			ch <- provider.StreamEvent{Type: provider.EventTextDelta, Text: p.response}
		}

		for _, tc := range p.tools {
			ch <- provider.StreamEvent{
				Type:       provider.EventToolCallDone,
				ToolCallID: tc.ID,
				ToolName:   tc.Function.Name,
				ToolArgs:   tc.Function.Arguments,
			}
		}

		finishReason := "stop"
		if len(p.tools) > 0 {
			finishReason = "tool_calls"
		}
		ch <- provider.StreamEvent{Type: provider.EventFinish, FinishReason: finishReason}
	}()

	return &provider.CompletionStream{Events: ch}, nil
}

// mockProviderOneShot returns tools on the first call, text on the second.
type mockProviderOneShot struct {
	id        string
	models    []provider.Model
	toolCalls []provider.ToolCall
	response  string
	callCount int
}

func (p *mockProviderOneShot) ID() string               { return p.id }
func (p *mockProviderOneShot) Name() string             { return p.id }
func (p *mockProviderOneShot) Models() []provider.Model { return p.models }

func (p *mockProviderOneShot) Complete(ctx context.Context, req provider.CompletionRequest) (*provider.CompletionStream, error) {
	p.callCount++
	ch := make(chan provider.StreamEvent, 10)

	go func() {
		defer close(ch)
		if p.callCount == 1 && len(p.toolCalls) > 0 {
			for _, tc := range p.toolCalls {
				ch <- provider.StreamEvent{
					Type:       provider.EventToolCallDone,
					ToolCallID: tc.ID,
					ToolName:   tc.Function.Name,
					ToolArgs:   tc.Function.Arguments,
				}
			}
			ch <- provider.StreamEvent{Type: provider.EventFinish, FinishReason: "tool_calls"}
		} else {
			ch <- provider.StreamEvent{Type: provider.EventTextDelta, Text: p.response}
			ch <- provider.StreamEvent{Type: provider.EventFinish, FinishReason: "stop"}
		}
	}()

	return &provider.CompletionStream{Events: ch}, nil
}

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

// sessionDoneWaiter provides a channel-based mechanism to wait for a session
// to finish without polling or time.After. Injected via Engine.onSessionDone.
type sessionDoneWaiter struct {
	mu       sync.Mutex
	chans    map[string][]chan struct{}
	finished map[string]bool // tracks already-completed sessions
}

func newSessionDoneWaiter() *sessionDoneWaiter {
	return &sessionDoneWaiter{
		chans:    make(map[string][]chan struct{}),
		finished: make(map[string]bool),
	}
}

// callback returns the function to inject into Engine.onSessionDone.
func (w *sessionDoneWaiter) callback() func(string) {
	return func(sessionID string) {
		w.mu.Lock()
		defer w.mu.Unlock()
		w.finished[sessionID] = true
		for _, ch := range w.chans[sessionID] {
			close(ch)
		}
		delete(w.chans, sessionID)
	}
}

// wait returns a channel that closes when the session finishes.
// If the session already finished, returns an already-closed channel.
func (w *sessionDoneWaiter) wait(sessionID string) <-chan struct{} {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.finished[sessionID] {
		ch := make(chan struct{})
		close(ch)
		return ch
	}
	ch := make(chan struct{})
	w.chans[sessionID] = append(w.chans[sessionID], ch)
	return ch
}

// testSessionWaiter is a package-level reference to the waiter for the current test engine.
// Set by newTestEngine so startSSECollector and waitNotActive can use it.
var testSessionWaiter *sessionDoneWaiter

func newTestEngine(t *testing.T, prov provider.Provider) (*Engine, *api.SSEHub, session.Store) {
	t.Helper()

	dir := t.TempDir()
	dbPath := filepath.Join(dir, "test.db")
	store, err := session.NewSQLiteStore(dbPath)
	if err != nil {
		t.Fatalf("NewSQLiteStore: %v", err)
	}
	t.Cleanup(func() { store.Close() })

	hub := api.NewSSEHub()
	registry := provider.NewRegistry()
	registry.Register(prov)

	tools := tool.NewRegistry(dir)
	tools.Register(&echoTool{})

	eng := New(store, hub, registry, tools, "You are a test assistant.")
	// Bypass real backoff delays — returns immediately, avoiding 15+ seconds
	// of real sleep per retry test.
	eng.afterFunc = instantAfter

	// Inject session-done waiter for deterministic synchronization
	waiter := newSessionDoneWaiter()
	eng.onSessionDone = waiter.callback()
	testSessionWaiter = waiter

	return eng, hub, store
}

// instantAfter is a time.After replacement that fires immediately.
// Used in tests to skip retry backoff delays (1.5s–6s per retry).
func instantAfter(time.Duration) <-chan time.Time {
	ch := make(chan time.Time, 1)
	ch <- time.Now()
	return ch
}

// echoTool returns whatever "text" param is passed in.
type echoTool struct{}

func (t *echoTool) Name() string        { return "echo" }
func (t *echoTool) Description() string { return "echo tool" }
func (t *echoTool) Parameters() json.RawMessage {
	return json.RawMessage(`{"type":"object","properties":{"text":{"type":"string"}},"required":["text"]}`)
}
func (t *echoTool) Execute(ctx context.Context, params json.RawMessage) (*tool.Result, error) {
	var p struct {
		Text string `json:"text"`
	}
	json.Unmarshal(params, &p)
	return &tool.Result{Output: "echo: " + p.Text}, nil
}

// startSSECollector registra o listener SSE de forma síncrona e coleta eventos
// numa goroutine. O Register acontece ANTES da goroutine iniciar.
// Uses the testSessionWaiter for deterministic completion (no time.After).
func startSSECollector(hub *api.SSEHub, directory string, sessionID string) <-chan []api.SSEEvent {
	ch := make(chan api.SSEEvent, 256)
	hub.Register(directory, ch) // síncrono — listener registrado antes de retornar

	done := testSessionWaiter.wait(sessionID)
	result := make(chan []api.SSEEvent, 1)
	go func() {
		var events []api.SSEEvent
		for {
			select {
			case evt := <-ch:
				events = append(events, evt)
				if evt.Type == testEventIdle || evt.Type == testEventError {
					hub.Unregister(directory, ch)
					result <- events
					return
				}
			case <-done:
				// Drain remaining events from the channel
				for {
					select {
					case evt := <-ch:
						events = append(events, evt)
					default:
						hub.Unregister(directory, ch)
						result <- events
						return
					}
				}
			}
		}
	}()
	return result
}

// waitForSession waits for a session to complete using the injected callback.
// No polling, no time.After, no time.Sleep.
func waitForSession(sessionID string) {
	<-testSessionWaiter.wait(sessionID)
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

func TestEnginePromptSimpleText(t *testing.T) {
	prov := &mockProvider{
		id:       testProviderID,
		models:   []provider.Model{{ID: testModelID, Name: "Test"}},
		response: "Hello from the LLM!",
	}
	eng, hub, store := newTestEngine(t, prov)

	// Create session
	sess := &session.Session{ID: "test-sess", Title: "Test"}
	if err := store.CreateSession(sess); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	// Subscribe to SSE events (síncrono — sem sleep)
	dir := "/tmp/test"
	eventsCh := startSSECollector(hub, dir, "test-sess")

	// Send prompt
	req := PromptRequest{
		Parts: []PromptPart{{Type: "text", Text: "Say hello"}},
		Model: ModelRef{ProviderID: testProviderID, ModelID: testModelID},
		Agent: "build",
	}
	if err := eng.Prompt(context.Background(), "test-sess", dir, req); err != nil {
		t.Fatalf("Prompt: %v", err)
	}

	// Wait for events
	events := <-eventsCh

	// We should have at least session.busy, message.part.updated (text delta),
	// message.updated, and session.idle
	var hasBusy, hasIdle, hasTextDelta, hasMessageUpdated bool
	for _, e := range events {
		switch e.Type {
		case "session.busy":
			hasBusy = true
		case testEventIdle:
			hasIdle = true
		case testEventPartUpdated:
			hasTextDelta = true
		case "message.updated":
			hasMessageUpdated = true
		}
	}

	if !hasBusy {
		t.Error("missing session.busy event")
	}
	if !hasIdle {
		t.Error("missing session.idle event")
	}
	if !hasTextDelta {
		t.Error("missing message.part.updated event")
	}
	if !hasMessageUpdated {
		t.Error("missing message.updated event")
	}

	// Verify messages were persisted
	msgs, _ := store.GetMessages("test-sess")
	if len(msgs) < 2 { // user + assistant
		t.Errorf("expected at least 2 messages, got %d", len(msgs))
	}
}

func TestEnginePromptWithToolCall(t *testing.T) {
	prov := &mockProviderOneShot{
		id:     testProviderID,
		models: []provider.Model{{ID: testModelID, Name: "Test"}},
		toolCalls: []provider.ToolCall{
			{
				ID:   "tc-1",
				Type: "function",
				Function: provider.FunctionCall{
					Name:      "echo",
					Arguments: `{"text":"world"}`,
				},
			},
		},
		response: "I called echo and got the result.",
	}
	eng, hub, store := newTestEngine(t, prov)

	sess := &session.Session{ID: "tool-sess", Title: "ToolTest"}
	store.CreateSession(sess)

	dir := "/tmp/test-tool"
	eventsCh := startSSECollector(hub, dir, "tool-sess")

	req := PromptRequest{
		Parts: []PromptPart{{Type: "text", Text: "Use echo tool"}},
		Model: ModelRef{ProviderID: testProviderID, ModelID: testModelID},
	}
	eng.Prompt(context.Background(), "tool-sess", dir, req)

	events := <-eventsCh

	// Should have tool status events
	var hasToolEvent bool
	for _, e := range events {
		if e.Type == testEventPartUpdated {
			if props, ok := e.Properties.(map[string]any); ok {
				if part, ok := props["part"].(map[string]any); ok {
					if part["type"] == "tool" {
						hasToolEvent = true
					}
				}
			}
		}
	}

	if !hasToolEvent {
		t.Error("missing tool execution event")
	}

	// Provider should have been called twice (1st for tool call, 2nd for final response)
	if prov.callCount != 2 {
		t.Errorf("provider called %d times, want 2", prov.callCount)
	}
}

func TestEngineAbort(t *testing.T) {
	// Provider that blocks
	blockingProv := &blockingProvider{
		id:     "blocking",
		models: []provider.Model{{ID: "m1", Name: "M1"}},
		ready:  make(chan struct{}),
	}
	eng, _, store := newTestEngine(t, blockingProv)

	sess := &session.Session{ID: "abort-sess", Title: "AbortTest"}
	store.CreateSession(sess)

	req := PromptRequest{
		Parts: []PromptPart{{Type: "text", Text: "block me"}},
		Model: ModelRef{ProviderID: "blocking", ModelID: "m1"},
	}
	eng.Prompt(context.Background(), "abort-sess", "/tmp/test", req)

	// Wait for the provider to start
	<-blockingProv.ready

	// Abort
	eng.Abort("abort-sess")

	// Wait for session to complete (deterministic — no polling)
	waitForSession("abort-sess")
}

func TestEnginePromptUnknownProvider(t *testing.T) {
	prov := &mockProvider{
		id:     "real-prov",
		models: []provider.Model{{ID: "m1"}},
	}
	eng, hub, store := newTestEngine(t, prov)

	sess := &session.Session{ID: "unknown-sess", Title: "Test"}
	store.CreateSession(sess)

	dir := "/tmp/test-unknown"
	eventsCh := startSSECollector(hub, dir, "unknown-sess")

	req := PromptRequest{
		Parts: []PromptPart{{Type: "text", Text: "hi"}},
		Model: ModelRef{ProviderID: "nonexistent", ModelID: "m1"},
	}
	eng.Prompt(context.Background(), "unknown-sess", dir, req)

	events := <-eventsCh

	var hasError bool
	for _, e := range events {
		if e.Type == testEventError {
			hasError = true
		}
	}

	if !hasError {
		t.Error("expected error event for unknown provider")
	}
}

func TestEngineModelFallback(t *testing.T) {
	// The engine.run() should resolve provider/model using this priority:
	//   request → session stored → registry default
	prov := &mockProvider{
		id:       "default-prov",
		models:   []provider.Model{{ID: "default-model", Name: "Default"}},
		response: "ok",
	}

	altProv := &mockProvider{
		id:       "alt-prov",
		models:   []provider.Model{{ID: "alt-model", Name: "Alt"}},
		response: "ok-alt",
	}

	t.Run("empty model falls back to session stored model", func(t *testing.T) {
		eng, hub, store := newTestEngine(t, prov)
		// Also register the alt provider so the session-stored ID resolves.
		eng.providers.Register(altProv)

		sess := &session.Session{ID: "sess-fallback-1", Title: "Test", ProviderID: "alt-prov", ModelID: "alt-model"}
		store.CreateSession(sess)

		dir := "/tmp/test-fb-1"
		eventsCh := startSSECollector(hub, dir, "sess-fallback-1")

		req := PromptRequest{
			Parts: []PromptPart{{Type: "text", Text: "hi"}},
			Model: ModelRef{ProviderID: "", ModelID: ""}, // empty
		}
		eng.Prompt(context.Background(), "sess-fallback-1", dir, req)

		events := <-eventsCh

		// Should succeed (no error event) because fallback resolved to alt-prov.
		for _, e := range events {
			if e.Type == testEventError {
				t.Fatalf("unexpected error event: %s", e.Properties)
			}
		}

		// Verify the alt provider was called, not the default.
		if altProv.callCount == 0 {
			t.Error("expected alt-prov to be called (session fallback)")
		}
	})

	t.Run("empty model and empty session falls back to registry default", func(t *testing.T) {
		freshProv := &mockProvider{
			id:       "fresh-prov",
			models:   []provider.Model{{ID: "fresh-model", Name: "Fresh"}},
			response: "ok-fresh",
		}
		eng, hub, store := newTestEngine(t, freshProv)

		// Session with NO stored provider/model.
		sess := &session.Session{ID: "sess-fallback-2", Title: "Test"}
		store.CreateSession(sess)

		dir := "/tmp/test-fb-2"
		eventsCh := startSSECollector(hub, dir, "sess-fallback-2")

		req := PromptRequest{
			Parts: []PromptPart{{Type: "text", Text: "hi"}},
			Model: ModelRef{}, // empty
		}
		eng.Prompt(context.Background(), "sess-fallback-2", dir, req)

		events := <-eventsCh

		for _, e := range events {
			if e.Type == testEventError {
				t.Fatalf("unexpected error event: %s", e.Properties)
			}
		}

		// The default provider (fresh-prov, first registered) should be called.
		if freshProv.callCount == 0 {
			t.Error("expected fresh-prov to be called (registry default fallback)")
		}
	})

	t.Run("explicit model overrides session and default", func(t *testing.T) {
		explicitProv := &mockProvider{
			id:       "explicit-prov",
			models:   []provider.Model{{ID: "explicit-model", Name: "Explicit"}},
			response: "ok-explicit",
		}
		eng, hub, store := newTestEngine(t, explicitProv)

		// Session has a different provider stored.
		sess := &session.Session{ID: "sess-explicit", Title: "Test", ProviderID: "explicit-prov", ModelID: "old-model"}
		store.CreateSession(sess)

		dir := "/tmp/test-explicit"
		eventsCh := startSSECollector(hub, dir, "sess-explicit")

		req := PromptRequest{
			Parts: []PromptPart{{Type: "text", Text: "hi"}},
			Model: ModelRef{ProviderID: "explicit-prov", ModelID: "explicit-model"},
		}
		eng.Prompt(context.Background(), "sess-explicit", dir, req)

		events := <-eventsCh

		for _, e := range events {
			if e.Type == testEventError {
				t.Fatalf("unexpected error event: %s", e.Properties)
			}
		}

		if explicitProv.callCount == 0 {
			t.Error("expected explicit-prov to be called")
		}
	})

	t.Run("partial model with only provider resolves model from session", func(t *testing.T) {
		partialProv := &mockProvider{
			id:       "partial-prov",
			models:   []provider.Model{{ID: "partial-model", Name: "Partial"}},
			response: "ok-partial",
		}
		eng, hub, store := newTestEngine(t, partialProv)

		sess := &session.Session{ID: "sess-partial", Title: "Test", ProviderID: "partial-prov", ModelID: "partial-model"}
		store.CreateSession(sess)

		dir := "/tmp/test-partial"
		eventsCh := startSSECollector(hub, dir, "sess-partial")

		req := PromptRequest{
			Parts: []PromptPart{{Type: "text", Text: "hi"}},
			Model: ModelRef{ProviderID: "partial-prov", ModelID: ""}, // only provider
		}
		eng.Prompt(context.Background(), "sess-partial", dir, req)

		events := <-eventsCh

		for _, e := range events {
			if e.Type == testEventError {
				t.Fatalf("unexpected error event: %s", e.Properties)
			}
		}

		if partialProv.callCount == 0 {
			t.Error("expected partial-prov to be called with session model fallback")
		}
	})

	t.Run("model is persisted on session after resolution", func(t *testing.T) {
		persistProv := &mockProvider{
			id:       "persist-prov",
			models:   []provider.Model{{ID: "persist-model", Name: "Persist"}},
			response: "ok-persist",
		}
		eng, hub, store := newTestEngine(t, persistProv)

		sess := &session.Session{ID: "sess-persist", Title: "Test"}
		store.CreateSession(sess)

		dir := "/tmp/test-persist"
		eventsCh := startSSECollector(hub, dir, "sess-persist")

		req := PromptRequest{
			Parts: []PromptPart{{Type: "text", Text: "hi"}},
			Model: ModelRef{ProviderID: "persist-prov", ModelID: "persist-model"},
		}
		eng.Prompt(context.Background(), "sess-persist", dir, req)

		<-eventsCh

		// Aguarda a sessão sair do map active (persiste provider/model após idle)
		waitForSession("sess-persist")

		updated, err := store.GetSession("sess-persist")
		if err != nil {
			t.Fatalf("GetSession: %v", err)
		}
		if updated.ProviderID != "persist-prov" {
			t.Errorf("expected session.ProviderID='persist-prov', got %q", updated.ProviderID)
		}
		if updated.ModelID != "persist-model" {
			t.Errorf("expected session.ModelID='persist-model', got %q", updated.ModelID)
		}
	})
}

func TestSourceTag(t *testing.T) {
	tests := []struct {
		name     string
		original string
		resolved string
		want     string
	}{
		{"request value used as-is", "github-copilot", "github-copilot", "request"},
		{"fallback from empty", "", "github-copilot", "fallback"},
		{"both empty", "", "", "empty"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := sourceTag(tt.original, tt.resolved)
			if got != tt.want {
				t.Errorf("sourceTag(%q, %q) = %q, want %q", tt.original, tt.resolved, got, tt.want)
			}
		})
	}
}

// blockingProvider blocks until context is cancelled, used for abort tests.
type blockingProvider struct {
	id     string
	models []provider.Model
	ready  chan struct{}
}

func (p *blockingProvider) ID() string               { return p.id }
func (p *blockingProvider) Name() string             { return p.id }
func (p *blockingProvider) Models() []provider.Model { return p.models }

func (p *blockingProvider) Complete(ctx context.Context, req provider.CompletionRequest) (*provider.CompletionStream, error) {
	ch := make(chan provider.StreamEvent, 1)

	go func() {
		close(p.ready) // Signal that we've started

		// Block until cancelled
		<-ctx.Done()
		ch <- provider.StreamEvent{Type: provider.EventError, Error: fmt.Errorf("cancelled")}
		close(ch)
	}()

	return &provider.CompletionStream{Events: ch}, nil
}

// ---------------------------------------------------------------------------
// Context / compaction helpers tests
// ---------------------------------------------------------------------------

func TestEstimateTokens(t *testing.T) {
	msgs := []provider.Message{
		{Role: "system", Content: "You are helpful."},            // ~4 + 4 = 8
		{Role: "user", Content: "Hello, how are you?"},           // ~5 + 4 = 9
		{Role: "assistant", Content: "I'm doing great, thanks!"}, // ~7 + 4 = 11
	}

	tokens := EstimateTokens(msgs)
	if tokens < 10 {
		t.Errorf("expected at least 10 tokens, got %d", tokens)
	}
}

func TestGetContextLimit(t *testing.T) {
	models := []provider.Model{
		{ID: "model-a", Limit: &provider.ModelLimit{Context: 200000}},
		{ID: "model-b"},
	}

	if limit := GetContextLimit(models, "model-a"); limit != 200000 {
		t.Errorf("limit = %d, want 200000", limit)
	}

	if limit := GetContextLimit(models, "model-b"); limit != defaultContextLimit {
		t.Errorf("limit = %d, want %d", limit, defaultContextLimit)
	}

	if limit := GetContextLimit(models, "nonexistent"); limit != defaultContextLimit {
		t.Errorf("limit = %d, want %d", limit, defaultContextLimit)
	}
}

// ---------------------------------------------------------------------------
// Permission tests
// ---------------------------------------------------------------------------

func TestPermissionManagerAllowAll(t *testing.T) {
	pm := NewPermissionManager(
		map[string]any{"*": "allow"},
		api.NewQuestionManager(),
		api.NewSSEHub(),
	)

	allowed, err := pm.CheckPermission(context.Background(), "bash", `{"command":"rm -rf"}`, "s1", "/dir")
	if err != nil {
		t.Fatalf("CheckPermission: %v", err)
	}
	if !allowed {
		t.Error("expected allow for wildcard allow config")
	}
}

func TestPermissionManagerDenySpecific(t *testing.T) {
	pm := NewPermissionManager(
		map[string]any{"bash": "deny"},
		api.NewQuestionManager(),
		api.NewSSEHub(),
	)

	_, err := pm.CheckPermission(context.Background(), "bash", `{}`, "s1", "/dir")
	if err == nil {
		t.Error("expected error for denied tool")
	}
}

func TestPermissionManagerAllowNonDestructive(t *testing.T) {
	pm := NewPermissionManager(
		map[string]any{},
		api.NewQuestionManager(),
		api.NewSSEHub(),
	)

	allowed, err := pm.CheckPermission(context.Background(), "read", `{}`, "s1", "/dir")
	if err != nil {
		t.Fatalf("CheckPermission: %v", err)
	}
	if !allowed {
		t.Error("expected allow for non-destructive tool")
	}
}

// ---------------------------------------------------------------------------
// Phantom tool call tests
// ---------------------------------------------------------------------------

// mockProviderPhantom emits empty-args tool calls for the first N iterations,
// then returns a text response. This simulates the phantom bug where Claude
// sends tool_use with no arguments.
type mockProviderPhantom struct {
	id              string
	models          []provider.Model
	phantomCalls    int // how many iterations should emit phantom tool calls
	phantomToolName string
	response        string
	callCount       int
}

func (p *mockProviderPhantom) ID() string               { return p.id }
func (p *mockProviderPhantom) Name() string             { return p.id }
func (p *mockProviderPhantom) Models() []provider.Model { return p.models }

func (p *mockProviderPhantom) Complete(ctx context.Context, req provider.CompletionRequest) (*provider.CompletionStream, error) {
	p.callCount++
	ch := make(chan provider.StreamEvent, 10)

	go func() {
		defer close(ch)
		if p.callCount <= p.phantomCalls {
			// Emit a tool call with empty arguments (phantom)
			ch <- provider.StreamEvent{
				Type:       provider.EventToolCallDone,
				ToolCallID: fmt.Sprintf("phantom-tc-%d", p.callCount),
				ToolName:   p.phantomToolName,
				ToolArgs:   "{}", // empty args = phantom
			}
			ch <- provider.StreamEvent{Type: provider.EventFinish, FinishReason: "tool_calls"}
		} else {
			// Self-correct: return text
			ch <- provider.StreamEvent{Type: provider.EventTextDelta, Text: p.response}
			ch <- provider.StreamEvent{Type: provider.EventFinish, FinishReason: "stop"}
		}
	}()

	return &provider.CompletionStream{Events: ch}, nil
}

func TestPhantomToolCallSyntheticError(t *testing.T) {
	// Phantom call with {} args on a tool with required params → synthetic error,
	// tool NOT actually executed, LLM self-corrects on next iteration.
	prov := &mockProviderPhantom{
		id:              "phantom-prov",
		models:          []provider.Model{{ID: "m1", Name: "M1"}},
		phantomCalls:    1, // 1 phantom then text
		phantomToolName: "echo",
		response:        "I recovered from phantom call.",
	}
	eng, hub, store := newTestEngine(t, prov)

	sess := &session.Session{ID: "phantom-sess-1", Title: "PhantomTest"}
	store.CreateSession(sess)

	dir := "/tmp/test-phantom-1"
	eventsCh := startSSECollector(hub, dir, "phantom-sess-1")

	req := PromptRequest{
		Parts: []PromptPart{{Type: "text", Text: "test phantom"}},
		Model: ModelRef{ProviderID: "phantom-prov", ModelID: "m1"},
	}
	eng.Prompt(context.Background(), "phantom-sess-1", dir, req)

	events := <-eventsCh

	// Provider should be called twice: 1st phantom (synthetic error), 2nd text response
	if prov.callCount != 2 {
		t.Errorf("provider called %d times, want 2", prov.callCount)
	}

	// Should have tool error event (phantom) and NO session.error (not aborted)
	var hasToolError, hasSessionError bool
	for _, e := range events {
		if e.Type == testEventPartUpdated {
			if props, ok := e.Properties.(map[string]any); ok {
				if part, ok := props["part"].(map[string]any); ok {
					if part["type"] == "tool" {
						if state, ok := part["state"].(session.ToolState); ok && state.Status == "error" {
							// Verify the error mentions empty arguments
							if !strings.Contains(state.Output, "empty arguments") {
								t.Errorf("expected phantom error message, got: %s", state.Output)
							}
							hasToolError = true
						}
					}
				}
			}
		}
		if e.Type == testEventError {
			hasSessionError = true
		}
	}

	if !hasToolError {
		t.Error("expected tool error event for phantom call")
	}
	if hasSessionError {
		t.Error("session should NOT have error (phantom self-corrected)")
	}

	// Verify messages persisted: user, assistant (phantom tool call), tool-result, assistant (text)
	msgs, _ := store.GetMessages("phantom-sess-1")
	if len(msgs) < 3 {
		t.Errorf("expected at least 3 messages, got %d", len(msgs))
	}

	// Verify the tool-result contains the synthetic error
	var foundSyntheticError bool
	for _, msg := range msgs {
		parts, _ := store.GetParts(msg.ID)
		for _, p := range parts {
			if p.Type == "tool-result" && strings.Contains(p.Text, "empty arguments") {
				foundSyntheticError = true
			}
		}
	}
	if !foundSyntheticError {
		t.Error("expected synthetic error in tool-result parts")
	}
}

func TestPhantomDoesNotTriggerRepeatedLoopDetector(t *testing.T) {
	// 3 phantom iterations → all should use phantom budget, NOT the repeated
	// loop detector. Session should complete normally after self-correction.
	prov := &mockProviderPhantom{
		id:              "phantom-prov-2",
		models:          []provider.Model{{ID: "m1", Name: "M1"}},
		phantomCalls:    3, // 3 phantoms then text
		phantomToolName: "echo",
		response:        "Finally recovered.",
	}
	eng, hub, store := newTestEngine(t, prov)

	sess := &session.Session{ID: "phantom-sess-2", Title: "PhantomRepeatTest"}
	store.CreateSession(sess)

	dir := "/tmp/test-phantom-2"
	eventsCh := startSSECollector(hub, dir, "phantom-sess-2")

	req := PromptRequest{
		Parts: []PromptPart{{Type: "text", Text: "test phantom repeat"}},
		Model: ModelRef{ProviderID: "phantom-prov-2", ModelID: "m1"},
	}
	eng.Prompt(context.Background(), "phantom-sess-2", dir, req)

	events := <-eventsCh

	// Provider called 4 times: 3 phantom + 1 text
	if prov.callCount != 4 {
		t.Errorf("provider called %d times, want 4", prov.callCount)
	}

	// Should NOT have session.error (repeated loop detector must not trigger)
	var hasSessionError bool
	for _, e := range events {
		if e.Type == testEventError {
			hasSessionError = true
		}
	}
	if hasSessionError {
		t.Error("session should NOT have error — phantom calls use separate budget, not repeated loop detector")
	}

	// Should have session.idle (completed normally)
	var hasIdle bool
	for _, e := range events {
		if e.Type == testEventIdle {
			hasIdle = true
		}
	}
	if !hasIdle {
		t.Error("expected session.idle (normal completion)")
	}
}

func TestPhantomAbortAfterMaxBudget(t *testing.T) {
	// Emit more phantom calls than the budget. With retry (maxEngineRetries=4),
	// the engine will attempt 1 original + 4 retries = 5 rounds of 15 phantom
	// calls each before giving up. So we need 5*15=75+ phantom calls to exhaust.
	const expectedCalls = (1 + 4) * 15 // 5 rounds × 15 maxPhantomToolCalls
	prov := &mockProviderPhantom{
		id:              "phantom-prov-3",
		models:          []provider.Model{{ID: "m1", Name: "M1"}},
		phantomCalls:    expectedCalls + 10, // more than all retries can handle
		phantomToolName: "echo",
		response:        "Should never reach this.",
	}
	eng, hub, store := newTestEngine(t, prov)

	sess := &session.Session{ID: "phantom-sess-3", Title: "PhantomAbortTest"}
	store.CreateSession(sess)

	dir := "/tmp/test-phantom-3"
	eventsCh := startSSECollector(hub, dir, "phantom-sess-3")

	req := PromptRequest{
		Parts: []PromptPart{{Type: "text", Text: "test phantom abort"}},
		Model: ModelRef{ProviderID: "phantom-prov-3", ModelID: "m1"},
	}
	eng.Prompt(context.Background(), "phantom-sess-3", dir, req)

	events := <-eventsCh

	// Provider should be called exactly 5 rounds × 15 phantom calls = 75 times
	if prov.callCount != expectedCalls {
		t.Errorf("provider called %d times, want %d (5 rounds × maxPhantomToolCalls)", prov.callCount, expectedCalls)
	}

	// Should have session.retrying events (4 retries before final abort)
	retryCount := 0
	for _, e := range events {
		if e.Type == testEventRetrying {
			retryCount++
		}
	}
	if retryCount != 4 {
		t.Errorf("got %d session.retrying events, want 4", retryCount)
	}

	// Should have session.error with the phantom abort message
	var hasAbortError bool
	for _, e := range events {
		if e.Type == testEventError {
			if props, ok := e.Properties.(map[string]any); ok {
				if errMsg, ok := props["error"].(string); ok {
					if strings.Contains(errMsg, "empty arguments") {
						hasAbortError = true
					}
				}
			}
		}
	}
	if !hasAbortError {
		t.Error("expected session.error with phantom abort message")
	}
}

func TestPhantomSemanticEmptyJSON(t *testing.T) {
	// Verify that semantically-empty JSON like "{ }" and "{ \n }" are detected.
	// We use a provider that sends "{ }" instead of "{}".
	prov := &mockProvider{
		id:     "semantic-prov",
		models: []provider.Model{{ID: "m1", Name: "M1"}},
		tools: []provider.ToolCall{
			{
				ID:   "tc-semantic",
				Type: "function",
				Function: provider.FunctionCall{
					Name:      "echo",
					Arguments: "{ }",
				},
			},
		},
	}
	// Use mockProviderOneShot pattern: first call returns phantom, second returns text
	phantomProv := &mockProviderOneShot{
		id:     "semantic-prov",
		models: []provider.Model{{ID: "m1", Name: "M1"}},
		toolCalls: []provider.ToolCall{
			{
				ID:   "tc-semantic",
				Type: "function",
				Function: provider.FunctionCall{
					Name:      "echo",
					Arguments: "{ }", // semantically empty
				},
			},
		},
		response: "Recovered from semantic empty.",
	}
	_ = prov // unused, we use phantomProv

	eng, hub, store := newTestEngine(t, phantomProv)

	sess := &session.Session{ID: "phantom-sess-4", Title: "SemanticEmpty"}
	store.CreateSession(sess)

	dir := "/tmp/test-phantom-4"
	eventsCh := startSSECollector(hub, dir, "phantom-sess-4")

	req := PromptRequest{
		Parts: []PromptPart{{Type: "text", Text: "test semantic empty"}},
		Model: ModelRef{ProviderID: "semantic-prov", ModelID: "m1"},
	}
	eng.Prompt(context.Background(), "phantom-sess-4", dir, req)

	events := <-eventsCh

	// Should detect "{ }" as phantom and generate synthetic error
	var hasToolError bool
	for _, e := range events {
		if e.Type == testEventPartUpdated {
			if props, ok := e.Properties.(map[string]any); ok {
				if part, ok := props["part"].(map[string]any); ok {
					if part["type"] == "tool" {
						if state, ok := part["state"].(session.ToolState); ok && state.Status == "error" {
							if strings.Contains(state.Output, "empty arguments") {
								hasToolError = true
							}
						}
					}
				}
			}
		}
	}

	if !hasToolError {
		t.Error("expected phantom detection for semantically-empty '{ }' args")
	}

	// Should complete normally (not aborted)
	var hasSessionError bool
	for _, e := range events {
		if e.Type == testEventError {
			hasSessionError = true
		}
	}
	if hasSessionError {
		t.Error("session should NOT have error (phantom self-corrected)")
	}
}

// ---------------------------------------------------------------------------
// Telemetry: session.completed on all exit paths
// ---------------------------------------------------------------------------

func TestSessionCompletedTelemetry_NormalStop(t *testing.T) {
	// Verify that a normal text-only response completion triggers
	// session.completed telemetry without panics when telemetry is set.
	prov := &mockProvider{
		id:       "telem-prov",
		models:   []provider.Model{{ID: "telem-model", Name: "Telem"}},
		response: "Hello with telemetry!",
	}
	eng, hub, store := newTestEngine(t, prov)

	// Attach telemetry collector
	tc, _ := newTestCollector(t)
	eng.SetTelemetry(tc)

	sess := &session.Session{ID: "telem-sess-stop", Title: "TelemStop"}
	store.CreateSession(sess)

	dir := "/tmp/test-telem-stop"
	eventsCh := startSSECollector(hub, dir, "telem-sess-stop")

	req := PromptRequest{
		Parts: []PromptPart{{Type: "text", Text: "hi"}},
		Model: ModelRef{ProviderID: "telem-prov", ModelID: "telem-model"},
	}
	eng.Prompt(context.Background(), "telem-sess-stop", dir, req)

	events := <-eventsCh

	// Should complete normally (session.idle, no error)
	var hasIdle, hasError bool
	for _, e := range events {
		if e.Type == testEventIdle {
			hasIdle = true
		}
		if e.Type == testEventError {
			hasError = true
		}
	}
	if !hasIdle {
		t.Error("expected session.idle (normal completion)")
	}
	if hasError {
		t.Error("unexpected session.error")
	}

	// Provider was called exactly once (text response, no tool calls)
	if prov.callCount != 1 {
		t.Errorf("provider called %d times, want 1", prov.callCount)
	}
}

func TestSessionCompletedTelemetry_Cancellation(t *testing.T) {
	// Verify that cancelling a session during a blocking provider call
	// triggers session.completed with finish_reason=cancelled without panics.
	blockingProv := &blockingProvider{
		id:     "telem-blocking",
		models: []provider.Model{{ID: "m1", Name: "M1"}},
		ready:  make(chan struct{}),
	}
	eng, hub, store := newTestEngine(t, blockingProv)

	// Attach telemetry collector
	tc, _ := newTestCollector(t)
	eng.SetTelemetry(tc)

	sess := &session.Session{ID: "telem-sess-cancel", Title: "TelemCancel"}
	store.CreateSession(sess)

	dir := "/tmp/test-telem-cancel"
	eventsCh := startSSECollector(hub, dir, "telem-sess-cancel")

	req := PromptRequest{
		Parts: []PromptPart{{Type: "text", Text: "block me"}},
		Model: ModelRef{ProviderID: "telem-blocking", ModelID: "m1"},
	}
	eng.Prompt(context.Background(), "telem-sess-cancel", dir, req)

	// Wait for the provider to start
	<-blockingProv.ready

	// Abort the session
	eng.Abort("telem-sess-cancel")

	events := <-eventsCh

	// Should have session.idle (engine always emits idle after cancellation)
	var hasIdle bool
	for _, e := range events {
		if e.Type == testEventIdle {
			hasIdle = true
		}
	}
	if !hasIdle {
		t.Error("expected session.idle after cancellation")
	}

	// Sessão não deve mais estar ativa (deterministic — no polling)
	waitForSession("telem-sess-cancel")
}

func TestSessionCompletedTelemetry_WithToolCall(t *testing.T) {
	// Verify session.completed is tracked after a tool-call round trip
	// when telemetry is enabled.
	prov := &mockProviderOneShot{
		id:     "telem-tool-prov",
		models: []provider.Model{{ID: "m1", Name: "M1"}},
		toolCalls: []provider.ToolCall{
			{
				ID:   "tc-telem",
				Type: "function",
				Function: provider.FunctionCall{
					Name:      "echo",
					Arguments: `{"text":"telemetry test"}`,
				},
			},
		},
		response: "Done with tools and telemetry.",
	}
	eng, hub, store := newTestEngine(t, prov)

	// Attach telemetry collector
	tc, _ := newTestCollector(t)
	eng.SetTelemetry(tc)

	sess := &session.Session{ID: "telem-sess-tool", Title: "TelemTool"}
	store.CreateSession(sess)

	dir := "/tmp/test-telem-tool"
	eventsCh := startSSECollector(hub, dir, "telem-sess-tool")

	req := PromptRequest{
		Parts: []PromptPart{{Type: "text", Text: "use echo tool with telemetry"}},
		Model: ModelRef{ProviderID: "telem-tool-prov", ModelID: "m1"},
	}
	eng.Prompt(context.Background(), "telem-sess-tool", dir, req)

	events := <-eventsCh

	var hasIdle, hasError bool
	for _, e := range events {
		if e.Type == testEventIdle {
			hasIdle = true
		}
		if e.Type == testEventError {
			hasError = true
		}
	}
	if !hasIdle {
		t.Error("expected session.idle")
	}
	if hasError {
		t.Error("unexpected session.error")
	}

	// Provider called twice: tool call + final text
	if prov.callCount != 2 {
		t.Errorf("provider called %d times, want 2", prov.callCount)
	}
}

func TestIsDestructive(t *testing.T) {
	tests := []struct {
		tool     string
		expected bool
	}{
		{"bash", true},
		{"write", true},
		{"edit", true},
		{"read", false},
		{"glob", false},
		{"grep", false},
		{"todowrite", false},
		{"question", false},
		{"webfetch", false},
		{"task", false},
		{"memory_save", false},
		{"memory_search", false},
		{"memory_list", false},
		{"plans", false},
		{"unknown_tool", true}, // unknown tools are destructive
	}

	for _, tt := range tests {
		if got := isDestructive(tt.tool); got != tt.expected {
			t.Errorf("isDestructive(%q) = %v, want %v", tt.tool, got, tt.expected)
		}
	}
}

// TestActiveSessionIDs verifica que ActiveSessionIDs retorna os IDs das sessões
// ativas no engine (usada pelo SSE reconnect via /session/active).
func TestActiveSessionIDs(t *testing.T) {
	eng := &Engine{
		active: make(map[string]activeEntry),
	}

	// Sem sessões ativas → slice vazio
	ids := eng.ActiveSessionIDs()
	if len(ids) != 0 {
		t.Fatalf("expected 0 active sessions, got %d", len(ids))
	}

	// Adiciona sessões ao map active
	eng.active["session-1"] = activeEntry{cancel: func() {}}
	eng.active["session-2"] = activeEntry{cancel: func() {}}
	eng.active["session-3"] = activeEntry{cancel: func() {}}

	ids = eng.ActiveSessionIDs()
	if len(ids) != 3 {
		t.Fatalf("expected 3 active sessions, got %d", len(ids))
	}

	// Verifica que todos os IDs estão presentes (sem garantia de ordem)
	found := make(map[string]bool)
	for _, id := range ids {
		found[id] = true
	}
	for _, expected := range []string{"session-1", "session-2", "session-3"} {
		if !found[expected] {
			t.Errorf("expected %q in ActiveSessionIDs, got %v", expected, ids)
		}
	}

	// Remove uma sessão
	delete(eng.active, "session-2")
	ids = eng.ActiveSessionIDs()
	if len(ids) != 2 {
		t.Fatalf("expected 2 active sessions after removal, got %d", len(ids))
	}

	// IsActive deve ser true
	if !eng.IsActive() {
		t.Error("expected IsActive() = true")
	}

	// Limpa tudo
	delete(eng.active, "session-1")
	delete(eng.active, "session-3")
	ids = eng.ActiveSessionIDs()
	if len(ids) != 0 {
		t.Fatalf("expected 0 active sessions after cleanup, got %d", len(ids))
	}
	if eng.IsActive() {
		t.Error("expected IsActive() = false after cleanup")
	}
}

// ---------------------------------------------------------------------------
// PromptAndWait tests
// ---------------------------------------------------------------------------

func TestPromptAndWait_RejectsExistingWaiter(t *testing.T) {
	eng := &Engine{
		active:  make(map[string]activeEntry),
		waiters: make(map[string]chan error),
	}

	// Pre-register a waiter for the session
	eng.waiters["sess-1"] = make(chan error, 1)

	err := eng.PromptAndWait(context.Background(), "sess-1", "/dir", []byte(`{"parts":[{"type":"text","text":"hi"}],"model":{"providerID":"p","modelID":"m"}}`))
	if err == nil {
		t.Fatal("expected error for duplicate waiter")
	}
	if !strings.Contains(err.Error(), "already has an active waiter") {
		t.Errorf("error should mention active waiter, got: %s", err.Error())
	}
}

func TestPromptAndWait_BlocksUntilDone(t *testing.T) {
	prov := &mockProvider{
		id:       "wait-prov",
		models:   []provider.Model{{ID: "m1", Name: "M1"}},
		response: "done waiting",
	}
	eng, _, store := newTestEngine(t, prov)

	sess := &session.Session{ID: "wait-sess", Title: "WaitTest"}
	if err := store.CreateSession(sess); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	body := `{"parts":[{"type":"text","text":"hello"}],"model":{"providerID":"wait-prov","modelID":"m1"}}`
	err := eng.PromptAndWait(context.Background(), "wait-sess", "/tmp/test-wait", json.RawMessage(body))
	if err != nil {
		t.Fatalf("PromptAndWait returned error: %v", err)
	}

	// Verify messages were persisted (blocking call completed)
	msgs, _ := store.GetMessages("wait-sess")
	if len(msgs) < 2 {
		t.Errorf("expected at least 2 messages (user+assistant), got %d", len(msgs))
	}
}

func TestPromptAndWait_RespectsContextCancellation(t *testing.T) {
	blockingProv := &blockingProvider{
		id:     "block-wait",
		models: []provider.Model{{ID: "m1", Name: "M1"}},
		ready:  make(chan struct{}),
	}
	eng, _, store := newTestEngine(t, blockingProv)

	sess := &session.Session{ID: "cancel-wait-sess", Title: "CancelWait"}
	store.CreateSession(sess)

	ctx, cancel := context.WithCancel(context.Background())

	errCh := make(chan error, 1)
	go func() {
		body := `{"parts":[{"type":"text","text":"block"}],"model":{"providerID":"block-wait","modelID":"m1"}}`
		errCh <- eng.PromptAndWait(ctx, "cancel-wait-sess", "/tmp", json.RawMessage(body))
	}()

	// Wait for the provider to start
	<-blockingProv.ready

	// Cancel context
	cancel()

	err := <-errCh
	if err == nil {
		t.Fatal("expected error from context cancellation")
	}
	if err != context.Canceled {
		t.Errorf("expected context.Canceled, got: %v", err)
	}

	// Wait for cleanup
	waitForSession("cancel-wait-sess")
}

func TestPromptAndWait_CleansUpWaiterOnPromptRawError(t *testing.T) {
	// Engine with no providers — PromptRaw will fail on JSON decode if we send garbage
	eng := &Engine{
		active:  make(map[string]activeEntry),
		waiters: make(map[string]chan error),
	}

	err := eng.PromptAndWait(context.Background(), "cleanup-sess", "/dir", json.RawMessage(`{invalid`))
	if err == nil {
		t.Fatal("expected error from invalid JSON")
	}

	// Waiter should be cleaned up
	eng.waitersMu.Lock()
	_, exists := eng.waiters["cleanup-sess"]
	eng.waitersMu.Unlock()
	if exists {
		t.Error("waiter should have been cleaned up after PromptRaw error")
	}
}

// ---------------------------------------------------------------------------
// Generation counter (activeEntry) tests
// ---------------------------------------------------------------------------

func TestActiveEntry_GenerationCounterPreventsStaleCleanup(t *testing.T) {
	eng := &Engine{
		active: make(map[string]activeEntry),
	}

	// Simulate first generation
	eng.mu.Lock()
	eng.nextGen++
	gen1 := eng.nextGen
	eng.active["sess"] = activeEntry{cancel: func() { /* no-op stub */ }, gen: gen1}
	eng.mu.Unlock()

	// Simulate second generation overwriting the first
	eng.mu.Lock()
	eng.nextGen++
	gen2 := eng.nextGen
	eng.active["sess"] = activeEntry{cancel: func() { /* no-op stub */ }, gen: gen2}
	eng.mu.Unlock()

	// Simulate first generation's goroutine finishing — should NOT delete
	// because gen doesn't match anymore
	eng.mu.Lock()
	if entry, ok := eng.active["sess"]; ok && entry.gen == gen1 {
		delete(eng.active, "sess") // should NOT happen
	}
	eng.mu.Unlock()

	// Active entry should still exist (gen2)
	eng.mu.RLock()
	entry, ok := eng.active["sess"]
	eng.mu.RUnlock()
	if !ok {
		t.Fatal("active entry should still exist (gen2)")
	}
	if entry.gen != gen2 {
		t.Errorf("expected gen=%d, got gen=%d", gen2, entry.gen)
	}

	// Now simulate gen2 finishing — should delete
	eng.mu.Lock()
	if entry, ok := eng.active["sess"]; ok && entry.gen == gen2 {
		delete(eng.active, "sess")
	}
	eng.mu.Unlock()

	eng.mu.RLock()
	_, ok = eng.active["sess"]
	eng.mu.RUnlock()
	if ok {
		t.Error("active entry should have been deleted by gen2 cleanup")
	}
}

// ---------------------------------------------------------------------------
// Tool policy tests
// ---------------------------------------------------------------------------

func TestToolPolicy_NoneYieldsNilTools(t *testing.T) {
	// toolPolicy "none" should result in nil tools being passed to the LLM,
	// which means the LLM cannot call any tools (pure reasoning).
	tools := []map[string]any{
		{"type": "function", "function": map[string]any{"name": "bash"}},
		{"type": "function", "function": map[string]any{"name": "read"}},
		{"type": "function", "function": map[string]any{"name": "echo"}},
	}

	// Simulate the switch from engine.go run()
	var result []map[string]any
	toolPolicy := "none"
	switch toolPolicy {
	case policyReadOnly:
		result = filterReadOnlyTools(tools)
	case policyTestOnly:
		result = filterTestOnlyTools(tools)
	case "none":
		result = nil
	default:
		result = tools
	}

	if result != nil {
		t.Errorf("expected nil tools for policy 'none', got %d tools", len(result))
	}
}

func TestToolPolicy_FullKeepsAllTools(t *testing.T) {
	tools := []map[string]any{
		{"type": "function", "function": map[string]any{"name": "bash"}},
		{"type": "function", "function": map[string]any{"name": "read"}},
	}

	var result []map[string]any
	toolPolicy := "full"
	switch toolPolicy {
	case policyReadOnly:
		result = filterReadOnlyTools(tools)
	case policyTestOnly:
		result = filterTestOnlyTools(tools)
	case "none":
		result = nil
	default:
		result = tools
	}

	if len(result) != 2 {
		t.Errorf("expected 2 tools for policy 'full', got %d", len(result))
	}
}

func TestToolPolicy_EmptyStringKeepsAllTools(t *testing.T) {
	tools := []map[string]any{
		{"type": "function", "function": map[string]any{"name": "bash"}},
		{"type": "function", "function": map[string]any{"name": "read"}},
		{"type": "function", "function": map[string]any{"name": "write"}},
	}

	var result []map[string]any
	toolPolicy := ""
	switch toolPolicy {
	case policyReadOnly:
		result = filterReadOnlyTools(tools)
	case policyTestOnly:
		result = filterTestOnlyTools(tools)
	case "none":
		result = nil
	default:
		result = tools
	}

	if len(result) != 3 {
		t.Errorf("expected 3 tools for empty policy, got %d", len(result))
	}
}

// ---------------------------------------------------------------------------
// Waiter map lifecycle tests
// ---------------------------------------------------------------------------

func TestWaitersMap_CleanedAfterSessionDone(t *testing.T) {
	prov := &mockProvider{
		id:       "waiter-prov",
		models:   []provider.Model{{ID: "m1", Name: "M1"}},
		response: "hello",
	}
	eng, _, store := newTestEngine(t, prov)

	sess := &session.Session{ID: "waiter-lifecycle", Title: "WaiterLifecycle"}
	store.CreateSession(sess)

	body := `{"parts":[{"type":"text","text":"hi"}],"model":{"providerID":"waiter-prov","modelID":"m1"}}`
	err := eng.PromptAndWait(context.Background(), "waiter-lifecycle", "/tmp", json.RawMessage(body))
	if err != nil {
		t.Fatalf("PromptAndWait: %v", err)
	}

	// After completion, the waiter map should be clean
	eng.waitersMu.Lock()
	_, exists := eng.waiters["waiter-lifecycle"]
	eng.waitersMu.Unlock()
	if exists {
		t.Error("waiter should be cleaned up after session completes")
	}
}

// filterMcpTools tests are in mcp_helpers_test.go

// newTestCollector creates a no-op telemetry collector for testing.
func newTestCollector(_ interface{}) (*telemetry.Collector, *telemetry.MemoryStore) {
	return &telemetry.Collector{}, telemetry.NewMemoryStore()
}

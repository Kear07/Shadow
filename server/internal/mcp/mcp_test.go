package mcp

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/kear07/ghost-server/internal/config"
	"github.com/kear07/ghost-server/internal/testutil"
)

// ---------------------------------------------------------------------------
// Manager unit tests
// ---------------------------------------------------------------------------

func TestNewManager(t *testing.T) {
	configs := map[string]config.MCPConfig{
		"test": {Command: config.StringOrArray{"echo"}},
	}
	mgr := NewManager(configs, t.TempDir())
	if mgr == nil {
		t.Fatal("expected non-nil manager")
	}
}

func TestManagerListEmpty(t *testing.T) {
	mgr := NewManager(map[string]config.MCPConfig{}, t.TempDir())
	list := mgr.List()
	if len(list) != 0 {
		t.Errorf("len = %d, want 0", len(list))
	}
}

func TestManagerListDisconnected(t *testing.T) {
	configs := map[string]config.MCPConfig{
		"server-a": {Command: config.StringOrArray{"node"}},
		"server-b": {Command: config.StringOrArray{"python"}},
	}
	mgr := NewManager(configs, t.TempDir())

	list := mgr.List()
	if len(list) != 2 {
		t.Fatalf("len = %d, want 2", len(list))
	}

	for _, s := range list {
		if s.Status != StatusDisconnected {
			t.Errorf("server %q status = %q, want %q", s.Key, s.Status, StatusDisconnected)
		}
	}
}

func TestManagerDisconnectNotConnected(t *testing.T) {
	mgr := NewManager(map[string]config.MCPConfig{}, t.TempDir())
	err := mgr.Disconnect("nonexistent")
	if err == nil {
		t.Error("expected error for disconnecting non-connected server")
	}
}

func TestManagerAllToolsEmpty(t *testing.T) {
	mgr := NewManager(map[string]config.MCPConfig{}, t.TempDir())
	tools := mgr.AllTools()
	if len(tools) != 0 {
		t.Errorf("expected 0 tools, got %d", len(tools))
	}
}

// ---------------------------------------------------------------------------
// IsMCPTool / splitMCPToolName tests
// ---------------------------------------------------------------------------

func TestIsMCPTool(t *testing.T) {
	tests := []struct {
		name     string
		expected bool
	}{
		{"server__tool_name", true},
		{"bash", false},
		{"read", false},
		{"mcp__list_files", true},
		{"foo__bar__baz", true}, // contains __
	}

	for _, tt := range tests {
		if got := IsMCPTool(tt.name); got != tt.expected {
			t.Errorf("IsMCPTool(%q) = %v, want %v", tt.name, got, tt.expected)
		}
	}
}

func TestSplitMCPToolName(t *testing.T) {
	parts := splitMCPToolName("server__tool")
	if len(parts) != 2 || parts[0] != "server" || parts[1] != "tool" {
		t.Errorf("split = %v, want [server tool]", parts)
	}

	parts = splitMCPToolName("notmcp")
	if len(parts) != 1 || parts[0] != "notmcp" {
		t.Errorf("split = %v, want [notmcp]", parts)
	}

	// Double underscore in tool name
	parts = splitMCPToolName("server__tool__extra")
	if len(parts) != 2 || parts[0] != "server" || parts[1] != "tool__extra" {
		t.Errorf("split = %v, want [server tool__extra]", parts)
	}
}

// ---------------------------------------------------------------------------
// MCPToolRef tests
// ---------------------------------------------------------------------------

func TestMCPToolRefFullName(t *testing.T) {
	ref := MCPToolRef{
		ServerKey: "myserver",
		Tool:      MCPTool{Name: "list_files"},
	}
	if ref.FullName() != "myserver__list_files" {
		t.Errorf("FullName = %q, want %q", ref.FullName(), "myserver__list_files")
	}
}

func TestMCPToolRefFullNameSanitized(t *testing.T) {
	// Server keys with spaces or special chars must be sanitized so that
	// tool names are valid OpenAI function names (^[a-zA-Z0-9_-]+$).
	ref := MCPToolRef{
		ServerKey: "Hitbaker DSL",
		Tool:      MCPTool{Name: "list_components"},
	}
	got := ref.FullName()
	want := "Hitbaker_DSL__list_components"
	if got != want {
		t.Errorf("FullName = %q, want %q", got, want)
	}

	// Tool names with special chars should also be sanitized.
	ref2 := MCPToolRef{
		ServerKey: "my server!",
		Tool:      MCPTool{Name: "do.stuff"},
	}
	got2 := ref2.FullName()
	want2 := "my_server___do_stuff"
	if got2 != want2 {
		t.Errorf("FullName = %q, want %q", got2, want2)
	}
}

func TestMCPToolRefOpenAITool(t *testing.T) {
	ref := MCPToolRef{
		ServerKey: "myserver",
		Tool: MCPTool{
			Name:        "do_stuff",
			Description: "Does things",
			InputSchema: []byte(`{"type":"object","properties":{"path":{"type":"string"}}}`),
		},
	}

	oai := ref.OpenAITool()
	if oai["type"] != "function" {
		t.Errorf("type = %v, want 'function'", oai["type"])
	}

	fn, ok := oai["function"].(map[string]any)
	if !ok {
		t.Fatal("expected function map")
	}
	if fn["name"] != "myserver__do_stuff" {
		t.Errorf("name = %v, want 'myserver__do_stuff'", fn["name"])
	}
	if fn["description"] != "Does things" {
		t.Errorf("description = %v", fn["description"])
	}
}

// ---------------------------------------------------------------------------
// isSessionError tests
// ---------------------------------------------------------------------------

func TestIsSessionError(t *testing.T) {
	tests := []struct {
		err    string
		expect bool
	}{
		{"http 404: not found", true},
		{"http 410: gone", true},
		{"No session found", true},
		{"session not found", true},
		{"session expired", true},
		{"expired session", true},
		{"missing session", true},
		{"invalid session", true},
		{"invalid JSON", false},
		{"http 500: internal server error", false},
		{"connection refused", false},
		{"created new session abc123", false}, // generic "session" should NOT match
		{"error in session handler", false},   // generic "session" should NOT match
	}

	for _, tt := range tests {
		err := fmt.Errorf("%s", tt.err)
		if got := isSessionError(err); got != tt.expect {
			t.Errorf("isSessionError(%q) = %v, want %v", tt.err, got, tt.expect)
		}
	}

	if isSessionError(nil) {
		t.Error("isSessionError(nil) should be false")
	}
}

func TestMCPToolRefOpenAIToolNilSchema(t *testing.T) {
	ref := MCPToolRef{
		ServerKey: "s",
		Tool:      MCPTool{Name: "t"},
	}

	oai := ref.OpenAITool()
	fn := oai["function"].(map[string]any)
	params := fn["parameters"].(map[string]any)
	if params["type"] != "object" {
		t.Error("expected default object schema when InputSchema is nil")
	}
}

// ---------------------------------------------------------------------------
// connectWithRetry tests
// ---------------------------------------------------------------------------

// newMCPTestServer creates an httptest server that simulates an MCP server.
// It fails the first `failCount` initialize requests with 503, then succeeds
// with a valid MCP initialize response.
func newMCPTestServer(failCount int) (*httptest.Server, *atomic.Int32) {
	var attempts atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		n := int(attempts.Add(1))

		// Parse the JSON-RPC request
		var req struct {
			Method string `json:"method"`
			ID     int64  `json:"id"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "bad request", http.StatusBadRequest)
			return
		}

		if n <= failCount {
			http.Error(w, "service unavailable", http.StatusServiceUnavailable)
			return
		}

		// Success: respond based on method
		w.Header().Set("Content-Type", "application/json")
		switch req.Method {
		case "initialize":
			resp := map[string]any{
				"jsonrpc": "2.0",
				"id":      req.ID,
				"result": map[string]any{
					"serverInfo":   map[string]any{"name": "test-server", "version": "1.0"},
					"capabilities": map[string]any{},
				},
			}
			json.NewEncoder(w).Encode(resp)
		case "notifications/initialized":
			// No response needed for notification, but our client sends it as request
			resp := map[string]any{"jsonrpc": "2.0", "id": req.ID, "result": map[string]any{}}
			json.NewEncoder(w).Encode(resp)
		case "tools/list":
			resp := map[string]any{
				"jsonrpc": "2.0",
				"id":      req.ID,
				"result":  map[string]any{"tools": []any{}},
			}
			json.NewEncoder(w).Encode(resp)
		default:
			resp := map[string]any{"jsonrpc": "2.0", "id": req.ID, "result": map[string]any{}}
			json.NewEncoder(w).Encode(resp)
		}
	}))
	return srv, &attempts
}

// fastDelays are millisecond-scale delays used in tests to avoid slow backoff waits.
var fastDelays = []time.Duration{10 * time.Millisecond, 20 * time.Millisecond, 40 * time.Millisecond, 80 * time.Millisecond, 160 * time.Millisecond}

func TestConnectWithRetry_SucceedsAfterFailures(t *testing.T) {
	// Server fails first 2 attempts, then succeeds
	srv, attempts := newMCPTestServer(2)
	defer srv.Close()

	mgr := NewManager(map[string]config.MCPConfig{
		"remote-test": {URL: srv.URL},
	}, t.TempDir())
	mgr.retryDelays = fastDelays

	retryDone, waitRetryDone := testutil.Signal()
	mgr.onRetryDone = func(string) { retryDone() }

	ctx := context.Background()

	// First Connect call fails (server rejects first 2)
	err := mgr.Connect(ctx, "remote-test")
	if err == nil {
		t.Fatal("expected first Connect to fail")
	}

	go mgr.connectWithRetry(ctx, "remote-test")

	testutil.WaitSignal(t, waitRetryDone, "connectWithRetry did not complete")

	// Verify the server is now connected
	mgr.mu.RLock()
	status := mgr.status["remote-test"]
	mgr.mu.RUnlock()

	if status == nil || status.Status != StatusConnected {
		t.Errorf("expected status Connected, got %v", status)
	}

	// Should have been called: 1 (initial) + at least 1 retry
	totalAttempts := int(attempts.Load())
	if totalAttempts < 3 {
		t.Errorf("expected at least 3 total attempts (1 initial + 2 retries to pass failure count), got %d", totalAttempts)
	}
}

func TestConnectWithRetry_RespectsContextCancellation(t *testing.T) {
	// Server always fails
	srv, _ := newMCPTestServer(9999)
	defer srv.Close()

	mgr := NewManager(map[string]config.MCPConfig{
		"remote-cancel": {URL: srv.URL},
	}, t.TempDir())
	// Long delays so the context cancellation wins the select race.
	mgr.retryDelays = []time.Duration{time.Hour}

	retryDone, waitRetryDone := testutil.Signal()
	mgr.onRetryDone = func(string) { retryDone() }

	ctx, cancel := context.WithCancel(context.Background())
	// Cancel immediately — connectWithRetry's select picks ctx.Done().
	cancel()

	go mgr.connectWithRetry(ctx, "remote-cancel")

	testutil.WaitSignal(t, waitRetryDone, "connectWithRetry should have been cancelled")

	// Status should NOT be connected
	mgr.mu.RLock()
	status := mgr.status["remote-cancel"]
	mgr.mu.RUnlock()

	if status != nil && status.Status == StatusConnected {
		t.Error("expected server NOT to be connected after context cancellation")
	}
}

func TestConnectWithRetry_StopsWhenServerDisabled(t *testing.T) {
	// Server always fails — disable it before starting retry
	srv, _ := newMCPTestServer(9999)
	defer srv.Close()

	mgr := NewManager(map[string]config.MCPConfig{
		"remote-disable": {URL: srv.URL},
	}, t.TempDir())
	mgr.retryDelays = []time.Duration{time.Hour, time.Hour}

	retryDone, waitRetryDone := testutil.Signal()
	mgr.onRetryDone = func(string) { retryDone() }

	// Disable the config before connectWithRetry starts — the config
	// check at the top of each retry iteration will see it and exit.
	mgr.mu.Lock()
	disabled := false
	mgr.configs["remote-disable"] = config.MCPConfig{URL: srv.URL, Enabled: &disabled}
	mgr.mu.Unlock()

	ctx := context.Background()
	go mgr.connectWithRetry(ctx, "remote-disable")

	testutil.WaitSignal(t, waitRetryDone, "connectWithRetry should have stopped when server was disabled")
}

func TestConnectAll_DoesNotRetryLocalServers(t *testing.T) {
	// A local server with a bogus command that will fail to connect
	mgr := NewManager(map[string]config.MCPConfig{
		"local-fail": {Command: config.StringOrArray{"__nonexistent_command_12345__"}},
	}, t.TempDir())
	mgr.retryDelays = fastDelays

	allDone, waitAllDone := testutil.Signal()
	mgr.onConnectAllDone = func(string) { allDone() }

	ctx := context.Background()
	mgr.ConnectAll(ctx)

	// Wait for the single goroutine to finish
	testutil.WaitSignal(t, waitAllDone, "ConnectAll goroutine did not finish")

	// The server should be in error state, not "connecting" (no retry loop)
	mgr.mu.RLock()
	status := mgr.status["local-fail"]
	mgr.mu.RUnlock()

	if status != nil && status.Status == StatusConnecting {
		t.Error("local server should not be stuck in 'connecting' state (no retry)")
	}
}

func TestConnectAll_RetriesRemoteServers(t *testing.T) {
	// Server fails first request, then succeeds
	srv, attempts := newMCPTestServer(1)
	defer srv.Close()

	mgr := NewManager(map[string]config.MCPConfig{
		"remote-retry": {URL: srv.URL},
	}, t.TempDir())
	mgr.retryDelays = fastDelays

	// onConnectAllDone fires AFTER connectWithRetry completes (for remote servers)
	allDone, waitAllDone := testutil.Signal()
	mgr.onConnectAllDone = func(string) { allDone() }

	ctx := context.Background()
	mgr.ConnectAll(ctx)

	testutil.WaitSignal(t, waitAllDone, "remote server retry did not complete")

	mgr.mu.RLock()
	s := mgr.status["remote-retry"]
	mgr.mu.RUnlock()

	if s == nil || s.Status != StatusConnected {
		t.Fatalf("expected status Connected, got %v", s)
	}

	// Verify there were retries (more than 1 attempt)
	total := int(attempts.Load())
	if total < 2 {
		t.Errorf("expected at least 2 attempts (initial + retry), got %d", total)
	}
}

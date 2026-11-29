package mcp

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/kear07/ghost-server/internal/config"
)

// ---------------------------------------------------------------------------
// reconnectBackoff tests
// ---------------------------------------------------------------------------

func TestReconnectBackoff(t *testing.T) {
	tests := []struct {
		attempt  int
		expected time.Duration
	}{
		{0, 1 * time.Second},   // 1s * 2^0 = 1s
		{1, 2 * time.Second},   // 1s * 2^1 = 2s
		{2, 4 * time.Second},   // 1s * 2^2 = 4s
		{3, 8 * time.Second},   // 1s * 2^3 = 8s
		{4, 16 * time.Second},  // 1s * 2^4 = 16s
		{5, 30 * time.Second},  // 1s * 2^5 = 32s → capped at 30s
		{10, 30 * time.Second}, // any high value → capped at 30s
	}

	for _, tt := range tests {
		got := reconnectBackoff(tt.attempt)
		if got != tt.expected {
			t.Errorf("reconnectBackoff(%d) = %v, want %v", tt.attempt, got, tt.expected)
		}
	}
}

// ---------------------------------------------------------------------------
// StdioClient unit tests (no subprocess)
// ---------------------------------------------------------------------------

func TestStdioClientCloseIdempotent(t *testing.T) {
	c := NewStdioClient("test", "echo", nil, nil)
	// Close a never-connected client should not panic
	err := c.Close()
	if err != nil {
		t.Errorf("first close: %v", err)
	}
	// Second close should be a no-op
	err = c.Close()
	if err != nil {
		t.Errorf("second close: %v", err)
	}
}

func TestStdioClientDrainPending(t *testing.T) {
	c := NewStdioClient("test", "echo", nil, nil)

	// Simulate pending requests
	ch1 := make(chan Response, 1)
	ch2 := make(chan Response, 1)
	c.pendingMu.Lock()
	c.pending[1] = ch1
	c.pending[2] = ch2
	c.pendingMu.Unlock()

	c.drainPending("test crash")

	// Both channels should have received error responses
	resp1 := <-ch1
	if resp1.Error == nil || resp1.Error.Message != "test crash" {
		t.Errorf("ch1 error = %v, want 'test crash'", resp1.Error)
	}
	resp2 := <-ch2
	if resp2.Error == nil || resp2.Error.Message != "test crash" {
		t.Errorf("ch2 error = %v, want 'test crash'", resp2.Error)
	}

	// Pending map should be empty
	c.pendingMu.Lock()
	remaining := len(c.pending)
	c.pendingMu.Unlock()
	if remaining != 0 {
		t.Errorf("pending count = %d, want 0", remaining)
	}
}

func TestStdioClientToolsThreadSafe(t *testing.T) {
	c := NewStdioClient("test", "echo", nil, nil)

	tools := []MCPTool{
		{Name: "tool1", Description: "first"},
		{Name: "tool2", Description: "second"},
	}

	// Write tools
	c.toolsMu.Lock()
	c.tools = tools
	c.toolsMu.Unlock()

	// Read tools
	got := c.Tools()
	if len(got) != 2 {
		t.Errorf("len(Tools()) = %d, want 2", len(got))
	}
	if got[0].Name != "tool1" {
		t.Errorf("Tools()[0].Name = %q, want %q", got[0].Name, "tool1")
	}
}

func TestStdioClientRestartCounters(t *testing.T) {
	c := NewStdioClient("test", "echo", nil, nil)

	if c.RestartCount() != 0 {
		t.Errorf("initial RestartCount = %d, want 0", c.RestartCount())
	}
	if c.LastRestart() != 0 {
		t.Errorf("initial LastRestart = %d, want 0", c.LastRestart())
	}

	c.restartCount.Add(1)
	c.lastRestart.Store(time.Now().Unix())

	if c.RestartCount() != 1 {
		t.Errorf("RestartCount = %d, want 1", c.RestartCount())
	}
	if c.LastRestart() == 0 {
		t.Error("LastRestart should not be 0 after setting")
	}
}

// ---------------------------------------------------------------------------
// handleNotification tests
// ---------------------------------------------------------------------------

func TestHandleNotificationToolsChanged(t *testing.T) {
	c := NewStdioClient("test", "echo", nil, nil)
	c.done = make(chan struct{})

	// Ensure it doesn't panic on tools/list_changed (it'll fail to call since no process,
	// but should not crash)
	raw := []byte(`{"jsonrpc":"2.0","method":"notifications/tools/list_changed"}`)
	c.handleNotification(raw)
	// Just verifying no panic — the goroutine launched by handleNotification
	// will fail gracefully since there's no connected process.
}

func TestHandleNotificationUnknownMethod(t *testing.T) {
	c := NewStdioClient("test", "echo", nil, nil)

	// Should silently ignore unknown notifications
	raw := []byte(`{"jsonrpc":"2.0","method":"notifications/resources/list_changed"}`)
	c.handleNotification(raw)
	// No panic = pass
}

func TestHandleNotificationInvalidJSON(t *testing.T) {
	c := NewStdioClient("test", "echo", nil, nil)

	// Should silently ignore invalid JSON
	raw := []byte(`not json at all`)
	c.handleNotification(raw)
	// No panic = pass
}

// ---------------------------------------------------------------------------
// Manager with mock Client tests
// ---------------------------------------------------------------------------

// mockClient implements the Client interface for testing.
type mockClient struct {
	name       string
	tools      []MCPTool
	serverInfo *InitializeResult
	connectErr error
	callErr    error
	callResult *CallToolResult
	closed     bool
}

func (m *mockClient) Connect(ctx context.Context) error { return m.connectErr }
func (m *mockClient) Close() error                      { m.closed = true; return nil }
func (m *mockClient) Name() string                      { return m.name }
func (m *mockClient) Tools() []MCPTool                  { return m.tools }
func (m *mockClient) ServerInfoResult() *InitializeResult { return m.serverInfo }
func (m *mockClient) CallTool(ctx context.Context, name string, args json.RawMessage) (*CallToolResult, error) {
	if m.callErr != nil {
		return nil, m.callErr
	}
	return m.callResult, nil
}

func TestManagerWithMockClient(t *testing.T) {
	mgr := NewManager(map[string]config.MCPConfig{}, t.TempDir())

	mock := &mockClient{
		name: "test-server",
		tools: []MCPTool{
			{Name: "tool_a", Description: "Tool A"},
			{Name: "tool_b", Description: "Tool B"},
		},
		serverInfo: &InitializeResult{
			ServerInfo: ServerInfo{Name: "TestServer", Version: "1.0"},
		},
		callResult: &CallToolResult{
			Content: []ContentItem{{Type: "text", Text: "hello world"}},
		},
	}

	// Inject mock client directly
	mgr.mu.Lock()
	mgr.clients["test-server"] = mock
	mgr.status["test-server"] = &ServerStatus{Key: "test-server", Status: StatusConnected, Tools: 2}
	mgr.configs["test-server"] = config.MCPConfig{Command: config.StringOrArray{"test"}}
	mgr.mu.Unlock()

	// AllTools
	tools := mgr.AllTools()
	if len(tools) != 2 {
		t.Fatalf("AllTools() len = %d, want 2", len(tools))
	}

	// CallTool
	result, err := mgr.CallTool(context.Background(), "test-server__tool_a", json.RawMessage(`{}`))
	if err != nil {
		t.Fatalf("CallTool error: %v", err)
	}
	if len(result.Content) != 1 || result.Content[0].Text != "hello world" {
		t.Errorf("CallTool result = %+v, want 'hello world'", result)
	}

	// Health
	health := mgr.Health()
	if len(health) != 1 {
		t.Fatalf("Health() len = %d, want 1", len(health))
	}
	if health[0].ServerName != "TestServer" {
		t.Errorf("ServerName = %q, want %q", health[0].ServerName, "TestServer")
	}
	if health[0].ToolCount != 2 {
		t.Errorf("ToolCount = %d, want 2", health[0].ToolCount)
	}

	// Disconnect
	err = mgr.Disconnect("test-server")
	if err != nil {
		t.Fatalf("Disconnect error: %v", err)
	}
	if !mock.closed {
		t.Error("expected mock client to be closed")
	}
}

func TestManagerCallToolNotConnected(t *testing.T) {
	mgr := NewManager(map[string]config.MCPConfig{}, t.TempDir())

	_, err := mgr.CallTool(context.Background(), "unknown__tool", json.RawMessage(`{}`))
	if err == nil {
		t.Error("expected error for non-connected server")
	}
}

func TestManagerCallToolInvalidName(t *testing.T) {
	mgr := NewManager(map[string]config.MCPConfig{}, t.TempDir())

	_, err := mgr.CallTool(context.Background(), "no-separator", json.RawMessage(`{}`))
	if err == nil {
		t.Error("expected error for invalid tool name")
	}
}

func TestManagerReconcileWithMock(t *testing.T) {
	mgr := NewManager(map[string]config.MCPConfig{
		"existing": {Command: config.StringOrArray{"test"}},
	}, t.TempDir())

	mock := &mockClient{name: "existing", tools: []MCPTool{{Name: "tool1"}}}
	mgr.mu.Lock()
	mgr.clients["existing"] = mock
	mgr.status["existing"] = &ServerStatus{Key: "existing", Status: StatusConnected, Tools: 1}
	mgr.mu.Unlock()

	// Reconcile removing "existing"
	mgr.Reconcile(context.Background(), map[string]config.MCPConfig{})

	// Should have disconnected
	if !mock.closed {
		t.Error("expected existing client to be closed after removal from config")
	}

	// Status should be gone
	mgr.mu.RLock()
	_, statusExists := mgr.status["existing"]
	mgr.mu.RUnlock()
	if statusExists {
		t.Error("expected status to be removed after reconcile")
	}
}

// ---------------------------------------------------------------------------
// configChanged tests
// ---------------------------------------------------------------------------

func TestConfigChanged(t *testing.T) {
	enabled := true
	disabled := false

	base := config.MCPConfig{
		Command: config.StringOrArray{"node"},
		URL:     "",
		Enabled: &enabled,
	}

	t.Run("same config", func(t *testing.T) {
		if configChanged(base, base) {
			t.Error("same config should not be changed")
		}
	})

	t.Run("URL changed", func(t *testing.T) {
		changed := base
		changed.URL = "http://new-url"
		if !configChanged(base, changed) {
			t.Error("URL change should be detected")
		}
	})

	t.Run("command changed", func(t *testing.T) {
		changed := base
		changed.Command = config.StringOrArray{"python"}
		if !configChanged(base, changed) {
			t.Error("command change should be detected")
		}
	})

	t.Run("enabled changed", func(t *testing.T) {
		changed := base
		changed.Enabled = &disabled
		if !configChanged(base, changed) {
			t.Error("enabled change should be detected")
		}
	})

	t.Run("headers added", func(t *testing.T) {
		changed := base
		changed.Headers = map[string]string{"Authorization": "Bearer x"}
		if !configChanged(base, changed) {
			t.Error("headers added should be detected")
		}
	})

	t.Run("headers removed", func(t *testing.T) {
		withHeaders := base
		withHeaders.Headers = map[string]string{"Authorization": "Bearer x"}
		if !configChanged(withHeaders, base) {
			t.Error("headers removed should be detected")
		}
	})

	t.Run("headers value changed", func(t *testing.T) {
		a := base
		a.Headers = map[string]string{"Authorization": "Bearer x"}
		b := base
		b.Headers = map[string]string{"Authorization": "Bearer y"}
		if !configChanged(a, b) {
			t.Error("headers value change should be detected")
		}
	})

	t.Run("headers same", func(t *testing.T) {
		a := base
		a.Headers = map[string]string{"Authorization": "Bearer x"}
		b := base
		b.Headers = map[string]string{"Authorization": "Bearer x"}
		if configChanged(a, b) {
			t.Error("same headers should not be changed")
		}
	})
}

func TestMapsEqual(t *testing.T) {
	tests := []struct {
		name string
		a, b map[string]string
		want bool
	}{
		{"both nil", nil, nil, true},
		{"nil vs empty", nil, map[string]string{}, true},
		{"empty vs nil", map[string]string{}, nil, true},
		{"same values", map[string]string{"a": "1"}, map[string]string{"a": "1"}, true},
		{"different values", map[string]string{"a": "1"}, map[string]string{"a": "2"}, false},
		{"extra key", map[string]string{"a": "1"}, map[string]string{"a": "1", "b": "2"}, false},
		{"missing key", map[string]string{"a": "1", "b": "2"}, map[string]string{"a": "1"}, false},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := mapsEqual(tt.a, tt.b); got != tt.want {
				t.Errorf("mapsEqual() = %v, want %v", got, tt.want)
			}
		})
	}
}

func TestHTTPClientCustomHeaders(t *testing.T) {
	headers := map[string]string{
		"Authorization": "Bearer test-token",
		"X-Custom":      "value",
	}
	client := NewHTTPClient("test", "http://localhost:8080", headers)
	if client.headers == nil {
		t.Fatal("expected headers to be set")
	}
	if client.headers["Authorization"] != "Bearer test-token" {
		t.Errorf("Authorization header = %q, want %q", client.headers["Authorization"], "Bearer test-token")
	}
	if client.headers["X-Custom"] != "value" {
		t.Errorf("X-Custom header = %q, want %q", client.headers["X-Custom"], "value")
	}
}

func TestHTTPClientNilHeaders(t *testing.T) {
	client := NewHTTPClient("test", "http://localhost:8080", nil)
	if client.headers != nil {
		t.Error("expected nil headers")
	}
}

// ---------------------------------------------------------------------------
// MCPConfig.GetTimeout tests
// ---------------------------------------------------------------------------

func TestGetTimeout(t *testing.T) {
	tests := []struct {
		name    string
		cfg     config.MCPConfig
		want    int
	}{
		{"default (zero)", config.MCPConfig{}, 60},
		{"custom 120", config.MCPConfig{Timeout: 120}, 120},
		{"custom 10", config.MCPConfig{Timeout: 10}, 10},
		{"negative", config.MCPConfig{Timeout: -1}, 60},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := tt.cfg.GetTimeout()
			if got != tt.want {
				t.Errorf("GetTimeout() = %d, want %d", got, tt.want)
			}
		})
	}
}

// ---------------------------------------------------------------------------
// Manager.CallTool timeout tests
// ---------------------------------------------------------------------------

// slowMockClient is a mock that delays CallTool to test timeout behavior.
type slowMockClient struct {
	mockClient
	delay time.Duration
}

func (m *slowMockClient) CallTool(ctx context.Context, name string, args json.RawMessage) (*CallToolResult, error) {
	select {
	case <-time.After(m.delay):
		return m.callResult, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

func TestManagerCallToolTimeout(t *testing.T) {
	mgr := NewManager(map[string]config.MCPConfig{}, t.TempDir())
	// Use milliseconds instead of seconds so timeout fires in 1ms, not 1s.
	mgr.timeoutUnit = time.Millisecond

	slow := &slowMockClient{
		mockClient: mockClient{
			name:       "slow-server",
			tools:      []MCPTool{{Name: "slow_tool"}},
			callResult: &CallToolResult{Content: []ContentItem{{Type: "text", Text: "done"}}},
		},
		delay: 5 * time.Second, // mock blocks for 5s, but timeout fires in 1ms
	}

	// Set a 1-unit timeout in config (1ms with our timeoutUnit override)
	mgr.mu.Lock()
	mgr.clients["slow-server"] = slow
	mgr.configs["slow-server"] = config.MCPConfig{
		Command: config.StringOrArray{"test"},
		Timeout: 1,
	}
	mgr.status["slow-server"] = &ServerStatus{Key: "slow-server", Status: StatusConnected}
	mgr.mu.Unlock()

	_, err := mgr.CallTool(context.Background(), "slow-server__slow_tool", json.RawMessage(`{}`))

	if err == nil {
		t.Fatal("expected timeout error")
	}
	if !containsStr(err.Error(), "timed out") {
		t.Errorf("expected timeout error, got: %v", err)
	}
}

func TestManagerCallToolNoTimeout(t *testing.T) {
	mgr := NewManager(map[string]config.MCPConfig{}, t.TempDir())

	fast := &slowMockClient{
		mockClient: mockClient{
			name:       "fast-server",
			tools:      []MCPTool{{Name: "fast_tool"}},
			callResult: &CallToolResult{Content: []ContentItem{{Type: "text", Text: "done"}}},
		},
		delay: 10 * time.Millisecond,
	}

	// Default timeout (60s) — should not trigger
	mgr.mu.Lock()
	mgr.clients["fast-server"] = fast
	mgr.configs["fast-server"] = config.MCPConfig{Command: config.StringOrArray{"test"}}
	mgr.status["fast-server"] = &ServerStatus{Key: "fast-server", Status: StatusConnected}
	mgr.mu.Unlock()

	result, err := mgr.CallTool(context.Background(), "fast-server__fast_tool", json.RawMessage(`{}`))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if result.Content[0].Text != "done" {
		t.Errorf("expected 'done', got %q", result.Content[0].Text)
	}
}

// ---------------------------------------------------------------------------
// ContentItem types tests
// ---------------------------------------------------------------------------

func TestContentItemTypes(t *testing.T) {
	t.Run("text", func(t *testing.T) {
		item := ContentItem{Type: "text", Text: "hello"}
		if item.Type != "text" || item.Text != "hello" {
			t.Errorf("unexpected text item: %+v", item)
		}
	})

	t.Run("image", func(t *testing.T) {
		item := ContentItem{Type: "image", Data: "base64data", MimeType: "image/png"}
		if item.Type != "image" || item.Data != "base64data" || item.MimeType != "image/png" {
			t.Errorf("unexpected image item: %+v", item)
		}
	})

	t.Run("resource with text", func(t *testing.T) {
		item := ContentItem{
			Type: "resource",
			Resource: &ResourceContent{
				URI:  "file:///test.txt",
				Text: "file content",
			},
		}
		if item.Type != "resource" || item.Resource.URI != "file:///test.txt" || item.Resource.Text != "file content" {
			t.Errorf("unexpected resource item: %+v", item)
		}
	})

	t.Run("resource with blob", func(t *testing.T) {
		item := ContentItem{
			Type: "resource",
			Resource: &ResourceContent{
				URI:      "file:///test.bin",
				MimeType: "application/octet-stream",
				Blob:     "blobdata",
			},
		}
		if item.Resource.Blob != "blobdata" {
			t.Errorf("unexpected resource blob: %+v", item.Resource)
		}
	})
}

// ---------------------------------------------------------------------------
// ContentItem JSON round-trip tests
// ---------------------------------------------------------------------------

func TestContentItemJSONRoundTrip(t *testing.T) {
	t.Run("image", func(t *testing.T) {
		original := ContentItem{Type: "image", Data: "abc123", MimeType: "image/jpeg"}
		data, err := json.Marshal(original)
		if err != nil {
			t.Fatalf("marshal: %v", err)
		}
		var decoded ContentItem
		if err := json.Unmarshal(data, &decoded); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		if decoded.Type != "image" || decoded.Data != "abc123" || decoded.MimeType != "image/jpeg" {
			t.Errorf("round-trip mismatch: %+v", decoded)
		}
	})

	t.Run("resource", func(t *testing.T) {
		original := ContentItem{
			Type: "resource",
			Resource: &ResourceContent{
				URI:      "file:///a.txt",
				MimeType: "text/plain",
				Text:     "hello",
			},
		}
		data, err := json.Marshal(original)
		if err != nil {
			t.Fatalf("marshal: %v", err)
		}
		var decoded ContentItem
		if err := json.Unmarshal(data, &decoded); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		if decoded.Resource == nil || decoded.Resource.URI != "file:///a.txt" || decoded.Resource.Text != "hello" {
			t.Errorf("round-trip mismatch: %+v", decoded)
		}
	})
}

// ---------------------------------------------------------------------------
// configChanged with timeout tests
// ---------------------------------------------------------------------------

func TestConfigChangedTimeout(t *testing.T) {
	base := config.MCPConfig{Command: config.StringOrArray{"node"}}

	t.Run("timeout change is not detected (not a reconnect trigger)", func(t *testing.T) {
		changed := base
		changed.Timeout = 120
		// Timeout changes should NOT trigger reconnect — they're applied per-call
		if configChanged(base, changed) {
			t.Error("timeout change should not trigger reconnect")
		}
	})
}

func containsStr(s, sub string) bool {
	return len(s) >= len(sub) && (s == sub || len(s) > 0 && containsSubstring(s, sub))
}

func containsSubstring(s, sub string) bool {
	for i := 0; i <= len(s)-len(sub); i++ {
		if s[i:i+len(sub)] == sub {
			return true
		}
	}
	return false
}

// ---------------------------------------------------------------------------
// StatusChangeCallback tests
// ---------------------------------------------------------------------------

func TestSetStatusChangeCallback_FiresOnSetStatus(t *testing.T) {
	mgr := NewManager(map[string]config.MCPConfig{}, t.TempDir())
	defer mgr.CloseAll()

	var received []ServerStatus
	mgr.SetStatusChangeCallback(func(s ServerStatus) {
		received = append(received, s)
	})

	mgr.setStatus(&ServerStatus{Key: "srv", Status: StatusConnecting})
	mgr.setStatus(&ServerStatus{Key: "srv", Status: StatusConnected, Tools: 3})

	if len(received) != 2 {
		t.Fatalf("expected 2 callback invocations, got %d", len(received))
	}
	if received[0].Status != StatusConnecting {
		t.Errorf("first status = %q, want %q", received[0].Status, StatusConnecting)
	}
	if received[1].Status != StatusConnected || received[1].Tools != 3 {
		t.Errorf("second status = %+v, want connected with 3 tools", received[1])
	}
}

func TestSetStatusChangeCallback_NilCallbackDoesNotPanic(t *testing.T) {
	mgr := NewManager(map[string]config.MCPConfig{}, t.TempDir())
	defer mgr.CloseAll()

	// No callback registered. Must not panic.
	mgr.setStatus(&ServerStatus{Key: "srv", Status: StatusError, Error: "boom"})
	mgr.notifyStatus(ServerStatus{Key: "srv", Status: StatusDisconnected})
}

func TestSetStatusChangeCallback_Replaceable(t *testing.T) {
	mgr := NewManager(map[string]config.MCPConfig{}, t.TempDir())
	defer mgr.CloseAll()

	var firstCount, secondCount int32
	mgr.SetStatusChangeCallback(func(_ ServerStatus) { atomic.AddInt32(&firstCount, 1) })
	mgr.setStatus(&ServerStatus{Key: "srv", Status: StatusConnecting})

	mgr.SetStatusChangeCallback(func(_ ServerStatus) { atomic.AddInt32(&secondCount, 1) })
	mgr.setStatus(&ServerStatus{Key: "srv", Status: StatusConnected})

	if atomic.LoadInt32(&firstCount) != 1 {
		t.Errorf("first callback count = %d, want 1", firstCount)
	}
	if atomic.LoadInt32(&secondCount) != 1 {
		t.Errorf("second callback count = %d, want 1", secondCount)
	}
}

func TestDisconnect_FiresCallback(t *testing.T) {
	mgr := NewManager(map[string]config.MCPConfig{
		"test": {Command: config.StringOrArray{"echo"}},
	}, t.TempDir())
	defer mgr.CloseAll()

	mock := &mockClient{name: "test", tools: []MCPTool{{Name: "t1"}}}
	mgr.mu.Lock()
	mgr.clients["test"] = mock
	mgr.status["test"] = &ServerStatus{Key: "test", Status: StatusConnected, Tools: 1}
	mgr.mu.Unlock()

	var received []ServerStatus
	mgr.SetStatusChangeCallback(func(s ServerStatus) {
		received = append(received, s)
	})

	if err := mgr.Disconnect("test"); err != nil {
		t.Fatalf("Disconnect error: %v", err)
	}

	if len(received) != 1 {
		t.Fatalf("expected 1 callback, got %d", len(received))
	}
	if received[0].Key != "test" || received[0].Status != StatusDisconnected {
		t.Errorf("got %+v, want key=test status=disconnected", received[0])
	}
	if !mock.closed {
		t.Error("expected client to be closed")
	}
}

func TestDisconnect_ClosesOutsideLock(t *testing.T) {
	mgr := NewManager(map[string]config.MCPConfig{
		"slow": {Command: config.StringOrArray{"echo"}},
	}, t.TempDir())
	defer mgr.CloseAll()

	// slowCloser simulates a client whose Close() blocks briefly.
	// If Disconnect holds the lock during Close, the TryRLock in the
	// goroutine will fail.
	closeStarted := make(chan struct{})
	closeDone := make(chan struct{})
	slow := &slowCloseClient{
		mockClient:   mockClient{name: "slow"},
		closeStarted: closeStarted,
		closeDone:    closeDone,
	}

	mgr.mu.Lock()
	mgr.clients["slow"] = slow
	mgr.status["slow"] = &ServerStatus{Key: "slow", Status: StatusConnected}
	mgr.mu.Unlock()

	go func() {
		_ = mgr.Disconnect("slow")
	}()

	// Wait for Close() to start executing
	<-closeStarted

	// The lock should NOT be held while Close() is running.
	// If we can acquire RLock here, Disconnect correctly released the lock
	// before calling Close().
	locked := mgr.mu.TryRLock()
	if !locked {
		t.Error("mu is still held during client.Close(); Disconnect should release the lock before closing")
	} else {
		mgr.mu.RUnlock()
	}

	// Let Close() finish
	close(closeDone)
}

// slowCloseClient is a mock client whose Close() blocks until closeDone is closed.
type slowCloseClient struct {
	mockClient
	closeStarted chan struct{}
	closeDone    chan struct{}
}

func (s *slowCloseClient) Close() error {
	close(s.closeStarted) // signal that Close() has started
	<-s.closeDone         // block until test lets us proceed
	s.closed = true
	return nil
}

func TestConnect_HTTPServer_CallbackSequence(t *testing.T) {
	// Spin up a minimal MCP-like HTTP server that returns a valid
	// initialize response so Connect() succeeds end-to-end.
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		resp := map[string]any{
			"jsonrpc": "2.0",
			"id":      1,
			"result": map[string]any{
				"protocolVersion": "2024-11-05",
				"capabilities":   map[string]any{"tools": map[string]any{}},
				"serverInfo":     map[string]any{"name": "test-mcp", "version": "0.1.0"},
			},
		}
		json.NewEncoder(w).Encode(resp)
	}))
	defer ts.Close()

	configs := map[string]config.MCPConfig{
		"remote": {URL: ts.URL},
	}
	mgr := NewManager(configs, t.TempDir())
	defer mgr.CloseAll()

	var statuses []Status
	mgr.SetStatusChangeCallback(func(s ServerStatus) {
		statuses = append(statuses, s.Status)
	})

	if err := mgr.Connect(context.Background(), "remote"); err != nil {
		t.Fatalf("Connect error: %v", err)
	}

	// Should see: connecting -> connected
	if len(statuses) < 2 {
		t.Fatalf("expected at least 2 status changes, got %d: %v", len(statuses), statuses)
	}
	if statuses[0] != StatusConnecting {
		t.Errorf("first status = %q, want %q", statuses[0], StatusConnecting)
	}
	if statuses[len(statuses)-1] != StatusConnected {
		t.Errorf("last status = %q, want %q", statuses[len(statuses)-1], StatusConnected)
	}
}

// ---------------------------------------------------------------------------
// Connect — reconnect (existing client) fires callback and closes old outside lock
// ---------------------------------------------------------------------------

func TestConnect_ReconnectClosesExistingAndFiresCallback(t *testing.T) {
	// Spin up a minimal MCP-like HTTP server so Connect() succeeds end-to-end.
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{
			"jsonrpc": "2.0",
			"id":      1,
			"result": map[string]any{
				"protocolVersion": "2024-11-05",
				"capabilities":   map[string]any{"tools": map[string]any{}},
				"serverInfo":     map[string]any{"name": "test", "version": "0.1.0"},
			},
		})
	}))
	defer ts.Close()

	configs := map[string]config.MCPConfig{
		"srv": {URL: ts.URL},
	}
	mgr := NewManager(configs, t.TempDir())
	defer mgr.CloseAll()

	// Pre-populate an "existing" client to simulate reconnect scenario.
	old := &mockClient{name: "srv", tools: []MCPTool{{Name: "old-tool"}}}
	mgr.mu.Lock()
	mgr.clients["srv"] = old
	mgr.status["srv"] = &ServerStatus{Key: "srv", Status: StatusConnected, Tools: 1}
	mgr.mu.Unlock()

	var statuses []ServerStatus
	mgr.SetStatusChangeCallback(func(s ServerStatus) {
		statuses = append(statuses, s)
	})

	if err := mgr.Connect(context.Background(), "srv"); err != nil {
		t.Fatalf("Connect error: %v", err)
	}

	// Old client must have been closed.
	if !old.closed {
		t.Error("existing client was not closed on reconnect")
	}

	// Should see: connecting -> connected
	if len(statuses) < 2 {
		t.Fatalf("expected at least 2 status callbacks, got %d: %v", len(statuses), statuses)
	}
	if statuses[0].Status != StatusConnecting {
		t.Errorf("first status = %q, want %q", statuses[0].Status, StatusConnecting)
	}
	if statuses[len(statuses)-1].Status != StatusConnected {
		t.Errorf("last status = %q, want %q", statuses[len(statuses)-1].Status, StatusConnected)
	}
}

// ---------------------------------------------------------------------------
// Connect — stdio with empty command fires setStatus error callback
// ---------------------------------------------------------------------------

func TestConnect_StdioNoCommand_FiresErrorCallback(t *testing.T) {
	configs := map[string]config.MCPConfig{
		"bad": {Command: config.StringOrArray{}}, // no command
	}
	mgr := NewManager(configs, t.TempDir())
	defer mgr.CloseAll()

	var received []ServerStatus
	mgr.SetStatusChangeCallback(func(s ServerStatus) {
		received = append(received, s)
	})

	err := mgr.Connect(context.Background(), "bad")
	if err == nil {
		t.Fatal("expected error for missing command, got nil")
	}

	// Should see: connecting -> error
	if len(received) < 2 {
		t.Fatalf("expected at least 2 status callbacks, got %d: %v", len(received), received)
	}
	if received[0].Status != StatusConnecting {
		t.Errorf("first status = %q, want %q", received[0].Status, StatusConnecting)
	}
	last := received[len(received)-1]
	if last.Status != StatusError {
		t.Errorf("last status = %q, want %q", last.Status, StatusError)
	}
	if last.Error == "" {
		t.Error("error status should have non-empty Error field")
	}
}

// ---------------------------------------------------------------------------
// Disconnect — Close() error still fires callback
// ---------------------------------------------------------------------------

// errorCloseClient is a mock client whose Close() returns an error.
type errorCloseClient struct {
	mockClient
	closeErr error
}

func (e *errorCloseClient) Close() error {
	e.closed = true
	return e.closeErr
}

func TestDisconnect_CloseError_StillFiresCallback(t *testing.T) {
	mgr := NewManager(map[string]config.MCPConfig{
		"flaky": {Command: config.StringOrArray{"echo"}},
	}, t.TempDir())
	defer mgr.CloseAll()

	mock := &errorCloseClient{
		mockClient: mockClient{name: "flaky"},
		closeErr:   errTestClose,
	}
	mgr.mu.Lock()
	mgr.clients["flaky"] = mock
	mgr.status["flaky"] = &ServerStatus{Key: "flaky", Status: StatusConnected}
	mgr.mu.Unlock()

	var received []ServerStatus
	mgr.SetStatusChangeCallback(func(s ServerStatus) {
		received = append(received, s)
	})

	err := mgr.Disconnect("flaky")
	if err != nil {
		t.Fatalf("Disconnect should not return error even if Close fails, got: %v", err)
	}

	if !mock.closed {
		t.Error("client.Close() was not called")
	}

	if len(received) != 1 {
		t.Fatalf("expected 1 callback, got %d: %v", len(received), received)
	}
	if received[0].Status != StatusDisconnected {
		t.Errorf("status = %q, want %q", received[0].Status, StatusDisconnected)
	}
}

var errTestClose = &closeError{}

type closeError struct{}

func (e *closeError) Error() string { return "simulated close failure" }

// ---------------------------------------------------------------------------
// Connect — OAuth 401 path fires setStatus with error callback
// ---------------------------------------------------------------------------

func TestConnect_OAuth401_FiresErrorCallback(t *testing.T) {
	// Server that always returns 401 — triggers the OAuth flow in Connect.
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
		w.Write([]byte("Unauthorized"))
	}))
	defer ts.Close()

	// URL set + no OAuth.Disabled → MayRequireOAuth() = true
	configs := map[string]config.MCPConfig{
		"oauth-srv": {URL: ts.URL},
	}
	mgr := NewManager(configs, t.TempDir())
	defer mgr.CloseAll()

	var received []ServerStatus
	mgr.SetStatusChangeCallback(func(s ServerStatus) {
		received = append(received, s)
	})

	err := mgr.Connect(context.Background(), "oauth-srv")

	// autoStartOAuth will fail because the test server has no valid
	// /.well-known/oauth-authorization-server endpoint → error path.
	if err == nil {
		t.Fatal("expected error for OAuth 401, got nil")
	}

	// Should see: connecting -> error (OAuth failed)
	if len(received) < 2 {
		t.Fatalf("expected at least 2 status callbacks, got %d: %v", len(received), received)
	}
	if received[0].Status != StatusConnecting {
		t.Errorf("first status = %q, want %q", received[0].Status, StatusConnecting)
	}
	last := received[len(received)-1]
	if last.Status != StatusError {
		t.Errorf("last status = %q, want %q", last.Status, StatusError)
	}
	if last.Error == "" {
		t.Error("error status should have non-empty Error field")
	}
}

func TestConnect_OAuth401_AuthRequired_FiresCallback(t *testing.T) {
	// Fake OAuth server: returns 401 on JSON-RPC (initialize) requests,
	// and valid OAuth discovery + registration on well-known endpoints.
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case testWellKnownOAuth:
			// RFC 8414 discovery
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(map[string]any{
				"issuer":                 "http://" + r.Host,
				"authorization_endpoint": "http://" + r.Host + "/authorize",
				"token_endpoint":         "http://" + r.Host + "/token",
				"registration_endpoint":  "http://" + r.Host + "/register",
				"response_types_supported": []string{"code"},
				"code_challenge_methods_supported": []string{"S256"},
			})
		case "/register":
			// RFC 7591 dynamic registration
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(map[string]any{
				"client_id": "test-client-id",
			})
		default:
			// MCP requests get 401
			w.WriteHeader(http.StatusUnauthorized)
			w.Write([]byte("Unauthorized"))
		}
	}))
	defer ts.Close()

	configs := map[string]config.MCPConfig{
		"oauth-ok": {URL: ts.URL},
	}
	mgr := NewManager(configs, t.TempDir())
	defer mgr.CloseAll()

	var received []ServerStatus
	mgr.SetStatusChangeCallback(func(s ServerStatus) {
		received = append(received, s)
	})

	err := mgr.Connect(context.Background(), "oauth-ok")
	// When autoStartOAuth succeeds, Connect returns nil (frontend opens auth URL).
	if err != nil {
		t.Fatalf("expected nil error (auth_required is not an error), got: %v", err)
	}

	// Should see: connecting -> auth_required
	if len(received) < 2 {
		t.Fatalf("expected at least 2 status callbacks, got %d: %v", len(received), received)
	}
	if received[0].Status != StatusConnecting {
		t.Errorf("first status = %q, want %q", received[0].Status, StatusConnecting)
	}
	last := received[len(received)-1]
	if last.Status != StatusAuthRequired {
		t.Errorf("last status = %q, want %q", last.Status, StatusAuthRequired)
	}
	if last.AuthURL == "" {
		t.Error("auth_required status should have non-empty AuthURL")
	}
}

// ---------------------------------------------------------------------------
// OAuthProvider — pre-registered clientId skips dynamic registration
// ---------------------------------------------------------------------------

func TestOAuthProvider_PreRegisteredClient_SkipsDynamicRegistration(t *testing.T) {
	// Fake OAuth server: returns 401 on MCP requests, provides discovery
	// but has NO registration endpoint. If dynamic registration is attempted,
	// this will fail because registration_endpoint is empty.
	var registrationCalled atomic.Bool
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/.well-known/oauth-protected-resource":
			// No PRM (404) — verifies that the auth URL is generated without a scope parameter
			http.NotFound(w, r)
		case testWellKnownOAuth:
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(map[string]any{
				"issuer":                           "http://" + r.Host,
				"authorization_endpoint":           "http://" + r.Host + "/authorize",
				"token_endpoint":                   "http://" + r.Host + "/token",
				"response_types_supported":         []string{"code"},
				"code_challenge_methods_supported": []string{"S256"},
				// NOTE: no registration_endpoint — dynamic registration not supported
			})
		case "/register":
			registrationCalled.Store(true)
			w.WriteHeader(http.StatusForbidden)
			w.Write([]byte(`{"error":"insufficient_scope","error_description":"Host not trusted."}`))
		default:
			w.WriteHeader(http.StatusUnauthorized)
			w.Write([]byte("Unauthorized"))
		}
	}))
	defer ts.Close()

	// Test the wiring directly via OAuthProvider instead of mgr.Connect(),
	// which starts a localhost callback server + goroutine that would leak.
	oauthStore := NewOAuthStore(t.TempDir())
	provider := NewOAuthProvider("pre-reg", ts.URL, oauthStore)
	provider.SetPreRegisteredClient("my-pre-registered-client", "")

	client, err := provider.RegisterClient(context.Background(), "http://localhost:12345/callback")
	if err != nil {
		t.Fatalf("RegisterClient failed: %v", err)
	}

	if registrationCalled.Load() {
		t.Error("dynamic client registration was called, but should have been skipped with pre-registered clientId")
	}

	if client.ClientID != "my-pre-registered-client" {
		t.Errorf("client_id = %q, want %q", client.ClientID, "my-pre-registered-client")
	}

	// Verify the provider can generate an auth URL with our client_id
	// (this exercises PRM discovery + AS discovery + RegisterClient in sequence)
	authURL, _, err := provider.GenerateAuthURL(context.Background(), "http://localhost:12345/callback")
	if err != nil {
		t.Fatalf("GenerateAuthURL failed: %v", err)
	}
	if !strings.Contains(authURL, "client_id=my-pre-registered-client") {
		t.Errorf("auth URL should contain pre-registered client_id, got: %s", authURL)
	}
	// Verify scope is absent when no PRM and no challenged scope
	parsedURL, err := url.Parse(authURL)
	if err != nil {
		t.Fatalf("failed to parse auth URL: %v", err)
	}
	if parsedURL.Query().Get("scope") != "" {
		t.Errorf("auth URL should NOT contain scope when no PRM, got scope=%q", parsedURL.Query().Get("scope"))
	}
}

func TestOAuthProvider_RegisterClient_PreRegistered_SkipsHTTP(t *testing.T) {
	store := NewOAuthStore(t.TempDir())
	provider := NewOAuthProvider("test-server", "http://localhost:9999", store)
	provider.SetPreRegisteredClient("static-client-id", "static-secret")

	client, err := provider.RegisterClient(context.Background(), "http://localhost:12345/callback")
	if err != nil {
		t.Fatalf("RegisterClient failed: %v", err)
	}

	if client.ClientID != "static-client-id" {
		t.Errorf("client_id = %q, want %q", client.ClientID, "static-client-id")
	}
	if client.ClientSecret != "static-secret" {
		t.Errorf("client_secret = %q, want %q", client.ClientSecret, "static-secret")
	}
	if client.RedirectURI != "http://localhost:12345/callback" {
		t.Errorf("redirect_uri = %q, want %q", client.RedirectURI, "http://localhost:12345/callback")
	}
	if client.TokenEndpointAuthMethod != "client_secret_post" {
		t.Errorf("token_endpoint_auth_method = %q, want %q", client.TokenEndpointAuthMethod, "client_secret_post")
	}

	// Verify it was persisted in the store
	stored := store.GetClient("test-server")
	if stored == nil {
		t.Fatal("pre-registered client should be persisted in store")
	}
	if stored.ClientID != "static-client-id" {
		t.Errorf("stored client_id = %q, want %q", stored.ClientID, "static-client-id")
	}
}

func TestOAuthProvider_RegisterClient_PreRegistered_NoSecret(t *testing.T) {
	store := NewOAuthStore(t.TempDir())
	provider := NewOAuthProvider("test-server", "http://localhost:9999", store)
	provider.SetPreRegisteredClient("public-client", "")

	client, err := provider.RegisterClient(context.Background(), "http://localhost:12345/callback")
	if err != nil {
		t.Fatalf("RegisterClient failed: %v", err)
	}

	if client.ClientID != "public-client" {
		t.Errorf("client_id = %q, want %q", client.ClientID, "public-client")
	}
	if client.TokenEndpointAuthMethod != "none" {
		t.Errorf("token_endpoint_auth_method = %q, want %q", client.TokenEndpointAuthMethod, "none")
	}
}

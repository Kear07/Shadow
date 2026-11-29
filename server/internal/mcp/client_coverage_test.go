package mcp

import (
	"context"
	"encoding/json"
	"testing"
)

// ---------------------------------------------------------------------------
// StdioClient — Name() / ServerInfoResult() — 0% coverage
// ---------------------------------------------------------------------------

func TestStdioClient_Name(t *testing.T) {
	c := NewStdioClient("my-stdio-server", "echo", nil, nil)
	if got := c.Name(); got != "my-stdio-server" {
		t.Errorf("Name() = %q, want %q", got, "my-stdio-server")
	}
}

func TestStdioClient_ServerInfoResult_Nil(t *testing.T) {
	c := NewStdioClient("test", "echo", nil, nil)
	if got := c.ServerInfoResult(); got != nil {
		t.Errorf("ServerInfoResult() = %v, want nil before Connect", got)
	}
}

func TestStdioClient_ServerInfoResult_AfterSet(t *testing.T) {
	c := NewStdioClient("test", "echo", nil, nil)
	c.serverInfo = &InitializeResult{
		ServerInfo: ServerInfo{Name: "my-mcp", Version: "2.0"},
	}
	info := c.ServerInfoResult()
	if info == nil {
		t.Fatal("expected non-nil ServerInfoResult")
	}
	if info.ServerInfo.Name != "my-mcp" {
		t.Errorf("ServerInfo.Name = %q, want my-mcp", info.ServerInfo.Name)
	}
	if info.ServerInfo.Version != "2.0" {
		t.Errorf("ServerInfo.Version = %q, want 2.0", info.ServerInfo.Version)
	}
}

// ---------------------------------------------------------------------------
// Close() — double-close safety + stdin nil under writeMu
// ---------------------------------------------------------------------------

func TestStdioClient_Close_DoubleClose_NoPanic(t *testing.T) {
	c := NewStdioClient("test", "echo", nil, nil)

	// First close
	if err := c.Close(); err != nil {
		t.Fatalf("first Close: %v", err)
	}

	// Second close — must be a no-op, not panic
	if err := c.Close(); err != nil {
		t.Fatalf("second Close: %v", err)
	}

	// Verify stdin was nil-ified
	c.writeMu.Lock()
	stdinIsNil := c.stdin == nil
	c.writeMu.Unlock()
	if !stdinIsNil {
		t.Error("expected stdin to be nil after Close")
	}
}

func TestStdioClient_Close_SetsStdinNilUnderWriteMu(t *testing.T) {
	c := NewStdioClient("test", "echo", nil, nil)

	// Close should nil-ify stdin under writeMu
	c.Close()

	c.writeMu.Lock()
	isNil := c.stdin == nil
	c.writeMu.Unlock()

	if !isNil {
		t.Error("stdin should be nil after Close under writeMu")
	}
}

func TestStdioClient_Close_DoneChannelClosed(t *testing.T) {
	c := NewStdioClient("test", "echo", nil, nil)
	c.Close()

	// done channel should be closed
	select {
	case <-c.done:
		// ok — closed
	default:
		t.Error("done channel should be closed after Close")
	}
}

func TestStdioClient_Close_DrainsPending(t *testing.T) {
	c := NewStdioClient("test", "echo", nil, nil)

	// Add pending request
	ch := make(chan Response, 1)
	c.pendingMu.Lock()
	c.pending[1] = ch
	c.pendingMu.Unlock()

	c.Close()

	// Pending should have been drained
	resp := <-ch
	if resp.Error == nil {
		t.Fatal("expected error response from drain")
	}
	if resp.Error.Message != "connection closed" {
		t.Errorf("error message = %q, want 'connection closed'", resp.Error.Message)
	}
}

// ---------------------------------------------------------------------------
// CallTool() — wraps call() with tool params
// ---------------------------------------------------------------------------

func TestStdioClient_CallTool_StdinNil_ReturnsError(t *testing.T) {
	c := NewStdioClient("test", "echo", nil, nil)
	// stdin is nil (never connected) — CallTool should fail gracefully

	_, err := c.CallTool(context.Background(), "my_tool", json.RawMessage(`{"key":"value"}`))
	if err == nil {
		t.Fatal("expected error when stdin is nil")
	}
}

func TestStdioClient_CallTool_AfterClose_ReturnsError(t *testing.T) {
	c := NewStdioClient("test", "echo", nil, nil)
	c.Close() // close without ever connecting

	_, err := c.CallTool(context.Background(), "test_tool", json.RawMessage(`{}`))
	if err == nil {
		t.Fatal("expected error after Close")
	}
}

func TestStdioClient_CallTool_ContextCancelled(t *testing.T) {
	c := NewStdioClient("test", "echo", nil, nil)
	// We don't connect — stdin is nil, so call will fail.
	// But let's also test with a cancelled context.

	ctx, cancel := context.WithCancel(context.Background())
	cancel() // cancel immediately

	_, err := c.CallTool(ctx, "test_tool", json.RawMessage(`{}`))
	if err == nil {
		t.Fatal("expected error with cancelled context")
	}
}

// ---------------------------------------------------------------------------
// call() — stdin nil returns clear error
// ---------------------------------------------------------------------------

func TestStdioClient_call_StdinNil(t *testing.T) {
	c := NewStdioClient("test", "echo", nil, nil)
	// stdin is nil — not connected
	err := c.call(context.Background(), "test.method", nil, nil)
	if err == nil {
		t.Fatal("expected error when stdin is nil")
	}
	if got := err.Error(); got != "connection closed (stdin is nil)" {
		t.Errorf("error = %q, want 'connection closed (stdin is nil)'", got)
	}
}

// ---------------------------------------------------------------------------
// notify() — stdin nil returns clear error
// ---------------------------------------------------------------------------

func TestStdioClient_notify_StdinNil(t *testing.T) {
	c := NewStdioClient("test", "echo", nil, nil)
	err := c.notify(context.Background(), "notifications/test", nil)
	if err == nil {
		t.Fatal("expected error when stdin is nil")
	}
	if got := err.Error(); got != "connection closed (stdin is nil)" {
		t.Errorf("error = %q, want 'connection closed (stdin is nil)'", got)
	}
}

// ---------------------------------------------------------------------------
// logWriter — Write always succeeds
// ---------------------------------------------------------------------------

func TestLogWriter_Write(t *testing.T) {
	w := &logWriter{name: "test-server"}
	n, err := w.Write([]byte("some stderr output"))
	if err != nil {
		t.Errorf("Write error: %v", err)
	}
	if n != 18 {
		t.Errorf("Write returned %d, want 18", n)
	}
}

// ---------------------------------------------------------------------------
// reconnecting atomic flag — prevents duplicate crash handlers
// ---------------------------------------------------------------------------

func TestStdioClient_ReconnectingFlag(t *testing.T) {
	c := NewStdioClient("test", "echo", nil, nil)

	if c.reconnecting.Load() {
		t.Error("reconnecting should be false initially")
	}

	// Simulate first crash handler claiming the flag
	if !c.reconnecting.CompareAndSwap(false, true) {
		t.Error("first CompareAndSwap should succeed")
	}

	// Second attempt should fail (another goroutine is reconnecting)
	if c.reconnecting.CompareAndSwap(false, true) {
		t.Error("second CompareAndSwap should fail — already reconnecting")
	}

	c.reconnecting.Store(false)

	// Now it should be claimable again
	if !c.reconnecting.CompareAndSwap(false, true) {
		t.Error("CompareAndSwap should succeed after Store(false)")
	}
}

// ---------------------------------------------------------------------------
// refreshTools — closed client returns early
// ---------------------------------------------------------------------------

func TestStdioClient_RefreshTools_WhenClosed(t *testing.T) {
	c := NewStdioClient("test", "echo", nil, nil)
	c.closed.Store(true)

	// Should return without panic or blocking
	c.refreshTools()
}

// ---------------------------------------------------------------------------
// Client interface compliance
// ---------------------------------------------------------------------------

func TestStdioClient_ImplementsClient(t *testing.T) {
	var _ Client = (*StdioClient)(nil)
}

func TestHTTPClient_ImplementsClient(t *testing.T) {
	var _ Client = (*HTTPClient)(nil)
}

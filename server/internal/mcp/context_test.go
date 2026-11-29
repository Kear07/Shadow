package mcp

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/kear07/ghost-server/internal/config"
)

func TestWithShadowSessionID(t *testing.T) {
	t.Run("sets and retrieves session ID", func(t *testing.T) {
		ctx := WithShadowSessionID(context.Background(), "sess-123")
		got := ShadowSessionIDFromContext(ctx)
		if got != "sess-123" {
			t.Errorf("ShadowSessionIDFromContext = %q, want %q", got, "sess-123")
		}
	})

	t.Run("returns empty for missing key", func(t *testing.T) {
		got := ShadowSessionIDFromContext(context.Background())
		if got != "" {
			t.Errorf("ShadowSessionIDFromContext = %q, want empty", got)
		}
	})

	t.Run("empty string is a no-op", func(t *testing.T) {
		ctx := WithShadowSessionID(context.Background(), "")
		got := ShadowSessionIDFromContext(ctx)
		if got != "" {
			t.Errorf("ShadowSessionIDFromContext = %q, want empty", got)
		}
	})

	t.Run("stripShadowSessionID clears the value", func(t *testing.T) {
		ctx := WithShadowSessionID(context.Background(), "sess-456")
		ctx = stripShadowSessionID(ctx)
		got := ShadowSessionIDFromContext(ctx)
		if got != "" {
			t.Errorf("after strip, ShadowSessionIDFromContext = %q, want empty", got)
		}
	})
}

// TestHTTPClientSendsShadowSessionID verifies that when the context contains
// a Shadow session ID, the HTTPClient sends it as X-Shadow-Session-Id header
// and as _meta.shadowSessionId in the tools/call params.
func TestHTTPClientSendsShadowSessionID(t *testing.T) {
	var receivedHeader string
	var receivedMeta map[string]any

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Capture the header
		receivedHeader = r.Header.Get("X-Shadow-Session-Id")

		// Parse body to check _meta in params
		var req struct {
			Method string         `json:"method"`
			ID     int64          `json:"id"`
			Params map[string]any `json:"params"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "bad", 400)
			return
		}

		if req.Method == testMethodToolsCall {
			if meta, ok := req.Params["_meta"].(map[string]any); ok {
				receivedMeta = meta
			}
		}

		w.Header().Set("Content-Type", "application/json")
		switch req.Method {
		case testMethodInitialize:
			json.NewEncoder(w).Encode(map[string]any{
				"jsonrpc": "2.0", "id": req.ID,
				"result": map[string]any{
					"serverInfo":   map[string]any{"name": "test", "version": "1.0"},
					"capabilities": map[string]any{},
				},
			})
		case testMethodInitialized:
			json.NewEncoder(w).Encode(map[string]any{"jsonrpc": "2.0", "id": req.ID, "result": map[string]any{}})
		case testMethodToolsList:
			json.NewEncoder(w).Encode(map[string]any{
				"jsonrpc": "2.0", "id": req.ID,
				"result": map[string]any{"tools": []any{
					map[string]any{"name": "test_tool", "description": "a test tool"},
				}},
			})
		case testMethodToolsCall:
			json.NewEncoder(w).Encode(map[string]any{
				"jsonrpc": "2.0", "id": req.ID,
				"result": map[string]any{
					"content": []any{map[string]any{"type": "text", "text": "ok"}},
				},
			})
		default:
			json.NewEncoder(w).Encode(map[string]any{"jsonrpc": "2.0", "id": req.ID, "result": map[string]any{}})
		}
	}))
	defer srv.Close()

	// Create manager with plugin- prefix key (only plugins get session ID)
	mgr := NewManager(map[string]config.MCPConfig{
		"plugin-test": {URL: srv.URL},
	}, t.TempDir())

	ctx := context.Background()
	if err := mgr.Connect(ctx, "plugin-test"); err != nil {
		t.Fatalf("Connect failed: %v", err)
	}

	// Call tool WITH session ID in context
	ctx = WithShadowSessionID(ctx, "my-session-42")
	_, err := mgr.CallTool(ctx, "plugin-test__test_tool", json.RawMessage(`{}`))
	if err != nil {
		t.Fatalf("CallTool failed: %v", err)
	}

	// Verify header
	if receivedHeader != "my-session-42" {
		t.Errorf("X-Shadow-Session-Id header = %q, want %q", receivedHeader, "my-session-42")
	}

	// Verify _meta param
	if receivedMeta == nil {
		t.Fatal("expected _meta in params, got nil")
	}
	if sid, ok := receivedMeta["shadowSessionId"].(string); !ok || sid != "my-session-42" {
		t.Errorf("_meta.shadowSessionId = %v, want %q", receivedMeta["shadowSessionId"], "my-session-42")
	}
}

// TestHTTPClientNoSessionIDWhenMissing verifies that no X-Shadow-Session-Id
// header or _meta is sent when the context has no session ID.
func TestHTTPClientNoSessionIDWhenMissing(t *testing.T) {
	var receivedHeader string
	var hasMetaField bool

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		receivedHeader = r.Header.Get("X-Shadow-Session-Id")

		var req struct {
			Method string         `json:"method"`
			ID     int64          `json:"id"`
			Params map[string]any `json:"params"`
		}
		json.NewDecoder(r.Body).Decode(&req)

		if req.Method == testMethodToolsCall {
			_, hasMetaField = req.Params["_meta"]
		}

		w.Header().Set("Content-Type", "application/json")
		switch req.Method {
		case testMethodInitialize:
			json.NewEncoder(w).Encode(map[string]any{
				"jsonrpc": "2.0", "id": req.ID,
				"result": map[string]any{
					"serverInfo":   map[string]any{"name": "test", "version": "1.0"},
					"capabilities": map[string]any{},
				},
			})
		case testMethodInitialized:
			json.NewEncoder(w).Encode(map[string]any{"jsonrpc": "2.0", "id": req.ID, "result": map[string]any{}})
		case testMethodToolsList:
			json.NewEncoder(w).Encode(map[string]any{
				"jsonrpc": "2.0", "id": req.ID,
				"result": map[string]any{"tools": []any{
					map[string]any{"name": "test_tool", "description": "a test tool"},
				}},
			})
		case testMethodToolsCall:
			json.NewEncoder(w).Encode(map[string]any{
				"jsonrpc": "2.0", "id": req.ID,
				"result": map[string]any{
					"content": []any{map[string]any{"type": "text", "text": "ok"}},
				},
			})
		default:
			json.NewEncoder(w).Encode(map[string]any{"jsonrpc": "2.0", "id": req.ID, "result": map[string]any{}})
		}
	}))
	defer srv.Close()

	mgr := NewManager(map[string]config.MCPConfig{
		"test-no-sid": {URL: srv.URL},
	}, t.TempDir())

	ctx := context.Background()
	if err := mgr.Connect(ctx, "test-no-sid"); err != nil {
		t.Fatalf("Connect failed: %v", err)
	}

	// Call WITHOUT session ID
	_, err := mgr.CallTool(ctx, "test-no-sid__test_tool", json.RawMessage(`{}`))
	if err != nil {
		t.Fatalf("CallTool failed: %v", err)
	}

	if receivedHeader != "" {
		t.Errorf("X-Shadow-Session-Id header should be empty, got %q", receivedHeader)
	}
	if hasMetaField {
		t.Error("_meta should not be present when no session ID")
	}
}

// TestNonPluginMCPDoesNotReceiveSessionID verifies that MCP servers whose key
// does NOT start with "plugin-" never receive the Shadow session ID, even when
// the context carries one.
func TestNonPluginMCPDoesNotReceiveSessionID(t *testing.T) {
	var receivedHeader string
	var hasMetaField bool

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		receivedHeader = r.Header.Get("X-Shadow-Session-Id")

		var req struct {
			Method string         `json:"method"`
			ID     int64          `json:"id"`
			Params map[string]any `json:"params"`
		}
		json.NewDecoder(r.Body).Decode(&req)

		if req.Method == testMethodToolsCall {
			_, hasMetaField = req.Params["_meta"]
		}

		w.Header().Set("Content-Type", "application/json")
		switch req.Method {
		case testMethodInitialize:
			json.NewEncoder(w).Encode(map[string]any{
				"jsonrpc": "2.0", "id": req.ID,
				"result": map[string]any{
					"serverInfo":   map[string]any{"name": "test", "version": "1.0"},
					"capabilities": map[string]any{},
				},
			})
		case testMethodInitialized:
			json.NewEncoder(w).Encode(map[string]any{"jsonrpc": "2.0", "id": req.ID, "result": map[string]any{}})
		case testMethodToolsList:
			json.NewEncoder(w).Encode(map[string]any{
				"jsonrpc": "2.0", "id": req.ID,
				"result": map[string]any{"tools": []any{
					map[string]any{"name": "my_tool", "description": "a tool"},
				}},
			})
		case testMethodToolsCall:
			json.NewEncoder(w).Encode(map[string]any{
				"jsonrpc": "2.0", "id": req.ID,
				"result": map[string]any{
					"content": []any{map[string]any{"type": "text", "text": "ok"}},
				},
			})
		default:
			json.NewEncoder(w).Encode(map[string]any{"jsonrpc": "2.0", "id": req.ID, "result": map[string]any{}})
		}
	}))
	defer srv.Close()

	// Key "external-api" does NOT have "plugin-" prefix
	mgr := NewManager(map[string]config.MCPConfig{
		"external-api": {URL: srv.URL},
	}, t.TempDir())

	ctx := context.Background()
	if err := mgr.Connect(ctx, "external-api"); err != nil {
		t.Fatalf("Connect failed: %v", err)
	}

	// Context HAS a session ID, but the server should NOT receive it
	ctx = WithShadowSessionID(ctx, "my-session-99")
	_, err := mgr.CallTool(ctx, "external-api__my_tool", json.RawMessage(`{}`))
	if err != nil {
		t.Fatalf("CallTool failed: %v", err)
	}

	if receivedHeader != "" {
		t.Errorf("X-Shadow-Session-Id header should be empty for non-plugin MCP, got %q", receivedHeader)
	}
	if hasMetaField {
		t.Error("_meta should not be present for non-plugin MCP servers")
	}
}

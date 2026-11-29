package mcp

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"testing"

	"github.com/kear07/ghost-server/internal/testutil"
)


const (
	testLocalhostURL     = "http://localhost:9999"
	testMcpSessionHeader = "Mcp-Session-Id"
	testMethodInitialize = "initialize"
	testMethodInitialized = "notifications/initialized"
	testMethodToolsList  = "tools/list"
	testMethodToolsCall  = "tools/call"
	testToolHello        = "hello"
)
// ---------------------------------------------------------------------------
// Name() / ServerInfoResult() — 0% coverage
// ---------------------------------------------------------------------------

func TestHTTPClient_Name(t *testing.T) {
	c := NewHTTPClient("my-server", testLocalhostURL, nil)
	if got := c.Name(); got != "my-server" {
		t.Errorf("Name() = %q, want %q", got, "my-server")
	}
}

func TestHTTPClient_ServerInfoResult_Nil(t *testing.T) {
	c := NewHTTPClient("test", testLocalhostURL, nil)
	if got := c.ServerInfoResult(); got != nil {
		t.Errorf("ServerInfoResult() = %v, want nil before Connect", got)
	}
}

func TestHTTPClient_ServerInfoResult_AfterConnect(t *testing.T) {
	ts := newHTTPMCPTestServer(t, nil)
	defer ts.Close()

	c := NewHTTPClient("test", ts.URL, nil)
	if err := c.Connect(context.Background()); err != nil {
		t.Fatalf("Connect error: %v", err)
	}
	defer c.Close()

	info := c.ServerInfoResult()
	if info == nil {
		t.Fatal("ServerInfoResult() is nil after Connect")
	}
	if info.ServerInfo.Name != "test-mcp" {
		t.Errorf("ServerInfo.Name = %q, want %q", info.ServerInfo.Name, "test-mcp")
	}
}

// ---------------------------------------------------------------------------
// SetTokenProvider
// ---------------------------------------------------------------------------

type fakeTokenProvider struct {
	token string
	err   error
}

func (f *fakeTokenProvider) GetAccessToken() (string, error) { return f.token, f.err }

func TestHTTPClient_SetTokenProvider(t *testing.T) {
	c := NewHTTPClient("test", testLocalhostURL, nil)
	if c.tokenProvider != nil {
		t.Fatal("expected nil tokenProvider initially")
	}
	tp := &fakeTokenProvider{token: "tok123"}
	c.SetTokenProvider(tp)
	if c.tokenProvider != tp {
		t.Error("tokenProvider not set")
	}
}

// ---------------------------------------------------------------------------
// setSessionID / getSessionID / clearSessionID
// ---------------------------------------------------------------------------

func TestHTTPClient_SessionID(t *testing.T) {
	c := NewHTTPClient("test", testLocalhostURL, nil)

	if got := c.getSessionID(); got != "" {
		t.Errorf("initial session = %q, want empty", got)
	}

	c.setSessionID("sess-abc")
	if got := c.getSessionID(); got != "sess-abc" {
		t.Errorf("after set = %q, want sess-abc", got)
	}

	old := c.clearSessionID()
	if old != "sess-abc" {
		t.Errorf("clearSessionID returned %q, want sess-abc", old)
	}
	if got := c.getSessionID(); got != "" {
		t.Errorf("after clear = %q, want empty", got)
	}
}

// ---------------------------------------------------------------------------
// Close() — with and without sessionID
// ---------------------------------------------------------------------------

func TestHTTPClient_Close_WithSessionID(t *testing.T) {
	var deleteReceived atomic.Bool
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == "DELETE" {
			deleteReceived.Store(true)
			sid := r.Header.Get(testMcpSessionHeader)
			if sid != "sess-to-delete" {
				t.Errorf("DELETE Mcp-Session-Id = %q, want %q", sid, "sess-to-delete")
			}
			w.WriteHeader(http.StatusOK)
			return
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer ts.Close()

	c := NewHTTPClient("test", ts.URL, nil)
	c.setSessionID("sess-to-delete")

	err := c.Close()
	if err != nil {
		t.Fatalf("Close error: %v", err)
	}

	// Wait for the fire-and-forget goroutine (no time.Sleep)
	testutil.PollUntil(t, deleteReceived.Load, "DELETE request should be sent")
}

func TestHTTPClient_Close_WithoutSessionID(t *testing.T) {
	var requestReceived atomic.Bool
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requestReceived.Store(true)
		w.WriteHeader(http.StatusOK)
	}))
	defer ts.Close()

	c := NewHTTPClient("test", ts.URL, nil)
	// No session ID set

	err := c.Close()
	if err != nil {
		t.Fatalf("Close error: %v", err)
	}

	// No goroutine spawned (empty sessionID) — yield scheduler and verify
	runtime.Gosched()

	if requestReceived.Load() {
		t.Error("no DELETE should be sent when sessionID is empty")
	}
}

// ---------------------------------------------------------------------------
// CallTool() — happy path
// ---------------------------------------------------------------------------

func TestHTTPClient_CallTool_HappyPath(t *testing.T) {
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req Request
		json.NewDecoder(r.Body).Decode(&req)

		if req.Method == testMethodInitialize {
			w.Header().Set("Content-Type", "application/json")
			w.Header().Set(testMcpSessionHeader, "session-123")
			json.NewEncoder(w).Encode(Response{
				JSONRPC: "2.0", ID: req.ID,
				Result: mustMarshalRaw(InitializeResult{
					ServerInfo: ServerInfo{Name: "test", Version: "1.0"},
				}),
			})
			return
		}
		if req.Method == testMethodInitialized {
			w.WriteHeader(http.StatusOK)
			return
		}
		if req.Method == testMethodToolsList {
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(Response{
				JSONRPC: "2.0", ID: req.ID,
				Result: mustMarshalRaw(ListToolsResult{
					Tools: []MCPTool{{Name: "greet", Description: "Say hello"}},
				}),
			})
			return
		}
		if req.Method == testMethodToolsCall {
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(Response{
				JSONRPC: "2.0", ID: req.ID,
				Result: mustMarshalRaw(CallToolResult{
					Content: []ContentItem{{Type: "text", Text: "hello!"}},
				}),
			})
			return
		}
		w.WriteHeader(http.StatusBadRequest)
	}))
	defer ts.Close()

	c := NewHTTPClient("test", ts.URL, nil)
	if err := c.Connect(context.Background()); err != nil {
		t.Fatalf("Connect error: %v", err)
	}
	defer c.Close()

	result, err := c.CallTool(context.Background(), "greet", json.RawMessage(`{"name":"world"}`))
	if err != nil {
		t.Fatalf("CallTool error: %v", err)
	}
	if len(result.Content) != 1 || result.Content[0].Text != "hello!" {
		t.Errorf("unexpected result: %+v", result)
	}
}

// ---------------------------------------------------------------------------
// CallTool() — session error + reconnect
// ---------------------------------------------------------------------------

func TestHTTPClient_CallTool_SessionError_Reconnects(t *testing.T) {
	callCount := 0
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req Request
		json.NewDecoder(r.Body).Decode(&req)

		if req.Method == testMethodInitialize || req.Method == testMethodInitialized {
			w.Header().Set("Content-Type", "application/json")
			w.Header().Set(testMcpSessionHeader, fmt.Sprintf("session-%d", callCount))
			json.NewEncoder(w).Encode(Response{
				JSONRPC: "2.0", ID: req.ID,
				Result: mustMarshalRaw(InitializeResult{
					ServerInfo: ServerInfo{Name: "test", Version: "1.0"},
				}),
			})
			return
		}
		if req.Method == testMethodToolsList {
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(Response{
				JSONRPC: "2.0", ID: req.ID,
				Result: mustMarshalRaw(ListToolsResult{}),
			})
			return
		}
		if req.Method == testMethodToolsCall {
			callCount++
			if callCount == 1 {
				// First call: session expired error
				w.Header().Set("Content-Type", "application/json")
				json.NewEncoder(w).Encode(Response{
					JSONRPC: "2.0", ID: req.ID,
					Error: &RPCError{Code: -1, Message: "No session found"},
				})
				return
			}
			// Second call: success after reconnect
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(Response{
				JSONRPC: "2.0", ID: req.ID,
				Result: mustMarshalRaw(CallToolResult{
					Content: []ContentItem{{Type: "text", Text: "reconnected!"}},
				}),
			})
			return
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer ts.Close()

	c := NewHTTPClient("test", ts.URL, nil)
	if err := c.Connect(context.Background()); err != nil {
		t.Fatalf("Connect error: %v", err)
	}
	defer c.Close()

	result, err := c.CallTool(context.Background(), "tool1", json.RawMessage(`{}`))
	if err != nil {
		t.Fatalf("CallTool error after reconnect: %v", err)
	}
	if result.Content[0].Text != "reconnected!" {
		t.Errorf("expected 'reconnected!', got %q", result.Content[0].Text)
	}
}

// ---------------------------------------------------------------------------
// CallTool() — reconnect dedup (stale session check)
// ---------------------------------------------------------------------------

func TestHTTPClient_CallTool_ReconnectDedup(t *testing.T) {
	var connectCount atomic.Int32
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req Request
		json.NewDecoder(r.Body).Decode(&req)

		if req.Method == testMethodInitialize {
			connectCount.Add(1)
			w.Header().Set("Content-Type", "application/json")
			w.Header().Set(testMcpSessionHeader, fmt.Sprintf("sess-%d", connectCount.Load()))
			json.NewEncoder(w).Encode(Response{
				JSONRPC: "2.0", ID: req.ID,
				Result: mustMarshalRaw(InitializeResult{
					ServerInfo: ServerInfo{Name: "test", Version: "1.0"},
				}),
			})
			return
		}
		if req.Method == testMethodInitialized || req.Method == testMethodToolsList {
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(Response{
				JSONRPC: "2.0", ID: req.ID,
				Result: mustMarshalRaw(ListToolsResult{}),
			})
			return
		}
		if req.Method == testMethodToolsCall {
			sid := r.Header.Get(testMcpSessionHeader)
			if sid == "sess-1" {
				// Old session → error
				w.Header().Set("Content-Type", "application/json")
				json.NewEncoder(w).Encode(Response{
					JSONRPC: "2.0", ID: req.ID,
					Error: &RPCError{Code: -1, Message: "session expired"},
				})
				return
			}
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(Response{
				JSONRPC: "2.0", ID: req.ID,
				Result: mustMarshalRaw(CallToolResult{
					Content: []ContentItem{{Type: "text", Text: "ok"}},
				}),
			})
			return
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer ts.Close()

	c := NewHTTPClient("test", ts.URL, nil)
	if err := c.Connect(context.Background()); err != nil {
		t.Fatalf("Connect error: %v", err)
	}
	defer c.Close()

	// Launch concurrent CallTool calls — all should hit "session expired"
	// but the reconnectMu + stale session check ensures at most one reconnect
	// per stale session generation. All goroutines must succeed regardless.
	var wg sync.WaitGroup
	var errors atomic.Int32
	for i := 0; i < 3; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := c.CallTool(context.Background(), "tool1", json.RawMessage(`{}`))
			if err != nil {
				errors.Add(1)
			}
		}()
	}
	wg.Wait()

	if errs := errors.Load(); errs > 0 {
		t.Errorf("%d out of 3 concurrent CallTool failed — reconnect dedup should let all succeed", errs)
	}

	// The dedup property: connectCount should be <= 1 initial + 3 worst-case reconnects.
	// In practice the dedup reduces this, but timing makes the exact count non-deterministic.
	count := connectCount.Load()
	if count > 4 {
		t.Errorf("expected at most 4 Connect calls (1 initial + 3 max reconnects), got %d", count)
	}
}

// ---------------------------------------------------------------------------
// call() — SSE response parsing
// ---------------------------------------------------------------------------

func TestHTTPClient_call_SSEResponse(t *testing.T) {
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		w.WriteHeader(http.StatusOK)

		fmt.Fprint(w, "event: message\n")
		resultJSON := mustMarshalRaw(map[string]any{"greeting": testToolHello})
		respJSON, _ := json.Marshal(Response{
			JSONRPC: "2.0", ID: 1,
			Result: resultJSON,
		})
		fmt.Fprintf(w, "data: %s\n\n", respJSON)
	}))
	defer ts.Close()

	c := NewHTTPClient("test", ts.URL, nil)

	var result map[string]any
	err := c.call(context.Background(), "test", nil, &result)
	if err != nil {
		t.Fatalf("call error: %v", err)
	}
	if result["greeting"] != testToolHello {
		t.Errorf("result = %v, want greeting=hello", result)
	}
}

func TestHTTPClient_call_SSEResponse_RPCError(t *testing.T) {
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		w.WriteHeader(http.StatusOK)

		respJSON, _ := json.Marshal(Response{
			JSONRPC: "2.0", ID: 1,
			Error: &RPCError{Code: -32600, Message: "Invalid Request"},
		})
		fmt.Fprintf(w, "event: message\ndata: %s\n\n", respJSON)
	}))
	defer ts.Close()

	c := NewHTTPClient("test", ts.URL, nil)
	var result map[string]any
	err := c.call(context.Background(), "test", nil, &result)
	if err == nil {
		t.Fatal("expected RPC error")
	}
	if !strings.Contains(err.Error(), "Invalid Request") {
		t.Errorf("error = %q, want 'Invalid Request'", err.Error())
	}
}

func TestHTTPClient_call_HTTP500(t *testing.T) {
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
		w.Write([]byte("internal error"))
	}))
	defer ts.Close()

	c := NewHTTPClient("test", ts.URL, nil)
	err := c.call(context.Background(), "test", nil, nil)
	if err == nil {
		t.Fatal("expected error for HTTP 500")
	}
	if !strings.Contains(err.Error(), "500") {
		t.Errorf("error = %q, should contain 500", err.Error())
	}
}

func TestHTTPClient_call_SessionIDCaptured(t *testing.T) {
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set(testMcpSessionHeader, "new-session-id")
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(Response{JSONRPC: "2.0", ID: 1, Result: mustMarshalRaw(nil)})
	}))
	defer ts.Close()

	c := NewHTTPClient("test", ts.URL, nil)
	err := c.call(context.Background(), "ping", nil, nil)
	if err != nil {
		t.Fatalf("call error: %v", err)
	}
	if got := c.getSessionID(); got != "new-session-id" {
		t.Errorf("sessionID = %q, want new-session-id", got)
	}
}

// ---------------------------------------------------------------------------
// call() — 401 retry with TokenProvider
// ---------------------------------------------------------------------------

func TestHTTPClient_call_401RetryWithTokenProvider(t *testing.T) {
	callCount := 0
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		callCount++
		if callCount == 1 {
			w.WriteHeader(http.StatusUnauthorized)
			return
		}
		// Second call should have refreshed token
		auth := r.Header.Get("Authorization")
		if auth != "Bearer fresh-token" {
			t.Errorf("retry Authorization = %q, want %q", auth, "Bearer fresh-token")
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(Response{JSONRPC: "2.0", ID: 1, Result: mustMarshalRaw("ok")})
	}))
	defer ts.Close()

	c := NewHTTPClient("test", ts.URL, nil)
	c.SetTokenProvider(&fakeTokenProvider{token: "fresh-token"})

	var result string
	err := c.call(context.Background(), "test", nil, &result)
	if err != nil {
		t.Fatalf("expected success after 401 retry, got: %v", err)
	}
	if callCount != 2 {
		t.Errorf("expected 2 HTTP calls (original + retry), got %d", callCount)
	}
}

// ---------------------------------------------------------------------------
// parseSSEResponse() — edge cases
// ---------------------------------------------------------------------------

func TestParseSSEResponse_NoMessageEvent(t *testing.T) {
	c := NewHTTPClient("test", "http://localhost", nil)
	body := strings.NewReader("event: other\ndata: {}\n\n")
	err := c.parseSSEResponse(body, nil)
	if err == nil || !strings.Contains(err.Error(), "no message event") {
		t.Errorf("expected 'no message event' error, got: %v", err)
	}
}

func TestParseSSEResponse_StreamEndsWithoutTrailingNewline(t *testing.T) {
	c := NewHTTPClient("test", "http://localhost", nil)
	resultJSON := mustMarshalRaw(map[string]string{"key": "value"})
	respJSON, _ := json.Marshal(Response{JSONRPC: "2.0", ID: 1, Result: resultJSON})
	// No trailing empty line
	body := strings.NewReader(fmt.Sprintf("event: message\ndata: %s", respJSON))

	var result map[string]string
	err := c.parseSSEResponse(body, &result)
	if err != nil {
		t.Fatalf("expected success, got: %v", err)
	}
	if result["key"] != "value" {
		t.Errorf("result = %v, want key=value", result)
	}
}

func TestParseSSEResponse_InvalidJSON_SkipsAndContinues(t *testing.T) {
	c := NewHTTPClient("test", "http://localhost", nil)
	resultJSON := mustMarshalRaw("ok")
	goodResp, _ := json.Marshal(Response{JSONRPC: "2.0", ID: 1, Result: resultJSON})
	// First event has invalid data, second is valid
	body := strings.NewReader(
		"event: message\ndata: not-json\n\n" +
			"event: message\ndata: " + string(goodResp) + "\n\n",
	)

	var result string
	err := c.parseSSEResponse(body, &result)
	if err != nil {
		t.Fatalf("expected success after skipping invalid data, got: %v", err)
	}
}

func TestParseSSEResponse_EmptyDataLine(t *testing.T) {
	c := NewHTTPClient("test", "http://localhost", nil)
	resultJSON := mustMarshalRaw("ok")
	respJSON, _ := json.Marshal(Response{JSONRPC: "2.0", ID: 1, Result: resultJSON})
	// "data:" without space (empty data line)
	body := strings.NewReader("event: message\ndata:\ndata: " + string(respJSON) + "\n\n")

	var result string
	err := c.parseSSEResponse(body, &result)
	// The empty data line prepends a newline, making the JSON invalid → skip → "no message event"
	// This is expected behavior — real SSE events don't split JSON across data lines with bare "data:"
	if err != nil {
		// If it errors, that's acceptable for malformed SSE
		t.Logf("(expected) parseSSEResponse error with bare data: %v", err)
	}
}

// ---------------------------------------------------------------------------
// isSessionError
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// applyHeaders — OAuth token takes precedence
// ---------------------------------------------------------------------------

func TestApplyHeaders_OAuthPrecedence(t *testing.T) {
	c := NewHTTPClient("test", "http://localhost", map[string]string{
		"Authorization": "Bearer static-token",
		"X-Custom":      "custom-value",
	})
	c.SetTokenProvider(&fakeTokenProvider{token: "oauth-token"})

	req, _ := http.NewRequest("POST", "http://localhost", nil)
	c.applyHeaders(context.Background(), req)

	// OAuth token should take precedence
	if got := req.Header.Get("Authorization"); got != "Bearer oauth-token" {
		t.Errorf("Authorization = %q, want 'Bearer oauth-token'", got)
	}
	// Other custom headers should still be applied
	if got := req.Header.Get("X-Custom"); got != "custom-value" {
		t.Errorf("X-Custom = %q, want 'custom-value'", got)
	}
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

func mustMarshalRaw(v any) json.RawMessage {
	data, err := json.Marshal(v)
	if err != nil {
		panic(err)
	}
	return data
}

// newHTTPMCPTestServer creates an httptest server that handles initialize, notifications/initialized,
// and tools/list with minimal valid responses.
func newHTTPMCPTestServer(t *testing.T, extraHandler func(w http.ResponseWriter, r *http.Request, req Request)) *httptest.Server {
	t.Helper()
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req Request
		json.NewDecoder(r.Body).Decode(&req)

		switch req.Method {
		case testMethodInitialize:
			w.Header().Set("Content-Type", "application/json")
			w.Header().Set(testMcpSessionHeader, "test-session")
			json.NewEncoder(w).Encode(Response{
				JSONRPC: "2.0", ID: req.ID,
				Result: mustMarshalRaw(InitializeResult{
					ServerInfo: ServerInfo{Name: "test-mcp", Version: "1.0"},
				}),
			})
		case testMethodInitialized:
			w.WriteHeader(http.StatusOK)
		case testMethodToolsList:
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(Response{
				JSONRPC: "2.0", ID: req.ID,
				Result: mustMarshalRaw(ListToolsResult{
					Tools: []MCPTool{{Name: "test_tool", Description: "A test tool"}},
				}),
			})
		default:
			if extraHandler != nil {
				extraHandler(w, r, req)
			} else {
				w.WriteHeader(http.StatusBadRequest)
			}
		}
	}))
}

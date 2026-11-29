package mcp

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/kear07/ghost-server/internal/httputil"
)

// ---------------------------------------------------------------------------
// HTTPClient — communicates with MCP server over Streamable HTTP transport
// ---------------------------------------------------------------------------

// TokenProvider is an optional interface for dynamic token injection.
// When set on an HTTPClient, it provides fresh tokens for every request,
// enabling transparent OAuth token refresh.
type TokenProvider interface {
	// GetAccessToken returns a valid access token (refreshing if needed).
	// Returns empty string and error if no token is available.
	GetAccessToken() (string, error)
}

// TokenRefresher extends TokenProvider with the ability to force a token
// refresh. Used by the 401 retry logic to ensure the retried request gets
// a genuinely new token instead of the same expired one.
type TokenRefresher interface {
	TokenProvider
	// ForceRefresh discards the current access token and obtains a new one.
	// Returns the new access token or an error.
	ForceRefresh() (string, error)
}

// WWWAuthHandler is optionally implemented by a TokenProvider to receive
// the parsed WWW-Authenticate challenge from a 401 response. This lets the
// OAuth provider update scope/resource before the token refresh retry.
type WWWAuthHandler interface {
	// HandleWWWAuthenticate processes a parsed WWW-Authenticate challenge.
	HandleWWWAuthenticate(challenge WWWAuthChallenge)
}

// HTTPClient is an MCP client that communicates over HTTP POST requests.
// The server may respond with application/json or text/event-stream (SSE).
// Implements the MCP Streamable HTTP transport spec (2024-11-05).
type HTTPClient struct {
	name    string
	url     string
	headers map[string]string // custom headers (e.g. Authorization)
	client  *http.Client

	tokenProvider TokenProvider // optional OAuth token provider

	reconnectMu sync.Mutex   // serializes session-expired reconnect in CallTool
	sessionMu   sync.RWMutex // guards sessionID reads/writes
	toolsMu     sync.RWMutex // guards tools and serverInfo reads/writes
	nextID      atomic.Int64
	sessionID   string // Mcp-Session-Id from server

	serverInfo *InitializeResult
	tools      []MCPTool
}

// getSessionID returns the current session ID (thread-safe).
func (c *HTTPClient) getSessionID() string {
	c.sessionMu.RLock()
	defer c.sessionMu.RUnlock()
	return c.sessionID
}

// setSessionID updates the session ID (thread-safe).
func (c *HTTPClient) setSessionID(id string) {
	c.sessionMu.Lock()
	c.sessionID = id
	c.sessionMu.Unlock()
}

// clearSessionID clears the session ID and returns the old value (thread-safe).
func (c *HTTPClient) clearSessionID() string {
	c.sessionMu.Lock()
	old := c.sessionID
	c.sessionID = ""
	c.sessionMu.Unlock()
	return old
}

// NewHTTPClient creates a new HTTP-based MCP client.
// headers are optional custom HTTP headers injected into every request
// (useful for Authorization, API keys, etc.).
func NewHTTPClient(name, url string, headers map[string]string) *HTTPClient {
	return &HTTPClient{
		name:    name,
		url:     url,
		headers: headers,
		client:  httputil.NewClient(5 * time.Minute),
	}
}

// SetTokenProvider sets an OAuth token provider for dynamic token injection.
// When set, the provider's token is injected as an Authorization header before
// every request, taking precedence over any static Authorization header.
func (c *HTTPClient) SetTokenProvider(tp TokenProvider) {
	c.tokenProvider = tp
}

// Connect performs the MCP initialization handshake and discovers tools.
func (c *HTTPClient) Connect(ctx context.Context) error {
	slog.Info("mcp: connecting (http)", "name", c.name, "url", c.url)

	// Initialize
	var initResult InitializeResult
	err := c.call(ctx, "initialize", map[string]any{
		"protocolVersion": "2024-11-05",
		"clientInfo": map[string]any{
			"name":    "ghost-server",
			"version": "1.0.0",
		},
		"capabilities": map[string]any{},
	}, &initResult)
	if err != nil {
		return fmt.Errorf("mcp: initialize failed: %w", err)
	}
	c.toolsMu.Lock()
	c.serverInfo = &initResult
	c.toolsMu.Unlock()
	slog.Info("mcp: initialized (http)", "name", c.name, "server", initResult.ServerInfo.Name, "version", initResult.ServerInfo.Version)

	// Send initialized notification (fire-and-forget, no response expected)
	_ = c.notify(ctx, "notifications/initialized", nil)

	// Discover tools
	var toolsResult ListToolsResult
	err = c.call(ctx, "tools/list", nil, &toolsResult)
	if err != nil {
		slog.Warn("mcp: tools/list failed (http)", "name", c.name, "err", err)
	} else {
		c.toolsMu.Lock()
		c.tools = toolsResult.Tools
		c.toolsMu.Unlock()
		slog.Info("mcp: discovered tools (http)", "name", c.name, "count", len(c.tools))
	}

	return nil
}

// Close sends an HTTP DELETE to terminate the MCP session (per spec), then
// cleans up the client. The DELETE is fire-and-forget with a short timeout —
// it must not block shutdown.
func (c *HTTPClient) Close() error {
	slog.Info("mcp: disconnecting (http)", "name", c.name)

	sessionID := c.clearSessionID()

	if sessionID != "" {
		// Fire-and-forget DELETE with 5s timeout
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()

			req, err := http.NewRequestWithContext(ctx, "DELETE", c.url, nil)
			if err != nil {
				slog.Debug("mcp: close DELETE request create failed", "name", c.name, "err", err)
				return
			}
			req.Header.Set("Mcp-Session-Id", sessionID)
			for k, v := range c.headers {
				req.Header.Set(k, v)
			}

			resp, err := c.client.Do(req)
			if err != nil {
				slog.Debug("mcp: close DELETE failed", "name", c.name, "err", err)
				return
			}
			io.Copy(io.Discard, resp.Body)
			resp.Body.Close()
			slog.Debug("mcp: close DELETE sent", "name", c.name, "status", resp.StatusCode)
		}()
	}

	return nil
}

// Name returns the MCP server name.
func (c *HTTPClient) Name() string { return c.name }

// Tools returns the discovered MCP tools.
func (c *HTTPClient) Tools() []MCPTool {
	c.toolsMu.RLock()
	defer c.toolsMu.RUnlock()
	return c.tools
}

// ServerInfoResult returns the server info from initialization.
func (c *HTTPClient) ServerInfoResult() *InitializeResult {
	c.toolsMu.RLock()
	defer c.toolsMu.RUnlock()
	return c.serverInfo
}

// CallTool executes a tool on the MCP server and returns the result.
// If the call fails due to a stale/expired session, it automatically
// reconnects and retries once.
func (c *HTTPClient) CallTool(ctx context.Context, name string, args json.RawMessage) (*CallToolResult, error) {
	params := map[string]any{
		"name":      name,
		"arguments": args,
	}
	// Propagate Shadow session ID via _meta so MCP servers know which conversation triggered the call
	if shadowSID := ShadowSessionIDFromContext(ctx); shadowSID != "" {
		params["_meta"] = map[string]any{"shadowSessionId": shadowSID}
	}

	var result CallToolResult
	err := c.call(ctx, "tools/call", params, &result)
	if err != nil && isSessionError(err) {
		// Capture the stale session ID to detect if another goroutine already reconnected.
		staleSession := c.getSessionID()

		c.reconnectMu.Lock()
		// If the session changed while we waited for the lock, another goroutine
		// already reconnected. Skip reconnect and just retry the call.
		if currentSession := c.getSessionID(); currentSession != "" && currentSession != staleSession {
			slog.Debug("mcp: session already refreshed by another goroutine", "name", c.name)
		} else {
			slog.Warn("mcp: session expired, reconnecting", "name", c.name, "err", err)
			c.clearSessionID()
			if reconnErr := c.Connect(ctx); reconnErr != nil {
				c.reconnectMu.Unlock()
				return nil, fmt.Errorf("reconnect failed after session error: %w (original: %v)", reconnErr, err)
			}
		}
		// Retry the call with the fresh session
		result = CallToolResult{}
		err = c.call(ctx, "tools/call", params, &result)
		c.reconnectMu.Unlock()
	}
	if err != nil {
		return nil, err
	}
	return &result, nil
}

// isSessionError returns true if the error looks like a stale/expired MCP
// session (e.g. "No session found", HTTP 404 on a session-based server).
func isSessionError(err error) bool {
	if err == nil {
		return false
	}
	msg := strings.ToLower(err.Error())
	if strings.Contains(msg, "no session found") ||
		strings.Contains(msg, "session not found") ||
		strings.Contains(msg, "session expired") ||
		strings.Contains(msg, "expired session") ||
		strings.Contains(msg, "missing session") ||
		strings.Contains(msg, "invalid session") {
		return true
	}
	return strings.Contains(msg, "http 404") ||
		strings.Contains(msg, "http 410")
}

// ---------------------------------------------------------------------------
// Internal HTTP/SSE communication
// ---------------------------------------------------------------------------

// call sends a JSON-RPC request via HTTP POST and parses the response.
// Handles both application/json and text/event-stream (SSE) responses.
// If a TokenProvider is set and the server returns 401, the call is retried
// once with a (potentially refreshed) token.
func (c *HTTPClient) call(ctx context.Context, method string, params any, result any) error {
	id := c.nextID.Add(1)

	req := Request{
		JSONRPC: "2.0",
		ID:      id,
		Method:  method,
		Params:  params,
	}

	body, err := json.Marshal(req)
	if err != nil {
		return fmt.Errorf("marshal request: %w", err)
	}

	httpReq, err := http.NewRequestWithContext(ctx, "POST", c.url, bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("create request: %w", err)
	}

	c.applyHeaders(ctx, httpReq)

	resp, err := c.client.Do(httpReq)
	if err != nil {
		return fmt.Errorf("http request: %w", err)
	}
	defer resp.Body.Close()

	// If 401 and we have a token provider, retry once with a fresh token
	if resp.StatusCode == http.StatusUnauthorized && c.tokenProvider != nil {
		// Parse WWW-Authenticate header(s) to extract scope and resource
		// (MCP spec §2.3.2). Servers may send multiple WWW-Authenticate
		// headers (RFC 7235 §4.1), so join all values before parsing.
		if values := resp.Header.Values("WWW-Authenticate"); len(values) > 0 {
			wwwAuth := strings.Join(values, ", ")
			if handler, ok := c.tokenProvider.(WWWAuthHandler); ok {
				challenge := ParseWWWAuthenticate(wwwAuth)
				handler.HandleWWWAuthenticate(challenge)
			}
		}

		io.Copy(io.Discard, resp.Body)
		resp.Body.Close()

		// Force a token refresh if the provider supports it, so the retry
		// uses a genuinely new token instead of the same expired one.
		if refresher, ok := c.tokenProvider.(TokenRefresher); ok {
			if _, err := refresher.ForceRefresh(); err != nil {
				slog.Warn("mcp: force refresh failed on 401 retry", "name", c.name, "err", err)
			}
		}

		slog.Info("mcp: got 401, retrying with refreshed token", "name", c.name)

		httpReq2, err := http.NewRequestWithContext(ctx, "POST", c.url, bytes.NewReader(body))
		if err != nil {
			return fmt.Errorf("create retry request: %w", err)
		}
		c.applyHeaders(ctx, httpReq2)

		resp, err = c.client.Do(httpReq2)
		if err != nil {
			return fmt.Errorf("http retry request: %w", err)
		}
		defer resp.Body.Close()
	}

	if resp.StatusCode != http.StatusOK {
		bodyBytes, _ := io.ReadAll(resp.Body)
		return fmt.Errorf("http %d: %s", resp.StatusCode, string(bodyBytes))
	}

	// Capture session ID from response
	if sid := resp.Header.Get("Mcp-Session-Id"); sid != "" {
		c.setSessionID(sid)
	}

	ct := resp.Header.Get("Content-Type")

	switch {
	case strings.HasPrefix(ct, "text/event-stream"):
		return c.parseSSEResponse(resp.Body, result)
	case strings.HasPrefix(ct, "application/json"):
		return c.parseJSONResponse(resp.Body, result)
	default:
		// Try JSON as fallback
		return c.parseJSONResponse(resp.Body, result)
	}
}

// notify sends a JSON-RPC notification (no id, no response expected).
func (c *HTTPClient) notify(ctx context.Context, method string, params any) error {
	notification := struct {
		JSONRPC string `json:"jsonrpc"`
		Method  string `json:"method"`
		Params  any    `json:"params,omitempty"`
	}{
		JSONRPC: "2.0",
		Method:  method,
		Params:  params,
	}

	body, err := json.Marshal(notification)
	if err != nil {
		return err
	}

	httpReq, err := http.NewRequestWithContext(ctx, "POST", c.url, bytes.NewReader(body))
	if err != nil {
		return err
	}

	c.applyHeaders(ctx, httpReq)

	resp, err := c.client.Do(httpReq)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	// Notifications may return 200 or 202 — we don't need the body
	io.Copy(io.Discard, resp.Body)
	return nil
}

// applyHeaders sets standard and custom headers on an HTTP request,
// including the dynamic OAuth token if a TokenProvider is set.
func (c *HTTPClient) applyHeaders(ctx context.Context, req *http.Request) {
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json, text/event-stream")
	if sid := c.getSessionID(); sid != "" {
		req.Header.Set("Mcp-Session-Id", sid)
	}
	// Propagate Shadow session ID so MCP servers know which conversation triggered the call
	if shadowSID := ShadowSessionIDFromContext(ctx); shadowSID != "" {
		req.Header.Set("X-Shadow-Session-Id", shadowSID)
	}
	// Inject token from provider if available (takes precedence over static Authorization)
	var oauthTokenSet bool
	if c.tokenProvider != nil {
		if token, err := c.tokenProvider.GetAccessToken(); err == nil && token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
			oauthTokenSet = true
		}
	}
	// Static headers (may include Authorization if no OAuth)
	for k, v := range c.headers {
		// Don't override Authorization if an OAuth token was actually set
		if oauthTokenSet && strings.EqualFold(k, "Authorization") {
			continue
		}
		req.Header.Set(k, v)
	}
}

// parseJSONResponse reads a plain JSON-RPC response.
func (c *HTTPClient) parseJSONResponse(r io.Reader, result any) error {
	var resp Response
	if err := json.NewDecoder(r).Decode(&resp); err != nil {
		return fmt.Errorf("decode json response: %w", err)
	}
	if resp.Error != nil {
		return resp.Error
	}
	if result != nil && resp.Result != nil {
		return json.Unmarshal(resp.Result, result)
	}
	return nil
}

// parseSSEResponse reads an SSE stream and extracts the JSON-RPC response
// from the first "message" event's data field.
func (c *HTTPClient) parseSSEResponse(r io.Reader, result any) error {
	scanner := bufio.NewScanner(r)
	// MCP responses (especially from Figma) can be very large (screenshots,
	// metadata XML). The default 64KB buffer is not enough.
	scanner.Buffer(make([]byte, 0, 256*1024), 4*1024*1024) // up to 4MB per line

	var eventType string
	var dataLines []string

	for scanner.Scan() {
		line := scanner.Text()

		if line == "" {
			// Empty line = end of event
			if eventType == "message" && len(dataLines) > 0 {
				data := strings.Join(dataLines, "\n")
				var resp Response
				if err := json.Unmarshal([]byte(data), &resp); err != nil {
					slog.Debug("mcp: invalid SSE data", "name", c.name, "err", err, "data", data)
					// Reset and continue looking for more events
					eventType = ""
					dataLines = nil
					continue
				}
				if resp.Error != nil {
					return resp.Error
				}
				if result != nil && resp.Result != nil {
					return json.Unmarshal(resp.Result, result)
				}
				return nil
			}
			// Reset for next event
			eventType = ""
			dataLines = nil
			continue
		}

		switch {
		case strings.HasPrefix(line, "event: "):
			eventType = strings.TrimPrefix(line, "event: ")
		case strings.HasPrefix(line, "data: "):
			dataLines = append(dataLines, strings.TrimPrefix(line, "data: "))
		case line == "data:":
			dataLines = append(dataLines, "")
		}
	}

	// Handle case where stream ends without trailing empty line
	if eventType == "message" && len(dataLines) > 0 {
		data := strings.Join(dataLines, "\n")
		var resp Response
		if err := json.Unmarshal([]byte(data), &resp); err != nil {
			return fmt.Errorf("decode SSE data: %w", err)
		}
		if resp.Error != nil {
			return resp.Error
		}
		if result != nil && resp.Result != nil {
			return json.Unmarshal(resp.Result, result)
		}
		return nil
	}

	if err := scanner.Err(); err != nil {
		return fmt.Errorf("read SSE stream: %w", err)
	}

	return fmt.Errorf("no message event received in SSE stream")
}

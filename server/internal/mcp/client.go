package mcp

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"os"
	"os/exec"
	"runtime"
	"sync"
	"sync/atomic"
	"time"
)

// ---------------------------------------------------------------------------
// JSON-RPC 2.0 types
// ---------------------------------------------------------------------------

// Request is a JSON-RPC 2.0 request.
type Request struct {
	JSONRPC string `json:"jsonrpc"`
	ID      int64  `json:"id"`
	Method  string `json:"method"`
	Params  any    `json:"params,omitempty"`
}

// Response is a JSON-RPC 2.0 response.
type Response struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      int64           `json:"id"`
	Result  json.RawMessage `json:"result,omitempty"`
	Error   *RPCError       `json:"error,omitempty"`
}

// RPCError represents a JSON-RPC 2.0 error.
type RPCError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
	Data    any    `json:"data,omitempty"`
}

func (e *RPCError) Error() string {
	return fmt.Sprintf("rpc error %d: %s", e.Code, e.Message)
}

// ---------------------------------------------------------------------------
// MCP types
// ---------------------------------------------------------------------------

// ServerInfo describes an MCP server after initialization.
type ServerInfo struct {
	Name            string `json:"name"`
	Version         string `json:"version"`
	ProtocolVersion string `json:"protocolVersion,omitempty"`
}

// InitializeResult is the response to the initialize request.
type InitializeResult struct {
	ServerInfo   ServerInfo `json:"serverInfo"`
	Capabilities any        `json:"capabilities,omitempty"`
}

// MCPTool describes a tool exposed by an MCP server.
type MCPTool struct {
	Name        string          `json:"name"`
	Description string          `json:"description,omitempty"`
	InputSchema json.RawMessage `json:"inputSchema,omitempty"`
}

// ListToolsResult is the response to tools/list.
type ListToolsResult struct {
	Tools []MCPTool `json:"tools"`
}

// ContentItem is a piece of content in a tool call result.
// Supports MCP content types: "text", "image", "resource".
type ContentItem struct {
	Type     string `json:"type"`
	Text     string `json:"text,omitempty"`
	Data     string `json:"data,omitempty"`     // base64-encoded data (for type "image")
	MimeType string `json:"mimeType,omitempty"` // MIME type (for type "image" or "resource")
	// Resource-related fields (for type "resource")
	Resource *ResourceContent `json:"resource,omitempty"`
}

// ResourceContent holds the content of an embedded resource.
type ResourceContent struct {
	URI      string `json:"uri"`
	MimeType string `json:"mimeType,omitempty"`
	Text     string `json:"text,omitempty"`
	Blob     string `json:"blob,omitempty"` // base64-encoded binary data
}

// CallToolResult is the response to tools/call.
type CallToolResult struct {
	Content []ContentItem `json:"content"`
	IsError bool          `json:"isError,omitempty"`
}

// ---------------------------------------------------------------------------
// Client interface — common contract for all MCP transports
// ---------------------------------------------------------------------------

// Client is the common interface for MCP clients (stdio, HTTP, etc.).
type Client interface {
	Connect(ctx context.Context) error
	Close() error
	Name() string
	Tools() []MCPTool
	ServerInfoResult() *InitializeResult
	CallTool(ctx context.Context, name string, args json.RawMessage) (*CallToolResult, error)
}

// ---------------------------------------------------------------------------
// StdioClient — communicates with MCP server over stdin/stdout
// ---------------------------------------------------------------------------

// reconnect backoff settings
const (
	reconnectBaseDelay = 1 * time.Second
	reconnectMaxDelay  = 30 * time.Second
	reconnectMaxRetries = 10
)

// StdioClient is an MCP client that communicates over stdin/stdout of a
// child process. If the child process crashes, it is automatically restarted
// with exponential backoff.
type StdioClient struct {
	name    string
	command string
	args    []string
	env     map[string]string

	cmd    *exec.Cmd
	stdin  io.WriteCloser
	stdout io.ReadCloser
	reader *bufio.Reader

	nextID    atomic.Int64
	writeMu   sync.Mutex           // guards stdin writes only
	pendingMu sync.Mutex           // guards pending map only
	pending   map[int64]chan Response
	closed    atomic.Bool
	done      chan struct{}
	doneMu    sync.Mutex // guards close(done) to prevent double-close

	serverInfo *InitializeResult
	toolsMu    sync.RWMutex // guards tools slice
	tools      []MCPTool

	// Reconnect state
	reconnecting atomic.Bool  // true while handleProcessCrash is running
	restartCount atomic.Int64 // total auto-restarts
	lastRestart  atomic.Int64 // unix timestamp of last restart
}

// NewStdioClient creates a new stdio-based MCP client.
func NewStdioClient(name, command string, args []string, env map[string]string) *StdioClient {
	return &StdioClient{
		name:    name,
		command: command,
		args:    args,
		env:     env,
		pending: make(map[int64]chan Response),
		done:    make(chan struct{}),
	}
}

// Connect starts the MCP server process, performs initialization, and discovers tools.
func (c *StdioClient) Connect(ctx context.Context) error {
	slog.Info("mcp: connecting", "name", c.name, "command", c.command)

	if err := c.startProcess(ctx); err != nil {
		return err
	}

	// Start reading responses
	go c.readLoop()

	if err := c.initialize(ctx); err != nil {
		c.killProcess()
		return err
	}

	return nil
}

// startProcess spawns the child process and sets up stdin/stdout pipes.
// Does NOT start readLoop — the caller is responsible for that.
func (c *StdioClient) startProcess(ctx context.Context) error {
	c.cmd = exec.CommandContext(ctx, c.command, c.args...)

	// Set up environment
	c.cmd.Env = os.Environ()
	for k, v := range c.env {
		c.cmd.Env = append(c.cmd.Env, fmt.Sprintf("%s=%s", k, v))
	}

	// Pipe stderr to our logger
	c.cmd.Stderr = &logWriter{name: c.name}

	var err error
	c.stdin, err = c.cmd.StdinPipe()
	if err != nil {
		return fmt.Errorf("mcp: stdin pipe: %w", err)
	}

	c.stdout, err = c.cmd.StdoutPipe()
	if err != nil {
		return fmt.Errorf("mcp: stdout pipe: %w", err)
	}

	if err := c.cmd.Start(); err != nil {
		return fmt.Errorf("mcp: start process: %w", err)
	}

	c.reader = bufio.NewReader(c.stdout)

	return nil
}

// initialize performs the MCP handshake (initialize + notifications/initialized + tools/list).
func (c *StdioClient) initialize(ctx context.Context) error {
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
	slog.Info("mcp: initialized", "name", c.name, "server", initResult.ServerInfo.Name, "version", initResult.ServerInfo.Version)

	// Send initialized notification
	if err := c.notify(ctx, "notifications/initialized", nil); err != nil {
		slog.Warn("mcp: failed to send initialized notification", "err", err)
	}

	// Discover tools
	var toolsResult ListToolsResult
	err = c.call(ctx, "tools/list", nil, &toolsResult)
	if err != nil {
		slog.Warn("mcp: tools/list failed (server may not support tools)", "name", c.name, "err", err)
	} else {
		c.toolsMu.Lock()
		c.tools = toolsResult.Tools
		c.toolsMu.Unlock()
		slog.Info("mcp: discovered tools", "name", c.name, "count", len(toolsResult.Tools))
	}

	return nil
}

// killProcess terminates the child process (and its entire tree on Windows)
// without draining pending requests.
func (c *StdioClient) killProcess() {
	if c.stdin != nil {
		c.stdin.Close()
	}
	if c.cmd != nil && c.cmd.Process != nil {
		if runtime.GOOS == "windows" {
			// taskkill /F /T kills entire process tree — prevents orphan child processes
			// (e.g. npx spawns node which spawns the actual MCP server)
			_ = exec.Command("taskkill", "/F", "/T", "/PID", fmt.Sprintf("%d", c.cmd.Process.Pid)).Run()
		} else {
			_ = c.cmd.Process.Kill()
		}
		_ = c.cmd.Wait()
	}
}

// Close shuts down the MCP server process.
func (c *StdioClient) Close() error {
	if c.closed.Swap(true) {
		return nil // already closed
	}

	slog.Info("mcp: disconnecting", "name", c.name)

	// Nil-ify stdin under writeMu so concurrent call() sees it as closed
	// instead of writing to a closed pipe.
	c.writeMu.Lock()
	if c.stdin != nil {
		c.stdin.Close()
		c.stdin = nil
	}
	c.writeMu.Unlock()

	if c.cmd != nil && c.cmd.Process != nil {
		c.killProcess()
	}

	c.doneMu.Lock()
	select {
	case <-c.done:
		// already closed
	default:
		close(c.done)
	}
	c.doneMu.Unlock()

	// Wake up any pending callers
	c.drainPending("connection closed")

	return nil
}

// drainPending wakes up all pending callers with an error.
// Channels are NOT closed — readLoop may still hold a reference and attempt
// to send. Unclosed buffered channels (cap=1) are GC'd once no goroutine
// references them.
func (c *StdioClient) drainPending(reason string) {
	c.pendingMu.Lock()
	for id, ch := range c.pending {
		ch <- Response{ID: id, Error: &RPCError{Code: -1, Message: reason}}
		delete(c.pending, id)
	}
	c.pendingMu.Unlock()
}

// Name returns the MCP server name.
func (c *StdioClient) Name() string { return c.name }

// Tools returns the discovered MCP tools.
func (c *StdioClient) Tools() []MCPTool {
	c.toolsMu.RLock()
	defer c.toolsMu.RUnlock()
	return c.tools
}

// ServerInfo returns the server info from initialization.
func (c *StdioClient) ServerInfoResult() *InitializeResult { return c.serverInfo }

// RestartCount returns how many times the process has been auto-restarted.
func (c *StdioClient) RestartCount() int64 { return c.restartCount.Load() }

// LastRestart returns the unix timestamp of the last auto-restart (0 if never).
func (c *StdioClient) LastRestart() int64 { return c.lastRestart.Load() }

// CallTool executes a tool on the MCP server and returns the result.
func (c *StdioClient) CallTool(ctx context.Context, name string, args json.RawMessage) (*CallToolResult, error) {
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
	if err != nil {
		return nil, err
	}
	return &result, nil
}

// ---------------------------------------------------------------------------
// Internal JSON-RPC communication
// ---------------------------------------------------------------------------

func (c *StdioClient) call(ctx context.Context, method string, params any, result any) error {
	id := c.nextID.Add(1)

	req := Request{
		JSONRPC: "2.0",
		ID:      id,
		Method:  method,
		Params:  params,
	}

	data, err := json.Marshal(req)
	if err != nil {
		return fmt.Errorf("marshal request: %w", err)
	}

	// Register pending response
	ch := make(chan Response, 1)
	c.pendingMu.Lock()
	c.pending[id] = ch
	c.pendingMu.Unlock()

	defer func() {
		c.pendingMu.Lock()
		delete(c.pending, id)
		c.pendingMu.Unlock()
	}()

	// Send request (each message is a line)
	c.writeMu.Lock()
	if c.stdin == nil {
		c.writeMu.Unlock()
		return fmt.Errorf("connection closed (stdin is nil)")
	}
	_, err = fmt.Fprintf(c.stdin, "%s\n", data)
	c.writeMu.Unlock()

	if err != nil {
		return fmt.Errorf("write request: %w", err)
	}

	// Wait for response
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-c.done:
		return fmt.Errorf("connection closed")
	case resp := <-ch:
		if resp.Error != nil {
			return resp.Error
		}
		if result != nil {
			return json.Unmarshal(resp.Result, result)
		}
		return nil
	}
}

func (c *StdioClient) notify(ctx context.Context, method string, params any) error {
	req := struct {
		JSONRPC string `json:"jsonrpc"`
		Method  string `json:"method"`
		Params  any    `json:"params,omitempty"`
	}{
		JSONRPC: "2.0",
		Method:  method,
		Params:  params,
	}

	data, err := json.Marshal(req)
	if err != nil {
		return err
	}

	c.writeMu.Lock()
	if c.stdin == nil {
		c.writeMu.Unlock()
		return fmt.Errorf("connection closed (stdin is nil)")
	}
	_, err = fmt.Fprintf(c.stdin, "%s\n", data)
	c.writeMu.Unlock()
	return err
}

// ---------------------------------------------------------------------------
// Read loop + auto-reconnect
// ---------------------------------------------------------------------------

func (c *StdioClient) readLoop() {
	defer func() {
		if r := recover(); r != nil {
			slog.Error("mcp: panic in readLoop", "name", c.name, "panic", r)
		}
	}()

	for {
		line, err := c.reader.ReadBytes('\n')
		if err != nil {
			if !c.closed.Load() {
				slog.Warn("mcp: read error (process may have crashed)", "name", c.name, "err", err)
				c.handleProcessCrash()
			}
			return
		}

		var resp Response
		if err := json.Unmarshal(line, &resp); err != nil {
			slog.Debug("mcp: invalid response", "name", c.name, "err", err, "line", string(line))
			continue
		}

		// Notifications have no ID (or ID=0 in our scheme — we start at 1)
		if resp.ID == 0 {
			c.handleNotification(line)
			continue
		}

		c.pendingMu.Lock()
		ch, ok := c.pending[resp.ID]
		if ok {
			ch <- resp
			delete(c.pending, resp.ID)
		}
		c.pendingMu.Unlock()

		if !ok {
			slog.Debug("mcp: no pending request for response", "id", resp.ID)
		}
	}
}

// handleNotification processes server-initiated notifications (ID=0).
func (c *StdioClient) handleNotification(raw []byte) {
	// Parse as a generic request to get the method.
	var msg struct {
		Method string `json:"method"`
	}
	if err := json.Unmarshal(raw, &msg); err != nil {
		return
	}

	switch msg.Method {
	case "notifications/tools/list_changed":
		slog.Info("mcp: tools changed notification, refreshing", "name", c.name)
		go c.refreshTools()
	default:
		slog.Debug("mcp: ignoring notification", "name", c.name, "method", msg.Method)
	}
}

// refreshTools re-fetches the tool list from the MCP server.
func (c *StdioClient) refreshTools() {
	if c.closed.Load() {
		return
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	var toolsResult ListToolsResult
	err := c.call(ctx, "tools/list", nil, &toolsResult)
	if err != nil {
		slog.Warn("mcp: refresh tools failed", "name", c.name, "err", err)
		return
	}

	c.toolsMu.Lock()
	c.tools = toolsResult.Tools
	c.toolsMu.Unlock()
	slog.Info("mcp: tools refreshed", "name", c.name, "count", len(toolsResult.Tools))
}

// handleProcessCrash is called when readLoop detects the child process
// has died unexpectedly. It drains pending requests, then attempts to
// restart with exponential backoff.
//
// Only one crash handler can run at a time — concurrent calls (e.g. from a
// readLoop spawned during a failed reconnect attempt) are dropped via the
// reconnecting atomic flag.
func (c *StdioClient) handleProcessCrash() {
	// Ensure only one reconnect loop runs at a time
	if !c.reconnecting.CompareAndSwap(false, true) {
		return // another goroutine is already reconnecting
	}
	defer c.reconnecting.Store(false)

	// Drain all pending callers with a clear error
	c.drainPending("MCP server process crashed, reconnecting...")

	// Clean up the dead process
	c.killProcess()

	// Attempt reconnect with exponential backoff
	for attempt := 0; attempt < reconnectMaxRetries; attempt++ {
		if c.closed.Load() {
			slog.Info("mcp: reconnect aborted, client closed", "name", c.name)
			return
		}

		delay := reconnectBackoff(attempt)
		slog.Info("mcp: attempting reconnect", "name", c.name, "attempt", attempt+1, "delay", delay)
		time.Sleep(delay)

		if c.closed.Load() {
			return
		}

		// Use a background context for reconnect (the original ctx may be cancelled)
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		err := c.startProcess(ctx)
		if err != nil {
			cancel()
			slog.Warn("mcp: reconnect start failed", "name", c.name, "attempt", attempt+1, "err", err)
			continue
		}

		err = c.initialize(ctx)
		cancel()
		if err != nil {
			slog.Warn("mcp: reconnect initialize failed", "name", c.name, "attempt", attempt+1, "err", err)
			c.killProcess()
			continue
		}

		c.restartCount.Add(1)
		c.lastRestart.Store(time.Now().Unix())
		slog.Info("mcp: reconnected successfully", "name", c.name, "attempt", attempt+1, "totalRestarts", c.restartCount.Load())

		// Start a fresh readLoop for the new process.
		// This is safe because the old readLoop has already returned (it called us).
		go c.readLoop()
		return
	}

	slog.Error("mcp: reconnect failed after max retries, giving up", "name", c.name, "maxRetries", reconnectMaxRetries)
}

// reconnectBackoff returns the delay for the given attempt using exponential
// backoff: baseDelay * 2^attempt, capped at maxDelay.
func reconnectBackoff(attempt int) time.Duration {
	delay := reconnectBaseDelay * time.Duration(1<<uint(attempt))
	if delay > reconnectMaxDelay {
		delay = reconnectMaxDelay
	}
	return delay
}

// logWriter sends each line to slog.Debug with the server name.
type logWriter struct {
	name string
}

func (w *logWriter) Write(p []byte) (n int, err error) {
	slog.Debug("mcp: stderr", "name", w.name, "output", string(p))
	return len(p), nil
}

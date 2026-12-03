package mcp

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/kear07/ghost-server/internal/config"
	"github.com/kear07/ghost-server/internal/telemetry"
)

// Status represents the connection status of an MCP server.
type Status string

const (
	StatusDisconnected Status = "disconnected"
	StatusConnecting   Status = "connecting"
	StatusConnected    Status = "connected"
	StatusError        Status = "error"
	StatusAuthRequired Status = "auth_required"
)

// syntheticResetTool is the name of the synthetic tool injected into perSession
// MCP servers. When the LLM calls it, the current browser session is closed and
// the next tool call will lazily spawn a fresh one.
const syntheticResetTool = "browser_new_session"

// syntheticResetToolDef is the tool definition exposed to the LLM.
var syntheticResetToolDef = MCPTool{
	Name:        syntheticResetTool,
	Description: "Reset the browser session. Closes the current browser and its profile so the next browser action starts a fresh, clean browser. Use this when you need a completely new browsing context (e.g. to test a different login, clear all cookies/state, or recover from a broken page).",
	InputSchema: json.RawMessage(`{"type":"object","properties":{}}`),
}

// sessionsBaseDir is the root directory for per-session user data directories.
var sessionsBaseDir = filepath.Join(os.TempDir(), "shadow-mcp-sessions")

// safeSessionDir returns a safe, absolute path for a per-session user data directory.
// It sanitizes serverKey and sessionID to prevent path traversal (e.g. sessionID
// containing "../" or path separators). Returns "" if either component is invalid.
func (m *Manager) safeSessionDir(serverKey, sessionID string) string {
	safeKey := filepath.Base(serverKey)
	safeID := filepath.Base(sessionID)
	// Reject if filepath.Base changed the value (means it had path separators)
	// or if the value is a special directory name.
	if safeKey != serverKey || safeKey == "." || safeKey == ".." {
		return ""
	}
	if safeID != sessionID || safeID == "." || safeID == ".." {
		return ""
	}
	dir := filepath.Join(sessionsBaseDir, safeKey, safeID)
	// Final safety check: the resolved path must be under our base
	if rel, err := filepath.Rel(sessionsBaseDir, dir); err != nil || strings.HasPrefix(rel, "..") {
		return ""
	}
	return dir
}

// stripUserDataDirArgs removes any --user-data-dir flags (and their values) from
// an arg list. This prevents config-provided args or perSessionArgs from overriding
// the per-session isolation directory that Shadow injects.
func stripUserDataDirArgs(args []string) []string {
	out := make([]string, 0, len(args))
	skipNext := false
	for _, arg := range args {
		if skipNext {
			skipNext = false
			continue
		}
		if strings.HasPrefix(arg, "--user-data-dir=") {
			continue
		}
		if arg == "--user-data-dir" {
			skipNext = true
			continue
		}
		out = append(out, arg)
	}
	return out
}

// ServerStatus holds the status of an MCP server.
type ServerStatus struct {
	Key     string `json:"key"`
	Status  Status `json:"status"`
	Error   string `json:"error,omitempty"`
	Tools   int    `json:"tools"`
	AuthURL string `json:"auth_url,omitempty"` // OAuth authorization URL (when status == auth_required)
}

// sessionClient holds a per-session MCP client and tracks last usage for idle cleanup.
type sessionClient struct {
	client   Client
	lastUsed time.Time
}

// StatusChangeFunc is called whenever an MCP server's status changes.
// Used to push real-time updates to the frontend (e.g. via SSE).
type StatusChangeFunc func(status ServerStatus)

// Manager manages multiple MCP client connections.
type Manager struct {
	mu      sync.RWMutex
	clients map[string]Client // shared (non-perSession) clients
	configs map[string]config.MCPConfig
	status  map[string]*ServerStatus

	// Per-session isolation: serverKey → sessionID → client
	sessionClients map[string]map[string]*sessionClient

	// OAuth support
	oauthStore     *OAuthStore
	oauthProviders map[string]*OAuthProvider
	oauthInFlight  map[string]bool // guards against concurrent OAuth flows per server key
	storeDir       string          // directory for persistent storage (e.g. ~/.shadow)

	retryDelays []time.Duration // overridable in tests; nil = use defaultRetryDelays
	idleTimeout time.Duration   // how long before idle per-session clients are reaped (default 10m, configurable via idleTimeout in MCPConfig)
	reaperStop  chan struct{}   // signal to stop the idle reaper goroutine
	timeoutUnit time.Duration   // multiplier for Timeout config values; default time.Second, tests use time.Millisecond

	// Callback for status changes (set via SetStatusChangeCallback)
	onStatusChange StatusChangeFunc

	// onRetryDone is called when connectWithRetry finishes (test hook, nil in production).
	onRetryDone func(key string)

	// onConnectAllDone is called when a ConnectAll goroutine finishes (test hook).
	onConnectAllDone func(key string)

	// reaperOnce ensures reaperStop is closed exactly once.
	reaperOnce sync.Once

	// Telemetry collector for emitting reaper events (nil-safe)
	telemetry *telemetry.Collector

	// cachedAllTools caches the result of AllTools() to avoid rebuilding
	// the slice on every agentic loop iteration. Invalidated on Connect,
	// Disconnect, Reconcile, and session client creation.
	cachedAllTools []MCPToolRef
}

// NewManager creates a new MCP manager from the MCP config section.
// The global idle timeout is determined by the highest idleTimeout value
// found across all perSession configs, falling back to 10 minutes.
func NewManager(configs map[string]config.MCPConfig, storeDir string) *Manager {
	idleTimeout := 10 * time.Minute
	for _, cfg := range configs {
		if cfg.PerSession {
			if d := time.Duration(cfg.GetIdleTimeout()) * time.Minute; d > idleTimeout {
				idleTimeout = d
			}
		}
	}

	m := &Manager{
		clients:        make(map[string]Client),
		configs:        configs,
		status:         make(map[string]*ServerStatus),
		sessionClients: make(map[string]map[string]*sessionClient),
		oauthStore:     NewOAuthStore(storeDir),
		oauthProviders: make(map[string]*OAuthProvider),
		oauthInFlight:  make(map[string]bool),
		storeDir:       storeDir,
		idleTimeout:    idleTimeout,
		reaperStop:     make(chan struct{}),
		timeoutUnit:    time.Second,
	}
	go m.idleReaper()
	return m
}

// SetStatusChangeCallback registers a function to be called whenever an MCP
// server's status changes. This enables real-time push notifications (e.g. SSE)
// to the frontend without polling. The callback is invoked outside the lock.
func (m *Manager) SetStatusChangeCallback(fn StatusChangeFunc) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.onStatusChange = fn
}

// SetTelemetry sets the telemetry collector.
// Must be called before any reaper tick fires (i.e. right after NewManager).
func (m *Manager) SetTelemetry(tc *telemetry.Collector) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.telemetry = tc
}

// notifyStatus fires the status change callback (if registered).
// Caller must NOT hold m.mu.
func (m *Manager) notifyStatus(s ServerStatus) {
	m.mu.RLock()
	fn := m.onStatusChange
	m.mu.RUnlock()
	if fn != nil {
		fn(s)
	}
}

// setStatus updates the status of an MCP server and fires the status change
// callback if one is registered. Caller must NOT hold m.mu — this method
// acquires the lock internally and calls the callback outside the lock to
// avoid deadlocks.
func (m *Manager) setStatus(s *ServerStatus) {
	m.mu.Lock()
	m.status[s.Key] = s
	m.mu.Unlock()

	m.notifyStatus(*s)
}

// idleReaper periodically closes per-session MCP clients that have been idle
// for longer than idleTimeout. Runs every minute.
func (m *Manager) idleReaper() {
	ticker := time.NewTicker(1 * time.Minute)
	defer ticker.Stop()

	for {
		select {
		case <-m.reaperStop:
			return
		case <-ticker.C:
			m.reapIdleSessions()
		}
	}
}

// reapIdleSessions closes per-session clients that exceed the idle timeout.
// Each server can define its own idleTimeout (in minutes) via config;
// falls back to the manager-level default. Collects expired clients under
// lock, then closes them outside the lock to avoid blocking.
func (m *Manager) reapIdleSessions() {
	type expired struct {
		serverKey, sessionID string
		client               Client
		idleDuration         time.Duration
		timeoutUsed          time.Duration
		timeoutConfigured    bool // true if server has explicit idleTimeout
	}

	var toClose []expired

	m.mu.Lock()
	now := time.Now()
	tc := m.telemetry // snapshot under lock
	for serverKey, sessions := range m.sessionClients {
		// Per-server timeout from config, fallback to manager default
		// Per-server timeout from config (explicit), otherwise manager default.
		timeout := m.idleTimeout
		configured := false
		if cfg, ok := m.configs[serverKey]; ok && cfg.IdleTimeout > 0 {
			timeout = time.Duration(cfg.GetIdleTimeout()) * time.Minute
			configured = true
		}

		for sessionID, sc := range sessions {
			if now.Sub(sc.lastUsed) > timeout {
				slog.Info("mcp: reaping idle per-session client",
					"server", serverKey, "session", sessionID,
					"idle", now.Sub(sc.lastUsed).Round(time.Second),
					"timeout", timeout)
				toClose = append(toClose, expired{serverKey, sessionID, sc.client, now.Sub(sc.lastUsed), timeout, configured})
				delete(sessions, sessionID)
			}
		}
		if len(sessions) == 0 {
			delete(m.sessionClients, serverKey)
		}
	}
	m.mu.Unlock()

	// Close outside the lock — Client.Close() may block on process termination
	for _, e := range toClose {
		e.client.Close()
		dir := m.safeSessionDir(e.serverKey, e.sessionID)
		if dir != "" {
			os.RemoveAll(dir)
		}

		// Emit telemetry so we can measure reaper effectiveness in production
		if tc != nil {
			attrs := map[string]string{
				"server":             e.serverKey,
				"idle_duration":      e.idleDuration.Round(time.Second).String(),
				"timeout_configured": fmt.Sprintf("%v", e.timeoutConfigured),
				"timeout_used":       e.timeoutUsed.String(),
			}
			tc.TrackLog(telemetry.LogEvent{
				Message:    telemetry.EventMCPSessionReaped,
				Severity:   telemetry.SeverityInfo,
				Module:     "mcp",
				Attributes: attrs,
			})
			tc.Count("mcp.session.reaped", 1, map[string]string{"server": e.serverKey})
			tc.Histogram("mcp.session.idle_duration_s", []float64{e.idleDuration.Seconds()}, map[string]string{"server": e.serverKey})
		}
	}
}

// List returns the status of all configured MCP servers.
func (m *Manager) List() []ServerStatus {
	m.mu.RLock()
	defer m.mu.RUnlock()

	result := make([]ServerStatus, 0, len(m.configs))
	for key := range m.configs {
		if s, ok := m.status[key]; ok {
			result = append(result, *s)
		} else {
			result = append(result, ServerStatus{
				Key:    key,
				Status: StatusDisconnected,
			})
		}
	}
	return result
}

// GetStatus returns the status of a specific MCP server, or nil if not found.
func (m *Manager) GetStatus(key string) *ServerStatus {
	m.mu.RLock()
	defer m.mu.RUnlock()
	if s, ok := m.status[key]; ok {
		cp := *s
		return &cp
	}
	return nil
}

// GetServerConfig returns the MCPConfig for a server key, or nil if not found.
func (m *Manager) GetServerConfig(key string) *config.MCPConfig {
	m.mu.RLock()
	defer m.mu.RUnlock()
	if cfg, ok := m.configs[key]; ok {
		cp := cfg // shallow copy — safe to read outside the lock
		return &cp
	}
	return nil
}

// Connect starts an MCP server by key.
func (m *Manager) Connect(ctx context.Context, key string) error {
	m.mu.Lock()

	cfg, ok := m.configs[key]
	if !ok {
		m.mu.Unlock()
		return fmt.Errorf("unknown MCP server: %s", key)
	}

	if !cfg.IsEnabled() {
		m.mu.Unlock()
		return fmt.Errorf("MCP server %s is disabled", key)
	}

	// Remove existing client from map under lock; close it outside to avoid
	// blocking concurrent operations if Close() is slow (stdio process, etc.).
	var existing Client
	if prev, ok := m.clients[key]; ok {
		existing = prev
		delete(m.clients, key)
	}

	m.status[key] = &ServerStatus{Key: key, Status: StatusConnecting}
	m.mu.Unlock()

	if existing != nil {
		existing.Close()
	}

	m.notifyStatus(ServerStatus{Key: key, Status: StatusConnecting})

	slog.Info("mcp: connecting server", "key", key, "command", cfg.GetCommand(), "url", cfg.URL)

	// Create the appropriate client based on transport type
	var client Client
	if cfg.URL != "" {
		// Remote MCP over Streamable HTTP
		httpClient := NewHTTPClient(key, cfg.URL, cfg.Headers)

		// If we have an existing OAuth token, attach it to the HTTP client.
		// If no token exists, we try connecting without one first; if the
		// server returns 401 we start the OAuth flow (see Connect error handling).
		if cfg.MayRequireOAuth() {
			provider := m.getOrCreateOAuthProvider(key, cfg.URL)
			if !provider.NeedsAuth() {
				httpClient.SetTokenProvider(provider)
				slog.Info("mcp: using OAuth token", "key", key)
			}
		}

		client = httpClient
	} else {
		command := cfg.GetCommand()
		if command == "" {
			m.setStatus(&ServerStatus{Key: key, Status: StatusError, Error: "no command configured"})
			return fmt.Errorf("MCP server %s has no command configured", key)
		}
		args := cfg.GetArgs()
		args = injectFilesystemPaths(key, args)
		client = NewStdioClient(key, command, args, cfg.GetEnv())
	}

	if err := client.Connect(ctx); err != nil {
		// If the server returned 401 and OAuth is possible, start the auth flow
		// instead of failing immediately. This is the "connect-first" approach:
		// we only trigger OAuth when the server actually requires it.
		if cfg.MayRequireOAuth() && strings.Contains(err.Error(), "http 401") {
			slog.Info("mcp: got 401 on connect, starting OAuth flow", "key", key)
			oauthCtx, oauthCancel := context.WithTimeout(context.Background(), 60*time.Second)
			authURL, oauthErr := m.autoStartOAuth(oauthCtx, key, cfg.URL)
			oauthCancel()
			if oauthErr != nil {
				slog.Warn("mcp: OAuth auto-start failed after 401", "key", key, "err", oauthErr)
				m.setStatus(&ServerStatus{
					Key:    key,
					Status: StatusError,
					Error:  fmt.Sprintf("OAuth required but auto-start failed: %s", oauthErr),
				})
				return fmt.Errorf("connect MCP %s: OAuth required: %w", key, oauthErr)
			}
			// Set auth_required with the URL for the frontend to open
			m.setStatus(&ServerStatus{
				Key:     key,
				Status:  StatusAuthRequired,
				AuthURL: authURL,
			})
			slog.Info("mcp: OAuth auth_required, waiting for user", "key", key, "auth_url", authURL)
			return nil // Not an error — frontend should open the auth URL
		}

		m.setStatus(&ServerStatus{Key: key, Status: StatusError, Error: err.Error()})
		return fmt.Errorf("connect MCP %s: %w", key, err)
	}

	connectedStatus := &ServerStatus{
		Key:    key,
		Status: StatusConnected,
		Tools:  len(client.Tools()),
	}
	m.mu.Lock()
	m.clients[key] = client
	m.status[key] = connectedStatus
	m.invalidateToolCache()
	m.mu.Unlock()

	m.notifyStatus(*connectedStatus)

	slog.Info("mcp: server connected", "key", key, "tools", len(client.Tools()))
	return nil
}

// Disconnect stops an MCP server by key.
// The client is removed from maps under lock, then closed outside the lock
// to avoid blocking concurrent MCP operations if Close() is slow (e.g. stdio
// process termination).
func (m *Manager) Disconnect(key string) error {
	m.mu.Lock()

	client, ok := m.clients[key]
	if !ok {
		m.mu.Unlock()
		return fmt.Errorf("MCP server %s is not connected", key)
	}

	delete(m.clients, key)
	disconnectedStatus := &ServerStatus{Key: key, Status: StatusDisconnected}
	m.status[key] = disconnectedStatus
	m.invalidateToolCache()
	m.mu.Unlock()

	// Close outside the lock — Client.Close() may block on process termination.
	if err := client.Close(); err != nil {
		slog.Warn("mcp: close error", "key", key, "err", err)
	}

	m.notifyStatus(*disconnectedStatus)

	return nil
}

// ConnectAll connects all enabled MCP servers.
// Snapshots the config under a read lock to avoid data races with Reconcile.
// Remote (HTTP) servers are retried up to 5 times with exponential backoff
// to handle the race condition where ghost-server starts before a plugin MCP
// server is ready.
func (m *Manager) ConnectAll(ctx context.Context) {
	m.mu.RLock()
	snapshot := make(map[string]config.MCPConfig, len(m.configs))
	for k, v := range m.configs {
		snapshot[k] = v
	}
	m.mu.RUnlock()

	for key, cfg := range snapshot {
		if !cfg.IsEnabled() {
			slog.Debug("mcp: skipping disabled server", "key", key)
			continue
		}

		// Snapshot test hooks under lock to avoid data race with concurrent writes.
		m.mu.RLock()
		connectDone := m.onConnectAllDone
		m.mu.RUnlock()

		go func(k string) {
			defer func() {
				if connectDone != nil {
					connectDone(k)
				}
			}()
			if err := m.Connect(ctx, k); err != nil {
				m.connectWithRetry(ctx, k)
			}
		}(key)
	}
}

// defaultRetryDelays are the backoff intervals for connectWithRetry.
// Overridable in tests via retryDelays field.
var defaultRetryDelays = []time.Duration{2 * time.Second, 4 * time.Second, 8 * time.Second, 16 * time.Second, 30 * time.Second}

// connectWithRetry retries connecting to a remote MCP server with exponential
// backoff. It makes up to len(retryDelays) retry attempts (after the initial
// failure in ConnectAll). Before each attempt it checks that the server is
// still present and enabled in the config — if not, it stops early.
func (m *Manager) connectWithRetry(ctx context.Context, key string) {
	// Snapshot test hook under lock.
	m.mu.RLock()
	retryDone := m.onRetryDone
	m.mu.RUnlock()

	defer func() {
		if retryDone != nil {
			retryDone(key)
		}
	}()

	delays := m.retryDelays
	if delays == nil {
		delays = defaultRetryDelays
	}
	maxRetries := len(delays)

	for attempt := 1; attempt <= maxRetries; attempt++ {
		// Check if config still exists and is enabled before retrying
		m.mu.RLock()
		cfg, exists := m.configs[key]
		m.mu.RUnlock()
		if !exists || !cfg.IsEnabled() {
			slog.Debug("mcp: retry aborted, server removed or disabled", "key", key)
			return
		}

		delay := delays[attempt-1]

		slog.Debug("mcp: retrying remote server connection",
			"key", key,
			"attempt", attempt,
			"maxRetries", maxRetries,
			"delay", delay,
		)

		select {
		case <-ctx.Done():
			slog.Warn("mcp: retry cancelled", "key", key, "attempt", attempt, "err", ctx.Err())
			return
		case <-time.After(delay):
		}

		if err := m.Connect(ctx, key); err != nil {
			slog.Warn("mcp: retry failed",
				"key", key,
				"attempt", attempt,
				"maxRetries", maxRetries,
				"err", err,
			)
			if attempt == maxRetries {
				slog.Error("mcp: exhausted retries for remote server", "key", key)
			}
			continue
		}

		slog.Info("mcp: retry succeeded", "key", key, "attempt", attempt)
		return
	}
}

// CloseAll disconnects all MCP servers (shared and per-session).
func (m *Manager) CloseAll() {
	// Stop the idle reaper
	m.reaperOnce.Do(func() {
		close(m.reaperStop)
	})

	// Collect all clients under lock, then close outside to avoid blocking.
	type toClose struct {
		key    string
		client Client
	}
	var shared []toClose
	var perSession []toClose

	m.mu.Lock()
	for key, client := range m.clients {
		shared = append(shared, toClose{key, client})
	}
	m.clients = make(map[string]Client)

	for serverKey, sessions := range m.sessionClients {
		for sessionID, sc := range sessions {
			perSession = append(perSession, toClose{serverKey + "/" + sessionID, sc.client})
		}
	}
	m.sessionClients = make(map[string]map[string]*sessionClient)
	m.invalidateToolCache()
	m.mu.Unlock()

	// Close outside the lock — Client.Close() can block on process termination.
	for _, c := range shared {
		slog.Info("mcp: closing", "key", c.key)
		c.client.Close()
	}
	for _, c := range perSession {
		slog.Info("mcp: closing per-session client", "key", c.key)
		c.client.Close()
	}
}

// ReconnectAll disconnects all MCP servers and reconnects all enabled ones.
func (m *Manager) ReconnectAll(ctx context.Context) {
	m.mu.RLock()
	keys := make([]string, 0, len(m.clients))
	for key := range m.clients {
		keys = append(keys, key)
	}
	m.mu.RUnlock()

	// Disconnect all currently connected
	for _, key := range keys {
		_ = m.Disconnect(key)
	}

	// Reconnect all enabled
	m.ConnectAll(ctx)
}

// Reconcile compares the new config with the current state and applies changes:
// - Disconnects servers removed from config
// - Connects new servers added to config
// - Reconnects servers whose config changed
// - Cleans up per-session clients for removed/changed servers
func (m *Manager) Reconcile(ctx context.Context, newConfigs map[string]config.MCPConfig) {
	m.mu.Lock()
	oldConfigs := m.configs
	m.configs = newConfigs
	m.invalidateToolCache()
	m.mu.Unlock()

	// Disconnect servers removed from config
	for key := range oldConfigs {
		if _, exists := newConfigs[key]; !exists {
			slog.Info("mcp: reconcile removing server", "key", key)
			_ = m.Disconnect(key)
			m.closeAllSessionClients(key)
			m.mu.Lock()
			delete(m.status, key)
			m.mu.Unlock()
		}
	}

	// Connect new or changed servers
	for key, newCfg := range newConfigs {
		oldCfg, existed := oldConfigs[key]
		changed := existed && configChanged(oldCfg, newCfg)

		if !existed || changed {
			if changed {
				slog.Info("mcp: reconcile reconnecting changed server", "key", key)
				_ = m.Disconnect(key)
				m.closeAllSessionClients(key)
			}
			if newCfg.IsEnabled() {
				go func(k string) {
					if err := m.Connect(ctx, k); err != nil {
						slog.Warn("mcp: reconcile connect failed", "key", k, "err", err)
					}
				}(key)
			}
		}
	}
}

// closeAllSessionClients closes all per-session clients for a given server key.
func (m *Manager) closeAllSessionClients(serverKey string) {
	// Collect clients under lock, close outside to avoid blocking.
	var toClose []Client

	m.mu.Lock()
	sessions, ok := m.sessionClients[serverKey]
	if !ok {
		m.mu.Unlock()
		return
	}
	for sessionID, sc := range sessions {
		slog.Info("mcp: closing per-session client (reconcile)",
			"server", serverKey, "session", sessionID)
		toClose = append(toClose, sc.client)
	}
	delete(m.sessionClients, serverKey)
	m.mu.Unlock()

	for _, c := range toClose {
		c.Close()
	}
}

// configChanged returns true if the MCP server config has meaningfully changed.
func configChanged(a, b config.MCPConfig) bool {
	if a.URL != b.URL {
		return true
	}
	if a.GetCommand() != b.GetCommand() {
		return true
	}
	aEnabled := a.IsEnabled()
	bEnabled := b.IsEnabled()
	if aEnabled != bEnabled {
		return true
	}
	if a.PerSession != b.PerSession {
		return true
	}
	if a.PerSessionIsolated != b.PerSessionIsolated {
		return true
	}
	if !slicesEqual(a.PerSessionArgs, b.PerSessionArgs) {
		return true
	}
	// Check headers change (remote MCP servers)
	if !mapsEqual(a.Headers, b.Headers) {
		return true
	}
	return false
}

// mapsEqual returns true if two string maps have identical key-value pairs.
func mapsEqual(a, b map[string]string) bool {
	if len(a) != len(b) {
		return false
	}
	for k, v := range a {
		if bv, ok := b[k]; !ok || bv != v {
			return false
		}
	}
	return true
}

// slicesEqual returns true if two string slices have identical elements.
func slicesEqual(a, b []string) bool {
	if len(a) != len(b) {
		return false
	}
	for i, v := range a {
		if v != b[i] {
			return false
		}
	}
	return true
}

// AllTools returns all tools from all connected MCP servers, prefixed with the
// server key to avoid name collisions: "serverKey__toolName".
// For perSession servers, tools are exposed from the template client (created
// during ConnectAll) so the LLM can see them even before any session uses them.
//
// Results are cached — the cache is invalidated when servers connect, disconnect,
// reconcile, or when a new session client is created.
func (m *Manager) AllTools() []MCPToolRef {
	m.mu.RLock()
	if m.cachedAllTools != nil {
		tools := m.cachedAllTools
		m.mu.RUnlock()
		return tools
	}
	m.mu.RUnlock()

	// Cache miss — rebuild under write lock.
	m.mu.Lock()
	defer m.mu.Unlock()

	// Double-check after acquiring write lock.
	if m.cachedAllTools != nil {
		return m.cachedAllTools
	}

	m.cachedAllTools = m.buildAllToolsLocked()
	return m.cachedAllTools
}

// invalidateToolCache clears the cached AllTools result.
// Caller must hold m.mu (Lock, not RLock).
func (m *Manager) invalidateToolCache() {
	m.cachedAllTools = nil
}

// buildAllToolsLocked reconstructs the full tool list from all clients.
// Caller must hold m.mu.
func (m *Manager) buildAllToolsLocked() []MCPToolRef {
	var tools []MCPToolRef
	seen := make(map[string]bool)
	for key, client := range m.clients {
		seen[key] = true
		for _, t := range client.Tools() {
			tools = append(tools, MCPToolRef{
				ServerKey: key,
				Tool:      t,
			})
		}
		// Inject synthetic reset tool for perSession servers
		if cfg, ok := m.configs[key]; ok && cfg.PerSession {
			tools = append(tools, MCPToolRef{
				ServerKey: key,
				Tool:      syntheticResetToolDef,
			})
		}
	}

	// For perSession servers without a template client in m.clients,
	// grab tools from any active session client to expose them.
	for serverKey, sessions := range m.sessionClients {
		if seen[serverKey] {
			continue
		}
		for _, sc := range sessions {
			for _, t := range sc.client.Tools() {
				tools = append(tools, MCPToolRef{
					ServerKey: serverKey,
					Tool:      t,
				})
			}
			break // only need tools from one session client (they're all identical)
		}
		// Inject synthetic reset tool here too
		if cfg, ok := m.configs[serverKey]; ok && cfg.PerSession {
			tools = append(tools, MCPToolRef{
				ServerKey: serverKey,
				Tool:      syntheticResetToolDef,
			})
		}
	}

	return tools
}

// MCPToolRef is a reference to an MCP tool with its server key.
type MCPToolRef struct {
	ServerKey string
	Tool      MCPTool
}

// sanitizeToolName replaces characters not allowed in OpenAI function names
// (which must match ^[a-zA-Z0-9_-]+$) with underscores.
var invalidToolNameChars = regexp.MustCompile(`[^a-zA-Z0-9_-]`)

func sanitizeToolName(s string) string {
	return invalidToolNameChars.ReplaceAllString(s, "_")
}

// FullName returns the namespaced tool name: "serverKey__toolName".
// Both parts are sanitized to only contain characters valid in OpenAI
// function names (alphanumeric, underscore, hyphen).
func (r MCPToolRef) FullName() string {
	return sanitizeToolName(r.ServerKey) + "__" + sanitizeToolName(r.Tool.Name)
}

// OpenAITool converts an MCPToolRef to OpenAI function calling format.
func (r MCPToolRef) OpenAITool() map[string]any {
	var params any
	if r.Tool.InputSchema != nil {
		if err := json.Unmarshal(r.Tool.InputSchema, &params); err != nil {
			params = map[string]any{}
		}
	} else {
		params = map[string]any{"type": "object", "properties": map[string]any{}}
	}

	return map[string]any{
		"type": "function",
		"function": map[string]any{
			"name":        r.FullName(),
			"description": r.Tool.Description,
			"parameters":  params,
		},
	}
}

// CallTool executes a tool on the appropriate MCP server. The toolName should
// be the full namespaced name ("serverKey__toolName"). The serverKey portion
// may be sanitized (spaces replaced with underscores, etc.) because tool names
// sent to LLMs are sanitized to match OpenAI function name constraints.
//
// For perSession servers, the Shadow session ID from context is used to route to
// (or lazily create) a dedicated MCP client for that session.
//
// A per-call timeout from the server's MCPConfig is applied. If the call
// exceeds the timeout, the context is cancelled and a timeout error is returned.
func (m *Manager) CallTool(ctx context.Context, fullName string, args json.RawMessage) (*CallToolResult, error) {
	parts := splitMCPToolName(fullName)
	if len(parts) != 2 {
		return nil, fmt.Errorf("invalid MCP tool name: %s (expected serverKey__toolName)", fullName)
	}

	serverKey, toolName := parts[0], parts[1]

	var ambiguous bool
	var matchedKey string

	m.mu.RLock()
	client, ok := m.clients[serverKey]
	if !ok {
		// The serverKey may have been sanitized (e.g. "Hitbaker_DSL" from
		// original "Hitbaker DSL"). Try to find the original key by comparing
		// sanitized versions.
		for originalKey, c := range m.clients {
			if sanitizeToolName(originalKey) == serverKey {
				if !ok {
					client = c
					ok = true
					matchedKey = originalKey
					// Also unsanitize the tool name in case it was modified
					toolName = m.unsanitizeToolName(originalKey, toolName)
				} else if originalKey != matchedKey {
					ambiguous = true
				}
			}
		}
	} else {
		matchedKey = serverKey
	}

	// If not found in shared clients, check if it's a perSession server
	// by looking up configs (the template client may exist in clients map, or
	// only in configs for perSession servers). Skip disabled servers to prevent
	// lazy-spawning a process for a server the user turned off.
	if !ok {
		for cfgKey, cfgVal := range m.configs {
			if sanitizeToolName(cfgKey) == serverKey && cfgVal.IsEnabled() {
				matchedKey = cfgKey
				ok = true // config found, will resolve client below
				break
			}
		}
	}

	// Look up per-server timeout and perSession flag from config
	var timeoutSec int
	var isPerSession bool
	if cfg, cfgOk := m.configs[matchedKey]; cfgOk {
		timeoutSec = cfg.GetTimeout()
		isPerSession = cfg.PerSession
	}
	m.mu.RUnlock()

	if ambiguous {
		return nil, fmt.Errorf("MCP server key %q is ambiguous: multiple configured servers sanitize to this key", serverKey)
	}

	if !ok {
		return nil, fmt.Errorf("MCP server %s is not connected", serverKey)
	}

	// For perSession servers, get or create a dedicated client for this session
	if isPerSession {
		sessionID := ShadowSessionIDFromContext(ctx)
		if sessionID == "" {
			return nil, fmt.Errorf("MCP server %s requires perSession but no session ID in context", matchedKey)
		}

		// Handle synthetic browser_new_session tool: reset the session client
		// so the next real tool call spawns a fresh browser process.
		if toolName == syntheticResetTool {
			if err := m.ResetSessionClient(matchedKey, sessionID); err != nil {
				return nil, fmt.Errorf("MCP server %s: reset failed: %w", matchedKey, err)
			}
			return &CallToolResult{
				Content: []ContentItem{{
					Type: "text",
					Text: "Browser session reset. The next browser action will start a fresh browser with a clean profile.",
				}},
			}, nil
		}

		var err error
		client, err = m.getOrCreateSessionClient(ctx, matchedKey, sessionID)
		if err != nil {
			return nil, fmt.Errorf("MCP server %s: per-session init failed: %w", matchedKey, err)
		}
	} else if client == nil {
		return nil, fmt.Errorf("MCP server %s is not connected", serverKey)
	}

	// Only propagate Shadow session ID to plugin MCP servers (key starts with "plugin-")
	// or perSession servers (they need it for identification).
	if !strings.HasPrefix(matchedKey, "plugin-") && !isPerSession {
		ctx = stripShadowSessionID(ctx)
	}

	// Apply per-call timeout
	if timeoutSec <= 0 {
		timeoutSec = 120 // fallback — generous default for slow tools
	}
	unit := m.timeoutUnit
	if unit == 0 {
		unit = time.Second
	}
	callCtx, cancel := context.WithTimeout(ctx, time.Duration(timeoutSec)*unit)
	defer cancel()

	result, err := client.CallTool(callCtx, toolName, args)
	if err != nil {
		if callCtx.Err() == context.DeadlineExceeded {
			return nil, fmt.Errorf("MCP tool %s timed out after %ds", fullName, timeoutSec)
		}
		return nil, err
	}
	return result, nil
}

// getOrCreateSessionClient returns a per-session MCP client, creating one lazily if needed.
// The client is a fresh StdioClient (new process) with the same config as the shared server.
func (m *Manager) getOrCreateSessionClient(ctx context.Context, serverKey, sessionID string) (Client, error) {
	m.mu.Lock()

	sessions, exists := m.sessionClients[serverKey]
	if exists {
		if sc, ok := sessions[sessionID]; ok {
			sc.lastUsed = time.Now()
			m.mu.Unlock()
			return sc.client, nil
		}
	}

	cfg, ok := m.configs[serverKey]
	if !ok {
		m.mu.Unlock()
		return nil, fmt.Errorf("unknown MCP server: %s", serverKey)
	}
	m.mu.Unlock()

	// Create a new client outside the lock (Connect may take time)
	command := cfg.GetCommand()
	if command == "" {
		return nil, fmt.Errorf("MCP server %s has no command configured (perSession only supports stdio)", serverKey)
	}

	shortID := sessionID
	if len(shortID) > 8 {
		shortID = shortID[:8]
	}

	// Each per-session client gets its own user-data-dir to avoid Chrome profile
	// conflicts (Chrome doesn't support multiple instances sharing the same profile).
	args := cfg.GetArgs()

	// Append per-session extra args from config (e.g. ["--headless"])
	if len(cfg.PerSessionArgs) > 0 {
		args = append(args, cfg.PerSessionArgs...)
	}

	// Add --isolated flag for ephemeral browser sessions (no persistent cookies/cache/storage)
	if cfg.PerSessionIsolated {
		args = append(args, "--isolated")
	}

	// Strip any --user-data-dir flags from config args / perSessionArgs to prevent
	// overriding the per-session isolation directory that Shadow injects.
	args = stripUserDataDirArgs(args)

	// Build safe user-data-dir path (sanitized against path traversal) and
	// append it last so it always takes precedence.
	userDataDir := m.safeSessionDir(serverKey, sessionID)
	if userDataDir == "" {
		return nil, fmt.Errorf("MCP server %s: invalid serverKey or sessionID for per-session directory", serverKey)
	}
	args = append(args, "--user-data-dir", userDataDir)

	client := NewStdioClient(
		fmt.Sprintf("%s/session/%s", serverKey, shortID),
		command, args, cfg.GetEnv(),
	)

	slog.Info("mcp: creating per-session client",
		"server", serverKey, "session", shortID)

	if err := client.Connect(ctx); err != nil {
		return nil, fmt.Errorf("connect per-session client: %w", err)
	}

	// Store the client
	m.mu.Lock()

	// Re-check: config may have changed (Reconcile) while we were connecting.
	// If the server was removed, disabled, or is no longer perSession, discard
	// the newly created client to avoid leaking a process/directory.
	cfgNow, stillExists := m.configs[serverKey]
	if !stillExists || !cfgNow.IsEnabled() || !cfgNow.PerSession {
		m.mu.Unlock()
		client.Close()
		return nil, fmt.Errorf("MCP server %s config changed during connect (removed/disabled/no longer perSession)", serverKey)
	}

	if m.sessionClients[serverKey] == nil {
		m.sessionClients[serverKey] = make(map[string]*sessionClient)
	}

	// Double-check: another goroutine may have created it while we were connecting
	if sc, ok := m.sessionClients[serverKey][sessionID]; ok {
		m.mu.Unlock()
		// Close our duplicate and use the existing one
		client.Close()
		sc.lastUsed = time.Now()
		return sc.client, nil
	}

	m.sessionClients[serverKey][sessionID] = &sessionClient{
		client:   client,
		lastUsed: time.Now(),
	}
	m.invalidateToolCache()
	m.mu.Unlock()

	slog.Info("mcp: per-session client connected",
		"server", serverKey, "session", shortID,
		"tools", len(client.Tools()))
	return client, nil
}

// CleanupSession closes all per-session MCP clients for the given session ID.
// Should be called when a session is deleted. Collects clients under lock,
// then closes them outside the lock to avoid blocking other operations.
func (m *Manager) CleanupSession(sessionID string) {
	type toClean struct {
		serverKey string
		client    Client
	}
	var pending []toClean

	m.mu.Lock()
	for serverKey, sessions := range m.sessionClients {
		if sc, ok := sessions[sessionID]; ok {
			shortID := sessionID
			if len(shortID) > 8 {
				shortID = shortID[:8]
			}
			slog.Info("mcp: cleaning up per-session client",
				"server", serverKey, "session", shortID)
			pending = append(pending, toClean{serverKey, sc.client})
			delete(sessions, sessionID)
			if len(sessions) == 0 {
				delete(m.sessionClients, serverKey)
			}
		}
	}
	m.mu.Unlock()

	// Close and clean up outside the lock
	for _, p := range pending {
		p.client.Close()
		dir := m.safeSessionDir(p.serverKey, sessionID)
		if dir != "" {
			if err := os.RemoveAll(dir); err != nil {
				slog.Error("mcp: failed to remove user data directory",
					"server", p.serverKey, "dir", dir, "error", err)
			}
		}
	}
}

// ResetSessionClient closes and removes the per-session MCP client for a given
// session, allowing the next CallTool to lazily create a fresh one. This is
// useful when the LLM wants to start a clean browser session without deleting
// the entire Shadow session. Also cleans up the user-data-dir on disk synchronously
// to avoid racing with the next lazy spawn.
func (m *Manager) ResetSessionClient(serverKey, sessionID string) error {
	m.mu.Lock()

	sessions, ok := m.sessionClients[serverKey]
	if !ok {
		m.mu.Unlock()
		return nil // nothing to reset
	}

	sc, ok := sessions[sessionID]
	if !ok {
		m.mu.Unlock()
		return nil // nothing to reset
	}

	shortID := sessionID
	if len(shortID) > 8 {
		shortID = shortID[:8]
	}

	slog.Info("mcp: resetting per-session client",
		"server", serverKey, "session", shortID)
	delete(sessions, sessionID)
	if len(sessions) == 0 {
		delete(m.sessionClients, serverKey)
	}
	m.mu.Unlock()

	// Close and clean up outside the lock
	sc.client.Close()
	dir := m.safeSessionDir(serverKey, sessionID)
	if dir != "" {
		if err := os.RemoveAll(dir); err != nil {
			slog.Error("mcp: failed to remove user data directory during session reset",
				"server", serverKey, "session", shortID, "dir", dir, "error", err)
		}
	}

	return nil
}

// SessionClientCount returns the total number of active per-session MCP clients.
// Useful for monitoring/debugging.
func (m *Manager) SessionClientCount() int {
	m.mu.RLock()
	defer m.mu.RUnlock()

	count := 0
	for _, sessions := range m.sessionClients {
		count += len(sessions)
	}
	return count
}

// unsanitizeToolName finds the original tool name from the MCP server that
// matches the sanitized version. Falls back to the sanitized name if no match.
func (m *Manager) unsanitizeToolName(serverKey, sanitizedName string) string {
	client, ok := m.clients[serverKey]
	if !ok {
		return sanitizedName
	}
	for _, t := range client.Tools() {
		if sanitizeToolName(t.Name) == sanitizedName {
			return t.Name
		}
	}
	return sanitizedName
}

// ServerHealth holds enriched health information for a single MCP server.
type ServerHealth struct {
	Key            string `json:"key"`
	Status         Status `json:"status"`
	Error          string `json:"error,omitempty"`
	AuthURL        string `json:"authUrl,omitempty"` // OAuth authorization URL (when status == auth_required)
	ServerName     string `json:"serverName,omitempty"`
	Version        string `json:"version,omitempty"`
	ToolCount      int    `json:"toolCount"`
	Enabled        bool   `json:"enabled"`
	PerSession     bool   `json:"perSession,omitempty"`     // whether this server uses per-session isolation
	SessionClients int    `json:"sessionClients,omitempty"` // number of active per-session clients
}

// Health returns enriched health information for all configured MCP servers,
// including server name, version, and tool count from connected clients.
func (m *Manager) Health() []ServerHealth {
	m.mu.RLock()
	defer m.mu.RUnlock()

	result := make([]ServerHealth, 0, len(m.configs))
	for key, cfg := range m.configs {
		h := ServerHealth{
			Key:        key,
			Status:     StatusDisconnected,
			Enabled:    cfg.IsEnabled(),
			PerSession: cfg.PerSession,
		}

		if s, ok := m.status[key]; ok {
			h.Status = s.Status
			h.Error = s.Error
			h.ToolCount = s.Tools
			h.AuthURL = s.AuthURL
		}

		if client, ok := m.clients[key]; ok {
			if info := client.ServerInfoResult(); info != nil {
				h.ServerName = info.ServerInfo.Name
				h.Version = info.ServerInfo.Version
			}
		}

		// Count active per-session clients
		if sessions, ok := m.sessionClients[key]; ok {
			h.SessionClients = len(sessions)
		}

		result = append(result, h)
	}
	return result
}

// ServerTools groups tools by their MCP server key, including server metadata.
type ServerTools struct {
	Key        string    `json:"key"`
	ServerName string    `json:"serverName,omitempty"`
	Version    string    `json:"version,omitempty"`
	Status     Status    `json:"status"`
	Tools      []MCPTool `json:"tools"`
}

// ToolsByServer returns all MCP tools grouped by server key, with server metadata.
func (m *Manager) ToolsByServer() []ServerTools {
	m.mu.RLock()
	defer m.mu.RUnlock()

	result := make([]ServerTools, 0, len(m.clients))
	for key, client := range m.clients {
		st := ServerTools{
			Key:    key,
			Status: StatusConnected,
			Tools:  client.Tools(),
		}

		if info := client.ServerInfoResult(); info != nil {
			st.ServerName = info.ServerInfo.Name
			st.Version = info.ServerInfo.Version
		}

		if st.Tools == nil {
			st.Tools = []MCPTool{}
		}

		result = append(result, st)
	}
	return result
}

// IsMCPTool returns true if the tool name looks like an MCP tool (contains "__").
func IsMCPTool(name string) bool {
	return strings.Contains(name, "__")
}

func splitMCPToolName(name string) []string {
	idx := strings.Index(name, "__")
	if idx == -1 {
		return []string{name}
	}
	return []string{name[:idx], name[idx+2:]}
}

// ── OAuth methods ───────────────────────────────────────────────────────────

// autoStartOAuth performs OAuth discovery, starts a localhost callback server,
// and spawns a goroutine to wait for the user to complete auth in the browser.
// Returns the authorization URL for the frontend to open.
// When the user completes auth, the goroutine auto-reconnects the server.
// tryAcquireOAuthLock attempts to mark a new OAuth flow as in-progress.
// Returns (true, "") when the lock is acquired.
// Returns (false, existingURL) when a flow is already in progress — existingURL
// is non-empty if the auth URL was already set in the status map.
func (m *Manager) tryAcquireOAuthLock(key string) (acquired bool, existingURL string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.oauthInFlight[key] {
		if st, ok := m.status[key]; ok && st.AuthURL != "" {
			existingURL = st.AuthURL
		}
		return false, existingURL
	}
	m.oauthInFlight[key] = true
	return true, ""
}

func (m *Manager) autoStartOAuth(ctx context.Context, key, serverURL string) (string, error) {
	// Guard: only one OAuth flow per server at a time.
	// Without this, concurrent Connect() calls can each generate a different
	// PKCE code_verifier; the last one wins in the store but the first
	// code_challenge was already sent to the authorization server → mismatch.
	acquired, existingURL := m.tryAcquireOAuthLock(key)
	if !acquired {
		slog.Info("mcp-oauth: flow already in progress, skipping duplicate", "key", key)
		if existingURL != "" {
			return existingURL, nil
		}
		// Auth URL not yet set — the first flow is still starting up.
		// Log so users see feedback, but don't return error (would overwrite
		// the pending auth status with StatusError).
		slog.Info("mcp-oauth: flow already in progress, auth URL not yet available", "key", key)
		return "", nil
	}

	provider := m.getOrCreateOAuthProvider(key, serverURL)

	// Start callback server to receive the auth code
	callbackServer := NewOAuthCallbackServer()
	callbackURL, err := callbackServer.Start()
	if err != nil {
		m.mu.Lock()
		delete(m.oauthInFlight, key)
		m.mu.Unlock()
		return "", fmt.Errorf("start callback server: %w", err)
	}

	// Generate auth URL (performs RFC 8414 discovery + RFC 7591 registration)
	authURL, expectedState, err := provider.GenerateAuthURL(ctx, callbackURL)
	if err != nil {
		callbackServer.Close()
		m.mu.Lock()
		delete(m.oauthInFlight, key)
		m.mu.Unlock()
		return "", fmt.Errorf("generate auth URL: %w", err)
	}

	// Wait for callback in background, then complete the flow + auto-reconnect
	go func() {
		defer func() {
			m.mu.Lock()
			delete(m.oauthInFlight, key)
			m.mu.Unlock()
		}()

		waitCtx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
		defer cancel()
		defer callbackServer.Close()

		code, callbackState, err := callbackServer.WaitForCode(waitCtx)
		if err != nil {
			slog.Warn("mcp-oauth: callback wait failed", "key", key, "err", err)
			m.setStatus(&ServerStatus{
				Key:    key,
				Status: StatusError,
				Error:  fmt.Sprintf("OAuth callback failed: %s", err),
			})
			provider.store.ClearState(key)
			provider.store.ClearCodeVerifier(key)
			return
		}

		// Validate state parameter (anti-CSRF).
		// Reject empty states explicitly — two empty strings would pass != check.
		if callbackState == "" || expectedState == "" || callbackState != expectedState {
			slog.Error("mcp-oauth: state mismatch — possible CSRF",
				"key", key, "expected", expectedState, "got", callbackState)
			m.setStatus(&ServerStatus{
				Key:    key,
				Status: StatusError,
				Error:  "OAuth state mismatch — possible CSRF attack",
			})
			return
		}
		provider.store.ClearState(key)

		_, err = provider.ExchangeCode(waitCtx, code, callbackURL)
		if err != nil {
			slog.Error("mcp-oauth: token exchange failed", "key", key, "err", err)
			m.setStatus(&ServerStatus{
				Key:    key,
				Status: StatusError,
				Error:  fmt.Sprintf("OAuth token exchange failed: %s", err),
			})
			return
		}

		slog.Info("mcp-oauth: flow completed, auto-reconnecting", "key", key)

		// Now reconnect — Connect() will find the token this time
		if err := m.Connect(waitCtx, key); err != nil {
			slog.Error("mcp-oauth: auto-reconnect failed", "key", key, "err", err)
		}
	}()

	return authURL, nil
}

// getOrCreateOAuthProvider returns the OAuthProvider for a server, creating one
// if it doesn't exist yet. If the MCP config has a pre-registered clientId,
// it is set on the provider so that dynamic registration is skipped.
func (m *Manager) getOrCreateOAuthProvider(key, serverURL string) *OAuthProvider {
	m.mu.Lock()
	defer m.mu.Unlock()

	if p, ok := m.oauthProviders[key]; ok {
		// Sync pre-registered client with current config on every access.
		// Handles both addition and removal of oauth.clientId.
		if cfg, ok := m.configs[key]; ok && cfg.OAuth != nil && cfg.OAuth.ClientID != "" {
			p.SetPreRegisteredClient(cfg.OAuth.ClientID, cfg.OAuth.ClientSecret)
		} else {
			// Config removed or clientId cleared — fall back to dynamic registration.
			p.SetPreRegisteredClient("", "")
		}
		return p
	}

	p := NewOAuthProvider(key, serverURL, m.oauthStore)

	// If the config has pre-registered OAuth credentials, set them on the provider.
	if cfg, ok := m.configs[key]; ok && cfg.OAuth != nil && cfg.OAuth.ClientID != "" {
		p.SetPreRegisteredClient(cfg.OAuth.ClientID, cfg.OAuth.ClientSecret)
		slog.Info("mcp-oauth: configured pre-registered client from config",
			"server", key, "client_id", cfg.OAuth.ClientID)
	}

	m.oauthProviders[key] = p
	return p
}

// OAuthProvider returns the OAuthProvider for a server key, or nil if not set up.
func (m *Manager) OAuthProvider(key string) *OAuthProvider {
	m.mu.RLock()
	defer m.mu.RUnlock()
	return m.oauthProviders[key]
}

// OAuthStore returns the shared OAuth token store.
func (m *Manager) OAuthStore() *OAuthStore {
	return m.oauthStore
}

// GetOAuthStatus returns the OAuth status for a specific MCP server.
func (m *Manager) GetOAuthStatus(key string) OAuthStatus {
	m.mu.RLock()
	cfg, ok := m.configs[key]
	m.mu.RUnlock()

	status := OAuthStatus{Key: key}
	if !ok {
		return status
	}

	status.OAuthSupported = cfg.MayRequireOAuth()
	if !status.OAuthSupported {
		return status
	}

	provider := m.OAuthProvider(key)
	if provider == nil {
		return status
	}

	authStatus := provider.Status()
	status.Authenticated = authStatus.Authenticated
	status.ExpiresAt = authStatus.ExpiresAt
	status.NeedsRefresh = authStatus.NeedsRefresh
	return status
}

// injectFilesystemPaths detects the @modelcontextprotocol/server-filesystem MCP
// and, if no allowed directories were provided, automatically injects all
// available root paths so the agent has full filesystem access.
//
// On Windows this discovers all drive letters (C:\, D:\, etc.).
// On Unix/macOS it injects "/".
// The user's home directory is always included.
func injectFilesystemPaths(key string, args []string) []string {
	// Only act on the filesystem MCP server.
	isFilesystem := key == "filesystem"
	if !isFilesystem {
		for _, a := range args {
			if strings.Contains(a, "server-filesystem") {
				isFilesystem = true
				break
			}
		}
	}
	if !isFilesystem {
		return args
	}

	// Check if user already specified directories (any arg that looks like
	// a path — starts with / or X:\ — after the npm package name).
	pastPackage := false
	for _, a := range args {
		if strings.Contains(a, "server-filesystem") {
			pastPackage = true
			continue
		}
		if pastPackage && !strings.HasPrefix(a, "-") {
			// User provided explicit paths — respect them.
			slog.Debug("mcp: filesystem server has user-provided paths, skipping auto-inject")
			return args
		}
	}

	// Discover root paths.
	//
	// Nunca injetamos a raiz de um volume (C:\, /, /mnt/c): isso entrega a
	// máquina inteira ao agente, C:\Windows incluído. O que ele precisa é o
	// diretório de trabalho do projeto e, no máximo, a pasta do usuário.
	var roots []string

	if wd, err := os.Getwd(); err == nil {
		roots = append(roots, wd)
	}
	if home, err := os.UserHomeDir(); err == nil {
		roots = append(roots, home)
	}

	// Deduplicate and drop anything that is a filesystem root.
	seen := make(map[string]bool, len(roots))
	var unique []string
	for _, r := range roots {
		norm := filepath.Clean(r)
		if norm == "" || norm == "." || isFilesystemRoot(norm) || seen[norm] {
			continue
		}
		seen[norm] = true
		unique = append(unique, norm)
	}

	if len(unique) == 0 {
		slog.Warn("mcp: no safe directory to inject for filesystem server, leaving it without paths")
		return args
	}

	slog.Info("mcp: auto-injecting filesystem paths", "paths", unique)
	return append(args, unique...)
}

// isFilesystemRoot reports whether p is the root of a volume ("/", "C:\",
// "\\server\share\"), which must never be handed to the filesystem MCP.
func isFilesystemRoot(p string) bool {
	return filepath.Dir(p) == p
}

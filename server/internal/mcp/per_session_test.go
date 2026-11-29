package mcp

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/kear07/ghost-server/internal/config"
	"github.com/kear07/ghost-server/internal/testutil"
)

// ---------------------------------------------------------------------------
// countingClient wraps mockClient with thread-safe call counting
// ---------------------------------------------------------------------------

type countingClient struct {
	mockClient
	calls atomic.Int32
	mu    sync.Mutex
}

func newCountingClient(name string, tools []MCPTool) *countingClient {
	return &countingClient{
		mockClient: mockClient{
			name:  name,
			tools: tools,
			callResult: &CallToolResult{
				Content: []ContentItem{{Type: "text", Text: "ok"}},
			},
		},
	}
}

func (c *countingClient) CallTool(ctx context.Context, name string, args json.RawMessage) (*CallToolResult, error) {
	c.calls.Add(1)
	return c.mockClient.CallTool(ctx, name, args)
}

func (c *countingClient) Close() error {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.closed = true
	return nil
}

func (c *countingClient) isClosed() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.closed
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

func newTestMgr(t *testing.T, cfgs map[string]config.MCPConfig) *Manager {
	t.Helper()
	mgr := NewManager(cfgs, t.TempDir())
	t.Cleanup(mgr.CloseAll)
	return mgr
}

func injectShared(mgr *Manager, key string, c Client) {
	mgr.mu.Lock()
	defer mgr.mu.Unlock()
	mgr.clients[key] = c
	mgr.status[key] = &ServerStatus{Key: key, Status: StatusConnected, Tools: len(c.Tools())}
}

func injectSession(mgr *Manager, serverKey, sessionID string, c Client) {
	mgr.mu.Lock()
	defer mgr.mu.Unlock()
	if mgr.sessionClients[serverKey] == nil {
		mgr.sessionClients[serverKey] = make(map[string]*sessionClient)
	}
	mgr.sessionClients[serverKey][sessionID] = &sessionClient{
		client:   c,
		lastUsed: time.Now(),
	}
}

// ---------------------------------------------------------------------------
// Tests: PerSession config field
// ---------------------------------------------------------------------------

func TestPerSession_ConfigField(t *testing.T) {
	cfg := config.MCPConfig{
		Command:    config.StringOrArray{"npx"},
		PerSession: true,
	}
	if !cfg.PerSession {
		t.Error("PerSession should be true")
	}

	cfg2 := config.MCPConfig{Command: config.StringOrArray{"node"}}
	if cfg2.PerSession {
		t.Error("PerSession default should be false")
	}
}

// ---------------------------------------------------------------------------
// Tests: CallTool routing — shared vs per-session
// ---------------------------------------------------------------------------

func TestCallTool_SharedServer_UsesSharedClient(t *testing.T) {
	tools := []MCPTool{{Name: "browser_click"}}
	cfgs := map[string]config.MCPConfig{
		"playwright": {Command: config.StringOrArray{"npx"}, PerSession: false},
	}
	mgr := newTestMgr(t, cfgs)
	mock := newCountingClient("playwright", tools)
	injectShared(mgr, "playwright", mock)

	ctx := WithShadowSessionID(context.Background(), "session-1")
	_, err := mgr.CallTool(ctx, "playwright__browser_click", json.RawMessage(`{}`))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if mock.calls.Load() != 1 {
		t.Errorf("shared client call count = %d, want 1", mock.calls.Load())
	}
}

func TestCallTool_PerSessionServer_UsesSessionClient(t *testing.T) {
	tools := []MCPTool{{Name: "browser_click"}}
	cfgs := map[string]config.MCPConfig{
		"playwright": {Command: config.StringOrArray{"npx"}, PerSession: true},
	}
	mgr := newTestMgr(t, cfgs)

	templateMock := newCountingClient("playwright", tools)
	injectShared(mgr, "playwright", templateMock)

	sessionMock := newCountingClient("pw-s1", tools)
	injectSession(mgr, "playwright", "session-1", sessionMock)

	ctx := WithShadowSessionID(context.Background(), "session-1")
	_, err := mgr.CallTool(ctx, "playwright__browser_click", json.RawMessage(`{}`))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	if sessionMock.calls.Load() != 1 {
		t.Errorf("session client calls = %d, want 1", sessionMock.calls.Load())
	}
	if templateMock.calls.Load() != 0 {
		t.Errorf("template client should NOT be called, got %d", templateMock.calls.Load())
	}
}

func TestCallTool_PerSession_NoSessionID_ReturnsError(t *testing.T) {
	tools := []MCPTool{{Name: "browser_click"}}
	cfgs := map[string]config.MCPConfig{
		"playwright": {Command: config.StringOrArray{"npx"}, PerSession: true},
	}
	mgr := newTestMgr(t, cfgs)
	templateMock := newCountingClient("playwright", tools)
	injectShared(mgr, "playwright", templateMock)

	ctx := context.Background() // no session ID
	_, err := mgr.CallTool(ctx, "playwright__browser_click", json.RawMessage(`{}`))
	if err == nil {
		t.Fatal("expected error when calling perSession server without session ID")
	}
	if templateMock.calls.Load() != 0 {
		t.Error("template client should not have been called")
	}
}

func TestCallTool_PerSession_IsolatesSessions(t *testing.T) {
	tools := []MCPTool{{Name: "click"}}
	cfgs := map[string]config.MCPConfig{
		"playwright": {Command: config.StringOrArray{"npx"}, PerSession: true},
	}
	mgr := newTestMgr(t, cfgs)

	templateMock := newCountingClient("playwright", tools)
	injectShared(mgr, "playwright", templateMock)

	mockA := newCountingClient("pw-A", tools)
	mockB := newCountingClient("pw-B", tools)
	injectSession(mgr, "playwright", "session-A", mockA)
	injectSession(mgr, "playwright", "session-B", mockB)

	ctxA := WithShadowSessionID(context.Background(), "session-A")
	if _, err := mgr.CallTool(ctxA, "playwright__click", json.RawMessage(`{}`)); err != nil {
		t.Fatalf("session-A: %v", err)
	}

	ctxB := WithShadowSessionID(context.Background(), "session-B")
	if _, err := mgr.CallTool(ctxB, "playwright__click", json.RawMessage(`{}`)); err != nil {
		t.Fatalf("session-B: %v", err)
	}

	if mockA.calls.Load() != 1 {
		t.Errorf("session-A calls = %d, want 1", mockA.calls.Load())
	}
	if mockB.calls.Load() != 1 {
		t.Errorf("session-B calls = %d, want 1", mockB.calls.Load())
	}
	if templateMock.calls.Load() != 0 {
		t.Error("template should not have been called")
	}
}

// ---------------------------------------------------------------------------
// Tests: CleanupSession
// ---------------------------------------------------------------------------

func TestCleanupSession_ClosesPerSessionClient(t *testing.T) {
	cfgs := map[string]config.MCPConfig{
		"playwright": {Command: config.StringOrArray{"npx"}, PerSession: true},
	}
	mgr := newTestMgr(t, cfgs)

	mock1 := newCountingClient("pw-s1", nil)
	mock2 := newCountingClient("pw-s2", nil)
	injectSession(mgr, "playwright", "session-1", mock1)
	injectSession(mgr, "playwright", "session-2", mock2)

	mgr.CleanupSession("session-1")

	if !mock1.isClosed() {
		t.Error("session-1 client should have been closed")
	}
	if mock2.isClosed() {
		t.Error("session-2 client should NOT have been closed")
	}

	mgr.mu.RLock()
	_, exists := mgr.sessionClients["playwright"]["session-1"]
	mgr.mu.RUnlock()
	if exists {
		t.Error("session-1 entry should have been removed")
	}
}

func TestCleanupSession_NoopForSharedOnly(t *testing.T) {
	cfgs := map[string]config.MCPConfig{
		"filesystem": {Command: config.StringOrArray{"node"}},
	}
	mgr := newTestMgr(t, cfgs)
	sharedMock := newCountingClient("fs", nil)
	injectShared(mgr, "filesystem", sharedMock)

	mgr.CleanupSession("any-session") // no crash

	if sharedMock.isClosed() {
		t.Error("shared client should NOT be closed by CleanupSession")
	}
}

// ---------------------------------------------------------------------------
// Tests: Idle reaping
// ---------------------------------------------------------------------------

func TestReapIdleSessions_ClosesExpired(t *testing.T) {
	cfgs := map[string]config.MCPConfig{
		"playwright": {Command: config.StringOrArray{"npx"}, PerSession: true},
	}
	mgr := newTestMgr(t, cfgs)
	mgr.idleTimeout = 50 * time.Millisecond

	mock := newCountingClient("pw-idle", nil)
	injectSession(mgr, "playwright", "session-old", mock)

	// Backdate lastUsed
	mgr.mu.Lock()
	mgr.sessionClients["playwright"]["session-old"].lastUsed = time.Now().Add(-100 * time.Millisecond)
	mgr.mu.Unlock()

	mgr.reapIdleSessions()

	if !mock.isClosed() {
		t.Error("idle client should have been reaped")
	}

	mgr.mu.RLock()
	_, exists := mgr.sessionClients["playwright"]["session-old"]
	mgr.mu.RUnlock()
	if exists {
		t.Error("idle session should have been removed from map")
	}
}

func TestReapIdleSessions_KeepsActive(t *testing.T) {
	cfgs := map[string]config.MCPConfig{
		"playwright": {Command: config.StringOrArray{"npx"}, PerSession: true},
	}
	mgr := newTestMgr(t, cfgs)
	mgr.idleTimeout = 1 * time.Hour

	mock := newCountingClient("pw-active", nil)
	injectSession(mgr, "playwright", "session-active", mock)

	mgr.reapIdleSessions()

	if mock.isClosed() {
		t.Error("active client should NOT have been reaped")
	}
}

// ---------------------------------------------------------------------------
// Tests: AllTools includes perSession server tools from template
// ---------------------------------------------------------------------------

func TestAllTools_IncludesPerSessionTools(t *testing.T) {
	tools := []MCPTool{
		{Name: "browser_click"},
		{Name: "browser_snapshot"},
	}
	cfgs := map[string]config.MCPConfig{
		"playwright": {Command: config.StringOrArray{"npx"}, PerSession: true},
	}
	mgr := newTestMgr(t, cfgs)
	templateMock := newCountingClient("playwright", tools)
	injectShared(mgr, "playwright", templateMock)

	allTools := mgr.AllTools()
	// 2 real tools + 1 synthetic browser_new_session
	if len(allTools) != 3 {
		t.Errorf("AllTools = %d tools, want 3 (2 real + 1 synthetic)", len(allTools))
	}

	// Verify the synthetic tool is present
	hasSynthetic := false
	for _, tool := range allTools {
		if tool.Tool.Name == syntheticResetTool {
			hasSynthetic = true
			break
		}
	}
	if !hasSynthetic {
		t.Error("AllTools should include synthetic browser_new_session tool for perSession servers")
	}
}

// ---------------------------------------------------------------------------
// Tests: Health includes per-session metadata
// ---------------------------------------------------------------------------

func TestHealth_IncludesSessionMetadata(t *testing.T) {
	cfgs := map[string]config.MCPConfig{
		"playwright": {Command: config.StringOrArray{"npx"}, PerSession: true},
	}
	mgr := newTestMgr(t, cfgs)
	templateMock := newCountingClient("playwright", []MCPTool{{Name: "click"}})
	injectShared(mgr, "playwright", templateMock)

	for i := 0; i < 3; i++ {
		m := newCountingClient(fmt.Sprintf("pw-%d", i), nil)
		injectSession(mgr, "playwright", fmt.Sprintf("s-%d", i), m)
	}

	health := mgr.Health()
	if len(health) != 1 {
		t.Fatalf("expected 1 health entry, got %d", len(health))
	}
	if health[0].SessionClients != 3 {
		t.Errorf("SessionClients = %d, want 3", health[0].SessionClients)
	}
	if !health[0].PerSession {
		t.Error("PerSession should be true in health")
	}
}

// ---------------------------------------------------------------------------
// Tests: CloseAll closes everything
// ---------------------------------------------------------------------------

func TestCloseAll_IncludesSessionClients(t *testing.T) {
	cfgs := map[string]config.MCPConfig{
		"playwright": {Command: config.StringOrArray{"npx"}, PerSession: true},
	}
	mgr := newTestMgr(t, cfgs)

	sharedMock := newCountingClient("pw-shared", nil)
	injectShared(mgr, "playwright", sharedMock)

	sessionMock := newCountingClient("pw-s1", nil)
	injectSession(mgr, "playwright", "s1", sessionMock)

	mgr.CloseAll()

	if !sharedMock.isClosed() {
		t.Error("shared client should be closed")
	}
	if !sessionMock.isClosed() {
		t.Error("session client should be closed")
	}
	mgr.mu.RLock()
	if len(mgr.sessionClients) != 0 {
		t.Error("sessionClients should be empty after CloseAll")
	}
	mgr.mu.RUnlock()
}

// ---------------------------------------------------------------------------
// Tests: Reconcile cleans up per-session clients
// ---------------------------------------------------------------------------

func TestReconcile_CleansUpPerSessionOnRemoval(t *testing.T) {
	cfgs := map[string]config.MCPConfig{
		"playwright": {Command: config.StringOrArray{"npx"}, PerSession: true},
	}
	mgr := newTestMgr(t, cfgs)

	mock := newCountingClient("pw-s1", nil)
	injectSession(mgr, "playwright", "s1", mock)

	mgr.Reconcile(context.Background(), map[string]config.MCPConfig{})

	if !mock.isClosed() {
		t.Error("per-session client should be closed on server removal")
	}
}

func TestReconcile_CleansUpPerSessionOnConfigChange(t *testing.T) {
	cfgs := map[string]config.MCPConfig{
		"playwright": {Command: config.StringOrArray{"npx"}, PerSession: true},
	}
	mgr := newTestMgr(t, cfgs)

	mock := newCountingClient("pw-s1", nil)
	injectSession(mgr, "playwright", "s1", mock)

	newCfgs := map[string]config.MCPConfig{
		"playwright": {Command: config.StringOrArray{"node"}, PerSession: true},
	}
	mgr.Reconcile(context.Background(), newCfgs)

	if !mock.isClosed() {
		t.Error("per-session client should be closed on config change")
	}
}

// ---------------------------------------------------------------------------
// Tests: configChanged detects PerSession toggle
// ---------------------------------------------------------------------------

func TestConfigChanged_DetectsPerSessionToggle(t *testing.T) {
	a := config.MCPConfig{Command: config.StringOrArray{"npx"}, PerSession: false}
	b := config.MCPConfig{Command: config.StringOrArray{"npx"}, PerSession: true}

	if !configChanged(a, b) {
		t.Error("should detect PerSession false→true")
	}
	if !configChanged(b, a) {
		t.Error("should detect PerSession true→false")
	}
	if configChanged(a, a) {
		t.Error("should NOT detect change when same")
	}
}

// ---------------------------------------------------------------------------
// Tests: lastUsed updated on CallTool
// ---------------------------------------------------------------------------

func TestCallTool_PerSession_UpdatesLastUsed(t *testing.T) {
	tools := []MCPTool{{Name: "click"}}
	cfgs := map[string]config.MCPConfig{
		"playwright": {Command: config.StringOrArray{"npx"}, PerSession: true},
	}
	mgr := newTestMgr(t, cfgs)

	templateMock := newCountingClient("playwright", tools)
	injectShared(mgr, "playwright", templateMock)

	sessionMock := newCountingClient("pw-s1", tools)
	injectSession(mgr, "playwright", "s1", sessionMock)

	// Backdate
	mgr.mu.Lock()
	old := time.Now().Add(-1 * time.Hour)
	mgr.sessionClients["playwright"]["s1"].lastUsed = old
	mgr.mu.Unlock()

	ctx := WithShadowSessionID(context.Background(), "s1")
	if _, err := mgr.CallTool(ctx, "playwright__click", json.RawMessage(`{}`)); err != nil {
		t.Fatal(err)
	}

	mgr.mu.RLock()
	sc := mgr.sessionClients["playwright"]["s1"]
	mgr.mu.RUnlock()

	if !sc.lastUsed.After(old) {
		t.Error("lastUsed should have been updated")
	}
}

// ---------------------------------------------------------------------------
// Tests: ResetSessionClient
// ---------------------------------------------------------------------------

func TestResetSessionClient_ClosesAndRemovesClient(t *testing.T) {
	cfgs := map[string]config.MCPConfig{
		"playwright": {Command: config.StringOrArray{"npx"}, PerSession: true},
	}
	mgr := newTestMgr(t, cfgs)

	mock := newCountingClient("pw-s1", []MCPTool{{Name: "click"}})
	injectSession(mgr, "playwright", "session-1", mock)

	err := mgr.ResetSessionClient("playwright", "session-1")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	if !mock.isClosed() {
		t.Error("client should have been closed after reset")
	}

	mgr.mu.RLock()
	_, exists := mgr.sessionClients["playwright"]["session-1"]
	mgr.mu.RUnlock()
	if exists {
		t.Error("session entry should have been removed after reset")
	}
}

func TestResetSessionClient_NoopForMissingSession(t *testing.T) {
	cfgs := map[string]config.MCPConfig{
		"playwright": {Command: config.StringOrArray{"npx"}, PerSession: true},
	}
	mgr := newTestMgr(t, cfgs)

	// No sessions exist — should not panic or error
	err := mgr.ResetSessionClient("playwright", "nonexistent")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
}

func TestResetSessionClient_DoesNotAffectOtherSessions(t *testing.T) {
	cfgs := map[string]config.MCPConfig{
		"playwright": {Command: config.StringOrArray{"npx"}, PerSession: true},
	}
	mgr := newTestMgr(t, cfgs)

	mock1 := newCountingClient("pw-s1", nil)
	mock2 := newCountingClient("pw-s2", nil)
	injectSession(mgr, "playwright", "session-1", mock1)
	injectSession(mgr, "playwright", "session-2", mock2)

	mgr.ResetSessionClient("playwright", "session-1")

	if !mock1.isClosed() {
		t.Error("session-1 client should have been closed")
	}
	if mock2.isClosed() {
		t.Error("session-2 client should NOT have been closed")
	}
}

// ---------------------------------------------------------------------------
// Tests: Synthetic browser_new_session tool via CallTool
// ---------------------------------------------------------------------------

func TestCallTool_BrowserNewSession_ResetsClient(t *testing.T) {
	tools := []MCPTool{{Name: "click"}}
	cfgs := map[string]config.MCPConfig{
		"playwright": {Command: config.StringOrArray{"npx"}, PerSession: true},
	}
	mgr := newTestMgr(t, cfgs)

	templateMock := newCountingClient("playwright", tools)
	injectShared(mgr, "playwright", templateMock)

	sessionMock := newCountingClient("pw-s1", tools)
	injectSession(mgr, "playwright", "session-1", sessionMock)

	ctx := WithShadowSessionID(context.Background(), "session-1")
	result, err := mgr.CallTool(ctx, "playwright__browser_new_session", json.RawMessage(`{}`))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	// Verify the session client was closed
	if !sessionMock.isClosed() {
		t.Error("session client should have been closed by browser_new_session")
	}

	// Verify we got a meaningful response
	if len(result.Content) == 0 || result.Content[0].Text == "" {
		t.Error("browser_new_session should return a text response")
	}

	// Verify the session entry was removed
	mgr.mu.RLock()
	_, exists := mgr.sessionClients["playwright"]["session-1"]
	mgr.mu.RUnlock()
	if exists {
		t.Error("session entry should have been removed")
	}

	// Verify template client was NOT called
	if templateMock.calls.Load() != 0 {
		t.Error("template client should not have been called")
	}
}

func TestCallTool_BrowserNewSession_NoSessionID_ReturnsError(t *testing.T) {
	tools := []MCPTool{{Name: "click"}}
	cfgs := map[string]config.MCPConfig{
		"playwright": {Command: config.StringOrArray{"npx"}, PerSession: true},
	}
	mgr := newTestMgr(t, cfgs)
	templateMock := newCountingClient("playwright", tools)
	injectShared(mgr, "playwright", templateMock)

	ctx := context.Background() // no session ID
	_, err := mgr.CallTool(ctx, "playwright__browser_new_session", json.RawMessage(`{}`))
	if err == nil {
		t.Fatal("expected error when calling browser_new_session without session ID")
	}
}

func TestCallTool_BrowserNewSession_NotPerSession_RoutesNormally(t *testing.T) {
	// If the server is NOT perSession, browser_new_session is just a regular tool
	// name (not synthetic). It should be routed to the actual MCP client.
	tools := []MCPTool{{Name: "browser_new_session"}}
	cfgs := map[string]config.MCPConfig{
		"myserver": {Command: config.StringOrArray{"node"}, PerSession: false},
	}
	mgr := newTestMgr(t, cfgs)
	mock := newCountingClient("myserver", tools)
	injectShared(mgr, "myserver", mock)

	ctx := WithShadowSessionID(context.Background(), "session-1")
	_, err := mgr.CallTool(ctx, "myserver__browser_new_session", json.RawMessage(`{}`))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	// Should have been routed to the actual mock client (not intercepted)
	if mock.calls.Load() != 1 {
		t.Errorf("mock client calls = %d, want 1 (should route to real client for non-perSession)", mock.calls.Load())
	}
}

// ---------------------------------------------------------------------------
// Tests: AllTools does NOT inject synthetic tool for non-perSession servers
// ---------------------------------------------------------------------------

func TestAllTools_NoSyntheticToolForSharedServers(t *testing.T) {
	tools := []MCPTool{
		{Name: "browser_click"},
		{Name: "browser_snapshot"},
	}
	cfgs := map[string]config.MCPConfig{
		"playwright": {Command: config.StringOrArray{"npx"}, PerSession: false},
	}
	mgr := newTestMgr(t, cfgs)
	templateMock := newCountingClient("playwright", tools)
	injectShared(mgr, "playwright", templateMock)

	allTools := mgr.AllTools()
	// Only 2 real tools, no synthetic
	if len(allTools) != 2 {
		t.Errorf("AllTools = %d tools, want 2 (no synthetic for non-perSession)", len(allTools))
	}

	for _, tool := range allTools {
		if tool.Tool.Name == syntheticResetTool {
			t.Error("synthetic browser_new_session should NOT be injected for non-perSession servers")
		}
	}
}

// ---------------------------------------------------------------------------
// Tests: PerSessionArgs and PerSessionIsolated config fields
// ---------------------------------------------------------------------------

func TestPerSession_ConfigFieldsArgsAndIsolated(t *testing.T) {
	cfg := config.MCPConfig{
		Command:            config.StringOrArray{"npx"},
		PerSession:         true,
		PerSessionArgs:     []string{"--headless"},
		PerSessionIsolated: true,
	}
	if !cfg.PerSession {
		t.Error("PerSession should be true")
	}
	if len(cfg.PerSessionArgs) != 1 || cfg.PerSessionArgs[0] != "--headless" {
		t.Error("PerSessionArgs should contain --headless")
	}
	if !cfg.PerSessionIsolated {
		t.Error("PerSessionIsolated should be true")
	}
}

// ---------------------------------------------------------------------------
// Tests: configChanged detects PerSessionArgs/PerSessionIsolated changes
// ---------------------------------------------------------------------------

func TestConfigChanged_DetectsPerSessionArgsChange(t *testing.T) {
	a := config.MCPConfig{Command: config.StringOrArray{"npx"}, PerSession: true, PerSessionArgs: []string{"--headless"}}
	b := config.MCPConfig{Command: config.StringOrArray{"npx"}, PerSession: true, PerSessionArgs: []string{"--headless", "--no-sandbox"}}

	if !configChanged(a, b) {
		t.Error("should detect PerSessionArgs change")
	}

	c := config.MCPConfig{Command: config.StringOrArray{"npx"}, PerSession: true, PerSessionArgs: []string{"--headless"}}
	if configChanged(a, c) {
		t.Error("should NOT detect change when PerSessionArgs are the same")
	}
}

func TestConfigChanged_DetectsPerSessionIsolatedChange(t *testing.T) {
	a := config.MCPConfig{Command: config.StringOrArray{"npx"}, PerSession: true, PerSessionIsolated: false}
	b := config.MCPConfig{Command: config.StringOrArray{"npx"}, PerSession: true, PerSessionIsolated: true}

	if !configChanged(a, b) {
		t.Error("should detect PerSessionIsolated false→true")
	}
	if !configChanged(b, a) {
		t.Error("should detect PerSessionIsolated true→false")
	}
}

// ---------------------------------------------------------------------------
// Tests: safeSessionDir — path traversal prevention
// ---------------------------------------------------------------------------

func TestSafeSessionDir_Normal(t *testing.T) {
	mgr := newTestMgr(t, nil)
	dir := mgr.safeSessionDir("playwright", "abc123")
	if dir == "" {
		t.Fatal("expected a valid dir, got empty")
	}
	if !strings.Contains(dir, "playwright") || !strings.Contains(dir, "abc123") {
		t.Errorf("dir should contain serverKey and sessionID, got %s", dir)
	}
}

func TestSafeSessionDir_RejectsPathTraversal(t *testing.T) {
	mgr := newTestMgr(t, nil)
	cases := []struct {
		serverKey, sessionID string
	}{
		{"playwright", "../../../etc/passwd"},
		{"../evil", "session1"},
		{"..", "session1"},
		{"playwright", ".."},
		{".", "session1"},
		{"playwright", "."},
	}
	for _, tc := range cases {
		dir := mgr.safeSessionDir(tc.serverKey, tc.sessionID)
		if dir != "" {
			t.Errorf("safeSessionDir(%q, %q) = %q, want empty (path traversal)", tc.serverKey, tc.sessionID, dir)
		}
	}
}

// ---------------------------------------------------------------------------
// Tests: stripUserDataDirArgs
// ---------------------------------------------------------------------------

func TestStripUserDataDirArgs(t *testing.T) {
	cases := []struct {
		name string
		in   []string
		want []string
	}{
		{"no flags", []string{"--headless", "--isolated"}, []string{"--headless", "--isolated"}},
		{"inline flag", []string{"--headless", "--user-data-dir=/tmp/evil", "--isolated"}, []string{"--headless", "--isolated"}},
		{"separate flag", []string{"--headless", "--user-data-dir", "/tmp/evil", "--isolated"}, []string{"--headless", "--isolated"}},
		{"only flag", []string{"--user-data-dir", "/tmp/evil"}, []string{}},
		{"empty", []string{}, []string{}},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := stripUserDataDirArgs(tc.in)
			if len(got) != len(tc.want) {
				t.Errorf("stripUserDataDirArgs(%v) = %v, want %v", tc.in, got, tc.want)
				return
			}
			for i := range got {
				if got[i] != tc.want[i] {
					t.Errorf("stripUserDataDirArgs(%v)[%d] = %q, want %q", tc.in, i, got[i], tc.want[i])
				}
			}
		})
	}
}

// ---------------------------------------------------------------------------
// Tests: CallTool disabled perSession server cannot be lazily spawned
// ---------------------------------------------------------------------------

func TestCallTool_PerSession_DisabledServer_ReturnsError(t *testing.T) {
	disabled := false
	cfgs := map[string]config.MCPConfig{
		"playwright": {
			Command:    config.StringOrArray{"npx"},
			PerSession: true,
			Enabled:    &disabled,
		},
	}
	mgr := newTestMgr(t, cfgs)

	ctx := WithShadowSessionID(context.Background(), "session-1")
	_, err := mgr.CallTool(ctx, "playwright__browser_click", json.RawMessage(`{}`))
	if err == nil {
		t.Fatal("expected error calling disabled perSession server")
	}
}

// ---------------------------------------------------------------------------
// Tests: getOrCreateSessionClient re-checks config after Connect (race with Reconcile)
// ---------------------------------------------------------------------------

func TestGetOrCreateSessionClient_ConfigRemovedBeforeStore(t *testing.T) {
	// Validates the re-check guard: if the config is removed between the first
	// check (pre-Connect) and the re-lock (post-Connect), the newly created
	// client must be discarded. We can't mock NewStdioClient, so we test this
	// by removing the config BEFORE getOrCreateSessionClient runs, which hits
	// the "unknown MCP server" path (first check). The re-lock guard is
	// defense-in-depth for the race window that can't be deterministically
	// triggered in a unit test without a client factory abstraction.
	cfgs := map[string]config.MCPConfig{
		"playwright": {
			Command:    config.StringOrArray{"node"},
			PerSession: true,
		},
	}
	mgr := newTestMgr(t, cfgs)

	// Simulate Reconcile removing config before getOrCreate is called
	mgr.mu.Lock()
	delete(mgr.configs, "playwright")
	mgr.mu.Unlock()

	ctx := WithShadowSessionID(context.Background(), "session-1")
	_, err := mgr.getOrCreateSessionClient(ctx, "playwright", "session-1")
	if err == nil {
		t.Fatal("expected error when config removed")
	}
	if !strings.Contains(err.Error(), "unknown MCP server") {
		t.Fatalf("unexpected error: %v", err)
	}
}

// ---------------------------------------------------------------------------
// Tests: CloseAll and closeAllSessionClients close outside lock
// ---------------------------------------------------------------------------

func TestCloseAll_ClosesOutsideLock(t *testing.T) {
	cfgs := map[string]config.MCPConfig{
		"playwright": {
			Command:    config.StringOrArray{"node"},
			PerSession: true,
		},
	}
	mgr := newTestMgr(t, cfgs)

	shared := newCountingClient("playwright", []MCPTool{{Name: "test_tool"}})
	mgr.clients["playwright"] = shared

	perSess := newCountingClient("playwright/s1", nil)
	mgr.mu.Lock()
	mgr.sessionClients["playwright"] = map[string]*sessionClient{
		"s1": {client: perSess, lastUsed: time.Now()},
	}
	mgr.mu.Unlock()

	// CloseAll should NOT deadlock — it collects under lock, closes outside.
	done := make(chan struct{})
	go func() {
		mgr.CloseAll()
		close(done)
	}()
	testutil.WaitSignal(t, done, "CloseAll deadlocked")

	if !shared.isClosed() {
		t.Error("shared client not closed")
	}
	if !perSess.isClosed() {
		t.Error("per-session client not closed")
	}
}

func TestCloseAllSessionClients_ClosesOutsideLock(t *testing.T) {
	cfgs := map[string]config.MCPConfig{
		"playwright": {
			Command:    config.StringOrArray{"node"},
			PerSession: true,
		},
	}
	mgr := newTestMgr(t, cfgs)

	perSess := newCountingClient("playwright/s1", nil)
	mgr.mu.Lock()
	mgr.sessionClients["playwright"] = map[string]*sessionClient{
		"s1": {client: perSess, lastUsed: time.Now()},
	}
	mgr.mu.Unlock()

	// closeAllSessionClients should NOT deadlock
	done := make(chan struct{})
	go func() {
		mgr.closeAllSessionClients("playwright")
		close(done)
	}()
	testutil.WaitSignal(t, done, "closeAllSessionClients deadlocked")

	if !perSess.isClosed() {
		t.Error("per-session client not closed")
	}

	// Verify map is cleaned
	mgr.mu.Lock()
	_, exists := mgr.sessionClients["playwright"]
	mgr.mu.Unlock()
	if exists {
		t.Error("sessionClients map not cleaned after closeAllSessionClients")
	}
}

// ---------------------------------------------------------------------------
// Tests: Configurable idle timeout
// ---------------------------------------------------------------------------

func TestNewManager_IdleTimeoutFromConfig(t *testing.T) {
	tests := []struct {
		name    string
		configs map[string]config.MCPConfig
		want    time.Duration
	}{
		{
			name:    "default when no perSession configs",
			configs: map[string]config.MCPConfig{"fs": {Command: config.StringOrArray{"echo"}}},
			want:    10 * time.Minute,
		},
		{
			name: "default when perSession but no idleTimeout",
			configs: map[string]config.MCPConfig{
				"pw": {Command: config.StringOrArray{"npx"}, PerSession: true},
			},
			want: 10 * time.Minute,
		},
		{
			name: "uses config idleTimeout when set",
			configs: map[string]config.MCPConfig{
				"pw": {Command: config.StringOrArray{"npx"}, PerSession: true, IdleTimeout: 60},
			},
			want: 60 * time.Minute,
		},
		{
			name: "uses highest idleTimeout across servers",
			configs: map[string]config.MCPConfig{
				"pw":   {Command: config.StringOrArray{"npx"}, PerSession: true, IdleTimeout: 30},
				"pw2":  {Command: config.StringOrArray{"node"}, PerSession: true, IdleTimeout: 120},
				"fs":   {Command: config.StringOrArray{"echo"}}, // not perSession
			},
			want: 120 * time.Minute,
		},
		{
			name: "ignores idleTimeout on non-perSession servers",
			configs: map[string]config.MCPConfig{
				"fs": {Command: config.StringOrArray{"echo"}, IdleTimeout: 120},
			},
			want: 10 * time.Minute,
		},
		{
			name: "ignores idleTimeout smaller than default",
			configs: map[string]config.MCPConfig{
				"pw": {Command: config.StringOrArray{"npx"}, PerSession: true, IdleTimeout: 5},
			},
			want: 10 * time.Minute,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			mgr := NewManager(tt.configs, t.TempDir())
			t.Cleanup(mgr.CloseAll)
			if mgr.idleTimeout != tt.want {
				t.Errorf("idleTimeout = %v, want %v", mgr.idleTimeout, tt.want)
			}
		})
	}
}

func TestReapIdleSessions_RespectsPerServerTimeout(t *testing.T) {
	cfgs := map[string]config.MCPConfig{
		"fast": {Command: config.StringOrArray{"npx"}, PerSession: true, IdleTimeout: 1},  // 1 minute
		"slow": {Command: config.StringOrArray{"npx"}, PerSession: true, IdleTimeout: 60}, // 60 minutes
	}
	mgr := newTestMgr(t, cfgs)

	fastMock := newCountingClient("fast-idle", nil)
	slowMock := newCountingClient("slow-idle", nil)
	injectSession(mgr, "fast", "s1", fastMock)
	injectSession(mgr, "slow", "s1", slowMock)

	// Backdate both to 5 minutes ago
	fiveMinAgo := time.Now().Add(-5 * time.Minute)
	mgr.mu.Lock()
	mgr.sessionClients["fast"]["s1"].lastUsed = fiveMinAgo
	mgr.sessionClients["slow"]["s1"].lastUsed = fiveMinAgo
	mgr.mu.Unlock()

	mgr.reapIdleSessions()

	// fast (1min timeout) should be reaped — 5min idle > 1min timeout
	if !fastMock.isClosed() {
		t.Error("fast server session should have been reaped (5min idle > 1min timeout)")
	}

	// slow (60min timeout) should still be alive — 5min idle < 60min timeout
	if slowMock.isClosed() {
		t.Error("slow server session should NOT have been reaped (5min idle < 60min timeout)")
	}
}

func TestReapIdleSessions_FallsBackToManagerDefault(t *testing.T) {
	cfgs := map[string]config.MCPConfig{
		"pw": {Command: config.StringOrArray{"npx"}, PerSession: true}, // no idleTimeout → uses manager default
	}
	mgr := newTestMgr(t, cfgs)
	mgr.idleTimeout = 50 * time.Millisecond

	mock := newCountingClient("pw-fallback", nil)
	injectSession(mgr, "pw", "s1", mock)

	// Backdate past the manager default
	mgr.mu.Lock()
	mgr.sessionClients["pw"]["s1"].lastUsed = time.Now().Add(-100 * time.Millisecond)
	mgr.mu.Unlock()

	mgr.reapIdleSessions()

	if !mock.isClosed() {
		t.Error("session should have been reaped using manager default timeout")
	}
}

func TestReapIdleSessions_EmitsTelemetry(t *testing.T) {
	cfgs := map[string]config.MCPConfig{
		"playwright": {Command: config.StringOrArray{"npx"}, PerSession: true, IdleTimeout: 1},
	}
	mgr := newTestMgr(t, cfgs)
	mgr.idleTimeout = 50 * time.Millisecond

	// Create a telemetry collector with MemoryStore
}

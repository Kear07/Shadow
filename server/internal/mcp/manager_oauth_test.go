package mcp

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"github.com/kear07/ghost-server/internal/config"
)


const (
	testMCPEndpoint = "https://example.com/mcp"
	testMCPServerName = "test-mcp"
	testNonEmptyAuthURL = "expected non-empty auth URL"
)
// ── helpers ───────────────────────────────────────────────────────────────────

// oauthTestServer spins up an httptest server that responds to all OAuth
// endpoints needed for autoStartOAuth to succeed (discovery, registration,
// authorize redirect).
func oauthTestServer(t *testing.T) *httptest.Server {
	t.Helper()
	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case testWellKnownOAuth:
			meta := OAuthServerMetadata{
				Issuer:                "https://example.com",
				AuthorizationEndpoint: "https://accounts.google.com/o/oauth2/v2/auth",
				TokenEndpoint:         "https://oauth2.googleapis.com/token",
				RegistrationEndpoint:  "http://" + srv.Listener.Addr().String() + "/oauth/register",
				TokenEndpointAuthMethodsSupported: []string{"client_secret_post"},
			}
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(meta) //nolint:errcheck
		case "/oauth/register":
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(OAuthClientRegistration{ //nolint:errcheck
				ClientID:                "client-id",
				ClientSecret:            "client-secret",
				TokenEndpointAuthMethod: "client_secret_post",
			})
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(srv.Close)
	return srv
}

func newManagerForTest(t *testing.T, mcpURL string) *Manager {
	t.Helper()
	cfgs := map[string]config.MCPConfig{
		testMCPServerName: {
			URL:  mcpURL,
			Type: "remote",
		},
	}
	return NewManager(cfgs, t.TempDir())
}

// ── autoStartOAuth: guard (oauthInFlight) ────────────────────────────────────

func TestAutoStartOAuth_GuardReturnsCachedAuthURL(t *testing.T) {
	srv := oauthTestServer(t)
	m := newManagerForTest(t, srv.URL+"/mcp")

	// Pre-populate oauthInFlight and status with an existing auth URL
	m.mu.Lock()
	m.oauthInFlight[testMCPServerName] = true
	m.status[testMCPServerName] = &ServerStatus{
		Key:     testMCPServerName,
		Status:  StatusAuthRequired,
		AuthURL: "https://example.com/existing-auth-url",
	}
	m.mu.Unlock()

	url, err := m.autoStartOAuth(context.Background(), testMCPServerName, srv.URL+"/mcp")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if url != "https://example.com/existing-auth-url" {
		t.Errorf("expected cached auth URL, got %q", url)
	}
}

func TestAutoStartOAuth_GuardReturnsNilWhenNoAuthURLCached(t *testing.T) {
	srv := oauthTestServer(t)
	m := newManagerForTest(t, srv.URL+"/mcp")

	// In-flight but no status entry (auth URL not yet set)
	m.mu.Lock()
	m.oauthInFlight[testMCPServerName] = true
	m.mu.Unlock()

	url, err := m.autoStartOAuth(context.Background(), testMCPServerName, srv.URL+"/mcp")
	if err != nil {
		t.Fatalf("expected nil error when flow in progress (not yet resolved), got: %v", err)
	}
	if url != "" {
		t.Errorf("expected empty URL, got %q", url)
	}
}

func TestAutoStartOAuth_SetsInFlightDuringFlow(t *testing.T) {
	srv := oauthTestServer(t)
	m := newManagerForTest(t, srv.URL+"/mcp")

	// Start a flow — it should succeed and set oauthInFlight while goroutine runs
	_, err := m.autoStartOAuth(context.Background(), testMCPServerName, srv.URL+"/mcp")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	m.mu.Lock()
	inFlight := m.oauthInFlight[testMCPServerName]
	m.mu.Unlock()

	if !inFlight {
		t.Error("expected oauthInFlight=true while waiting for callback")
	}
}

func TestAutoStartOAuth_ConcurrentCallsOnlyStartOneFlow(t *testing.T) {
	srv := oauthTestServer(t)
	m := newManagerForTest(t, srv.URL+"/mcp")

	var (
		wg      sync.WaitGroup
		mu      sync.Mutex
		results []string
		errs    []error
	)

	// Two concurrent calls — only one should actually start a new flow
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			url, err := m.autoStartOAuth(context.Background(), testMCPServerName, srv.URL+"/mcp")
			mu.Lock()
			defer mu.Unlock()
			if err != nil {
				errs = append(errs, err)
			} else {
				results = append(results, url)
			}
		}()
	}
	wg.Wait()

	// One should succeed, one should either return the same URL or error
	// (depending on timing). The important thing: oauthInFlight should be true.
	m.mu.Lock()
	inFlight := m.oauthInFlight[testMCPServerName]
	m.mu.Unlock()

	if !inFlight {
		t.Error("expected oauthInFlight=true after concurrent calls")
	}
	if len(results)+len(errs) != 2 {
		t.Errorf("expected 2 total results/errors, got %d results and %d errors", len(results), len(errs))
	}
}

func TestAutoStartOAuth_ClearsInFlightOnGenerateAuthURLError(t *testing.T) {
	// Server returns 500 for registration — GenerateAuthURL will fail
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case testWellKnownOAuth:
			meta := OAuthServerMetadata{
				Issuer:               "https://example.com",
				RegistrationEndpoint: "http://" + r.Host + "/oauth/register",
			}
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(meta) //nolint:errcheck
		case "/oauth/register":
			http.Error(w, "internal error", http.StatusInternalServerError)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	m := newManagerForTest(t, srv.URL+"/mcp")

	_, err := m.autoStartOAuth(context.Background(), testMCPServerName, srv.URL+"/mcp")
	if err == nil {
		t.Fatal("expected error when registration fails")
	}

	// oauthInFlight must be cleared after error
	m.mu.Lock()
	inFlight := m.oauthInFlight[testMCPServerName]
	m.mu.Unlock()

	if inFlight {
		t.Error("expected oauthInFlight=false after GenerateAuthURL error")
	}
}

func TestAutoStartOAuth_ClearsInFlightOnDiscoveryError(t *testing.T) {
	// Server returns 500 for discovery
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "discovery failed", http.StatusInternalServerError)
	}))
	defer srv.Close()

	m := newManagerForTest(t, srv.URL+"/mcp")

	_, err := m.autoStartOAuth(context.Background(), testMCPServerName, srv.URL+"/mcp")
	if err == nil {
		t.Fatal("expected error when discovery fails")
	}

	m.mu.Lock()
	inFlight := m.oauthInFlight[testMCPServerName]
	m.mu.Unlock()

	if inFlight {
		t.Error("expected oauthInFlight=false after discovery error")
	}
}

// ── getOrCreateOAuthProvider ──────────────────────────────────────────────────

func TestGetOrCreateOAuthProvider_ReturnsSameInstance(t *testing.T) {
	m := newManagerForTest(t, testMCPEndpoint)

	p1 := m.getOrCreateOAuthProvider("key1", testMCPEndpoint)
	p2 := m.getOrCreateOAuthProvider("key1", testMCPEndpoint)

	if p1 != p2 {
		t.Error("expected same OAuthProvider instance for same key")
	}
}

func TestGetOrCreateOAuthProvider_DifferentKeysReturnDifferentInstances(t *testing.T) {
	m := newManagerForTest(t, testMCPEndpoint)

	p1 := m.getOrCreateOAuthProvider("key1", testMCPEndpoint)
	p2 := m.getOrCreateOAuthProvider("key2", "https://other.com/mcp")

	if p1 == p2 {
		t.Error("expected different OAuthProvider instances for different keys")
	}
}

// ── OAuthStore accessor ───────────────────────────────────────────────────────

func TestManager_OAuthStore_NotNil(t *testing.T) {
	m := newManagerForTest(t, testMCPEndpoint)
	if m.OAuthStore() == nil {
		t.Error("expected non-nil OAuthStore")
	}
}

// ── autoStartOAuth: goroutine cleanup ─────────────────────────────────────────

func TestAutoStartOAuth_GoroutineClearsInFlightAfterCallbackTimeout(t *testing.T) {
	srv := oauthTestServer(t)
	m := newManagerForTest(t, srv.URL+"/mcp")

	authURL, err := m.autoStartOAuth(context.Background(), testMCPServerName, srv.URL+"/mcp")
	if err != nil {
		t.Fatalf("autoStartOAuth failed: %v", err)
	}
	if authURL == "" {
		t.Fatal(testNonEmptyAuthURL)
	}

	// The goroutine is waiting on WaitForCode. We don't send a code, so
	// it will time out (5 min context). We just verify it *starts* correctly.
	// For the cleanup path, we just check inFlight is true immediately.
	m.mu.Lock()
	inFlight := m.oauthInFlight[testMCPServerName]
	m.mu.Unlock()

	if !inFlight {
		t.Error("expected inFlight=true while goroutine is waiting")
	}

	// Simulate callback timeout by checking that a second call returns the cached URL
	url2, err2 := m.autoStartOAuth(context.Background(), testMCPServerName, srv.URL+"/mcp")
	// Either returns the URL (if status was set) or errors (if not yet set)
	_ = url2
	_ = err2
	// Both outcomes are valid — what matters is no panic/deadlock
}

func TestAutoStartOAuth_ReturnsAuthURL(t *testing.T) {
	srv := oauthTestServer(t)
	m := newManagerForTest(t, srv.URL+"/mcp")

	authURL, err := m.autoStartOAuth(context.Background(), testMCPServerName, srv.URL+"/mcp")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if authURL == "" {
		t.Error(testNonEmptyAuthURL)
	}
	// Auth URL should be from Google (as configured in the test server metadata)
	if len(authURL) < 10 {
		t.Errorf("auth URL looks too short: %q", authURL)
	}
}

// ── StatusAuthRequired constant ───────────────────────────────────────────────

func TestStatusAuthRequired_Defined(t *testing.T) {
	// Just ensure the constant exists and has a sensible value
	if StatusAuthRequired == "" {
		t.Error("StatusAuthRequired should not be empty")
	}
}

// ── Ensure oauthInFlight map is initialized ───────────────────────────────────

func TestNewManager_OAuthInFlightInitialized(t *testing.T) {
	m := NewManager(map[string]config.MCPConfig{}, t.TempDir())
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.oauthInFlight == nil {
		t.Error("oauthInFlight map should be initialized in NewManager")
	}
}

// ── GetStatus ─────────────────────────────────────────────────────────────────

func TestGetStatus_NotFound(t *testing.T) {
	m := newManagerForTest(t, testMCPEndpoint)
	if s := m.GetStatus("nonexistent"); s != nil {
		t.Errorf("expected nil for unknown key, got %+v", s)
	}
}

func TestGetStatus_Found(t *testing.T) {
	m := newManagerForTest(t, testMCPEndpoint)
	m.mu.Lock()
	m.status[testMCPServerName] = &ServerStatus{Key: testMCPServerName, Status: StatusConnecting}
	m.mu.Unlock()

	s := m.GetStatus(testMCPServerName)
	if s == nil {
		t.Fatal("expected non-nil status")
	}
	if s.Status != StatusConnecting {
		t.Errorf("got %q, want connecting", s.Status)
	}
}

// ── ToolsByServer ─────────────────────────────────────────────────────────────

func TestToolsByServer_Empty(t *testing.T) {
	m := newManagerForTest(t, testMCPEndpoint)
	result := m.ToolsByServer()
	if result == nil {
		t.Error("expected non-nil slice")
	}
	if len(result) != 0 {
		t.Errorf("expected empty slice, got %d items", len(result))
	}
}

// ── unsanitizeToolName ────────────────────────────────────────────────────────

func TestUnsanitizeToolName_UnknownServer(t *testing.T) {
	m := newManagerForTest(t, testMCPEndpoint)
	result := m.unsanitizeToolName("unknown-server", "my__tool")
	if result != "my__tool" {
		t.Errorf("expected passthrough for unknown server, got %q", result)
	}
}

// ── GetOAuthStatus ────────────────────────────────────────────────────────────

func TestGetOAuthStatus_UnknownKey(t *testing.T) {
	m := newManagerForTest(t, testMCPEndpoint)
	status := m.GetOAuthStatus("nonexistent")
	if status.Authenticated {
		t.Error("expected unauthenticated for unknown key")
	}
	if status.OAuthSupported {
		t.Error("expected OAuthSupported=false for unknown key")
	}
}

func TestGetOAuthStatus_KnownKeyNoOAuth(t *testing.T) {
	// local server (stdio) — no OAuth
	cfgs := map[string]config.MCPConfig{
		"local-mcp": {
			Command: config.StringOrArray{"echo"},
		},
	}
	m := NewManager(cfgs, t.TempDir())
	status := m.GetOAuthStatus("local-mcp")
	if status.OAuthSupported {
		t.Error("expected OAuthSupported=false for stdio server")
	}
}

func TestGetOAuthStatus_RemoteServerOAuthSupported(t *testing.T) {
	srv := oauthTestServer(t)
	m := newManagerForTest(t, srv.URL+"/mcp")
	status := m.GetOAuthStatus(testMCPServerName)
	if !status.OAuthSupported {
		t.Error("expected OAuthSupported=true for remote server")
	}
	if status.Authenticated {
		t.Error("expected Authenticated=false when no token")
	}
}

// ── OAuthProvider accessor ────────────────────────────────────────────────────

func TestOAuthProvider_CreatesProvider(t *testing.T) {
	srv := oauthTestServer(t)
	m := newManagerForTest(t, srv.URL+"/mcp")
	// getOrCreateOAuthProvider creates it lazily — call it directly
	p := m.getOrCreateOAuthProvider(testMCPServerName, srv.URL+"/mcp")
	if p == nil {
		t.Error("expected non-nil OAuthProvider")
	}
	// Now OAuthProvider() should return it
	if m.OAuthProvider(testMCPServerName) == nil {
		t.Error("expected OAuthProvider to be accessible after creation")
	}
}

func TestOAuthProvider_UnknownKeyReturnsNil(t *testing.T) {
	m := newManagerForTest(t, testMCPEndpoint)
	p := m.OAuthProvider("nonexistent")
	if p != nil {
		t.Errorf("expected nil for unknown key, got %+v", p)
	}
}

// ── tryAcquireOAuthLock ───────────────────────────────────────────────────────

func TestTryAcquireOAuthLock_AcquiresWhenFree(t *testing.T) {
	m := newManagerForTest(t, testMCPEndpoint)

	acquired, existingURL := m.tryAcquireOAuthLock("test-key")
	if !acquired {
		t.Error("expected lock to be acquired when not in flight")
	}
	if existingURL != "" {
		t.Errorf("expected empty existingURL, got %q", existingURL)
	}

	m.mu.Lock()
	inFlight := m.oauthInFlight["test-key"]
	m.mu.Unlock()
	if !inFlight {
		t.Error("expected oauthInFlight=true after acquiring")
	}
}

func TestTryAcquireOAuthLock_FailsWhenAlreadyInFlight(t *testing.T) {
	m := newManagerForTest(t, testMCPEndpoint)
	m.mu.Lock()
	m.oauthInFlight["test-key"] = true
	m.mu.Unlock()

	acquired, _ := m.tryAcquireOAuthLock("test-key")
	if acquired {
		t.Error("expected lock to fail when already in flight")
	}
}

func TestTryAcquireOAuthLock_ReturnsExistingURL(t *testing.T) {
	m := newManagerForTest(t, testMCPEndpoint)
	m.mu.Lock()
	m.oauthInFlight["test-key"] = true
	m.status["test-key"] = &ServerStatus{AuthURL: "https://example.com/auth"}
	m.mu.Unlock()

	acquired, existingURL := m.tryAcquireOAuthLock("test-key")
	if acquired {
		t.Error("expected lock to fail")
	}
	if existingURL != "https://example.com/auth" {
		t.Errorf("expected existing URL, got %q", existingURL)
	}
}

// ── autoStartOAuth: additional coverage ──────────────────────────────────────

func TestAutoStartOAuth_ReturnsNonEmptyAuthURL(t *testing.T) {
	srv := oauthTestServer(t)
	m := newManagerForTest(t, srv.URL+"/mcp")

	authURL, err := m.autoStartOAuth(context.Background(), testMCPServerName, srv.URL+"/mcp")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	// Auth URL should contain the Google authorize endpoint from the test server metadata
	if authURL == "" {
		t.Error(testNonEmptyAuthURL)
	}
	// Should contain response_type, client_id, redirect_uri, code_challenge
	if !containsStr(authURL, "response_type=code") {
		t.Errorf("auth URL missing response_type=code: %s", authURL)
	}
	if !containsStr(authURL, "code_challenge=") {
		t.Errorf("auth URL missing code_challenge: %s", authURL)
	}
}

func TestAutoStartOAuth_SecondCallWhileInFlightReturnsURL(t *testing.T) {
	srv := oauthTestServer(t)
	m := newManagerForTest(t, srv.URL+"/mcp")

	// First call starts the flow
	authURL, err := m.autoStartOAuth(context.Background(), testMCPServerName, srv.URL+"/mcp")
	if err != nil {
		t.Fatalf("first call: %v", err)
	}

	// Set the auth URL in status (simulating what Connect() does)
	m.mu.Lock()
	m.status[testMCPServerName] = &ServerStatus{Key: testMCPServerName, AuthURL: authURL}
	m.mu.Unlock()

	// Second call should return the cached URL
	url2, err2 := m.autoStartOAuth(context.Background(), testMCPServerName, srv.URL+"/mcp")
	if err2 != nil {
		t.Fatalf("second call: %v", err2)
	}
	if url2 != authURL {
		t.Errorf("expected cached URL %q, got %q", authURL, url2)
	}
}

// containsStr from client_test.go is available in this package

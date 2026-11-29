package api

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/kear07/ghost-server/internal/config"
	"github.com/kear07/ghost-server/internal/mcp"
)

// newMCPTestRouter creates a router with an MCP manager configured with the
// given MCP configs. Used specifically for MCP OAuth handler tests.
func newMCPTestRouter(t *testing.T, mcpConfigs map[string]config.MCPConfig) http.Handler {
	t.Helper()
	hub := NewSSEHub()
mcpMgr := mcp.NewManager(mcpConfigs, t.TempDir())
	t.Cleanup(mcpMgr.CloseAll)

	deps := &Dependencies{
		Store:     newMockStore(),
		Hub:       hub,
		Engine:    &stubEngine{},
		Registry:  &mockRegistry{},
		Config:    &config.Config{},
		Questions: NewQuestionManager(),
		MCP:       mcpMgr,
	}
	return NewRouter(deps)
}

// ---------------------------------------------------------------------------
// GET /mcp/{key}/auth/status
// ---------------------------------------------------------------------------

func TestMCPOAuthStatus_LocalServer(t *testing.T) {
	handler := newMCPTestRouter(t, map[string]config.MCPConfig{
		"local-server": {Command: config.StringOrArray{"echo"}},
	})

	rec := httptest.NewRecorder()
	req := httptest.NewRequest("GET", "/mcp/local-server/auth/status", nil)
	req.Host = testHostAddr
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}

	var status mcp.OAuthStatus
	if err := json.NewDecoder(rec.Body).Decode(&status); err != nil {
		t.Fatalf("decode error: %v", err)
	}
	if status.OAuthSupported {
		t.Error("expected oauth_enabled=false for local server")
	}
	if status.Authenticated {
		t.Error("expected authenticated=false for local server")
	}
}

func TestMCPOAuthStatus_RemoteServer(t *testing.T) {
	handler := newMCPTestRouter(t, map[string]config.MCPConfig{
		"remote-server": {URL: "https://mcp.example.com"},
	})

	rec := httptest.NewRecorder()
	req := httptest.NewRequest("GET", "/mcp/remote-server/auth/status", nil)
	req.Host = testHostAddr
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}

	var status mcp.OAuthStatus
	if err := json.NewDecoder(rec.Body).Decode(&status); err != nil {
		t.Fatalf("decode error: %v", err)
	}
	if !status.OAuthSupported {
		t.Error("expected oauth_enabled=true for remote server without explicit disable")
	}
	if status.Authenticated {
		t.Error("expected authenticated=false (no token stored yet)")
	}
}

func TestMCPOAuthStatus_DisabledOAuth(t *testing.T) {
	handler := newMCPTestRouter(t, map[string]config.MCPConfig{
		"no-oauth": {
			URL:   "https://mcp.example.com",
			OAuth: &config.OAuthConfig{Disabled: true},
		},
	})

	rec := httptest.NewRecorder()
	req := httptest.NewRequest("GET", "/mcp/no-oauth/auth/status", nil)
	req.Host = testHostAddr
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}

	var status mcp.OAuthStatus
	if err := json.NewDecoder(rec.Body).Decode(&status); err != nil {
		t.Fatalf("decode error: %v", err)
	}
	if status.OAuthSupported {
		t.Error("expected oauth_enabled=false when explicitly disabled")
	}
}

func TestMCPOAuthStatus_UnknownServer(t *testing.T) {
	handler := newMCPTestRouter(t, map[string]config.MCPConfig{})

	rec := httptest.NewRecorder()
	req := httptest.NewRequest("GET", "/mcp/nonexistent/auth/status", nil)
	req.Host = testHostAddr
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}

	var status mcp.OAuthStatus
	if err := json.NewDecoder(rec.Body).Decode(&status); err != nil {
		t.Fatalf("decode error: %v", err)
	}
	if status.Authenticated || status.OAuthSupported {
		t.Error("expected unauthenticated and oauth disabled for unknown key")
	}
}

func TestMCPOAuthStatus_MissingKey(t *testing.T) {
	handler := newMCPTestRouter(t, map[string]config.MCPConfig{})

	rec := httptest.NewRecorder()
	// Go 1.22 path routing: /mcp//auth/status with empty key
	req := httptest.NewRequest("GET", "/mcp//auth/status", nil)
	req.Host = testHostAddr
	handler.ServeHTTP(rec, req)

	// Should get 400 (missing key) or 404 (route not matched)
	if rec.Code == http.StatusOK {
		t.Fatalf("expected error for empty key, got 200")
	}
}

// ---------------------------------------------------------------------------
// POST /mcp/{key}/auth/logout
// ---------------------------------------------------------------------------

func TestMCPOAuthLogout_NoTokenStored(t *testing.T) {
	handler := newMCPTestRouter(t, map[string]config.MCPConfig{
		"remote": {URL: "https://mcp.example.com"},
	})

	rec := httptest.NewRecorder()
	req := httptest.NewRequest("POST", "/mcp/remote/auth/logout", nil)
	req.Host = testHostAddr
	handler.ServeHTTP(rec, req)

	// Should succeed even if no token exists (idempotent delete)
	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200 for logout (idempotent), got %d: %s", rec.Code, rec.Body.String())
	}

	var resp map[string]string
	if err := json.NewDecoder(rec.Body).Decode(&resp); err != nil {
		t.Fatalf("decode error: %v", err)
	}
	if resp["status"] != "logged_out" {
		t.Errorf("expected status=logged_out, got %q", resp["status"])
	}
}

func TestMCPOAuthLogout_MissingKey(t *testing.T) {
	handler := newMCPTestRouter(t, map[string]config.MCPConfig{})

	rec := httptest.NewRecorder()
	req := httptest.NewRequest("POST", "/mcp//auth/logout", nil)
	req.Host = testHostAddr
	handler.ServeHTTP(rec, req)

	if rec.Code == http.StatusOK {
		t.Fatalf("expected error for empty key, got 200")
	}
}

// ---------------------------------------------------------------------------
// Route registration sanity checks
// ---------------------------------------------------------------------------

func TestMCPOAuthRoutes_Registered(t *testing.T) {
	handler := newMCPTestRouter(t, map[string]config.MCPConfig{
		"test-server": {URL: "https://mcp.example.com"},
	})

	tests := []struct {
		method string
		path   string
		expect int // expected status code (not 404/405)
	}{
		{"GET", "/mcp/test-server/auth/status", http.StatusOK},
		{"POST", "/mcp/test-server/auth/logout", http.StatusOK},
	}

	for _, tt := range tests {
		t.Run(tt.method+" "+tt.path, func(t *testing.T) {
			rec := httptest.NewRecorder()
			req := httptest.NewRequest(tt.method, tt.path, nil)
			req.Host = testHostAddr
			handler.ServeHTTP(rec, req)

			if rec.Code != tt.expect {
				t.Errorf("expected %d, got %d: %s", tt.expect, rec.Code, rec.Body.String())
			}
		})
	}
}

// ---------------------------------------------------------------------------
// Integration test: full OAuth flow with fake authorization server
// ---------------------------------------------------------------------------

// TestOAuthFullFlowIntegration exercises:
//
//	discovery → client registration → auth URL generation → code exchange → token stored
//
// All against httptest servers that simulate an OAuth 2.0 authorization server.
func TestOAuthFullFlowIntegration(t *testing.T) {
	const fakeClientID = "test-client-id"
	const fakeCode = "authz-code-abc123"
	const fakeAccessToken = "access-token-xyz"
	const fakeRefreshToken = "refresh-token-def"

	// Fake OAuth authorization server
	authServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/.well-known/oauth-authorization-server":
			// RFC 8414 discovery
			w.Header().Set("Content-Type", contentTypeJSON)
			json.NewEncoder(w).Encode(map[string]any{
				"issuer":                 "https://auth.example.com",
				"authorization_endpoint": "https://auth.example.com/authorize",
				"token_endpoint":         fmt.Sprintf("http://%s/token", r.Host),
				"registration_endpoint":  fmt.Sprintf("http://%s/register", r.Host),
				"response_types_supported":            []string{"code"},
				"grant_types_supported":               []string{"authorization_code", "refresh_token"},
				"code_challenge_methods_supported":     []string{"S256"},
				"token_endpoint_auth_methods_supported": []string{"none"},
			})

		case "/register":
			// RFC 7591 dynamic client registration
			w.Header().Set("Content-Type", contentTypeJSON)
			w.WriteHeader(http.StatusCreated)
			json.NewEncoder(w).Encode(map[string]any{
				"client_id":                    fakeClientID,
				"token_endpoint_auth_method":   "none",
			})

		case "/token":
			// Token exchange
			if err := r.ParseForm(); err != nil {
				http.Error(w, "bad form", http.StatusBadRequest)
				return
			}
			grantType := r.FormValue("grant_type")
			switch grantType {
			case "authorization_code":
				if r.FormValue("code") != fakeCode {
					w.Header().Set("Content-Type", contentTypeJSON)
					w.WriteHeader(http.StatusBadRequest)
					json.NewEncoder(w).Encode(map[string]string{
						"error":             "invalid_grant",
						"error_description": "bad code",
					})
					return
				}
				w.Header().Set("Content-Type", contentTypeJSON)
				json.NewEncoder(w).Encode(map[string]any{
					"access_token":  fakeAccessToken,
					"refresh_token": fakeRefreshToken,
					"token_type":    "Bearer",
					"expires_in":    3600,
				})
			case "refresh_token":
				w.Header().Set("Content-Type", contentTypeJSON)
				json.NewEncoder(w).Encode(map[string]any{
					"access_token": "refreshed-access-token",
					"token_type":   "Bearer",
					"expires_in":   3600,
				})
			default:
				http.Error(w, "unsupported grant type", http.StatusBadRequest)
			}

		default:
			http.NotFound(w, r)
		}
	}))
	defer authServer.Close()

	// Set up OAuthProvider pointing at our fake auth server
	storeDir := t.TempDir()
	store := mcp.NewOAuthStore(storeDir)
	provider := mcp.NewOAuthProvider("integration-test", authServer.URL, store)

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	// 1. Discovery
	meta, err := provider.Discover(ctx, nil)
	if err != nil {
		t.Fatalf("Discover failed: %v", err)
	}
	if meta.Issuer != "https://auth.example.com" {
		t.Errorf("expected issuer https://auth.example.com, got %s", meta.Issuer)
	}
	if meta.RegistrationEndpoint == "" {
		t.Fatal("expected registration endpoint in discovery")
	}

	// 2. Client Registration
	callbackURL := "http://localhost:12345/callback"
	client, err := provider.RegisterClient(ctx, callbackURL)
	if err != nil {
		t.Fatalf("RegisterClient failed: %v", err)
	}
	if client.ClientID != fakeClientID {
		t.Errorf("expected client_id %q, got %q", fakeClientID, client.ClientID)
	}

	// 3. Generate Auth URL
	authURL, state, err := provider.GenerateAuthURL(ctx, callbackURL)
	if err != nil {
		t.Fatalf("GenerateAuthURL failed: %v", err)
	}
	if authURL == "" {
		t.Fatal("expected non-empty auth URL")
	}
	if state == "" {
		t.Fatal("expected non-empty state")
	}

	// 4. Exchange Code
	token, err := provider.ExchangeCode(ctx, fakeCode, callbackURL)
	if err != nil {
		t.Fatalf("ExchangeCode failed: %v", err)
	}
	if token.AccessToken != fakeAccessToken {
		t.Errorf("expected access_token %q, got %q", fakeAccessToken, token.AccessToken)
	}
	if token.RefreshToken != fakeRefreshToken {
		t.Errorf("expected refresh_token %q, got %q", fakeRefreshToken, token.RefreshToken)
	}

	// 5. Verify token is stored and provider reports authenticated
	status := provider.Status()
	if !status.Authenticated {
		t.Error("expected authenticated=true after code exchange")
	}
	if status.NeedsRefresh {
		t.Error("expected needs_refresh=false for a freshly obtained token")
	}

	// 6. GetAccessToken should return the stored token
	accessToken, err := provider.GetAccessToken()
	if err != nil {
		t.Fatalf("GetAccessToken failed: %v", err)
	}
	if accessToken != fakeAccessToken {
		t.Errorf("expected %q, got %q", fakeAccessToken, accessToken)
	}

	// 7. Refresh token
	refreshed, err := provider.RefreshAccessToken(fakeRefreshToken)
	if err != nil {
		t.Fatalf("RefreshAccessToken failed: %v", err)
	}
	if refreshed.AccessToken != "refreshed-access-token" {
		t.Errorf("expected refreshed-access-token, got %q", refreshed.AccessToken)
	}
	// Refresh token should be preserved (server didn't return a new one)
	if refreshed.RefreshToken != fakeRefreshToken {
		t.Errorf("expected refresh token to be preserved, got %q", refreshed.RefreshToken)
	}

	// 8. Exchange with bad code should fail
	_, err = provider.ExchangeCode(ctx, "wrong-code", callbackURL)
	if err == nil {
		t.Error("expected error for invalid code, got nil")
	}
}

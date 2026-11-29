package mcp

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"
)


const (
	testCallbackURL = "http://localhost:9999/callback"
	testClientSecretBasic = "client_secret_basic"
	testClientSecretPost = "client_secret_post"
	testExampleMCPURL = "https://example.com/mcp"
	testExampleURL = "https://example.com"
	testMCPExampleURL = "https://mcp.example.com"
	testOAuthAuthorizePath = "/authorize"
	testOAuthRegisterPath = "/oauth/register"
	testOAuthTokenPath = "/oauth/token" //nolint:gosec // test constant
	testReadWriteScope = "read write"
	testWellKnownOAuth = "/.well-known/oauth-authorization-server"
	testWellKnownProtectedResource = "/.well-known/oauth-protected-resource"
	testBearerScheme = "Bearer"
	testChallengedURL = "https://challenged.example.com"
)
// ── helpers ──────────────────────────────────────────────────────────────────

func newTestStore(t *testing.T) *OAuthStore {
	t.Helper()
	dir := t.TempDir()
	return NewOAuthStore(dir)
}

func newTestProvider(t *testing.T, serverURL string) *OAuthProvider {
	t.Helper()
	store := newTestStore(t)
	return NewOAuthProvider("test-server", serverURL, store)
}

func metadataHandler(meta OAuthServerMetadata) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(meta) //nolint:errcheck
	}
}

func notFoundHandler(w http.ResponseWriter, r *http.Request) {
	http.Error(w, `{"error":"not found"}`, http.StatusNotFound)
}

// ── Discover ─────────────────────────────────────────────────────────────────

func TestDiscover_RootSuccess(t *testing.T) {
	want := OAuthServerMetadata{
		Issuer:                "https://accounts.google.com",
		AuthorizationEndpoint: "https://accounts.google.com/o/oauth2/v2/auth",
		TokenEndpoint:         "https://oauth2.googleapis.com/token",
	}

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == testWellKnownOAuth {
			// Use the test server's own host for registration endpoint
			meta := want
			meta.RegistrationEndpoint = "http://" + r.Host + testOAuthRegisterPath
			metadataHandler(meta)(w, r)
			return
		}
		notFoundHandler(w, r)
	}))
	defer srv.Close()

	p := newTestProvider(t, srv.URL+"/mcp")
	meta, err := p.Discover(context.Background(), nil)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if meta.Issuer != want.Issuer {
		t.Errorf("issuer: got %q, want %q", meta.Issuer, want.Issuer)
	}
	if meta.TokenEndpoint != want.TokenEndpoint {
		t.Errorf("token_endpoint: got %q, want %q", meta.TokenEndpoint, want.TokenEndpoint)
	}
}

func TestDiscover_CacheHit(t *testing.T) {
	calls := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		metadataHandler(OAuthServerMetadata{Issuer: testExampleURL})(w, r)
	}))
	defer srv.Close()

	p := newTestProvider(t, srv.URL+"/mcp")
	if _, err := p.Discover(context.Background(), nil); err != nil {
		t.Fatalf("first call: %v", err)
	}
	if _, err := p.Discover(context.Background(), nil); err != nil {
		t.Fatalf("second call: %v", err)
	}
	if calls != 1 {
		t.Errorf("expected 1 HTTP call (cache hit), got %d", calls)
	}
}

func TestDiscover_PathPrefixFallback(t *testing.T) {
	want := OAuthServerMetadata{Issuer: "https://fallback.example.com"}

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case testWellKnownOAuth:
			// root returns 404 → trigger fallback
			http.Error(w, `{"error":"not found"}`, http.StatusNotFound)
		case "/shadow-mcp-drive/.well-known/oauth-authorization-server":
			metadataHandler(want)(w, r)
		default:
			http.Error(w, "unexpected path: "+r.URL.Path, http.StatusNotFound)
		}
	}))
	defer srv.Close()

	// server URL has the Kong prefix path
	p := newTestProvider(t, srv.URL+"/shadow-mcp-drive/mcp")
	meta, err := p.Discover(context.Background(), nil)
	if err != nil {
		t.Fatalf("fallback discovery failed: %v", err)
	}
	if meta.Issuer != want.Issuer {
		t.Errorf("issuer: got %q, want %q", meta.Issuer, want.Issuer)
	}
}

func TestDiscover_RootAndFallbackBothFail(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, `{"error":"not found"}`, http.StatusNotFound)
	}))
	defer srv.Close()

	p := newTestProvider(t, srv.URL+"/shadow-mcp-drive/mcp")
	_, err := p.Discover(context.Background(), nil)
	if err == nil {
		t.Fatal("expected error when both root and fallback return 404")
	}
}

func TestDiscover_RootNon404Error(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "internal error", http.StatusInternalServerError)
	}))
	defer srv.Close()

	// Even with a path, non-404 errors should not trigger fallback
	p := newTestProvider(t, srv.URL+"/some-prefix/mcp")
	_, err := p.Discover(context.Background(), nil)
	if err == nil {
		t.Fatal("expected error for 500 response")
	}
}

func TestDiscover_InvalidURL(t *testing.T) {
	p := newTestProvider(t, "://invalid-url")
	_, err := p.Discover(context.Background(), nil)
	if err == nil {
		t.Fatal("expected error for invalid server URL")
	}
}

// ── PRM-guided AS Discovery ──────────────────────────────────────────────────

func TestDiscover_PRMGuidedDiscovery_OIDCOnIssuer(t *testing.T) {
	// Simulates Keycloak-style setup: PRM points to an AS at /auth/realms/mcp,
	// which is unreachable via root or path-prefix discovery on the server host.
	// Keycloak provides a registration_endpoint (DCR), so PRM-guided metadata
	// should be cached directly.
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/auth/realms/mcp/.well-known/openid-configuration":
			metadataHandler(OAuthServerMetadata{
				Issuer:                "http://" + r.Host + "/auth/realms/mcp",
				AuthorizationEndpoint: "http://" + r.Host + "/auth/realms/mcp/protocol/openid-connect/auth",
				TokenEndpoint:         "http://" + r.Host + "/auth/realms/mcp/protocol/openid-connect/token",
				RegistrationEndpoint:  "http://" + r.Host + "/auth/realms/mcp/clients-registrations/openid-connect",
			})(w, r)
		default:
			notFoundHandler(w, r)
		}
	}))
	defer srv.Close()

	p := newTestProvider(t, srv.URL+"/mcp-wallet-banking")

	prm := &ProtectedResourceMetadata{
		Resource:             srv.URL + "/mcp-wallet-banking",
		AuthorizationServers: []string{srv.URL + "/auth/realms/mcp"},
		ScopesSupported:      []string{"openid"},
	}

	meta, err := p.Discover(context.Background(), prm)
	if err != nil {
		t.Fatalf("PRM-guided discovery failed: %v", err)
	}
	if meta.Issuer != srv.URL+"/auth/realms/mcp" {
		t.Errorf("issuer = %q, want %q", meta.Issuer, srv.URL+"/auth/realms/mcp")
	}
}

func TestDiscover_PRMGuidedDiscovery_FallsBackToServerURL(t *testing.T) {
	// PRM points to an AS that doesn't have .well-known — falls back to server URL discovery.
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case testWellKnownOAuth:
			metadataHandler(OAuthServerMetadata{
				Issuer:                "http://" + r.Host,
				AuthorizationEndpoint: "http://" + r.Host + testOAuthAuthorizePath,
				TokenEndpoint:         "http://" + r.Host + "/token",
			})(w, r)
		default:
			notFoundHandler(w, r)
		}
	}))
	defer srv.Close()

	p := newTestProvider(t, srv.URL+"/mcp")

	prm := &ProtectedResourceMetadata{
		AuthorizationServers: []string{srv.URL + "/dead-issuer"},
	}

	meta, err := p.Discover(context.Background(), prm)
	if err != nil {
		t.Fatalf("fallback discovery failed: %v", err)
	}
	if meta.Issuer != "http://"+srv.Listener.Addr().String() {
		t.Errorf("issuer = %q, want root discovery result", meta.Issuer)
	}
}

func TestDiscover_PRMGuidedDiscovery_NoDCR_FallsBackToServerProxy(t *testing.T) {
	// Simulates mcp-gmail: PRM points to accounts.google.com (which has
	// OIDC metadata but NO registration_endpoint), and the MCP server itself
	// exposes a proxy AS at its path-prefix with DCR support. Without this fallback,
	// the code would cache Google's metadata (no DCR) and RegisterClient would fail.
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/oauth-provider/.well-known/openid-configuration":
			// External AS (like Google) — has auth/token but NO registration_endpoint.
			metadataHandler(OAuthServerMetadata{
				Issuer:                "http://" + r.Host + "/oauth-provider",
				AuthorizationEndpoint: "http://" + r.Host + "/oauth-provider/authorize",
				TokenEndpoint:         "http://" + r.Host + "/oauth-provider/token",
				// No RegistrationEndpoint — deliberately omitted.
			})(w, r)
		case "/shadow-mcp-gmail/.well-known/oauth-authorization-server":
			// MCP server's own proxy AS — has authorization, token AND registration.
			metadataHandler(OAuthServerMetadata{
				Issuer:                "http://" + r.Host + "/oauth-provider",
				AuthorizationEndpoint: "http://" + r.Host + "/shadow-mcp-gmail/oauth/authorize",
				TokenEndpoint:         "http://" + r.Host + "/shadow-mcp-gmail/oauth/token",
				RegistrationEndpoint:  "http://" + r.Host + "/shadow-mcp-gmail/oauth/register",
			})(w, r)
		default:
			notFoundHandler(w, r)
		}
	}))
	defer srv.Close()

	p := newTestProvider(t, srv.URL+"/shadow-mcp-gmail/mcp")

	prm := &ProtectedResourceMetadata{
		Resource:             srv.URL + "/shadow-mcp-gmail",
		AuthorizationServers: []string{srv.URL + "/oauth-provider"},
		ScopesSupported:      []string{"openid", "email"},
	}

	meta, err := p.Discover(context.Background(), prm)
	if err != nil {
		t.Fatalf("discovery failed: %v", err)
	}
	// Must have picked up the server-proxy metadata (with DCR), not Google's.
	if meta.RegistrationEndpoint == "" {
		t.Fatal("expected registration_endpoint from server proxy, got empty")
	}
	if !strings.Contains(meta.RegistrationEndpoint, "/shadow-mcp-gmail/oauth/register") {
		t.Errorf("registration_endpoint = %q, want server proxy endpoint", meta.RegistrationEndpoint)
	}
}

func TestDiscover_PRMGuidedDiscovery_NoDCR_WithPreRegisteredClient_CachesPRM(t *testing.T) {
	// When a pre-registered clientId is configured, PRM-guided metadata should be
	// cached even without registration_endpoint (DCR is not needed).
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/oauth-provider/.well-known/openid-configuration":
			metadataHandler(OAuthServerMetadata{
				Issuer:                "http://" + r.Host + "/oauth-provider",
				AuthorizationEndpoint: "http://" + r.Host + "/oauth-provider/authorize",
				TokenEndpoint:         "http://" + r.Host + "/oauth-provider/token",
			})(w, r)
		default:
			notFoundHandler(w, r)
		}
	}))
	defer srv.Close()

	p := newTestProvider(t, srv.URL+"/mcp")
	p.SetPreRegisteredClient("my-client-id", "my-secret")

	prm := &ProtectedResourceMetadata{
		AuthorizationServers: []string{srv.URL + "/oauth-provider"},
	}

	meta, err := p.Discover(context.Background(), prm)
	if err != nil {
		t.Fatalf("discovery failed: %v", err)
	}
	// Should use PRM-discovered metadata directly (pre-registered client skips DCR).
	if meta.Issuer != srv.URL+"/oauth-provider" {
		t.Errorf("issuer = %q, want PRM-guided issuer", meta.Issuer)
	}
}

func TestDiscover_NilPRM_BehavesAsDefault(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case testWellKnownOAuth:
			metadataHandler(OAuthServerMetadata{
				Issuer:                "http://" + r.Host,
				AuthorizationEndpoint: "http://" + r.Host + testOAuthAuthorizePath,
				TokenEndpoint:         "http://" + r.Host + "/token",
			})(w, r)
		default:
			notFoundHandler(w, r)
		}
	}))
	defer srv.Close()

	p := newTestProvider(t, srv.URL+"/mcp")

	meta, err := p.Discover(context.Background(), nil)
	if err != nil {
		t.Fatalf("nil PRM discovery failed: %v", err)
	}
	if meta.Issuer != "http://"+srv.Listener.Addr().String() {
		t.Errorf("issuer = %q, want root discovery result", meta.Issuer)
	}
}

func TestDiscover_PRMGuidedDiscovery_SSRFBlocked(t *testing.T) {
	// PRM points to an untrusted host — should skip PRM-guided discovery
	// and fall through to server URL-based discovery.
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case testWellKnownOAuth:
			metadataHandler(OAuthServerMetadata{
				Issuer:                "http://" + r.Host,
				AuthorizationEndpoint: "http://" + r.Host + testOAuthAuthorizePath,
				TokenEndpoint:         "http://" + r.Host + "/token",
			})(w, r)
		default:
			notFoundHandler(w, r)
		}
	}))
	defer srv.Close()

	p := newTestProvider(t, srv.URL+"/mcp")

	prm := &ProtectedResourceMetadata{
		AuthorizationServers: []string{"https://evil-internal-host.example.com/auth"},
	}

	// Should NOT call evil-internal-host; should fall back to server URL discovery.
	meta, err := p.Discover(context.Background(), prm)
	if err != nil {
		t.Fatalf("expected fallback to server URL, got error: %v", err)
	}
	if meta.Issuer != "http://"+srv.Listener.Addr().String() {
		t.Errorf("issuer = %q, want server URL result (SSRF should have been blocked)", meta.Issuer)
	}
}

func TestDiscover_PRMGuidedDiscovery_SubdomainAllowed(t *testing.T) {
	// PRM points to a subdomain of the server host — should be accepted.
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/auth/realms/mcp/.well-known/openid-configuration":
			metadataHandler(OAuthServerMetadata{
				Issuer:                "http://" + r.Host + "/auth/realms/mcp",
				AuthorizationEndpoint: "http://" + r.Host + "/auth/realms/mcp/authorize",
				TokenEndpoint:         "http://" + r.Host + "/auth/realms/mcp/token",
				RegistrationEndpoint:  "http://" + r.Host + "/auth/realms/mcp/register",
			})(w, r)
		default:
			notFoundHandler(w, r)
		}
	}))
	defer srv.Close()

	p := newTestProvider(t, srv.URL+"/mcp-wallet-banking")

	// Same host (which is always trusted) — should succeed.
	prm := &ProtectedResourceMetadata{
		AuthorizationServers: []string{srv.URL + "/auth/realms/mcp"},
	}

	meta, err := p.Discover(context.Background(), prm)
	if err != nil {
		t.Fatalf("same-host PRM-guided discovery failed: %v", err)
	}
	if meta.Issuer != srv.URL+"/auth/realms/mcp" {
		t.Errorf("issuer = %q, want %q", meta.Issuer, srv.URL+"/auth/realms/mcp")
	}
}

// ── RegisterClient ────────────────────────────────────────────────────────────

func TestRegisterClient_Success(t *testing.T) {
	wantClientID := "test-client-id"
	wantSecret := "test-secret"

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case testWellKnownOAuth:
			metadataHandler(OAuthServerMetadata{
				Issuer:               testExampleURL,
				RegistrationEndpoint: "http://" + r.Host + testOAuthRegisterPath,
				TokenEndpointAuthMethodsSupported: []string{testClientSecretPost, "none"},
			})(w, r)
		case testOAuthRegisterPath:
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(OAuthClientRegistration{ //nolint:errcheck
				ClientID:                wantClientID,
				ClientSecret:            wantSecret,
				TokenEndpointAuthMethod: testClientSecretPost,
			})
		default:
			notFoundHandler(w, r)
		}
	}))
	defer srv.Close()

	p := newTestProvider(t, srv.URL+"/mcp")
	client, err := p.RegisterClient(context.Background(), testCallbackURL)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if client.ClientID != wantClientID {
		t.Errorf("client_id: got %q, want %q", client.ClientID, wantClientID)
	}
	if client.ClientSecret != wantSecret {
		t.Errorf("client_secret: got %q, want %q", client.ClientSecret, wantSecret)
	}
	if client.TokenEndpointAuthMethod != testClientSecretPost {
		t.Errorf("auth_method: got %q, want client_secret_post", client.TokenEndpointAuthMethod)
	}
}

func TestRegisterClient_CacheHit_SameRedirectURI(t *testing.T) {
	calls := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case testWellKnownOAuth:
			metadataHandler(OAuthServerMetadata{
				Issuer:               testExampleURL,
				RegistrationEndpoint: "http://" + r.Host + testOAuthRegisterPath,
			})(w, r)
		case testOAuthRegisterPath:
			calls++
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(OAuthClientRegistration{ClientID: "cached-id"}) //nolint:errcheck
		default:
			notFoundHandler(w, r)
		}
	}))
	defer srv.Close()

	p := newTestProvider(t, srv.URL+"/mcp")
	callbackURL := testCallbackURL
	if _, err := p.RegisterClient(context.Background(), callbackURL); err != nil {
		t.Fatalf("first call: %v", err)
	}
	if _, err := p.RegisterClient(context.Background(), callbackURL); err != nil {
		t.Fatalf("second call: %v", err)
	}
	if calls != 1 {
		t.Errorf("expected 1 registration call (cache hit), got %d", calls)
	}
}

func TestRegisterClient_ReregistersOnRedirectURIChange(t *testing.T) {
	calls := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case testWellKnownOAuth:
			metadataHandler(OAuthServerMetadata{
				Issuer:               testExampleURL,
				RegistrationEndpoint: "http://" + r.Host + testOAuthRegisterPath,
			})(w, r)
		case testOAuthRegisterPath:
			calls++
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(OAuthClientRegistration{ClientID: fmt.Sprintf("client-%d", calls)}) //nolint:errcheck
		default:
			notFoundHandler(w, r)
		}
	}))
	defer srv.Close()

	p := newTestProvider(t, srv.URL+"/mcp")
	if _, err := p.RegisterClient(context.Background(), "http://localhost:9001/callback"); err != nil {
		t.Fatalf("first call: %v", err)
	}
	// Different port → re-register
	if _, err := p.RegisterClient(context.Background(), "http://localhost:9002/callback"); err != nil {
		t.Fatalf("second call: %v", err)
	}
	if calls != 2 {
		t.Errorf("expected 2 registration calls (redirect_uri changed), got %d", calls)
	}
}

func TestRegisterClient_NoRegistrationEndpoint(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		metadataHandler(OAuthServerMetadata{
			Issuer: testExampleURL,
			// RegistrationEndpoint intentionally empty
		})(w, r)
	}))
	defer srv.Close()

	p := newTestProvider(t, srv.URL+"/mcp")
	_, err := p.RegisterClient(context.Background(), testCallbackURL)
	if err == nil {
		t.Fatal("expected error when no registration endpoint")
	}
}

// ── ExchangeCode ─────────────────────────────────────────────────────────────

func TestExchangeCode_SendsClientSecret(t *testing.T) {
	var capturedBody string

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case testWellKnownOAuth:
			metadataHandler(OAuthServerMetadata{
				Issuer:        testExampleURL,
				TokenEndpoint: "http://" + r.Host + testOAuthTokenPath,
			})(w, r)
		case testOAuthTokenPath:
			r.ParseForm() //nolint:errcheck
			capturedBody = r.Form.Encode()
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(OAuthTokenResponse{ //nolint:errcheck
				AccessToken:  "access-123",
				RefreshToken: "refresh-456",
				TokenType:    testBearerScheme,
				ExpiresIn:    3600,
			})
		default:
			notFoundHandler(w, r)
		}
	}))
	defer srv.Close()

	store := newTestStore(t)
	p := NewOAuthProvider("test", srv.URL+"/mcp", store)

	// Pre-populate client with secret
	store.SetClient("test", &OAuthClientRegistration{ //nolint:errcheck
		ClientID:                "client-id",
		ClientSecret:            "client-secret",
		TokenEndpointAuthMethod: testClientSecretPost,
		RedirectURI:             testCallbackURL,
	})
	store.SetCodeVerifier("test", "verifier123") //nolint:errcheck

	_, err := p.ExchangeCode(context.Background(), "auth-code", testCallbackURL)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !contains(capturedBody, "client_secret=client-secret") {
		t.Errorf("expected client_secret in token request body, got: %s", capturedBody)
	}
	if !contains(capturedBody, "code_verifier=verifier123") {
		t.Errorf("expected code_verifier in token request body, got: %s", capturedBody)
	}
}

func TestExchangeCode_PublicClientOmitsSecret(t *testing.T) {
	var capturedBody string

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case testWellKnownOAuth:
			metadataHandler(OAuthServerMetadata{
				Issuer:        testExampleURL,
				TokenEndpoint: "http://" + r.Host + testOAuthTokenPath,
			})(w, r)
		case testOAuthTokenPath:
			r.ParseForm() //nolint:errcheck
			capturedBody = r.Form.Encode()
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(OAuthTokenResponse{AccessToken: "tok", TokenType: testBearerScheme, ExpiresIn: 3600}) //nolint:errcheck,gosec // test fixture
		default:
			notFoundHandler(w, r)
		}
	}))
	defer srv.Close()

	store := newTestStore(t)
	p := NewOAuthProvider("test", srv.URL+"/mcp", store)

	store.SetClient("test", &OAuthClientRegistration{ //nolint:errcheck
		ClientID:                "public-client",
		TokenEndpointAuthMethod: "none", // public client — no secret
		RedirectURI:             testCallbackURL,
	})
	store.SetCodeVerifier("test", "verifier123") //nolint:errcheck

	if _, err := p.ExchangeCode(context.Background(), "auth-code", testCallbackURL); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if contains(capturedBody, "client_secret") {
		t.Errorf("public client should NOT send client_secret, got: %s", capturedBody)
	}
}

func TestExchangeCode_NoClient_ReturnsError(t *testing.T) {
	p := newTestProvider(t, testExampleMCPURL)
	_, err := p.ExchangeCode(context.Background(), "code", "http://localhost/cb")
	if err == nil {
		t.Fatal("expected error when no client registered")
	}
}

func TestExchangeCode_NoVerifier_ReturnsError(t *testing.T) {
	store := newTestStore(t)
	p := NewOAuthProvider("test", testExampleMCPURL, store)
	store.SetClient("test", &OAuthClientRegistration{ClientID: "id"}) //nolint:errcheck
	// no code verifier set

	_, err := p.ExchangeCode(context.Background(), "code", "http://localhost/cb")
	if err == nil {
		t.Fatal("expected error when no code verifier")
	}
}

// ── RefreshAccessToken ────────────────────────────────────────────────────────

func TestRefreshAccessToken_KeepsOldRefreshTokenWhenServerOmitsIt(t *testing.T) {
	originalRefresh := "original-refresh-token"

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case testWellKnownOAuth:
			metadataHandler(OAuthServerMetadata{
				Issuer:        testExampleURL,
				TokenEndpoint: "http://" + r.Host + testOAuthTokenPath,
			})(w, r)
		case testOAuthTokenPath:
			w.Header().Set("Content-Type", "application/json")
			// Server does not return a new refresh_token
			json.NewEncoder(w).Encode(OAuthTokenResponse{AccessToken: "new-access", TokenType: testBearerScheme, ExpiresIn: 3600}) //nolint:errcheck,gosec // test fixture
		default:
			notFoundHandler(w, r)
		}
	}))
	defer srv.Close()

	store := newTestStore(t)
	p := NewOAuthProvider("test", srv.URL+"/mcp", store)
	store.SetClient("test", &OAuthClientRegistration{ //nolint:errcheck
		ClientID:                "client-id",
		ClientSecret:            "secret",
		TokenEndpointAuthMethod: testClientSecretPost,
	})

	token, err := p.RefreshAccessToken(originalRefresh)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if token.RefreshToken != originalRefresh {
		t.Errorf("expected original refresh token to be preserved, got %q", token.RefreshToken)
	}
	if token.AccessToken != "new-access" {
		t.Errorf("expected new access token, got %q", token.AccessToken)
	}
}

func TestRefreshAccessToken_NoClient_ReturnsError(t *testing.T) {
	p := newTestProvider(t, testExampleMCPURL)
	_, err := p.RefreshAccessToken("some-refresh-token")
	if err == nil {
		t.Fatal("expected error when no client registered")
	}
}

// ── GetAccessToken / NeedsAuth ────────────────────────────────────────────────

func TestGetAccessToken_ValidToken(t *testing.T) {
	store := newTestStore(t)
	p := NewOAuthProvider("test", testExampleMCPURL, store)

	store.SetToken("test", &OAuthToken{ //nolint:errcheck
		AccessToken: "valid-token",
		ExpiresAt:   time.Now().Add(time.Hour).Unix(),
	})

	tok, err := p.GetAccessToken()
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if tok != "valid-token" {
		t.Errorf("got %q, want valid-token", tok)
	}
}

func TestGetAccessToken_NoToken_ReturnsError(t *testing.T) {
	p := newTestProvider(t, testExampleMCPURL)
	_, err := p.GetAccessToken()
	if err == nil {
		t.Fatal("expected error when no token")
	}
}

func TestNeedsAuth_NoToken(t *testing.T) {
	p := newTestProvider(t, testExampleMCPURL)
	if !p.NeedsAuth() {
		t.Error("expected NeedsAuth=true when no token stored")
	}
}

func TestNeedsAuth_ValidToken(t *testing.T) {
	store := newTestStore(t)
	p := NewOAuthProvider("test", testExampleMCPURL, store)
	store.SetToken("test", &OAuthToken{ //nolint:errcheck
		AccessToken:  "tok",
		RefreshToken: "ref",
		ExpiresAt:    time.Now().Add(time.Hour).Unix(),
	})
	if p.NeedsAuth() {
		t.Error("expected NeedsAuth=false for valid token with refresh")
	}
}

func TestNeedsAuth_ExpiredTokenNoRefresh(t *testing.T) {
	store := newTestStore(t)
	p := NewOAuthProvider("test", testExampleMCPURL, store)
	store.SetToken("test", &OAuthToken{ //nolint:errcheck
		AccessToken: "tok",
		ExpiresAt:   time.Now().Add(-time.Hour).Unix(), // expired
		// no RefreshToken
	})
	if !p.NeedsAuth() {
		t.Error("expected NeedsAuth=true for expired token with no refresh token")
	}
}

// ── Status ────────────────────────────────────────────────────────────────────

func TestStatus_NoToken(t *testing.T) {
	p := newTestProvider(t, testExampleMCPURL)
	s := p.Status()
	if s.Authenticated {
		t.Error("expected Authenticated=false when no token")
	}
}

func TestStatus_ValidToken(t *testing.T) {
	store := newTestStore(t)
	p := NewOAuthProvider("test", testExampleMCPURL, store)
	store.SetToken("test", &OAuthToken{ //nolint:errcheck
		AccessToken: "tok",
		ExpiresAt:   time.Now().Add(time.Hour).Unix(),
	})
	s := p.Status()
	if !s.Authenticated {
		t.Error("expected Authenticated=true for valid token")
	}
}

// ── generatePKCE ──────────────────────────────────────────────────────────────

func TestGeneratePKCE_UniqueAndValid(t *testing.T) {
	v1, c1, err := generatePKCE()
	if err != nil {
		t.Fatalf("generatePKCE error: %v", err)
	}
	v2, c2, err := generatePKCE()
	if err != nil {
		t.Fatalf("generatePKCE error: %v", err)
	}
	if v1 == v2 {
		t.Error("expected unique verifiers")
	}
	if c1 == c2 {
		t.Error("expected unique challenges")
	}
	if len(v1) < 40 {
		t.Errorf("verifier too short: %q", v1)
	}
	_ = c1
	_ = c2
}

// ── OAuthStore persistence ────────────────────────────────────────────────────

func TestOAuthStore_PersistsAndLoads(t *testing.T) {
	dir := t.TempDir()

	s1 := NewOAuthStore(dir)
	s1.SetToken("key1", &OAuthToken{AccessToken: "tok", RefreshToken: "ref"}) //nolint:errcheck

	// Load from same dir
	s2 := NewOAuthStore(dir)
	tok := s2.GetToken("key1")
	if tok == nil {
		t.Fatal("expected token to be loaded from disk")
	}
	if tok.AccessToken != "tok" {
		t.Errorf("access_token: got %q, want tok", tok.AccessToken)
	}
}

func TestOAuthStore_Delete(t *testing.T) {
	dir := t.TempDir()
	store := NewOAuthStore(dir)

	store.SetToken("key", &OAuthToken{AccessToken: "tok"}) //nolint:errcheck
	store.Delete("key")                                    //nolint:errcheck

	if tok := store.GetToken("key"); tok != nil {
		t.Error("expected token to be deleted")
	}
}

func TestOAuthStore_CodeVerifierLifecycle(t *testing.T) {
	dir := t.TempDir()
	store := NewOAuthStore(dir)

	store.SetCodeVerifier("k", "verifier123") //nolint:errcheck
	if v := store.GetCodeVerifier("k"); v != "verifier123" {
		t.Errorf("got %q, want verifier123", v)
	}
	store.ClearCodeVerifier("k")
	if v := store.GetCodeVerifier("k"); v != "" {
		t.Errorf("expected empty after clear, got %q", v)
	}
}

func TestOAuthStore_StateLifecycle(t *testing.T) {
	dir := t.TempDir()
	store := NewOAuthStore(dir)

	store.SetState("k", "state-abc") //nolint:errcheck
	if s := store.GetState("k"); s != "state-abc" {
		t.Errorf("got %q, want state-abc", s)
	}
	store.ClearState("k")
	if s := store.GetState("k"); s != "" {
		t.Errorf("expected empty after clear, got %q", s)
	}
}

// ── helpers ───────────────────────────────────────────────────────────────────

func containsSubstr(s, substr string) bool {
	return len(s) >= len(substr) && (s == substr || len(s) > 0 && findSubstr(s, substr))
}

func findSubstr(s, sub string) bool {
	for i := 0; i <= len(s)-len(sub); i++ {
		if s[i:i+len(sub)] == sub {
			return true
		}
	}
	return false
}

func contains(s, substr string) bool {
	return containsSubstr(s, substr)
}

// ── ForceRefresh ──────────────────────────────────────────────────────────────

func TestForceRefresh_NoToken_ReturnsError(t *testing.T) {
	p := newTestProvider(t, testExampleMCPURL)
	_, err := p.ForceRefresh()
	if err == nil {
		t.Fatal("expected error when no token")
	}
}

func TestForceRefresh_NoRefreshToken_ReturnsError(t *testing.T) {
	store := newTestStore(t)
	p := NewOAuthProvider("test", testExampleMCPURL, store)
	store.SetToken("test", &OAuthToken{AccessToken: "tok"}) //nolint:errcheck
	_, err := p.ForceRefresh()
	if err == nil {
		t.Fatal("expected error when no refresh token")
	}
}

func TestForceRefresh_Success(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case testWellKnownOAuth:
			metadataHandler(OAuthServerMetadata{
				Issuer:        testExampleURL,
				TokenEndpoint: "http://" + r.Host + testOAuthTokenPath,
			})(w, r)
		case testOAuthTokenPath:
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(OAuthTokenResponse{ //nolint:errcheck
				AccessToken: "new-access",
				TokenType:   testBearerScheme,
				ExpiresIn:   3600,
			})
		default:
			notFoundHandler(w, r)
		}
	}))
	defer srv.Close()

	store := newTestStore(t)
	p := NewOAuthProvider("test", srv.URL+"/mcp", store)
	store.SetClient("test", &OAuthClientRegistration{ //nolint:errcheck
		ClientID:                "cid",
		ClientSecret:            "secret",
		TokenEndpointAuthMethod: testClientSecretPost,
	})
	store.SetToken("test", &OAuthToken{AccessToken: "old", RefreshToken: "refresh-tok"}) //nolint:errcheck

	tok, err := p.ForceRefresh()
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if tok != "new-access" {
		t.Errorf("got %q, want new-access", tok)
	}
}

// ── GetAccessToken: expired + refresh path ────────────────────────────────────

func TestGetAccessToken_ExpiredWithRefreshToken_Refreshes(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case testWellKnownOAuth:
			metadataHandler(OAuthServerMetadata{
				Issuer:        testExampleURL,
				TokenEndpoint: "http://" + r.Host + testOAuthTokenPath,
			})(w, r)
		case testOAuthTokenPath:
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(OAuthTokenResponse{ //nolint:errcheck
				AccessToken: "refreshed-token",
				TokenType:   testBearerScheme,
				ExpiresIn:   3600,
			})
		default:
			notFoundHandler(w, r)
		}
	}))
	defer srv.Close()

	store := newTestStore(t)
	p := NewOAuthProvider("test", srv.URL+"/mcp", store)
	store.SetClient("test", &OAuthClientRegistration{ //nolint:errcheck
		ClientID:                "cid",
		ClientSecret:            "secret",
		TokenEndpointAuthMethod: testClientSecretPost,
	})
	// Expired token with refresh token
	store.SetToken("test", &OAuthToken{ //nolint:errcheck
		AccessToken:  "old-token",
		RefreshToken: "refresh-tok",
		ExpiresAt:    time.Now().Add(-time.Hour).Unix(),
	})

	tok, err := p.GetAccessToken()
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if tok != "refreshed-token" {
		t.Errorf("got %q, want refreshed-token", tok)
	}
}

func TestGetAccessToken_ExpiredNoRefreshToken_ReturnsError(t *testing.T) {
	store := newTestStore(t)
	p := NewOAuthProvider("test", testExampleMCPURL, store)
	store.SetToken("test", &OAuthToken{ //nolint:errcheck
		AccessToken: "old-token",
		ExpiresAt:   time.Now().Add(-time.Hour).Unix(),
		// no RefreshToken
	})

	_, err := p.GetAccessToken()
	if err == nil {
		t.Fatal("expected error for expired token with no refresh token")
	}
}

// ── doTokenRequest: error paths ───────────────────────────────────────────────

func TestDoTokenRequest_ServerReturnsOAuthError(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case testWellKnownOAuth:
			metadataHandler(OAuthServerMetadata{
				Issuer:        testExampleURL,
				TokenEndpoint: "http://" + r.Host + testOAuthTokenPath,
			})(w, r)
		case testOAuthTokenPath:
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(OAuthTokenResponse{ //nolint:errcheck
				Error:     "invalid_grant",
				ErrorDesc: "Token has been revoked",
			})
		default:
			notFoundHandler(w, r)
		}
	}))
	defer srv.Close()

	store := newTestStore(t)
	p := NewOAuthProvider("test", srv.URL+"/mcp", store)
	store.SetClient("test", &OAuthClientRegistration{ClientID: "cid"}) //nolint:errcheck

	_, err := p.RefreshAccessToken("bad-refresh-token")
	if err == nil {
		t.Fatal("expected error for invalid_grant response")
	}
	if !containsSubstr(err.Error(), "invalid_grant") {
		t.Errorf("expected invalid_grant in error, got: %v", err)
	}
}

func TestDoTokenRequest_ServerReturnsNonOK(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case testWellKnownOAuth:
			metadataHandler(OAuthServerMetadata{
				Issuer:        testExampleURL,
				TokenEndpoint: "http://" + r.Host + testOAuthTokenPath,
			})(w, r)
		case testOAuthTokenPath:
			http.Error(w, "server error", http.StatusInternalServerError)
		default:
			notFoundHandler(w, r)
		}
	}))
	defer srv.Close()

	store := newTestStore(t)
	p := NewOAuthProvider("test", srv.URL+"/mcp", store)
	store.SetClient("test", &OAuthClientRegistration{ClientID: "cid"}) //nolint:errcheck

	_, err := p.RefreshAccessToken("any-refresh-token")
	if err == nil {
		t.Fatal("expected error for 500 response")
	}
}

// ── OAuthCallbackServer ───────────────────────────────────────────────────────

func TestOAuthCallbackServer_StartAndReceiveCode(t *testing.T) {
	cb := NewOAuthCallbackServer()
	callbackURL, err := cb.Start()
	if err != nil {
		t.Fatalf("Start failed: %v", err)
	}
	defer cb.Close()

	if callbackURL == "" {
		t.Fatal("expected non-empty callback URL")
	}
	if cb.Port() == 0 {
		t.Fatal("expected non-zero port")
	}

	// Simulate Google redirect to the callback URL
	go func() {
		resp, err := http.Get(callbackURL + "?code=test-code&state=test-state")
		if err == nil {
			resp.Body.Close()
		}
	}()

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	code, state, err := cb.WaitForCode(ctx)
	if err != nil {
		t.Fatalf("WaitForCode failed: %v", err)
	}
	if code != "test-code" {
		t.Errorf("code: got %q, want test-code", code)
	}
	if state != "test-state" {
		t.Errorf("state: got %q, want test-state", state)
	}
}

func TestOAuthCallbackServer_WaitForCodeTimeout(t *testing.T) {
	cb := NewOAuthCallbackServer()
	if _, err := cb.Start(); err != nil {
		t.Fatalf("Start failed: %v", err)
	}
	defer cb.Close()

	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()

	_, _, err := cb.WaitForCode(ctx)
	if err == nil {
		t.Fatal("expected timeout error")
	}
}

// ── pickAuthMethod ────────────────────────────────────────────────────────────

func TestPickAuthMethod_PrefersClientSecretPost(t *testing.T) {
	result := pickAuthMethod([]string{"none", testClientSecretPost, testClientSecretBasic})
	if result != testClientSecretPost {
		t.Errorf("expected client_secret_post, got %q", result)
	}
}

func TestPickAuthMethod_FallsBackToBasic(t *testing.T) {
	result := pickAuthMethod([]string{"none", testClientSecretBasic})
	if result != testClientSecretBasic {
		t.Errorf("expected client_secret_basic, got %q", result)
	}
}

func TestPickAuthMethod_EmptyListReturnsEmpty(t *testing.T) {
	result := pickAuthMethod([]string{})
	if result != "" {
		t.Errorf("expected empty string for empty list, got %q", result)
	}
}

func TestPickAuthMethod_OnlyBasicReturnsBasic(t *testing.T) {
	result := pickAuthMethod([]string{testClientSecretBasic})
	if result != testClientSecretBasic {
		t.Errorf("expected client_secret_basic, got %q", result)
	}
}

func TestPickAuthMethod_NilListReturnsEmpty(t *testing.T) {
	result := pickAuthMethod(nil)
	if result != "" {
		t.Errorf("expected empty for nil list, got %q", result)
	}
}

func TestPickAuthMethod_PostPreferredOverBasic(t *testing.T) {
	result := pickAuthMethod([]string{testClientSecretBasic, testClientSecretPost})
	if result != testClientSecretPost {
		t.Errorf("expected client_secret_post preferred over basic, got %q", result)
	}
}

func TestPickAuthMethod_BasicPreferredOverNone(t *testing.T) {
	result := pickAuthMethod([]string{"none", testClientSecretBasic})
	if result != testClientSecretBasic {
		t.Errorf("expected client_secret_basic preferred over none, got %q", result)
	}
}

func TestPickAuthMethod_NoneWhenOnlyOption(t *testing.T) {
	result := pickAuthMethod([]string{"none"})
	if result != "none" {
		t.Errorf("expected none, got %q", result)
	}
}

// ── errDiscoveryNotFound sentinel ─────────────────────────────────────────────

func TestFetchMetadata_Returns404Sentinel(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.NotFound(w, r)
	}))
	defer srv.Close()

	p := newTestProvider(t, srv.URL+"/mcp")
	_, err := p.fetchMetadata(context.Background(), srv.URL+testWellKnownOAuth)
	if err == nil {
		t.Fatal("expected error for 404")
	}
	if !errors.Is(err, errDiscoveryNotFound) {
		t.Errorf("expected errDiscoveryNotFound sentinel, got: %v", err)
	}
}

func TestDiscover_UsesSentinelForFallback(t *testing.T) {
	called := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		called++
		if r.URL.Path == testWellKnownOAuth {
			http.NotFound(w, r) // triggers fallback
			return
		}
		metadataHandler(OAuthServerMetadata{Issuer: testExampleURL})(w, r)
	}))
	defer srv.Close()

	p := newTestProvider(t, srv.URL+"/shadow-mcp-drive/mcp")
	meta, err := p.Discover(context.Background(), nil)
	if err != nil {
		t.Fatalf("expected fallback to succeed: %v", err)
	}
	if meta.Issuer != testExampleURL {
		t.Errorf("unexpected issuer: %q", meta.Issuer)
	}
	if called < 2 {
		t.Errorf("expected at least 2 HTTP calls (root + fallback), got %d", called)
	}
}

// ── validateMetadataEndpoints (SSRF prevention) ──────────────────────────────

func TestValidateMetadataEndpoints_SameHostAllowed(t *testing.T) {
	meta := &OAuthServerMetadata{
		TokenEndpoint:        "https://my-server.com/oauth/token",
		RegistrationEndpoint: "https://my-server.com/oauth/register",
	}
	if err := validateMetadataEndpoints(meta, "my-server.com"); err != nil {
		t.Errorf("same host should be allowed: %v", err)
	}
}

func TestValidateMetadataEndpoints_GoogleAllowed(t *testing.T) {
	meta := &OAuthServerMetadata{
		TokenEndpoint:        "https://oauth2.googleapis.com/token",
		RegistrationEndpoint: "https://my-server.com/oauth/register",
	}
	if err := validateMetadataEndpoints(meta, "my-server.com"); err != nil {
		t.Errorf("Google token endpoint should be allowed: %v", err)
	}
}

func TestValidateMetadataEndpoints_InternalHostBlocked(t *testing.T) {
	meta := &OAuthServerMetadata{
		TokenEndpoint: "http://169.254.169.254/latest/meta-data/",
	}
	err := validateMetadataEndpoints(meta, "my-server.com")
	if err == nil {
		t.Fatal("IMDS endpoint should be blocked")
	}
	if !containsSubstr(err.Error(), "SSRF blocked") {
		t.Errorf("expected SSRF blocked error, got: %v", err)
	}
}

func TestValidateMetadataEndpoints_EmptyEndpointsAllowed(t *testing.T) {
	meta := &OAuthServerMetadata{
		TokenEndpoint:        "",
		RegistrationEndpoint: "",
	}
	if err := validateMetadataEndpoints(meta, "my-server.com"); err != nil {
		t.Errorf("empty endpoints should be allowed: %v", err)
	}
}

func TestValidateMetadataEndpoints_SubdomainOfServerHostAllowed(t *testing.T) {
	meta := &OAuthServerMetadata{
		TokenEndpoint:        "https://cf.mcp.atlassian.com/oauth/token",
		RegistrationEndpoint: "https://api.mcp.atlassian.com/oauth/register",
	}
	if err := validateMetadataEndpoints(meta, "mcp.atlassian.com"); err != nil {
		t.Errorf("subdomain of server host should be allowed: %v", err)
	}
}

func TestValidateMetadataEndpoints_SubdomainOfServerHostWithPortAllowed(t *testing.T) {
	meta := &OAuthServerMetadata{
		TokenEndpoint: "https://auth.example.com/oauth/token",
	}
	if err := validateMetadataEndpoints(meta, "example.com:8443"); err != nil {
		t.Errorf("subdomain of server host (with port stripped) should be allowed: %v", err)
	}
}

func TestValidateMetadataEndpoints_UnrelatedSubdomainBlocked(t *testing.T) {
	meta := &OAuthServerMetadata{
		TokenEndpoint: "https://evil.attacker.com/steal-token",
	}
	err := validateMetadataEndpoints(meta, "mcp.atlassian.com")
	if err == nil {
		t.Fatal("unrelated subdomain should be blocked")
	}
	if !containsSubstr(err.Error(), "SSRF blocked") {
		t.Errorf("expected SSRF blocked error, got: %v", err)
	}
}

func TestValidateMetadataEndpoints_PartialSuffixMatchBlocked(t *testing.T) {
	// "evilatlassian.com" ends with "atlassian.com" but is NOT a subdomain
	meta := &OAuthServerMetadata{
		TokenEndpoint: "https://evilatlassian.com/oauth/token",
	}
	err := validateMetadataEndpoints(meta, "atlassian.com")
	if err == nil {
		t.Fatal("partial suffix match (no dot separator) should be blocked")
	}
}

func TestValidateMetadataEndpoints_IPLiteralServerHostBlocksSubdomainLikeHost(t *testing.T) {
	meta := &OAuthServerMetadata{
		TokenEndpoint: "https://evil.10.0.0.5/oauth/token",
	}
	err := validateMetadataEndpoints(meta, "10.0.0.5")
	if err == nil {
		t.Fatal("subdomain-like host for IP-literal serverHost should be blocked")
	}
	if !containsSubstr(err.Error(), "SSRF blocked") {
		t.Errorf("expected SSRF blocked error, got: %v", err)
	}
}

func TestValidateMetadataEndpoints_IPLiteralServerHostWithPortBlocksSubdomainLikeHost(t *testing.T) {
	meta := &OAuthServerMetadata{
		TokenEndpoint: "https://evil.10.0.0.5/oauth/token",
	}
	err := validateMetadataEndpoints(meta, "10.0.0.5:443")
	if err == nil {
		t.Fatal("subdomain-like host for IP-literal serverHost (with port) should be blocked")
	}
	if !containsSubstr(err.Error(), "SSRF blocked") {
		t.Errorf("expected SSRF blocked error, got: %v", err)
	}
}

// ── LogValue (redaction) ─────────────────────────────────────────────────────

func TestOAuthClientRegistration_LogValue_RedactsSecret(t *testing.T) {
	client := OAuthClientRegistration{
		ClientID:     "my-id",
		ClientSecret: "super-secret-value",
	}
	lv := client.LogValue()
	str := lv.String()
	if containsSubstr(str, "super-secret-value") {
		t.Errorf("LogValue should not contain client_secret, got: %s", str)
	}
	if !containsSubstr(str, "my-id") {
		t.Errorf("LogValue should contain client_id, got: %s", str)
	}
}

func TestOAuthToken_LogValue_RedactsTokens(t *testing.T) {
	token := OAuthToken{
		AccessToken:  "ya29.access-token-value",
		RefreshToken: "1//refresh-token-value",
		ClientID:     "my-id",
	}
	lv := token.LogValue()
	str := lv.String()
	if containsSubstr(str, "ya29.access-token-value") {
		t.Errorf("LogValue should not contain access_token, got: %s", str)
	}
	if containsSubstr(str, "1//refresh-token-value") {
		t.Errorf("LogValue should not contain refresh_token, got: %s", str)
	}
	if !containsSubstr(str, "my-id") {
		t.Errorf("LogValue should contain client_id, got: %s", str)
	}
}

// ── DiscoverProtectedResource (RFC 9728) ─────────────────────────────────────

func prmHandler(prm ProtectedResourceMetadata) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(prm) //nolint:errcheck
	}
}

func TestDiscoverProtectedResource_Success(t *testing.T) {
	want := ProtectedResourceMetadata{
		Resource:             testMCPExampleURL,
		AuthorizationServers: []string{"https://auth.example.com"},
		ScopesSupported:      []string{"openid", "mcp-wallet"},
	}

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == testWellKnownProtectedResource {
			prmHandler(want)(w, r)
			return
		}
		notFoundHandler(w, r)
	}))
	defer srv.Close()

	p := newTestProvider(t, srv.URL+"/mcp")
	meta, err := p.DiscoverProtectedResource(context.Background())
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if meta.Resource != want.Resource {
		t.Errorf("resource: got %q, want %q", meta.Resource, want.Resource)
	}
	if len(meta.ScopesSupported) != 2 {
		t.Fatalf("expected 2 scopes, got %d", len(meta.ScopesSupported))
	}
	if meta.ScopesSupported[0] != "openid" || meta.ScopesSupported[1] != "mcp-wallet" {
		t.Errorf("scopes: got %v, want [openid mcp-wallet]", meta.ScopesSupported)
	}
}

func TestDiscoverProtectedResource_CacheHit(t *testing.T) {
	calls := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == testWellKnownProtectedResource {
			calls++
			prmHandler(ProtectedResourceMetadata{Resource: testExampleURL})(w, r)
			return
		}
		notFoundHandler(w, r)
	}))
	defer srv.Close()

	p := newTestProvider(t, srv.URL+"/mcp")
	if _, err := p.DiscoverProtectedResource(context.Background()); err != nil {
		t.Fatalf("first call: %v", err)
	}
	if _, err := p.DiscoverProtectedResource(context.Background()); err != nil {
		t.Fatalf("second call: %v", err)
	}
	if calls != 1 {
		t.Errorf("expected 1 HTTP call (cache hit), got %d", calls)
	}
}

func TestDiscoverProtectedResource_NotFound_ReturnsNil(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.NotFound(w, r)
	}))
	defer srv.Close()

	p := newTestProvider(t, srv.URL+"/mcp")
	meta, err := p.DiscoverProtectedResource(context.Background())
	if err != nil {
		t.Fatalf("expected nil error on 404, got: %v", err)
	}
	if meta != nil {
		t.Errorf("expected nil metadata on 404, got %+v", meta)
	}
}

func TestDiscoverProtectedResource_PathPrefixFallback(t *testing.T) {
	want := ProtectedResourceMetadata{
		Resource:        "https://mcp.example.com/wallet",
		ScopesSupported: []string{"mcp-wallet"},
	}

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case testWellKnownProtectedResource:
			http.NotFound(w, r)
		case "/mcp-wallet/.well-known/oauth-protected-resource":
			prmHandler(want)(w, r)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	p := newTestProvider(t, srv.URL+"/mcp-wallet/mcp")
	meta, err := p.DiscoverProtectedResource(context.Background())
	if err != nil {
		t.Fatalf("fallback discovery failed: %v", err)
	}
	if meta.Resource != want.Resource {
		t.Errorf("resource: got %q, want %q", meta.Resource, want.Resource)
	}
}

// ── resolveScope ─────────────────────────────────────────────────────────────

func TestResolveScope_PRMTakesPriority(t *testing.T) {
	p := newTestProvider(t, testExampleMCPURL)

	prm := &ProtectedResourceMetadata{
		ScopesSupported: []string{"openid", "mcp-wallet"},
	}
	scope := p.resolveScope(prm)
	if scope != "openid mcp-wallet" {
		t.Errorf("expected PRM scopes, got %q", scope)
	}
}

func TestResolveScope_EmptyWhenNoPRMAndNoChallenged(t *testing.T) {
	p := newTestProvider(t, testExampleMCPURL)

	scope := p.resolveScope(nil)
	if scope != "" {
		t.Errorf("expected empty scope, got %q", scope)
	}
}

func TestResolveScope_PRMEmptyScopesReturnsEmpty(t *testing.T) {
	p := newTestProvider(t, testExampleMCPURL)

	prm := &ProtectedResourceMetadata{
		ScopesSupported: []string{}, // empty scopes
	}
	scope := p.resolveScope(prm)
	if scope != "" {
		t.Errorf("expected empty scope when PRM scopes empty, got %q", scope)
	}
}

// ── GenerateAuthURL with PRM scopes ──────────────────────────────────────────

func TestGenerateAuthURL_UsesPRMScopes(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case testWellKnownProtectedResource:
			prmHandler(ProtectedResourceMetadata{
				Resource:             "http://" + r.Host + "/mcp",
				AuthorizationServers: []string{"http://" + r.Host},
				ScopesSupported:      []string{"openid", "mcp-wallet"},
			})(w, r)
		case testWellKnownOAuth:
			metadataHandler(OAuthServerMetadata{
				Issuer:                "http://" + r.Host,
				AuthorizationEndpoint: "http://" + r.Host + testOAuthAuthorizePath,
				TokenEndpoint:         "http://" + r.Host + "/token",
			})(w, r)
		default:
			notFoundHandler(w, r)
		}
	}))
	defer srv.Close()

	p := newTestProvider(t, srv.URL+"/mcp")
	p.SetPreRegisteredClient("test-client", "")

	authURL, _, err := p.GenerateAuthURL(context.Background(), "http://localhost:12345/callback")
	if err != nil {
		t.Fatalf("GenerateAuthURL failed: %v", err)
	}

	parsed, err := url.Parse(authURL)
	if err != nil {
		t.Fatalf("failed to parse auth URL: %v", err)
	}

	// PRM scopes should be joined with spaces
	got := parsed.Query().Get("scope")
	want := "openid mcp-wallet"
	if got != want {
		t.Errorf("scope = %q, want %q", got, want)
	}
}

func TestGenerateAuthURL_PRMScopesUsed(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case testWellKnownProtectedResource:
			prmHandler(ProtectedResourceMetadata{
				ScopesSupported: []string{"prm-scope"},
			})(w, r)
		case testWellKnownOAuth:
			metadataHandler(OAuthServerMetadata{
				Issuer:                "http://" + r.Host,
				AuthorizationEndpoint: "http://" + r.Host + testOAuthAuthorizePath,
				TokenEndpoint:         "http://" + r.Host + "/token",
			})(w, r)
		default:
			notFoundHandler(w, r)
		}
	}))
	defer srv.Close()

	p := newTestProvider(t, srv.URL+"/mcp")
	p.SetPreRegisteredClient("test-client", "")

	authURL, _, err := p.GenerateAuthURL(context.Background(), "http://localhost:12345/callback")
	if err != nil {
		t.Fatalf("GenerateAuthURL failed: %v", err)
	}

	parsed, err := url.Parse(authURL)
	if err != nil {
		t.Fatalf("failed to parse auth URL: %v", err)
	}

	if got := parsed.Query().Get("scope"); got != "prm-scope" {
		t.Errorf("scope = %q, want %q (PRM scopes should be used)", got, "prm-scope")
	}
}

// ── ParseWWWAuthenticate ────────────────────────────────────────────────────

func TestParseWWWAuthenticate_BearerWithScopeAndResource(t *testing.T) {
	ch := ParseWWWAuthenticate(`Bearer resource=https://mcp.example.com, scope=read write`)

	if ch.Scheme != testBearerScheme {
		t.Errorf("Scheme = %q, want %q", ch.Scheme, testBearerScheme)
	}
	if ch.Resource != testMCPExampleURL {
		t.Errorf("Resource = %q, want %q", ch.Resource, testMCPExampleURL)
	}
	if ch.Scope != testReadWriteScope {
		t.Errorf("Scope = %q, want %q", ch.Scope, testReadWriteScope)
	}
}

func TestParseWWWAuthenticate_ScopeOnly(t *testing.T) {
	ch := ParseWWWAuthenticate(`Bearer scope="openid mcp"`)

	if ch.Scope != "openid mcp" {
		t.Errorf("Scope = %q, want %q", ch.Scope, "openid mcp")
	}
	if ch.Resource != "" {
		t.Errorf("Resource = %q, want empty", ch.Resource)
	}
}

func TestParseWWWAuthenticate_EmptyString(t *testing.T) {
	ch := ParseWWWAuthenticate("")
	if ch.Scheme != "" || ch.Scope != "" || ch.Resource != "" {
		t.Errorf("expected all empty, got %+v", ch)
	}
}

func TestParseWWWAuthenticate_BareTokenValues(t *testing.T) {
	// Some servers may not quote simple values.
	ch := ParseWWWAuthenticate(`Bearer scope=read, resource=https://mcp.example.com`)

	if ch.Scope != "read" {
		t.Errorf("Scope = %q, want %q", ch.Scope, "read")
	}
	if ch.Resource != testMCPExampleURL {
		t.Errorf("Resource = %q, want %q", ch.Resource, testMCPExampleURL)
	}
}

func TestParseWWWAuthenticate_BearerWithRealmAndScope(t *testing.T) {
	ch := ParseWWWAuthenticate(`Bearer realm="mcp", scope="admin"`)

	if ch.Scheme != testBearerScheme {
		t.Errorf("Scheme = %q, want %q", ch.Scheme, testBearerScheme)
	}
	if ch.Scope != "admin" {
		t.Errorf("Scope = %q, want %q", ch.Scope, "admin")
	}
}

func TestParseWWWAuthenticate_SchemeOnly(t *testing.T) {
	ch := ParseWWWAuthenticate(testBearerScheme)
	if ch.Scheme != testBearerScheme {
		t.Errorf("Scheme = %q, want %q", ch.Scheme, testBearerScheme)
	}
	if ch.Scope != "" || ch.Resource != "" {
		t.Errorf("expected empty scope/resource, got %+v", ch)
	}
}

func TestParseWWWAuthenticate_BearerNotFirstScheme(t *testing.T) {
	header := `Basic realm="api", Bearer scope=read write, resource=https://mcp.example.com`
	ch := ParseWWWAuthenticate(header)

	if ch.Scheme != testBearerScheme {
		t.Errorf("Scheme = %q, want %q", ch.Scheme, testBearerScheme)
	}
	if ch.Scope != testReadWriteScope {
		t.Errorf("Scope = %q, want %q", ch.Scope, testReadWriteScope)
	}
	if ch.Resource != testMCPExampleURL {
		t.Errorf("Resource = %q, want %q", ch.Resource, testMCPExampleURL)
	}
}

func TestParseWWWAuthenticate_NoBearerScheme(t *testing.T) {
	ch := ParseWWWAuthenticate(`Basic realm="api"`)
	if ch.Scheme != "Basic" {
		t.Errorf("Scheme = %q, want %q", ch.Scheme, "Basic")
	}
	if ch.Scope != "" || ch.Resource != "" {
		t.Errorf("expected empty scope/resource for non-Bearer, got %+v", ch)
	}
}

func TestParseWWWAuthenticate_BearerNoParamsAtEnd(t *testing.T) {
	// testBearerScheme appears after another scheme with no params — should still be found.
	ch := ParseWWWAuthenticate(`Basic realm="api", Bearer`)
	if ch.Scheme != testBearerScheme {
		t.Errorf("Scheme = %q, want %q", ch.Scheme, testBearerScheme)
	}
}

// ── HandleWWWAuthenticate ───────────────────────────────────────────────────

func TestHandleWWWAuthenticate_SetsScope(t *testing.T) {
	p := newTestProvider(t, testExampleMCPURL)

	p.HandleWWWAuthenticate(WWWAuthChallenge{
		Scheme: testBearerScheme,
		Scope:  testReadWriteScope,
	})

	p.mu.RLock()
	got := p.challengedScope
	p.mu.RUnlock()

	if got != testReadWriteScope {
		t.Errorf("challengedScope = %q, want %q", got, testReadWriteScope)
	}
}

func TestHandleWWWAuthenticate_SetsResource(t *testing.T) {
	p := newTestProvider(t, testExampleMCPURL)

	p.HandleWWWAuthenticate(WWWAuthChallenge{
		Scheme:   testBearerScheme,
		Resource: testMCPExampleURL,
	})

	p.mu.RLock()
	got := p.challengedResource
	p.mu.RUnlock()

	if got != testMCPExampleURL {
		t.Errorf("challengedResource = %q, want %q", got, testMCPExampleURL)
	}
}

func TestHandleWWWAuthenticate_DoesNotBlockPRMDiscovery(t *testing.T) {
	p := newTestProvider(t, testExampleMCPURL)

	// WWW-Authenticate sets challengedResource but not resourceMetadata.
	p.HandleWWWAuthenticate(WWWAuthChallenge{
		Scheme:   testBearerScheme,
		Resource: "https://from-www-auth.example.com",
	})

	p.mu.RLock()
	prmNil := p.resourceMetadata == nil
	p.mu.RUnlock()

	if !prmNil {
		t.Error("resourceMetadata should remain nil after HandleWWWAuthenticate (so PRM discovery isn't blocked)")
	}
}

// ── resolveScope with challenged ────────────────────────────────────────────

func TestResolveScope_ChallengedTakesPriorityOverPRM(t *testing.T) {
	p := newTestProvider(t, testExampleMCPURL)
	p.SetChallengedScope("challenged-scope")

	prm := &ProtectedResourceMetadata{ScopesSupported: []string{"prm-scope"}}
	got := p.resolveScope(prm)

	if got != "challenged-scope" {
		t.Errorf("resolveScope = %q, want %q (challenged should beat PRM)", got, "challenged-scope")
	}
}

func TestResolveScope_ChallengedUsedWhenNoPRM(t *testing.T) {
	p := newTestProvider(t, testExampleMCPURL)
	p.SetChallengedScope("challenged-scope")

	got := p.resolveScope(nil) // no PRM
	if got != "challenged-scope" {
		t.Errorf("resolveScope = %q, want %q", got, "challenged-scope")
	}
}

// ── doTokenRequest includes resource ────────────────────────────────────────

func TestExchangeCode_IncludesResourceFromPRM(t *testing.T) {
	var capturedForm url.Values

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case testWellKnownOAuth:
			metadataHandler(OAuthServerMetadata{
				Issuer:        testExampleURL,
				TokenEndpoint: "http://" + r.Host + testOAuthTokenPath,
			})(w, r)
		case testOAuthTokenPath:
			r.ParseForm() //nolint:errcheck
			capturedForm = r.Form
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(OAuthTokenResponse{ //nolint:errcheck
				AccessToken: "access-123",
				TokenType:   testBearerScheme,
				ExpiresIn:   3600,
			})
		default:
			notFoundHandler(w, r)
		}
	}))
	defer srv.Close()

	store := newTestStore(t)
	p := NewOAuthProvider("test", srv.URL+"/mcp", store)

	// Set PRM with resource.
	p.mu.Lock()
	p.resourceMetadata = &ProtectedResourceMetadata{
		Resource: testMCPExampleURL,
	}
	p.mu.Unlock()

	store.SetClient("test", &OAuthClientRegistration{ //nolint:errcheck
		ClientID:    "client-id",
		RedirectURI: testCallbackURL,
	})
	store.SetCodeVerifier("test", "verifier123") //nolint:errcheck

	_, err := p.ExchangeCode(context.Background(), "auth-code", testCallbackURL)
	if err != nil {
		t.Fatalf("ExchangeCode failed: %v", err)
	}

	if got := capturedForm.Get("resource"); got != testMCPExampleURL {
		t.Errorf("resource = %q, want %q", got, testMCPExampleURL)
	}
}

// ── client_secret_basic sends Basic Auth header ──────────────────────────────

func TestExchangeCode_ClientSecretBasic_SendsAuthHeader(t *testing.T) {
	var capturedAuthHeader string
	var capturedForm url.Values

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case testWellKnownOAuth:
			metadataHandler(OAuthServerMetadata{
				Issuer:        testExampleURL,
				TokenEndpoint: "http://" + r.Host + testOAuthTokenPath,
			})(w, r)
		case testOAuthTokenPath:
			capturedAuthHeader = r.Header.Get("Authorization")
			r.ParseForm() //nolint:errcheck
			capturedForm = r.Form
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(OAuthTokenResponse{ //nolint:errcheck
				AccessToken: "access-basic",
				TokenType:   testBearerScheme,
				ExpiresIn:   3600,
			})
		default:
			notFoundHandler(w, r)
		}
	}))
	defer srv.Close()

	store := newTestStore(t)
	p := NewOAuthProvider("test", srv.URL+"/mcp", store)

	store.SetClient("test", &OAuthClientRegistration{ //nolint:errcheck
		ClientID:                "my-client",
		ClientSecret:            "my-secret",
		TokenEndpointAuthMethod: testClientSecretBasic,
		RedirectURI:             testCallbackURL,
	})
	store.SetCodeVerifier("test", "verifier123") //nolint:errcheck

	token, err := p.ExchangeCode(context.Background(), "auth-code", testCallbackURL)
	if err != nil {
		t.Fatalf("ExchangeCode failed: %v", err)
	}

	if token.AccessToken != "access-basic" {
		t.Errorf("access_token = %q, want %q", token.AccessToken, "access-basic")
	}

	// Basic Auth header must be present
	if capturedAuthHeader == "" {
		t.Fatal("expected Authorization header for client_secret_basic, got none")
	}
	if !strings.HasPrefix(capturedAuthHeader, "Basic ") {
		t.Errorf("expected Basic auth header, got %q", capturedAuthHeader)
	}

	// client_secret must NOT be in the form body for client_secret_basic
	if capturedForm.Get("client_secret") != "" {
		t.Error("client_secret should not be in form body for client_secret_basic")
	}
}

func TestExchangeCode_ClientSecretPost_SendsInBody(t *testing.T) {
	var capturedAuthHeader string
	var capturedForm url.Values

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case testWellKnownOAuth:
			metadataHandler(OAuthServerMetadata{
				Issuer:        testExampleURL,
				TokenEndpoint: "http://" + r.Host + testOAuthTokenPath,
			})(w, r)
		case testOAuthTokenPath:
			capturedAuthHeader = r.Header.Get("Authorization")
			r.ParseForm() //nolint:errcheck
			capturedForm = r.Form
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(OAuthTokenResponse{ //nolint:errcheck
				AccessToken: "access-post",
				TokenType:   testBearerScheme,
				ExpiresIn:   3600,
			})
		default:
			notFoundHandler(w, r)
		}
	}))
	defer srv.Close()

	store := newTestStore(t)
	p := NewOAuthProvider("test", srv.URL+"/mcp", store)

	store.SetClient("test", &OAuthClientRegistration{ //nolint:errcheck
		ClientID:                "my-client",
		ClientSecret:            "my-secret",
		TokenEndpointAuthMethod: testClientSecretPost,
		RedirectURI:             testCallbackURL,
	})
	store.SetCodeVerifier("test", "verifier123") //nolint:errcheck

	token, err := p.ExchangeCode(context.Background(), "auth-code", testCallbackURL)
	if err != nil {
		t.Fatalf("ExchangeCode failed: %v", err)
	}

	if token.AccessToken != "access-post" {
		t.Errorf("access_token = %q, want %q", token.AccessToken, "access-post")
	}

	// No Basic Auth header for client_secret_post
	if capturedAuthHeader != "" {
		t.Errorf("expected no Authorization header for client_secret_post, got %q", capturedAuthHeader)
	}

	// client_secret must be in the form body
	if capturedForm.Get("client_secret") != "my-secret" {
		t.Errorf("client_secret in form = %q, want %q", capturedForm.Get("client_secret"), "my-secret")
	}
}

func TestRefreshAccessToken_IncludesResourceFromPRM(t *testing.T) {
	var capturedForm url.Values

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case testWellKnownOAuth:
			metadataHandler(OAuthServerMetadata{
				Issuer:        testExampleURL,
				TokenEndpoint: "http://" + r.Host + testOAuthTokenPath,
			})(w, r)
		case testOAuthTokenPath:
			r.ParseForm() //nolint:errcheck
			capturedForm = r.Form
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(OAuthTokenResponse{ //nolint:errcheck
				AccessToken:  "new-access",
				RefreshToken: "new-refresh",
				TokenType:    testBearerScheme,
				ExpiresIn:    3600,
			})
		default:
			notFoundHandler(w, r)
		}
	}))
	defer srv.Close()

	store := newTestStore(t)
	p := NewOAuthProvider("test", srv.URL+"/mcp", store)

	// Set PRM with resource.
	p.mu.Lock()
	p.resourceMetadata = &ProtectedResourceMetadata{
		Resource: testMCPExampleURL,
	}
	p.mu.Unlock()

	store.SetClient("test", &OAuthClientRegistration{ //nolint:errcheck
		ClientID:    "client-id",
		RedirectURI: testCallbackURL,
	})

	_, err := p.RefreshAccessToken("old-refresh-token")
	if err != nil {
		t.Fatalf("RefreshAccessToken failed: %v", err)
	}

	if got := capturedForm.Get("resource"); got != testMCPExampleURL {
		t.Errorf("resource = %q, want %q", got, testMCPExampleURL)
	}
}

func TestExchangeCode_NoResourceWhenPRMEmpty(t *testing.T) {
	var capturedForm url.Values

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case testWellKnownOAuth:
			metadataHandler(OAuthServerMetadata{
				Issuer:        testExampleURL,
				TokenEndpoint: "http://" + r.Host + testOAuthTokenPath,
			})(w, r)
		case testOAuthTokenPath:
			r.ParseForm() //nolint:errcheck
			capturedForm = r.Form
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(OAuthTokenResponse{ //nolint:errcheck
				AccessToken: "access-123",
				TokenType:   testBearerScheme,
				ExpiresIn:   3600,
			})
		default:
			notFoundHandler(w, r)
		}
	}))
	defer srv.Close()

	store := newTestStore(t)
	p := NewOAuthProvider("test", srv.URL+"/mcp", store)
	// No PRM set — resource should not appear in token request.

	store.SetClient("test", &OAuthClientRegistration{ //nolint:errcheck
		ClientID:    "client-id",
		RedirectURI: testCallbackURL,
	})
	store.SetCodeVerifier("test", "verifier123") //nolint:errcheck

	_, err := p.ExchangeCode(context.Background(), "auth-code", testCallbackURL)
	if err != nil {
		t.Fatalf("ExchangeCode failed: %v", err)
	}

	if got := capturedForm.Get("resource"); got != "" {
		t.Errorf("resource = %q, want empty (no PRM set)", got)
	}
}

func TestExchangeCode_UsesChallengedResourceWhenNoPRM(t *testing.T) {
	var capturedForm url.Values

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case testWellKnownOAuth:
			metadataHandler(OAuthServerMetadata{
				Issuer:        testExampleURL,
				TokenEndpoint: "http://" + r.Host + testOAuthTokenPath,
			})(w, r)
		case testOAuthTokenPath:
			r.ParseForm() //nolint:errcheck
			capturedForm = r.Form
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(OAuthTokenResponse{ //nolint:errcheck
				AccessToken: "access-123",
				TokenType:   testBearerScheme,
				ExpiresIn:   3600,
			})
		default:
			notFoundHandler(w, r)
		}
	}))
	defer srv.Close()

	store := newTestStore(t)
	p := NewOAuthProvider("test", srv.URL+"/mcp", store)

	// No PRM, but 401 provided a resource via WWW-Authenticate.
	p.mu.Lock()
	p.challengedResource = testChallengedURL
	p.mu.Unlock()

	store.SetClient("test", &OAuthClientRegistration{ //nolint:errcheck
		ClientID:    "client-id",
		RedirectURI: testCallbackURL,
	})
	store.SetCodeVerifier("test", "verifier123") //nolint:errcheck

	_, err := p.ExchangeCode(context.Background(), "auth-code", testCallbackURL)
	if err != nil {
		t.Fatalf("ExchangeCode failed: %v", err)
	}

	if got := capturedForm.Get("resource"); got != testChallengedURL {
		t.Errorf("resource = %q, want %q (challenged fallback)", got, testChallengedURL)
	}
}

func TestExchangeCode_PRMResourceTakesPriorityOverChallenged(t *testing.T) {
	var capturedForm url.Values

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case testWellKnownOAuth:
			metadataHandler(OAuthServerMetadata{
				Issuer:        testExampleURL,
				TokenEndpoint: "http://" + r.Host + testOAuthTokenPath,
			})(w, r)
		case testOAuthTokenPath:
			r.ParseForm() //nolint:errcheck
			capturedForm = r.Form
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(OAuthTokenResponse{ //nolint:errcheck
				AccessToken: "access-123",
				TokenType:   testBearerScheme,
				ExpiresIn:   3600,
			})
		default:
			notFoundHandler(w, r)
		}
	}))
	defer srv.Close()

	store := newTestStore(t)
	p := NewOAuthProvider("test", srv.URL+"/mcp", store)

	// Both PRM and challenged resource set — PRM should win.
	p.mu.Lock()
	p.resourceMetadata = &ProtectedResourceMetadata{Resource: "https://prm.example.com"}
	p.challengedResource = testChallengedURL
	p.mu.Unlock()

	store.SetClient("test", &OAuthClientRegistration{ //nolint:errcheck
		ClientID:    "client-id",
		RedirectURI: testCallbackURL,
	})
	store.SetCodeVerifier("test", "verifier123") //nolint:errcheck

	_, err := p.ExchangeCode(context.Background(), "auth-code", testCallbackURL)
	if err != nil {
		t.Fatalf("ExchangeCode failed: %v", err)
	}

	if got := capturedForm.Get("resource"); got != "https://prm.example.com" {
		t.Errorf("resource = %q, want %q (PRM takes priority)", got, "https://prm.example.com")
	}
}

// ── OIDC discovery fallback ─────────────────────────────────────────────────

func TestDiscover_OIDCFallbackWhenRFC8414Returns404(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/.well-known/openid-configuration":
			metadataHandler(OAuthServerMetadata{
				Issuer:                "https://oidc.example.com",
				AuthorizationEndpoint: "http://" + r.Host + testOAuthAuthorizePath,
				TokenEndpoint:         "http://" + r.Host + "/token",
			})(w, r)
		default:
			// Everything else returns 404 — RFC 8414 endpoints not available.
			notFoundHandler(w, r)
		}
	}))
	defer srv.Close()

	p := newTestProvider(t, srv.URL+"/mcp")
	meta, err := p.Discover(context.Background(), nil)
	if err != nil {
		t.Fatalf("Discover failed: %v", err)
	}

	if meta.Issuer != "https://oidc.example.com" {
		t.Errorf("Issuer = %q, want %q", meta.Issuer, "https://oidc.example.com")
	}
}

func TestDiscover_OIDCFallbackNotTriedWhenRFC8414Succeeds(t *testing.T) {
	oidcCalled := false

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case testWellKnownOAuth:
			metadataHandler(OAuthServerMetadata{
				Issuer:                "https://rfc8414.example.com",
				AuthorizationEndpoint: "http://" + r.Host + testOAuthAuthorizePath,
				TokenEndpoint:         "http://" + r.Host + "/token",
			})(w, r)
		case "/.well-known/openid-configuration":
			oidcCalled = true
			metadataHandler(OAuthServerMetadata{
				Issuer:                "https://oidc.example.com",
				AuthorizationEndpoint: "http://" + r.Host + testOAuthAuthorizePath,
				TokenEndpoint:         "http://" + r.Host + "/token",
			})(w, r)
		default:
			notFoundHandler(w, r)
		}
	}))
	defer srv.Close()

	p := newTestProvider(t, srv.URL+"/mcp")
	meta, err := p.Discover(context.Background(), nil)
	if err != nil {
		t.Fatalf("Discover failed: %v", err)
	}

	if meta.Issuer != "https://rfc8414.example.com" {
		t.Errorf("Issuer = %q, want RFC 8414 result", meta.Issuer)
	}
	if oidcCalled {
		t.Error("OIDC endpoint should not be called when RFC 8414 succeeds")
	}
}

func TestDiscover_OIDCFallbackAlsoFails(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// All discovery endpoints return 404.
		notFoundHandler(w, r)
	}))
	defer srv.Close()

	p := newTestProvider(t, srv.URL+"/mcp")
	_, err := p.Discover(context.Background(), nil)
	if err == nil {
		t.Fatal("expected error when all discovery endpoints return 404")
	}
}

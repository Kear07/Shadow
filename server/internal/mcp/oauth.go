package mcp

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"path"
	"strings"
	"sync"
	"time"

	"github.com/kear07/ghost-server/internal/httputil"
)

// errDiscoveryNotFound is returned by fetchMetadata when the server responds
// with HTTP 404. Using a sentinel allows callers to detect 404 reliably via
// errors.Is without depending on the error message wording.
var errDiscoveryNotFound = errors.New("oauth discovery: not found (404)")

// validateMetadataEndpoints checks that token_endpoint and registration_endpoint
// belong to a trusted host (either the MCP server's own host or well-known OAuth
// providers like Google/Microsoft). This prevents SSRF via malicious discovery
// metadata that redirects requests to internal services or cloud IMDS.
// isTrustedHost checks whether host is the server host itself, a subdomain of it,
// or a well-known OAuth provider. Used to prevent SSRF in discovery and token flows.
func isTrustedHost(host, serverHost string) bool {
	// Normalize: strip port from both.
	serverHostname := serverHost
	if h, _, err := net.SplitHostPort(serverHost); err == nil {
		serverHostname = h
	}
	hostname := host
	if h, _, err := net.SplitHostPort(host); err == nil {
		hostname = h
	}

	trustedHosts := map[string]bool{
		serverHostname: true,
		// Well-known OAuth providers whose token endpoints are always safe
		"oauth2.googleapis.com":     true,
		"accounts.google.com":       true,
		"login.microsoftonline.com": true,
		"auth.atlassian.com":        true,
		"github.com":                true,
		"api.monday.com":            true,
		// Localhost for development/testing
		"localhost": true,
		"127.0.0.1": true,
	}

	if trustedHosts[hostname] {
		return true
	}

	// Allow subdomains of the server host, but only for DNS names (not IP literals).
	// "evil.10.0.0.5" must NOT be accepted when serverHostname is "10.0.0.5".
	if net.ParseIP(serverHostname) == nil && strings.HasSuffix(hostname, "."+serverHostname) {
		return true
	}

	return false
}

func validateMetadataEndpoints(meta *OAuthServerMetadata, serverHost string) error {
	for _, endpoint := range []string{meta.TokenEndpoint, meta.RegistrationEndpoint} {
		if endpoint == "" {
			continue
		}
		u, err := url.Parse(endpoint)
		if err != nil {
			return fmt.Errorf("invalid endpoint URL %q: %w", endpoint, err)
		}
		if !isTrustedHost(u.Hostname(), serverHost) {
			return fmt.Errorf("SSRF blocked: endpoint host %q not trusted (server host: %s)", u.Hostname(), serverHost)
		}
	}
	return nil
}

// OAuth timeout constants — named so the intent is clear.
const (
	// oauthHTTPTimeout is the timeout for outgoing HTTP requests to the
	// authorization server (discovery, registration, token exchange).
	oauthHTTPTimeout = 30 * time.Second

	// oauthTokenExpiryMargin is how far before expiry we consider a token
	// "about to expire" and proactively refresh it in GetAccessToken.
	oauthTokenExpiryMargin = 60 * time.Second

	// oauthNeedsAuthMargin is the margin used in NeedsAuth to decide
	// whether a token with no refresh_token still counts as valid.
	oauthNeedsAuthMargin = 30 * time.Second
)

// ProtectedResourceMetadata is the OAuth 2.0 Protected Resource Metadata
// discovered via .well-known/oauth-protected-resource (RFC 9728).
// MCP servers may expose this metadata; MCP clients use it for authorization
// server discovery and scope determination when available.
type ProtectedResourceMetadata struct {
	Resource             string   `json:"resource"`
	AuthorizationServers []string `json:"authorization_servers"`
	ScopesSupported      []string `json:"scopes_supported,omitempty"`
	BearerMethodsSupported []string `json:"bearer_methods_supported,omitempty"`
}

// OAuthServerMetadata is the OAuth 2.0 Authorization Server Metadata
// discovered via .well-known/oauth-authorization-server (RFC 8414).
type OAuthServerMetadata struct {
	Issuer                string   `json:"issuer"`
	AuthorizationEndpoint string   `json:"authorization_endpoint"`
	TokenEndpoint         string   `json:"token_endpoint"`
	RegistrationEndpoint  string   `json:"registration_endpoint,omitempty"`
	RevocationEndpoint    string   `json:"revocation_endpoint,omitempty"`
	ScopesSupported       []string `json:"scopes_supported,omitempty"`
	ResponseTypesSupported []string `json:"response_types_supported"`
	GrantTypesSupported    []string `json:"grant_types_supported"`
	CodeChallengeMethodsSupported []string `json:"code_challenge_methods_supported"`
	TokenEndpointAuthMethodsSupported []string `json:"token_endpoint_auth_methods_supported"`
}

// OAuthTokenResponse is returned by the token endpoint.
type OAuthTokenResponse struct {
	AccessToken  string `json:"access_token"`
	TokenType    string `json:"token_type"`
	ExpiresIn    int    `json:"expires_in"`
	RefreshToken string `json:"refresh_token,omitempty"`
	Scope        string `json:"scope,omitempty"`
	Error        string `json:"error,omitempty"`
	ErrorDesc    string `json:"error_description,omitempty"`
}

// OAuthProvider handles the OAuth 2.0 Authorization Code flow with PKCE
// for a single remote MCP server. It manages discovery, client registration,
// authorization URL generation, code exchange, and token refresh.
//
// Thread-safe: multiple goroutines can call GetAccessToken concurrently.
type OAuthProvider struct {
	mu sync.RWMutex

	serverKey string
	serverURL string // MCP server URL (used to derive .well-known URL)
	store     *OAuthStore
	client    *http.Client

	// Pre-registered client credentials from opencode.json oauth config.
	// When set, dynamic client registration (RFC 7591) is skipped.
	preRegisteredClientID     string
	preRegisteredClientSecret string

	// challengedScope is extracted from a WWW-Authenticate header when the
	// MCP server returns 401. Per spec, it takes priority over PRM scopes
	// for the current authorization request.
	challengedScope string

	// challengedResource is the resource indicator extracted from a
	// WWW-Authenticate header. Stored separately from resourceMetadata so
	// that a 401-only resource doesn't prevent a full PRM discovery later.
	challengedResource string

	// Discovered/cached metadata
	resourceMetadata *ProtectedResourceMetadata // RFC 9728 Protected Resource Metadata
	metadata         *OAuthServerMetadata       // RFC 8414 Authorization Server Metadata
}

// NewOAuthProvider creates a new OAuth provider for the given MCP server.
func NewOAuthProvider(serverKey, serverURL string, store *OAuthStore) *OAuthProvider {
	return &OAuthProvider{
		serverKey: serverKey,
		serverURL: serverURL,
		store:     store,
		client:    httputil.NewClient(oauthHTTPTimeout),
	}
}

// SetPreRegisteredClient configures pre-registered client credentials,
// skipping dynamic client registration (RFC 7591).
func (p *OAuthProvider) SetPreRegisteredClient(clientID, clientSecret string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.preRegisteredClientID = clientID
	p.preRegisteredClientSecret = clientSecret
}

// SetChallengedScope records the scope from a WWW-Authenticate header.
// Per MCP spec, this takes priority over PRM scopes.
// Called when the MCP server returns 401 with a scope challenge.
func (p *OAuthProvider) SetChallengedScope(scope string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.challengedScope = scope
}

// HandleWWWAuthenticate implements WWWAuthHandler. It extracts scope and
// resource from a parsed WWW-Authenticate challenge and feeds them into the
// provider so subsequent auth/token requests use the correct parameters.
// Resource is stored in challengedResource (not resourceMetadata) so that
// a partial 401-only resource doesn't block full PRM discovery later.
func (p *OAuthProvider) HandleWWWAuthenticate(ch WWWAuthChallenge) {
	if ch.Scope != "" {
		p.SetChallengedScope(ch.Scope)
		slog.Info("mcp-oauth: captured scope from WWW-Authenticate", "scope", ch.Scope)
	}
	if ch.Resource != "" {
		p.mu.Lock()
		p.challengedResource = ch.Resource
		p.mu.Unlock()
		slog.Info("mcp-oauth: captured resource from WWW-Authenticate", "resource", ch.Resource)
	}
}

// NeedsAuth returns true if there's no valid token stored.
func (p *OAuthProvider) NeedsAuth() bool {
	token := p.store.GetToken(p.serverKey)
	if token == nil {
		return true
	}
	// If expired and no refresh token, needs full re-auth
	if token.IsExpired(oauthNeedsAuthMargin) && token.RefreshToken == "" {
		return true
	}
	return false
}

// GetAccessToken returns a valid access token, refreshing if necessary.
// Returns empty string if no token is available (auth flow not completed).
func (p *OAuthProvider) GetAccessToken() (string, error) {
	token := p.store.GetToken(p.serverKey)
	if token == nil {
		return "", fmt.Errorf("no oauth token for MCP server %s", p.serverKey)
	}

	// If token is still valid, return it
	if !token.IsExpired(oauthTokenExpiryMargin) {
		return token.AccessToken, nil
	}

	// Token expired or about to expire — try refresh
	if token.RefreshToken != "" {
		slog.Info("mcp-oauth: token expired, refreshing", "server", p.serverKey)
		newToken, err := p.RefreshAccessToken(token.RefreshToken)
		if err != nil {
			slog.Warn("mcp-oauth: refresh failed", "server", p.serverKey, "err", err)
			return "", fmt.Errorf("oauth token expired and refresh failed: %w", err)
		}
		return newToken.AccessToken, nil
	}

	return "", fmt.Errorf("oauth token expired and no refresh token for %s", p.serverKey)
}

// ForceRefresh discards the current access token and forces a refresh using
// the stored refresh token. Used by the HTTP client on 401 retry to ensure
// a genuinely new token is obtained. Implements TokenRefresher.
func (p *OAuthProvider) ForceRefresh() (string, error) {
	token := p.store.GetToken(p.serverKey)
	if token == nil {
		return "", fmt.Errorf("no oauth token for MCP server %s", p.serverKey)
	}
	if token.RefreshToken == "" {
		return "", fmt.Errorf("no refresh token available for %s", p.serverKey)
	}

	slog.Info("mcp-oauth: force-refreshing token", "server", p.serverKey)
	newToken, err := p.RefreshAccessToken(token.RefreshToken)
	if err != nil {
		return "", fmt.Errorf("force refresh failed: %w", err)
	}
	return newToken.AccessToken, nil
}

// DiscoverProtectedResource fetches the OAuth 2.0 Protected Resource Metadata
// (RFC 9728) from the MCP server. This tells us which authorization servers to
// use and which scopes are supported. Results are cached for the provider lifetime.
//
// Resolution order:
//  1. Cache hit — returns immediately without any HTTP request.
//  2. Root-level: scheme://host/.well-known/oauth-protected-resource
//  3. Path-prefix fallback: if (2) returns 404 and the server URL has a path,
//     try scheme://host/{prefix}/.well-known/oauth-protected-resource
//
// Returns nil (without error) if the MCP server doesn't expose the endpoint (404),
// so callers can fall back gracefully.
func (p *OAuthProvider) DiscoverProtectedResource(ctx context.Context) (*ProtectedResourceMetadata, error) {
	// 1. Fast path: cache check under read lock.
	p.mu.RLock()
	if p.resourceMetadata != nil {
		defer p.mu.RUnlock()
		return p.resourceMetadata, nil
	}
	p.mu.RUnlock()

	u, err := url.Parse(p.serverURL)
	if err != nil {
		return nil, fmt.Errorf("parse server URL: %w", err)
	}

	// 2. Root-level discovery.
	rootURL := fmt.Sprintf("%s://%s/.well-known/oauth-protected-resource", u.Scheme, u.Host)
	meta, err := p.fetchProtectedResourceMetadata(ctx, rootURL)
	if err != nil {
		switch {
		case errors.Is(err, errDiscoveryNotFound) && u.Path != "":
			// 3. Path-prefix fallback on 404.
			prefix := path.Dir(u.Path)
			if prefix != "" && prefix != "/" && prefix != "." {
				prefixURL := fmt.Sprintf("%s://%s%s/.well-known/oauth-protected-resource", u.Scheme, u.Host, prefix)
				slog.Info("mcp-oauth: PRM root returned 404, trying path-prefix fallback", "url", prefixURL)
				meta, err = p.fetchProtectedResourceMetadata(ctx, prefixURL)
				if err != nil {
					if errors.Is(err, errDiscoveryNotFound) {
						// Server doesn't expose PRM — return nil gracefully.
						slog.Info("mcp-oauth: no Protected Resource Metadata found, no scope source available from endpoint")
						return nil, nil
					}
					return nil, err
				}
			} else {
				// No path prefix to try — server doesn't expose PRM.
				slog.Info("mcp-oauth: no Protected Resource Metadata found, no scope source available from endpoint")
				return nil, nil
			}
		case errors.Is(err, errDiscoveryNotFound):
			slog.Info("mcp-oauth: no Protected Resource Metadata found, no scope source available from endpoint")
			return nil, nil
		default:
			return nil, err
		}
	}

	// Cache under write lock.
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.resourceMetadata != nil {
		return p.resourceMetadata, nil
	}
	p.resourceMetadata = meta

	slog.Info("mcp-oauth: discovered Protected Resource Metadata",
		"resource", meta.Resource,
		"authorization_servers", meta.AuthorizationServers,
		"scopes_supported", meta.ScopesSupported)

	return meta, nil
}

// fetchProtectedResourceMetadata performs a single GET to fetch PRM from the given URL.
func (p *OAuthProvider) fetchProtectedResourceMetadata(ctx context.Context, metadataURL string) (*ProtectedResourceMetadata, error) {
	slog.Info("mcp-oauth: discovering Protected Resource Metadata", "url", metadataURL)

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, metadataURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/json")

	resp, err := p.client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("PRM discovery request failed: %w", err)
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}

	if resp.StatusCode == http.StatusNotFound {
		return nil, fmt.Errorf("%w: %s", errDiscoveryNotFound, metadataURL)
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("PRM discovery returned %d: %s", resp.StatusCode, body)
	}

	var meta ProtectedResourceMetadata
	if err := json.Unmarshal(body, &meta); err != nil {
		return nil, fmt.Errorf("parse PRM: %w", err)
	}

	return &meta, nil
}

// Discover fetches the OAuth Authorization Server metadata.
//
// Discovery order (first success wins):
//  0. Cache — returns immediately if metadata was already discovered.
//  1. PRM-guided OIDC — authorization_servers[0]/.well-known/openid-configuration
//  2. PRM-guided RFC 8414 — authorization_servers[0]/.well-known/oauth-authorization-server
//  3. RFC 8414 root — /.well-known/oauth-authorization-server on the server host
//  4. RFC 8414 path-prefix — /{prefix}/.well-known/oauth-authorization-server
//  5. OIDC root — /.well-known/openid-configuration on the server host
//
// Steps 1-2 are only attempted when a PRM with authorization_servers is provided.
// This handles Keycloak-style setups where the AS lives at a realm path
// (e.g. /auth/realms/mcp) that is unreachable via host-based discovery.
// The AS issuer host is validated against the server host before fetching.
func (p *OAuthProvider) Discover(ctx context.Context, prm *ProtectedResourceMetadata) (*OAuthServerMetadata, error) {
	// 1. Fast path: read-lock only for cache check — no HTTP under the lock.
	p.mu.RLock()
	if p.metadata != nil {
		defer p.mu.RUnlock()
		return p.metadata, nil
	}
	p.mu.RUnlock()

	u, err := url.Parse(p.serverURL)
	if err != nil {
		return nil, fmt.Errorf("parse server URL: %w", err)
	}

	// 1. PRM-guided discovery: if PRM declares an authorization_server, use it.
	// The AS issuer URL may differ from the MCP server URL (e.g. Keycloak realms),
	// but must be on a trusted host to prevent SSRF.
	if prm != nil && len(prm.AuthorizationServers) > 0 {
		asIssuer := prm.AuthorizationServers[0]
		asURL, parseErr := url.Parse(asIssuer)
		switch {
		case parseErr != nil:
			slog.Warn("mcp-oauth: invalid PRM authorization_server URL, skipping PRM-guided discovery",
				"issuer", asIssuer, "err", parseErr)
		case !isTrustedHost(asURL.Host, u.Host):
			slog.Warn("mcp-oauth: PRM authorization_server host not trusted, skipping PRM-guided discovery",
				"issuer_host", asURL.Host, "server_host", u.Host)
		default:
			meta, prmErr := p.discoverFromPRM(ctx, asIssuer)
			if prmErr == nil {
				if err := validateMetadataEndpoints(meta, u.Host); err != nil {
					return nil, err
				}
				// Only cache PRM-discovered metadata if:
				// (a) it has a registration_endpoint (DCR available), or
				// (b) we have a pre-registered client (DCR not needed).
				// Otherwise, fall through to server-host discovery — the MCP
				// server may expose a proxy/wrapper AS that adds DCR (e.g.
				// mcp-gmail wraps Google OAuth and provides its own
				// registration_endpoint at the server's path-prefix).
				p.mu.RLock()
				hasPreRegistered := p.preRegisteredClientID != ""
				p.mu.RUnlock()
				if meta.RegistrationEndpoint != "" || hasPreRegistered {
					return p.cacheMetadata(meta), nil
				}
				slog.Info("mcp-oauth: PRM-guided AS has no registration_endpoint and no pre-registered client, "+
					"falling back to server-host discovery",
					"issuer", asIssuer)
			} else {
				slog.Warn("mcp-oauth: PRM-guided AS discovery failed, falling back to server URL", "err", prmErr)
			}
		}
	}

	// 2. RFC 8414 root-level discovery.
	rootURL := fmt.Sprintf("%s://%s/.well-known/oauth-authorization-server", u.Scheme, u.Host)
	meta, err := p.fetchMetadata(ctx, rootURL)

	// 3. Path-prefix fallback only on explicit 404.
	if errors.Is(err, errDiscoveryNotFound) && u.Path != "" {
		prefix := path.Dir(u.Path)
		if prefix != "" && prefix != "/" && prefix != "." {
			prefixURL := fmt.Sprintf("%s://%s%s/.well-known/oauth-authorization-server", u.Scheme, u.Host, prefix)
			slog.Info("mcp-oauth: root discovery returned 404, trying path-prefix fallback", "url", prefixURL)
			meta, err = p.fetchMetadata(ctx, prefixURL)
		}
	}

	// 4. OIDC discovery fallback: if all RFC 8414 attempts returned 404,
	// try OpenID Connect Discovery 1.0 (MCP spec §2.3.1 SHOULD).
	if errors.Is(err, errDiscoveryNotFound) {
		oidcURL := fmt.Sprintf("%s://%s/.well-known/openid-configuration", u.Scheme, u.Host)
		slog.Info("mcp-oauth: RFC 8414 not found, trying OIDC discovery fallback", "url", oidcURL)
		meta, err = p.fetchMetadata(ctx, oidcURL)
	}

	if err != nil {
		return nil, err
	}

	// Validate that discovered endpoints belong to a trusted host (SSRF prevention).
	if err := validateMetadataEndpoints(meta, u.Host); err != nil {
		return nil, err
	}

	return p.cacheMetadata(meta), nil
}

// discoverFromPRM attempts AS metadata discovery using the issuer URL from
// PRM authorization_servers. Tries OIDC first, then RFC 8414.
func (p *OAuthProvider) discoverFromPRM(ctx context.Context, asIssuer string) (*OAuthServerMetadata, error) {
	base := strings.TrimRight(asIssuer, "/")

	// Try OIDC discovery on the AS issuer (Keycloak exposes this).
	oidcURL := base + "/.well-known/openid-configuration"
	slog.Info("mcp-oauth: trying PRM-guided AS discovery", "issuer", asIssuer, "url", oidcURL)
	meta, err := p.fetchMetadata(ctx, oidcURL)
	if err == nil {
		return meta, nil
	}

	// Try RFC 8414 on the AS issuer.
	asURL := base + "/.well-known/oauth-authorization-server"
	slog.Info("mcp-oauth: PRM-guided OIDC failed, trying RFC 8414 on AS issuer", "url", asURL)
	return p.fetchMetadata(ctx, asURL)
}

// cacheMetadata persists the discovered metadata under write-lock.
func (p *OAuthProvider) cacheMetadata(meta *OAuthServerMetadata) *OAuthServerMetadata {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.metadata != nil {
		return p.metadata
	}
	p.metadata = meta
	return meta
}

// fetchMetadata performs a single GET request to fetch OAuth metadata from the given URL.
func (p *OAuthProvider) fetchMetadata(ctx context.Context, metadataURL string) (*OAuthServerMetadata, error) {
	slog.Info("mcp-oauth: discovering", "url", metadataURL)

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, metadataURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/json")

	resp, err := p.client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("oauth discovery request failed: %w", err)
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}

	if resp.StatusCode == http.StatusNotFound {
		return nil, fmt.Errorf("%w: %s", errDiscoveryNotFound, metadataURL)
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("oauth discovery returned %d: %s", resp.StatusCode, body)
	}

	var meta OAuthServerMetadata
	if err := json.Unmarshal(body, &meta); err != nil {
		return nil, fmt.Errorf("parse oauth discovery: %w", err)
	}

	slog.Info("mcp-oauth: discovered", "issuer", meta.Issuer, "auth_endpoint", meta.AuthorizationEndpoint)
	return &meta, nil
}

// pickAuthMethod selects the best token_endpoint_auth_method from the list
// advertised by the server. Preference order: client_secret_post → client_secret_basic → none → "".
// Returns "" if no supported method is found (caller omits the field).
func pickAuthMethod(supported []string) string {
	for _, m := range supported {
		if m == "client_secret_post" {
			return "client_secret_post"
		}
	}
	for _, m := range supported {
		if m == "client_secret_basic" {
			return "client_secret_basic"
		}
	}
	for _, m := range supported {
		if m == "none" {
			return "none"
		}
	}
	if len(supported) > 0 {
		slog.Warn("mcp-oauth: server advertises unsupported auth methods, omitting token_endpoint_auth_method",
			"methods", supported)
	}
	return ""
}

// RegisterClient returns client credentials for the OAuth flow.
// If a pre-registered clientId is configured (via opencode.json oauth.clientId),
// it is used directly, skipping Dynamic Client Registration (RFC 7591).
// Otherwise, performs dynamic registration as before.
// Always re-registers if the callbackURL (redirect_uri) has changed, since
// the localhost callback server uses a random port each time.
func (p *OAuthProvider) RegisterClient(ctx context.Context, callbackURL string) (*OAuthClientRegistration, error) {
	// Copy potentially concurrently-updated fields under mutex to avoid data races.
	// RLock suffices here — we only read these fields.
	p.mu.RLock()
	preRegisteredClientID := p.preRegisteredClientID
	preRegisteredClientSecret := p.preRegisteredClientSecret
	serverKey := p.serverKey
	p.mu.RUnlock()

	// Priority 1: Use pre-registered client from config (skip dynamic registration entirely).
	if preRegisteredClientID != "" {
		slog.Info("mcp-oauth: using pre-registered client from config",
			"server", serverKey, "client_id", preRegisteredClientID)
		client := &OAuthClientRegistration{
			ClientID:     preRegisteredClientID,
			ClientSecret: preRegisteredClientSecret,
			RedirectURIs: []string{callbackURL},
			RedirectURI:  callbackURL,
		}
		// Use client_secret_post when a secret is provided (confidential client),
		// otherwise treat as public client (PKCE-only). doTokenRequest already
		// sends client_secret in the form body when auth method is client_secret_post.
		if preRegisteredClientSecret != "" {
			client.TokenEndpointAuthMethod = "client_secret_post"
		} else {
			client.TokenEndpointAuthMethod = "none"
		}
		// Persist so that ExchangeCode/RefreshAccessToken can find the client later.
		if err := p.store.SetClient(serverKey, client); err != nil {
			return nil, fmt.Errorf("mcp-oauth: persist pre-registered client: %w", err)
		}
		return client, nil
	}

	// Priority 2: Check if we already have a dynamically registered client
	// with the same redirect_uri. If the redirect_uri changed (different port),
	// we must re-register.
	if client := p.store.GetClient(p.serverKey); client != nil {
		if client.RedirectURI == callbackURL {
			return client, nil
		}
		slog.Info("mcp-oauth: redirect_uri changed, re-registering client",
			"server", p.serverKey, "old", client.RedirectURI, "new", callbackURL)
	}

	meta, err := p.Discover(ctx, nil)
	if err != nil {
		return nil, err
	}

	if meta.RegistrationEndpoint == "" {
		return nil, fmt.Errorf("server does not support dynamic client registration")
	}

	// Pick the best token_endpoint_auth_method from what the server supports.
	authMethod := pickAuthMethod(meta.TokenEndpointAuthMethodsSupported)

	regReq := map[string]any{
		"client_name":    "Shadow",
		"redirect_uris":  []string{callbackURL},
		"grant_types":    []string{"authorization_code", "refresh_token"},
		"response_types": []string{"code"},
	}
	if authMethod != "" {
		regReq["token_endpoint_auth_method"] = authMethod
	}

	slog.Info("mcp-oauth: registering client",
		"server", p.serverKey,
		"auth_method_requested", authMethod,
		"server_methods_supported", meta.TokenEndpointAuthMethodsSupported)

	body, err := json.Marshal(regReq)
	if err != nil {
		return nil, err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, meta.RegistrationEndpoint,
		bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")

	resp, err := p.client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("client registration failed: %w", err)
	}
	defer resp.Body.Close()

	respBody, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}

	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusCreated {
		return nil, fmt.Errorf("client registration returned %d: %s", resp.StatusCode, respBody)
	}

	var client OAuthClientRegistration
	if err := json.Unmarshal(respBody, &client); err != nil {
		return nil, fmt.Errorf("parse client registration: %w", err)
	}

	// Store the redirect_uri so we can detect when it changes (port changes)
	client.RedirectURI = callbackURL

	slog.Info("mcp-oauth: client registered",
		"server", p.serverKey,
		"client_id", client.ClientID,
		"has_secret", client.ClientSecret != "",
		"auth_method", client.TokenEndpointAuthMethod)

	if err := p.store.SetClient(p.serverKey, &client); err != nil {
		return nil, fmt.Errorf("persist client registration: %w", err)
	}

	return &client, nil
}

// GenerateAuthURL builds the authorization URL for the browser.
// Returns the URL and the state parameter for CSRF validation.
//
// Scope resolution order (first non-empty wins):
//  1. challengedScope from WWW-Authenticate header (authoritative per MCP spec)
//  2. scopes_supported from Protected Resource Metadata (RFC 9728)
//  3. empty (no scope parameter)
func (p *OAuthProvider) GenerateAuthURL(ctx context.Context, callbackURL string) (authURL string, state string, err error) {
	// Discover Protected Resource Metadata (RFC 9728) first — this tells us
	// which scopes the MCP server requires. Non-fatal if not available.
	prm, prmErr := p.DiscoverProtectedResource(ctx)
	if prmErr != nil {
		slog.Warn("mcp-oauth: PRM discovery failed, continuing without it", "err", prmErr)
	}

	meta, err := p.Discover(ctx, prm)
	if err != nil {
		return "", "", err
	}

	client, err := p.RegisterClient(ctx, callbackURL)
	if err != nil {
		return "", "", err
	}

	// Generate PKCE code verifier and challenge
	verifier, challenge, err := generatePKCE()
	if err != nil {
		return "", "", fmt.Errorf("generate PKCE: %w", err)
	}

	// Store verifier for later exchange
	if err := p.store.SetCodeVerifier(p.serverKey, verifier); err != nil {
		return "", "", fmt.Errorf("store code verifier: %w", err)
	}

	// Generate state for CSRF protection
	stateBytes := make([]byte, 16)
	if _, err := rand.Read(stateBytes); err != nil {
		return "", "", err
	}
	state = base64.RawURLEncoding.EncodeToString(stateBytes)

	// Persist state so the callback can validate it (anti-CSRF)
	if err := p.store.SetState(p.serverKey, state); err != nil {
		return "", "", fmt.Errorf("store state: %w", err)
	}

	// Build URL
	params := url.Values{
		"response_type":         {"code"},
		"client_id":             {client.ClientID},
		"redirect_uri":          {callbackURL},
		"code_challenge":        {challenge},
		"code_challenge_method": {"S256"},
		"state":                 {state},
	}

	// Resolve scope: challenged (401) > PRM scopes_supported > empty.
	scope := p.resolveScope(prm)
	if scope != "" {
		params.Set("scope", scope)
	}

	// Include resource parameter per RFC 9728 / MCP spec. This binds the
	// token to the specific MCP server (audience), preventing confused deputy
	// attacks where a token issued for one resource server is replayed at another.
	// Resolution: PRM resource (canonical) > challenged resource from 401.
	if prm != nil && prm.Resource != "" {
		params.Set("resource", prm.Resource)
	} else {
		p.mu.RLock()
		cr := p.challengedResource
		p.mu.RUnlock()
		if cr != "" {
			params.Set("resource", cr)
		}
	}

	authURL = meta.AuthorizationEndpoint + "?" + params.Encode()
	return authURL, state, nil
}

// resolveScope determines the scope string for the authorization request.
// Priority (first non-empty wins):
//  1. challengedScope from WWW-Authenticate header (authoritative per MCP spec)
//  2. PRM scopes_supported (RFC 9728)
func (p *OAuthProvider) resolveScope(prm *ProtectedResourceMetadata) string {
	p.mu.RLock()
	challenged := p.challengedScope
	p.mu.RUnlock()

	// Priority 1: WWW-Authenticate challenge scope (authoritative per spec).
	if challenged != "" {
		slog.Info("mcp-oauth: using scope from WWW-Authenticate challenge", "scope", challenged)
		return challenged
	}

	// Priority 2: PRM scopes_supported (canonical per MCP spec).
	if prm != nil && len(prm.ScopesSupported) > 0 {
		scope := strings.Join(prm.ScopesSupported, " ")
		slog.Info("mcp-oauth: using scopes from Protected Resource Metadata", "scope", scope)
		return scope
	}

	return ""
}

// ExchangeCode exchanges an authorization code for tokens.
func (p *OAuthProvider) ExchangeCode(ctx context.Context, code, callbackURL string) (*OAuthToken, error) {
	client := p.store.GetClient(p.serverKey)
	if client == nil {
		return nil, fmt.Errorf("no registered client for %s", p.serverKey)
	}

	verifier := p.store.GetCodeVerifier(p.serverKey)
	if verifier == "" {
		return nil, fmt.Errorf("no PKCE code verifier for %s", p.serverKey)
	}

	// Clear verifier after use
	defer p.store.ClearCodeVerifier(p.serverKey)

	form := url.Values{
		"grant_type":    {"authorization_code"},
		"code":          {code},
		"redirect_uri":  {callbackURL},
		"client_id":     {client.ClientID},
		"code_verifier": {verifier},
	}

	// Include client_secret according to token_endpoint_auth_method.
	p.applyClientAuth(form, client)

	token, err := p.doTokenRequest(ctx, form, client)
	if err != nil {
		return nil, fmt.Errorf("token exchange: %w", err)
	}

	slog.Info("mcp-oauth: token obtained", "server", p.serverKey)
	return token, nil
}

// RefreshAccessToken uses the refresh token to get a new access token.
func (p *OAuthProvider) RefreshAccessToken(refreshToken string) (*OAuthToken, error) {
	client := p.store.GetClient(p.serverKey)
	if client == nil {
		return nil, fmt.Errorf("no registered client for %s", p.serverKey)
	}

	form := url.Values{
		"grant_type":    {"refresh_token"},
		"refresh_token": {refreshToken},
		"client_id":     {client.ClientID},
	}

	// Include client_secret only for client_secret_post (same as ExchangeCode).
	p.applyClientAuth(form, client)

	token, err := p.doTokenRequest(context.Background(), form, client)
	if err != nil {
		return nil, fmt.Errorf("token refresh: %w", err)
	}

	// If server didn't return a new refresh token, keep the old one.
	// Copy the token before mutating to avoid a data race with concurrent
	// readers of the stored token (e.g. GetAccessToken).
	if token.RefreshToken == "" {
		updated := *token
		updated.RefreshToken = refreshToken
		if err := p.store.SetToken(p.serverKey, &updated); err != nil {
			slog.Warn("mcp-oauth: failed to persist refreshed token", "err", err)
		}
		token = &updated
	}

	slog.Info("mcp-oauth: token refreshed", "server", p.serverKey)
	return token, nil
}

// applyClientAuth configures client authentication on the form values
// according to the token_endpoint_auth_method.
// - client_secret_post: sends client_secret in the form body.
// - client_secret_basic: handled by doTokenRequest (sets Authorization header).
// - none/"": public client, no credentials sent.
func (p *OAuthProvider) applyClientAuth(form url.Values, client *OAuthClientRegistration) {
	if client.ClientSecret != "" && client.TokenEndpointAuthMethod == "client_secret_post" {
		form.Set("client_secret", client.ClientSecret)
	}
	// client_secret_basic is applied as a Basic Auth header in doTokenRequest.
}

// doTokenRequest performs a POST to the token endpoint with the given form
// parameters, parses the response into an OAuthToken, and persists it.
// Shared by ExchangeCode and RefreshAccessToken.
func (p *OAuthProvider) doTokenRequest(ctx context.Context, form url.Values, client *OAuthClientRegistration) (*OAuthToken, error) {
	meta, err := p.Discover(ctx, nil)
	if err != nil {
		return nil, err
	}

	// Include resource parameter per RFC 9728 / MCP spec §2.3.2.
	// The resource binds the token to the specific MCP server, preventing
	// confused deputy attacks. Applied to both code exchange and refresh.
	// Resolution: PRM resource (canonical) > challenged resource from 401.
	p.mu.RLock()
	prm := p.resourceMetadata
	challenged := p.challengedResource
	p.mu.RUnlock()

	var resource string
	if prm != nil && prm.Resource != "" {
		resource = prm.Resource
	} else if challenged != "" {
		resource = challenged
	}
	if resource != "" {
		form.Set("resource", resource)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, meta.TokenEndpoint,
		strings.NewReader(form.Encode()))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Accept", "application/json")

	// client_secret_basic: send credentials via HTTP Basic Auth header (RFC 6749 §2.3.1).
	if client.ClientSecret != "" && client.TokenEndpointAuthMethod == "client_secret_basic" {
		req.SetBasicAuth(client.ClientID, client.ClientSecret)
	}

	resp, err := p.client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("request failed: %w", err)
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("returned %d: %s", resp.StatusCode, body)
	}

	var tokenResp OAuthTokenResponse
	if err := json.Unmarshal(body, &tokenResp); err != nil {
		return nil, fmt.Errorf("parse response: %w", err)
	}

	if tokenResp.Error != "" {
		return nil, fmt.Errorf("%s — %s", tokenResp.Error, tokenResp.ErrorDesc)
	}

	token := &OAuthToken{
		AccessToken:  tokenResp.AccessToken,
		RefreshToken: tokenResp.RefreshToken,
		TokenType:    tokenResp.TokenType,
		Scope:        tokenResp.Scope,
		ClientID:     client.ClientID,
	}

	if tokenResp.ExpiresIn > 0 {
		token.ExpiresAt = time.Now().Add(time.Duration(tokenResp.ExpiresIn) * time.Second).Unix()
	}

	if err := p.store.SetToken(p.serverKey, token); err != nil {
		return nil, fmt.Errorf("persist oauth token: %w", err)
	}

	return token, nil
}

// AuthStatus returns a human-readable status of the OAuth state.
type AuthStatus struct {
	Authenticated bool   `json:"authenticated"`
	ExpiresAt     int64  `json:"expires_at,omitempty"` // unix timestamp, 0 = never
	NeedsRefresh  bool   `json:"needs_refresh"`
	ClientID      string `json:"client_id,omitempty"`
}

// OAuthStatus holds auth status info for API responses.
type OAuthStatus struct {
	Key           string `json:"key"`
	Authenticated bool   `json:"authenticated"`
	ExpiresAt     int64  `json:"expires_at,omitempty"`
	NeedsRefresh  bool   `json:"needs_refresh"`
	OAuthSupported bool   `json:"oauth_supported"`
}

// Status returns the current auth status for this server.
func (p *OAuthProvider) Status() AuthStatus {
	token := p.store.GetToken(p.serverKey)
	if token == nil {
		return AuthStatus{Authenticated: false}
	}

	return AuthStatus{
		Authenticated: !token.IsExpired(0),
		ExpiresAt:     token.ExpiresAt,
		NeedsRefresh:  token.IsExpired(oauthTokenExpiryMargin),
		ClientID:      token.ClientID,
	}
}

// ── WWW-Authenticate parsing ────────────────────────────────────────────────

// WWWAuthChallenge holds the parameters extracted from a
// "WWW-Authenticate: Bearer" challenge (RFC 6750 §3, MCP spec §2.3.2).
type WWWAuthChallenge struct {
	Scheme   string // e.g. "Bearer"
	Resource string // resource indicator (RFC 8707)
	Scope    string // space-separated scope list
}

// ParseWWWAuthenticate extracts the Bearer challenge from a
// WWW-Authenticate header value. If multiple challenges are present
// (e.g. "Basic realm=x, Bearer scope=y"), it scans for the Bearer
// scheme specifically. It parses key="value" parameters, handling
// quoted strings and bare tokens per RFC 7235.
//
// Example input:
//
//	Bearer resource="https://mcp.example.com", scope="read write"
func ParseWWWAuthenticate(header string) WWWAuthChallenge {
	var ch WWWAuthChallenge

	header = strings.TrimSpace(header)
	if header == "" {
		return ch
	}

	// Split scheme from parameters: "Bearer key=val, key=val"
	// If the first scheme isn't Bearer, scan for it.
	scheme, params, _ := strings.Cut(header, " ")
	if !strings.EqualFold(scheme, "Bearer") {
		// Look for a Bearer challenge after a comma. Tolerate missing
		// trailing space (e.g. ", Bearer" at end-of-string or ", Bearer,").
		idx := -1
		lower := strings.ToLower(header)
		for _, sep := range []string{", bearer", ",bearer"} {
			if i := strings.Index(lower, sep); i >= 0 {
				idx = i + strings.Index(lower[i:], "bearer")
				break
			}
		}
		if idx < 0 {
			// No Bearer challenge found at all — return with original scheme.
			ch.Scheme = scheme
			return ch
		}
		// Re-parse from the Bearer position.
		scheme, params, _ = strings.Cut(header[idx:], " ")
	}
	ch.Scheme = scheme

	// Parse key=value pairs (comma-separated, values may be quoted).
	for params != "" {
		params = strings.TrimLeft(params, " ,")
		if params == "" {
			break
		}

		key, rest, _ := strings.Cut(params, "=")
		key = strings.TrimSpace(key)
		if rest == "" {
			break
		}

		var value string
		rest = strings.TrimLeft(rest, " ")
		if len(rest) > 0 && rest[0] == '"' {
			// Quoted string — find closing quote (handle escaped quotes).
			end := 1
			for end < len(rest) {
				if rest[end] == '\\' && end+1 < len(rest) {
					end += 2
					continue
				}
				if rest[end] == '"' {
					break
				}
				end++
			}
			if end < len(rest) {
				value = rest[1:end]
				rest = rest[end+1:]
			} else {
				// Unterminated quote — take everything.
				value = rest[1:]
				rest = ""
			}
		} else {
			// Bare token — until comma or end.
			idx := strings.IndexByte(rest, ',')
			if idx >= 0 {
				value = strings.TrimSpace(rest[:idx])
				rest = rest[idx+1:]
			} else {
				value = strings.TrimSpace(rest)
				rest = ""
			}
		}

		switch strings.ToLower(key) {
		case "resource":
			ch.Resource = value
		case "scope":
			ch.Scope = value
		}

		params = rest
	}

	return ch
}

// ── PKCE helpers ────────────────────────────────────────────────────────────

// generatePKCE creates a code verifier and its S256 challenge.
func generatePKCE() (verifier, challenge string, err error) {
	// Generate 32 random bytes for the verifier (43 chars base64url)
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", "", err
	}
	verifier = base64.RawURLEncoding.EncodeToString(b)

	// S256: SHA256(verifier) base64url-encoded
	h := sha256.Sum256([]byte(verifier))
	challenge = base64.RawURLEncoding.EncodeToString(h[:])

	return verifier, challenge, nil
}

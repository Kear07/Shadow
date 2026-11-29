package mcp

import (
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"sync"
	"time"
)

// OAuthToken represents a stored OAuth token for an MCP server.
type OAuthToken struct {
	AccessToken  string `json:"access_token"`
	RefreshToken string `json:"refresh_token,omitempty"`
	TokenType    string `json:"token_type"`
	ExpiresAt    int64  `json:"expires_at"` // unix timestamp
	Scope        string `json:"scope,omitempty"`
	ClientID     string `json:"client_id"`
}

// IsExpired returns true if the token has expired (or will expire within the
// given margin). A zero ExpiresAt means the token never expires.
func (t OAuthToken) IsExpired(margin time.Duration) bool {
	if t.ExpiresAt == 0 {
		return false
	}
	return time.Now().Add(margin).Unix() >= t.ExpiresAt
}

// OAuthClientRegistration holds the dynamically registered OAuth client info.
type OAuthClientRegistration struct {
	ClientID                string   `json:"client_id"`
	ClientSecret            string   `json:"client_secret,omitempty"`
	RedirectURIs            []string `json:"redirect_uris,omitempty"`
	RedirectURI             string   `json:"redirect_uri,omitempty"` // last-used redirect_uri for cache invalidation
	TokenEndpointAuthMethod string   `json:"token_endpoint_auth_method,omitempty"`
}

// LogValue implements slog.LogValuer so that sensitive fields (client_secret)
// are redacted when the struct is passed to any slog call.
func (c OAuthClientRegistration) LogValue() slog.Value {
	return slog.GroupValue(
		slog.String("client_id", c.ClientID),
		slog.Bool("has_secret", c.ClientSecret != ""),
		slog.String("auth_method", c.TokenEndpointAuthMethod),
		slog.String("redirect_uri", c.RedirectURI),
	)
}

// LogValue implements slog.LogValuer so that sensitive fields (access_token,
// refresh_token) are redacted when the struct is passed to any slog call.
func (t OAuthToken) LogValue() slog.Value {
	return slog.GroupValue(
		slog.Bool("has_access_token", t.AccessToken != ""),
		slog.Bool("has_refresh_token", t.RefreshToken != ""),
		slog.String("token_type", t.TokenType),
		slog.Int64("expires_at", t.ExpiresAt),
		slog.String("client_id", t.ClientID),
	)
}

// OAuthStoreEntry holds all OAuth state for one MCP server.
type OAuthStoreEntry struct {
	Token        *OAuthToken              `json:"token,omitempty"`
	Client       *OAuthClientRegistration `json:"client,omitempty"`
	CodeVerifier string                   `json:"code_verifier,omitempty"` // PKCE, transient
	State        string                   `json:"state,omitempty"`         // CSRF state, transient
}

// OAuthStore persists OAuth tokens and client registrations for MCP servers.
// Thread-safe. Stored in ~/.shadow/mcp-auth.json.
type OAuthStore struct {
	mu   sync.RWMutex
	path string
	data map[string]*OAuthStoreEntry // keyed by MCP server key
}

// NewOAuthStore creates or loads the OAuth store from the given directory.
func NewOAuthStore(storeDir string) *OAuthStore {
	s := &OAuthStore{
		path: filepath.Join(storeDir, "mcp-auth.json"),
		data: make(map[string]*OAuthStoreEntry),
	}
	s.load()
	return s
}

// GetToken returns the stored token for a server key, or nil.
func (s *OAuthStore) GetToken(key string) *OAuthToken {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if entry, ok := s.data[key]; ok {
		return entry.Token
	}
	return nil
}

// SetToken stores a token for a server key and persists to disk.
func (s *OAuthStore) SetToken(key string, token *OAuthToken) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	entry := s.getOrCreate(key)
	entry.Token = token
	return s.save()
}

// GetClient returns the stored client registration for a server key, or nil.
func (s *OAuthStore) GetClient(key string) *OAuthClientRegistration {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if entry, ok := s.data[key]; ok {
		return entry.Client
	}
	return nil
}

// SetClient stores a client registration for a server key and persists.
func (s *OAuthStore) SetClient(key string, client *OAuthClientRegistration) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	entry := s.getOrCreate(key)
	entry.Client = client
	return s.save()
}

// SetCodeVerifier stores the PKCE code verifier (transient, used during auth flow).
func (s *OAuthStore) SetCodeVerifier(key string, verifier string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	entry := s.getOrCreate(key)
	entry.CodeVerifier = verifier
	return s.save()
}

// GetCodeVerifier returns the stored PKCE code verifier.
func (s *OAuthStore) GetCodeVerifier(key string) string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if entry, ok := s.data[key]; ok {
		return entry.CodeVerifier
	}
	return ""
}

// ClearCodeVerifier removes the transient PKCE code verifier after use.
func (s *OAuthStore) ClearCodeVerifier(key string) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if entry, ok := s.data[key]; ok {
		entry.CodeVerifier = ""
		_ = s.save()
	}
}

// SetState stores the OAuth state parameter for CSRF validation.
func (s *OAuthStore) SetState(key string, state string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	entry := s.getOrCreate(key)
	entry.State = state
	return s.save()
}

// GetState returns the stored OAuth state parameter.
func (s *OAuthStore) GetState(key string) string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if entry, ok := s.data[key]; ok {
		return entry.State
	}
	return ""
}

// ClearState removes the transient OAuth state after validation.
func (s *OAuthStore) ClearState(key string) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if entry, ok := s.data[key]; ok {
		entry.State = ""
		_ = s.save()
	}
}

// Delete removes all OAuth state for a server key.
func (s *OAuthStore) Delete(key string) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	delete(s.data, key)
	return s.save()
}

// Keys returns all server keys that have stored OAuth state.
func (s *OAuthStore) Keys() []string {
	s.mu.RLock()
	defer s.mu.RUnlock()

	keys := make([]string, 0, len(s.data))
	for k := range s.data {
		keys = append(keys, k)
	}
	return keys
}

// getOrCreate returns the entry for a key, creating it if necessary.
// Caller must hold the write lock.
func (s *OAuthStore) getOrCreate(key string) *OAuthStoreEntry {
	entry, ok := s.data[key]
	if !ok {
		entry = &OAuthStoreEntry{}
		s.data[key] = entry
	}
	return entry
}

// load reads the store from disk. Called once at creation.
func (s *OAuthStore) load() {
	data, err := os.ReadFile(s.path)
	if err != nil {
		if !os.IsNotExist(err) {
			slog.Warn("mcp-oauth: failed to read store", "path", s.path, "err", err)
		}
		return
	}

	if err := json.Unmarshal(data, &s.data); err != nil {
		slog.Warn("mcp-oauth: failed to parse store", "path", s.path, "err", err)
		s.data = make(map[string]*OAuthStoreEntry)
	}
}

// save persists the store to disk. Caller must hold the write lock.
func (s *OAuthStore) save() error {
	data, err := json.MarshalIndent(s.data, "", "  ")
	if err != nil {
		return fmt.Errorf("marshal oauth store: %w", err)
	}

	dir := filepath.Dir(s.path)
	if err := os.MkdirAll(dir, 0700); err != nil {
		return fmt.Errorf("create oauth store dir: %w", err)
	}

	if err := os.WriteFile(s.path, data, 0600); err != nil {
		return fmt.Errorf("write oauth store: %w", err)
	}

	slog.Debug("mcp-oauth: store saved", "path", s.path)
	return nil
}

package api

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"
)

// ──────────────────────────────────────────────────────────────────────────────
// Token Rotation — TOTP-like with shared seed
// ──────────────────────────────────────────────────────────────────────────────
//
// The launcher generates a single-use bootstrap token and passes it to the Go
// backend via env var. The frontend exchanges the bootstrap for a short-lived
// HMAC-derived token that rotates every 30 seconds.
//
// Flow:
//   1. Launcher: bootstrap = randomBytes(32).toString('hex')
//   2. Go: receives bootstrap via GHOST_AUTH_TOKEN env var
//   3. Go: generates a 32-byte seed internally (never leaves the process)
//   4. Frontend: POST /auth/token { bootstrap } → { token, expires_in }
//   5. Frontend: uses token as Bearer for all requests, refreshes before expiry
//   6. Go: derives expected token from seed + time window, accepts current + previous
//
// The bootstrap is only a way in: it stops working after the bootstrap TTL,
// so a leaked bootstrap (process env, log, screenshot) does not grant access
// forever. After that, only the rotating token works.

const (
	tokenWindowDuration = 30 * time.Second
	tokenGracePeriod    = 1  // accept current + 1 previous window
	refreshGracePeriod  = 10 // 10 * 30s = 5 minutes (for /auth/token refresh after sleep)

	// defaultBootstrapTTL is how long the launcher's bootstrap can be exchanged
	// for a session token, counted from the rotator's creation. It has to cover
	// the first run (npm install can take a while before the frontend loads) and
	// a reload later in the same session: the bootstrap is the only way back in
	// once the rotating token is lost, so a short deadline breaks the app.
	// Override with SHADOW_BOOTSTRAP_TTL (Go duration, e.g. "2h", "30m").
	defaultBootstrapTTL = 12 * time.Hour
)

// TokenRotator manages the lifecycle of rotating auth tokens.
type TokenRotator struct {
	seed              [32]byte
	bootstrap         string
	bootstrapIssuedAt time.Time
	bootstrapTTL      time.Duration
	used              bool
	mu                sync.Mutex
	nowFunc           func() time.Time
}

// NewTokenRotator creates a rotator with a fresh random seed.
func NewTokenRotator(bootstrap string) (*TokenRotator, error) {
	var seed [32]byte
	if _, err := rand.Read(seed[:]); err != nil {
		return nil, fmt.Errorf("authtoken: failed to generate seed: %w", err)
	}
	return &TokenRotator{
		seed:              seed,
		bootstrap:         bootstrap,
		bootstrapIssuedAt: time.Now(),
		bootstrapTTL:      bootstrapTTLFromEnv(),
		nowFunc:           time.Now,
	}, nil
}

// bootstrapTTLFromEnv reads SHADOW_BOOTSTRAP_TTL and falls back to the default
// when it is empty or not a positive Go duration.
func bootstrapTTLFromEnv() time.Duration {
	raw := strings.TrimSpace(os.Getenv("SHADOW_BOOTSTRAP_TTL"))
	if raw == "" {
		return defaultBootstrapTTL
	}
	ttl, err := time.ParseDuration(raw)
	if err != nil || ttl <= 0 {
		slog.Warn("authtoken: invalid SHADOW_BOOTSTRAP_TTL, using default",
			"value", raw,
			"default", defaultBootstrapTTL,
		)
		return defaultBootstrapTTL
	}
	return ttl
}

// ExchangeBootstrap validates the bootstrap token and returns a derived token.
// The bootstrap can be re-exchanged (recovery after a reload) until its deadline.
func (tr *TokenRotator) ExchangeBootstrap(candidate string) (token string, expiresIn int, ok bool) {
	tr.mu.Lock()
	defer tr.mu.Unlock()

	if tr.bootstrap == "" {
		return "", 0, false
	}
	if tr.bootstrapExpiredLocked() {
		return "", 0, false
	}

	candidateHash := sha256.Sum256([]byte(candidate))
	expectedHash := sha256.Sum256([]byte(tr.bootstrap))
	if !hmac.Equal(candidateHash[:], expectedHash[:]) {
		return "", 0, false
	}

	tr.used = true
	token, expiresIn = tr.currentToken()
	return token, expiresIn, true
}

// CurrentToken returns the current derived token and seconds until expiry.
func (tr *TokenRotator) CurrentToken() (string, int) {
	return tr.currentToken()
}

// ValidateToken checks if a token matches the current or previous window.
func (tr *TokenRotator) ValidateToken(candidate string) bool {
	now := tr.nowFunc()
	window := now.Unix() / int64(tokenWindowDuration.Seconds())

	candidateBytes, err := hex.DecodeString(candidate)
	if err != nil || len(candidateBytes) != sha256.Size {
		return false
	}

	for i := int64(-1); i <= int64(tokenGracePeriod); i++ {
		expected := tr.deriveToken(window - i)
		if hmac.Equal(candidateBytes, expected) {
			return true
		}
	}
	return false
}

// ValidateTokenForRefresh is like ValidateToken but with a wider grace window.
// Used ONLY by the /auth/token refresh endpoint (recovery after sleep/idle).
func (tr *TokenRotator) ValidateTokenForRefresh(candidate string) bool {
	now := tr.nowFunc()
	window := now.Unix() / int64(tokenWindowDuration.Seconds())

	candidateBytes, err := hex.DecodeString(candidate)
	if err != nil || len(candidateBytes) != sha256.Size {
		return false
	}

	for i := int64(-1); i <= int64(refreshGracePeriod); i++ {
		expected := tr.deriveToken(window - i)
		if hmac.Equal(candidateBytes, expected) {
			return true
		}
	}
	return false
}

// IsBootstrapUsed returns whether the bootstrap token has been consumed.
func (tr *TokenRotator) IsBootstrapUsed() bool {
	tr.mu.Lock()
	defer tr.mu.Unlock()
	return tr.used
}

// BootstrapExpired reports whether the bootstrap token is past its deadline.
func (tr *TokenRotator) BootstrapExpired() bool {
	tr.mu.Lock()
	defer tr.mu.Unlock()
	return tr.bootstrap != "" && tr.bootstrapExpiredLocked()
}

// bootstrapExpiredLocked reports whether the bootstrap deadline has passed.
// Must be called with mu held.
func (tr *TokenRotator) bootstrapExpiredLocked() bool {
	return tr.nowFunc().Sub(tr.bootstrapIssuedAt) > tr.bootstrapTTL
}

func (tr *TokenRotator) currentToken() (string, int) {
	now := tr.nowFunc()
	windowSecs := int64(tokenWindowDuration.Seconds())
	window := now.Unix() / windowSecs

	token := tr.deriveToken(window)

	elapsed := now.Unix() % windowSecs
	remaining := windowSecs - elapsed

	return hex.EncodeToString(token), int(remaining)
}

func (tr *TokenRotator) deriveToken(window int64) []byte {
	msg := fmt.Appendf(nil, "%d", window)
	mac := hmac.New(sha256.New, tr.seed[:])
	mac.Write(msg)
	return mac.Sum(nil)
}

// ──────────────────────────────────────────────────────────────────────────────
// HTTP handler: POST /auth/token
// ──────────────────────────────────────────────────────────────────────────────

type tokenExchangeRequest struct {
	Bootstrap string `json:"bootstrap,omitempty"`
}

type tokenExchangeResponse struct {
	Token     string `json:"token"`
	ExpiresIn int    `json:"expires_in"`
}

// HandleTokenExchange returns a handler for POST /auth/token.
func HandleTokenExchange(rotator *TokenRotator) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")

		var req tokenExchangeRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err == nil && req.Bootstrap != "" {
			token, expiresIn, ok := rotator.ExchangeBootstrap(req.Bootstrap)
			if !ok {
				reason := "invalid bootstrap"
				if rotator.BootstrapExpired() {
					reason = "bootstrap expired"
				}
				slog.Warn("auth-token: bootstrap exchange rejected",
					"remote", r.RemoteAddr,
					"reason", reason,
				)
				w.WriteHeader(http.StatusUnauthorized)
				_ = json.NewEncoder(w).Encode(map[string]string{"error": reason})
				return
			}
			slog.Info("auth-token: bootstrap exchanged successfully")
			_ = json.NewEncoder(w).Encode(tokenExchangeResponse{Token: token, ExpiresIn: expiresIn})
			return
		}

		auth := r.Header.Get("Authorization")
		if auth == "" || len(auth) < 8 || auth[:7] != "Bearer " {
			w.WriteHeader(http.StatusUnauthorized)
			_ = json.NewEncoder(w).Encode(map[string]string{"error": "unauthorized"})
			return
		}

		bearerToken := auth[7:]
		if !rotator.ValidateTokenForRefresh(bearerToken) {
			slog.Warn("auth-token: refresh rejected (invalid token)",
				"remote", r.RemoteAddr,
			)
			w.WriteHeader(http.StatusUnauthorized)
			_ = json.NewEncoder(w).Encode(map[string]string{"error": "unauthorized"})
			return
		}

		token, expiresIn := rotator.CurrentToken()
		_ = json.NewEncoder(w).Encode(tokenExchangeResponse{Token: token, ExpiresIn: expiresIn})
	}
}

// TokenAuthMiddleware validates Bearer tokens on all requests except exempt paths.
// When rotator is nil, all requests are allowed (backward compat — no GHOST_AUTH_TOKEN set).
func TokenAuthMiddleware(rotator *TokenRotator, exemptPaths map[string]bool) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		if rotator == nil {
			return next
		}
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if exemptPaths[r.URL.Path] {
				next.ServeHTTP(w, r)
				return
			}

			// SSE endpoint: a native EventSource cannot send an Authorization
			// header, so /event also accepts the token as ?token=. The token is
			// read here and stripped from the request before the handler runs, so
			// no handler, log line or metric downstream ever sees it.
			if r.URL.Path == "/event" && r.Method == http.MethodGet {
				if q := r.URL.Query(); q.Get("token") != "" {
					if !rotator.ValidateToken(q.Get("token")) {
						w.WriteHeader(http.StatusUnauthorized)
						_ = json.NewEncoder(w).Encode(map[string]string{"error": "token expired"})
						return
					}
					q.Del("token")
					r.URL.RawQuery = q.Encode()
					next.ServeHTTP(w, r)
					return
				}
			}

			auth := r.Header.Get("Authorization")
			if auth == "" || len(auth) < 8 || auth[:7] != "Bearer " {
				w.WriteHeader(http.StatusUnauthorized)
				_ = json.NewEncoder(w).Encode(map[string]string{"error": "unauthorized"})
				return
			}

			if !rotator.ValidateToken(auth[7:]) {
				w.WriteHeader(http.StatusUnauthorized)
				_ = json.NewEncoder(w).Encode(map[string]string{"error": "token expired"})
				return
			}

			next.ServeHTTP(w, r)
		})
	}
}

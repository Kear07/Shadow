package mcp

import (
	"context"
	"fmt"
	"html"
	"log/slog"
	"net"
	"net/http"
	"sync"
	"time"
)

// OAuthCallbackServer is a temporary localhost HTTP server that captures
// the OAuth authorization code redirect from the user's browser.
//
// Flow:
//  1. Start() picks a random port and begins listening.
//  2. The authorization URL redirects the browser to http://localhost:<port>/callback.
//  3. WaitForCode() blocks until the code arrives or the context is cancelled.
//  4. Close() shuts down the server.
type OAuthCallbackServer struct {
	mu       sync.Mutex
	server   *http.Server
	listener net.Listener
	port     int

	codeCh   chan callbackResult
	sendOnce sync.Once // ensures only one result is sent on codeCh
}

type callbackResult struct {
	code  string
	state string
	err   error
}

// NewOAuthCallbackServer creates a new callback server (not yet listening).
func NewOAuthCallbackServer() *OAuthCallbackServer {
	return &OAuthCallbackServer{
		codeCh: make(chan callbackResult, 1),
	}
}

// Start begins listening on a random port. Returns the full callback URL.
func (s *OAuthCallbackServer) Start() (callbackURL string, err error) {
	// Listen on a random available port
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return "", fmt.Errorf("listen: %w", err)
	}

	s.mu.Lock()
	s.listener = listener
	s.port = listener.Addr().(*net.TCPAddr).Port
	s.mu.Unlock()

	callbackURL = fmt.Sprintf("http://localhost:%d/callback", s.port)

	mux := http.NewServeMux()
	mux.HandleFunc("/callback", s.handleCallback)

	s.server = &http.Server{
		Handler:      mux,
		ReadTimeout:  30 * time.Second,
		WriteTimeout: 30 * time.Second,
	}

	go func() {
		if err := s.server.Serve(listener); err != nil && err != http.ErrServerClosed {
			slog.Warn("mcp-oauth: callback server error", "err", err)
			s.trySend(callbackResult{err: err})
		}
	}()

	slog.Info("mcp-oauth: callback server started", "port", s.port, "url", callbackURL)
	return callbackURL, nil
}

// Port returns the port the server is listening on.
func (s *OAuthCallbackServer) Port() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.port
}

// WaitForCode blocks until the authorization code is received or context is done.
// Returns the code and state parameter.
func (s *OAuthCallbackServer) WaitForCode(ctx context.Context) (code, state string, err error) {
	select {
	case <-ctx.Done():
		return "", "", ctx.Err()
	case result := <-s.codeCh:
		return result.code, result.state, result.err
	}
}

// Close shuts down the callback server gracefully.
func (s *OAuthCallbackServer) Close() {
	s.mu.Lock()
	srv := s.server
	s.mu.Unlock()

	if srv != nil {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		_ = srv.Shutdown(ctx)
	}
}

// handleCallback processes the OAuth redirect from the browser.
// Uses sync.Once to guarantee at most one result is sent, even if
// the browser hits the callback URL multiple times (e.g. prefetch).
func (s *OAuthCallbackServer) handleCallback(w http.ResponseWriter, r *http.Request) {
	code := r.URL.Query().Get("code")
	state := r.URL.Query().Get("state")
	errParam := r.URL.Query().Get("error")
	errDesc := r.URL.Query().Get("error_description")

	if errParam != "" {
		// OAuth error
		s.trySend(callbackResult{
			err: fmt.Errorf("oauth error: %s — %s", errParam, errDesc),
		})
		renderCallbackHTML(w, http.StatusOK, "❌", "Erro na autenticação",
			fmt.Sprintf("%s: %s", errParam, errDesc), "#ff6b6b")
		return
	}

	if code == "" {
		s.trySend(callbackResult{
			err: fmt.Errorf("no authorization code in callback"),
		})
		renderCallbackHTML(w, http.StatusBadRequest, "❌", "Código não encontrado",
			"Pode fechar esta aba e tentar novamente.", "#ff6b6b")
		return
	}

	// Success!
	s.trySend(callbackResult{code: code, state: state})
	renderCallbackHTML(w, http.StatusOK, "", "Autenticado com sucesso!",
		"Pode fechar esta aba e voltar para o Shadow.", "#4ecdc4")
}

// trySend sends a result on codeCh exactly once (non-blocking).
// Subsequent calls are silently ignored — the first result wins.
func (s *OAuthCallbackServer) trySend(result callbackResult) {
	s.sendOnce.Do(func() {
		select {
		case s.codeCh <- result:
		default:
		}
	})
}

// renderCallbackHTML writes a styled HTML response page for the OAuth callback.
// All dynamic strings are HTML-escaped to prevent XSS (CWE-79).
func renderCallbackHTML(w http.ResponseWriter, statusCode int, emoji, title, message, titleColor string) {
	// Escape all user-controllable content before rendering into HTML.
	safeEmoji := html.EscapeString(emoji)
	safeTitle := html.EscapeString(title)
	safeMessage := html.EscapeString(message)
	safeTitleColor := html.EscapeString(titleColor)

	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.WriteHeader(statusCode)
	fmt.Fprintf(w, `<!DOCTYPE html>
<html>
<head><title>%s</title>
<style>
  body { font-family: -apple-system, system-ui, sans-serif; display: flex; justify-content: center; align-items: center; height: 100vh; margin: 0; background: #1a1a2e; color: #e0e0e0; }
  .container { text-align: center; padding: 2rem; }
  h1 { color: %s; }
  p { color: #a0a0a0; }
  .icon { font-size: 3rem; }
</style></head>
<body>
  <div class="container">
    <div class="icon">%s</div>
    <h1>%s</h1>
    <p>%s</p>
  </div>
</body></html>`, safeTitle, safeTitleColor, safeEmoji, safeTitle, safeMessage)
}

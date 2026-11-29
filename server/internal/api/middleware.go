package api

import (
	"context"
	"log/slog"
	"net/http"
	"net/url"
	"regexp"
	"time"

	"github.com/google/uuid"
	"github.com/kear07/ghost-server/internal/telemetry"
)

// ──────────────────────────────────────────────────────────────────────────────
// Context keys
// ──────────────────────────────────────────────────────────────────────────────

// contextKey is an unexported type for context keys in this package.
// Using a dedicated type prevents collisions with keys defined in other packages.
type contextKey int

const (
	// requestIDKey stores the request ID in the context.
	requestIDKey contextKey = iota
)

// RequestIDFromContext extracts the request ID from the context.
// Returns an empty string if no request ID was set.
func RequestIDFromContext(ctx context.Context) string {
	if v, ok := ctx.Value(requestIDKey).(string); ok {
		return v
	}
	return ""
}

// ──────────────────────────────────────────────────────────────────────────────
// DirectoryFromRequest
// ──────────────────────────────────────────────────────────────────────────────

// DirectoryFromRequest extracts the working directory from the request.
// Checks x-opencode-directory header first, then ?directory query param.
// The @opencode-ai/sdk encodeURIComponent's the directory value, so we
// must decode it to get the real filesystem path.
func DirectoryFromRequest(r *http.Request) string {
	if dir := r.Header.Get("x-opencode-directory"); dir != "" {
		if decoded, err := url.PathUnescape(dir); err == nil {
			return decoded
		}
		return dir
	}
	if dir := r.URL.Query().Get("directory"); dir != "" {
		// Query params are auto-decoded by net/http, but be safe
		return dir
	}
	return ""
}

// ──────────────────────────────────────────────────────────────────────────────
// RequestID Middleware
// ──────────────────────────────────────────────────────────────────────────────

// RequestIDMiddleware generates a unique request ID for each incoming request,
// stores it in the context for downstream handlers, and sets the X-Request-ID
// response header. If the client provides a valid UUID in X-Request-ID, it is
// reused; otherwise a new UUID is generated.
func RequestIDMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		reqID := r.Header.Get("X-Request-ID")
		if _, err := uuid.Parse(reqID); err != nil {
			reqID = uuid.New().String()
		}

		// Set response header so clients can correlate.
		w.Header().Set("X-Request-ID", reqID)

		// Inject into context for downstream handlers and other middleware.
		ctx := context.WithValue(r.Context(), requestIDKey, reqID)
		next.ServeHTTP(w, r.WithContext(ctx))
	})
}

// ──────────────────────────────────────────────────────────────────────────────
// Logging Middleware
// ──────────────────────────────────────────────────────────────────────────────

// defaultNoisyPaths are the fallback noisy paths when none are configured.
var defaultNoisyPaths = map[string]bool{
	"/mcp":     true,
	"/session": true,
}

// buildNoisySet converts a string slice into a lookup map.
// Returns defaultNoisyPaths if the input is empty.
func buildNoisySet(paths []string) map[string]bool {
	if len(paths) == 0 {
		return defaultNoisyPaths
	}
	m := make(map[string]bool, len(paths))
	for _, p := range paths {
		m[p] = true
	}
	return m
}

// LoggingMiddleware logs each request with method, path, status, duration and
// request_id. Paths listed in noisyPaths are logged at DEBUG to reduce noise.
// If noisyPaths is nil/empty, sensible defaults (/mcp, /session) are used.
func LoggingMiddleware(noisyPaths []string) func(http.Handler) http.Handler {
	noisy := buildNoisySet(noisyPaths)
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			start := time.Now()
			sw := &statusWriter{ResponseWriter: w, status: http.StatusOK}
			next.ServeHTTP(sw, r)

			attrs := []any{
				"method", r.Method,
				"path", r.URL.Path,
				"status", sw.status,
				"duration", time.Since(start),
			}

			// Include request_id if present in context.
			if reqID := RequestIDFromContext(r.Context()); reqID != "" {
				attrs = append(attrs, "request_id", reqID)
			}

			if noisy[r.URL.Path] {
				slog.Debug("http", attrs...)
			} else {
				slog.Info("http", attrs...)
			}
		})
	}
}

// ──────────────────────────────────────────────────────────────────────────────
// Metrics Middleware
// ──────────────────────────────────────────────────────────────────────────────

// MetricsMiddleware records HTTP request duration as a histogram metric via the
// telemetry collector. The metric name is "http.request.duration_seconds" with
// labels for method, path, and status code. Nil-safe: if tc is nil, it's a no-op
// passthrough.
func MetricsMiddleware(tc *telemetry.Collector) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		if tc == nil {
			return next
		}
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			start := time.Now()
			sw := &statusWriter{ResponseWriter: w, status: http.StatusOK}
			next.ServeHTTP(sw, r)

			durationSec := time.Since(start).Seconds()

			// Normalize path: replace dynamic segments with placeholders
			// to prevent cardinality explosion in Prometheus.
			path := normalizePath(r.URL.Path)

			tc.Histogram("http.request.duration_seconds", []float64{durationSec}, map[string]string{
				"method": r.Method,
				"path":   path,
				"status": statusBucket(sw.status),
			})
		})
	}
}

// normalizePath replaces known dynamic path segments with placeholders to
// keep metric cardinality bounded. For example:
//
//	/session/abc-123/message → /session/{id}/message
//	/plugins/my-plugin/static/img/logo.png → /plugins/{id}/static/{path}
//
// Paths whose first segment does not match any known route prefix are mapped
// to the sentinel "/unmatched" so that arbitrary 404 paths cannot cause
// cardinality explosion in metrics.
func normalizePath(raw string) string {
	// Fast path: static routes that are always the same.
	switch raw {
	case "/session", "/mcp", "/mcp/health", "/mcp/tools", "/mcp/reconnect",
		"/healthz", "/event", "/plugins", "/plugins/registry",
		"/plugins/install", "/plugins/config", "/plugins/session-context",
		"/plugins/user-info", "/skills", "/skills/reload", "/skills/registry",
		"/skills/install", "/skills/install-registry", "/skills/remote",
		"/config", "/config/providers", "/config/log-file",
		"/provider", "/provider/auth",
		"/memory", "/memory/search", "/memory/types", "/memory/context",
		"/plans", "/heartbeat/status", "/heartbeat/run", "/heartbeat/history", "/heartbeat/checklist",
		"/setup/status", "/setup/infer", "/setup/complete", "/setup/profile",
		"/setup/dependencies", "/setup/dependencies/install",
		"/usage", "/usage/summary", "/usage/by-model", "/usage/daily", "/usage/by-tool",
		"/telemetry/log", "/telemetry/metric", "/telemetry/status", "/telemetry/toggle",
		"/", "/monitor", "/favicon.ico":
		return raw
	}

	// Dynamic path normalization: split and replace known variable segments.
	parts := splitPath(raw)
	if len(parts) < 2 {
		// Single-segment path not in the static list → unknown.
		return "/unmatched"
	}

	switch parts[0] {
	case "session":
		// /session/{id}, /session/{id}/message, /session/{id}/prompt_async,
		// /session/{id}/abort, /session/{id}/compact, /session/{id}/todo,
		// /session/{id}/message/{msgId}, /session/{id}/permissions/{reqID}
		parts[1] = "{id}"
		if len(parts) >= 4 {
			// /session/{id}/message/{msgId} or /session/{id}/permissions/{reqID}
			parts[3] = "{sub_id}"
		}
	case "plugins":
		parts[1] = "{id}"
		if len(parts) >= 3 && parts[2] == "static" {
			// /plugins/{id}/static/{path...}
			return "/plugins/{id}/static/{path}"
		}
	case "skills":
		if len(parts) >= 2 && parts[1] != "reload" && parts[1] != "registry" &&
			parts[1] != "install" && parts[1] != "install-registry" && parts[1] != "remote" {
			parts[1] = "{slug}"
		}
	case "mcp":
		if len(parts) >= 2 && parts[1] != "health" && parts[1] != "tools" && parts[1] != "reconnect" {
			parts[1] = "{key}"
		}
	case "plans":
		if len(parts) >= 2 {
			parts[1] = "{id}"
		}
	case "provider":
		if len(parts) >= 2 && parts[1] != "auth" {
			parts[1] = "{id}"
		}
	case "auth":
		if len(parts) >= 2 {
			parts[1] = "{id}"
		}
	case "question":
		if len(parts) >= 2 {
			parts[1] = "{id}"
		}
	case "delegate":
		if len(parts) >= 2 {
			parts[1] = "{id}"
		}
	case "memory":
		if len(parts) >= 2 && parts[1] != "search" && parts[1] != "types" && parts[1] != "context" {
			parts[1] = "{id}"
		}
	default:
		// Unknown route prefix — collapse to sentinel to prevent cardinality explosion.
		return "/unmatched"
	}

	return "/" + joinPath(parts)
}

// splitPath splits a URL path into segments, stripping the leading slash.
func splitPath(p string) []string {
	if len(p) > 0 && p[0] == '/' {
		p = p[1:]
	}
	if p == "" {
		return nil
	}
	var parts []string
	start := 0
	for i := 0; i < len(p); i++ {
		if p[i] == '/' {
			parts = append(parts, p[start:i])
			start = i + 1
		}
	}
	parts = append(parts, p[start:])
	return parts
}

// joinPath joins path segments with slashes.
func joinPath(parts []string) string {
	if len(parts) == 0 {
		return ""
	}
	n := len(parts) - 1 // for slashes
	for _, p := range parts {
		n += len(p)
	}
	b := make([]byte, 0, n)
	for i, p := range parts {
		if i > 0 {
			b = append(b, '/')
		}
		b = append(b, p...)
	}
	return string(b)
}

// statusBucket converts HTTP status codes to broad buckets for metric labels.
// This prevents high cardinality from unique status codes.
func statusBucket(code int) string {
	switch {
	case code < 200:
		return "1xx"
	case code < 300:
		return "2xx"
	case code < 400:
		return "3xx"
	case code < 500:
		return "4xx"
	default:
		return "5xx"
	}
}

// ──────────────────────────────────────────────────────────────────────────────
// CORS Middleware
// ──────────────────────────────────────────────────────────────────────────────

// allowedOriginRe matches localhost origins on any port.
// Covers http://localhost:PORT, http://127.0.0.1:PORT, http://[::1]:PORT.
// Matched case-insensitively (hostnames are case-insensitive per RFC 4343).
var allowedOriginRe = regexp.MustCompile(`(?i)^https?://(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$`)

// isAllowedOrigin returns true if the origin is a localhost address.
func isAllowedOrigin(origin string) bool {
	return allowedOriginRe.MatchString(origin)
}

// CORSMiddleware restricts cross-origin requests to localhost origins only.
// Requests without an Origin header (same-origin, curl, Electron) are allowed.
// Non-localhost origins get no CORS headers — the browser blocks them.
func CORSMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")

		if origin == "" || isAllowedOrigin(origin) {
			if origin != "" {
				w.Header().Set("Access-Control-Allow-Origin", origin)
				w.Header().Add("Vary", "Origin")
			}
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Request-ID, x-opencode-directory, x-working-directory, Last-Event-ID")
			w.Header().Set("Access-Control-Expose-Headers", "X-Request-ID")
			w.Header().Set("Access-Control-Max-Age", "86400")
		}

		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}

		next.ServeHTTP(w, r)
	})
}

// ──────────────────────────────────────────────────────────────────────────────
// HostValidationMiddleware
// ──────────────────────────────────────────────────────────────────────────────

// allowedHostRe matches localhost Host headers (with or without port).
// Mitigates DNS rebinding attacks by rejecting requests where the Host header
// doesn't match a local address. Matched case-insensitively (RFC 4343).
var allowedHostRe = regexp.MustCompile(`(?i)^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$`)

// HostValidationMiddleware rejects requests with non-localhost Host headers.
// This prevents DNS rebinding attacks where an attacker's domain resolves to
// 127.0.0.1 — the Host header would still contain the attacker's domain.
func HostValidationMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Health probes bypass host validation — infrastructure (kubelet,
		// load balancer) may send Host with external IP/hostname.
		if r.URL.Path == "/healthz" {
			next.ServeHTTP(w, r)
			return
		}

		host := r.Host
		if !allowedHostRe.MatchString(host) {
			slog.Warn("rejected request with non-local Host header",
				"host", host,
				"remote", r.RemoteAddr,
				"method", r.Method,
				"path", r.URL.Path,
			)
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// ──────────────────────────────────────────────────────────────────────────────
// statusWriter
// ──────────────────────────────────────────────────────────────────────────────

// statusWriter wraps ResponseWriter to capture the status code.
type statusWriter struct {
	http.ResponseWriter
	status      int
	wroteHeader bool
}

func (sw *statusWriter) WriteHeader(code int) {
	if !sw.wroteHeader {
		sw.status = code
		sw.wroteHeader = true
	}
	sw.ResponseWriter.WriteHeader(code)
}

func (sw *statusWriter) Write(b []byte) (int, error) {
	if !sw.wroteHeader {
		sw.wroteHeader = true
	}
	return sw.ResponseWriter.Write(b)
}

// Flush implements http.Flusher so SSE streaming works through middleware.
func (sw *statusWriter) Flush() {
	if f, ok := sw.ResponseWriter.(http.Flusher); ok {
		f.Flush()
	}
}

// Unwrap returns the underlying ResponseWriter for http.ResponseController.
func (sw *statusWriter) Unwrap() http.ResponseWriter {
	return sw.ResponseWriter
}

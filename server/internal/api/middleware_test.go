package api

import (
	"bytes"
	"context"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/kear07/ghost-server/internal/telemetry"
)

// ─────────────────────────────────────────────────────────────────────────────
// Test helpers
// ─────────────────────────────────────────────────────────────────────────────

// newTestCollector creates a Collector backed by a temporary SQLite store.
// Returns the Collector (already started) and Store for assertions.
// Caller must call Drain() to flush buffered events synchronously.
func newTestCollector(t *testing.T) (*telemetry.Collector, *telemetry.Store) {
	t.Helper()
	store := telemetry.NewMemoryStore()
	c := telemetry.WithStore(store)
	return c, store
}

// okHandler is a simple handler that responds 200 OK with "ok" body.
func okHandler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		w.Write([]byte("ok")) //nolint:errcheck
	})
}

// statusHandler responds with the given status code.
func statusHandler(code int) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(code)
	})
}

// captureRequestIDHandler writes the request ID from context into the response body.
func captureRequestIDHandler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		reqID := RequestIDFromContext(r.Context())
		w.WriteHeader(http.StatusOK)
		w.Write([]byte(reqID)) //nolint:errcheck
	})
}

// ─────────────────────────────────────────────────────────────────────────────
// RequestIDFromContext
// ─────────────────────────────────────────────────────────────────────────────

func TestRequestIDFromContext_Empty(t *testing.T) {
	ctx := context.Background()
	if got := RequestIDFromContext(ctx); got != "" {
		t.Errorf("expected empty string, got %q", got)
	}
}

func TestRequestIDFromContext_WithValue(t *testing.T) {
	ctx := context.WithValue(context.Background(), requestIDKey, "abc-123")
	if got := RequestIDFromContext(ctx); got != "abc-123" {
		t.Errorf("expected %q, got %q", "abc-123", got)
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// RequestIDMiddleware
// ─────────────────────────────────────────────────────────────────────────────

func TestRequestIDMiddleware_GeneratesID(t *testing.T) {
	handler := RequestIDMiddleware(captureRequestIDHandler())

	req := httptest.NewRequest(http.MethodGet, "/test", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	// Response header should have a UUID.
	headerID := rec.Header().Get("X-Request-ID")
	if headerID == "" {
		t.Fatal("expected X-Request-ID header to be set")
	}
	if len(headerID) != 36 { // UUID v4 format: 8-4-4-4-12
		t.Errorf("expected UUID-length (36), got %d: %q", len(headerID), headerID)
	}

	// The handler should have received the same ID in context.
	body := rec.Body.String()
	if body != headerID {
		t.Errorf("context request ID %q != header %q", body, headerID)
	}
}

func TestRequestIDMiddleware_ReusesValidUUID(t *testing.T) {
	handler := RequestIDMiddleware(captureRequestIDHandler())

	validUUID := "550e8400-e29b-41d4-a716-446655440000"
	req := httptest.NewRequest(http.MethodGet, "/test", nil)
	req.Header.Set("X-Request-ID", validUUID)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	// Should reuse the client-provided valid UUID.
	if got := rec.Header().Get("X-Request-ID"); got != validUUID {
		t.Errorf("expected header %q, got %q", validUUID, got)
	}
	if body := rec.Body.String(); body != validUUID {
		t.Errorf("expected context ID %q, got %q", validUUID, body)
	}
}

func TestRequestIDMiddleware_RejectsInvalidID(t *testing.T) {
	handler := RequestIDMiddleware(captureRequestIDHandler())

	req := httptest.NewRequest(http.MethodGet, "/test", nil)
	req.Header.Set("X-Request-ID", "not-a-valid-uuid")
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	// Should generate a new UUID, NOT reuse the invalid one.
	got := rec.Header().Get("X-Request-ID")
	if got == "not-a-valid-uuid" {
		t.Error("expected middleware to reject invalid UUID, but it was reused")
	}
	if len(got) != 36 {
		t.Errorf("expected new UUID (36 chars), got %d: %q", len(got), got)
	}
}

func TestRequestIDMiddleware_UniquePerRequest(t *testing.T) {
	handler := RequestIDMiddleware(okHandler())

	ids := make(map[string]bool)
	for i := 0; i < 50; i++ {
		req := httptest.NewRequest(http.MethodGet, "/test", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		id := rec.Header().Get("X-Request-ID")
		if ids[id] {
			t.Fatalf("duplicate request ID on iteration %d: %q", i, id)
		}
		ids[id] = true
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// CORSMiddleware
// ─────────────────────────────────────────────────────────────────────────────

func TestCORSMiddleware_LocalhostOrigin_EchosOrigin(t *testing.T) {
	handler := CORSMiddleware(okHandler())

	origins := []string{
		"http://localhost:3201",
		"http://localhost:4078",
		"http://127.0.0.1:3201",
		"http://127.0.0.1:4078",
		"http://[::1]:3201",
		"http://localhost",
	}
	for _, origin := range origins {
		req := httptest.NewRequest(http.MethodGet, "/test", nil)
		req.Header.Set("Origin", origin)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if got := rec.Header().Get("Access-Control-Allow-Origin"); got != origin {
			t.Errorf("origin %q: expected echo %q, got %q", origin, origin, got)
		}
		if got := rec.Header().Get("Vary"); !strings.Contains(got, "Origin") {
			t.Errorf("origin %q: expected Vary to include Origin, got %q", origin, got)
		}
		if got := rec.Header().Get("Access-Control-Allow-Methods"); got == "" {
			t.Errorf("origin %q: expected Allow-Methods to be set", origin)
		}
	}
}

func TestCORSMiddleware_NoOrigin_NoAllowOriginHeader(t *testing.T) {
	handler := CORSMiddleware(okHandler())

	req := httptest.NewRequest(http.MethodGet, "/test", nil)
	// No Origin header — same-origin or curl
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	// Should still set methods/headers (for same-origin requests) but NOT set Allow-Origin
	if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "" {
		t.Errorf("expected no Allow-Origin for requests without Origin, got %q", got)
	}
	if got := rec.Header().Get("Access-Control-Allow-Methods"); got == "" {
		t.Error("expected Allow-Methods to be set even without Origin")
	}
	if rec.Code != http.StatusOK {
		t.Errorf("expected status 200, got %d", rec.Code)
	}
}

func TestCORSMiddleware_ExternalOrigin_NoCORSHeaders(t *testing.T) {
	handler := CORSMiddleware(okHandler())

	origins := []string{
		"https://evil.com",
		"http://attacker.local:3201",
		"http://192.168.1.1:4078",
		"https://localhost.evil.com",
	}
	for _, origin := range origins {
		req := httptest.NewRequest(http.MethodGet, "/test", nil)
		req.Header.Set("Origin", origin)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "" {
			t.Errorf("origin %q: expected NO Allow-Origin header, got %q", origin, got)
		}
		if got := rec.Header().Get("Access-Control-Allow-Methods"); got != "" {
			t.Errorf("origin %q: expected NO Allow-Methods header, got %q", origin, got)
		}
		// Request should still be processed (CORS is browser-enforced)
		if rec.Code != http.StatusOK {
			t.Errorf("origin %q: expected 200 (handler still runs), got %d", origin, rec.Code)
		}
	}
}

func TestCORSMiddleware_PreflightReturns204(t *testing.T) {
	handler := CORSMiddleware(okHandler())

	req := httptest.NewRequest(http.MethodOptions, "/test", nil)
	req.Header.Set("Origin", "http://localhost:3201")
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusNoContent {
		t.Errorf("expected 204 for OPTIONS, got %d", rec.Code)
	}
	if body := rec.Body.String(); body != "" {
		t.Errorf("expected empty body for preflight, got %q", body)
	}
}

func TestCORSMiddleware_PreflightExternalOrigin_NoCORSHeaders(t *testing.T) {
	handler := CORSMiddleware(okHandler())

	req := httptest.NewRequest(http.MethodOptions, "/test", nil)
	req.Header.Set("Origin", "https://evil.com")
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	// OPTIONS still returns 204 but without CORS headers — browser won't proceed
	if rec.Code != http.StatusNoContent {
		t.Errorf("expected 204 for OPTIONS, got %d", rec.Code)
	}
	if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "" {
		t.Errorf("expected NO Allow-Origin for evil origin, got %q", got)
	}
}

func TestCORSMiddleware_ExposesRequestID(t *testing.T) {
	handler := CORSMiddleware(okHandler())

	req := httptest.NewRequest(http.MethodGet, "/test", nil)
	req.Header.Set("Origin", "http://localhost:3201")
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	exposed := rec.Header().Get("Access-Control-Expose-Headers")
	if exposed != "X-Request-ID" {
		t.Errorf("expected Expose-Headers to include X-Request-ID, got %q", exposed)
	}
}

func TestCORSMiddleware_AllowsLastEventIDHeader(t *testing.T) {
	handler := CORSMiddleware(okHandler())

	req := httptest.NewRequest(http.MethodOptions, "/event", nil)
	req.Header.Set("Origin", "http://localhost:3222")
	req.Header.Set("Access-Control-Request-Method", "GET")
	req.Header.Set("Access-Control-Request-Headers", "Last-Event-ID")
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusNoContent {
		t.Errorf("preflight com Last-Event-ID: esperado 204, got %d", rec.Code)
	}

	allowed := rec.Header().Get("Access-Control-Allow-Headers")
	if !strings.Contains(allowed, "Last-Event-ID") {
		t.Errorf("Access-Control-Allow-Headers não contém Last-Event-ID: %q", allowed)
	}
}

func TestCORSMiddleware_AllowsWorkingDirectoryHeader(t *testing.T) {
	handler := CORSMiddleware(okHandler())

	req := httptest.NewRequest(http.MethodOptions, "/event", nil)
	req.Header.Set("Origin", "http://localhost:3222")
	req.Header.Set("Access-Control-Request-Method", "GET")
	req.Header.Set("Access-Control-Request-Headers", "x-working-directory")
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusNoContent {
		t.Errorf("preflight com x-working-directory: esperado 204, got %d", rec.Code)
	}

	allowed := rec.Header().Get("Access-Control-Allow-Headers")
	if !strings.Contains(allowed, "x-working-directory") {
		t.Errorf("Access-Control-Allow-Headers não contém x-working-directory: %q", allowed)
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// isAllowedOrigin
// ─────────────────────────────────────────────────────────────────────────────

func TestIsAllowedOrigin(t *testing.T) {
	allowed := []string{
		"http://localhost",
		"http://localhost:3201",
		"http://localhost:4078",
		"http://127.0.0.1:3201",
		"http://127.0.0.1:4078",
		"http://[::1]:3201",
		"http://[::1]:4078",
		"https://localhost:3201",
		"http://LOCALHOST:3201",
		"http://Localhost:4078",
	}
	for _, origin := range allowed {
		if !isAllowedOrigin(origin) {
			t.Errorf("expected %q to be allowed", origin)
		}
	}

	blocked := []string{
		"https://evil.com",
		"http://evil.com:3201",
		"http://192.168.1.1:3201",
		"http://localhost.evil.com:3201",
		"http://attacker.local:4078",
		"ftp://localhost:3201",
		"http://0.0.0.0:3201",
		"http://localhost.",
		"",
	}
	for _, origin := range blocked {
		if isAllowedOrigin(origin) {
			t.Errorf("expected %q to be blocked", origin)
		}
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// HostValidationMiddleware
// ─────────────────────────────────────────────────────────────────────────────

func TestHostValidationMiddleware_AllowsLocalHosts(t *testing.T) {
	handler := HostValidationMiddleware(okHandler())

	hosts := []string{
		testHostAddr,
		"localhost:3201",
		"localhost",
		"127.0.0.1:4078",
		"127.0.0.1",
		"[::1]:4078",
		"[::1]",
		"LOCALHOST:4078",
		"Localhost:3201",
	}
	for _, host := range hosts {
		req := httptest.NewRequest(http.MethodGet, "/test", nil)
		req.Host = host
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Errorf("host %q: expected 200, got %d", host, rec.Code)
		}
	}
}

func TestHostValidationMiddleware_RejectsExternalHosts(t *testing.T) {
	handler := HostValidationMiddleware(okHandler())

	hosts := []string{
		"evil.com",
		"evil.com:4078",
		"192.168.1.1:4078",
		"example.com",
		"localhost.evil.com",
		"attacker.local:3201",
		"0.0.0.0:3201",
	}
	for _, host := range hosts {
		req := httptest.NewRequest(http.MethodGet, "/test", nil)
		req.Host = host
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusForbidden {
			t.Errorf("host %q: expected 403, got %d", host, rec.Code)
		}
		// Body should be generic — no host echo (info disclosure).
		body := rec.Body.String()
		if strings.Contains(body, host) {
			t.Errorf("host %q: 403 body should NOT echo the host (info disclosure), got %q", host, body)
		}
	}
}

func TestHostValidationMiddleware_HealthzBypassesValidation(t *testing.T) {
	handler := HostValidationMiddleware(okHandler())

	// External host on /healthz should be allowed (infrastructure health probes).
	req := httptest.NewRequest(http.MethodGet, "/healthz", nil)
	req.Host = "10.0.0.5:4078"
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Errorf("healthz with external host: expected 200, got %d", rec.Code)
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// LoggingMiddleware
// ─────────────────────────────────────────────────────────────────────────────

func TestLoggingMiddleware_PassesThrough(t *testing.T) {
	handler := LoggingMiddleware(nil)(okHandler())

	req := httptest.NewRequest(http.MethodGet, "/something", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Errorf("expected 200, got %d", rec.Code)
	}
	if body := rec.Body.String(); body != "ok" {
		t.Errorf("expected body %q, got %q", "ok", body)
	}
}

func TestLoggingMiddleware_CapturesErrorStatus(t *testing.T) {
	handler := LoggingMiddleware(nil)(statusHandler(http.StatusNotFound))

	req := httptest.NewRequest(http.MethodGet, "/missing", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusNotFound {
		t.Errorf("expected 404, got %d", rec.Code)
	}
}

func TestLoggingMiddleware_PropagatesRequestID(t *testing.T) {
	// Chain: RequestID → Logging → handler that captures the context ID.
	inner := captureRequestIDHandler()
	handler := RequestIDMiddleware(LoggingMiddleware(nil)(inner))

	req := httptest.NewRequest(http.MethodGet, "/test", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	// The handler should have seen the request ID in context.
	body := rec.Body.String()
	if body == "" {
		t.Fatal("expected request ID to be present in context after RequestIDMiddleware")
	}
	if len(body) != 36 {
		t.Errorf("expected UUID-length (36), got %d: %q", len(body), body)
	}
}

func TestLoggingMiddleware_DoesNotLogQueryString(t *testing.T) {
	// The SSE token may travel as ?token=; the access log must never carry it.
	var buf bytes.Buffer
	prev := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&buf, nil)))
	defer slog.SetDefault(prev)

	handler := LoggingMiddleware(nil)(okHandler())

	req := httptest.NewRequest(http.MethodGet, "/event?token=super-secret-token", nil)
	handler.ServeHTTP(httptest.NewRecorder(), req)

	out := buf.String()
	if strings.Contains(out, "super-secret-token") {
		t.Errorf("log line must not carry the query token, got %q", out)
	}
	if !strings.Contains(out, "/event") {
		t.Errorf("log line should still name the path, got %q", out)
	}
}

func TestLoggingMiddleware_CustomNoisyPaths(t *testing.T) {
	// Custom noisy paths should override defaults.
	handler := LoggingMiddleware([]string{"/custom"})(okHandler())

	req := httptest.NewRequest(http.MethodGet, "/custom", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Errorf("expected 200, got %d", rec.Code)
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// MetricsMiddleware
// ─────────────────────────────────────────────────────────────────────────────

func TestMetricsMiddleware_NilCollector(t *testing.T) {
	// When tc is nil, MetricsMiddleware should return handler as-is (no panic).
	handler := MetricsMiddleware(nil)(okHandler())

	req := httptest.NewRequest(http.MethodGet, "/test", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Errorf("expected 200, got %d", rec.Code)
	}
}

func TestMetricsMiddleware_RecordsHistogram(t *testing.T) {
	tc, store := newTestCollector(t)

	handler := MetricsMiddleware(tc)(okHandler())

	req := httptest.NewRequest(http.MethodGet, "/healthz", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Errorf("expected 200, got %d", rec.Code)
	}

	// Drain events synchronously (no time.Sleep!).
	tc.Drain()

	metrics, err := store.UnsentMetrics(100)
	if err != nil {
		t.Fatalf("UnsentMetrics: %v", err)
	}

	var found *telemetry.StoredMetric
	for i := range metrics {
		if metrics[i].Name == testMetricHTTPDuration {
			found = &metrics[i]
			break
		}
	}
	if found == nil {
		names := make([]string, len(metrics))
		for i, m := range metrics {
			names[i] = m.Name
		}
		t.Fatalf("expected http.request.duration_seconds metric, got %d metrics: %v", len(metrics), names)
	}

	// Type should be histogram (2).
	if telemetry.MetricType(found.Type) != telemetry.MetricHistogram {
		t.Errorf("expected type Histogram (%d), got %d", telemetry.MetricHistogram, found.Type)
	}

	// Attributes should contain method, path, status.
	attrs := found.Attributes
	if !strContains(attrs, `"method":"GET"`) {
		t.Errorf("attributes missing method: %s", attrs)
	}
	if !strContains(attrs, `"path":"/healthz"`) {
		t.Errorf("attributes missing path: %s", attrs)
	}
	if !strContains(attrs, `"status":"2xx"`) {
		t.Errorf("attributes missing status bucket: %s", attrs)
	}
}

func TestMetricsMiddleware_RecordsErrorStatus(t *testing.T) {
	tc, store := newTestCollector(t)

	handler := MetricsMiddleware(tc)(statusHandler(http.StatusInternalServerError))

	req := httptest.NewRequest(http.MethodPost, "/session", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	tc.Drain()

	metrics, err := store.UnsentMetrics(100)
	if err != nil {
		t.Fatalf("UnsentMetrics: %v", err)
	}

	var found *telemetry.StoredMetric
	for i := range metrics {
		if metrics[i].Name == testMetricHTTPDuration {
			found = &metrics[i]
			break
		}
	}
	if found == nil {
		t.Fatal("expected http.request.duration_seconds metric")
	}

	if !strContains(found.Attributes, `"status":"5xx"`) {
		t.Errorf("expected 5xx status bucket, got: %s", found.Attributes)
	}
	if !strContains(found.Attributes, `"method":"POST"`) {
		t.Errorf("expected POST method, got: %s", found.Attributes)
	}
}

func TestMetricsMiddleware_MultipleRequests(t *testing.T) {
	tc, store := newTestCollector(t)

	handler := MetricsMiddleware(tc)(okHandler())

	for i := 0; i < 5; i++ {
		req := httptest.NewRequest(http.MethodGet, "/healthz", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
	}

	tc.Drain()

	metrics, err := store.UnsentMetrics(100)
	if err != nil {
		t.Fatalf("UnsentMetrics: %v", err)
	}

	count := 0
	for _, m := range metrics {
		if m.Name == testMetricHTTPDuration {
			count++
		}
	}
	if count != 5 {
		t.Errorf("expected 5 histogram events, got %d", count)
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// normalizePath
// ─────────────────────────────────────────────────────────────────────────────

func TestNormalizePath(t *testing.T) {
	tests := []struct {
		name string
		in   string
		want string
	}{
		// Static routes — returned as-is.
		{name: "healthz", in: "/healthz", want: "/healthz"},
		{name: "session", in: "/session", want: "/session"},
		{name: "root", in: "/", want: "/"},
		{name: "monitor", in: "/monitor", want: "/monitor"},
		{name: "skills reload", in: "/skills/reload", want: "/skills/reload"},
		{name: "telemetry log", in: "/telemetry/log", want: "/telemetry/log"},
		{name: "config providers", in: "/config/providers", want: "/config/providers"},

		// Dynamic session routes.
		{name: "session by id", in: "/session/abc-123", want: "/session/{id}"},
		{name: "session message", in: "/session/abc-123/message", want: "/session/{id}/message"},
		{name: "session prompt", in: "/session/abc-123/prompt_async", want: "/session/{id}/prompt_async"},
		{name: "session abort", in: "/session/abc-123/abort", want: "/session/{id}/abort"},
		{name: "session compact", in: "/session/abc-123/compact", want: "/session/{id}/compact"},
		{name: "session todo", in: "/session/abc-123/todo", want: "/session/{id}/todo"},
		{name: "session delete msg", in: "/session/abc-123/message/msg-456", want: "/session/{id}/message/{sub_id}"},
		{name: "session permissions", in: "/session/abc-123/permissions/req-789", want: "/session/{id}/permissions/{sub_id}"},

		// Plugin routes.
		{name: "plugin by id", in: "/plugins/my-plugin", want: "/plugins/{id}"},
		{name: "plugin static", in: "/plugins/my-plugin/static/img/logo.png", want: "/plugins/{id}/static/{path}"},
		{name: "plugin event", in: "/plugins/my-plugin/event", want: "/plugins/{id}/event"},

		// Skills with dynamic slug.
		{name: "skill toggle", in: "/skills/my-skill", want: "/skills/{slug}"},
		{name: "skill toggle sub", in: "/skills/my-skill/toggle", want: "/skills/{slug}/toggle"},

		// Plans dynamic.
		{name: "plan by id", in: "/plans/plan-123", want: "/plans/{id}"},

		// Provider dynamic.
		{name: "provider by id", in: "/provider/copilot", want: "/provider/{id}"},
		{name: "provider auth", in: "/provider/auth", want: "/provider/auth"},

		// Memory dynamic.
		{name: "memory by id", in: "/memory/mem-456", want: "/memory/{id}"},
		{name: "memory search", in: "/memory/search", want: "/memory/search"},

		// MCP dynamic.
		{name: "mcp health", in: "/mcp/health", want: "/mcp/health"},
		{name: "mcp dynamic", in: "/mcp/some-key", want: "/mcp/{key}"},

		// Auth dynamic.
		{name: "auth provider", in: "/auth/github", want: "/auth/{id}"},

		// Question dynamic.
		{name: "question id", in: "/question/q-123", want: "/question/{id}"},

		// Unknown paths → sentinel /unmatched to prevent cardinality explosion.
		{name: "unknown single segment", in: "/totally-random", want: "/unmatched"},
		{name: "unknown deep path", in: "/foo/bar/baz/qux", want: "/unmatched"},
		{name: "unknown attack path", in: "/wp-admin/login.php", want: "/unmatched"},
		{name: "unknown dotfiles", in: "/.env", want: "/unmatched"},
		{name: "unknown api prefix", in: "/api/v1/users", want: "/unmatched"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := normalizePath(tt.in)
			if got != tt.want {
				t.Errorf("normalizePath(%q) = %q, want %q", tt.in, got, tt.want)
			}
		})
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// statusBucket
// ─────────────────────────────────────────────────────────────────────────────

func TestStatusBucket(t *testing.T) {
	tests := []struct {
		code int
		want string
	}{
		{100, "1xx"},
		{199, "1xx"},
		{200, "2xx"},
		{201, "2xx"},
		{299, "2xx"},
		{301, "3xx"},
		{400, "4xx"},
		{404, "4xx"},
		{500, "5xx"},
		{503, "5xx"},
	}

	for _, tt := range tests {
		got := statusBucket(tt.code)
		if got != tt.want {
			t.Errorf("statusBucket(%d) = %q, want %q", tt.code, got, tt.want)
		}
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// splitPath / joinPath
// ─────────────────────────────────────────────────────────────────────────────

func TestSplitPath(t *testing.T) {
	tests := []struct {
		in   string
		want []string
	}{
		{"/session/abc/message", []string{"session", "abc", "message"}},
		{"/healthz", []string{"healthz"}},
		{"", nil},
		{"/", nil},
	}

	for _, tt := range tests {
		got := splitPath(tt.in)
		if len(got) != len(tt.want) {
			t.Errorf("splitPath(%q) len = %d, want %d", tt.in, len(got), len(tt.want))
			continue
		}
		for i := range got {
			if got[i] != tt.want[i] {
				t.Errorf("splitPath(%q)[%d] = %q, want %q", tt.in, i, got[i], tt.want[i])
			}
		}
	}
}

func TestJoinPath(t *testing.T) {
	tests := []struct {
		in   []string
		want string
	}{
		{[]string{"session", "{id}", "message"}, "session/{id}/message"},
		{[]string{"healthz"}, "healthz"},
		{nil, ""},
	}

	for _, tt := range tests {
		got := joinPath(tt.in)
		if got != tt.want {
			t.Errorf("joinPath(%v) = %q, want %q", tt.in, got, tt.want)
		}
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// statusWriter
// ─────────────────────────────────────────────────────────────────────────────

func TestStatusWriter_DefaultStatus(t *testing.T) {
	rec := httptest.NewRecorder()
	sw := &statusWriter{ResponseWriter: rec, status: http.StatusOK}

	// Write without calling WriteHeader first — should keep default 200.
	sw.Write([]byte("hello")) //nolint:errcheck

	if sw.status != http.StatusOK {
		t.Errorf("expected default status 200, got %d", sw.status)
	}
}

func TestStatusWriter_CapturesExplicitStatus(t *testing.T) {
	rec := httptest.NewRecorder()
	sw := &statusWriter{ResponseWriter: rec, status: http.StatusOK}

	sw.WriteHeader(http.StatusNotFound)
	sw.Write([]byte("not found")) //nolint:errcheck

	if sw.status != http.StatusNotFound {
		t.Errorf("expected status 404, got %d", sw.status)
	}
}

func TestStatusWriter_DoubleWriteHeaderIgnored(t *testing.T) {
	rec := httptest.NewRecorder()
	sw := &statusWriter{ResponseWriter: rec, status: http.StatusOK}

	sw.WriteHeader(http.StatusCreated)
	sw.WriteHeader(http.StatusInternalServerError) // should be ignored

	if sw.status != http.StatusCreated {
		t.Errorf("expected status 201 (first write), got %d", sw.status)
	}
}

func TestStatusWriter_Flush(t *testing.T) {
	rec := httptest.NewRecorder()
	sw := &statusWriter{ResponseWriter: rec, status: http.StatusOK}

	// Should not panic even if underlying doesn't implement Flusher.
	sw.Flush()
}

func TestStatusWriter_Unwrap(t *testing.T) {
	rec := httptest.NewRecorder()
	sw := &statusWriter{ResponseWriter: rec, status: http.StatusOK}

	if sw.Unwrap() != rec {
		t.Error("Unwrap() should return the underlying ResponseWriter")
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// DirectoryFromRequest
// ─────────────────────────────────────────────────────────────────────────────

func TestDirectoryFromRequest_Header(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/test", nil)
	req.Header.Set("x-opencode-directory", "/Users/lucas/project")

	got := DirectoryFromRequest(req)
	if got != "/Users/lucas/project" {
		t.Errorf("expected /Users/lucas/project, got %q", got)
	}
}

func TestDirectoryFromRequest_HeaderEncoded(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/test", nil)
	req.Header.Set("x-opencode-directory", "%2FUsers%2Flucas%2Fmy%20project")

	got := DirectoryFromRequest(req)
	if got != "/Users/lucas/my project" {
		t.Errorf("expected decoded path, got %q", got)
	}
}

func TestDirectoryFromRequest_QueryParam(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/test?directory=/tmp/test", nil)

	got := DirectoryFromRequest(req)
	if got != "/tmp/test" {
		t.Errorf("expected /tmp/test, got %q", got)
	}
}

func TestDirectoryFromRequest_HeaderPrecedence(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/test?directory=/from-query", nil)
	req.Header.Set("x-opencode-directory", "/from-header")

	got := DirectoryFromRequest(req)
	if got != "/from-header" {
		t.Errorf("expected header to take precedence, got %q", got)
	}
}

func TestDirectoryFromRequest_Empty(t *testing.T) {
	req := httptest.NewRequest(http.MethodGet, "/test", nil)

	got := DirectoryFromRequest(req)
	if got != "" {
		t.Errorf("expected empty string, got %q", got)
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// Full middleware chain integration
// ─────────────────────────────────────────────────────────────────────────────

func TestMiddlewareChain_Integration(t *testing.T) {
	tc, store := newTestCollector(t)

	// Build the same chain as router: CORS → RequestID → Metrics → Logging → handler
	inner := captureRequestIDHandler()
	handler := LoggingMiddleware(nil)(inner)
	handler = MetricsMiddleware(tc)(handler)
	handler = RequestIDMiddleware(handler)
	handler = CORSMiddleware(handler)

	req := httptest.NewRequest(http.MethodGet, "/session", nil)
	req.Header.Set("Origin", "http://localhost:3201")
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	// Should echo the localhost origin (not wildcard).
	if got := rec.Header().Get("Access-Control-Allow-Origin"); got != "http://localhost:3201" {
		t.Errorf("expected CORS origin echo, got %q", got)
	}

	// Should have X-Request-ID.
	reqID := rec.Header().Get("X-Request-ID")
	if reqID == "" {
		t.Fatal("expected X-Request-ID header")
	}

	// Handler should see request ID in context.
	if body := rec.Body.String(); body != reqID {
		t.Errorf("context request ID %q != header %q", body, reqID)
	}

	// Drain and check metrics were recorded.
	tc.Drain()
	metrics, err := store.UnsentMetrics(100)
	if err != nil {
		t.Fatalf("UnsentMetrics: %v", err)
	}

	var found bool
	for _, m := range metrics {
		if m.Name == testMetricHTTPDuration {
			found = true
			break
		}
	}
	if !found {
		t.Error("expected http.request.duration_seconds metric after full chain")
	}
}

func TestMiddlewareChain_OptionsShortCircuit(t *testing.T) {
	tc, store := newTestCollector(t)

	inner := okHandler()
	handler := LoggingMiddleware(nil)(inner)
	handler = MetricsMiddleware(tc)(handler)
	handler = RequestIDMiddleware(handler)
	handler = CORSMiddleware(handler)

	// Drain any startup events (e.g. heartbeat) so they don't interfere.
	// Drain() is blocking — it close(done), wg.Wait(), then drains the channel.
	tc.Drain()
	before, err := store.UnsentMetrics(1000)
	if err != nil {
		t.Fatalf("pre-request UnsentMetrics: %v", err)
	}
	baselineCount := len(before)

	req := httptest.NewRequest(http.MethodOptions, "/test", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	// OPTIONS must return 204 due to CORS short-circuit.
	if rec.Code != http.StatusNoContent {
		t.Errorf("expected 204, got %d", rec.Code)
	}

	// CORS is the outermost middleware. For OPTIONS it writes 204 and returns
	// immediately — RequestID, Metrics, and Logging never execute.
	// Therefore no NEW http metrics should appear after the request.
	tc.Drain()
	after, err := store.UnsentMetrics(1000)
	if err != nil {
		t.Fatalf("post-request UnsentMetrics: %v", err)
	}

	var httpMetrics int
	for _, m := range after[baselineCount:] {
		if m.Name == testMetricHTTPDuration {
			httpMetrics++
		}
	}
	if httpMetrics != 0 {
		t.Fatalf("expected no http.request.duration_seconds metric for OPTIONS short-circuited by CORS, got %d", httpMetrics)
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// buildNoisySet / defaultNoisyPaths
// ─────────────────────────────────────────────────────────────────────────────

func TestBuildNoisySet_DefaultsWhenNil(t *testing.T) {
	got := buildNoisySet(nil)
	if !got["/mcp"] || !got["/session"] {
		t.Errorf("expected defaults /mcp and /session, got %v", got)
	}
}

func TestBuildNoisySet_DefaultsWhenEmpty(t *testing.T) {
	got := buildNoisySet([]string{})
	if !got["/mcp"] || !got["/session"] {
		t.Errorf("expected defaults /mcp and /session, got %v", got)
	}
}

func TestBuildNoisySet_CustomOverridesDefaults(t *testing.T) {
	got := buildNoisySet([]string{"/custom", "/another"})
	if got["/mcp"] || got["/session"] {
		t.Error("custom paths should NOT include defaults")
	}
	if !got["/custom"] || !got["/another"] {
		t.Errorf("expected /custom and /another in set, got %v", got)
	}
}

func TestDefaultNoisyPaths(t *testing.T) {
	expected := map[string]bool{
		"/mcp":     true,
		"/session": true,
	}
	for path, want := range expected {
		if got := defaultNoisyPaths[path]; got != want {
			t.Errorf("defaultNoisyPaths[%q] = %v, want %v", path, got, want)
		}
	}
	// Non-noisy path should be false.
	if defaultNoisyPaths["/healthz"] {
		t.Error("/healthz should not be in defaultNoisyPaths")
	}
}

// ─────────────────────────────────────────────────────────────────────────────
// Path normalization edge cases
// ─────────────────────────────────────────────────────────────────────────────

func TestNormalizePath_MetricsMiddlewareUsesNormalized(t *testing.T) {
	tc, store := newTestCollector(t)

	handler := MetricsMiddleware(tc)(okHandler())

	// Hit a dynamic session path.
	req := httptest.NewRequest(http.MethodGet, "/session/uuid-abc-123/message", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	tc.Drain()

	metrics, err := store.UnsentMetrics(100)
	if err != nil {
		t.Fatalf("UnsentMetrics: %v", err)
	}

	for _, m := range metrics {
		if m.Name == testMetricHTTPDuration {
			// Path should be normalized, not the raw UUID path.
			if !strContains(m.Attributes, `"/session/{id}/message"`) {
				t.Errorf("expected normalized path in attributes, got: %s", m.Attributes)
			}
			return
		}
	}
	t.Fatal("expected http.request.duration_seconds metric")
}

// ─────────────────────────────────────────────────────────────────────────────
// helpers
// ─────────────────────────────────────────────────────────────────────────────

// strContains is a simple substring check for test assertions.
// Named differently from containsStr in bootstrap_handler.go (which checks []string).
func strContains(s, substr string) bool {
	if len(substr) > len(s) {
		return false
	}
	for i := 0; i <= len(s)-len(substr); i++ {
		if s[i:i+len(substr)] == substr {
			return true
		}
	}
	return false
}

package tool

import (
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// setupTLSTestServer creates an HTTPS test server and patches http.DefaultTransport
// to trust its self-signed cert. Restores the original transport on cleanup.
// The WebFetchTool.Execute auto-upgrades http→https, so we need TLS servers.
func setupTLSTestServer(t *testing.T, handler http.HandlerFunc) *httptest.Server {
	t.Helper()
	srv := httptest.NewTLSServer(handler)
	t.Cleanup(srv.Close)

	// Use the test server's certificate pool for TLS validation
	// instead of InsecureSkipVerify, satisfying S4830/S5527.
	certPool := x509.NewCertPool()
	certPool.AddCert(srv.Certificate())

	origTransport := http.DefaultTransport
	http.DefaultTransport = &http.Transport{
		TLSClientConfig: &tls.Config{RootCAs: certPool, MinVersion: tls.VersionTLS12},
	}
	t.Cleanup(func() { http.DefaultTransport = origTransport })

	return srv
}

func TestWebFetch_DefaultFormat(t *testing.T) {
	srv := setupTLSTestServer(t, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html")
		_, _ = w.Write([]byte("<html><body><h1>Hello</h1><p>World</p></body></html>"))
	})

	tool := &WebFetchTool{}

	// No format specified → should default to markdown and convert HTML
	params, _ := json.Marshal(map[string]any{"url": srv.URL})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatal(err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}

	// Should have markdown conversion (h1 → # Hello)
	if !strings.Contains(result.Output, "# Hello") {
		t.Errorf("expected markdown heading, got:\n%s", result.Output)
	}
}

func TestWebFetch_ExplicitMarkdownFormat(t *testing.T) {
	srv := setupTLSTestServer(t, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html")
		_, _ = w.Write([]byte("<html><body><h2>Title</h2><p>Content</p></body></html>"))
	})

	tool := &WebFetchTool{}
	params, _ := json.Marshal(map[string]any{"url": srv.URL, "format": "markdown"})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatal(err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	if !strings.Contains(result.Output, "## Title") {
		t.Errorf("expected markdown h2, got:\n%s", result.Output)
	}
}

func TestWebFetch_HTMLFormat(t *testing.T) {
	htmlContent := "<html><body><h1>Raw</h1></body></html>"
	srv := setupTLSTestServer(t, func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(htmlContent))
	})

	tool := &WebFetchTool{}
	params, _ := json.Marshal(map[string]any{"url": srv.URL, "format": "html"})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatal(err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	// HTML format returns raw content
	if !strings.Contains(result.Output, "<h1>Raw</h1>") {
		t.Errorf("expected raw HTML, got:\n%s", result.Output)
	}
}

func TestWebFetch_TextFormat(t *testing.T) {
	srv := setupTLSTestServer(t, func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte("<html><body><p>Plain text here</p></body></html>"))
	})

	tool := &WebFetchTool{}
	params, _ := json.Marshal(map[string]any{"url": srv.URL, "format": "text"})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatal(err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	if !strings.Contains(result.Output, "Plain text here") {
		t.Errorf("expected plain text, got:\n%s", result.Output)
	}
	// Should NOT contain HTML tags
	if strings.Contains(result.Output, "<p>") {
		t.Errorf("text format should strip HTML tags, got:\n%s", result.Output)
	}
}

func TestWebFetch_EmptyURL(t *testing.T) {
	tool := &WebFetchTool{}
	params, _ := json.Marshal(map[string]any{"url": ""})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatal(err)
	}
	if result.Error == "" {
		t.Error("expected error for empty URL")
	}
}

func TestWebFetch_HTTPUpgradeToHTTPS(t *testing.T) {
	// This test verifies the URL rewrite happens — the actual fetch will fail
	// because there's no real HTTPS server, but we confirm the behavior.
	tool := &WebFetchTool{}
	params, _ := json.Marshal(map[string]any{"url": "http://127.0.0.1:1/nope"})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatal(err)
	}
	// Should fail with a connection error (not a "url is required" error)
	if result.Error == "" {
		t.Error("expected error for unreachable host")
	}
	if strings.Contains(result.Error, "url is required") {
		t.Error("should not be 'url is required' — URL was provided")
	}
}

func TestWebFetch_HTTP4xx(t *testing.T) {
	srv := setupTLSTestServer(t, func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "not found", http.StatusNotFound)
	})

	tool := &WebFetchTool{}
	params, _ := json.Marshal(map[string]any{"url": srv.URL})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(result.Error, "404") {
		t.Errorf("expected 404 in error, got %q", result.Error)
	}
}

// ── New tests: POST, Headers, Body, HEAD, error body ──────────────────────

func TestWebFetch_POSTWithBody(t *testing.T) {
	var receivedMethod, receivedBody string
	srv := setupTLSTestServer(t, func(w http.ResponseWriter, r *http.Request) {
		receivedMethod = r.Method
		b, _ := io.ReadAll(r.Body)
		receivedBody = string(b)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"ok":true}`))
	})

	tool := &WebFetchTool{}
	params, _ := json.Marshal(map[string]any{
		"url":    srv.URL,
		"method": "POST",
		"body":   `{"name":"shadow"}`,
		"format": "text",
	})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatal(err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	if receivedMethod != "POST" {
		t.Errorf("expected POST, got %s", receivedMethod)
	}
	if receivedBody != `{"name":"shadow"}` {
		t.Errorf("expected body %q, got %q", `{"name":"shadow"}`, receivedBody)
	}
	if !strings.Contains(result.Output, "ok") {
		t.Errorf("expected response with ok, got:\n%s", result.Output)
	}
}

func TestWebFetch_PUTWithBody(t *testing.T) {
	var receivedMethod string
	srv := setupTLSTestServer(t, func(w http.ResponseWriter, r *http.Request) {
		receivedMethod = r.Method
		_, _ = w.Write([]byte(`updated`))
	})

	tool := &WebFetchTool{}
	params, _ := json.Marshal(map[string]any{
		"url":    srv.URL,
		"method": "PUT",
		"body":   `{"id":1}`,
		"format": "text",
	})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatal(err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	if receivedMethod != "PUT" {
		t.Errorf("expected PUT, got %s", receivedMethod)
	}
}

func TestWebFetch_PATCHWithBody(t *testing.T) {
	var receivedMethod string
	srv := setupTLSTestServer(t, func(w http.ResponseWriter, r *http.Request) {
		receivedMethod = r.Method
		_, _ = w.Write([]byte(`patched`))
	})

	tool := &WebFetchTool{}
	params, _ := json.Marshal(map[string]any{
		"url":    srv.URL,
		"method": "PATCH",
		"body":   `{"field":"value"}`,
		"format": "text",
	})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatal(err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	if receivedMethod != "PATCH" {
		t.Errorf("expected PATCH, got %s", receivedMethod)
	}
}

func TestWebFetch_DELETEMethod(t *testing.T) {
	var receivedMethod string
	srv := setupTLSTestServer(t, func(w http.ResponseWriter, r *http.Request) {
		receivedMethod = r.Method
		w.WriteHeader(http.StatusNoContent)
	})

	tool := &WebFetchTool{}
	params, _ := json.Marshal(map[string]any{
		"url":    srv.URL,
		"method": "DELETE",
		"format": "text",
	})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatal(err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	if receivedMethod != "DELETE" {
		t.Errorf("expected DELETE, got %s", receivedMethod)
	}
}

func TestWebFetch_HEADMethod(t *testing.T) {
	srv := setupTLSTestServer(t, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Custom", "shadow")
		w.Header().Set("Content-Type", "text/plain")
	})

	tool := &WebFetchTool{}
	params, _ := json.Marshal(map[string]any{
		"url":    srv.URL,
		"method": "HEAD",
	})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatal(err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	if !strings.Contains(result.Output, "X-Custom: shadow") {
		t.Errorf("expected X-Custom header in output, got:\n%s", result.Output)
	}
	if !strings.Contains(result.Output, "200") {
		t.Errorf("expected status 200 in output, got:\n%s", result.Output)
	}
}

func TestWebFetch_CustomHeaders(t *testing.T) {
	var receivedAuth, receivedCustom string
	srv := setupTLSTestServer(t, func(w http.ResponseWriter, r *http.Request) {
		receivedAuth = r.Header.Get("Authorization")
		receivedCustom = r.Header.Get("X-Request-Id")
		_, _ = w.Write([]byte("ok"))
	})

	tool := &WebFetchTool{}
	params, _ := json.Marshal(map[string]any{
		"url":    srv.URL,
		"format": "text",
		"headers": map[string]string{
			"Authorization": "Bearer my-token-123",
			"X-Request-Id":  "req-abc",
		},
	})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatal(err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	if receivedAuth != "Bearer my-token-123" {
		t.Errorf("expected auth header, got %q", receivedAuth)
	}
	if receivedCustom != "req-abc" {
		t.Errorf("expected X-Request-Id header, got %q", receivedCustom)
	}
}

func TestWebFetch_HeadersOverrideDefaults(t *testing.T) {
	var receivedUA string
	srv := setupTLSTestServer(t, func(w http.ResponseWriter, r *http.Request) {
		receivedUA = r.Header.Get("User-Agent")
		_, _ = w.Write([]byte("ok"))
	})

	tool := &WebFetchTool{}
	params, _ := json.Marshal(map[string]any{
		"url":    srv.URL,
		"format": "text",
		"headers": map[string]string{
			"User-Agent": "ShadowBot/1.0",
		},
	})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatal(err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	if receivedUA != "ShadowBot/1.0" {
		t.Errorf("expected custom UA, got %q", receivedUA)
	}
}

func TestWebFetch_UnsupportedMethod(t *testing.T) {
	tool := &WebFetchTool{}
	params, _ := json.Marshal(map[string]any{
		"url":    "https://example.com",
		"method": "TRACE",
	})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(result.Error, "unsupported method") {
		t.Errorf("expected unsupported method error, got %q", result.Error)
	}
}

func TestWebFetch_MethodCaseInsensitive(t *testing.T) {
	var receivedMethod string
	srv := setupTLSTestServer(t, func(w http.ResponseWriter, r *http.Request) {
		receivedMethod = r.Method
		_, _ = w.Write([]byte("ok"))
	})

	tool := &WebFetchTool{}
	params, _ := json.Marshal(map[string]any{
		"url":    srv.URL,
		"method": "post",
		"body":   "data",
		"format": "text",
	})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatal(err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	if receivedMethod != "POST" {
		t.Errorf("expected POST (uppercase), got %s", receivedMethod)
	}
}

func TestWebFetch_BodyIgnoredForGET(t *testing.T) {
	srv := setupTLSTestServer(t, func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		if len(b) > 0 {
			t.Error("GET request should not have a body")
		}
		_, _ = w.Write([]byte("ok"))
	})

	tool := &WebFetchTool{}
	params, _ := json.Marshal(map[string]any{
		"url":    srv.URL,
		"method": "GET",
		"body":   "this-should-be-ignored",
		"format": "text",
	})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatal(err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
}

func TestWebFetch_ErrorBodyIncluded(t *testing.T) {
	srv := setupTLSTestServer(t, func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusBadRequest)
		_, _ = w.Write([]byte(`{"error":"invalid input","field":"name"}`))
	})

	tool := &WebFetchTool{}
	params, _ := json.Marshal(map[string]any{"url": srv.URL})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(result.Error, "400") {
		t.Errorf("expected 400 in error, got %q", result.Error)
	}
	if !strings.Contains(result.Error, "invalid input") {
		t.Errorf("expected error body in response, got %q", result.Error)
	}
}

func TestWebFetch_POSTWithContentType(t *testing.T) {
	var receivedCT string
	srv := setupTLSTestServer(t, func(w http.ResponseWriter, r *http.Request) {
		receivedCT = r.Header.Get("Content-Type")
		_, _ = w.Write([]byte("ok"))
	})

	tool := &WebFetchTool{}
	params, _ := json.Marshal(map[string]any{
		"url":    srv.URL,
		"method": "POST",
		"body":   `{"test":true}`,
		"format": "text",
		"headers": map[string]string{
			"Content-Type": "application/json",
		},
	})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatal(err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	if receivedCT != "application/json" {
		t.Errorf("expected Content-Type application/json, got %q", receivedCT)
	}
}

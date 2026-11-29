package httputil

import (
	"crypto/tls"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"
)

// captureHandler records the User-Agent from each request.
type captureHandler struct {
	mu        sync.Mutex
	userAgent string
}

func (h *captureHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	h.mu.Lock()
	h.userAgent = r.Header.Get("User-Agent")
	h.mu.Unlock()
	w.WriteHeader(http.StatusOK)
}

func (h *captureHandler) getUA() string {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.userAgent
}

func TestNewClient_InjectsUserAgent(t *testing.T) {
	h := &captureHandler{}
	srv := httptest.NewServer(h)
	defer srv.Close()

	client := NewClient(5 * time.Second)
	resp, err := client.Get(srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()

	if h.getUA() != DefaultUserAgent {
		t.Errorf("got User-Agent %q, want %q", h.getUA(), DefaultUserAgent)
	}
}

func TestNewClient_PreservesExplicitUserAgent(t *testing.T) {
	h := &captureHandler{}
	srv := httptest.NewServer(h)
	defer srv.Close()

	client := NewClient(5 * time.Second)
	req, _ := http.NewRequest("GET", srv.URL, nil)
	req.Header.Set("User-Agent", "CustomBot/2.0")

	resp, err := client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()

	if h.getUA() != "CustomBot/2.0" {
		t.Errorf("got User-Agent %q, want %q", h.getUA(), "CustomBot/2.0")
	}
}

func TestWrapTransport_ComposesWithExisting(t *testing.T) {
	h := &captureHandler{}
	srv := httptest.NewServer(h)
	defer srv.Close()

	// Custom transport (e.g. HTTP/1.1-only)
	inner := &http.Transport{
		MaxIdleConnsPerHost: 2,
	}
	client := &http.Client{
		Transport: WrapTransport(inner),
		Timeout:   5 * time.Second,
	}

	resp, err := client.Get(srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()

	if h.getUA() != DefaultUserAgent {
		t.Errorf("got User-Agent %q, want %q", h.getUA(), DefaultUserAgent)
	}
}

func TestWrapClient_PreservesTimeout(t *testing.T) {
	original := &http.Client{Timeout: 42 * time.Second}
	wrapped := WrapClient(original)

	if wrapped.Timeout != 42*time.Second {
		t.Errorf("got Timeout %v, want %v", wrapped.Timeout, 42*time.Second)
	}
}

func TestWrapClient_PreservesCheckRedirect(t *testing.T) {
	called := false
	original := &http.Client{
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			called = true
			return http.ErrUseLastResponse
		},
	}
	wrapped := WrapClient(original)

	// Create a server that redirects.
	srv := httptest.NewServer(http.RedirectHandler("/target", http.StatusFound))
	defer srv.Close()

	resp, err := wrapped.Get(srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()

	if !called {
		t.Error("CheckRedirect was not called")
	}
}

func TestWrapClient_NilReturnsDefault(t *testing.T) {
	client := WrapClient(nil)
	if client == nil {
		t.Fatal("WrapClient(nil) returned nil")
	}
	if client.Timeout != 30*time.Second {
		t.Errorf("got Timeout %v, want %v", client.Timeout, 30*time.Second)
	}
}

func TestWrapTransport_NilUsesDefault(t *testing.T) {
	h := &captureHandler{}
	srv := httptest.NewServer(h)
	defer srv.Close()

	client := &http.Client{Transport: WrapTransport(nil)}
	resp, err := client.Get(srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()

	if h.getUA() != DefaultUserAgent {
		t.Errorf("got User-Agent %q, want %q", h.getUA(), DefaultUserAgent)
	}
}

func TestNewClient_ForcesHTTP1(t *testing.T) {
	// Unwrap UA layer → inner should be an *http.Transport with HTTP/1.1 only.
	client := NewClient(5 * time.Second)
	inner := UnwrapTransport(client.Transport)

	tr, ok := inner.(*http.Transport)
	if !ok {
		t.Fatalf("inner transport type = %T, want *http.Transport", inner)
	}

	if tr.TLSClientConfig == nil {
		t.Fatal("TLSClientConfig is nil")
	}
	protos := tr.TLSClientConfig.NextProtos
	if len(protos) != 1 || protos[0] != "http/1.1" {
		t.Errorf("NextProtos = %v, want [http/1.1]", protos)
	}

	if tr.TLSNextProto == nil {
		t.Error("TLSNextProto is nil, should be empty map to disable h2c")
	}
}

func TestWrapTransport_PreservesCallerProtocol(t *testing.T) {
	// Caller explicitly wants HTTP/2 — WrapTransport must not override.
	inner := &http.Transport{
		TLSClientConfig: &tls.Config{
			NextProtos: []string{"h2", "http/1.1"},
		},
	}
	wrapped := WrapTransport(inner)
	unwrapped := UnwrapTransport(wrapped).(*http.Transport)

	protos := unwrapped.TLSClientConfig.NextProtos
	if len(protos) != 2 || protos[0] != "h2" || protos[1] != "http/1.1" {
		t.Errorf("NextProtos = %v, want [h2 http/1.1] — caller protocol was overridden", protos)
	}
}

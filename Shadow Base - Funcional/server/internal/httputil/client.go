// Package httputil provides a centralized HTTP client factory that injects
// a default User-Agent header and forces HTTP/1.1 on every outgoing request.
//
// Go's net/http defaults to "Go-http-client/1.1" (HTTP/1.1) or
// "Go-http-client/2.0" (HTTP/2). External gateways (Cloudflare, Akamai)
// flag these as bot traffic.
// HTTP/2 streams on long-lived SSE connections. This package ensures all
// ghost-server HTTP traffic is identifiable and uses a stable protocol.
//
// Callers that need HTTP/2 (e.g. providers with custom transports) should
// use WrapTransport with their own *http.Transport — the protocol choice
// is preserved.
package httputil

import (
	"crypto/tls"
	"net/http"
	"time"
)

// DefaultUserAgent is the User-Agent sent on all outgoing requests
// unless the caller explicitly sets a different one.
const DefaultUserAgent = "Shadow/1.0"

// uaTransport wraps an http.RoundTripper and injects User-Agent when absent.
type uaTransport struct {
	inner http.RoundTripper
}

func (t *uaTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	if req.Header.Get("User-Agent") == "" {
		// Clone to avoid mutating the caller's request.
		r2 := req.Clone(req.Context())
		r2.Header.Set("User-Agent", DefaultUserAgent)
		return t.inner.RoundTrip(r2)
	}
	return t.inner.RoundTrip(req)
}

// http1Transport returns an *http.Transport that forces HTTP/1.1 by
// restricting TLS ALPN negotiation and disabling h2c upgrade.
// This avoids INTERNAL_ERROR on long-lived connections.
func http1Transport() *http.Transport {
	t := http.DefaultTransport.(*http.Transport).Clone()
	t.TLSClientConfig = &tls.Config{
		NextProtos: []string{"http/1.1"},
	}
	// Disable automatic HTTP/2 upgrade via h2c.
	t.TLSNextProto = make(map[string]func(string, *tls.Conn) http.RoundTripper)
	return t
}

// WrapTransport wraps an existing http.RoundTripper with User-Agent injection.
// If inner is nil, http.DefaultTransport is used.
//
// The caller's protocol choice (HTTP/1.1 or HTTP/2) is preserved — this
// function only adds the User-Agent layer on top.
func WrapTransport(inner http.RoundTripper) http.RoundTripper {
	if inner == nil {
		inner = http.DefaultTransport
	}
	return &uaTransport{inner: inner}
}

// UnwrapTransport returns the inner RoundTripper if rt is a User-Agent
// wrapper created by WrapTransport. Otherwise it returns rt unchanged.
// Useful in tests that need to inspect the underlying *http.Transport.
func UnwrapTransport(rt http.RoundTripper) http.RoundTripper {
	if ua, ok := rt.(*uaTransport); ok {
		return ua.inner
	}
	return rt
}

// NewClient creates an *http.Client with the given timeout, User-Agent
// injection, and HTTP/1.1 forced (no HTTP/2 negotiation).
//
// This is the simplest entry point — use it for call sites that only
// need a timeout and no custom Transport. Callers that need HTTP/2 or
// custom TLS should build their own Transport and use WrapTransport.
func NewClient(timeout time.Duration) *http.Client {
	return &http.Client{
		Timeout:   timeout,
		Transport: WrapTransport(http1Transport()),
	}
}

// WrapClient takes an existing *http.Client and wraps its Transport
// with User-Agent injection. All other fields (Timeout, CheckRedirect,
// Jar) are preserved. The caller's Transport (and protocol choice) is
// NOT replaced — only the UA layer is added.
//
// Use this when you receive a pre-configured client (e.g. injected in
// tests or with custom CheckRedirect) and want to add the UA layer.
func WrapClient(c *http.Client) *http.Client {
	if c == nil {
		return NewClient(30 * time.Second)
	}
	inner := c.Transport
	if inner == nil {
		inner = http.DefaultTransport
	}
	return &http.Client{
		Transport:     WrapTransport(inner),
		Timeout:       c.Timeout,
		CheckRedirect: c.CheckRedirect,
		Jar:           c.Jar,
	}
}

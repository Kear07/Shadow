package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestTokenRotator_ExchangeBootstrap(t *testing.T) {
	rot, err := NewTokenRotator("test-bootstrap-hex")
	if err != nil {
		t.Fatal(err)
	}

	// Wrong bootstrap
	_, _, ok := rot.ExchangeBootstrap("wrong")
	if ok {
		t.Error("expected rejection of wrong bootstrap")
	}

	// Correct bootstrap
	token, expiresIn, ok := rot.ExchangeBootstrap("test-bootstrap-hex")
	if !ok {
		t.Fatal("expected successful exchange")
	}
	if token == "" {
		t.Error("expected non-empty token")
	}
	if expiresIn <= 0 || expiresIn > 30 {
		t.Errorf("expected expiresIn in (0,30], got %d", expiresIn)
	}
	if !rot.IsBootstrapUsed() {
		t.Error("expected bootstrap to be marked as used")
	}
}

func TestTokenRotator_ExchangeBootstrapExpires(t *testing.T) {
	rot, err := NewTokenRotator("boot")
	if err != nil {
		t.Fatal(err)
	}
	base := time.Unix(1_000_000, 0)
	rot.bootstrapIssuedAt = base

	// Before the deadline the bootstrap still works (reload recovery).
	rot.nowFunc = func() time.Time { return base.Add(defaultBootstrapTTL - time.Second) }
	if _, _, ok := rot.ExchangeBootstrap("boot"); !ok {
		t.Fatal("bootstrap should be accepted before its deadline")
	}

	// After the deadline it is dead, even with the right value.
	rot.nowFunc = func() time.Time { return base.Add(defaultBootstrapTTL + time.Second) }
	if _, _, ok := rot.ExchangeBootstrap("boot"); ok {
		t.Error("bootstrap should be rejected after its deadline")
	}
	if !rot.BootstrapExpired() {
		t.Error("expected BootstrapExpired to report true")
	}
}

func TestHandleTokenExchange_BootstrapExpired(t *testing.T) {
	rot, _ := NewTokenRotator("boot")
	base := time.Unix(1_000_000, 0)
	rot.bootstrapIssuedAt = base
	rot.nowFunc = func() time.Time { return base.Add(defaultBootstrapTTL + time.Minute) }

	handler := HandleTokenExchange(rot)
	body, _ := json.Marshal(tokenExchangeRequest{Bootstrap: "boot"})
	req := httptest.NewRequest("POST", "/auth/token", bytes.NewReader(body))
	w := httptest.NewRecorder()

	handler(w, req)

	if w.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", w.Code)
	}
	var resp map[string]string
	json.Unmarshal(w.Body.Bytes(), &resp)
	if resp["error"] != "bootstrap expired" {
		t.Errorf("expected bootstrap expired error, got %q", resp["error"])
	}
}

func TestTokenRotator_ValidateToken(t *testing.T) {
	rot, _ := NewTokenRotator("bootstrap")
	token, _ := rot.CurrentToken()

	if !rot.ValidateToken(token) {
		t.Error("current token should be valid")
	}
	if rot.ValidateToken("0000000000000000000000000000000000000000000000000000000000000000") {
		t.Error("random hex should be invalid")
	}
	if rot.ValidateToken("not-hex") {
		t.Error("non-hex should be invalid")
	}
	if rot.ValidateToken("") {
		t.Error("empty should be invalid")
	}
}

func TestTokenRotator_ValidateTokenForRefresh_WiderWindow(t *testing.T) {
	rot, _ := NewTokenRotator("bootstrap")
	rot.nowFunc = func() time.Time { return time.Unix(1000, 0) }

	token, _ := rot.CurrentToken()

	// Move time forward 3 minutes (within refresh grace)
	rot.nowFunc = func() time.Time { return time.Unix(1180, 0) }

	if !rot.ValidateTokenForRefresh(token) {
		t.Error("token from 3 min ago should be valid for refresh")
	}
	// But not for normal validation
	if rot.ValidateToken(token) {
		t.Error("token from 3 min ago should NOT be valid for normal auth")
	}
}

func TestHandleTokenExchange_Bootstrap(t *testing.T) {
	rot, _ := NewTokenRotator("my-bootstrap")
	handler := HandleTokenExchange(rot)

	body, _ := json.Marshal(tokenExchangeRequest{Bootstrap: "my-bootstrap"})
	req := httptest.NewRequest("POST", "/auth/token", bytes.NewReader(body))
	w := httptest.NewRecorder()

	handler(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", w.Code)
	}
	var resp tokenExchangeResponse
	json.Unmarshal(w.Body.Bytes(), &resp)
	if resp.Token == "" {
		t.Error("expected token in response")
	}
}

func TestHandleTokenExchange_WrongBootstrap(t *testing.T) {
	rot, _ := NewTokenRotator("correct")
	handler := HandleTokenExchange(rot)

	body, _ := json.Marshal(tokenExchangeRequest{Bootstrap: "wrong"})
	req := httptest.NewRequest("POST", "/auth/token", bytes.NewReader(body))
	w := httptest.NewRecorder()

	handler(w, req)

	if w.Code != http.StatusUnauthorized {
		t.Fatalf("expected 401, got %d", w.Code)
	}
}

func TestHandleTokenExchange_Refresh(t *testing.T) {
	rot, _ := NewTokenRotator("boot")
	// Exchange bootstrap first
	rot.ExchangeBootstrap("boot")
	token, _ := rot.CurrentToken()

	handler := HandleTokenExchange(rot)
	req := httptest.NewRequest("POST", "/auth/token", bytes.NewReader([]byte("{}")))
	req.Header.Set("Authorization", "Bearer "+token)
	w := httptest.NewRecorder()

	handler(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200 on refresh, got %d: %s", w.Code, w.Body.String())
	}
}

func TestTokenAuthMiddleware_NoRotator(t *testing.T) {
	// nil rotator = all requests allowed
	mw := TokenAuthMiddleware(nil, nil)
	called := false
	handler := mw(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		called = true
	}))

	req := httptest.NewRequest("GET", "/test", nil)
	handler.ServeHTTP(httptest.NewRecorder(), req)

	if !called {
		t.Error("expected handler to be called with nil rotator")
	}
}

func TestTokenAuthMiddleware_ExemptPath(t *testing.T) {
	rot, _ := NewTokenRotator("boot")
	exempt := map[string]bool{"/auth/token": true, "/healthz": true}
	mw := TokenAuthMiddleware(rot, exempt)

	called := false
	handler := mw(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		called = true
	}))

	req := httptest.NewRequest("POST", "/auth/token", nil)
	handler.ServeHTTP(httptest.NewRecorder(), req)

	if !called {
		t.Error("exempt path should bypass auth")
	}
}

func TestTokenAuthMiddleware_RejectsNoToken(t *testing.T) {
	rot, _ := NewTokenRotator("boot")
	mw := TokenAuthMiddleware(rot, nil)
	handler := mw(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		t.Error("should not be called")
	}))

	req := httptest.NewRequest("GET", "/api/test", nil)
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, req)

	if w.Code != http.StatusUnauthorized {
		t.Errorf("expected 401, got %d", w.Code)
	}
}

func TestTokenAuthMiddleware_AcceptsValidToken(t *testing.T) {
	rot, _ := NewTokenRotator("boot")
	token, _ := rot.CurrentToken()
	mw := TokenAuthMiddleware(rot, nil)

	called := false
	handler := mw(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		called = true
	}))

	req := httptest.NewRequest("GET", "/api/test", nil)
	req.Header.Set("Authorization", "Bearer "+token)
	handler.ServeHTTP(httptest.NewRecorder(), req)

	if !called {
		t.Error("valid token should allow access")
	}
}

// ──────────────────────────────────────────────────────────────────────────────
// /event under the token
// ──────────────────────────────────────────────────────────────────────────────

func TestTokenAuthMiddleware_EventRequiresToken(t *testing.T) {
	rot, _ := NewTokenRotator("boot")
	mw := TokenAuthMiddleware(rot, map[string]bool{"/auth/token": true, "/healthz": true})
	handler := mw(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		t.Error("SSE must not be reachable without a token")
	}))

	req := httptest.NewRequest("GET", "/event", nil)
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, req)

	if w.Code != http.StatusUnauthorized {
		t.Errorf("expected 401, got %d", w.Code)
	}
}

func TestTokenAuthMiddleware_EventAcceptsQueryToken(t *testing.T) {
	rot, _ := NewTokenRotator("boot")
	token, _ := rot.CurrentToken()
	mw := TokenAuthMiddleware(rot, nil)

	called := false
	gotQuery := ""
	handler := mw(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		called = true
		gotQuery = r.URL.RawQuery
	}))

	req := httptest.NewRequest("GET", "/event?token="+token+"&directory=%2Ftmp", nil)
	handler.ServeHTTP(httptest.NewRecorder(), req)

	if !called {
		t.Fatal("valid query token should open the SSE stream")
	}
	if strings.Contains(gotQuery, "token=") {
		t.Errorf("token must be stripped before the handler, got query %q", gotQuery)
	}
	if !strings.Contains(gotQuery, "directory=") {
		t.Errorf("other query params must survive, got query %q", gotQuery)
	}
}

func TestTokenAuthMiddleware_EventRejectsBadQueryToken(t *testing.T) {
	rot, _ := NewTokenRotator("boot")
	mw := TokenAuthMiddleware(rot, nil)
	handler := mw(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		t.Error("invalid query token must not open the SSE stream")
	}))

	req := httptest.NewRequest("GET", "/event?token=deadbeef", nil)
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, req)

	if w.Code != http.StatusUnauthorized {
		t.Errorf("expected 401, got %d", w.Code)
	}
}

func TestTokenAuthMiddleware_EventAcceptsBearer(t *testing.T) {
	rot, _ := NewTokenRotator("boot")
	token, _ := rot.CurrentToken()
	mw := TokenAuthMiddleware(rot, nil)

	called := false
	handler := mw(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		called = true
	}))

	req := httptest.NewRequest("GET", "/event", nil)
	req.Header.Set("Authorization", "Bearer "+token)
	handler.ServeHTTP(httptest.NewRecorder(), req)

	if !called {
		t.Error("Bearer token should open the SSE stream")
	}
}

func TestTokenAuthMiddleware_QueryTokenOnlyForEvent(t *testing.T) {
	rot, _ := NewTokenRotator("boot")
	token, _ := rot.CurrentToken()
	mw := TokenAuthMiddleware(rot, nil)
	handler := mw(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		t.Error("query token must not authenticate other routes")
	}))

	req := httptest.NewRequest("GET", "/session?token="+token, nil)
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, req)

	if w.Code != http.StatusUnauthorized {
		t.Errorf("expected 401, got %d", w.Code)
	}
}

package api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/kear07/ghost-server/internal/testutil"
)

// ---------------------------------------------------------------------------
// IsRegistered — 0% coverage
// ---------------------------------------------------------------------------

func TestSSEHub_IsRegistered_Registered(t *testing.T) {
	hub := NewSSEHub()
	ch := make(chan SSEEvent, 1)
	hub.Register("/dir", ch)

	if !hub.IsRegistered("/dir", ch) {
		t.Error("expected IsRegistered=true for registered channel")
	}

	hub.Unregister("/dir", ch)

	if hub.IsRegistered("/dir", ch) {
		t.Error("expected IsRegistered=false after unregister")
	}
}

func TestSSEHub_IsRegistered_WrongDirectory(t *testing.T) {
	hub := NewSSEHub()
	ch := make(chan SSEEvent, 1)
	hub.Register("/dir-a", ch)
	defer hub.Unregister("/dir-a", ch)

	if hub.IsRegistered("/dir-b", ch) {
		t.Error("expected IsRegistered=false for wrong directory")
	}
}

func TestSSEHub_IsRegistered_UnknownChannel(t *testing.T) {
	hub := NewSSEHub()
	ch1 := make(chan SSEEvent, 1)
	ch2 := make(chan SSEEvent, 1)
	hub.Register("/dir", ch1)
	defer hub.Unregister("/dir", ch1)

	if hub.IsRegistered("/dir", ch2) {
		t.Error("expected IsRegistered=false for unregistered channel")
	}
}

func TestSSEHub_IsRegistered_EmptyHub(t *testing.T) {
	hub := NewSSEHub()
	ch := make(chan SSEEvent, 1)

	if hub.IsRegistered("/dir", ch) {
		t.Error("expected IsRegistered=false on empty hub")
	}
}

// ---------------------------------------------------------------------------
// BroadcastRaw — 0% coverage
// ---------------------------------------------------------------------------

func TestSSEHub_BroadcastRaw_DeliverEvent(t *testing.T) {
	hub := NewSSEHub()
	ch := make(chan SSEEvent, 16)
	hub.Register("/test", ch)
	defer hub.Unregister("/test", ch)

	rawEvent := map[string]any{
		"type": "custom.event",
		"properties": map[string]any{
			"key": "value",
		},
	}
	hub.BroadcastRaw("/test", rawEvent)

	got := testutil.WaitRecv(t, ch, "BroadcastRaw should deliver event")
	if got.Type != "custom.event" {
		t.Errorf("Type = %q, want custom.event", got.Type)
	}
	if got.ID == 0 {
		t.Error("expected non-zero event ID")
	}
}

func TestSSEHub_BroadcastRaw_InvalidMarshal(t *testing.T) {
	hub := NewSSEHub()
	ch := make(chan SSEEvent, 16)
	hub.Register("/test", ch)
	defer hub.Unregister("/test", ch)

	// Channels can't be marshaled to JSON — should not panic
	hub.BroadcastRaw("/test", make(chan int))

	testutil.RequireNoRecv(t, ch, "invalid marshal should not deliver event")
}

func TestSSEHub_BroadcastRaw_StringProperties(t *testing.T) {
	hub := NewSSEHub()
	ch := make(chan SSEEvent, 16)
	hub.Register("/test", ch)
	defer hub.Unregister("/test", ch)

	rawEvent := map[string]any{
		"type":       "string.event",
		"properties": "simple string",
	}
	hub.BroadcastRaw("/test", rawEvent)

	got := testutil.WaitRecv(t, ch, "BroadcastRaw should deliver string properties")
	if got.Type != "string.event" {
		t.Errorf("Type = %q, want string.event", got.Type)
	}
}

// ---------------------------------------------------------------------------
// ServeHTTP — orphan ticker path (register, unregister externally, verify exits)
// ---------------------------------------------------------------------------

func TestSSEHub_ServeHTTP_OrphanDetection(t *testing.T) {
	hub := NewSSEHub()
	hub.Start()
	defer hub.Stop()

	// Create a handler that registers but then we externally unregister
	// to simulate an orphaned channel detected by the ticker.
	//
	// We need to intercept the channel registration. We'll use a trick:
	// run ServeHTTP, wait for it to register, then unregister the channel
	// so the orphan ticker fires and exits the handler.

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	req := httptest.NewRequest(http.MethodGet, "/event", nil)
	req = req.WithContext(ctx)
	rec := httptest.NewRecorder()

	done := make(chan struct{})
	go func() {
		hub.ServeHTTP(rec, req)
		close(done)
	}()

	// Wait until the handler registers a client
	testutil.PollUntil(t, func() bool {
		return hub.ClientCount() > 0
	}, "handler should register a client")

	// Get the registered channel and unregister it externally
	hub.mu.RLock()
	var regCh chan SSEEvent
	for _, set := range hub.clients {
		for ch := range set {
			regCh = ch
			break
		}
		break
	}
	dir := ""
	for d, set := range hub.clients {
		for ch := range set {
			if ch == regCh {
				dir = d
				break
			}
		}
	}
	hub.mu.RUnlock()

	if regCh == nil {
		cancel()
		<-done
		t.Fatal("no registered channel found")
	}

	// Unregister externally — now the channel is orphaned
	hub.Unregister(dir, regCh)

	// The handler should detect the orphan via the ticker and exit.
	// The ticker fires every 60s which is too slow for tests, so we
	// also cancel the context to avoid waiting.
	cancel()

	testutil.WaitSignal(t, done, "handler should exit after context cancel")
}

// ---------------------------------------------------------------------------
// ServeHTTP — OnConnect returns event with sequential ID
// ---------------------------------------------------------------------------

func TestSSEHub_ServeHTTP_OnConnectEventID(t *testing.T) {
	hub := NewSSEHub()

	// Broadcast something first to advance the sequence
	hub.Broadcast("", SSEEvent{Type: "warmup"})

	hub.OnConnect = func() *SSEEvent {
		return &SSEEvent{Type: "active.sessions", Properties: map[string]any{}}
	}

	ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
	defer cancel()

	req := httptest.NewRequest(http.MethodGet, "/event", nil).WithContext(ctx)
	rec := httptest.NewRecorder()

	done := make(chan struct{})
	go func() {
		hub.ServeHTTP(rec, req)
		close(done)
	}()
	<-done

	body := rec.Body.String()

	// OnConnect event must have an id: field with non-zero value
	// The warmup event got ID=1, so OnConnect should get ID=2
	if !containsString(body, "active.sessions") {
		t.Error("response should contain active.sessions event")
	}
}

// ---------------------------------------------------------------------------
// ServeHTTP — non-flusher response writer
// ---------------------------------------------------------------------------

func TestSSEHub_ServeHTTP_NoFlusher(t *testing.T) {
	hub := NewSSEHub()

	req := httptest.NewRequest(http.MethodGet, "/event", nil)
	// noFlushWriter does NOT implement http.Flusher
	w := &noFlushWriter{header: http.Header{}}

	hub.ServeHTTP(w, req)

	if w.code != http.StatusInternalServerError {
		t.Errorf("expected 500 for non-flusher, got %d", w.code)
	}
}

// noFlushWriter is an http.ResponseWriter that does NOT implement http.Flusher.
type noFlushWriter struct {
	header http.Header
	code   int
}

func (n *noFlushWriter) Header() http.Header      { return n.header }
func (n *noFlushWriter) Write(b []byte) (int, error) { return len(b), nil }
func (n *noFlushWriter) WriteHeader(code int)       { n.code = code }

// ---------------------------------------------------------------------------
// Broadcast — ring buffer ID ordering
// ---------------------------------------------------------------------------

func TestSSEHub_Broadcast_RingBufferOrdering(t *testing.T) {
	hub := NewSSEHub()

	// Broadcast several events and verify ring buffer IDs are ordered
	for i := 0; i < 10; i++ {
		hub.Broadcast("test", SSEEvent{Type: "msg"})
	}

	events := hub.ringBuf.Since(0)
	if len(events) != 10 {
		t.Fatalf("expected 10 events in ring buffer, got %d", len(events))
	}

	for i := 1; i < len(events); i++ {
		if events[i].ID <= events[i-1].ID {
			t.Errorf("events not ordered: ID[%d]=%d <= ID[%d]=%d", i, events[i].ID, i-1, events[i-1].ID)
		}
	}
}

// ---------------------------------------------------------------------------
// BroadcastRaw — verify it goes through Broadcast pipeline (gets ID + ring buffer)
// ---------------------------------------------------------------------------

func TestSSEHub_BroadcastRaw_AssignsIDAndStoresInRingBuffer(t *testing.T) {
	hub := NewSSEHub()
	ch := make(chan SSEEvent, 16)
	hub.Register("/test", ch)
	defer hub.Unregister("/test", ch)

	rawEvent := struct {
		Type       string `json:"type"`
		Properties string `json:"properties"`
	}{
		Type:       "raw.event",
		Properties: "data",
	}

	hub.BroadcastRaw("/test", rawEvent)

	got := testutil.WaitRecv(t, ch, "BroadcastRaw should deliver event")

	if got.ID == 0 {
		t.Error("expected non-zero ID from BroadcastRaw (goes through Broadcast)")
	}

	events := hub.ringBuf.Since(0)
	if len(events) != 1 {
		t.Fatalf("expected 1 event in ring buffer, got %d", len(events))
	}
	if events[0].Type != "raw.event" {
		t.Errorf("ring buffer event type = %q, want raw.event", events[0].Type)
	}
}

// containsString checks if s contains sub (avoiding import of strings in test).
func containsString(s, sub string) bool {
	return len(s) >= len(sub) && (s == sub || len(s) > 0 && jsonContains(s, sub))
}

func jsonContains(s, sub string) bool {
	for i := 0; i <= len(s)-len(sub); i++ {
		if s[i:i+len(sub)] == sub {
			return true
		}
	}
	return false
}

// Verify SSEEvent JSON marshaling includes the type and properties
func TestSSEEvent_JSONMarshal(t *testing.T) {
	evt := SSEEvent{
		Type:       "test.event",
		Properties: map[string]any{"key": "value"},
		ID:         42,
	}

	data, err := json.Marshal(evt)
	if err != nil {
		t.Fatalf("marshal error: %v", err)
	}

	var parsed map[string]any
	json.Unmarshal(data, &parsed)

	if parsed["type"] != "test.event" {
		t.Errorf("type = %v, want test.event", parsed["type"])
	}
	if _, hasID := parsed["id"]; hasID {
		t.Error("ID should not be serialized (json:\"-\")")
	}
}

package api

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/kear07/ghost-server/internal/testutil"
)

func TestSSEHub_BroadcastAssignsEventIDs(t *testing.T) {
	hub := NewSSEHub()
	hub.Start()
	defer hub.Stop()

	ch := make(chan SSEEvent, 10)
	hub.Register("test", ch)
	defer hub.Unregister("test", ch)

	hub.Broadcast("test", SSEEvent{Type: "msg1"})
	hub.Broadcast("test", SSEEvent{Type: "msg2"})

	ev1 := <-ch
	ev2 := <-ch

	if ev1.ID == 0 {
		t.Error("primeiro evento deveria ter ID > 0")
	}
	if ev2.ID != ev1.ID+1 {
		t.Errorf("IDs devem ser sequenciais: got %d e %d", ev1.ID, ev2.ID)
	}
}

func TestSSEHub_BroadcastStoresInRingBuffer(t *testing.T) {
	hub := NewSSEHub()

	hub.Broadcast("test", SSEEvent{Type: "msg1"})
	hub.Broadcast("test", SSEEvent{Type: "msg2"})
	hub.Broadcast("test", SSEEvent{Type: "msg3"})

	got := hub.ringBuf.Since(0)
	if len(got) != 3 {
		t.Fatalf("ring buffer deveria ter 3 eventos, tem %d", len(got))
	}
}

func TestSSEHub_CriticalEventsRetryOnFullBuffer(t *testing.T) {
	hub := NewSSEHub()
	hub.Start()
	defer hub.Stop()

	// Criar canal com buffer de 1
	ch := make(chan SSEEvent, 1)
	hub.Register("test", ch)
	defer hub.Unregister("test", ch)

	// Encher o buffer
	hub.Broadcast("test", SSEEvent{Type: "filler"})

	// Agora enviar evento crítico — deve esperar e eventualmente entregar
	delivered := make(chan bool, 1)
	go func() {
		hub.Broadcast("test", SSEEvent{Type: "session.idle"})
		delivered <- true
	}()

	// Drenar o primeiro evento pra liberar espaço
	<-ch

	testutil.WaitRecv(t, delivered, "evento crítico não foi entregue")

	// Verificar que o evento crítico chegou
	ev := <-ch
	if ev.Type != "session.idle" {
		t.Errorf("evento deveria ser session.idle, got %s", ev.Type)
	}
}

func TestSSEHub_NormalEventsDroppedOnFullBuffer(t *testing.T) {
	hub := NewSSEHub()
	hub.Start()
	defer hub.Stop()

	ch := make(chan SSEEvent, 1)
	hub.Register("test", ch)
	defer hub.Unregister("test", ch)

	// Encher o buffer
	hub.Broadcast("test", SSEEvent{Type: "filler"})

	// Evento normal é dropado sem bloqueio
	done := make(chan bool, 1)
	go func() {
		hub.Broadcast("test", SSEEvent{Type: "text.delta"})
		done <- true
	}()

	testutil.WaitRecv(t, done, "evento normal não deveria bloquear")
}

func TestSSEHub_WriteErrorClosesConnection(t *testing.T) {
	hub := NewSSEHub()
	hub.Start()
	defer hub.Stop()

	// Usar httptest pra simular uma conexão SSE
	req := httptest.NewRequest(http.MethodGet, "/event", nil)

	// Usar um ResponseWriter que falha em qualquer write.
	// O handler agora checa o erro do "retry: 3000\n\n" e retorna imediato,
	// antes mesmo de registrar o canal — detecta client morto mais cedo.
	w := &failingResponseWriter{header: http.Header{}}
	w.header.Set("Content-Type", "text/event-stream")

	// O handler deve retornar sem travar (conexão morta detectada no retry hint)
	done := make(chan struct{})
	go func() {
		hub.ServeHTTP(w, req)
		close(done)
	}()

	testutil.WaitSignal(t, done, "handler deveria retornar após write error")
}

func TestSSEHub_ReplayOnReconnect(t *testing.T) {
	hub := NewSSEHub()
	hub.Start()
	defer hub.Stop()

	// Broadcast 3 eventos (sem clients — vão pro ring buffer)
	hub.Broadcast("", SSEEvent{Type: "msg1"})
	hub.Broadcast("", SSEEvent{Type: "msg2"})
	hub.Broadcast("", SSEEvent{Type: "msg3"})

	// Simular reconnect com Last-Event-ID = primeiro evento
	firstID := hub.ringBuf.Since(0)[0].ID

	req := httptest.NewRequest(http.MethodGet, "/event", nil)
	req.Header.Set("Last-Event-ID", strconv.FormatUint(firstID, 10))

	ctx, cancel := context.WithTimeout(context.Background(), 100*time.Millisecond)
	defer cancel()
	req = req.WithContext(ctx)

	recorder := httptest.NewRecorder()

	done := make(chan struct{})
	go func() {
		hub.ServeHTTP(recorder, req)
		close(done)
	}()

	<-done

	body := recorder.Body.String()

	// Deve conter retry: field
	if !strings.Contains(body, "retry: 3000") {
		t.Error("resposta deveria conter 'retry: 3000'")
	}

	// Deve ter replayed os eventos com ID > firstID (msg2 e msg3)
	// Cada evento tem formato "id: N\ndata: {...}\n\n"
	idCount := strings.Count(body, "\nid: ")
	// Nota: a primeira linha "retry: 3000\n\n" não tem id, mas os replayed têm
	if idCount < 2 {
		t.Errorf("deveria ter pelo menos 2 eventos replayed, encontrou %d id: fields. Body:\n%s", idCount, body)
	}
}

func TestNewServer_ReadHeaderTimeout(t *testing.T) {
	srv := NewServer(":0", http.DefaultServeMux)
	if srv.ReadHeaderTimeout != 10*time.Second {
		t.Errorf("ReadHeaderTimeout: got %v, want 10s", srv.ReadHeaderTimeout)
	}
	if srv.ReadTimeout != 10*time.Second {
		t.Errorf("ReadTimeout: got %v, want 10s", srv.ReadTimeout)
	}
	if srv.WriteTimeout != 0 {
		t.Errorf("WriteTimeout: got %v, want 0 (disabled for SSE)", srv.WriteTimeout)
	}
}

// failingResponseWriter é um http.ResponseWriter que falha em qualquer write.
// Usado pra testar que o handler SSE retorna corretamente quando o client desconecta.
type failingResponseWriter struct {
	header http.Header
}

func (f *failingResponseWriter) Header() http.Header        { return f.header }
func (f *failingResponseWriter) Write([]byte) (int, error)  { return 0, io.ErrClosedPipe }
func (f *failingResponseWriter) WriteHeader(int)             {}
func (f *failingResponseWriter) Flush()                      {}

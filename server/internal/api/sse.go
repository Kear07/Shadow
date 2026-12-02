package api

import (
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"strconv"
	"sync"
	"sync/atomic"
	"time"
)

// SSEEvent é o evento enviado pela conexão SSE.
type SSEEvent struct {
	Type       string `json:"type"`
	Properties any    `json:"properties"`
	ID         uint64 `json:"-"` // event ID sequencial — enviado como campo `id:` no protocolo SSE, não serializado no JSON
}

// sseEventFmt é o formato de um evento SSE com ID e dados.
const sseEventFmt = "id: %d\ndata: %s\n\n"

// Broadcaster is the interface used by consumers that only need to emit SSE
// events (engine, context manager, handlers). Satisfied by *SSEHub.
// Tests can substitute a no-op or recording implementation to avoid creating
// a full SSEHub with ring buffer, goroutines, and keepalive ticker.
type Broadcaster interface {
	Broadcast(directory string, event SSEEvent)
}

// SSEHub gerencia conexões de clientes SSE e faz broadcast de eventos.
// Chame Start() pra iniciar o ticker de keepalive e Stop() pra encerrar.
type SSEHub struct {
	mu      sync.RWMutex
	clients map[string]map[chan SSEEvent]struct{} // directory -> set de canais de clientes

	// Contador atômico de clientes — evita iteração O(n) no hot path do Broadcast().
	totalClients atomic.Int64

	// Event sequencing — IDs monotonicamente crescentes pra replay no reconnect.
	seqMu    sync.Mutex // serializes eventSeq.Add + ringBuf.Push to keep IDs ordered
	eventSeq atomic.Uint64
	ringBuf  *RingBuffer // ring buffer pra replay de eventos perdidos

	// OnConnect é chamado quando um novo cliente SSE conecta. O evento retornado
	// (se não-nil) é enviado ao cliente logo após o registro.
	// Usado pra enviar IDs de sessões ativas pro frontend reconciliar estado no reconnect.
	OnConnect func() *SSEEvent

	// BackpressureTimeout overrides the default backpressure timeout for critical events.
	// Zero means use the default (5s). Exported for testability under race detector.
	BackpressureTimeout time.Duration

	// Ticker de keepalive — envia um evento SSE leve ("heartbeat") pra todos os
	// clientes conectados a cada 30s, evitando que reverse-proxies e o próprio
	// IdleTimeout (120s) do Go encerrem a conexão.
	stopCh    chan struct{}
	stopOnce  sync.Once
	startOnce sync.Once

	// dropLogMu/dropLogAt limitam o WARN de "channel full" a 1 por segundo por
	// diretório, pra que um cliente lento não encha o log com um aviso por evento.
	dropLogMu sync.Mutex
	dropLogAt map[string]time.Time
}

// ringBufferCapacity é a capacidade do ring buffer de replay.
// 512 eventos ≈ ~500KB, cobre ~2-3 min de streaming intenso ou ~30 min idle.
const ringBufferCapacity = 512

// NewSSEHub cria um novo hub SSE.
func NewSSEHub() *SSEHub {
	return &SSEHub{
		clients:   make(map[string]map[chan SSEEvent]struct{}),
		stopCh:    make(chan struct{}),
		ringBuf:   NewRingBuffer(ringBufferCapacity),
		dropLogAt: make(map[string]time.Time),
	}
}

// Start inicia o ticker de keepalive SSE. Seguro pra chamar múltiplas vezes —
// apenas a primeira chamada inicia a goroutine.
func (h *SSEHub) Start() {
	h.startOnce.Do(func() {
		go func() {
			ticker := time.NewTicker(30 * time.Second)
			defer ticker.Stop()

			for {
				select {
				case <-h.stopCh:
					return
				case t := <-ticker.C:
					h.broadcastKeepalive(t)
				}
			}
		}()
		slog.Info("sse keepalive ticker started", "interval", "30s")
	})
}

// Stop encerra o ticker de keepalive. Seguro pra chamar múltiplas vezes.
func (h *SSEHub) Stop() {
	h.stopOnce.Do(func() {
		close(h.stopCh)
	})
}

// broadcastKeepalive envia um evento heartbeat pra todos os clientes conectados.
// Pula completamente quando não há clientes conectados (evita adquirir o lock
// e iterar um map vazio a cada 30s).
func (h *SSEHub) broadcastKeepalive(t time.Time) {
	if h.totalClients.Load() == 0 {
		return
	}

	evt := SSEEvent{
		Type: "heartbeat",
		Properties: map[string]any{
			"ts": t.UnixMilli(),
		},
	}
	// Atribuir ID sequencial ao heartbeat pra que o campo "id:" do protocolo SSE
	// tenha um valor válido. Sem isso, evt.ID fica como 0 (zero value do uint64),
	// e o cliente armazena lastEventId="0". Na reconexão, Last-Event-ID:0 faz
	// Since(0) retornar TODOS os 512 eventos do ring buffer → broken pipe loop.
	h.seqMu.Lock()
	evt.ID = h.eventSeq.Add(1)
	h.seqMu.Unlock()

	h.mu.RLock()
	defer h.mu.RUnlock()

	for dir, set := range h.clients {
		for ch := range set {
			select {
			case ch <- evt:
			default:
				slog.Warn("sse keepalive: client buffer full, skipping", "directory", dir)
			}
		}
	}
}

// ClientCount retorna o número total de clientes SSE conectados.
// Usa o contador atômico pra performance O(1).
func (h *SSEHub) ClientCount() int {
	return int(h.totalClients.Load())
}

// IsRegistered returns whether a specific channel is still registered.
// Used as a safety net by ServeHTTP to detect orphaned channels.
func (h *SSEHub) IsRegistered(directory string, ch chan SSEEvent) bool {
	h.mu.RLock()
	defer h.mu.RUnlock()
	if set, ok := h.clients[directory]; ok {
		_, exists := set[ch]
		return exists
	}
	return false
}

// Register adiciona um canal de cliente pro diretório informado.
func (h *SSEHub) Register(directory string, ch chan SSEEvent) {
	h.mu.Lock()
	defer h.mu.Unlock()

	if h.clients[directory] == nil {
		h.clients[directory] = make(map[chan SSEEvent]struct{})
	}
	// Guard: só incrementar o contador se o canal ainda não estiver registrado.
	if _, exists := h.clients[directory][ch]; !exists {
		h.clients[directory][ch] = struct{}{}
		h.totalClients.Add(1)
	}
	slog.Debug("sse client registered", "directory", directory, "clients", len(h.clients[directory]))
}

// Unregister remove um canal de cliente.
// The channel is NOT closed here — Broadcast may still hold a reference from
// a snapshot taken before this call. Closing would cause send-on-closed-channel
// panics. The channel is simply removed from the map; remaining sends from
// inflight Broadcasts will be recovered by sendToClient. The channel and its
// buffer are GC'd once no goroutine references it.
func (h *SSEHub) Unregister(directory string, ch chan SSEEvent) {
	h.mu.Lock()
	defer h.mu.Unlock()

	if set, ok := h.clients[directory]; ok {
		if _, exists := set[ch]; exists {
			delete(set, ch)
			h.totalClients.Add(-1)
		}
		if len(set) == 0 {
			delete(h.clients, directory)
		}
	}
	slog.Debug("sse client unregistered", "directory", directory)
}

// BroadcastRaw envia um evento raw (qualquer valor serializável em JSON) pra todos os clientes.
// Usado por tools que não podem importar SSEEvent diretamente pra evitar deps circulares.
func (h *SSEHub) BroadcastRaw(directory string, event any) {
	// Serializa e desserializa em SSEEvent
	data, err := json.Marshal(event)
	if err != nil {
		slog.Error("BroadcastRaw marshal error", "err", err)
		return
	}
	var sse SSEEvent
	if err := json.Unmarshal(data, &sse); err != nil {
		slog.Error("BroadcastRaw unmarshal error", "err", err)
		return
	}
	h.Broadcast(directory, sse)
}

// criticalEvents são eventos que NUNCA devem ser dropados silenciosamente.
// Quando o buffer do cliente está cheio, esses eventos esperam até 5s
// em vez de serem descartados imediatamente.
//
// Eventos de streaming (text.delta, tool.*, generation.*) são alta frequência
// e descartáveis — o frontend re-renderiza ao receber o próximo delta.
// Já esses eventos de estado/controle são baixa frequência e perda causa
// dessincronização do frontend (ex: sessão mostra "busy" eternamente).
var criticalEvents = map[string]bool{
	"session.idle":     true,
	"session.error":    true,
	"session.busy":     true,
	"active.sessions":  true,
	"permission.asked": true,
	"question.asked":    true,
	"delegate.proposed":  true,
	"delegate.accepted":  true,
}

// backpressureTimeout é o tempo máximo de espera pra enviar um evento crítico
// quando o buffer do cliente está cheio.
const backpressureTimeout = 5 * time.Second

// Broadcast envia um evento pra todos os clientes registrados no diretório informado.
// Atribui um ID sequencial ao evento e armazena no ring buffer pra replay.
func (h *SSEHub) Broadcast(directory string, event SSEEvent) {
	// Assign sequential ID and push to ring buffer atomically via seqMu.
	// Without this, two concurrent Broadcasts could assign IDs out of order
	// in the ring buffer (e.g. ID=101 pushed before ID=100).
	h.seqMu.Lock()
	event.ID = h.eventSeq.Add(1)
	h.ringBuf.Push(event)
	h.seqMu.Unlock()

	// Collect client channels under lock, then send outside the lock.
	// This prevents critical event backpressure (up to 5s) from holding
	// the RLock and blocking Register/Unregister/other Broadcasts.
	var targets []chan SSEEvent
	var label string

	h.mu.RLock()
	set, ok := h.clients[directory]
	if !ok {
		if emptySet, emptyOK := h.clients[""]; emptyOK {
			targets = make([]chan SSEEvent, 0, len(emptySet))
			for ch := range emptySet {
				targets = append(targets, ch)
			}
			label = "(empty)"
		} else {
			h.mu.RUnlock()
			slog.Debug("sse broadcast: no clients connected", "type", event.Type, "directory", directory)
			return
		}
	} else {
		targets = make([]chan SSEEvent, 0, len(set))
		for ch := range set {
			targets = append(targets, ch)
		}
		label = directory
	}
	h.mu.RUnlock()

	// Send outside the lock — critical event backpressure no longer blocks the hub.
	for _, ch := range targets {
		h.sendToClient(ch, event, label)
	}
}

// sendToClient envia um evento pra um cliente. Se o buffer está cheio:
// - Eventos críticos: bloqueia por até backpressureTimeout
// - Eventos normais: descarta com warning
//
// Defensive recover: channels are no longer closed by Unregister (they are
// simply removed from the map), so send-on-closed-channel should not happen.
// The recover is kept as a safety net against unexpected close paths.
func (h *SSEHub) sendToClient(ch chan SSEEvent, event SSEEvent, directory string) {
	defer func() {
		if r := recover(); r != nil {
			// Channel was closed by Unregister — client disconnected. Safe to ignore.
			slog.Debug("sse sendToClient: channel closed (client disconnected)", "type", event.Type, "directory", directory)
		}
	}()

	select {
	case ch <- event:
		return
	default:
		// Buffer cheio
		if criticalEvents[event.Type] {
			// Evento crítico: esperar com timeout em vez de dropar.
			// Usa NewTimer + Stop pra evitar leak de timers em cenários de alta taxa.
			timeout := h.BackpressureTimeout
			if timeout == 0 {
				timeout = backpressureTimeout
			}
			timer := time.NewTimer(timeout)
			select {
			case ch <- event:
				timer.Stop()
			case <-timer.C:
				slog.Error("sse CRITICAL event dropped after timeout",
					"type", event.Type, "directory", directory, "timeout", timeout)
				// O cliente não aceitou um evento crítico: em vez de deixá-lo
				// registrado com o buffer cheio (o que faria todo Broadcast
				// crítico futuro pagar o timeout de novo) e de deixar o handler
				// preso até o ticker de órfãos de 60s, ele é expulso. O canal é
				// fechado, o handler sai na hora e o cliente reconecta com
				// Last-Event-ID, recebendo o replay do ring buffer.
				h.evictClient(directory, ch)
			}
		} else {
			h.logDrop(directory, event.Type)
		}
	}
}

// evictClient remove o cliente do hub e fecha o canal. Usado quando o
// cliente não aceita um evento crítico dentro do backpressureTimeout.
//
// O close acontece sob o write lock e só quando o canal ainda está
// registrado, então não há close duplo. Um Broadcast que já tinha o canal
// no snapshot pode tentar enviar depois do close; sendToClient tem recover
// pra isso.
func (h *SSEHub) evictClient(directory string, ch chan SSEEvent) {
	h.mu.Lock()
	defer h.mu.Unlock()

	set, ok := h.clients[directory]
	if !ok {
		return
	}
	if _, exists := set[ch]; !exists {
		return
	}
	delete(set, ch)
	h.totalClients.Add(-1)
	if len(set) == 0 {
		delete(h.clients, directory)
	}
	close(ch)
	slog.Warn("sse client evicted: critical event not accepted within timeout", "directory", directory)
}

// logDrop registra o descarte de um evento normal no máximo 1x por segundo
// por diretório. Sem isso, um cliente lento gera um WARN por evento
// descartado e enche o log (dezenas de milhares de linhas num burst).
func (h *SSEHub) logDrop(directory, eventType string) {
	h.dropLogMu.Lock()
	now := time.Now()
	last, seen := h.dropLogAt[directory]
	if seen && now.Sub(last) < time.Second {
		h.dropLogMu.Unlock()
		return
	}
	h.dropLogAt[directory] = now
	h.dropLogMu.Unlock()

	slog.Warn("sse client channel full, dropping event", "directory", directory, "type", eventType)
}

// ServeHTTP trata GET /event — endpoint SSE.
// Lê o header x-opencode-directory, registra um cliente e faz streaming de eventos.
// Suporta reconnect com replay: se o cliente enviar Last-Event-ID, eventos
// armazenados no ring buffer desde aquele ID são reenviados imediatamente.
func (h *SSEHub) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming not supported", http.StatusInternalServerError)
		return
	}

	directory := DirectoryFromRequest(r)
	lastEventID := r.Header.Get("Last-Event-ID")
	slog.Info("sse connection opened", "directory", directory, "remoteAddr", r.RemoteAddr, "lastEventID", lastEventID)

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")

	ch := make(chan SSEEvent, ringBufferCapacity)

	// Enviar retry hint pro cliente (3s de intervalo de reconexão sugerido)
	if _, err := fmt.Fprintf(w, "retry: 3000\n\n"); err != nil {
		slog.Info("sse retry hint write error, client already disconnected", "directory", directory, "err", err)
		return
	}

	// Flush dos headers imediatamente pra que o cliente saiba que a conexão foi estabelecida.
	flusher.Flush()

	// Replay de eventos perdidos: se o cliente informou Last-Event-ID,
	// reenviar todos os eventos no ring buffer com ID > lastEventID.
	// IMPORTANTE: replay acontece ANTES do Register pra evitar duplicação.
	// Se registrássemos primeiro, um Broadcast entre Register e replay
	// poderia enviar o mesmo evento tanto via channel quanto via replay direto.
	if lastEventID != "" {
		if id, err := strconv.ParseUint(lastEventID, 10, 64); err == nil {
			missed := h.ringBuf.Since(id)
			if len(missed) > 0 {
				slog.Info("sse replaying missed events", "count", len(missed), "sinceID", id, "directory", directory)
				for _, ev := range missed {
					data, err := json.Marshal(ev)
					if err != nil {
						continue
					}
					if _, err := fmt.Fprintf(w, sseEventFmt, ev.ID, data); err != nil {
						slog.Info("sse replay write error, closing", "directory", directory, "err", err)
						return
					}
				}
				flusher.Flush()
			}
		}
	}

	// Registrar canal APÓS replay — garante que não há janela de duplicação.
	// Nota: existe uma micro-janela entre fim do replay e Register onde um
	// Broadcast pode ser perdido, mas OnConnect + active.sessions reconcilia isso.
	h.Register(directory, ch)
	defer h.Unregister(directory, ch)

	// Envia um evento inicial "active.sessions" pra que o frontend reconcilie
	// estados busy/idle imediatamente no reconnect (ex: após refresh do Electron).
	if h.OnConnect != nil {
		if evt := h.OnConnect(); evt != nil {
			// Atribuir ID ao evento de OnConnect e armazenar no ring buffer
			h.seqMu.Lock()
			evt.ID = h.eventSeq.Add(1)
			h.ringBuf.Push(*evt)
			h.seqMu.Unlock()

			data, err := json.Marshal(evt)
			if err != nil {
				slog.Error("sse OnConnect marshal error", "err", err)
			} else {
				if _, err := fmt.Fprintf(w, sseEventFmt, evt.ID, data); err != nil {
					slog.Info("sse OnConnect write error, client already disconnected", "directory", directory, "err", err)
					return
				}
				flusher.Flush()
			}
		}
	}

	ctx := r.Context()

	// Safety net: detect orphaned channels where Unregister removed the channel
	// but the HTTP context hasn't been cancelled yet. Checked every 60s.
	orphanTicker := time.NewTicker(60 * time.Second)
	defer orphanTicker.Stop()

	for {
		select {
		case <-ctx.Done():
			slog.Debug("sse client disconnected", "directory", directory)
			return
		case <-orphanTicker.C:
			if !h.IsRegistered(directory, ch) {
				slog.Info("sse orphan detected, closing handler", "directory", directory)
				return
			}
		case event, ok := <-ch:
			if !ok {
				return
			}
			data, err := json.Marshal(event)
			if err != nil {
				slog.Error("sse marshal error", "err", err)
				continue
			}
			if _, err := fmt.Fprintf(w, sseEventFmt, event.ID, data); err != nil {
				slog.Info("sse client write error, closing", "directory", directory, "type", event.Type, "err", err)
				return // defer cuida do Unregister
			}
			flusher.Flush()
		}
	}
}


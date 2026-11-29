package api

import (
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// --- helpers ---

// drainN consome n eventos do canal. go test -timeout é o safety net.
func drainN(t *testing.T, ch chan SSEEvent, n int) []SSEEvent {
	t.Helper()
	var out []SSEEvent
	for range n {
		out = append(out, <-ch)
	}
	return out
}

// --- 1. Broadcast envia pra todos os clientes num diretório ---

func TestBroadcast_SendsToAllClientsInDirectory(t *testing.T) {
	hub := NewSSEHub()
	t.Cleanup(func() { hub.Stop() })

	const nClients = 5
	channels := make([]chan SSEEvent, nClients)
	for i := range nClients {
		channels[i] = make(chan SSEEvent, 10)
		hub.Register("/proj/a", channels[i])
	}

	other := make(chan SSEEvent, 10)
	hub.Register("/proj/b", other)

	hub.Broadcast("/proj/a", SSEEvent{Type: "deploy"})

	for i, ch := range channels {
		ev := drainN(t, ch, 1)
		if ev[0].Type != "deploy" {
			t.Errorf("client %d: esperava type=deploy, got %s", i, ev[0].Type)
		}
	}

	select {
	case ev := <-other:
		t.Errorf("/proj/b não deveria receber evento, got %s", ev.Type)
	default:
	}

	for _, ch := range channels {
		hub.Unregister("/proj/a", ch)
	}
	hub.Unregister("/proj/b", other)
}

// --- 2. Broadcast com diretório vazio faz fallback pro "" ---

func TestBroadcast_FallbackToEmptyDirectoryClients(t *testing.T) {
	hub := NewSSEHub()
	t.Cleanup(func() { hub.Stop() })

	ch1 := make(chan SSEEvent, 10)
	ch2 := make(chan SSEEvent, 10)
	hub.Register("", ch1)
	hub.Register("", ch2)

	hub.Broadcast("/nonexistent/dir", SSEEvent{Type: "fallback.test"})

	for i, ch := range []chan SSEEvent{ch1, ch2} {
		ev := drainN(t, ch, 1)
		if ev[0].Type != "fallback.test" {
			t.Errorf("client %d: esperava type=fallback.test, got %s", i, ev[0].Type)
		}
	}

	hub.Unregister("", ch1)
	hub.Unregister("", ch2)
}

// --- 3. Broadcast pra diretório sem clientes — nenhum panic ---

func TestBroadcast_NonExistentDirectory_NoPanic(t *testing.T) {
	hub := NewSSEHub()
	t.Cleanup(func() { hub.Stop() })
	hub.Broadcast("/ghost", SSEEvent{Type: "should.not.panic"})

	if hub.ClientCount() != 0 {
		t.Error("deveria ter 0 clientes")
	}
}

func TestBroadcast_NonExistentDirectory_NoFallbackAvailable(t *testing.T) {
	hub := NewSSEHub()
	t.Cleanup(func() { hub.Stop() })

	ch := make(chan SSEEvent, 10)
	hub.Register("/proj/a", ch)

	hub.Broadcast("/proj/b", SSEEvent{Type: "orphan"})

	select {
	case ev := <-ch:
		t.Errorf("/proj/a não deveria receber evento de /proj/b, got %s", ev.Type)
	default:
	}

	hub.Unregister("/proj/a", ch)
}

// --- 4. CRITICAL: backpressure NÃO segura o lock ---

func TestBroadcast_CriticalBackpressureDoesNotHoldLock(t *testing.T) {
	hub := NewSSEHub()
	t.Cleanup(func() { hub.Stop() })
	hub.BackpressureTimeout = 5 * time.Second // short but sufficient for tests

	chA := make(chan SSEEvent, 1)
	hub.Register("/dir/a", chA)

	chB := make(chan SSEEvent, 10)
	hub.Register("/dir/b", chB)

	hub.Broadcast("/dir/a", SSEEvent{Type: "filler"})

	broadcastADone := make(chan struct{})
	go func() {
		hub.Broadcast("/dir/a", SSEEvent{Type: "session.idle"})
		close(broadcastADone)
	}()

	// Yield pra goroutine entrar em backpressure. Sem DI hook disponível
	// pro estado de backpressure — sleep mínimo é o padrão pra timing tests.
	time.Sleep(100 * time.Millisecond) //nolint:testutil // backpressure timing

	broadcastBDone := make(chan struct{})
	go func() {
		hub.Broadcast("/dir/b", SSEEvent{Type: "deploy.complete"})
		close(broadcastBDone)
	}()

	// Se RLock fosse mantido, broadcastBDone nunca fecharia.
	<-broadcastBDone

	<-chA // filler
	<-chA // session.idle

	<-broadcastADone

	ev := drainN(t, chB, 1)
	if ev[0].Type != "deploy.complete" {
		t.Errorf("client B: esperava deploy.complete, got %s", ev[0].Type)
	}

	hub.Unregister("/dir/a", chA)
	hub.Unregister("/dir/b", chB)
}

func TestBroadcast_RegisterNotBlockedByBackpressure(t *testing.T) {
	hub := NewSSEHub()
	t.Cleanup(func() { hub.Stop() })
	hub.BackpressureTimeout = 5 * time.Second // short but sufficient for tests

	chA := make(chan SSEEvent, 1)
	hub.Register("/stuck", chA)

	hub.Broadcast("/stuck", SSEEvent{Type: "filler"})

	go func() {
		hub.Broadcast("/stuck", SSEEvent{Type: "session.busy"})
	}()

	time.Sleep(10 * time.Millisecond) //nolint:testutil // backpressure timing

	registerDone := make(chan struct{})
	go func() {
		newCh := make(chan SSEEvent, 10)
		hub.Register("/other", newCh)
		close(registerDone)
	}()

	<-registerDone

	<-chA
	<-chA
}

// --- 5. Eventos normais são dropados quando buffer tá cheio ---

func TestBroadcast_NormalEventsDroppedWhenBufferFull(t *testing.T) {
	hub := NewSSEHub()
	t.Cleanup(func() { hub.Stop() })

	ch := make(chan SSEEvent, 1)
	hub.Register("test", ch)

	hub.Broadcast("test", SSEEvent{Type: "filler"})

	start := time.Now()
	for range 10 {
		hub.Broadcast("test", SSEEvent{Type: "text.delta"})
	}
	elapsed := time.Since(start)

	if elapsed > 100*time.Millisecond {
		t.Errorf("drop de eventos normais demorou %v — deveria ser instantâneo", elapsed)
	}

	ev := <-ch
	if ev.Type != "filler" {
		t.Errorf("esperava filler no buffer, got %s", ev.Type)
	}

	select {
	case extra := <-ch:
		t.Errorf("canal deveria estar vazio, mas recebeu %s", extra.Type)
	default:
	}

	hub.Unregister("test", ch)
}

// --- 6. Register/Unregister durante Broadcast (stress test de deadlock) ---

func TestBroadcast_RegisterUnregisterDuringBroadcast_NoDeadlock(t *testing.T) {
	hub := NewSSEHub()
	t.Cleanup(func() { hub.Stop() })

	const (
		nBroadcasters = 4
		nMutators     = 4
		duration      = 500 * time.Millisecond
	)

	initial := make([]chan SSEEvent, 8)
	for i := range initial {
		initial[i] = make(chan SSEEvent, 256)
		hub.Register("/broadcast-dir", initial[i])
	}
	drainStop := make(chan struct{})
	for _, ch := range initial {
		go func(c chan SSEEvent) {
			for {
				select {
				case <-drainStop:
					return
				case <-c:
				}
			}
		}(ch)
	}

	var wg sync.WaitGroup
	stop := make(chan struct{})

	var broadcastCount atomic.Int64
	for range nBroadcasters {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for {
				select {
				case <-stop:
					return
				default:
					hub.Broadcast("/broadcast-dir", SSEEvent{Type: "stress"})
					broadcastCount.Add(1)
				}
			}
		}()
	}

	var mutationCount atomic.Int64
	for range nMutators {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for {
				select {
				case <-stop:
					return
				default:
					ch := make(chan SSEEvent, 16)
					hub.Register("/mutation-dir", ch)
					mutationCount.Add(1)
					hub.Unregister("/mutation-dir", ch)
					mutationCount.Add(1)
				}
			}
		}()
	}

	// Stress test com duração fixa — intencional pra validar contenção.
	time.Sleep(duration) //nolint:testutil // stress test duration
	close(stop)
	wg.Wait()

	t.Logf("stress test ok: %d broadcasts, %d mutations, sem deadlock",
		broadcastCount.Load(), mutationCount.Load())

	close(drainStop)
	for _, ch := range initial {
		hub.Unregister("/broadcast-dir", ch)
	}
}

func TestBroadcast_MutationsDuringCriticalBackpressure_NoDeadlock(t *testing.T) {
	hub := NewSSEHub()
	t.Cleanup(func() { hub.Stop() })
	hub.BackpressureTimeout = 5 * time.Second // short but sufficient for tests

	stuck := make([]chan SSEEvent, 3)
	for i := range stuck {
		stuck[i] = make(chan SSEEvent, 1)
		hub.Register("/bp-dir", stuck[i])
		hub.Broadcast("/bp-dir", SSEEvent{Type: "filler"})
	}

	// Start drain goroutine BEFORE the second Broadcast to avoid timeout
	drainDone := make(chan struct{})
	go func() {
		for _, ch := range stuck {
			<-ch // filler
			<-ch // session.error
		}
		close(drainDone)
	}()

	broadcastDone := make(chan struct{})
	go func() {
		hub.Broadcast("/bp-dir", SSEEvent{Type: "session.error"})
		close(broadcastDone)
	}()

	time.Sleep(10 * time.Millisecond) //nolint:testutil // backpressure timing

	var wg sync.WaitGroup
	for range 20 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			ch := make(chan SSEEvent, 1)
			hub.Register("/free-dir", ch)
			hub.Unregister("/free-dir", ch)
		}()
	}

	// Mutations devem completar durante backpressure.
	wg.Wait()

	<-drainDone
	<-broadcastDone
}

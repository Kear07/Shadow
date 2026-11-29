package api

import (
	"testing"
)

func TestRingBuffer_PushAndSince(t *testing.T) {
	rb := NewRingBuffer(5)

	// Buffer vazio: Since retorna nil
	if got := rb.Since(0); got != nil {
		t.Errorf("Since(0) on empty buffer: got %v, want nil", got)
	}

	// Push 3 eventos
	for i := uint64(1); i <= 3; i++ {
		rb.Push(SSEEvent{Type: "test", ID: i})
	}

	if rb.Len() != 3 {
		t.Errorf("Len: got %d, want 3", rb.Len())
	}

	// Since(0) retorna todos
	got := rb.Since(0)
	if len(got) != 3 {
		t.Fatalf("Since(0): got %d events, want 3", len(got))
	}
	for i, ev := range got {
		if ev.ID != uint64(i+1) {
			t.Errorf("Since(0)[%d].ID: got %d, want %d", i, ev.ID, i+1)
		}
	}

	// Since(2) retorna evento com ID 3
	got = rb.Since(2)
	if len(got) != 1 {
		t.Fatalf("Since(2): got %d events, want 1", len(got))
	}
	if got[0].ID != 3 {
		t.Errorf("Since(2)[0].ID: got %d, want 3", got[0].ID)
	}

	// Since(3) retorna vazio (nenhum evento depois de 3)
	got = rb.Since(3)
	if len(got) != 0 {
		t.Errorf("Since(3): got %d events, want 0", len(got))
	}
}

func TestRingBuffer_WrapAround(t *testing.T) {
	rb := NewRingBuffer(3)

	// Push 5 eventos (capacidade 3 — os 2 mais antigos são sobrescritos)
	for i := uint64(1); i <= 5; i++ {
		rb.Push(SSEEvent{Type: "test", ID: i})
	}

	if rb.Len() != 3 {
		t.Errorf("Len after wrap: got %d, want 3", rb.Len())
	}

	// Deve conter apenas IDs 3, 4, 5
	got := rb.Since(0)
	if len(got) != 3 {
		t.Fatalf("Since(0) after wrap: got %d events, want 3", len(got))
	}

	expectedIDs := []uint64{3, 4, 5}
	for i, ev := range got {
		if ev.ID != expectedIDs[i] {
			t.Errorf("Since(0)[%d].ID: got %d, want %d", i, ev.ID, expectedIDs[i])
		}
	}

	// Since(3) retorna IDs 4 e 5
	got = rb.Since(3)
	if len(got) != 2 {
		t.Fatalf("Since(3): got %d events, want 2", len(got))
	}
	if got[0].ID != 4 || got[1].ID != 5 {
		t.Errorf("Since(3): got IDs %d,%d, want 4,5", got[0].ID, got[1].ID)
	}
}

func TestRingBuffer_DefaultCapacity(t *testing.T) {
	rb := NewRingBuffer(0)
	if rb.Cap() != 512 {
		t.Errorf("Cap with 0: got %d, want 512", rb.Cap())
	}

	rb = NewRingBuffer(-1)
	if rb.Cap() != 512 {
		t.Errorf("Cap with -1: got %d, want 512", rb.Cap())
	}
}

func TestRingBuffer_SingleElement(t *testing.T) {
	rb := NewRingBuffer(1)

	rb.Push(SSEEvent{Type: "a", ID: 1})
	rb.Push(SSEEvent{Type: "b", ID: 2})

	if rb.Len() != 1 {
		t.Errorf("Len: got %d, want 1", rb.Len())
	}

	got := rb.Since(0)
	if len(got) != 1 || got[0].ID != 2 {
		t.Errorf("Since(0): got %v, want [{ID:2}]", got)
	}
}

func TestRingBuffer_ConcurrentAccess(t *testing.T) {
	rb := NewRingBuffer(100)
	done := make(chan struct{})

	// Writer goroutine
	go func() {
		for i := uint64(1); i <= 1000; i++ {
			rb.Push(SSEEvent{Type: "test", ID: i})
		}
		close(done)
	}()

	// Reader goroutine — continuously read while writer is pushing
	for {
		select {
		case <-done:
			return
		default:
			_ = rb.Since(0)
			_ = rb.Len()
		}
	}
}

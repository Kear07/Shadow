package provider

import (
	"context"
	"runtime"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// ─── Construção ─────────────────────────────────────────────────

func TestNewPrioritySemaphore_Panics(t *testing.T) {
	t.Run("reserved maior que total", func(t *testing.T) {
		defer func() {
			if r := recover(); r == nil {
				t.Fatal("esperava panic")
			}
		}()
		NewPrioritySemaphore(5, 10)
	})

	t.Run("total menor ou igual a zero", func(t *testing.T) {
		defer func() {
			if r := recover(); r == nil {
				t.Fatal("esperava panic")
			}
		}()
		NewPrioritySemaphore(0, 0)
	})
}

func TestNewPrioritySemaphore_NegativeReserved(t *testing.T) {
	s := NewPrioritySemaphore(10, -1)
	if cap(s.shared) != 10 {
		t.Fatalf("shared cap = %d, esperava 10", cap(s.shared))
	}
	if cap(s.reserved) != 0 {
		t.Fatalf("reserved cap = %d, esperava 0", cap(s.reserved))
	}
}

func TestNewPrioritySemaphore_Capacity(t *testing.T) {
	s := NewPrioritySemaphore(40, 10)
	if cap(s.shared) != 30 {
		t.Fatalf("shared cap = %d, esperava 30", cap(s.shared))
	}
	if cap(s.reserved) != 10 {
		t.Fatalf("reserved cap = %d, esperava 10", cap(s.reserved))
	}
}

// ─── Acquire/Release básico ──────────────────────────────────────

func TestAcquireHigh_UsesSharedFirst(t *testing.T) {
	s := NewPrioritySemaphore(5, 2) // 3 shared, 2 reserved
	ctx := context.Background()
	var releases []func()

	// Primeiros 3 high-priority vão pro shared.
	for i := 0; i < 3; i++ {
		rel, err := s.AcquireHigh(ctx)
		if err != nil {
			t.Fatalf("acquire %d: %v", i, err)
		}
		releases = append(releases, rel)
	}
	st := s.Stats()
	if st.SharedUsed != 3 {
		t.Fatalf("shared usado = %d, esperava 3", st.SharedUsed)
	}
	if st.ReservedUsed != 0 {
		t.Fatalf("reserved usado = %d, esperava 0", st.ReservedUsed)
	}

	// Próximos 2 caem no reserved.
	for i := 0; i < 2; i++ {
		rel, err := s.AcquireHigh(ctx)
		if err != nil {
			t.Fatalf("acquire reserved %d: %v", i, err)
		}
		releases = append(releases, rel)
	}
	st = s.Stats()
	if st.SharedUsed != 3 {
		t.Fatalf("shared = %d, esperava 3", st.SharedUsed)
	}
	if st.ReservedUsed != 2 {
		t.Fatalf("reserved = %d, esperava 2", st.ReservedUsed)
	}

	// Libera todos.
	for _, rel := range releases {
		rel()
	}
	st = s.Stats()
	if st.ActiveHigh != 0 {
		t.Fatalf("active high = %d, esperava 0", st.ActiveHigh)
	}
}

func TestAcquireLow_CannotUseReserved(t *testing.T) {
	s := NewPrioritySemaphore(5, 2) // 3 shared, 2 reserved
	ctx := context.Background()
	var releases []func()

	// Preencher 3 shared com low-priority.
	for i := 0; i < 3; i++ {
		rel, err := s.AcquireLow(ctx)
		if err != nil {
			t.Fatalf("acquire %d: %v", i, err)
		}
		releases = append(releases, rel)
	}

	// Próximo low-priority deve bloquear (e timeout via context).
	ctx2, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()

	_, err := s.AcquireLow(ctx2)
	if err == nil {
		t.Fatal("esperava timeout, got nil — low-priority acessou pool reserved")
	}

	for _, rel := range releases {
		rel()
	}
}

func TestHighPriority_NeverBlockedByLow(t *testing.T) {
	s := NewPrioritySemaphore(5, 2) // 3 shared, 2 reserved
	var releases []func()

	// Preencher 3 shared com LOW priority.
	for i := 0; i < 3; i++ {
		rel, err := s.AcquireLow(context.Background())
		if err != nil {
			t.Fatal(err)
		}
		releases = append(releases, rel)
	}

	// HIGH priority NÃO deve bloquear (reserved disponível).
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()

	rel, err := s.AcquireHigh(ctx)
	if err != nil {
		t.Fatalf("high-priority bloqueado com reserved disponível: %v", err)
	}
	rel()

	for _, rel := range releases {
		rel()
	}
}

// ─── Stress de concorrência ──────────────────────────────────────

func TestConcurrentAcquireRelease(t *testing.T) {
	s := NewPrioritySemaphore(40, 10)
	ctx := context.Background()

	var wg sync.WaitGroup
	const goroutines = 100
	const iterations = 50

	for i := 0; i < goroutines; i++ {
		wg.Add(1)
		go func(id int) {
			defer wg.Done()
			high := id%3 == 0
			for j := 0; j < iterations; j++ {
				rel, err := s.Acquire(ctx, high)
				if err != nil {
					t.Errorf("goroutine %d iter %d: %v", id, j, err)
					return
				}
				runtime.Gosched() // yield instead of time.Sleep
				rel()
			}
		}(i)
	}

	wg.Wait()

	st := s.Stats()
	if st.ActiveHigh != 0 || st.ActiveLow != 0 {
		t.Fatalf("leak: activeHigh=%d activeLow=%d", st.ActiveHigh, st.ActiveLow)
	}
	if st.SharedUsed != 0 || st.ReservedUsed != 0 {
		t.Fatalf("channel leak: sharedUsed=%d reservedUsed=%d", st.SharedUsed, st.ReservedUsed)
	}
}

// ─── Prioridade sob contenção ─────────────────────────────────────

func TestPriorityUnderContention(t *testing.T) {
	s := NewPrioritySemaphore(4, 2) // 2 shared, 2 reserved
	var releases []func()

	// Preencher shared com low-priority.
	for i := 0; i < 2; i++ {
		rel, err := s.AcquireLow(context.Background())
		if err != nil {
			t.Fatal(err)
		}
		releases = append(releases, rel)
	}

	// Low-priority deve bloquear.
	var lowBlocked atomic.Bool
	lowBlocked.Store(true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 200*time.Millisecond)
		defer cancel()
		rel, err := s.AcquireLow(ctx)
		if err == nil {
			lowBlocked.Store(false)
			rel()
		}
	}()

	// High-priority NÃO deve bloquear (reserved).
	highDone := make(chan struct{})
	go func() {
		defer close(highDone)
		rel, err := s.AcquireHigh(context.Background())
		if err != nil {
			t.Errorf("high-priority bloqueado: %v", err)
			return
		}
		rel()
	}()

	// go test -timeout é o safety net se travar.
	<-highDone

	for _, rel := range releases {
		rel()
	}
}

// ─── Cancelamento de context ──────────────────────────────────────

func TestAcquire_ContextCancellation(t *testing.T) {
	s := NewPrioritySemaphore(1, 0)

	rel, err := s.AcquireLow(context.Background())
	if err != nil {
		t.Fatal(err)
	}

	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	_, err = s.AcquireHigh(ctx)
	if err != context.Canceled {
		t.Fatalf("esperava context.Canceled, got %v", err)
	}

	_, err = s.AcquireLow(ctx)
	if err != context.Canceled {
		t.Fatalf("esperava context.Canceled, got %v", err)
	}

	rel()
}

// ─── Release correto por pool ─────────────────────────────────────

func TestReleaseFromCorrectPool(t *testing.T) {
	s := NewPrioritySemaphore(5, 2) // 3 shared, 2 reserved

	// Preencher shared
	var sharedReleases []func()
	for i := 0; i < 3; i++ {
		rel, err := s.AcquireHigh(context.Background())
		if err != nil {
			t.Fatal(err)
		}
		sharedReleases = append(sharedReleases, rel)
	}

	// Agora acquire vai pro reserved
	reservedRel, err := s.AcquireHigh(context.Background())
	if err != nil {
		t.Fatal(err)
	}

	st := s.Stats()
	if st.SharedUsed != 3 || st.ReservedUsed != 1 {
		t.Fatalf("shared=%d reserved=%d, esperava 3/1", st.SharedUsed, st.ReservedUsed)
	}

	// Release do reserved deve liberar do reserved, não do shared
	reservedRel()
	st = s.Stats()
	if st.SharedUsed != 3 {
		t.Fatalf("shared=%d após release do reserved, esperava 3 (inalterado)", st.SharedUsed)
	}
	if st.ReservedUsed != 0 {
		t.Fatalf("reserved=%d após release, esperava 0", st.ReservedUsed)
	}

	// Release do shared deve liberar do shared
	sharedReleases[0]()
	st = s.Stats()
	if st.SharedUsed != 2 {
		t.Fatalf("shared=%d após release, esperava 2", st.SharedUsed)
	}

	// Cleanup
	for _, rel := range sharedReleases[1:] {
		rel()
	}
}

// ─── Stats ────────────────────────────────────────────────────────

func TestStats(t *testing.T) {
	s := NewPrioritySemaphore(10, 3)
	ctx := context.Background()

	relH1, _ := s.AcquireHigh(ctx)
	relH2, _ := s.AcquireHigh(ctx)
	relL1, _ := s.AcquireLow(ctx)

	st := s.Stats()
	if st.ActiveHigh != 2 {
		t.Fatalf("activeHigh: quer 2, tem %d", st.ActiveHigh)
	}
	if st.ActiveLow != 1 {
		t.Fatalf("activeLow: quer 1, tem %d", st.ActiveLow)
	}
	if st.SharedUsed != 3 {
		t.Fatalf("sharedUsed: quer 3, tem %d", st.SharedUsed)
	}
	if st.SharedCap != 7 {
		t.Fatalf("sharedCap: quer 7, tem %d", st.SharedCap)
	}
	if st.ReservedCap != 3 {
		t.Fatalf("reservedCap: quer 3, tem %d", st.ReservedCap)
	}

	relH1()
	relH2()
	relL1()
}

// ─── Convenience Acquire/Release ──────────────────────────────────

func TestAcquireRelease_Convenience(t *testing.T) {
	s := NewPrioritySemaphore(10, 3)
	ctx := context.Background()

	relH, err := s.Acquire(ctx, true)
	if err != nil {
		t.Fatal(err)
	}
	relL, err := s.Acquire(ctx, false)
	if err != nil {
		t.Fatal(err)
	}

	st := s.Stats()
	if st.ActiveHigh != 1 || st.ActiveLow != 1 {
		t.Fatalf("counts errados: high=%d low=%d", st.ActiveHigh, st.ActiveLow)
	}

	relH()
	relL()

	st = s.Stats()
	if st.ActiveHigh != 0 || st.ActiveLow != 0 {
		t.Fatalf("não zerou após release: high=%d low=%d", st.ActiveHigh, st.ActiveLow)
	}
}

package provider

import (
	"context"
	"sync/atomic"
)

// PrioritySemaphore is a concurrency limiter that gives priority to main
// sessions over sub-agents. It reserves a portion of the total slots
// exclusively for high-priority callers (user-facing sessions), while
// sub-agents (task/invoke) can only use the remaining shared slots.
//
// This prevents a common starvation scenario: with 6+ agents spawning
// sub-agents via tool calls, all slots fill up and the user's own session
// blocks silently waiting for a slot — even though the user should always
// have the lowest latency.
//
// Architecture:
//
//	Total slots = 40
//	Reserved (high-priority only) = 10
//	Shared (any caller) = 30
//
// High-priority callers try the shared pool first. If full, they fall back
// to the reserved pool — guaranteeing they always get through as long as
// fewer than 10 main sessions are active (the app typically has 1-3).
//
// Low-priority callers (sub-agents) can ONLY use the shared pool.
type PrioritySemaphore struct {
	shared   chan struct{}
	reserved chan struct{}

	// Metrics for observability.
	activeHigh atomic.Int64
	activeLow  atomic.Int64
}

// NewPrioritySemaphore creates a semaphore with the given total capacity and
// reserved high-priority slots. Panics if reserved > total.
func NewPrioritySemaphore(total, reserved int) *PrioritySemaphore {
	if reserved > total {
		panic("provider.NewPrioritySemaphore: reserved > total")
	}
	if total <= 0 {
		panic("provider.NewPrioritySemaphore: total must be > 0")
	}
	if reserved < 0 {
		reserved = 0
	}
	return &PrioritySemaphore{
		shared:   make(chan struct{}, total-reserved),
		reserved: make(chan struct{}, reserved),
	}
}

// AcquireHigh acquires a slot with high priority (main session).
// Tries the shared pool first (non-blocking). If full, falls back to the
// reserved pool (blocking). Returns a release function that MUST be called
// to free the slot, and an error if ctx is cancelled before acquiring.
func (s *PrioritySemaphore) AcquireHigh(ctx context.Context) (release func(), err error) {
	// Fast path: try shared pool (non-blocking).
	select {
	case s.shared <- struct{}{}:
		s.activeHigh.Add(1)
		return func() {
			<-s.shared
			s.activeHigh.Add(-1)
		}, nil
	default:
	}

	// Shared full — use reserved pool (blocking, but should almost never wait
	// because reserved slots are exclusively for high-priority callers).
	select {
	case s.reserved <- struct{}{}:
		s.activeHigh.Add(1)
		return func() {
			<-s.reserved
			s.activeHigh.Add(-1)
		}, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

// AcquireLow acquires a slot with low priority (sub-agent).
// Can ONLY use the shared pool. Blocks until a slot is available or ctx
// is cancelled. Returns a release function.
func (s *PrioritySemaphore) AcquireLow(ctx context.Context) (release func(), err error) {
	select {
	case s.shared <- struct{}{}:
		s.activeLow.Add(1)
		return func() {
			<-s.shared
			s.activeLow.Add(-1)
		}, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

// Acquire acquires a slot. If highPriority is true, uses AcquireHigh;
// otherwise uses AcquireLow. Returns a release function.
func (s *PrioritySemaphore) Acquire(ctx context.Context, highPriority bool) (release func(), err error) {
	if highPriority {
		return s.AcquireHigh(ctx)
	}
	return s.AcquireLow(ctx)
}

// Stats returns current semaphore utilization.
type SemaphoreStats struct {
	ActiveHigh   int64
	ActiveLow    int64
	SharedUsed   int
	SharedCap    int
	ReservedUsed int
	ReservedCap  int
}

// Stats returns a snapshot of the semaphore state. Useful for logging
// and debugging contention issues.
func (s *PrioritySemaphore) Stats() SemaphoreStats {
	return SemaphoreStats{
		ActiveHigh:   s.activeHigh.Load(),
		ActiveLow:    s.activeLow.Load(),
		SharedUsed:   len(s.shared),
		SharedCap:    cap(s.shared),
		ReservedUsed: len(s.reserved),
		ReservedCap:  cap(s.reserved),
	}
}

// ─── Backward-compatible helpers ─────────────────────────────────

// WrapSemaphore wraps an existing chan struct{} semaphore into a PrioritySemaphore
// with zero reserved slots (all shared). Used during migration.
func WrapSemaphore(ch chan struct{}) *PrioritySemaphore {
	return &PrioritySemaphore{
		shared:   ch,
		reserved: make(chan struct{}),
	}
}

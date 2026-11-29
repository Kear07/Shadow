// Package testutil provides shared test helpers for the ghost-server.
// Eliminates time.Sleep/time.After patterns in tests with deterministic alternatives.
package testutil

import (
	"runtime"
	"testing"
)

// RequireRecv reads from a channel and fails the test if nothing arrives.
// The channel should already have a value buffered or be closed.
// For async producers, the test should use DI hooks to synchronize first.
func RequireRecv[T any](t *testing.T, ch <-chan T, msgAndArgs ...any) T {
	t.Helper()
	select {
	case v, ok := <-ch:
		if !ok {
			t.Fatalf("channel closed unexpectedly: %v", fmtMsg(msgAndArgs))
		}
		return v
	default:
		t.Fatalf("channel empty — expected a value: %v", fmtMsg(msgAndArgs))
		var zero T
		return zero
	}
}

// RequireRecvAny reads from a channel, returning the value.
// Like RequireRecv but works with chan any / chan struct{} without generics hassle.
func RequireRecvAny(t *testing.T, ch <-chan struct{}, msgAndArgs ...any) {
	t.Helper()
	select {
	case <-ch:
	default:
		t.Fatalf("channel empty — expected signal: %v", fmtMsg(msgAndArgs))
	}
}

// RequireNoRecv asserts that a channel has no value to read.
// Useful for "should NOT have received" assertions after synchronous operations.
func RequireNoRecv[T any](t *testing.T, ch <-chan T, msgAndArgs ...any) {
	t.Helper()
	select {
	case v := <-ch:
		t.Fatalf("channel should be empty but got %v: %v", v, fmtMsg(msgAndArgs))
	default:
		// OK — nothing in channel
	}
}

// DrainChannel reads all buffered values from a channel and returns them.
// Non-blocking — returns immediately when the channel is empty or closed.
func DrainChannel[T any](ch <-chan T) []T {
	var values []T
	for {
		select {
		case v, ok := <-ch:
			if !ok {
				return values
			}
			values = append(values, v)
		default:
			return values
		}
	}
}

// Signal creates a signaling pair: a trigger function and a wait channel.
// The trigger can be called multiple times; each call sends one signal.
//
//	trigger, wait := testutil.Signal()
//	obj.OnDone = trigger  // inject into production code
//	<-wait                // blocks until trigger() is called
func Signal() (trigger func(), wait <-chan struct{}) {
	ch := make(chan struct{}, 16) // buffered to avoid blocking callers
	return func() { ch <- struct{}{} }, ch
}

// SignalN creates a trigger that fires after exactly N calls.
//
//	done, wait := testutil.SignalN(3)
//	obj.OnItem = done
//	<-wait  // blocks until done() called 3 times
func SignalN(n int) (trigger func(), wait <-chan struct{}) {
	ch := make(chan struct{}, 1)
	count := 0
	return func() {
		count++
		if count == n {
			select {
			case ch <- struct{}{}:
			default:
			}
		}
	}, ch
}

// WaitRecv blocks until a value arrives on ch or a generous timeout elapses.
// WaitRecv reads a value from a typed channel, blocking until available.
// Safety: go test -timeout will kill the test if it hangs.
func WaitRecv[T any](t *testing.T, ch <-chan T, msgAndArgs ...any) T {
	t.Helper()
	v, ok := <-ch
	if !ok {
		t.Fatalf("channel closed unexpectedly: %v", fmtMsg(msgAndArgs))
	}
	return v
}

// WaitSignal blocks until ch is signalled.
// Safety: go test -timeout (default 10m) will kill the test if it hangs.
func WaitSignal(t *testing.T, ch <-chan struct{}, msgAndArgs ...any) {
	t.Helper()
	<-ch
}

// PollUntil repeatedly calls pred until it returns true.
// Uses runtime.Gosched() as yield — no time.Sleep.
// Safety: go test -timeout will kill the test if pred never returns true.
func PollUntil(t *testing.T, pred func() bool, msgAndArgs ...any) {
	t.Helper()
	for !pred() {
		runtime.Gosched()
	}
}

func fmtMsg(args []any) string {
	if len(args) == 0 {
		return ""
	}
	if s, ok := args[0].(string); ok {
		return s
	}
	return ""
}

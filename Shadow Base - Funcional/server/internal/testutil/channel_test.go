package testutil

import (
	"testing"
)

// ─── RequireRecv ─────────────────────────────────────────────────────────────

func TestRequireRecv_BufferedValue(t *testing.T) {
	ch := make(chan int, 1)
	ch <- 42
	got := RequireRecv(t, ch, "should read 42")
	if got != 42 {
		t.Errorf("got %d, want 42", got)
	}
}

func TestRequireRecv_StringChannel(t *testing.T) {
	ch := make(chan string, 1)
	ch <- "hello"
	got := RequireRecv(t, ch, "should read hello")
	if got != "hello" {
		t.Errorf("got %q, want hello", got)
	}
}

// ─── RequireRecvAny ─────────────────────────────────────────────────────────

func TestRequireRecvAny_Signal(t *testing.T) {
	ch := make(chan struct{}, 1)
	ch <- struct{}{}
	RequireRecvAny(t, ch, "should receive signal")
}

// ─── RequireNoRecv ──────────────────────────────────────────────────────────

func TestRequireNoRecv_EmptyChannel(t *testing.T) {
	ch := make(chan int, 1)
	RequireNoRecv(t, ch, "channel should be empty")
}

// ─── DrainChannel ───────────────────────────────────────────────────────────

func TestDrainChannel_MultipleValues(t *testing.T) {
	ch := make(chan int, 5)
	ch <- 1
	ch <- 2
	ch <- 3
	got := DrainChannel(ch)
	if len(got) != 3 {
		t.Fatalf("drained %d values, want 3", len(got))
	}
	if got[0] != 1 || got[1] != 2 || got[2] != 3 {
		t.Errorf("got %v, want [1 2 3]", got)
	}
}

func TestDrainChannel_Empty(t *testing.T) {
	ch := make(chan int, 5)
	got := DrainChannel(ch)
	if len(got) != 0 {
		t.Errorf("expected empty, got %v", got)
	}
}

func TestDrainChannel_ClosedChannel(t *testing.T) {
	ch := make(chan int, 3)
	ch <- 10
	ch <- 20
	close(ch)
	got := DrainChannel(ch)
	// Should drain buffered values then stop on close — not infinite loop.
	if len(got) != 2 {
		t.Fatalf("got %d values, want 2", len(got))
	}
	if got[0] != 10 || got[1] != 20 {
		t.Errorf("got %v, want [10 20]", got)
	}
}

func TestDrainChannel_ClosedEmpty(t *testing.T) {
	ch := make(chan string)
	close(ch)
	got := DrainChannel(ch)
	if len(got) != 0 {
		t.Errorf("expected empty from closed channel, got %v", got)
	}
}

// ─── Signal ─────────────────────────────────────────────────────────────────

func TestSignal_TriggerAndWait(t *testing.T) {
	trigger, wait := Signal()
	trigger()
	select {
	case <-wait:
		// OK
	default:
		t.Fatal("expected signal after trigger()")
	}
}

func TestSignal_MultipleTriggers(t *testing.T) {
	trigger, wait := Signal()
	trigger()
	trigger()
	trigger()
	// Should have 3 signals buffered
	for i := 0; i < 3; i++ {
		select {
		case <-wait:
		default:
			t.Fatalf("expected signal %d", i+1)
		}
	}
	// No more
	select {
	case <-wait:
		t.Fatal("unexpected extra signal")
	default:
	}
}

// ─── SignalN ────────────────────────────────────────────────────────────────

func TestSignalN_FiresAfterN(t *testing.T) {
	done, wait := SignalN(3)

	done() // 1
	select {
	case <-wait:
		t.Fatal("should not fire after 1 call")
	default:
	}

	done() // 2
	select {
	case <-wait:
		t.Fatal("should not fire after 2 calls")
	default:
	}

	done() // 3 — fires
	select {
	case <-wait:
		// OK
	default:
		t.Fatal("should fire after 3 calls")
	}
}

func TestSignalN_ExtraCallsNoOp(t *testing.T) {
	done, wait := SignalN(1)
	done() // fires
	done() // extra — should not block or panic
	done() // extra

	select {
	case <-wait:
	default:
		t.Fatal("should have fired")
	}
}

// ─── WaitRecv ───────────────────────────────────────────────────────────────

func TestWaitRecv_Value(t *testing.T) {
	ch := make(chan int, 1)
	ch <- 99
	got := WaitRecv(t, ch, "should read 99")
	if got != 99 {
		t.Errorf("got %d, want 99", got)
	}
}

// ─── WaitSignal ─────────────────────────────────────────────────────────────

func TestWaitSignal_Immediate(t *testing.T) {
	ch := make(chan struct{}, 1)
	ch <- struct{}{}
	WaitSignal(t, ch, "should not hang")
}

// ─── PollUntil ──────────────────────────────────────────────────────────────

func TestPollUntil_ImmediateTrue(t *testing.T) {
	PollUntil(t, func() bool { return true }, "should return immediately")
}

func TestPollUntil_EventuallyTrue(t *testing.T) {
	n := 0
	PollUntil(t, func() bool {
		n++
		return n >= 5
	}, "should converge in 5 iterations")
	if n < 5 {
		t.Errorf("expected at least 5 iterations, got %d", n)
	}
}

// ─── fmtMsg ─────────────────────────────────────────────────────────────────

func TestFmtMsg_Empty(t *testing.T) {
	if fmtMsg(nil) != "" {
		t.Error("expected empty")
	}
}

func TestFmtMsg_String(t *testing.T) {
	if fmtMsg([]any{"hello"}) != "hello" {
		t.Error("expected 'hello'")
	}
}

func TestFmtMsg_NonString(t *testing.T) {
	if fmtMsg([]any{42}) != "" {
		t.Error("expected empty for non-string")
	}
}

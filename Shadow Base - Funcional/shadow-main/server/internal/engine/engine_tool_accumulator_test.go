package engine

import (
	"testing"

	"github.com/kear07/ghost-server/internal/provider"
)

func TestApplyToolCallStart(t *testing.T) {
	pending := make(map[string]*provider.ToolCall)
	event := provider.StreamEvent{ToolCallID: "tc1", ToolName: "read"}

	applyToolCallStart(pending, event)

	tc, ok := pending["tc1"]
	if !ok {
		t.Fatal("expected tc1 in pending")
	}
	if tc.Function.Name != "read" {
		t.Errorf("expected name=read, got %q", tc.Function.Name)
	}
	if tc.Function.Arguments != "" {
		t.Errorf("expected empty args, got %q", tc.Function.Arguments)
	}
}

func TestApplyToolCallDelta(t *testing.T) {
	pending := map[string]*provider.ToolCall{
		"tc1": {ID: "tc1", Function: provider.FunctionCall{Name: "read", Arguments: `{"file`}},
	}

	ok := applyToolCallDelta(pending, provider.StreamEvent{ToolCallID: "tc1", ToolArgs: `Path":"/tmp"}`})
	if !ok {
		t.Error("expected delta to merge")
	}
	if pending["tc1"].Function.Arguments != `{"filePath":"/tmp"}` {
		t.Errorf("expected concatenated args, got %q", pending["tc1"].Function.Arguments)
	}

	// Unknown ID
	ok = applyToolCallDelta(pending, provider.StreamEvent{ToolCallID: "unknown", ToolArgs: "x"})
	if ok {
		t.Error("expected false for unknown ID")
	}
}

func TestApplyToolCallDone_Recognized(t *testing.T) {
	pending := map[string]*provider.ToolCall{
		"tc1": {ID: "tc1", Function: provider.FunctionCall{Name: "read", Arguments: `{"partial`}},
	}

	outcome := applyToolCallDone(pending, provider.StreamEvent{
		ToolCallID: "tc1",
		ToolArgs:   `{"filePath":"/tmp"}`,
	})

	if !outcome.Recognized {
		t.Error("expected Recognized=true")
	}
	if outcome.Finalized == nil {
		t.Fatal("expected non-nil Finalized")
	}
	if outcome.Finalized.Function.Arguments != `{"filePath":"/tmp"}` {
		t.Errorf("expected done args to override, got %q", outcome.Finalized.Function.Arguments)
	}
	if _, exists := pending["tc1"]; exists {
		t.Error("expected tc1 removed from pending")
	}
}

func TestApplyToolCallDone_Unrecognized(t *testing.T) {
	pending := make(map[string]*provider.ToolCall)

	outcome := applyToolCallDone(pending, provider.StreamEvent{ToolCallID: "tc1"})
	if outcome.Recognized {
		t.Error("expected Recognized=false")
	}
}

func TestApplyToolCallDone_KeepsAccumulatedWhenNoFinalArgs(t *testing.T) {
	pending := map[string]*provider.ToolCall{
		"tc1": {ID: "tc1", Function: provider.FunctionCall{Name: "read", Arguments: `{"filePath":"/tmp"}`}},
	}

	outcome := applyToolCallDone(pending, provider.StreamEvent{
		ToolCallID: "tc1",
		ToolArgs:   "", // no final args
	})

	if outcome.Finalized.Function.Arguments != `{"filePath":"/tmp"}` {
		t.Errorf("should keep accumulated args, got %q", outcome.Finalized.Function.Arguments)
	}
}

func TestSynthesiseToolCallFromDoneEvent(t *testing.T) {
	tc := synthesiseToolCallFromDoneEvent(provider.StreamEvent{
		ToolCallID: "tc1",
		ToolName:   "write",
		ToolArgs:   `{"content":"x"}`,
	})
	if tc.ID != "tc1" || tc.Function.Name != "write" || tc.Function.Arguments != `{"content":"x"}` {
		t.Errorf("unexpected tool call: %+v", tc)
	}
}

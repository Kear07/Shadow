package engine

import "github.com/kear07/ghost-server/internal/provider"

// applyToolCallStart records a brand-new pending tool call from an
// EventToolCallStart event. Mutates the pending map in place.
// Pure (no I/O, no logging).
func applyToolCallStart(pending map[string]*provider.ToolCall, event provider.StreamEvent) {
	pending[event.ToolCallID] = &provider.ToolCall{
		ID:   event.ToolCallID,
		Type: "function",
		Function: provider.FunctionCall{
			Name:      event.ToolName,
			Arguments: "",
		},
	}
}

// applyToolCallDelta accumulates an EventToolCallDelta into the pending tool
// call. Returns true when the delta was merged, false when no matching pending
// tool call exists.
func applyToolCallDelta(pending map[string]*provider.ToolCall, event provider.StreamEvent) bool {
	tc, ok := pending[event.ToolCallID]
	if !ok {
		return false
	}
	tc.Function.Arguments += event.ToolArgs
	tc.Function.Name = resolveStreamedToolName(tc.Function.Name, event.ToolName)
	return true
}

// ToolCallDoneOutcome describes how applyToolCallDone resolved an
// EventToolCallDone event.
type ToolCallDoneOutcome struct {
	Finalized          *provider.ToolCall
	Recognized         bool
	AccumulatedArgsLen int
}

// applyToolCallDone resolves an EventToolCallDone against the pending
// accumulator. When a matching pending entry exists, it is finalized and
// removed from pending. When no matching entry exists, Recognized=false.
func applyToolCallDone(pending map[string]*provider.ToolCall, event provider.StreamEvent) ToolCallDoneOutcome {
	tc, ok := pending[event.ToolCallID]
	if !ok {
		return ToolCallDoneOutcome{Recognized: false}
	}
	accumulated := len(tc.Function.Arguments)
	if event.ToolArgs != "" {
		tc.Function.Arguments = event.ToolArgs
	}
	tc.Function.Name = resolveStreamedToolName(tc.Function.Name, event.ToolName)

	finalized := *tc // copy before delete
	delete(pending, event.ToolCallID)
	return ToolCallDoneOutcome{
		Finalized:          &finalized,
		Recognized:         true,
		AccumulatedArgsLen: accumulated,
	}
}

// synthesiseToolCallFromDoneEvent builds a tool call directly from event
// fields when no pending entry exists (Done-without-prior-Start).
func synthesiseToolCallFromDoneEvent(event provider.StreamEvent) provider.ToolCall {
	return provider.ToolCall{
		ID:   event.ToolCallID,
		Type: "function",
		Function: provider.FunctionCall{
			Name:      event.ToolName,
			Arguments: event.ToolArgs,
		},
	}
}

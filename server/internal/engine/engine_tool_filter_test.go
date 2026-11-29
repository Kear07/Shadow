package engine

import (
	"testing"

	"github.com/kear07/ghost-server/internal/api"
	"github.com/kear07/ghost-server/internal/provider"
)

type fakeBroadcaster struct {
	events []api.SSEEvent
}

func (f *fakeBroadcaster) Broadcast(_ string, event api.SSEEvent) {
	f.events = append(f.events, event)
}

func TestValidateAndFilterToolCalls_AllValid(t *testing.T) {
	calls := []provider.ToolCall{
		{ID: "1", Function: provider.FunctionCall{Name: "read", Arguments: `{"filePath":"/tmp"}`}},
		{ID: "2", Function: provider.FunctionCall{Name: "write", Arguments: `{"filePath":"/tmp","content":"x"}`}},
	}
	fb := &fakeBroadcaster{}
	ctx := ToolCallFilterContext{Broadcaster: fb}

	valid, allValid := ValidateAndFilterToolCalls(calls, ctx)
	if !allValid {
		t.Error("expected allValid=true")
	}
	if len(valid) != 2 {
		t.Errorf("expected 2 valid, got %d", len(valid))
	}
	if len(fb.events) != 0 {
		t.Errorf("expected 0 SSE events, got %d", len(fb.events))
	}
}

func TestValidateAndFilterToolCalls_DropsInvalid(t *testing.T) {
	calls := []provider.ToolCall{
		{ID: "1", Function: provider.FunctionCall{Name: "read", Arguments: `{"filePath":"/tmp"}`}},
		{ID: "", Function: provider.FunctionCall{Name: "write", Arguments: `{}`}},       // empty ID
		{ID: "3", Function: provider.FunctionCall{Name: "", Arguments: `{}`}},             // empty name
		{ID: "4", Function: provider.FunctionCall{Name: "grep", Arguments: `{broken`}},   // invalid JSON
	}
	fb := &fakeBroadcaster{}
	ctx := ToolCallFilterContext{Broadcaster: fb, SessionID: "sess1"}

	valid, allValid := ValidateAndFilterToolCalls(calls, ctx)
	if allValid {
		t.Error("expected allValid=false")
	}
	if len(valid) != 1 {
		t.Errorf("expected 1 valid, got %d", len(valid))
	}
	if valid[0].ID != "1" {
		t.Errorf("expected valid[0].ID=1, got %q", valid[0].ID)
	}
	if len(fb.events) != 3 {
		t.Errorf("expected 3 SSE debug events, got %d", len(fb.events))
	}
	for _, ev := range fb.events {
		if ev.Type != "debug.tool_error" {
			t.Errorf("expected debug.tool_error, got %q", ev.Type)
		}
	}
}

func TestValidateAndFilterToolCalls_NormalizesEmptyArgs(t *testing.T) {
	calls := []provider.ToolCall{
		{ID: "1", Function: provider.FunctionCall{Name: "read", Arguments: ""}},
	}
	valid, _ := ValidateAndFilterToolCalls(calls, ToolCallFilterContext{})
	if len(valid) != 1 {
		t.Fatalf("expected 1 valid, got %d", len(valid))
	}
	if valid[0].Function.Arguments != "{}" {
		t.Errorf("expected args normalized to {}, got %q", valid[0].Function.Arguments)
	}
}

func TestValidateAndFilterToolCalls_Empty(t *testing.T) {
	valid, allValid := ValidateAndFilterToolCalls(nil, ToolCallFilterContext{})
	if !allValid {
		t.Error("expected allValid=true for nil input")
	}
	if valid != nil {
		t.Errorf("expected nil, got %v", valid)
	}
}

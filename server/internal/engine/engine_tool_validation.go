package engine

import (
	"encoding/json"
	"strings"

	"github.com/kear07/ghost-server/internal/provider"
)

// ToolCallValidationError describes why a tool call was rejected during the
// 4c-validate stage. Pure data — no I/O, no side effects.
type ToolCallValidationError struct {
	ToolCallID string
	ToolName   string
	Reason     string // "empty_name" | "empty_id" | "invalid_json"
	ArgsLen    int
}

// validateToolCall checks a single tool call against the rules enforced by
// the engine before persistence and execution. Returns nil when the call is
// well-formed and ready to dispatch.
//
//  1. Function.Name must be non-empty (after TrimSpace).
//  2. ID must be non-empty (after TrimSpace).
//  3. Function.Arguments must be valid JSON.
func validateToolCall(tc provider.ToolCall) *ToolCallValidationError {
	if strings.TrimSpace(tc.Function.Name) == "" {
		return &ToolCallValidationError{
			ToolCallID: tc.ID,
			ToolName:   "",
			Reason:     "empty_name",
			ArgsLen:    len(tc.Function.Arguments),
		}
	}
	if strings.TrimSpace(tc.ID) == "" {
		return &ToolCallValidationError{
			ToolCallID: "",
			ToolName:   tc.Function.Name,
			Reason:     "empty_id",
			ArgsLen:    len(tc.Function.Arguments),
		}
	}

	args := strings.TrimSpace(tc.Function.Arguments)
	if args == "" {
		args = "{}"
	}
	if !json.Valid([]byte(args)) {
		return &ToolCallValidationError{
			ToolCallID: tc.ID,
			ToolName:   tc.Function.Name,
			Reason:     "invalid_json",
			ArgsLen:    len(tc.Function.Arguments),
		}
	}
	return nil
}

// resolveStreamedToolName picks the best available tool name when accumulator
// events flow into the engine. Returns the latest non-empty name.
func resolveStreamedToolName(currentName, eventName string) string {
	if eventName == "" {
		return currentName
	}
	return eventName
}

// shouldPersistToolDonePart returns true when an EventToolCallDone payload
// contains enough information to safely persist a session.Part. Refusing here
// prevents corruption (tool_name='') in the SQLite store from triggering
// Anthropic 400 on every prompt rebuild for the session.
func shouldPersistToolDonePart(resolvedName string) bool {
	return strings.TrimSpace(resolvedName) != ""
}

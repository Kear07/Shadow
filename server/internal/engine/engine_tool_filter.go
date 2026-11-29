package engine

import (
	"log/slog"
	"strings"

	"github.com/kear07/ghost-server/internal/api"
	"github.com/kear07/ghost-server/internal/provider"
)

// ToolCallErrorBroadcaster is the narrow surface ValidateAndFilterToolCalls
// needs from api.Broadcaster (ISP).
type ToolCallErrorBroadcaster interface {
	Broadcast(directory string, event api.SSEEvent)
}

// ToolCallFilterContext carries the per-call context used to emit
// debug.tool_error SSE events when a tool call is rejected.
type ToolCallFilterContext struct {
	Directory   string
	SessionID   string
	AgentLabel  string // "" for engine.run, "sub-agent" or "invoke" for subagent.go
	Broadcaster ToolCallErrorBroadcaster
	Logger      *slog.Logger
}

func (c ToolCallFilterContext) emitDebugToolError(toolName, errMsg, toolCallID string) {
	if c.Broadcaster == nil {
		return
	}
	prefix := ""
	if c.AgentLabel != "" {
		prefix = c.AgentLabel + ": "
	}
	props := map[string]any{
		"sessionID": c.SessionID,
		"tool":      toolName,
		"error":     prefix + errMsg,
	}
	if toolCallID != "" {
		props["toolCallID"] = toolCallID
	}
	c.Broadcaster.Broadcast(c.Directory, api.SSEEvent{
		Type:       "debug.tool_error",
		Properties: props,
	})
}

func (c ToolCallFilterContext) logger() *slog.Logger {
	if c.Logger != nil {
		return c.Logger
	}
	return slog.Default()
}

// ValidateAndFilterToolCalls applies validation to a slice of tool calls and
// returns the well-formed subset. Each rejection emits a debug.tool_error SSE
// event and a slog.Warn.
func ValidateAndFilterToolCalls(toolCalls []provider.ToolCall, ctx ToolCallFilterContext) (valid []provider.ToolCall, allValid bool) {
	if len(toolCalls) == 0 {
		return nil, true
	}
	valid = make([]provider.ToolCall, 0, len(toolCalls))
	allValid = true
	log := ctx.logger()

	for _, tc := range toolCalls {
		if err := validateToolCall(tc); err != nil {
			handleToolCallRejection(tc, err, ctx, log)
			allValid = false
			continue
		}
		if strings.TrimSpace(tc.Function.Arguments) == "" {
			tc.Function.Arguments = "{}"
		}
		valid = append(valid, tc)
	}
	return valid, allValid
}

func handleToolCallRejection(tc provider.ToolCall, err *ToolCallValidationError, ctx ToolCallFilterContext, log *slog.Logger) {
	switch err.Reason {
	case "empty_name":
		log.Warn("dropping tool call with empty name",
			"agent", ctx.AgentLabel,
			"toolCallID", tc.ID,
			"argsLen", err.ArgsLen,
		)
		ctx.emitDebugToolError("", "tool call with empty name", tc.ID)
	case "empty_id":
		log.Warn("dropping tool call with empty id",
			"agent", ctx.AgentLabel,
			"tool", tc.Function.Name,
			"argsLen", err.ArgsLen,
		)
		ctx.emitDebugToolError(tc.Function.Name, "tool call with empty id", "")
	case "invalid_json":
		log.Warn("invalid JSON in tool call arguments, skipping",
			"agent", ctx.AgentLabel,
			"tool", tc.Function.Name,
			"argsLen", err.ArgsLen,
			"argsTail", truncateJSONTail(tc.Function.Arguments),
		)
		ctx.emitDebugToolError(tc.Function.Name, "invalid JSON in tool call arguments", tc.ID)
	}
}

func truncateJSONTail(s string) string {
	const max = 200
	if len(s) <= max {
		return s
	}
	return s[len(s)-max:]
}

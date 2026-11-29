package tool

import (
	"context"
	"encoding/json"
)

// Tool defines the interface that all tools must implement.
type Tool interface {
	Name() string
	Description() string
	Parameters() json.RawMessage // JSON Schema
	Execute(ctx context.Context, params json.RawMessage) (*Result, error)
}

// ProgressFunc is a callback that receives accumulated output so far.
// It is called periodically (throttled) during streaming tool execution.
type ProgressFunc func(output string)

// StreamingTool is an optional interface for tools that support incremental
// output streaming (e.g. bash). If a tool implements this interface,
// ExecuteStream will be called instead of Execute when a progress callback
// is available.
type StreamingTool interface {
	Tool
	ExecuteStream(ctx context.Context, params json.RawMessage, onProgress ProgressFunc) (*Result, error)
}

// ConditionalTool is an optional interface for tools whose availability is
// controlled at runtime (e.g. behind a feature flag). When a tool implements
// this interface and IsAvailable() returns false:
//   - The tool is excluded from the OpenAI function schema sent to the LLM
//   - Direct Execute calls return an error
//
// The tool remains registered in the Registry so it can become available
// without a restart when the flag changes.
type ConditionalTool interface {
	IsAvailable() bool
}

// ImageData holds a base64-encoded image returned by a tool (e.g. Playwright screenshot).
type ImageData struct {
	MimeType string `json:"mimeType"` // e.g. "image/png"
	Data     string `json:"data"`     // base64-encoded
}

// Result is the output of a tool execution.
type Result struct {
	Output string      `json:"output"`
	Error  string      `json:"error,omitempty"`
	Images []ImageData `json:"images,omitempty"` // images to forward to the LLM as vision content
}

// contextKey is an unexported type for context keys in this package.
type contextKey string

const (
	// SessionIDKey is the context key for the current session ID.
	SessionIDKey contextKey = "sessionID"
	// WorkDirKey is the context key for the working directory.
	WorkDirKey contextKey = "workDir"
	// DirectoryKey is the context key for the SSE broadcast directory.
	DirectoryKey contextKey = "directory"
	// ModelIDKey is the context key for the current model ID.
	ModelIDKey contextKey = "modelID"
	// ProviderIDKey is the context key for the current provider ID.
	ProviderIDKey contextKey = "providerID"
	// AgentIDKey is the context key for the active agent ID in the current session.
	// Used to propagate persona to sub-agents spawned via TaskTool.
	AgentIDKey contextKey = "agentID"
	// ToolCallIDKey is the context key for the current tool call ID.
	// Injected per-call during parallel execution so tools (e.g. TaskTool)
	// can reference their originating tool call for linkage (e.g. SSE events).
	ToolCallIDKey contextKey = "toolCallID"
)

// SessionIDFromContext extracts the session ID from context.
func SessionIDFromContext(ctx context.Context) string {
	v, _ := ctx.Value(SessionIDKey).(string)
	return v
}

// WorkDirFromContext extracts the working directory from context.
func WorkDirFromContext(ctx context.Context) string {
	v, _ := ctx.Value(WorkDirKey).(string)
	return v
}

// DirectoryFromContext extracts the SSE broadcast directory from context.
func DirectoryFromContext(ctx context.Context) string {
	v, _ := ctx.Value(DirectoryKey).(string)
	return v
}

// ModelIDFromContext extracts the model ID from context.
func ModelIDFromContext(ctx context.Context) string {
	v, _ := ctx.Value(ModelIDKey).(string)
	return v
}

// ProviderIDFromContext extracts the provider ID from context.
func ProviderIDFromContext(ctx context.Context) string {
	v, _ := ctx.Value(ProviderIDKey).(string)
	return v
}

// AgentIDFromContext extracts the active agent ID from context.
func AgentIDFromContext(ctx context.Context) string {
	v, _ := ctx.Value(AgentIDKey).(string)
	return v
}

// ToolCallIDFromContext extracts the tool call ID from context.
func ToolCallIDFromContext(ctx context.Context) string {
	v, _ := ctx.Value(ToolCallIDKey).(string)
	return v
}

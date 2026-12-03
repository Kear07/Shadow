package provider

import (
	"context"
)

// StreamEventType identifies the kind of event emitted during streaming.
type StreamEventType string

const (
	EventTextDelta     StreamEventType = "text_delta"
	EventToolCallStart StreamEventType = "tool_call_start"
	EventToolCallDelta StreamEventType = "tool_call_delta"
	EventToolCallDone  StreamEventType = "tool_call_done"
	EventFinish        StreamEventType = "finish"
	EventError         StreamEventType = "error"
	EventReasoning     StreamEventType = "reasoning"
	EventUsage         StreamEventType = "usage"

	// EventTurnBoundary signals a turn boundary within a single stream.
	// Emitted by providers that use multi-turn SDK sessions (e.g. Copilot SDK).
	// The engine uses this to persist intermediate parts and start a new message.
	EventTurnBoundary StreamEventType = "turn_boundary"

	// EventToolRunning is an informational event indicating a tool started
	// execution externally (e.g. inside the Copilot CLI). The engine should
	// emit SSE for frontend display but NOT attempt to execute the tool.
	EventToolRunning StreamEventType = "tool_running"

	// EventToolDone is an informational event indicating a tool finished
	// execution externally. Contains the tool output for display.
	EventToolDone StreamEventType = "tool_done"

	// EventContextWindow carries real-time context window telemetry from the
	// SDK (session.usage_info event). The engine forwards it as an SSE
	// "session.context" event so the frontend can display accurate token counts.
	EventContextWindow StreamEventType = "context_window"

	// EventSessionSummary carries the end-of-session summary from the SDK
	// (session.shutdown event). Contains per-model metrics, code changes, and
	// total API duration. The engine broadcasts it as "session.summary" SSE.
	EventSessionSummary StreamEventType = "session_summary"
)

// StreamEvent represents a single event from the LLM stream.
type StreamEvent struct {
	Type         StreamEventType
	Text         string // for text_delta, reasoning
	ToolCallID   string // for tool_call_*, tool_running, tool_done
	ToolName     string // for tool_call_start, tool_running
	ToolArgs     string // for tool_call_delta (incremental JSON), tool_running
	ToolOutput   string // for tool_done (execution result)
	FinishReason string // for finish: "stop", "tool_calls"
	Error        error  // for error

	// Usage fields (for EventUsage).
	InputTokens         int
	OutputTokens        int
	ReasoningTokens     int
	CacheReadTokens     int
	CacheCreationTokens int

	// Extended usage fields (populated by Copilot SDK provider).
	Cost       float64 // billing cost multiplier for this request
	DurationMS float64 // API call duration in ms
	ModelUsed  string  // actual model that served the request

	// Streaming performance fields (populated by Copilot SDK v0.2.1+ assistant.usage).
	TtftMS              float64 // time to first token (ms) — measured by the CLI, excludes our pipeline overhead
	InterTokenLatencyMS float64 // average inter-token latency (ms) — streaming fluency indicator

	// Quota snapshot (populated on EventUsage from SDK assistant.usage).
	QuotaUsedRequests       int
	QuotaRemainingPct       float64 // 0.0–100.0
	QuotaResetDate          string  // ISO 8601 date
	QuotaIsUnlimited        bool

	// Context window fields (for EventContextWindow from SDK session.usage_info).
	ContextWindowTokens     int // total tokens in context window right now
	ConversationTokens      int // tokens from conversation messages
	SystemTokens            int // tokens from system prompt
	ToolDefsTokens          int // tokens from tool definitions
	MessagesCount           int // number of messages in conversation

	// Session summary fields (for EventSessionSummary from SDK session.shutdown).
	SummaryPayload map[string]any // arbitrary JSON payload for the frontend

	// Turn boundary fields (for EventTurnBoundary from SDK assistant.turn_start).
	TurnID string // CLI turn identifier (e.g. "1", "2")

	// Refusal fields (for EventFinish when the model refuses a request).
	RefusalCategory    string // e.g. "cyber", "bio", or "" if no specific category
	RefusalExplanation string // human-readable explanation, if provided
}

// ContentPart represents a single element of multipart content (text or image).
// Used for user messages that contain both text and images.
type ContentPart struct {
	Type     string    `json:"type"`                // "text" or "image_url"
	Text     string    `json:"text,omitempty"`      // for type="text"
	ImageURL *ImageURL `json:"image_url,omitempty"` // for type="image_url"
}

// ImageURL holds the URL for an image content part (data URI or HTTP URL).
type ImageURL struct {
	URL string `json:"url"`
}

// Message is a chat message in the OpenAI-compatible format.
type Message struct {
	Role         string        `json:"role"` // "system", "user", "assistant", "tool"
	Content      string        `json:"content,omitempty"`
	ContentParts []ContentPart `json:"-"` // multipart content (takes precedence over Content when set)
	ToolCalls    []ToolCall    `json:"tool_calls,omitempty"`
	ToolCallID   string        `json:"tool_call_id,omitempty"` // for role="tool"
	Name         string        `json:"name,omitempty"`         // for role="tool"
}

// ToolCall represents an assistant-initiated tool invocation.
type ToolCall struct {
	ID       string       `json:"id"`
	Type     string       `json:"type"` // "function"
	Function FunctionCall `json:"function"`
}

// FunctionCall holds the function name and its JSON-encoded arguments.
type FunctionCall struct {
	Name      string `json:"name"`
	Arguments string `json:"arguments"`
}

// CompletionRequest is the input for a chat completion.
type CompletionRequest struct {
	Messages []Message
	Tools    []map[string]any // OpenAI function tool format
	Model    string
	Variant  string // thinking level: "low", "medium", "high" (empty = off)

	// InteractionID groups multiple LLM calls from the same user interaction
	// under a single billing unit. GitHub Copilot uses X-Interaction-Id to
	// count all calls with the same ID as ONE premium request.
	// Gerado uma vez por prompt do usuário em engine.run() e reutilizado em
	// todas as iterações do loop agêntico.
	InteractionID string `json:"-"`

	// IsFirstCall é true na primeira chamada LLM da interação (iniciada pelo
	// usuário), false nas chamadas subsequentes (follow-ups do tool-loop).
	// Enviado como X-Initiator: "user" | "agent".
	IsFirstCall bool `json:"-"`

	// SessionID is the shadow session ID. Used by providers that maintain
	// server-side conversation state.
	SessionID string `json:"-"`

	// StableToolNames are the tools that are always present in the request (the
	// native tool registry). MCP and skill tools are added on top of them and can
	// change between sessions. Providers that support prompt caching place a
	// cache breakpoint on the last of these tools so the core block stays cached.
	// Empty means "no stable core known".
	StableToolNames []string `json:"-"`

	// Directory is the working directory for the current session.
	// Used by providers that run tools internally (e.g. Copilot SDK sets it
	// as the CLI's WorkingDirectory so shell/read/write operate on the right files).
	Directory string `json:"-"`

	// FilePaths holds absolute paths to files/directories attached by the user.
	// Used by SDK-based providers to send typed attachments to the CLI instead
	// of inlining content as text. Non-image files and directories are included.
	FilePaths []string `json:"-"`

	// AgentID is the remote agent/copilot ID for providers that host agents
	// Separate from Model which is the LLM model name.
	AgentID string `json:"-"`

	// IsSubAgent is true when this request comes from a sub-agent (task, invoke,
	// heartbeat) rather than a user-facing session. Used by the provider's
	// PrioritySemaphore to give main sessions priority over sub-agents.
	IsSubAgent bool `json:"-"`

	// ExcludedTools lists CLI built-in tool names that should be disabled for
	// this request. Used by SDK-based providers to enforce plan mode — the
	// engine filters custom tools from CompletionRequest.Tools, but CLI
	// built-in tools (bash, write, edit) are invisible to the engine and must
	// be excluded via the SDK's ExcludedTools session config.
	ExcludedTools []string `json:"-"`

	// Documents holds typed document attachments (PDFs, plain text) to include
	// in the user message as native document blocks. Supported by Anthropic.
	// Providers that don't support it silently ignore this field.
	Documents []Document `json:"-"`
}

// Document represents a typed document attachment (PDF, plain text).
type Document struct {
	Type    string `json:"type"`              // "pdf" or "text"
	Title   string `json:"title,omitempty"`   // optional human-readable title
	Source  string `json:"source"`            // base64 data for PDFs, raw text for plain text
	Context string `json:"context,omitempty"` // optional context about the document
}

// CompletionStream wraps a channel that emits StreamEvents.
type CompletionStream struct {
	Events <-chan StreamEvent
}

// Model describes a model exposed by a provider.
type Model struct {
	ID       string         `json:"id"`
	Name     string         `json:"name"`
	Provider string         `json:"provider"`
	Status   string         `json:"status"` // "active"
	Variants map[string]any `json:"variants,omitempty"`
	Limit    *ModelLimit    `json:"limit,omitempty"`
}

// ModelLimit describes context and output token limits.
type ModelLimit struct {
	Context int `json:"context"`
	Output  int `json:"output"`
	Prompt  int `json:"prompt"` // max_prompt_tokens — actual API limit for input

	// OutputFromAPI is true when Output was explicitly set by the provider's API
	// (e.g. provider API returning max_output_tokens).
	// When false, Output is a hardcoded default used only for display and thinking
	// budget calculation — it should NOT be sent as max_tokens in requests.
	OutputFromAPI bool `json:"-"`
}

// Provider is the interface every LLM backend must implement.
type Provider interface {
	ID() string
	Name() string
	Models() []Model
	Complete(ctx context.Context, req CompletionRequest) (*CompletionStream, error)
}


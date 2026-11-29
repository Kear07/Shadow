package session

import "time"

type Session struct {
	ID            string    `json:"id"`
	Title         string    `json:"title"`
	ParentID      string    `json:"parentID,omitempty"`
	ForkSourceID  string    `json:"forkSourceID,omitempty"`  // ID da sessão de origem quando forked
	ForkMessageID string    `json:"forkMessageID,omitempty"` // ID da mensagem até onde o fork foi copiado
	ProviderID    string    `json:"providerID,omitempty"`
	ModelID       string    `json:"modelID,omitempty"`
	Variant       string    `json:"variant,omitempty"`
	AgentConfig   string    `json:"agentConfig,omitempty"` // JSON string with agent config
	ToolCallID    string    `json:"toolCallId,omitempty"`  // Links child session to its parent's invoke tool_call_id
	CreatedAt     time.Time `json:"time.created"`
	UpdatedAt     time.Time `json:"time.updated"`
}

type Message struct {
	ID                  string    `json:"id"`
	SessionID           string    `json:"sessionID"`
	Role                string    `json:"role"`
	Finish              string    `json:"finish,omitempty"`
	IsSummary           bool      `json:"summary,omitempty"`
	Agent               string    `json:"agent,omitempty"`   // mode flag: "build", "plan", "compaction" — NOT agent identity
	AgentID             string    `json:"agentId,omitempty"` // FK to agents.id — the agent entity that generated this message
	TokensInput         int       `json:"tokensInput,omitempty"`
	TokensOutput        int       `json:"tokensOutput,omitempty"`
	TokensReasoning     int       `json:"tokensReasoning,omitempty"`
	CacheReadTokens     int       `json:"cacheReadTokens,omitempty"`
	CacheCreationTokens int       `json:"cacheCreationTokens,omitempty"`
	ModelID             string    `json:"modelId,omitempty"`    // model that generated this response
	ProviderID          string    `json:"providerId,omitempty"` // provider that generated this response
	Cost                float64   `json:"cost,omitempty"`
	DurationMs          int64     `json:"durationMs,omitempty"`          // LLM response time for this message (ms)
	TtftMs              float64   `json:"ttftMs,omitempty"`              // time to first token (ms) — from SDK, excludes pipeline overhead
	InterTokenLatencyMs float64   `json:"interTokenLatencyMs,omitempty"` // avg inter-token latency (ms) — streaming fluency
	WorkingDirectory    string    `json:"workingDirectory,omitempty"`    // directory the engine used when generating this message
	CreatedAt           time.Time `json:"createdAt"`
}

// Part represents a piece of a message (text chunk, tool call, reasoning, step marker, etc.)
type Part struct {
	ID         string `json:"id"`
	MessageID  string `json:"messageID"`
	SessionID  string `json:"sessionID"`
	Type       string `json:"type"`           // "text", "reasoning", "tool", "tool-result", "step-start", "step-finish"
	Text       string `json:"text,omitempty"` // text content; for step-finish this holds the reason
	Synthetic  bool   `json:"synthetic,omitempty"`
	ToolName   string `json:"tool,omitempty"`
	ToolCallID string `json:"-"` // Original tool_call_id for tool-result parts
	ToolStatus string `json:"-"`
	ToolInput  string `json:"-"`
	ToolTitle  string `json:"-"`
	ToolOutput string `json:"-"`
	SortOrder  int    `json:"-"`
}

// ToolState is used in the SSE event format for tool parts.
type ToolState struct {
	Status string `json:"status"`
	Input  any    `json:"input,omitempty"`
	Title  string `json:"title,omitempty"`
	Output string `json:"output,omitempty"`
}

type Todo struct {
	ID        string    `json:"id"`
	SessionID string    `json:"sessionID,omitempty"`
	Content   string    `json:"content"`
	Status    string    `json:"status"`
	Priority  string    `json:"priority"`
	CreatedAt time.Time `json:"createdAt,omitempty"`
}

// Memory represents a persistent memory entry that survives across sessions.
type Memory struct {
	ID             string    `json:"id"`
	Type           string    `json:"type"` // fact, decision, preference, observation, summary
	Content        string    `json:"content"`
	Tags           string    `json:"tags,omitempty"`      // comma-separated
	SessionID      string    `json:"sessionID,omitempty"` // origin session
	CreatedAt      time.Time `json:"createdAt"`
	HitCount       int       `json:"hitCount"`       // times accessed via search/injection
	LastAccessedAt time.Time `json:"lastAccessedAt"` // last time this memory was used
}

// MemoryPage represents a page of memories with pagination metadata.
type MemoryPage struct {
	Items  []*Memory `json:"items"`
	Total  int       `json:"total"`
	Offset int       `json:"offset"`
	Limit  int       `json:"limit"`
}

// Agent represents a custom AI agent entity persisted server-side.
// Wave 1: single agent per session, enforced at application level.
type Agent struct {
	ID              string    `json:"id"`
	Name            string    `json:"name"`
	Role            string    `json:"role,omitempty"`
	Emoji           string    `json:"emoji,omitempty"`
	Avatar          string    `json:"avatar,omitempty"`
	Tone            string    `json:"tone,omitempty"` // "criativo", "equilibrado", "tecnico", "formal"
	Behavior        string    `json:"behavior,omitempty"`
	SkillSlugs      []string  `json:"skillSlugs,omitempty"`   // JSON array in SQLite
	MemoryPolicy    string    `json:"memoryPolicy,omitempty"` // "full", "recent", "none" — default "full"
	Metadata        string    `json:"metadata,omitempty"`     // free-form JSON
	Archived        bool      `json:"archived,omitempty"`
	CreatedAt       time.Time `json:"createdAt"`
	UpdatedAt       time.Time `json:"updatedAt"`
	LastInteraction time.Time `json:"lastInteraction,omitempty"` // updated on each user prompt via TouchAgentInteraction
}

// LearnedPreference represents a user preference auto-detected from conversations.
type LearnedPreference struct {
	ID         string    `json:"id"`
	Key        string    `json:"key"`                  // snake_case identifier (e.g. "no_emojis")
	Value      string    `json:"value"`                // human-readable description
	Category   string    `json:"category"`             // "communication", "code_style", "workflow", "behavior"
	Confidence int       `json:"confidence"`           // 1-100
	Source     string    `json:"source"`               // "auto" (learned) or "user" (manually set)
	Evidence   string    `json:"evidence,omitempty"`   // quote/pattern that led to detection
	SessionID  string    `json:"sessionId,omitempty"`  // session where it was first detected
	Dismissed  bool      `json:"dismissed,omitempty"`  // user rejected this preference
	CreatedAt  time.Time `json:"createdAt"`
	UpdatedAt  time.Time `json:"updatedAt"`
}

// SessionAgent represents the pivot between a session and an agent.
// Wave 1 enforces single agent per session at the application level.
// Wave 3 will allow multiple agents per session with no schema migration.
type SessionAgent struct {
	SessionID string    `json:"sessionId"`
	AgentID   string    `json:"agentId"`
	Role      string    `json:"role"` // "primary" (Wave 1 only value)
	JoinedAt  time.Time `json:"joinedAt"`
}

// Profile represents the user profile, created during initial setup.
// There is at most one row in the database (singleton, id="default").
type Profile struct {
	Name          string    `json:"name"`
	Email         string    `json:"email"`
	Username      string    `json:"username"`
	Role          string    `json:"role"`
	OS            string    `json:"os"`
	Arch          string    `json:"arch"`
	Shell         string    `json:"shell"`
	Machine       string    `json:"machine"`
	SetupComplete bool      `json:"setupComplete"`
	CreatedAt     time.Time `json:"createdAt"`
	UpdatedAt     time.Time `json:"updatedAt"`
}

// ─── Usage / Analytics Models ──────────────────────────────────────────────

// UsageSummary holds aggregated token/cost/message stats.
type UsageSummary struct {
	TotalSessions     int     `json:"totalSessions"`
	TotalMessages     int     `json:"totalMessages"`
	TotalTokensInput  int64   `json:"totalTokensInput"`
	TotalTokensOutput int64   `json:"totalTokensOutput"`
	TotalCost         float64 `json:"totalCost"`
	AvgDurationMs     float64 `json:"avgDurationMs"`
}

// UsageByModel holds per-model token/request counts.
type UsageByModel struct {
	ProviderID    string  `json:"providerID"`
	ModelID       string  `json:"modelID"`
	Requests      int     `json:"requests"`
	TokensInput   int64   `json:"tokensInput"`
	TokensOutput  int64   `json:"tokensOutput"`
	TotalCost     float64 `json:"totalCost"`
	AvgDurationMs float64 `json:"avgDurationMs"`
}

// UsageDaily holds per-day aggregated stats.
type UsageDaily struct {
	Date         string  `json:"date"` // YYYY-MM-DD
	Messages     int     `json:"messages"`
	TokensInput  int64   `json:"tokensInput"`
	TokensOutput int64   `json:"tokensOutput"`
	TotalCost    float64 `json:"totalCost"`
}

// UsageByTool holds per-tool invocation counts and average duration.
type UsageByTool struct {
	ToolName      string  `json:"toolName"`
	Invocations   int     `json:"invocations"`
	AvgDurationMs float64 `json:"avgDurationMs"`
}

package tool

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/kear07/ghost-server/internal/session"
)

// MemoryStore defines the narrow interface used by memory tools.
type MemoryStore interface {
	SaveMemory(m *session.Memory) error
	SearchMemories(query string, memType string, limit int) ([]*session.Memory, error)
	ListMemories(memType string, limit int) ([]*session.Memory, error)
	DeleteMemory(id string) error
	FindSimilarMemory(content, memType string) (*session.Memory, error)
	SaveEmbedding(id string, embedding []byte) error
}

// MemoryEmbedder generates embeddings for memory content.
type MemoryEmbedder interface {
	// EmbedAndStore generates an embedding asynchronously and saves it.
	EmbedAndStore(id, text string)
	Available() bool
}

// ---------------------------------------------------------------------------
// memory_save
// ---------------------------------------------------------------------------

type memorySaveParams struct {
	Content string `json:"content"`
	Type    string `json:"type"`
	Tags    string `json:"tags"`
}

type MemorySaveTool struct {
	store    MemoryStore
	embedder MemoryEmbedder
}

func NewMemorySaveTool(store MemoryStore) *MemorySaveTool {
	return &MemorySaveTool{store: store}
}

// SetEmbedder configures the embedding generator for automatic vector indexing.
func (t *MemorySaveTool) SetEmbedder(e MemoryEmbedder) {
	t.embedder = e
}

func (t *MemorySaveTool) Name() string { return "memory_save" }

func (t *MemorySaveTool) Description() string {
	return `Save a persistent memory that will be available across all future sessions.
Use this to remember important facts, user preferences, project decisions, and key observations.
Memories are automatically injected into new sessions for context continuity.

Types:
- "fact": Factual information about the user, project, or environment
- "decision": Technical or architectural decisions made
- "preference": User preferences (tools, style, workflow)
- "observation": Notable patterns, issues, or behaviors observed`
}

func (t *MemorySaveTool) Parameters() json.RawMessage {
	return json.RawMessage(`{
  "type": "object",
  "properties": {
    "content": {
      "type": "string",
      "description": "The memory content to save. Be concise but include enough context to be useful later."
    },
    "type": {
      "type": "string",
      "description": "Category of memory",
      "enum": ["fact", "decision", "preference", "observation"],
      "default": "observation"
    },
    "tags": {
      "type": "string",
      "description": "Comma-separated tags for categorization (e.g. 'auth,copilot,go')"
    }
  },
  "required": ["content"],
  "additionalProperties": false
}`)
}

func (t *MemorySaveTool) Execute(ctx context.Context, params json.RawMessage) (*Result, error) {
	var p memorySaveParams
	if err := json.Unmarshal(params, &p); err != nil {
		return nil, fmt.Errorf("invalid parameters: %w", err)
	}

	if strings.TrimSpace(p.Content) == "" {
		return &Result{Error: "content cannot be empty"}, nil
	}

	memType := p.Type
	if memType == "" {
		memType = "observation"
	}

	// Validate type
	switch memType {
	case "fact", "decision", "preference", "observation":
		// ok
	default:
		return &Result{Error: fmt.Sprintf("invalid type %q — must be one of: fact, decision, preference, observation", memType)}, nil
	}

	id := fmt.Sprintf("mem_%d", time.Now().UnixNano())
	sessionID := SessionIDFromContext(ctx)
	content := strings.TrimSpace(p.Content)

	// Dedup: check for similar existing memory
	existing, err := t.store.FindSimilarMemory(content, memType)
	if err != nil {
		// Non-fatal — proceed with save
	} else if existing != nil {
		// Update existing instead of creating duplicate
		existing.Content = content
		if p.Tags != "" {
			existing.Tags = strings.TrimSpace(p.Tags)
		}
		existing.CreatedAt = time.Now().UTC()
		if err := t.store.SaveMemory(existing); err != nil {
			return &Result{Error: fmt.Sprintf("failed to update memory: %s", err)}, nil
		}
		// Re-embed updated content
		if t.embedder != nil && t.embedder.Available() {
			t.embedder.EmbedAndStore(existing.ID, content)
		}
		return &Result{Output: fmt.Sprintf("Memory updated [%s] (type=%s, tags=%s) — merged with similar existing memory", existing.ID, memType, existing.Tags)}, nil
	}

	m := &session.Memory{
		ID:        id,
		Type:      memType,
		Content:   content,
		Tags:      strings.TrimSpace(p.Tags),
		SessionID: sessionID,
	}

	if err := t.store.SaveMemory(m); err != nil {
		return &Result{Error: fmt.Sprintf("failed to save memory: %s", err)}, nil
	}

	// Generate embedding asynchronously (non-blocking)
	if t.embedder != nil && t.embedder.Available() {
		t.embedder.EmbedAndStore(id, content)
	}

	return &Result{Output: fmt.Sprintf("Memory saved [%s] (type=%s, tags=%s)", id, memType, p.Tags)}, nil
}

// ---------------------------------------------------------------------------
// memory_search
// ---------------------------------------------------------------------------

type memorySearchParams struct {
	Query string `json:"query"`
	Type  string `json:"type"`
	Limit int    `json:"limit"`
}

type MemorySearchTool struct {
	store MemoryStore
}

func NewMemorySearchTool(store MemoryStore) *MemorySearchTool {
	return &MemorySearchTool{store: store}
}

func (t *MemorySearchTool) Name() string { return "memory_search" }

func (t *MemorySearchTool) Description() string {
	return `Search through persistent memories by keywords and optional type filter.
Use this to recall past decisions, user preferences, project facts, or observations from previous sessions.`
}

func (t *MemorySearchTool) Parameters() json.RawMessage {
	return json.RawMessage(`{
  "type": "object",
  "properties": {
    "query": {
      "type": "string",
      "description": "Search query — words will be matched against memory content and tags"
    },
    "type": {
      "type": "string",
      "description": "Filter by memory type",
      "enum": ["fact", "decision", "preference", "observation"]
    },
    "limit": {
      "type": "integer",
      "description": "Maximum number of results (default: 20)",
      "default": 20
    }
  },
  "required": ["query"],
  "additionalProperties": false
}`)
}

func (t *MemorySearchTool) Execute(ctx context.Context, params json.RawMessage) (*Result, error) {
	var p memorySearchParams
	if err := json.Unmarshal(params, &p); err != nil {
		return nil, fmt.Errorf("invalid parameters: %w", err)
	}

	if strings.TrimSpace(p.Query) == "" {
		return &Result{Error: "query cannot be empty"}, nil
	}

	limit := p.Limit
	if limit <= 0 {
		limit = 20
	}

	memories, err := t.store.SearchMemories(p.Query, p.Type, limit)
	if err != nil {
		return &Result{Error: fmt.Sprintf("search failed: %s", err)}, nil
	}

	if len(memories) == 0 {
		return &Result{Output: "No memories found matching the query."}, nil
	}

	return &Result{Output: formatMemories(memories)}, nil
}

// ---------------------------------------------------------------------------
// memory_list
// ---------------------------------------------------------------------------

type memoryListParams struct {
	Type  string `json:"type"`
	Limit int    `json:"limit"`
}

type MemoryListTool struct {
	store MemoryStore
}

func NewMemoryListTool(store MemoryStore) *MemoryListTool {
	return &MemoryListTool{store: store}
}

func (t *MemoryListTool) Name() string { return "memory_list" }

func (t *MemoryListTool) Description() string {
	return `List recent persistent memories, optionally filtered by type.
Use this to review what has been remembered across sessions.`
}

func (t *MemoryListTool) Parameters() json.RawMessage {
	return json.RawMessage(`{
  "type": "object",
  "properties": {
    "type": {
      "type": "string",
      "description": "Filter by memory type",
      "enum": ["fact", "decision", "preference", "observation"]
    },
    "limit": {
      "type": "integer",
      "description": "Maximum number of results (default: 20)",
      "default": 20
    }
  },
  "additionalProperties": false
}`)
}

func (t *MemoryListTool) Execute(ctx context.Context, params json.RawMessage) (*Result, error) {
	var p memoryListParams
	if err := json.Unmarshal(params, &p); err != nil {
		return nil, fmt.Errorf("invalid parameters: %w", err)
	}

	limit := p.Limit
	if limit <= 0 {
		limit = 20
	}

	memories, err := t.store.ListMemories(p.Type, limit)
	if err != nil {
		return &Result{Error: fmt.Sprintf("list failed: %s", err)}, nil
	}

	if len(memories) == 0 {
		return &Result{Output: "No memories found."}, nil
	}

	return &Result{Output: formatMemories(memories)}, nil
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

func formatMemories(memories []*session.Memory) string {
	var sb strings.Builder
	fmt.Fprintf(&sb, "Found %d memories:\n\n", len(memories))

	for _, m := range memories {
		date := m.CreatedAt.Format("2006-01-02 15:04")
		tags := ""
		if m.Tags != "" {
			tags = fmt.Sprintf(" [%s]", m.Tags)
		}
		fmt.Fprintf(&sb, "- **%s** (%s)%s: %s\n", m.ID, m.Type, tags, m.Content)
		fmt.Fprintf(&sb, "  _saved: %s_\n", date)
	}

	return sb.String()
}

package session

import "time"

// MessagesPage holds a page of messages with cursor metadata for pagination.
type MessagesPage struct {
	Messages   []*Message `json:"messages"`
	HasMore    bool       `json:"hasMore"`
	NextCursor string     `json:"nextCursor,omitempty"` // created_at|id of last item
	Total      int        `json:"total"`
}

// MessagePageRequest describes a paginated query for messages.
type MessagePageRequest struct {
	SessionID    string
	Limit        int
	BeforeTime   *time.Time // cursor: messages created before this time
	BeforeID     string     // cursor tiebreaker: message ID
}

// Store defines the persistence interface for sessions, messages, parts, todos, and memories.
type Store interface {
	CreateSession(s *Session) error
	GetSession(id string) (*Session, error)
	ListSessions() ([]*Session, error)
	UpdateSession(id string, title string) error
	UpdateSessionModel(id string, providerID, modelID, variant string) error
	UpdateSessionAgentConfig(id string, agentConfig string) error
	DeleteSession(id string) error

	// ForkSession creates a new independent root session by cloning the source
	// session (config, agent links, messages, parts) up to and including
	// upToMessageID. The fork has ParentID="" so it never interferes with
	// sub-agent busy/idle state. Note: sub-agent messages already live in
	// their own child sessions, so the parent session only contains main
	// conversation messages — no explicit filtering is needed.
	ForkSession(sourceSessionID, upToMessageID string) (*Session, error)

	AddMessage(m *Message) error
	UpdateMessage(m *Message) error
	DeleteMessage(messageID string) error
	GetMessages(sessionID string) ([]*Message, error)
	GetMessagesPage(req MessagePageRequest) (*MessagesPage, error)
	CountMessages(sessionID string) (int, error)

	AddPart(p *Part) error
	UpdatePart(p *Part) error
	GetParts(messageID string) ([]*Part, error)
	GetSessionParts(sessionID string) ([]*Part, error)
	GetPartsForMessages(messageIDs []string) ([]*Part, error)

	SetTodos(sessionID string, todos []*Todo) error
	GetTodos(sessionID string) ([]*Todo, error)

	SaveMemory(m *Memory) error
	SearchMemories(query string, memType string, limit int) ([]*Memory, error)
	ListMemories(memType string, limit int) ([]*Memory, error)
	DeleteMemory(id string) error
	GetRecentMemories(limit int) ([]*Memory, error)
	GetScoredMemories(contextTags string, limit int) ([]*Memory, error)
	TouchMemory(ids []string) error
	FindSimilarMemory(content, memType string) (*Memory, error)
	ResetMemories() (int64, error)
	CountMemoriesByType() (map[string]int, error)
	ListMemoriesPage(memType string, limit, offset int) (*MemoryPage, error)
	SearchMemoriesPage(query, memType string, limit, offset int) (*MemoryPage, error)
	GetAllMemories() ([]*Memory, error)
	BulkSaveMemories(memories []*Memory) (int, error)

	// Embedding / semantic search
	SaveEmbedding(id string, embedding []byte) error
	GetAllEmbeddings() ([]EmbeddingRow, error)
	GetMemoriesWithoutEmbedding() ([]MemoryRef, error)
	SemanticSearchMemories(queryEmbedding []byte, topK int) ([]*Memory, error)

	GetProfile() (*Profile, error)
	SaveProfile(p *Profile) error
	DeleteProfile() error
	IsSetupComplete() (bool, error)

	// Agents
	CreateAgent(a *Agent) error
	GetAgent(id string) (*Agent, error)
	ListAgents(includeArchived bool) ([]*Agent, error)
	UpdateAgent(id string, updates map[string]interface{}) error
	DeleteAgent(id string) error
	BulkUpsertAgents(agents []*Agent) (created int, updated int, err error)
	TouchAgentInteraction(agentID string) error

	// Session-Agent pivot
	AddAgentToSession(sessionID, agentID, role string) error
	CreateAgentSession(sess *Session, agentID, role string) error // transactional create+pivot
	GetSessionAgents(sessionID string) ([]SessionAgent, error)
	ListAllSessionAgents() (map[string][]SessionAgent, error) // keyed by session_id
	RemoveAgentFromSession(sessionID, agentID string) error

	// Usage / analytics queries (reads from existing messages + sessions tables).
	GetUsageSummary(daysBack int) (*UsageSummary, error)
	GetUsageByModel(daysBack int) ([]*UsageByModel, error)
	GetUsageDaily(daysBack int) ([]*UsageDaily, error)
	GetUsageByTool(daysBack int) ([]*UsageByTool, error)

	// Learned preferences
	SavePreference(p *LearnedPreference) error
	ListPreferences() ([]*LearnedPreference, error)
	DismissPreference(id string) error
	FindPreferenceByKey(key string) (*LearnedPreference, error)

	Close() error
}

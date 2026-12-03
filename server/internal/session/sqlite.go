package session

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/google/uuid"
	_ "modernc.org/sqlite" // pure-Go SQLite driver
)

// sqliteStore implements Store backed by a SQLite database (pure Go, no CGO).
type sqliteStore struct {
	db *sql.DB
}

// SQLiteOptions configures the SQLite connection pool and pragmas.
// Zero values use defaults: MaxOpenConns=12, MaxIdleConns=6, BusyTimeoutMs=10000.
type SQLiteOptions struct {
	MaxOpenConns  int
	MaxIdleConns  int
	BusyTimeoutMs int
}

// NewSQLiteStore opens (or creates) a SQLite database at dbPath and returns a Store.
// The default path convention is "{dir}/shadow.db".
func NewSQLiteStore(dbPath string, opts ...SQLiteOptions) (Store, error) {
	opt := SQLiteOptions{
		MaxOpenConns:  12,
		MaxIdleConns:  6,
		BusyTimeoutMs: 10000,
	}
	if len(opts) > 0 {
		o := opts[0]
		if o.MaxOpenConns > 0 {
			opt.MaxOpenConns = o.MaxOpenConns
		}
		if o.MaxIdleConns > 0 {
			opt.MaxIdleConns = o.MaxIdleConns
		}
		if o.BusyTimeoutMs > 0 {
			opt.BusyTimeoutMs = o.BusyTimeoutMs
		}
	}

	// PRAGMAs are per-connection. With a connection pool every new connection
	// must receive the same PRAGMAs, otherwise it operates with SQLite
	// defaults (no WAL, no FK enforcement, no busy retry). The modernc.org
	// driver supports _pragma query params in the DSN — it executes them on
	// every new connection automatically (busy_timeout is sorted first).
	dsn := fmt.Sprintf("%s?_pragma=busy_timeout(%d)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(ON)",
		dbPath, opt.BusyTimeoutMs)

	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("session/sqlite: open %s: %w", dbPath, err)
	}

	// Allow up to N connections so concurrent agents don't serialize all
	// their writes through a single conn. WAL mode supports 1 writer +
	// many readers, so parallel reads are truly concurrent while writes
	// queue behind SQLite's internal write lock with busy_timeout.
	db.SetMaxOpenConns(opt.MaxOpenConns)
	db.SetMaxIdleConns(opt.MaxIdleConns)

	if err := migrate(db); err != nil {
		db.Close()
		return nil, err
	}

	return &sqliteStore{db: db}, nil
}

// migrate creates the schema if it doesn't already exist.
func migrate(db *sql.DB) error {
	const ddl = `
CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL DEFAULT '',
    parent_id TEXT DEFAULT '',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    role TEXT NOT NULL,
    finish TEXT DEFAULT '',
    is_summary INTEGER DEFAULT 0,
    agent TEXT DEFAULT '',
    tokens_input INTEGER DEFAULT 0,
    tokens_output INTEGER DEFAULT 0,
    tokens_reasoning INTEGER DEFAULT 0,
    cost REAL DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS parts (
    id TEXT PRIMARY KEY,
    message_id TEXT NOT NULL,
    session_id TEXT NOT NULL,
    type TEXT NOT NULL,
    text TEXT DEFAULT '',
    synthetic INTEGER DEFAULT 0,
    tool_name TEXT DEFAULT '',
    tool_status TEXT DEFAULT '',
    tool_input TEXT DEFAULT '',
    tool_title TEXT DEFAULT '',
    tool_output TEXT DEFAULT '',
    sort_order INTEGER DEFAULT 0,
    FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS todos (
    id TEXT NOT NULL,
    session_id TEXT NOT NULL,
    content TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    priority TEXT NOT NULL DEFAULT 'medium',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (session_id, id),
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_messages_session ON messages(session_id);
CREATE INDEX IF NOT EXISTS idx_messages_session_created ON messages(session_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_parts_message ON parts(message_id);
CREATE INDEX IF NOT EXISTS idx_parts_session ON parts(session_id);
CREATE INDEX IF NOT EXISTS idx_todos_session ON todos(session_id);
`
	_, err := db.Exec(ddl)
	if err != nil {
		return fmt.Errorf("session/sqlite: migrate: %w", err)
	}

	// Add tool_call_id column if it doesn't exist (migration for existing DBs).
	_, _ = db.Exec(`ALTER TABLE parts ADD COLUMN tool_call_id TEXT DEFAULT ''`)

	// Add model/variant columns to sessions if they don't exist (migration for existing DBs).
	_, _ = db.Exec(`ALTER TABLE sessions ADD COLUMN provider_id TEXT DEFAULT ''`)
	_, _ = db.Exec(`ALTER TABLE sessions ADD COLUMN model_id TEXT DEFAULT ''`)
	_, _ = db.Exec(`ALTER TABLE sessions ADD COLUMN variant TEXT DEFAULT ''`)
	_, _ = db.Exec(`ALTER TABLE sessions ADD COLUMN agent_config TEXT DEFAULT ''`)
	_, _ = db.Exec(`ALTER TABLE sessions ADD COLUMN tool_call_id TEXT DEFAULT ''`)

	// Fork tracking columns — traceability for derived sessions.
	_, _ = db.Exec(`ALTER TABLE sessions ADD COLUMN fork_source_id TEXT DEFAULT ''`)
	_, _ = db.Exec(`ALTER TABLE sessions ADD COLUMN fork_message_id TEXT DEFAULT ''`)

	// Backfill tool_call_id for child sessions that were created by invoke before this column existed.
	// Matches by: parent session has an invoke part whose input description equals the child session title.
	_, _ = db.Exec(`
		UPDATE sessions SET tool_call_id = (
			SELECT p.tool_call_id FROM parts p
			WHERE p.tool_name = 'invoke'
			  AND p.session_id = sessions.parent_id
			  AND json_valid(p.tool_input) = 1
			  AND sessions.title = json_extract(p.tool_input, '$.description')
			  AND p.tool_call_id != ''
			LIMIT 1
		)
		WHERE tool_call_id = ''
		  AND parent_id != ''
		  AND EXISTS (
			SELECT 1 FROM parts p
			WHERE p.tool_name = 'invoke'
			  AND p.session_id = sessions.parent_id
			  AND json_valid(p.tool_input) = 1
			  AND sessions.title = json_extract(p.tool_input, '$.description')
			  AND p.tool_call_id != ''
		  )
	`)

	// ── agents table (Wave 1: agent as first-class entity) ─────────────
	const agentsDDL = `
CREATE TABLE IF NOT EXISTS agents (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    role TEXT DEFAULT '',
    emoji TEXT DEFAULT '',
    avatar TEXT DEFAULT '',
    tone TEXT DEFAULT 'equilibrado',
    behavior TEXT DEFAULT '',
    skill_slugs TEXT DEFAULT '[]',
    memory_policy TEXT DEFAULT 'full',
    metadata TEXT DEFAULT '{}',
    archived INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS session_agents (
    session_id TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    role TEXT DEFAULT 'primary',
    joined_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (session_id, agent_id)
);

CREATE INDEX IF NOT EXISTS idx_session_agents_agent ON session_agents(agent_id);
`
	if _, err := db.Exec(agentsDDL); err != nil {
		return fmt.Errorf("session/sqlite: migrate agents: %w", err)
	}

	// Add agent_id column to messages (links message to agent entity).
	_, _ = db.Exec(`ALTER TABLE messages ADD COLUMN agent_id TEXT DEFAULT ''`)

	// Add last_interaction column to agents — updated on each user prompt.
	_, _ = db.Exec(`ALTER TABLE agents ADD COLUMN last_interaction DATETIME DEFAULT ''`)

	// Backfill last_interaction from existing session_agents + sessions data.
	_, _ = db.Exec(`UPDATE agents SET last_interaction = (
		SELECT MAX(s.updated_at) FROM session_agents sa
		JOIN sessions s ON s.id = sa.session_id
		WHERE sa.agent_id = agents.id
	) WHERE last_interaction = '' AND EXISTS (
		SELECT 1 FROM session_agents WHERE agent_id = agents.id
	)`)

	// Add duration_ms column to messages for per-message performance tracking.
	_, _ = db.Exec(`ALTER TABLE messages ADD COLUMN duration_ms INTEGER DEFAULT 0`)

	// Add cache token columns and model_id to messages for per-message cache/model tracking.
	_, _ = db.Exec(`ALTER TABLE messages ADD COLUMN cache_read_tokens INTEGER DEFAULT 0`)
	_, _ = db.Exec(`ALTER TABLE messages ADD COLUMN cache_creation_tokens INTEGER DEFAULT 0`)
	_, _ = db.Exec(`ALTER TABLE messages ADD COLUMN model_id TEXT DEFAULT ''`)
	_, _ = db.Exec(`ALTER TABLE messages ADD COLUMN provider_id TEXT DEFAULT ''`)

	// Adiciona coluna working_directory em messages para rastreamento de diretório por mensagem.
	_, _ = db.Exec(`ALTER TABLE messages ADD COLUMN working_directory TEXT DEFAULT ''`)

	// Streaming performance columns (SDK v0.2.1+).
	_, _ = db.Exec(`ALTER TABLE messages ADD COLUMN ttft_ms REAL DEFAULT 0`)
	_, _ = db.Exec(`ALTER TABLE messages ADD COLUMN inter_token_latency_ms REAL DEFAULT 0`)

	// ── memories table (global, not session-scoped) ────────────────────
	const memoriesDDL = `
CREATE TABLE IF NOT EXISTS memories (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL DEFAULT 'observation',
    content TEXT NOT NULL,
    tags TEXT DEFAULT '',
    session_id TEXT DEFAULT '',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_memories_type ON memories(type);
CREATE INDEX IF NOT EXISTS idx_memories_created ON memories(created_at);
`
	if _, err := db.Exec(memoriesDDL); err != nil {
		return fmt.Errorf("session/sqlite: migrate memories: %w", err)
	}

	// ── memory scoring columns ────────────────────────────────────────
	_, _ = db.Exec(`ALTER TABLE memories ADD COLUMN hit_count INTEGER DEFAULT 0`)
	_, _ = db.Exec(`ALTER TABLE memories ADD COLUMN last_accessed_at DATETIME DEFAULT ''`)
	_, _ = db.Exec(`ALTER TABLE memories ADD COLUMN embedding BLOB`)

	// ── profile table (singleton — user onboarding data) ────────────────
	const profileDDL = `
CREATE TABLE IF NOT EXISTS profile (
    id TEXT PRIMARY KEY DEFAULT 'default',
    name TEXT DEFAULT '',
    email TEXT DEFAULT '',
    username TEXT DEFAULT '',
    role TEXT DEFAULT '',
    os TEXT DEFAULT '',
    arch TEXT DEFAULT '',
    shell TEXT DEFAULT '',
    machine TEXT DEFAULT '',
    setup_complete INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
`
	if _, err := db.Exec(profileDDL); err != nil {
		return fmt.Errorf("session/sqlite: migrate profile: %w", err)
	}

	// Backfill sessions.updated_at from the last message timestamp.
	// This is idempotent — only touches sessions where updated_at == created_at.
	if _, err := db.Exec(`
		UPDATE sessions SET updated_at = (
			SELECT MAX(m.created_at) FROM messages m WHERE m.session_id = sessions.id
		)
		WHERE updated_at = created_at
		  AND EXISTS (SELECT 1 FROM messages m WHERE m.session_id = sessions.id)
	`); err != nil {
		return fmt.Errorf("session/sqlite: backfill sessions.updated_at: %w", err)
	}

	if err := migrateTodosPK(db); err != nil {
		return err
	}

	// ── learned_preferences table ────────────────────────────────────────
	const prefDDL = `
CREATE TABLE IF NOT EXISTS learned_preferences (
    id TEXT PRIMARY KEY,
    key TEXT NOT NULL UNIQUE,
    value TEXT NOT NULL,
    category TEXT DEFAULT 'behavior',
    confidence INTEGER DEFAULT 50,
    source TEXT DEFAULT 'auto',
    evidence TEXT DEFAULT '',
    session_id TEXT DEFAULT '',
    dismissed INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
`
	if _, err := db.Exec(prefDDL); err != nil {
		return fmt.Errorf("session/sqlite: migrate learned_preferences: %w", err)
	}

	// Cleanup malformed tool parts that cause Anthropic 400 errors.
	// These can be created by streaming glitches where EventToolCallDone
	// arrives without a name, producing Parts with tool_name=''.
	// Such parts corrupt buildMessages permanently for the session.
	cleanupMalformedToolParts(db)

	return nil
}

// cleanupMalformedToolParts removes Parts with type="tool" and empty tool_name
// that would cause Anthropic 400 errors on every buildMessages call.
// Also removes orphaned tool-result Parts whose tool_call_id doesn't match
// any tool Part in the same session.
func cleanupMalformedToolParts(db *sql.DB) {
	// 1. Delete tool parts with empty name (streaming corruption).
	res, err := db.Exec(`DELETE FROM parts WHERE type = 'tool' AND (tool_name = '' OR tool_name IS NULL)`)
	if err == nil {
		if n, _ := res.RowsAffected(); n > 0 {
			slog.Info("session/sqlite: cleaned up malformed tool parts", "count", n)
		}
	}

	// 2. Delete orphaned tool-result Parts (no matching tool Part with same tool_call_id).
	res, err = db.Exec(`
		DELETE FROM parts WHERE type = 'tool-result'
		  AND tool_call_id != ''
		  AND NOT EXISTS (
		    SELECT 1 FROM parts p2
		    WHERE p2.type = 'tool'
		      AND p2.tool_call_id = parts.tool_call_id
		      AND p2.session_id = parts.session_id
		  )
	`)
	if err == nil {
		if n, _ := res.RowsAffected(); n > 0 {
			slog.Info("session/sqlite: cleaned up orphaned tool-result parts", "count", n)
		}
	}
}

// migrateTodosPK changes the todos table PK from (id) to (session_id, id).
// Existing DBs have id TEXT PRIMARY KEY which causes UNIQUE constraint
// collisions when different sessions use the same item id.
// Only runs when session_id is not part of the PK (pk=0 for session_id).
func migrateTodosPK(db *sql.DB) error {
	needed := false
	if rows, err := db.Query(`PRAGMA table_info(todos)`); err == nil {
		for rows.Next() {
			var cid, notnull, pk int
			var name, ctype string
			var dflt sql.NullString
			if err := rows.Scan(&cid, &name, &ctype, &notnull, &dflt, &pk); err != nil {
				continue
			}
			if strings.EqualFold(name, "session_id") && pk == 0 {
				needed = true
				break
			}
		}
		rows.Close() // must close before opening tx to release the connection back to the pool
	}
	if !needed {
		return nil
	}

	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("session/sqlite: migrate todos begin tx: %w", err)
	}
	defer tx.Rollback() //nolint: errcheck

	if _, err := tx.Exec(`ALTER TABLE todos RENAME TO _todos_old`); err != nil {
		return fmt.Errorf("session/sqlite: migrate todos rename: %w", err)
	}
	if _, err := tx.Exec(`CREATE TABLE todos (
		id TEXT NOT NULL,
		session_id TEXT NOT NULL,
		content TEXT NOT NULL,
		status TEXT NOT NULL DEFAULT 'pending',
		priority TEXT NOT NULL DEFAULT 'medium',
		created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
		PRIMARY KEY (session_id, id),
		FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
	)`); err != nil {
		return fmt.Errorf("session/sqlite: migrate todos create: %w", err)
	}
	if _, err := tx.Exec(`INSERT OR IGNORE INTO todos (id, session_id, content, status, priority, created_at)
		SELECT id, session_id, content, status, priority, created_at FROM _todos_old`); err != nil {
		return fmt.Errorf("session/sqlite: migrate todos copy: %w", err)
	}
	if _, err := tx.Exec(`DROP TABLE _todos_old`); err != nil {
		return fmt.Errorf("session/sqlite: migrate todos drop old: %w", err)
	}
	if _, err := tx.Exec(`CREATE INDEX IF NOT EXISTS idx_todos_session ON todos(session_id)`); err != nil {
		return fmt.Errorf("session/sqlite: migrate todos index: %w", err)
	}
	return tx.Commit()
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

// dbExecer abstracts *sql.DB and *sql.Tx for INSERT/UPDATE operations.
type dbExecer interface {
	Exec(query string, args ...any) (sql.Result, error)
}

// dbHandle abstracts *sql.DB and *sql.Tx for both read and write operations.
// Used by ForkSession to run reads and writes inside the same transaction.
type dbHandle interface {
	dbExecer
	Query(query string, args ...any) (*sql.Rows, error)
	QueryRow(query string, args ...any) *sql.Row
}

// conflictPolicy controls the INSERT OR {policy} behavior for session_agents.
type conflictPolicy string

const (
	onConflictReplace conflictPolicy = "REPLACE"
	onConflictIgnore  conflictPolicy = "IGNORE"
)

// insertSession inserts a Session row using the given execer (*sql.DB or *sql.Tx).
// Timestamps are defaulted to now if zero. This is the single source of truth
// for the sessions INSERT — all creation paths (CreateSession, CreateAgentSession,
// ForkSession) MUST use this helper to avoid column drift.
func insertSession(exec dbExecer, sess *Session) error {
	now := time.Now().UTC()
	if sess.CreatedAt.IsZero() {
		sess.CreatedAt = now
	}
	if sess.UpdatedAt.IsZero() {
		sess.UpdatedAt = now
	}
	_, err := exec.Exec(
		`INSERT INTO sessions (id, title, parent_id, fork_source_id, fork_message_id, provider_id, model_id, variant, agent_config, tool_call_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		sess.ID, sess.Title, sess.ParentID, sess.ForkSourceID, sess.ForkMessageID,
		sess.ProviderID, sess.ModelID, sess.Variant, sess.AgentConfig, sess.ToolCallID,
		sess.CreatedAt, sess.UpdatedAt,
	)
	return err
}

// linkAgent inserts a session_agents row with the given conflict policy.
// onConflictReplace overwrites existing links (create/update flows).
// onConflictIgnore skips duplicates (fork copy flows).
func linkAgent(exec dbExecer, sessionID, agentID, role string, joinedAt time.Time, policy conflictPolicy) error {
	_, err := exec.Exec(
		fmt.Sprintf(`INSERT OR %s INTO session_agents (session_id, agent_id, role, joined_at) VALUES (?, ?, ?, ?)`, policy),
		sessionID, agentID, role, joinedAt,
	)
	return err
}

func (s *sqliteStore) CreateSession(sess *Session) error {
	if err := insertSession(s.db, sess); err != nil {
		return fmt.Errorf("session/sqlite: create session: %w", err)
	}
	return nil
}

func (s *sqliteStore) GetSession(id string) (*Session, error) {
	return querySession(s.db, id)
}

func (s *sqliteStore) ListSessions() ([]*Session, error) {
	rows, err := s.db.Query(
		`SELECT id, title, parent_id, fork_source_id, fork_message_id, provider_id, model_id, variant, agent_config, tool_call_id, created_at, updated_at FROM sessions ORDER BY updated_at DESC, created_at DESC, id DESC`,
	)
	if err != nil {
		return nil, fmt.Errorf("session/sqlite: list sessions: %w", err)
	}
	defer rows.Close()

	var out []*Session
	for rows.Next() {
		sess := &Session{}
		if err := rows.Scan(&sess.ID, &sess.Title, &sess.ParentID, &sess.ForkSourceID, &sess.ForkMessageID, &sess.ProviderID, &sess.ModelID, &sess.Variant, &sess.AgentConfig, &sess.ToolCallID, &sess.CreatedAt, &sess.UpdatedAt); err != nil {
			return nil, fmt.Errorf("session/sqlite: list sessions scan: %w", err)
		}
		out = append(out, sess)
	}
	return out, rows.Err()
}

func (s *sqliteStore) UpdateSession(id string, title string) error {
	res, err := s.db.Exec(
		`UPDATE sessions SET title = ?, updated_at = ? WHERE id = ?`,
		title, time.Now().UTC(), id,
	)
	if err != nil {
		return fmt.Errorf("session/sqlite: update session: %w", err)
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return fmt.Errorf("session/sqlite: session %q not found", id)
	}
	return nil
}

func (s *sqliteStore) UpdateSessionModel(id string, providerID, modelID, variant string) error {
	res, err := s.db.Exec(
		`UPDATE sessions SET provider_id = ?, model_id = ?, variant = ?, updated_at = ? WHERE id = ?`,
		providerID, modelID, variant, time.Now().UTC(), id,
	)
	if err != nil {
		return fmt.Errorf("session/sqlite: update session model: %w", err)
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return fmt.Errorf("session/sqlite: session %q not found", id)
	}
	return nil
}

func (s *sqliteStore) UpdateSessionAgentConfig(id string, agentConfig string) error {
	res, err := s.db.Exec(
		`UPDATE sessions SET agent_config = ?, updated_at = ? WHERE id = ?`,
		agentConfig, time.Now().UTC(), id,
	)
	if err != nil {
		return fmt.Errorf("session/sqlite: update session agent config: %w", err)
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return fmt.Errorf("session/sqlite: session %q not found", id)
	}
	return nil
}

func (s *sqliteStore) DeleteSession(id string) error {
	res, err := s.db.Exec(`DELETE FROM sessions WHERE id = ?`, id)
	if err != nil {
		return fmt.Errorf("session/sqlite: delete session: %w", err)
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return fmt.Errorf("session/sqlite: session %q not found", id)
	}
	return nil
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

func (s *sqliteStore) AddMessage(m *Message) error {
	now := time.Now().UTC()
	if m.CreatedAt.IsZero() {
		m.CreatedAt = now
	}
	_, err := s.db.Exec(
		`INSERT INTO messages (id, session_id, role, finish, is_summary, agent, agent_id, tokens_input, tokens_output, tokens_reasoning, cache_read_tokens, cache_creation_tokens, model_id, provider_id, cost, duration_ms, ttft_ms, inter_token_latency_ms, working_directory, created_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		m.ID, m.SessionID, m.Role, m.Finish, boolToInt(m.IsSummary), m.Agent, m.AgentID,
		m.TokensInput, m.TokensOutput, m.TokensReasoning, m.CacheReadTokens, m.CacheCreationTokens, m.ModelID, m.ProviderID, m.Cost, m.DurationMs, m.TtftMs, m.InterTokenLatencyMs, m.WorkingDirectory, m.CreatedAt,
	)
	if err != nil {
		return fmt.Errorf("session/sqlite: add message: %w", err)
	}
	// Touch session updated_at so "sort by recent activity" works.
	if _, err := s.db.Exec(`UPDATE sessions SET updated_at = ? WHERE id = ?`, now, m.SessionID); err != nil {
		return fmt.Errorf("session/sqlite: touch session updated_at: %w", err)
	}
	return nil
}

func (s *sqliteStore) UpdateMessage(m *Message) error {
	isSummary := 0
	if m.IsSummary {
		isSummary = 1
	}
	_, err := s.db.Exec(
		`UPDATE messages SET finish = ?, tokens_input = ?, tokens_output = ?, tokens_reasoning = ?, cache_read_tokens = ?, cache_creation_tokens = ?, model_id = ?, provider_id = ?, cost = ?, duration_ms = ?, ttft_ms = ?, inter_token_latency_ms = ?, working_directory = ?, is_summary = ? WHERE id = ?`,
		m.Finish, m.TokensInput, m.TokensOutput, m.TokensReasoning, m.CacheReadTokens, m.CacheCreationTokens, m.ModelID, m.ProviderID, m.Cost, m.DurationMs, m.TtftMs, m.InterTokenLatencyMs, m.WorkingDirectory, isSummary, m.ID,
	)
	if err != nil {
		return fmt.Errorf("session/sqlite: update message: %w", err)
	}
	return nil
}

func (s *sqliteStore) DeleteMessage(messageID string) error {
	// Delete parts first (foreign key), then message
	_, err := s.db.Exec(`DELETE FROM parts WHERE message_id = ?`, messageID)
	if err != nil {
		return fmt.Errorf("session/sqlite: delete message parts: %w", err)
	}
	_, err = s.db.Exec(`DELETE FROM messages WHERE id = ?`, messageID)
	if err != nil {
		return fmt.Errorf("session/sqlite: delete message: %w", err)
	}
	return nil
}

func (s *sqliteStore) GetMessages(sessionID string) ([]*Message, error) {
	return queryMessages(s.db, sessionID)
}

// GetMessagesPage returns a paginated slice of messages for a session.
// Messages are returned in chronological order (oldest first within the page),
// but pagination moves backwards from the newest messages.
// The cursor is composite: "created_at|id" to handle timestamp collisions.
func (s *sqliteStore) GetMessagesPage(req MessagePageRequest) (*MessagesPage, error) {
	limit := req.Limit
	if limit <= 0 {
		limit = 50
	}

	// Only count total on the first page (no cursor). Subsequent pages
	// skip the COUNT query for performance — the caller already has the total.
	var total int
	if req.BeforeTime == nil {
		var err error
		total, err = s.CountMessages(req.SessionID)
		if err != nil {
			return nil, err
		}
	}

	var rows *sql.Rows
	var err error
	// Fetch limit+1 to detect hasMore.
	fetchLimit := limit + 1

	if req.BeforeTime != nil {
		// Cursor-based: get messages before the cursor (created_at, id).
		// We fetch in DESC order, then reverse for chronological output.
		rows, err = s.db.Query(
			`SELECT id, session_id, role, finish, is_summary, agent, agent_id, tokens_input, tokens_output, tokens_reasoning, cache_read_tokens, cache_creation_tokens, model_id, provider_id, cost, duration_ms, ttft_ms, inter_token_latency_ms, working_directory, created_at
			 FROM messages
			 WHERE session_id = ? AND (created_at < ? OR (created_at = ? AND id < ?))
			 ORDER BY created_at DESC, id DESC
			 LIMIT ?`,
			req.SessionID, *req.BeforeTime, *req.BeforeTime, req.BeforeID, fetchLimit,
		)
	} else {
		// No cursor: fetch the most recent messages.
		rows, err = s.db.Query(
			`SELECT id, session_id, role, finish, is_summary, agent, agent_id, tokens_input, tokens_output, tokens_reasoning, cache_read_tokens, cache_creation_tokens, model_id, provider_id, cost, duration_ms, ttft_ms, inter_token_latency_ms, working_directory, created_at
			 FROM messages
			 WHERE session_id = ?
			 ORDER BY created_at DESC, id DESC
			 LIMIT ?`,
			req.SessionID, fetchLimit,
		)
	}
	if err != nil {
		return nil, fmt.Errorf("session/sqlite: get messages page: %w", err)
	}
	defer rows.Close()

	var out []*Message
	for rows.Next() {
		m := &Message{}
		var isSummary int
		if err := rows.Scan(
			&m.ID, &m.SessionID, &m.Role, &m.Finish, &isSummary, &m.Agent, &m.AgentID,
			&m.TokensInput, &m.TokensOutput, &m.TokensReasoning, &m.CacheReadTokens, &m.CacheCreationTokens, &m.ModelID, &m.ProviderID, &m.Cost, &m.DurationMs, &m.TtftMs, &m.InterTokenLatencyMs, &m.WorkingDirectory, &m.CreatedAt,
		); err != nil {
			return nil, fmt.Errorf("session/sqlite: get messages page scan: %w", err)
		}
		m.IsSummary = isSummary != 0
		out = append(out, m)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("session/sqlite: get messages page rows: %w", err)
	}

	hasMore := len(out) > limit
	if hasMore {
		out = out[:limit]
	}

	// Reverse to chronological order (ASC).
	for i, j := 0, len(out)-1; i < j; i, j = i+1, j-1 {
		out[i], out[j] = out[j], out[i]
	}

	var nextCursor string
	if hasMore && len(out) > 0 {
		oldest := out[0]
		nextCursor = oldest.CreatedAt.UTC().Format(time.RFC3339Nano) + "|" + oldest.ID
	}

	return &MessagesPage{
		Messages:   out,
		HasMore:    hasMore,
		NextCursor: nextCursor,
		Total:      total,
	}, nil
}

// CountMessages returns the total number of messages in a session.
func (s *sqliteStore) CountMessages(sessionID string) (int, error) {
	var count int
	err := s.db.QueryRow(`SELECT COUNT(*) FROM messages WHERE session_id = ?`, sessionID).Scan(&count)
	if err != nil {
		return 0, fmt.Errorf("session/sqlite: count messages: %w", err)
	}
	return count, nil
}

// ---------------------------------------------------------------------------
// Parts
// ---------------------------------------------------------------------------

// GetPartsForMessages returns all parts belonging to the given message IDs.
// Results are ordered by sort_order ASC within each message.
func (s *sqliteStore) GetPartsForMessages(messageIDs []string) ([]*Part, error) {
	return queryPartsForMessages(s.db, messageIDs)
}

func (s *sqliteStore) AddPart(p *Part) error {
	_, err := s.db.Exec(
		`INSERT INTO parts (id, message_id, session_id, type, text, synthetic, tool_name, tool_call_id, tool_status, tool_input, tool_title, tool_output, sort_order)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		p.ID, p.MessageID, p.SessionID, p.Type, p.Text, boolToInt(p.Synthetic),
		p.ToolName, p.ToolCallID, p.ToolStatus, p.ToolInput, p.ToolTitle, p.ToolOutput, p.SortOrder,
	)
	if err != nil {
		return fmt.Errorf("session/sqlite: add part: %w", err)
	}
	return nil
}

func (s *sqliteStore) UpdatePart(p *Part) error {
	// Use COALESCE to preserve existing values when caller provides empty strings.
	// This prevents overwriting text/tool_title set during AddPart when engine
	// only updates tool_status/tool_output.
	// tool_input is NOT updated — it's immutable after AddPart.
	_, err := s.db.Exec(
		`UPDATE parts SET
			text = COALESCE(NULLIF(?, ''), text),
			tool_status = ?,
			tool_title = COALESCE(NULLIF(?, ''), tool_title),
			tool_output = ?
		WHERE id = ?`,
		p.Text, p.ToolStatus, p.ToolTitle, p.ToolOutput, p.ID,
	)
	if err != nil {
		return fmt.Errorf("session/sqlite: update part: %w", err)
	}
	return nil
}

func (s *sqliteStore) GetParts(messageID string) ([]*Part, error) {
	rows, err := s.db.Query(
		`SELECT id, message_id, session_id, type, text, synthetic, tool_name, tool_call_id, tool_status, tool_input, tool_title, tool_output, sort_order
		 FROM parts WHERE message_id = ? ORDER BY sort_order ASC`, messageID,
	)
	if err != nil {
		return nil, fmt.Errorf("session/sqlite: get parts: %w", err)
	}
	defer rows.Close()
	return scanParts(rows)
}

func (s *sqliteStore) GetSessionParts(sessionID string) ([]*Part, error) {
	rows, err := s.db.Query(
		`SELECT id, message_id, session_id, type, text, synthetic, tool_name, tool_call_id, tool_status, tool_input, tool_title, tool_output, sort_order
		 FROM parts WHERE session_id = ? ORDER BY sort_order ASC`, sessionID,
	)
	if err != nil {
		return nil, fmt.Errorf("session/sqlite: get session parts: %w", err)
	}
	defer rows.Close()
	return scanParts(rows)
}

func scanParts(rows *sql.Rows) ([]*Part, error) {
	var out []*Part
	for rows.Next() {
		p := &Part{}
		var synthetic int
		if err := rows.Scan(
			&p.ID, &p.MessageID, &p.SessionID, &p.Type, &p.Text, &synthetic,
			&p.ToolName, &p.ToolCallID, &p.ToolStatus, &p.ToolInput, &p.ToolTitle, &p.ToolOutput, &p.SortOrder,
		); err != nil {
			return nil, fmt.Errorf("session/sqlite: scan part: %w", err)
		}
		p.Synthetic = synthetic != 0
		out = append(out, p)
	}
	return out, rows.Err()
}

// ---------------------------------------------------------------------------
// Todos
// ---------------------------------------------------------------------------

func (s *sqliteStore) SetTodos(sessionID string, todos []*Todo) error {
	tx, err := s.db.Begin()
	if err != nil {
		return fmt.Errorf("session/sqlite: set todos begin tx: %w", err)
	}
	defer tx.Rollback() //nolint: errcheck

	// Remove existing todos for the session, then bulk-insert the new set.
	if _, err := tx.Exec(`DELETE FROM todos WHERE session_id = ?`, sessionID); err != nil {
		return fmt.Errorf("session/sqlite: set todos delete: %w", err)
	}

	stmt, err := tx.Prepare(
		`INSERT INTO todos (id, session_id, content, status, priority, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
	)
	if err != nil {
		return fmt.Errorf("session/sqlite: set todos prepare: %w", err)
	}
	defer stmt.Close()

	for _, t := range todos {
		if t.CreatedAt.IsZero() {
			t.CreatedAt = time.Now().UTC()
		}
		if t.Status == "" {
			t.Status = "pending"
		}
		if t.Priority == "" {
			t.Priority = "medium"
		}
		if _, err := stmt.Exec(t.ID, sessionID, t.Content, t.Status, t.Priority, t.CreatedAt); err != nil {
			return fmt.Errorf("session/sqlite: set todos insert: %w", err)
		}
	}

	if err := tx.Commit(); err != nil {
		return fmt.Errorf("session/sqlite: set todos commit: %w", err)
	}
	return nil
}

func (s *sqliteStore) GetTodos(sessionID string) ([]*Todo, error) {
	rows, err := s.db.Query(
		`SELECT id, session_id, content, status, priority, created_at
		 FROM todos WHERE session_id = ? ORDER BY created_at ASC`, sessionID,
	)
	if err != nil {
		return nil, fmt.Errorf("session/sqlite: get todos: %w", err)
	}
	defer rows.Close()

	var out []*Todo
	for rows.Next() {
		t := &Todo{}
		if err := rows.Scan(&t.ID, &t.SessionID, &t.Content, &t.Status, &t.Priority, &t.CreatedAt); err != nil {
			return nil, fmt.Errorf("session/sqlite: get todos scan: %w", err)
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

// ---------------------------------------------------------------------------
// Close
// ---------------------------------------------------------------------------

func (s *sqliteStore) Close() error {
	return s.db.Close()
}


// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

func boolToInt(b bool) int {
	if b {
		return 1
	}
	return 0
}

// ---------------------------------------------------------------------------
// Memories
// ---------------------------------------------------------------------------

func (s *sqliteStore) SaveMemory(m *Memory) error {
	if m.CreatedAt.IsZero() {
		m.CreatedAt = time.Now().UTC()
	}
	_, err := s.db.Exec(
		`INSERT OR REPLACE INTO memories (id, type, content, tags, session_id, created_at)
		 VALUES (?, ?, ?, ?, ?, ?)`,
		m.ID, m.Type, m.Content, m.Tags, m.SessionID, m.CreatedAt,
	)
	if err != nil {
		return fmt.Errorf("session/sqlite: save memory: %w", err)
	}
	return nil
}

func (s *sqliteStore) SearchMemories(query string, memType string, limit int) ([]*Memory, error) {
	if limit <= 0 {
		limit = 20
	}

	q := `SELECT id, type, content, tags, session_id, created_at, COALESCE(hit_count,0), COALESCE(last_accessed_at,'') FROM memories WHERE 1=1`
	var args []any

	// Split query into words; require all to match in content or tags.
	words := strings.Fields(query)
	for _, w := range words {
		q += ` AND (content LIKE ? COLLATE NOCASE OR tags LIKE ? COLLATE NOCASE)`
		pattern := "%" + w + "%"
		args = append(args, pattern, pattern)
	}

	if memType != "" {
		q += ` AND type = ?`
		args = append(args, memType)
	}

	q += ` ORDER BY created_at DESC LIMIT ?`
	args = append(args, limit)

	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, fmt.Errorf("session/sqlite: search memories: %w", err)
	}
	defer rows.Close()
	return scanMemories(rows)
}

// GetScoredMemories returns memories ranked by a relevance score.
// Score formula: recency (0-40) + hit_frequency (0-20) + tag_match (0-30) + type_boost (0-10)
// contextTags are comma-separated tags that represent the current context (e.g. project name).
func (s *sqliteStore) GetScoredMemories(contextTags string, limit int) ([]*Memory, error) {
	if limit <= 0 {
		limit = 50
	}

	// Build tag match clause
	var tagBoostSQL string
	var args []any
	ctxTags := strings.Split(contextTags, ",")
	var tagClauses []string
	for _, t := range ctxTags {
		t = strings.TrimSpace(t)
		if t == "" {
			continue
		}
		tagClauses = append(tagClauses, "(tags LIKE ? COLLATE NOCASE)")
		args = append(args, "%"+t+"%")
	}
	if len(tagClauses) > 0 {
		tagBoostSQL = "(" + strings.Join(tagClauses, " + ") + ") * 10"
	} else {
		tagBoostSQL = "0"
	}

	// Score formula:
	// recency: 40 * (1 - days_old/365), clamped to [0,40]
	// hits: MIN(hit_count * 2, 20)
	// tag_match: 10 per matching tag, max 30
	// type_boost: decision=10, fact=5, preference=5, observation=3, summary=8
	query := fmt.Sprintf(`
		SELECT id, type, content, tags, session_id, created_at,
		       COALESCE(hit_count,0), COALESCE(last_accessed_at,''),
		       COALESCE(
		         MAX(0, 40.0 - (julianday('now') - julianday(created_at)) * 40.0 / 365.0) +
		         MIN(COALESCE(hit_count,0) * 2, 20) +
		         MIN(%s, 30) +
		         CASE type
		           WHEN 'decision' THEN 10
		           WHEN 'summary' THEN 8
		           WHEN 'fact' THEN 5
		           WHEN 'preference' THEN 5
		           WHEN 'observation' THEN 3
		           ELSE 2
		         END
		       , 0) AS score
		FROM memories
		ORDER BY score DESC, id ASC
		LIMIT ?
	`, tagBoostSQL)
	args = append(args, limit)

	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, fmt.Errorf("session/sqlite: get scored memories: %w", err)
	}
	defer rows.Close()

	// Need custom scan since we have an extra score column
	var out []*Memory
	for rows.Next() {
		m := &Memory{}
		var lastAccessed string
		// Defensive: tolerate NULL score even though SQL COALESCE should prevent it.
		var score sql.NullFloat64
		if err := rows.Scan(&m.ID, &m.Type, &m.Content, &m.Tags, &m.SessionID, &m.CreatedAt, &m.HitCount, &lastAccessed, &score); err != nil {
			return nil, fmt.Errorf("session/sqlite: scan scored memory: %w", err)
		}
		_ = score // score is only used for ORDER BY
		if lastAccessed != "" {
			m.LastAccessedAt, _ = time.Parse(time.RFC3339, lastAccessed)
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

// TouchMemory increments hit_count and updates last_accessed_at for the given memory IDs.
func (s *sqliteStore) TouchMemory(ids []string) error {
	if len(ids) == 0 {
		return nil
	}
	placeholders := make([]string, len(ids))
	args := make([]any, len(ids))
	for i, id := range ids {
		placeholders[i] = "?"
		args[i] = id
	}
	q := fmt.Sprintf(
		`UPDATE memories SET hit_count = COALESCE(hit_count,0) + 1, last_accessed_at = ? WHERE id IN (%s)`,
		strings.Join(placeholders, ","),
	)
	args = append([]any{time.Now().UTC().Format(time.RFC3339)}, args...)
	_, err := s.db.Exec(q, args...)
	if err != nil {
		return fmt.Errorf("session/sqlite: touch memory: %w", err)
	}
	return nil
}

// FindSimilarMemory returns the first memory with the same type whose content
// shares significant keyword overlap with the given content. Returns nil if none found.
func (s *sqliteStore) FindSimilarMemory(content, memType string) (*Memory, error) {
	words := strings.Fields(content)
	if len(words) < 3 {
		return nil, nil // too short to dedup
	}

	// Pick up to 5 significant words (skip short ones)
	var significant []string
	for _, w := range words {
		if len(w) >= 4 {
			significant = append(significant, w)
		}
		if len(significant) >= 5 {
			break
		}
	}
	if len(significant) < 2 {
		return nil, nil
	}

	// Require at least 60% of significant words to match
	threshold := len(significant) * 60 / 100
	if threshold < 2 {
		threshold = 2
	}

	q := `SELECT id, type, content, tags, session_id, created_at, COALESCE(hit_count,0), COALESCE(last_accessed_at,'') FROM memories WHERE type = ?`
	var args []any
	args = append(args, memType)

	// Build a scoring subquery: count matching words
	var matchParts []string
	for _, w := range significant {
		matchParts = append(matchParts, "(CASE WHEN content LIKE ? COLLATE NOCASE THEN 1 ELSE 0 END)")
		args = append(args, "%"+w+"%")
	}
	scoreExpr := strings.Join(matchParts, " + ")
	q += fmt.Sprintf(" AND (%s) >= ? ORDER BY created_at DESC LIMIT 1", scoreExpr)
	args = append(args, threshold)

	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, fmt.Errorf("session/sqlite: find similar memory: %w", err)
	}
	defer rows.Close()

	results, err := scanMemories(rows)
	if err != nil {
		return nil, err
	}
	if len(results) == 0 {
		return nil, nil
	}
	return results[0], nil
}
func (s *sqliteStore) ListMemories(memType string, limit int) ([]*Memory, error) {
	if limit <= 0 {
		limit = 20
	}

	var q string
	var args []any

	if memType != "" {
		q = `SELECT id, type, content, tags, session_id, created_at, COALESCE(hit_count,0), COALESCE(last_accessed_at,'') FROM memories WHERE type = ? ORDER BY created_at DESC LIMIT ?`
		args = []any{memType, limit}
	} else {
		q = `SELECT id, type, content, tags, session_id, created_at, COALESCE(hit_count,0), COALESCE(last_accessed_at,'') FROM memories ORDER BY created_at DESC LIMIT ?`
		args = []any{limit}
	}

	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, fmt.Errorf("session/sqlite: list memories: %w", err)
	}
	defer rows.Close()
	return scanMemories(rows)
}

func (s *sqliteStore) DeleteMemory(id string) error {
	res, err := s.db.Exec(`DELETE FROM memories WHERE id = ?`, id)
	if err != nil {
		return fmt.Errorf("session/sqlite: delete memory: %w", err)
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return fmt.Errorf("session/sqlite: memory %q not found", id)
	}
	return nil
}

func (s *sqliteStore) GetRecentMemories(limit int) ([]*Memory, error) {
	if limit <= 0 {
		limit = 30
	}
	rows, err := s.db.Query(
		`SELECT id, type, content, tags, session_id, created_at, COALESCE(hit_count,0), COALESCE(last_accessed_at,'') FROM memories ORDER BY created_at DESC LIMIT ?`,
		limit,
	)
	if err != nil {
		return nil, fmt.Errorf("session/sqlite: get recent memories: %w", err)
	}
	defer rows.Close()
	return scanMemories(rows)
}

func (s *sqliteStore) ResetMemories() (int64, error) {
	res, err := s.db.Exec(`DELETE FROM memories`)
	if err != nil {
		return 0, fmt.Errorf("session/sqlite: reset memories: %w", err)
	}
	n, _ := res.RowsAffected()
	return n, nil
}

// CountMemories returns the total number of stored memories. The engine uses it
// to invalidate the per-session memory freeze as soon as a memory is saved or
// deleted, so the injected block only changes when the set of memories does.
func (s *sqliteStore) CountMemories() (int, error) {
	var n int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM memories`).Scan(&n); err != nil {
		return 0, fmt.Errorf("session/sqlite: count memories: %w", err)
	}
	return n, nil
}

func (s *sqliteStore) CountMemoriesByType() (map[string]int, error) {
	rows, err := s.db.Query(`SELECT type, COUNT(*) FROM memories GROUP BY type ORDER BY type`)
	if err != nil {
		return nil, fmt.Errorf("session/sqlite: count memories by type: %w", err)
	}
	defer rows.Close()

	out := make(map[string]int)
	for rows.Next() {
		var t string
		var c int
		if err := rows.Scan(&t, &c); err != nil {
			return nil, fmt.Errorf("session/sqlite: count memories scan: %w", err)
		}
		out[t] = c
	}
	return out, rows.Err()
}

func scanMemories(rows *sql.Rows) ([]*Memory, error) {
	var out []*Memory
	for rows.Next() {
		m := &Memory{}
		var lastAccessed string
		if err := rows.Scan(&m.ID, &m.Type, &m.Content, &m.Tags, &m.SessionID, &m.CreatedAt, &m.HitCount, &lastAccessed); err != nil {
			return nil, fmt.Errorf("session/sqlite: scan memory: %w", err)
		}
		if lastAccessed != "" {
			m.LastAccessedAt, _ = time.Parse(time.RFC3339, lastAccessed)
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

// ListMemoriesPage returns a page of memories with pagination metadata.
func (s *sqliteStore) ListMemoriesPage(memType string, limit, offset int) (*MemoryPage, error) {
	if limit <= 0 {
		limit = 15
	}
	if offset < 0 {
		offset = 0
	}

	// Count total
	countQ := `SELECT COUNT(*) FROM memories`
	var countArgs []any
	if memType != "" {
		countQ += ` WHERE type = ?`
		countArgs = append(countArgs, memType)
	}
	var total int
	if err := s.db.QueryRow(countQ, countArgs...).Scan(&total); err != nil {
		return nil, fmt.Errorf("session/sqlite: count memories: %w", err)
	}

	// Fetch page
	var q string
	var args []any
	if memType != "" {
		q = `SELECT id, type, content, tags, session_id, created_at, COALESCE(hit_count,0), COALESCE(last_accessed_at,'') FROM memories WHERE type = ? ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`
		args = []any{memType, limit, offset}
	} else {
		q = `SELECT id, type, content, tags, session_id, created_at, COALESCE(hit_count,0), COALESCE(last_accessed_at,'') FROM memories ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`
		args = []any{limit, offset}
	}

	rows, err := s.db.Query(q, args...)
	if err != nil {
		return nil, fmt.Errorf("session/sqlite: list memories page: %w", err)
	}
	defer rows.Close()

	items, err := scanMemories(rows)
	if err != nil {
		return nil, err
	}

	return &MemoryPage{
		Items:  items,
		Total:  total,
		Offset: offset,
		Limit:  limit,
	}, nil
}

// buildSearchQuery builds parameterized SQL queries for memory search.
// Returns (countQuery, dataQuery, args) where:
//   - countQuery: SELECT COUNT(*) with parameterized WHERE
//   - dataQuery: full SELECT with parameterized WHERE, ORDER BY, LIMIT and OFFSET
//   - args: arguments for the placeholders (?) — no user value is
//     interpolated directly into the SQL string
func buildSearchQuery(words []string, memType string) (countQ, dataQ string, args []any) {
	var clauses []string

	for _, w := range words {
		clauses = append(clauses, `(content LIKE ? COLLATE NOCASE OR tags LIKE ? COLLATE NOCASE)`)
		pattern := "%" + w + "%"
		args = append(args, pattern, pattern)
	}
	if memType != "" {
		clauses = append(clauses, `type = ?`)
		args = append(args, memType)
	}

	whereSQL := ""
	if len(clauses) > 0 {
		whereSQL = ` WHERE ` + strings.Join(clauses, ` AND `)
	}

	countQ = `SELECT COUNT(*) FROM memories` + whereSQL
	dataQ = `SELECT id, type, content, tags, session_id, created_at, COALESCE(hit_count,0), COALESCE(last_accessed_at,'') FROM memories` + whereSQL + ` ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`
	return countQ, dataQ, args
}

// SearchMemoriesPage returns a page of memories filtered by search terms with pagination metadata.
//
// The SQL query uses only parameterized placeholders (?) built by
// buildSearchQuery — no user value is interpolated into the SQL string.
// Search words are capped at 10 to prevent excessively long queries.
func (s *sqliteStore) SearchMemoriesPage(query, memType string, limit, offset int) (*MemoryPage, error) {
	if limit <= 0 {
		limit = 15
	}
	if offset < 0 {
		offset = 0
	}

	words := strings.Fields(query)
	const maxSearchWords = 10
	if len(words) > maxSearchWords {
		words = words[:maxSearchWords]
	}

	countQ, dataQ, whereArgs := buildSearchQuery(words, memType)

	// Count total with filter
	var total int
	if err := s.db.QueryRow(countQ, whereArgs...).Scan(&total); err != nil {
		return nil, fmt.Errorf("session/sqlite: count search memories: %w", err)
	}

	// Fetch page
	dataArgs := make([]any, len(whereArgs)+2)
	copy(dataArgs, whereArgs)
	dataArgs[len(whereArgs)] = limit
	dataArgs[len(whereArgs)+1] = offset
	rows, err := s.db.Query(dataQ, dataArgs...)
	if err != nil {
		return nil, fmt.Errorf("session/sqlite: search memories page: %w", err)
	}
	defer rows.Close()

	items, err := scanMemories(rows)
	if err != nil {
		return nil, err
	}

	return &MemoryPage{
		Items:  items,
		Total:  total,
		Offset: offset,
		Limit:  limit,
	}, nil
}

// GetAllMemories returns all memories without limit (used for export).
func (s *sqliteStore) GetAllMemories() ([]*Memory, error) {
	rows, err := s.db.Query(`SELECT id, type, content, tags, session_id, created_at, COALESCE(hit_count,0), COALESCE(last_accessed_at,'') FROM memories ORDER BY created_at DESC`)
	if err != nil {
		return nil, fmt.Errorf("session/sqlite: get all memories: %w", err)
	}
	defer rows.Close()
	return scanMemories(rows)
}

// BulkSaveMemories saves multiple memories in a single transaction (used for import).
// Returns the number of memories actually inserted (skips duplicates by ID).
func (s *sqliteStore) BulkSaveMemories(memories []*Memory) (int, error) {
	tx, err := s.db.Begin()
	if err != nil {
		return 0, fmt.Errorf("session/sqlite: begin tx: %w", err)
	}
	defer tx.Rollback()

	stmt, err := tx.Prepare(`INSERT OR IGNORE INTO memories (id, type, content, tags, session_id, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
	if err != nil {
		return 0, fmt.Errorf("session/sqlite: prepare bulk save: %w", err)
	}
	defer stmt.Close()

	inserted := 0
	for _, m := range memories {
		if m.CreatedAt.IsZero() {
			m.CreatedAt = time.Now().UTC()
		}
		res, err := stmt.Exec(m.ID, m.Type, m.Content, m.Tags, m.SessionID, m.CreatedAt)
		if err != nil {
			return inserted, fmt.Errorf("session/sqlite: bulk save memory %s: %w", m.ID, err)
		}
		n, raErr := res.RowsAffected()
		if raErr != nil {
			return inserted, fmt.Errorf("session/sqlite: rows affected for %s: %w", m.ID, raErr)
		}
		inserted += int(n)
	}

	if err := tx.Commit(); err != nil {
		return 0, fmt.Errorf("session/sqlite: commit bulk save: %w", err)
	}
	return inserted, nil
}

// ---------------------------------------------------------------------------
// Embedding storage
// ---------------------------------------------------------------------------

// SaveEmbedding stores a precomputed embedding BLOB for a memory.
func (s *sqliteStore) SaveEmbedding(id string, embedding []byte) error {
	_, err := s.db.Exec(`UPDATE memories SET embedding = ? WHERE id = ?`, embedding, id)
	return err
}

// GetAllEmbeddings returns all memories that have an embedding.
func (s *sqliteStore) GetAllEmbeddings() ([]EmbeddingRow, error) {
	rows, err := s.db.Query(`SELECT id, embedding FROM memories WHERE embedding IS NOT NULL`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var result []EmbeddingRow
	for rows.Next() {
		var row EmbeddingRow
		if err := rows.Scan(&row.ID, &row.Embedding); err != nil {
			return nil, err
		}
		result = append(result, row)
	}
	return result, rows.Err()
}

// GetMemoriesWithoutEmbedding returns memories that need embeddings generated.
func (s *sqliteStore) GetMemoriesWithoutEmbedding() ([]MemoryRef, error) {
	rows, err := s.db.Query(`SELECT id, content FROM memories WHERE embedding IS NULL`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var result []MemoryRef
	for rows.Next() {
		var ref MemoryRef
		if err := rows.Scan(&ref.ID, &ref.Content); err != nil {
			return nil, err
		}
		result = append(result, ref)
	}
	return result, rows.Err()
}

// SemanticSearchMemories performs vector similarity search and returns full Memory objects.
// Returns memories sorted by cosine similarity (highest first).
func (s *sqliteStore) SemanticSearchMemories(queryEmbedding []byte, topK int) ([]*Memory, error) {
	// Get all embeddings
	embRows, err := s.GetAllEmbeddings()
	if err != nil {
		return nil, err
	}
	if len(embRows) == 0 {
		return nil, nil
	}

	// Decode query embedding
	queryVec := DecodeEmbedding(queryEmbedding)
	if queryVec == nil {
		return nil, fmt.Errorf("invalid query embedding")
	}

	// Run semantic search
	results := SemanticSearch(queryVec, embRows, topK)
	if len(results) == 0 {
		return nil, nil
	}

	// Fetch full memory objects for top results
	var memories []*Memory
	for _, r := range results {
		if r.Similarity < 0.3 {
			continue // skip low similarity
		}
		row := s.db.QueryRow(`SELECT id, type, content, tags, session_id, created_at, COALESCE(hit_count,0), COALESCE(last_accessed_at,'') FROM memories WHERE id = ?`, r.ID)
		var m Memory
		var lastAccessed string
		if err := row.Scan(&m.ID, &m.Type, &m.Content, &m.Tags, &m.SessionID, &m.CreatedAt, &m.HitCount, &lastAccessed); err != nil {
			continue
		}
		if lastAccessed != "" {
			m.LastAccessedAt, _ = time.Parse(time.RFC3339, lastAccessed)
		}
		memories = append(memories, &m)
	}

	return memories, nil
}

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------

func (s *sqliteStore) GetProfile() (*Profile, error) {
	row := s.db.QueryRow(
		`SELECT name, email, username, role, os, arch, shell, machine, setup_complete, created_at, updated_at
		 FROM profile WHERE id = 'default'`,
	)
	p := &Profile{}
	var setupComplete int
	err := row.Scan(&p.Name, &p.Email, &p.Username, &p.Role, &p.OS, &p.Arch, &p.Shell, &p.Machine, &setupComplete, &p.CreatedAt, &p.UpdatedAt)
	if err != nil {
		if err == sql.ErrNoRows {
			return nil, nil // no profile yet
		}
		return nil, fmt.Errorf("session/sqlite: get profile: %w", err)
	}
	p.SetupComplete = setupComplete != 0
	return p, nil
}

func (s *sqliteStore) SaveProfile(p *Profile) error {
	now := time.Now().UTC()
	if p.CreatedAt.IsZero() {
		p.CreatedAt = now
	}
	p.UpdatedAt = now
	_, err := s.db.Exec(
		`INSERT INTO profile (id, name, email, username, role, os, arch, shell, machine, setup_complete, created_at, updated_at)
		 VALUES ('default', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(id) DO UPDATE SET
		   name=excluded.name, email=excluded.email, username=excluded.username,
		   role=excluded.role, os=excluded.os, arch=excluded.arch, shell=excluded.shell,
		   machine=excluded.machine, setup_complete=excluded.setup_complete,
		   updated_at=excluded.updated_at`,
		p.Name, p.Email, p.Username, p.Role, p.OS, p.Arch, p.Shell, p.Machine,
		boolToInt(p.SetupComplete), p.CreatedAt, p.UpdatedAt,
	)
	if err != nil {
		return fmt.Errorf("session/sqlite: save profile: %w", err)
	}
	return nil
}

func (s *sqliteStore) DeleteProfile() error {
	_, err := s.db.Exec(`DELETE FROM profile WHERE id = 'default'`)
	if err != nil {
		return fmt.Errorf("session/sqlite: delete profile: %w", err)
	}
	return nil
}

func (s *sqliteStore) IsSetupComplete() (bool, error) {
	// Shadow has no setup wizard — always complete.
	return true, nil
}

// ---------------------------------------------------------------------------
// Agents
// ---------------------------------------------------------------------------

func (s *sqliteStore) CreateAgent(a *Agent) error {
	now := time.Now().UTC()
	if a.CreatedAt.IsZero() {
		a.CreatedAt = now
	}
	if a.UpdatedAt.IsZero() {
		a.UpdatedAt = now
	}
	if a.MemoryPolicy == "" {
		a.MemoryPolicy = "full"
	}
	if a.Tone == "" {
		a.Tone = "equilibrado"
	}

	skillSlugs, err := json.Marshal(a.SkillSlugs)
	if err != nil {
		return fmt.Errorf("session/sqlite: marshal skill_slugs: %w", err)
	}
	if a.Metadata == "" {
		a.Metadata = "{}"
	}

	_, err = s.db.Exec(
		`INSERT INTO agents (id, name, role, emoji, avatar, tone, behavior, skill_slugs, memory_policy, metadata, archived, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(id) DO UPDATE SET
		   name=excluded.name, role=excluded.role, emoji=excluded.emoji, avatar=excluded.avatar,
		   tone=excluded.tone, behavior=excluded.behavior, skill_slugs=excluded.skill_slugs,
		   memory_policy=excluded.memory_policy, metadata=excluded.metadata,
		   archived=excluded.archived, updated_at=excluded.updated_at`,
		a.ID, a.Name, a.Role, a.Emoji, a.Avatar, a.Tone, a.Behavior,
		string(skillSlugs), a.MemoryPolicy, a.Metadata,
		boolToInt(a.Archived), a.CreatedAt, a.UpdatedAt,
	)
	if err != nil {
		return fmt.Errorf("session/sqlite: create agent: %w", err)
	}
	return nil
}

func (s *sqliteStore) GetAgent(id string) (*Agent, error) {
	row := s.db.QueryRow(
		`SELECT id, name, role, emoji, avatar, tone, behavior, skill_slugs, memory_policy, metadata, archived, created_at, updated_at
		 FROM agents WHERE id = ?`, id,
	)
	return scanAgent(row)
}

func (s *sqliteStore) ListAgents(includeArchived bool) ([]*Agent, error) {
	base := `SELECT id, name, role, emoji, avatar, tone, behavior,
		        skill_slugs, memory_policy, metadata, archived, created_at, updated_at,
		        COALESCE(last_interaction, '') as last_interaction
		     FROM agents`

	var q string
	if includeArchived {
		q = base + ` ORDER BY last_interaction DESC, created_at DESC`
	} else {
		q = base + ` WHERE archived = 0 ORDER BY last_interaction DESC, created_at DESC`
	}

	rows, err := s.db.Query(q)
	if err != nil {
		return nil, fmt.Errorf("session/sqlite: list agents: %w", err)
	}
	defer rows.Close()

	var out []*Agent
	for rows.Next() {
		a := &Agent{}
		var archived int
		var skillSlugsJSON string
		var lastInteractionStr string
		if err := rows.Scan(
			&a.ID, &a.Name, &a.Role, &a.Emoji, &a.Avatar, &a.Tone, &a.Behavior,
			&skillSlugsJSON, &a.MemoryPolicy, &a.Metadata, &archived, &a.CreatedAt, &a.UpdatedAt,
			&lastInteractionStr,
		); err != nil {
			return nil, fmt.Errorf("session/sqlite: list agents scan: %w", err)
		}
		a.Archived = archived != 0
		if err := json.Unmarshal([]byte(skillSlugsJSON), &a.SkillSlugs); err != nil {
			a.SkillSlugs = nil
		}
		if lastInteractionStr != "" {
			for _, layout := range []string{
				"2006-01-02 15:04:05.999999999 -0700 MST",
				"2006-01-02 15:04:05.999999 -0700 MST",
				"2006-01-02 15:04:05",
				time.RFC3339,
			} {
				if t, err := time.Parse(layout, lastInteractionStr); err == nil {
					a.LastInteraction = t
					break
				}
			}
		}
		out = append(out, a)
	}
	return out, rows.Err()
}

func (s *sqliteStore) UpdateAgent(id string, updates map[string]interface{}) error {
	if len(updates) == 0 {
		return nil
	}

	// Allowlist of updatable columns to prevent injection.
	allowed := map[string]string{
		"name":         "name",
		"role":         "role",
		"emoji":        "emoji",
		"avatar":       "avatar",
		"tone":         "tone",
		"behavior":     "behavior",
		"skillSlugs":   "skill_slugs",
		"memoryPolicy": "memory_policy",
		"metadata":     "metadata",
		"archived":     "archived",
	}

	var setClauses []string
	var args []interface{}
	for key, val := range updates {
		col, ok := allowed[key]
		if !ok {
			continue
		}
		// Special handling: archived bool → integer for SQLite.
		if key == "archived" {
			switch v := val.(type) {
			case bool:
				if v {
					val = 1
				} else {
					val = 0
				}
			case float64:
				// JSON numbers decode as float64
				if v != 0 {
					val = 1
				} else {
					val = 0
				}
			}
		}
		// Special handling: skillSlugs needs JSON serialization.
		if key == "skillSlugs" {
			if slugs, ok := val.([]interface{}); ok {
				strs := make([]string, 0, len(slugs))
				for _, s := range slugs {
					if str, ok := s.(string); ok {
						strs = append(strs, str)
					}
				}
				b, _ := json.Marshal(strs)
				val = string(b)
			} else if slugs, ok := val.([]string); ok {
				b, _ := json.Marshal(slugs)
				val = string(b)
			}
		}
		setClauses = append(setClauses, col+" = ?")
		args = append(args, val)
	}

	if len(setClauses) == 0 {
		return nil
	}

	setClauses = append(setClauses, "updated_at = ?")
	args = append(args, time.Now().UTC())
	args = append(args, id)

	query := fmt.Sprintf("UPDATE agents SET %s WHERE id = ?", strings.Join(setClauses, ", "))
	res, err := s.db.Exec(query, args...)
	if err != nil {
		return fmt.Errorf("session/sqlite: update agent: %w", err)
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return fmt.Errorf("session/sqlite: agent %q not found", id)
	}
	return nil
}

// DeleteAgent permanently deletes an agent and removes any session_agents links.
// Messages keep their denormalized agent name/id for historical accuracy, but the
// agent itself is gone — there's no "archived" state to restore from.
func (s *sqliteStore) DeleteAgent(id string) error {
	tx, err := s.db.Begin()
	if err != nil {
		return fmt.Errorf("session/sqlite: delete agent: begin tx: %w", err)
	}
	defer func() { _ = tx.Rollback() }()

	if _, err := tx.Exec(`DELETE FROM session_agents WHERE agent_id = ?`, id); err != nil {
		return fmt.Errorf("session/sqlite: delete agent: cleanup links: %w", err)
	}

	res, err := tx.Exec(`DELETE FROM agents WHERE id = ?`, id)
	if err != nil {
		return fmt.Errorf("session/sqlite: delete agent: %w", err)
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return fmt.Errorf("session/sqlite: agent %q not found", id)
	}

	if err := tx.Commit(); err != nil {
		return fmt.Errorf("session/sqlite: delete agent: commit: %w", err)
	}
	return nil
}

// TouchAgentInteraction updates the last_interaction timestamp for an agent.
// Called on every user prompt so the UI can show "há Xm" and sort by recency.
func (s *sqliteStore) TouchAgentInteraction(agentID string) error {
	_, err := s.db.Exec(
		`UPDATE agents SET last_interaction = ? WHERE id = ?`,
		time.Now().UTC(), agentID,
	)
	return err
}

// BulkUpsertAgents inserts or updates multiple agents in a single transaction.
// Returns the count of newly created and updated agents.
func (s *sqliteStore) BulkUpsertAgents(agents []*Agent) (created int, updated int, err error) {
	if len(agents) == 0 {
		return 0, 0, nil
	}

	tx, err := s.db.Begin()
	if err != nil {
		return 0, 0, fmt.Errorf("session/sqlite: bulk upsert agents begin tx: %w", err)
	}
	defer tx.Rollback() //nolint: errcheck

	now := time.Now().UTC()

	for _, a := range agents {
		if a.CreatedAt.IsZero() {
			a.CreatedAt = now
		}
		if a.UpdatedAt.IsZero() {
			a.UpdatedAt = now
		}
		if a.MemoryPolicy == "" {
			a.MemoryPolicy = "full"
		}
		if a.Metadata == "" {
			a.Metadata = "{}"
		}

		skillSlugs, err := json.Marshal(a.SkillSlugs)
		if err != nil {
			return 0, 0, fmt.Errorf("session/sqlite: bulk marshal skill_slugs: %w", err)
		}

		// Check if agent already exists to track created vs updated.
		var exists int
		_ = tx.QueryRow(`SELECT 1 FROM agents WHERE id = ?`, a.ID).Scan(&exists)

		_, err = tx.Exec(
			`INSERT INTO agents (id, name, role, emoji, avatar, tone, behavior, skill_slugs, memory_policy, metadata, archived, created_at, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
			 ON CONFLICT(id) DO UPDATE SET
			   name=excluded.name, role=excluded.role, emoji=excluded.emoji, avatar=excluded.avatar,
			   tone=excluded.tone, behavior=excluded.behavior, skill_slugs=excluded.skill_slugs,
			   memory_policy=excluded.memory_policy, metadata=excluded.metadata,
			   archived=excluded.archived, updated_at=excluded.updated_at`,
			a.ID, a.Name, a.Role, a.Emoji, a.Avatar, a.Tone, a.Behavior,
			string(skillSlugs), a.MemoryPolicy, a.Metadata,
			boolToInt(a.Archived), a.CreatedAt, a.UpdatedAt,
		)
		if err != nil {
			return 0, 0, fmt.Errorf("session/sqlite: bulk upsert agent %q: %w", a.ID, err)
		}

		if exists == 1 {
			updated++
		} else {
			created++
		}
	}

	if err := tx.Commit(); err != nil {
		return 0, 0, fmt.Errorf("session/sqlite: bulk upsert agents commit: %w", err)
	}
	return created, updated, nil
}

// ---------------------------------------------------------------------------
// Session-Agent pivot
// ---------------------------------------------------------------------------

func (s *sqliteStore) AddAgentToSession(sessionID, agentID, role string) error {
	if role == "" {
		role = "primary"
	}
	if err := linkAgent(s.db, sessionID, agentID, role, time.Now().UTC(), onConflictReplace); err != nil {
		return fmt.Errorf("session/sqlite: add agent to session: %w", err)
	}
	return nil
}

// CreateAgentSession atomically creates a session and links it to an agent.
func (s *sqliteStore) CreateAgentSession(sess *Session, agentID, role string) error {
	if role == "" {
		role = "primary"
	}

	tx, err := s.db.Begin()
	if err != nil {
		return fmt.Errorf("session/sqlite: begin tx: %w", err)
	}
	defer tx.Rollback() //nolint:errcheck

	if err := insertSession(tx, sess); err != nil {
		return fmt.Errorf("session/sqlite: create session: %w", err)
	}

	if err := linkAgent(tx, sess.ID, agentID, role, sess.CreatedAt, onConflictReplace); err != nil {
		return fmt.Errorf("session/sqlite: add agent to session: %w", err)
	}

	return tx.Commit()
}

func (s *sqliteStore) GetSessionAgents(sessionID string) ([]SessionAgent, error) {
	rows, err := s.db.Query(
		`SELECT session_id, agent_id, role, joined_at FROM session_agents WHERE session_id = ? ORDER BY joined_at ASC`,
		sessionID,
	)
	if err != nil {
		return nil, fmt.Errorf("session/sqlite: get session agents: %w", err)
	}
	defer rows.Close()

	var out []SessionAgent
	for rows.Next() {
		sa := SessionAgent{}
		if err := rows.Scan(&sa.SessionID, &sa.AgentID, &sa.Role, &sa.JoinedAt); err != nil {
			return nil, fmt.Errorf("session/sqlite: get session agents scan: %w", err)
		}
		out = append(out, sa)
	}
	return out, rows.Err()
}

// ListAllSessionAgents returns all session-agent relationships grouped by session ID.
// Used by the session list endpoint to batch-load pivot data in a single query.
func (s *sqliteStore) ListAllSessionAgents() (map[string][]SessionAgent, error) {
	rows, err := s.db.Query(
		`SELECT session_id, agent_id, role, joined_at FROM session_agents ORDER BY joined_at ASC`,
	)
	if err != nil {
		return nil, fmt.Errorf("session/sqlite: list all session agents: %w", err)
	}
	defer rows.Close()

	out := make(map[string][]SessionAgent)
	for rows.Next() {
		sa := SessionAgent{}
		if err := rows.Scan(&sa.SessionID, &sa.AgentID, &sa.Role, &sa.JoinedAt); err != nil {
			return nil, fmt.Errorf("session/sqlite: list all session agents scan: %w", err)
		}
		out[sa.SessionID] = append(out[sa.SessionID], sa)
	}
	return out, rows.Err()
}

func (s *sqliteStore) RemoveAgentFromSession(sessionID, agentID string) error {
	_, err := s.db.Exec(
		`DELETE FROM session_agents WHERE session_id = ? AND agent_id = ?`,
		sessionID, agentID,
	)
	if err != nil {
		return fmt.Errorf("session/sqlite: remove agent from session: %w", err)
	}
	return nil
}

// scanAgent scans a single agent row.
func scanAgent(row *sql.Row) (*Agent, error) {
	a := &Agent{}
	var archived int
	var skillSlugsJSON string
	if err := row.Scan(
		&a.ID, &a.Name, &a.Role, &a.Emoji, &a.Avatar, &a.Tone, &a.Behavior,
		&skillSlugsJSON, &a.MemoryPolicy, &a.Metadata, &archived, &a.CreatedAt, &a.UpdatedAt,
	); err != nil {
		if err == sql.ErrNoRows {
			return nil, fmt.Errorf("session/sqlite: agent not found")
		}
		return nil, fmt.Errorf("session/sqlite: get agent: %w", err)
	}
	a.Archived = archived != 0
	if err := json.Unmarshal([]byte(skillSlugsJSON), &a.SkillSlugs); err != nil {
		a.SkillSlugs = nil
	}
	return a, nil
}

// Usage / Analytics Queries
// ---------------------------------------------------------------------------

// GetUsageSummary returns aggregated token/message stats for the last N days.
// If daysBack <= 0, returns all-time stats.
func (s *sqliteStore) GetUsageSummary(daysBack int) (*UsageSummary, error) {
	var query string
	var args []any

	if daysBack > 0 {
		query = `
		SELECT
			(SELECT COUNT(*) FROM sessions WHERE created_at >= datetime('now', ?)),
			COALESCE(COUNT(*), 0),
			COALESCE(SUM(tokens_input), 0),
			COALESCE(SUM(tokens_output), 0),
			COALESCE(SUM(cost), 0),
			COALESCE(AVG(CASE WHEN duration_ms > 0 THEN duration_ms END), 0)
		FROM messages
		WHERE created_at >= datetime('now', ?)
		`
		modifier := fmt.Sprintf("-%d days", daysBack)
		args = []any{modifier, modifier}
	} else {
		query = `
		SELECT
			(SELECT COUNT(*) FROM sessions),
			COALESCE(COUNT(*), 0),
			COALESCE(SUM(tokens_input), 0),
			COALESCE(SUM(tokens_output), 0),
			COALESCE(SUM(cost), 0),
			COALESCE(AVG(CASE WHEN duration_ms > 0 THEN duration_ms END), 0)
		FROM messages
		`
	}

	var summary UsageSummary
	err := s.db.QueryRow(query, args...).Scan(
		&summary.TotalSessions,
		&summary.TotalMessages,
		&summary.TotalTokensInput,
		&summary.TotalTokensOutput,
		&summary.TotalCost,
		&summary.AvgDurationMs,
	)
	if err != nil {
		return nil, fmt.Errorf("session/sqlite: usage summary: %w", err)
	}
	return &summary, nil
}

// GetUsageByModel returns per-model aggregated stats for the last N days.
// Joins messages with sessions to get provider_id/model_id.
func (s *sqliteStore) GetUsageByModel(daysBack int) ([]*UsageByModel, error) {
	var query string
	var args []any

	if daysBack > 0 {
		query = `
		SELECT
			COALESCE(s.provider_id, 'unknown'),
			COALESCE(s.model_id, 'unknown'),
			COUNT(*),
			COALESCE(SUM(m.tokens_input), 0),
			COALESCE(SUM(m.tokens_output), 0),
			COALESCE(SUM(m.cost), 0),
			COALESCE(AVG(CASE WHEN m.duration_ms > 0 THEN m.duration_ms END), 0)
		FROM messages m
		JOIN sessions s ON m.session_id = s.id
		WHERE m.role = 'assistant' AND m.created_at >= datetime('now', ?)
		GROUP BY s.provider_id, s.model_id
		ORDER BY COUNT(*) DESC
		`
		args = []any{fmt.Sprintf("-%d days", daysBack)}
	} else {
		query = `
		SELECT
			COALESCE(s.provider_id, 'unknown'),
			COALESCE(s.model_id, 'unknown'),
			COUNT(*),
			COALESCE(SUM(m.tokens_input), 0),
			COALESCE(SUM(m.tokens_output), 0),
			COALESCE(SUM(m.cost), 0),
			COALESCE(AVG(CASE WHEN m.duration_ms > 0 THEN m.duration_ms END), 0)
		FROM messages m
		JOIN sessions s ON m.session_id = s.id
		WHERE m.role = 'assistant'
		GROUP BY s.provider_id, s.model_id
		ORDER BY COUNT(*) DESC
		`
	}

	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, fmt.Errorf("session/sqlite: usage by model: %w", err)
	}
	defer rows.Close()

	var results []*UsageByModel
	for rows.Next() {
		var u UsageByModel
		if err := rows.Scan(&u.ProviderID, &u.ModelID, &u.Requests, &u.TokensInput, &u.TokensOutput, &u.TotalCost, &u.AvgDurationMs); err != nil {
			return nil, err
		}
		results = append(results, &u)
	}
	return results, rows.Err()
}

// GetUsageDaily returns per-day aggregated stats for the last N days.
func (s *sqliteStore) GetUsageDaily(daysBack int) ([]*UsageDaily, error) {
	var query string
	var args []any

	if daysBack > 0 {
		query = `
		SELECT
			date(created_at) as day,
			COUNT(*),
			COALESCE(SUM(tokens_input), 0),
			COALESCE(SUM(tokens_output), 0),
			COALESCE(SUM(cost), 0)
		FROM messages
		WHERE created_at >= datetime('now', ?)
		GROUP BY day
		ORDER BY day DESC
		`
		args = []any{fmt.Sprintf("-%d days", daysBack)}
	} else {
		query = `
		SELECT
			date(created_at) as day,
			COUNT(*),
			COALESCE(SUM(tokens_input), 0),
			COALESCE(SUM(tokens_output), 0),
			COALESCE(SUM(cost), 0)
		FROM messages
		GROUP BY day
		ORDER BY day DESC
		LIMIT 90
		`
	}

	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, fmt.Errorf("session/sqlite: usage daily: %w", err)
	}
	defer rows.Close()

	var results []*UsageDaily
	for rows.Next() {
		var u UsageDaily
		if err := rows.Scan(&u.Date, &u.Messages, &u.TokensInput, &u.TokensOutput, &u.TotalCost); err != nil {
			return nil, err
		}
		results = append(results, &u)
	}
	return results, rows.Err()
}

// GetUsageByTool returns tool invocation counts from assistant message metadata.
// It parses tool_steps JSON stored in messages to extract tool names and counts.
func (s *sqliteStore) GetUsageByTool(daysBack int) ([]*UsageByTool, error) {
	var query string
	var args []any

	// We count tool invocations by looking at messages with role='tool' 
	// which represent tool results. Each tool message has a name field.
	// Alternatively, we count from assistant messages' tool_calls.
	// Since we don't have a dedicated tool_invocations table, we approximate
	// by counting tool-role messages grouped by a simple name extraction.
	//
	// For now, we use the tool_steps JSON field on assistant messages.
	// tool_steps is a JSON array like: [{"name":"bash","status":"done",...}]
	
	if daysBack > 0 {
		query = `
		SELECT
			json_extract(value, '$.name') as tool_name,
			COUNT(*) as invocations,
			COALESCE(AVG(json_extract(value, '$.durationMs')), 0) as avg_duration
		FROM messages, json_each(messages.tool_steps)
		WHERE messages.role = 'assistant'
		  AND messages.tool_steps IS NOT NULL
		  AND messages.tool_steps != '[]'
		  AND messages.created_at >= datetime('now', ?)
		GROUP BY tool_name
		ORDER BY invocations DESC
		`
		args = []any{fmt.Sprintf("-%d days", daysBack)}
	} else {
		query = `
		SELECT
			json_extract(value, '$.name') as tool_name,
			COUNT(*) as invocations,
			COALESCE(AVG(json_extract(value, '$.durationMs')), 0) as avg_duration
		FROM messages, json_each(messages.tool_steps)
		WHERE messages.role = 'assistant'
		  AND messages.tool_steps IS NOT NULL
		  AND messages.tool_steps != '[]'
		GROUP BY tool_name
		ORDER BY invocations DESC
		`
	}

	rows, err := s.db.Query(query, args...)
	if err != nil {
		return nil, fmt.Errorf("session/sqlite: usage by tool: %w", err)
	}
	defer rows.Close()

	var results []*UsageByTool
	for rows.Next() {
		var u UsageByTool
		if err := rows.Scan(&u.ToolName, &u.Invocations, &u.AvgDurationMs); err != nil {
			return nil, err
		}
		results = append(results, &u)
	}
	return results, rows.Err()
}

// ---------------------------------------------------------------------------
// ForkSession — internal readers (accept dbHandle so reads run inside the tx)
// ---------------------------------------------------------------------------

// querySession loads a single session by ID using the given db handle.
func querySession(db dbHandle, id string) (*Session, error) {
	row := db.QueryRow(
		`SELECT id, title, parent_id, fork_source_id, fork_message_id, provider_id, model_id, variant, agent_config, tool_call_id, created_at, updated_at FROM sessions WHERE id = ?`, id,
	)
	sess := &Session{}
	if err := row.Scan(&sess.ID, &sess.Title, &sess.ParentID, &sess.ForkSourceID, &sess.ForkMessageID, &sess.ProviderID, &sess.ModelID, &sess.Variant, &sess.AgentConfig, &sess.ToolCallID, &sess.CreatedAt, &sess.UpdatedAt); err != nil {
		if err == sql.ErrNoRows {
			return nil, fmt.Errorf("session/sqlite: session %q not found", id)
		}
		return nil, fmt.Errorf("session/sqlite: get session: %w", err)
	}
	return sess, nil
}

// queryMessages loads all messages for a session ordered by created_at using the given db handle.
func queryMessages(db dbHandle, sessionID string) ([]*Message, error) {
	rows, err := db.Query(
		`SELECT id, session_id, role, finish, is_summary, agent, agent_id, tokens_input, tokens_output, tokens_reasoning, cache_read_tokens, cache_creation_tokens, model_id, provider_id, cost, duration_ms, ttft_ms, inter_token_latency_ms, working_directory, created_at
		 FROM messages WHERE session_id = ? ORDER BY created_at ASC`, sessionID,
	)
	if err != nil {
		return nil, fmt.Errorf("session/sqlite: get messages: %w", err)
	}
	defer rows.Close()

	var out []*Message
	for rows.Next() {
		m := &Message{}
		var isSummary int
		if err := rows.Scan(
			&m.ID, &m.SessionID, &m.Role, &m.Finish, &isSummary, &m.Agent, &m.AgentID,
			&m.TokensInput, &m.TokensOutput, &m.TokensReasoning, &m.CacheReadTokens, &m.CacheCreationTokens, &m.ModelID, &m.ProviderID, &m.Cost, &m.DurationMs, &m.TtftMs, &m.InterTokenLatencyMs, &m.WorkingDirectory, &m.CreatedAt,
		); err != nil {
			return nil, fmt.Errorf("session/sqlite: get messages scan: %w", err)
		}
		m.IsSummary = isSummary != 0
		out = append(out, m)
	}
	return out, rows.Err()
}

// queryPartsForMessages loads parts for a batch of message IDs using the given db handle.
func queryPartsForMessages(db dbHandle, messageIDs []string) ([]*Part, error) {
	if len(messageIDs) == 0 {
		return nil, nil
	}
	placeholders := make([]string, len(messageIDs))
	args := make([]any, len(messageIDs))
	for i, id := range messageIDs {
		placeholders[i] = "?"
		args[i] = id
	}
	query := fmt.Sprintf(
		`SELECT id, message_id, session_id, type, text, synthetic, tool_name, tool_call_id, tool_status, tool_input, tool_title, tool_output, sort_order
		 FROM parts WHERE message_id IN (%s) ORDER BY sort_order ASC`,
		strings.Join(placeholders, ","),
	)
	rows, err := db.Query(query, args...)
	if err != nil {
		return nil, fmt.Errorf("session/sqlite: get parts for messages: %w", err)
	}
	defer rows.Close()
	return scanParts(rows)
}

// ---------------------------------------------------------------------------
// ForkSession
// ---------------------------------------------------------------------------

// ForkSession creates a new independent root session by cloning the source session
// (config, agent links, messages + parts) up to and including upToMessageID.
// Sub-agent messages already live in their own child sessions (ParentID != ""),
// so the parent session only contains main conversation messages — no explicit
// filtering is needed here.
// The forked session has ParentID="" so it never interferes with sub-agent busy/idle state.

// batchCloneMessages inserts cloned messages and their parts into the transaction.
func batchCloneMessages(tx *sql.Tx, newSessionID string, messages []*Message, partsByMsg map[string][]*Part) error {
	for _, m := range messages {
		newMsgID := uuid.New().String()
		if _, err := tx.Exec(
			`INSERT INTO messages (id, session_id, role, finish, is_summary, agent, agent_id, tokens_input, tokens_output, tokens_reasoning, cache_read_tokens, cache_creation_tokens, model_id, provider_id, cost, duration_ms, ttft_ms, inter_token_latency_ms, working_directory, created_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			newMsgID, newSessionID, m.Role, m.Finish, boolToInt(m.IsSummary), m.Agent, m.AgentID,
			m.TokensInput, m.TokensOutput, m.TokensReasoning,
			m.CacheReadTokens, m.CacheCreationTokens,
			m.ModelID, m.ProviderID, m.Cost, m.DurationMs, m.TtftMs, m.InterTokenLatencyMs, m.WorkingDirectory, m.CreatedAt,
		); err != nil {
			return fmt.Errorf("insert message: %w", err)
		}

		for _, p := range partsByMsg[m.ID] {
			newPartID := uuid.New().String()
			if _, err := tx.Exec(
				`INSERT INTO parts (id, message_id, session_id, type, text, synthetic, tool_name, tool_call_id, tool_status, tool_input, tool_title, tool_output, sort_order)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				newPartID, newMsgID, newSessionID,
				p.Type, p.Text, boolToInt(p.Synthetic),
				p.ToolName, p.ToolCallID, p.ToolStatus, p.ToolInput, p.ToolTitle, p.ToolOutput,
				p.SortOrder,
			); err != nil {
				return fmt.Errorf("insert part: %w", err)
			}
		}
	}
	return nil
}

// copyAgentLinks reads session_agents from the source session (inside the tx)
// and inserts them for the new session.
func copyAgentLinks(tx *sql.Tx, sourceSessionID, newSessionID string) error {
	rows, err := tx.Query(
		`SELECT agent_id, role, joined_at FROM session_agents WHERE session_id = ?`, sourceSessionID,
	)
	if err != nil {
		return fmt.Errorf("query agents: %w", err)
	}
	type link struct {
		agentID  string
		role     string
		joinedAt time.Time
	}
	var links []link
	for rows.Next() {
		var l link
		if err := rows.Scan(&l.agentID, &l.role, &l.joinedAt); err != nil {
			rows.Close()
			return fmt.Errorf("scan agent: %w", err)
		}
		links = append(links, l)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return fmt.Errorf("agents iter: %w", err)
	}
	for _, l := range links {
		if err := linkAgent(tx, newSessionID, l.agentID, l.role, l.joinedAt, onConflictIgnore); err != nil {
			return fmt.Errorf("insert agent: %w", err)
		}
	}
	return nil
}

func (s *sqliteStore) ForkSession(sourceSessionID, upToMessageID string) (*Session, error) {
	// Atomic transaction — reads AND writes happen inside the same tx to
	// guarantee a consistent snapshot (no new messages/parts can sneak in).
	tx, err := s.db.Begin()
	if err != nil {
		return nil, fmt.Errorf("session/sqlite: fork: begin tx: %w", err)
	}
	defer tx.Rollback() //nolint:errcheck

	// 1. Load source session (inside tx)
	source, err := querySession(tx, sourceSessionID)
	if err != nil {
		return nil, fmt.Errorf("session/sqlite: fork: source not found: %w", err)
	}

	// 2. Load messages up to cutoff (inside tx). Sub-agents write to their
	// own child sessions, so the parent only has main conversation messages.
	allMessages, err := queryMessages(tx, sourceSessionID)
	if err != nil {
		return nil, fmt.Errorf("session/sqlite: fork: %w", err)
	}
	var toClone []*Message
	for _, m := range allMessages {
		toClone = append(toClone, m)
		if m.ID == upToMessageID {
			break
		}
	}
	if len(toClone) == 0 || toClone[len(toClone)-1].ID != upToMessageID {
		return nil, fmt.Errorf("session/sqlite: fork: message %q not found in session %q", upToMessageID, sourceSessionID)
	}

	// 3. Batch-load parts for those messages (inside tx)
	msgIDs := make([]string, len(toClone))
	for i, m := range toClone {
		msgIDs[i] = m.ID
	}
	allParts, err := queryPartsForMessages(tx, msgIDs)
	if err != nil {
		return nil, fmt.Errorf("session/sqlite: fork: load parts: %w", err)
	}
	partsByMsg := make(map[string][]*Part, len(toClone))
	for _, p := range allParts {
		partsByMsg[p.MessageID] = append(partsByMsg[p.MessageID], p)
	}

	// 4. Build new session (root — ParentID="")
	now := time.Now().UTC()
	newSessionID := uuid.New().String()
	newSessionTitle := "Sessão derivada: " + source.Title
	if strings.HasPrefix(source.Title, "Sessão derivada: ") {
		newSessionTitle = source.Title
	}
	newSession := &Session{
		ID:            newSessionID,
		Title:         newSessionTitle,
		ParentID:      "",
		ForkSourceID:  sourceSessionID,
		ForkMessageID: upToMessageID,
		ProviderID:    source.ProviderID,
		ModelID:       source.ModelID,
		Variant:       source.Variant,
		AgentConfig:   source.AgentConfig,
		CreatedAt:     now,
		UpdatedAt:     now,
	}

	// 5. Write — insert forked session
	if err := insertSession(tx, newSession); err != nil {
		return nil, fmt.Errorf("session/sqlite: fork: %w", err)
	}

	// Copy session_agents pivot
	if err := copyAgentLinks(tx, sourceSessionID, newSession.ID); err != nil {
		return nil, fmt.Errorf("session/sqlite: fork: %w", err)
	}

	// Clone messages and their parts
	if err := batchCloneMessages(tx, newSession.ID, toClone, partsByMsg); err != nil {
		return nil, fmt.Errorf("session/sqlite: fork: %w", err)
	}

	if err := tx.Commit(); err != nil {
		return nil, fmt.Errorf("session/sqlite: fork: commit: %w", err)
	}

	return newSession, nil
}

// ---------------------------------------------------------------------------
// Learned Preferences
// ---------------------------------------------------------------------------

// SavePreference inserts or updates a learned preference (upsert on key).
func (s *sqliteStore) SavePreference(p *LearnedPreference) error {
	_, err := s.db.Exec(
		`INSERT INTO learned_preferences (id, key, value, category, confidence, source, evidence, session_id, dismissed, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		 ON CONFLICT(key) DO UPDATE SET
		   value = excluded.value,
		   confidence = excluded.confidence,
		   evidence = excluded.evidence,
		   updated_at = excluded.updated_at`,
		p.ID, p.Key, p.Value, p.Category, p.Confidence, p.Source,
		p.Evidence, p.SessionID, boolToInt(p.Dismissed), p.CreatedAt, p.UpdatedAt,
	)
	if err != nil {
		return fmt.Errorf("session/sqlite: save preference: %w", err)
	}
	return nil
}

// ListPreferences returns all non-dismissed preferences ordered by confidence desc.
func (s *sqliteStore) ListPreferences() ([]*LearnedPreference, error) {
	rows, err := s.db.Query(
		`SELECT id, key, value, category, confidence, source, evidence, session_id, dismissed, created_at, updated_at
		 FROM learned_preferences WHERE dismissed = 0 ORDER BY confidence DESC`)
	if err != nil {
		return nil, fmt.Errorf("session/sqlite: list preferences: %w", err)
	}
	defer rows.Close()

	var prefs []*LearnedPreference
	for rows.Next() {
		p := &LearnedPreference{}
		var dismissed int
		if err := rows.Scan(&p.ID, &p.Key, &p.Value, &p.Category, &p.Confidence,
			&p.Source, &p.Evidence, &p.SessionID, &dismissed, &p.CreatedAt, &p.UpdatedAt); err != nil {
			return nil, fmt.Errorf("session/sqlite: scan preference: %w", err)
		}
		p.Dismissed = dismissed != 0
		prefs = append(prefs, p)
	}
	return prefs, rows.Err()
}

// DismissPreference marks a preference as dismissed (user rejected it).
func (s *sqliteStore) DismissPreference(id string) error {
	_, err := s.db.Exec(`UPDATE learned_preferences SET dismissed = 1, updated_at = ? WHERE id = ?`,
		time.Now().UTC(), id)
	if err != nil {
		return fmt.Errorf("session/sqlite: dismiss preference: %w", err)
	}
	return nil
}

// FindPreferenceByKey returns a preference by its key, or nil if not found.
func (s *sqliteStore) FindPreferenceByKey(key string) (*LearnedPreference, error) {
	row := s.db.QueryRow(
		`SELECT id, key, value, category, confidence, source, evidence, session_id, dismissed, created_at, updated_at
		 FROM learned_preferences WHERE key = ? AND dismissed = 0`, key)

	p := &LearnedPreference{}
	var dismissed int
	if err := row.Scan(&p.ID, &p.Key, &p.Value, &p.Category, &p.Confidence,
		&p.Source, &p.Evidence, &p.SessionID, &dismissed, &p.CreatedAt, &p.UpdatedAt); err != nil {
		if err == sql.ErrNoRows {
			return nil, nil
		}
		return nil, fmt.Errorf("session/sqlite: find preference: %w", err)
	}
	p.Dismissed = dismissed != 0
	return p, nil
}

package backup

import (
	"context"
	"database/sql"
	"fmt"
	"log/slog"
	"path/filepath"
	"strings"
)

// SQLiteStore implements DataExporter and DataMerger backed by a *sql.DB.
// It encapsulates all direct SQL operations needed for backup/restore,
// keeping the Service free of database coupling.
type SQLiteStore struct {
	db *sql.DB
}

// NewSQLiteStore creates a store from a raw *sql.DB handle.
func NewSQLiteStore(db *sql.DB) *SQLiteStore {
	return &SQLiteStore{db: db}
}

// ─── DataExporter ──────────────────────────────────────────────────────────

// ExportDB creates a clean, compacted copy of the database using VACUUM INTO.
func (s *SQLiteStore) ExportDB(_ context.Context, destPath string) error {
	if err := validateDBPath(destPath); err != nil {
		return fmt.Errorf("backup/store: %w", err)
	}
	return execVacuumInto(s.db, destPath)
}

// CollectStats queries aggregate counts from the local database.
func (s *SQLiteStore) CollectStats(_ context.Context) (*ManifestStats, error) {
	stats := &ManifestStats{}

	if err := s.db.QueryRow("SELECT COUNT(*) FROM sessions").Scan(&stats.Sessions); err != nil {
		return nil, fmt.Errorf("backup/store: count sessions: %w", err)
	}
	if err := s.db.QueryRow("SELECT COUNT(*) FROM messages").Scan(&stats.Messages); err != nil {
		return nil, fmt.Errorf("backup/store: count messages: %w", err)
	}
	if err := s.db.QueryRow("SELECT COUNT(*) FROM agents").Scan(&stats.Agents); err != nil {
		return nil, fmt.Errorf("backup/store: count agents: %w", err)
	}
	if err := s.db.QueryRow("SELECT COUNT(*) FROM memories").Scan(&stats.Memories); err != nil {
		return nil, fmt.Errorf("backup/store: count memories: %w", err)
	}

	return stats, nil
}

// HasData returns true if the database contains at least one session.
func (s *SQLiteStore) HasData() bool {
	var count int
	err := s.db.QueryRow("SELECT COUNT(*) FROM sessions LIMIT 1").Scan(&count)
	return err == nil && count > 0
}

// ─── DataMerger ────────────────────────────────────────────────────────────

// MergeFrom attaches a backup database and inserts non-existing records.
// Uses INSERT OR IGNORE — existing local records are never overwritten.
// All inserts run inside a single transaction for atomicity.
func (s *SQLiteStore) MergeFrom(_ context.Context, backupDBPath string, categories map[Category]bool) error {
	if err := validateDBPath(backupDBPath); err != nil {
		return fmt.Errorf("backup/store: %w", err)
	}
	if err := execAttachDB(s.db, backupDBPath); err != nil {
		return fmt.Errorf("backup/store: attach %s: %w", backupDBPath, err)
	}
	defer func() {
		if _, err := s.db.Exec("DETACH DATABASE backup"); err != nil {
			slog.Warn("backup/store: detach failed", "err", err)
		}
	}()

	tx, err := s.db.Begin()
	if err != nil {
		return fmt.Errorf("backup/store: begin tx: %w", err)
	}
	defer func() {
		if err != nil {
			_ = tx.Rollback()
		}
	}()

	if err = s.mergeCategoriesTx(tx, categories); err != nil {
		return err
	}

	if err = tx.Commit(); err != nil {
		return fmt.Errorf("backup/store: commit tx: %w", err)
	}
	return nil
}

// mergeCategoriesTx dispatches merge operations for each selected category.
func (s *SQLiteStore) mergeCategoriesTx(tx *sql.Tx, categories map[Category]bool) error {
	type categoryMerge struct {
		cat   Category
		merge func(*sql.Tx) error
	}
	steps := []categoryMerge{
		{CategoryAgents, s.mergeAgentsTx},
		{CategorySessions, s.mergeSessionsTx},
		{CategoryMemories, s.mergeMemoriesTx},
	}
	for _, step := range steps {
		if categories[step.cat] {
			if err := step.merge(tx); err != nil {
				return err
			}
		}
	}
	return nil
}

func (s *SQLiteStore) mergeAgentsTx(tx *sql.Tx) error {
	_, err := tx.Exec(`
		INSERT OR IGNORE INTO agents
			(id, name, role, emoji, avatar, tone, behavior, skill_slugs,
			 memory_policy, metadata, archived, created_at, updated_at, last_interaction)
		SELECT
			id, name, role, emoji, avatar, tone, behavior, skill_slugs,
			memory_policy, metadata, archived, created_at, updated_at, last_interaction
		FROM backup.agents
	`)
	if err != nil {
		return fmt.Errorf("backup/store: merge agents: %w", err)
	}
	slog.Info("backup/store: merged agents")
	return nil
}

func (s *SQLiteStore) mergeSessionsTx(tx *sql.Tx) error {
	queries := []struct {
		label string
		sql   string
	}{
		{"sessions", `
			INSERT OR IGNORE INTO sessions
				(id, title, parent_id, fork_source_id, fork_message_id,
				 provider_id, model_id, variant, agent_config, tool_call_id,
				 created_at, updated_at)
			SELECT
				id, title, parent_id, fork_source_id, fork_message_id,
				provider_id, model_id, variant, agent_config, tool_call_id,
				created_at, updated_at
			FROM backup.sessions
		`},
		{"messages", `
			INSERT OR IGNORE INTO messages
				(id, session_id, role, finish, is_summary, agent, agent_id,
				 tokens_input, tokens_output, tokens_reasoning,
				 cache_read_tokens, cache_creation_tokens,
				 model_id, provider_id, cost, duration_ms,
				 ttft_ms, inter_token_latency_ms, working_directory, created_at)
			SELECT
				id, session_id, role, finish, is_summary, agent, agent_id,
				tokens_input, tokens_output, tokens_reasoning,
				cache_read_tokens, cache_creation_tokens,
				model_id, provider_id, cost, duration_ms,
				ttft_ms, inter_token_latency_ms, working_directory, created_at
			FROM backup.messages
			WHERE session_id IN (SELECT id FROM sessions)
		`},
		{"parts", `
			INSERT OR IGNORE INTO parts
				(id, message_id, session_id, type, text, synthetic,
				 tool_name, tool_call_id, tool_status, tool_input,
				 tool_title, tool_output, sort_order)
			SELECT
				id, message_id, session_id, type, text, synthetic,
				tool_name, tool_call_id, tool_status, tool_input,
				tool_title, tool_output, sort_order
			FROM backup.parts
			WHERE session_id IN (SELECT id FROM sessions)
		`},
		{"todos", `
			INSERT OR IGNORE INTO todos
				(id, session_id, content, status, priority, created_at)
			SELECT
				id, session_id, content, status, priority, created_at
			FROM backup.todos
			WHERE session_id IN (SELECT id FROM sessions)
		`},
		{"session_agents", `
			INSERT OR IGNORE INTO session_agents
				(session_id, agent_id, role, joined_at)
			SELECT
				session_id, agent_id, role, joined_at
			FROM backup.session_agents
			WHERE session_id IN (SELECT id FROM sessions)
		`},
	}

	for _, q := range queries {
		if _, err := tx.Exec(q.sql); err != nil {
			return fmt.Errorf("backup/store: merge %s: %w", q.label, err)
		}
	}

	slog.Info("backup/store: merged sessions, messages, parts, todos, session_agents")
	return nil
}

func (s *SQLiteStore) mergeMemoriesTx(tx *sql.Tx) error {
	_, err := tx.Exec(`
		INSERT OR IGNORE INTO memories
			(id, type, content, tags, session_id, created_at)
		SELECT
			id, type, content, tags, session_id, created_at
		FROM backup.memories
	`)
	if err != nil {
		return fmt.Errorf("backup/store: merge memories: %w", err)
	}
	slog.Info("backup/store: merged memories")
	return nil
}

// ─── Stats from backup file (standalone, read-only) ────────────────────────

// CollectStatsFromFile opens a backup shadow.db and reads aggregate counts.
// Used during backup creation to populate the manifest.
func CollectStatsFromFile(dbPath string) (*ManifestStats, error) {
	dsn := dbPath + "?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&mode=ro"
	db, err := sql.Open("sqlite", dsn)
	if err != nil {
		return nil, fmt.Errorf("backup/store: open %s: %w", dbPath, err)
	}
	defer func() { _ = db.Close() }()

	stats := &ManifestStats{}
	_ = db.QueryRow("SELECT COUNT(*) FROM sessions").Scan(&stats.Sessions)
	_ = db.QueryRow("SELECT COUNT(*) FROM messages").Scan(&stats.Messages)
	_ = db.QueryRow("SELECT COUNT(*) FROM agents").Scan(&stats.Agents)
	_ = db.QueryRow("SELECT COUNT(*) FROM memories").Scan(&stats.Memories)

	return stats, nil
}

// validateDBPath ensures a database path is safe for use in SQLite
// statements that don't support parameterized queries (VACUUM INTO, ATTACH).
// Rejects paths containing SQL injection characters.
func validateDBPath(p string) error {
	cleaned := filepath.Clean(p)
	if cleaned != p {
		return fmt.Errorf("unsafe path: %q does not match cleaned form", p)
	}
	if strings.ContainsAny(p, "';\"") {
		return fmt.Errorf("unsafe path: %q contains SQL metacharacters", p)
	}
	return nil
}

// execVacuumInto runs VACUUM INTO on a pre-validated path.
// SQLite does not support parameterized queries for VACUUM INTO;
// callers MUST validate the path with validateDBPath before calling.
func execVacuumInto(db *sql.DB, safePath string) error {
	stmt := "VACUUM INTO '" + safePath + "'" //nolint:gosec // safePath validated by caller via validateDBPath
	if _, err := db.Exec(stmt); err != nil {
		return fmt.Errorf("backup/store: vacuum into %s: %w", safePath, err)
	}
	return nil
}

// execAttachDB runs ATTACH DATABASE on a pre-validated path.
// SQLite does not support parameterized queries for ATTACH;
// callers MUST validate the path with validateDBPath before calling.
func execAttachDB(db *sql.DB, safePath string) error {
	stmt := "ATTACH DATABASE '" + safePath + "' AS backup" //nolint:gosec // safePath validated by caller via validateDBPath
	_, err := db.Exec(stmt)
	return err
}

package cronjob

import (
	"database/sql"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
)

// Store handles persistence for cronjobs and their execution history.
type Store struct {
	db *sql.DB
}

// NewStore creates a Store and ensures the required tables exist.
// Returns an error if migration fails (e.g. disk full, corrupt schema).
func NewStore(db *sql.DB) (*Store, error) {
	s := &Store{db: db}
	if err := s.migrate(); err != nil {
		return nil, fmt.Errorf("cronjob store migration: %w", err)
	}
	return s, nil
}

func (s *Store) migrate() error {
	// Enable FK enforcement so ON DELETE CASCADE works.
	if _, err := s.db.Exec("PRAGMA foreign_keys = ON"); err != nil {
		return fmt.Errorf("cronjob store: enable foreign_keys: %w", err)
	}

	const ddl = `
		CREATE TABLE IF NOT EXISTS cronjobs (
			id              TEXT PRIMARY KEY,
			name            TEXT NOT NULL,
			agent_id        TEXT NOT NULL,
			prompt          TEXT NOT NULL,
			schedule        TEXT NOT NULL,
			timezone        TEXT NOT NULL DEFAULT 'America/Sao_Paulo',
			enabled         INTEGER NOT NULL DEFAULT 1,
			model           TEXT DEFAULT '',
			max_duration_s  INTEGER DEFAULT 600,
			created_at      DATETIME NOT NULL,
			updated_at      DATETIME NOT NULL
		);
		CREATE TABLE IF NOT EXISTS cronjob_runs (
			id              TEXT PRIMARY KEY,
			cronjob_id      TEXT NOT NULL REFERENCES cronjobs(id) ON DELETE CASCADE,
			session_id      TEXT DEFAULT '',
			status          TEXT NOT NULL,
			skip_reason     TEXT DEFAULT '',
			result_summary  TEXT DEFAULT '',
			tokens_input    INTEGER DEFAULT 0,
			tokens_output   INTEGER DEFAULT 0,
			duration_ms     INTEGER DEFAULT 0,
			started_at      DATETIME NOT NULL,
			finished_at     DATETIME
		);
		CREATE INDEX IF NOT EXISTS idx_cronjob_runs_cronjob ON cronjob_runs(cronjob_id);
		CREATE INDEX IF NOT EXISTS idx_cronjob_runs_started ON cronjob_runs(started_at);
	`
	_, err := s.db.Exec(ddl)
	return err
}

// Create persists a new cronjob. ID and timestamps are set automatically.
func (s *Store) Create(c *Cronjob) error {
	if c.ID == "" {
		c.ID = uuid.New().String()
	}
	now := time.Now().UTC()
	c.CreatedAt = now
	c.UpdatedAt = now

	_, err := s.db.Exec(`
		INSERT INTO cronjobs (id, name, agent_id, prompt, schedule, timezone, enabled, model, max_duration_s, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		c.ID, c.Name, c.AgentID, c.Prompt, c.Schedule, c.Timezone,
		c.Enabled, c.Model, c.MaxDurationS, c.CreatedAt, c.UpdatedAt,
	)
	return err
}

// Get returns a single cronjob by ID.
func (s *Store) Get(id string) (*Cronjob, error) {
	row := s.db.QueryRow(`SELECT id, name, agent_id, prompt, schedule, timezone, enabled, model, max_duration_s, created_at, updated_at FROM cronjobs WHERE id = ?`, id)
	return scanCronjob(row)
}

// List returns all cronjobs ordered by creation date (newest first).
func (s *Store) List() ([]*Cronjob, error) {
	rows, err := s.db.Query(`SELECT id, name, agent_id, prompt, schedule, timezone, enabled, model, max_duration_s, created_at, updated_at FROM cronjobs ORDER BY created_at DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close() //nolint:errcheck // rows.Close error is non-actionable on read path

	var result []*Cronjob
	for rows.Next() {
		c, err := scanCronjobRows(rows)
		if err != nil {
			return nil, err
		}
		result = append(result, c)
	}
	return result, rows.Err()
}

// allowedColumns is the set of columns that can be updated via Store.Update.
// Prevents SQL injection via dynamic column names.
var allowedColumns = map[string]bool{
	"name": true, "agent_id": true, "prompt": true,
	"schedule": true, "timezone": true, "enabled": true,
	"model": true, "max_duration_s": true, "updated_at": true,
}

// Update applies partial updates to a cronjob. Only allowed column names are accepted.
func (s *Store) Update(id string, updates map[string]interface{}) error {
	if updates == nil {
		return errors.New("cronjob update: nil updates map")
	}
	updates["updated_at"] = time.Now().UTC()

	query := "UPDATE cronjobs SET "
	args := make([]interface{}, 0, len(updates)+1)
	first := true
	for col, val := range updates {
		if !allowedColumns[col] {
			return fmt.Errorf("cronjob update: invalid column %q", col)
		}
		if !first {
			query += ", "
		}
		query += col + " = ?" //nolint:gosec,perfsprint // col is validated against allowedColumns whitelist
		args = append(args, val)
		first = false
	}
	query += " WHERE id = ?"
	args = append(args, id)

	res, err := s.db.Exec(query, args...)
	if err != nil {
		return err
	}
	n, _ := res.RowsAffected()
	if n == 0 {
		return fmt.Errorf("cronjob not found: %s", id)
	}
	return nil
}

// Delete removes a cronjob and its runs (CASCADE).
func (s *Store) Delete(id string) error {
	_, err := s.db.Exec(`DELETE FROM cronjobs WHERE id = ?`, id)
	return err
}

// CreateRun persists a new execution record.
func (s *Store) CreateRun(r *Run) error {
	if r.ID == "" {
		r.ID = uuid.New().String()
	}
	_, err := s.db.Exec(`
		INSERT INTO cronjob_runs (id, cronjob_id, session_id, status, skip_reason, result_summary, tokens_input, tokens_output, duration_ms, started_at, finished_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		r.ID, r.CronjobID, r.SessionID, r.Status, r.SkipReason, r.ResultSummary,
		r.TokensInput, r.TokensOutput, r.DurationMs, r.StartedAt, r.FinishedAt,
	)
	return err
}

// UpdateRun updates an existing run record (typically when execution finishes).
func (s *Store) UpdateRun(r *Run) error {
	_, err := s.db.Exec(`
		UPDATE cronjob_runs SET session_id = ?, status = ?, skip_reason = ?, result_summary = ?,
		tokens_input = ?, tokens_output = ?, duration_ms = ?, finished_at = ?
		WHERE id = ?`,
		r.SessionID, r.Status, r.SkipReason, r.ResultSummary,
		r.TokensInput, r.TokensOutput, r.DurationMs, r.FinishedAt,
		r.ID,
	)
	return err
}

// ListRuns returns execution history for a cronjob (newest first).
func (s *Store) ListRuns(cronjobID string, limit int) ([]*Run, error) {
	if limit <= 0 {
		limit = 20
	}
	rows, err := s.db.Query(`
		SELECT id, cronjob_id, session_id, status, skip_reason, result_summary,
		       tokens_input, tokens_output, duration_ms, started_at, finished_at
		FROM cronjob_runs WHERE cronjob_id = ?
		ORDER BY started_at DESC LIMIT ?`, cronjobID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close() //nolint:errcheck // rows.Close error is non-actionable on read path

	var result []*Run
	for rows.Next() {
		r, err := scanRunRows(rows)
		if err != nil {
			return nil, err
		}
		result = append(result, r)
	}
	return result, rows.Err()
}

// LastRun returns the most recent run for a cronjob, or nil if none.
func (s *Store) LastRun(cronjobID string) (*Run, error) {
	row := s.db.QueryRow(`
		SELECT id, cronjob_id, session_id, status, skip_reason, result_summary,
		       tokens_input, tokens_output, duration_ms, started_at, finished_at
		FROM cronjob_runs WHERE cronjob_id = ?
		ORDER BY started_at DESC LIMIT 1`, cronjobID)
	r, err := scanRun(row)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return r, err
}

// scanner is satisfied by both *sql.Row and *sql.Rows.
type scanner interface {
	Scan(dest ...interface{}) error
}

func scanCronjobFrom(s scanner) (*Cronjob, error) {
	c := &Cronjob{}
	err := s.Scan(&c.ID, &c.Name, &c.AgentID, &c.Prompt, &c.Schedule,
		&c.Timezone, &c.Enabled, &c.Model, &c.MaxDurationS, &c.CreatedAt, &c.UpdatedAt)
	if err != nil {
		return nil, err
	}
	return c, nil
}

func scanCronjob(row *sql.Row) (*Cronjob, error)   { return scanCronjobFrom(row) }
func scanCronjobRows(rows *sql.Rows) (*Cronjob, error) { return scanCronjobFrom(rows) }

func scanRunFrom(s scanner) (*Run, error) {
	r := &Run{}
	var finishedAt sql.NullTime
	err := s.Scan(&r.ID, &r.CronjobID, &r.SessionID, &r.Status, &r.SkipReason,
		&r.ResultSummary, &r.TokensInput, &r.TokensOutput, &r.DurationMs,
		&r.StartedAt, &finishedAt)
	if err != nil {
		return nil, err
	}
	if finishedAt.Valid {
		r.FinishedAt = &finishedAt.Time
	}
	return r, nil
}

func scanRun(row *sql.Row) (*Run, error)   { return scanRunFrom(row) }
func scanRunRows(rows *sql.Rows) (*Run, error) { return scanRunFrom(rows) }

package workflow

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"time"

	_ "modernc.org/sqlite" // pure-Go SQLite driver
)

type sqliteStore struct {
	db *sql.DB
}

// NewSQLiteStore opens (or creates) the workflow.db database.
func NewSQLiteStore(dbPath string) (Store, error) {
	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		return nil, fmt.Errorf("workflow/sqlite: open: %w", err)
	}
	db.SetMaxOpenConns(1)

	// SQLite pragmas
	for _, pragma := range []string{
		"PRAGMA journal_mode=WAL",
		"PRAGMA foreign_keys=ON",
		"PRAGMA busy_timeout=5000",
	} {
		if _, err := db.Exec(pragma); err != nil {
			db.Close()
			return nil, fmt.Errorf("workflow/sqlite: pragma %q: %w", pragma, err)
		}
	}

	if err := migrate(db); err != nil {
		db.Close()
		return nil, fmt.Errorf("workflow/sqlite: migrate: %w", err)
	}

	return &sqliteStore{db: db}, nil
}

func (s *sqliteStore) Close() error { return s.db.Close() }

// ─── Schema migration ───────────────────────────────────────────────

func migrate(db *sql.DB) error {
	ddl := `
CREATE TABLE IF NOT EXISTS workflow_definitions (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    steps_json  TEXT NOT NULL,
    created_at  DATETIME NOT NULL DEFAULT (datetime('now')),
    updated_at  DATETIME NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS workflow_runs (
    id                  TEXT PRIMARY KEY,
    workflow_id         TEXT NOT NULL,
    workflow_name       TEXT NOT NULL,
    status              TEXT NOT NULL DEFAULT 'running',
    task                TEXT NOT NULL,
    directory           TEXT NOT NULL DEFAULT '',
    current_step_index  INTEGER NOT NULL DEFAULT 0,
    total_iterations    INTEGER NOT NULL DEFAULT 0,
    started_at          DATETIME NOT NULL DEFAULT (datetime('now')),
    finished_at         DATETIME,
    error               TEXT
);

CREATE TABLE IF NOT EXISTS workflow_step_runs (
    id              TEXT PRIMARY KEY,
    run_id          TEXT NOT NULL REFERENCES workflow_runs(id) ON DELETE CASCADE,
    step_index      INTEGER NOT NULL,
    step_id         TEXT NOT NULL,
    session_id      TEXT,
    agent_id        TEXT,
    status          TEXT NOT NULL DEFAULT 'pending',
    iteration       INTEGER NOT NULL DEFAULT 0,
    output          TEXT NOT NULL DEFAULT '',
    output_history  TEXT NOT NULL DEFAULT '[]',
    error           TEXT,
    sent_back_by    TEXT,
    events          TEXT NOT NULL DEFAULT '[]',
    started_at      DATETIME,
    finished_at     DATETIME,
    UNIQUE(run_id, step_index)
);

CREATE INDEX IF NOT EXISTS idx_workflow_runs_workflow ON workflow_runs(workflow_id);
CREATE INDEX IF NOT EXISTS idx_workflow_runs_status ON workflow_runs(status);
CREATE INDEX IF NOT EXISTS idx_step_runs_run ON workflow_step_runs(run_id);
CREATE INDEX IF NOT EXISTS idx_step_runs_session ON workflow_step_runs(session_id);
`
	if _, err := db.Exec(ddl); err != nil {
		return err
	}

	// ── Migration: add directory column (idempotent) ──
	// ALTER TABLE ... ADD COLUMN is a no-op error when the column already exists.
	_, err := db.Exec(`ALTER TABLE workflow_runs ADD COLUMN directory TEXT NOT NULL DEFAULT ''`)
	if err != nil && !isAlreadyExistsError(err) {
		return fmt.Errorf("migrate directory column: %w", err)
	}

	return nil
}

// isAlreadyExistsError checks if a SQLite error is a "duplicate column" error.
func isAlreadyExistsError(err error) bool {
	return err != nil && (
		// modernc/sqlite error message for duplicate column
		contains(err.Error(), "duplicate column") ||
		contains(err.Error(), "already exists"))
}

func contains(s, substr string) bool {
	return len(s) >= len(substr) && searchString(s, substr)
}

func searchString(s, substr string) bool {
	for i := 0; i <= len(s)-len(substr); i++ {
		if s[i:i+len(substr)] == substr {
			return true
		}
	}
	return false
}

// ─── Definitions ─────────────────────────────────────────────────────

func (s *sqliteStore) CreateDefinition(_ context.Context, def *WorkflowDefinition) error {
	stepsJSON, err := def.MarshalSteps()
	if err != nil {
		return fmt.Errorf("marshal steps: %w", err)
	}
	now := time.Now().UTC()
	if def.CreatedAt.IsZero() {
		def.CreatedAt = now
	}
	if def.UpdatedAt.IsZero() {
		def.UpdatedAt = now
	}
	_, err = s.db.Exec(
		`INSERT INTO workflow_definitions (id, name, description, steps_json, created_at, updated_at)
		 VALUES (?, ?, ?, ?, ?, ?)`,
		def.ID, def.Name, def.Description, stepsJSON, def.CreatedAt, def.UpdatedAt,
	)
	return err
}

func (s *sqliteStore) GetDefinition(_ context.Context, id string) (*WorkflowDefinition, error) {
	var d WorkflowDefinition
	var stepsJSON string
	err := s.db.QueryRow(
		`SELECT id, name, description, steps_json, created_at, updated_at
		 FROM workflow_definitions WHERE id = ?`, id,
	).Scan(&d.ID, &d.Name, &d.Description, &stepsJSON, &d.CreatedAt, &d.UpdatedAt)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if err := d.UnmarshalSteps(stepsJSON); err != nil {
		return nil, fmt.Errorf("unmarshal steps: %w", err)
	}
	return &d, nil
}

func (s *sqliteStore) ListDefinitions(_ context.Context) ([]*WorkflowDefinition, error) {
	rows, err := s.db.Query(
		`SELECT id, name, description, steps_json, created_at, updated_at
		 FROM workflow_definitions ORDER BY updated_at DESC`,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var defs []*WorkflowDefinition
	for rows.Next() {
		var d WorkflowDefinition
		var stepsJSON string
		if err := rows.Scan(&d.ID, &d.Name, &d.Description, &stepsJSON, &d.CreatedAt, &d.UpdatedAt); err != nil {
			return nil, err
		}
		if err := d.UnmarshalSteps(stepsJSON); err != nil {
			return nil, fmt.Errorf("unmarshal steps: %w", err)
		}
		defs = append(defs, &d)
	}
	return defs, rows.Err()
}

func (s *sqliteStore) UpdateDefinition(_ context.Context, id string, updates *UpdateWorkflowRequest) error {
	now := time.Now().UTC()

	if updates.Name != nil {
		if _, err := s.db.Exec(`UPDATE workflow_definitions SET name = ?, updated_at = ? WHERE id = ?`,
			*updates.Name, now, id); err != nil {
			return err
		}
	}
	if updates.Description != nil {
		if _, err := s.db.Exec(`UPDATE workflow_definitions SET description = ?, updated_at = ? WHERE id = ?`,
			*updates.Description, now, id); err != nil {
			return err
		}
	}
	if updates.Steps != nil {
		b, err := json.Marshal(*updates.Steps)
		if err != nil {
			return fmt.Errorf("marshal steps: %w", err)
		}
		if _, err := s.db.Exec(`UPDATE workflow_definitions SET steps_json = ?, updated_at = ? WHERE id = ?`,
			string(b), now, id); err != nil {
			return err
		}
	}
	return nil
}

func (s *sqliteStore) DeleteDefinition(_ context.Context, id string) error {
	// Also delete associated runs (cascade doesn't work cross-table for runs→steps,
	// but workflow_step_runs has ON DELETE CASCADE from workflow_runs).
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback() //nolint:errcheck // rollback after commit is no-op

	if _, err := tx.Exec(`DELETE FROM workflow_step_runs WHERE run_id IN
		(SELECT id FROM workflow_runs WHERE workflow_id = ?)`, id); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM workflow_runs WHERE workflow_id = ?`, id); err != nil {
		return err
	}
	if _, err := tx.Exec(`DELETE FROM workflow_definitions WHERE id = ?`, id); err != nil {
		return err
	}
	return tx.Commit()
}

// ─── Runs ────────────────────────────────────────────────────────────

func (s *sqliteStore) CreateRun(_ context.Context, run *WorkflowRun, steps []StepRun) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback() //nolint:errcheck // rollback after commit is no-op

	now := time.Now().UTC()
	if run.StartedAt.IsZero() {
		run.StartedAt = now
	}

	_, err = tx.Exec(
		`INSERT INTO workflow_runs (id, workflow_id, workflow_name, status, task, directory, current_step_index, total_iterations, started_at)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		run.ID, run.WorkflowID, run.WorkflowName, run.Status, run.Task, run.Directory,
		run.CurrentStepIndex, run.TotalIterations, run.StartedAt,
	)
	if err != nil {
		return err
	}

	for _, step := range steps {
		eventsJSON, _ := json.Marshal(step.Events)
		historyJSON, _ := json.Marshal(step.OutputHistory)
		_, err = tx.Exec(
			`INSERT INTO workflow_step_runs (id, run_id, step_index, step_id, status, iteration, output, output_history, events)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			step.ID, run.ID, step.StepIndex, step.StepID, step.Status,
			step.Iteration, step.Output, string(historyJSON), string(eventsJSON),
		)
		if err != nil {
			return err
		}
	}

	return tx.Commit()
}

func (s *sqliteStore) GetRun(_ context.Context, id string) (*WorkflowRunWithSteps, error) {
	var r WorkflowRun
	var finishedAt sql.NullTime
	var errorMsg sql.NullString

	err := s.db.QueryRow(
		`SELECT id, workflow_id, workflow_name, status, task, directory, current_step_index,
		        total_iterations, started_at, finished_at, error
		 FROM workflow_runs WHERE id = ?`, id,
	).Scan(&r.ID, &r.WorkflowID, &r.WorkflowName, &r.Status, &r.Task, &r.Directory,
		&r.CurrentStepIndex, &r.TotalIterations, &r.StartedAt, &finishedAt, &errorMsg)
	if err == sql.ErrNoRows {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if finishedAt.Valid {
		r.FinishedAt = &finishedAt.Time
	}
	if errorMsg.Valid {
		r.Error = errorMsg.String
	}

	// Load step runs
	rows, err := s.db.Query(
		`SELECT id, run_id, step_index, step_id, session_id, agent_id, status,
		        iteration, output, output_history, error, sent_back_by, events,
		        started_at, finished_at
		 FROM workflow_step_runs WHERE run_id = ? ORDER BY step_index`, id,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	result := &WorkflowRunWithSteps{WorkflowRun: r}
	for rows.Next() {
		step, err := scanStepRun(rows)
		if err != nil {
			return nil, err
		}
		result.Steps = append(result.Steps, *step)
	}
	return result, rows.Err()
}

func scanStepRun(rows *sql.Rows) (*StepRun, error) {
	var sr StepRun
	var sessionID, agentID, errorMsg, sentBackByJSON sql.NullString
	var eventsJSON, historyJSON string
	var startedAt, finishedAt sql.NullTime

	err := rows.Scan(
		&sr.ID, &sr.RunID, &sr.StepIndex, &sr.StepID,
		&sessionID, &agentID, &sr.Status, &sr.Iteration,
		&sr.Output, &historyJSON, &errorMsg, &sentBackByJSON,
		&eventsJSON, &startedAt, &finishedAt,
	)
	if err != nil {
		return nil, err
	}

	sr.SessionID = sessionID.String
	sr.AgentID = agentID.String
	sr.Error = errorMsg.String
	if startedAt.Valid {
		sr.StartedAt = &startedAt.Time
	}
	if finishedAt.Valid {
		sr.FinishedAt = &finishedAt.Time
	}

	// Decode JSON fields
	if eventsJSON != "" && eventsJSON != "[]" {
		json.Unmarshal([]byte(eventsJSON), &sr.Events)
	}
	if sr.Events == nil {
		sr.Events = []StepEvent{}
	}
	if historyJSON != "" && historyJSON != "[]" {
		json.Unmarshal([]byte(historyJSON), &sr.OutputHistory)
	}
	if sr.OutputHistory == nil {
		sr.OutputHistory = []OutputHistoryEntry{}
	}
	if sentBackByJSON.Valid && sentBackByJSON.String != "" {
		var sb SentBackBy
		if json.Unmarshal([]byte(sentBackByJSON.String), &sb) == nil {
			sr.SentBackBy = &sb
		}
	}

	return &sr, nil
}

func (s *sqliteStore) ListRuns(_ context.Context, workflowID string) ([]*WorkflowRun, error) {
	rows, err := s.db.Query(
		`SELECT id, workflow_id, workflow_name, status, task, directory, current_step_index,
		        total_iterations, started_at, finished_at, error
		 FROM workflow_runs WHERE workflow_id = ? ORDER BY started_at DESC`, workflowID,
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var runs []*WorkflowRun
	for rows.Next() {
		var r WorkflowRun
		var finishedAt sql.NullTime
		var errorMsg sql.NullString
		if err := rows.Scan(&r.ID, &r.WorkflowID, &r.WorkflowName, &r.Status, &r.Task, &r.Directory,
			&r.CurrentStepIndex, &r.TotalIterations, &r.StartedAt, &finishedAt, &errorMsg); err != nil {
			return nil, err
		}
		if finishedAt.Valid {
			r.FinishedAt = &finishedAt.Time
		}
		if errorMsg.Valid {
			r.Error = errorMsg.String
		}
		runs = append(runs, &r)
	}
	return runs, rows.Err()
}

func (s *sqliteStore) ListAllRuns(_ context.Context, limit, offset int) ([]*WorkflowRun, int, error) {
	if limit <= 0 {
		limit = 20
	}
	if limit > 100 {
		limit = 100
	}

	// Total count for pagination
	var total int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM workflow_runs`).Scan(&total); err != nil {
		return nil, 0, err
	}

	rows, err := s.db.Query(
		`SELECT id, workflow_id, workflow_name, status, task, directory, current_step_index,
		        total_iterations, started_at, finished_at, error
		 FROM workflow_runs ORDER BY started_at DESC LIMIT ? OFFSET ?`, limit, offset,
	)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()

	var runs []*WorkflowRun
	for rows.Next() {
		var r WorkflowRun
		var finishedAt sql.NullTime
		var errorMsg sql.NullString
		if err := rows.Scan(&r.ID, &r.WorkflowID, &r.WorkflowName, &r.Status, &r.Task, &r.Directory,
			&r.CurrentStepIndex, &r.TotalIterations, &r.StartedAt, &finishedAt, &errorMsg); err != nil {
			return nil, 0, err
		}
		if finishedAt.Valid {
			r.FinishedAt = &finishedAt.Time
		}
		if errorMsg.Valid {
			r.Error = errorMsg.String
		}
		runs = append(runs, &r)
	}
	return runs, total, rows.Err()
}

func (s *sqliteStore) UpdateRunStatus(_ context.Context, id string, status RunStatus, errorMsg string) error {
	_, err := s.db.Exec(
		`UPDATE workflow_runs SET status = ?, error = ? WHERE id = ?`,
		status, nullString(errorMsg), id,
	)
	return err
}

func (s *sqliteStore) SetRunFinished(_ context.Context, id string, status RunStatus, errorMsg string) error {
	now := time.Now().UTC()
	_, err := s.db.Exec(
		`UPDATE workflow_runs SET status = ?, finished_at = ?, error = ? WHERE id = ?`,
		status, now, nullString(errorMsg), id,
	)
	return err
}

func (s *sqliteStore) AdvanceStep(_ context.Context, runID string, stepIndex int) error {
	_, err := s.db.Exec(
		`UPDATE workflow_runs SET current_step_index = ? WHERE id = ?`,
		stepIndex, runID,
	)
	return err
}

func (s *sqliteStore) IncrementIterations(_ context.Context, runID string) error {
	_, err := s.db.Exec(
		`UPDATE workflow_runs SET total_iterations = total_iterations + 1 WHERE id = ?`,
		runID,
	)
	return err
}

func (s *sqliteStore) DeleteRun(_ context.Context, id string) error {
	_, err := s.db.Exec(`DELETE FROM workflow_runs WHERE id = ?`, id)
	return err // step_runs cascade
}

// ─── Step Runs ───────────────────────────────────────────────────────

func (s *sqliteStore) SetStepSession(_ context.Context, runID string, stepIndex int, sessionID, agentID string) error {
	_, err := s.db.Exec(
		`UPDATE workflow_step_runs SET session_id = ?, agent_id = ?
		 WHERE run_id = ? AND step_index = ?`,
		sessionID, nullString(agentID), runID, stepIndex,
	)
	return err
}

func (s *sqliteStore) UpdateStepStatus(_ context.Context, runID string, stepIndex int, status StepStatus) error {
	_, err := s.db.Exec(
		`UPDATE workflow_step_runs SET status = ? WHERE run_id = ? AND step_index = ?`,
		status, runID, stepIndex,
	)
	return err
}

func (s *sqliteStore) SetStepStarted(_ context.Context, runID string, stepIndex int) error {
	now := time.Now().UTC()
	_, err := s.db.Exec(
		`UPDATE workflow_step_runs SET status = 'running', started_at = ?
		 WHERE run_id = ? AND step_index = ?`,
		now, runID, stepIndex,
	)
	return err
}

func (s *sqliteStore) SetStepFinished(_ context.Context, runID string, stepIndex int, status StepStatus, errorMsg string) error {
	now := time.Now().UTC()
	_, err := s.db.Exec(
		`UPDATE workflow_step_runs SET status = ?, finished_at = ?, error = ?
		 WHERE run_id = ? AND step_index = ?`,
		status, now, nullString(errorMsg), runID, stepIndex,
	)
	return err
}

func (s *sqliteStore) SetStepOutput(_ context.Context, runID string, stepIndex int, output string) error {
	_, err := s.db.Exec(
		`UPDATE workflow_step_runs SET output = ? WHERE run_id = ? AND step_index = ?`,
		output, runID, stepIndex,
	)
	return err
}

func (s *sqliteStore) PushStepIteration(_ context.Context, runID string, stepIndex int) error {
	// Read current state, push output to history, increment iteration, clear output
	var output, historyJSON string
	var iteration int
	err := s.db.QueryRow(
		`SELECT output, output_history, iteration FROM workflow_step_runs
		 WHERE run_id = ? AND step_index = ?`, runID, stepIndex,
	).Scan(&output, &historyJSON, &iteration)
	if err != nil {
		return err
	}

	var history []OutputHistoryEntry
	json.Unmarshal([]byte(historyJSON), &history)
	history = append(history, OutputHistoryEntry{
		Iteration: iteration,
		Output:    output,
		Timestamp: time.Now().UnixMilli(),
	})

	newHistoryJSON, _ := json.Marshal(history)
	_, err = s.db.Exec(
		`UPDATE workflow_step_runs SET output = '', iteration = ?, output_history = ?
		 WHERE run_id = ? AND step_index = ?`,
		iteration+1, string(newHistoryJSON), runID, stepIndex,
	)
	return err
}

func (s *sqliteStore) SetStepSentBackBy(_ context.Context, runID string, stepIndex int, sentBackBy *SentBackBy) error {
	var val interface{}
	if sentBackBy != nil {
		b, _ := json.Marshal(sentBackBy)
		val = string(b)
	}
	_, err := s.db.Exec(
		`UPDATE workflow_step_runs SET sent_back_by = ? WHERE run_id = ? AND step_index = ?`,
		val, runID, stepIndex,
	)
	return err
}

func (s *sqliteStore) AppendStepEvent(_ context.Context, runID string, stepIndex int, event StepEvent) error {
	var eventsJSON string
	err := s.db.QueryRow(
		`SELECT events FROM workflow_step_runs WHERE run_id = ? AND step_index = ?`,
		runID, stepIndex,
	).Scan(&eventsJSON)
	if err != nil {
		return err
	}

	var events []StepEvent
	json.Unmarshal([]byte(eventsJSON), &events)
	events = append(events, event)
	newJSON, _ := json.Marshal(events)

	_, err = s.db.Exec(
		`UPDATE workflow_step_runs SET events = ? WHERE run_id = ? AND step_index = ?`,
		string(newJSON), runID, stepIndex,
	)
	return err
}

func (s *sqliteStore) ResetStepForRetry(_ context.Context, runID string, stepIndex int, sentBackBy *SentBackBy) error {
	var sentBackByJSON interface{}
	if sentBackBy != nil {
		b, _ := json.Marshal(sentBackBy)
		sentBackByJSON = string(b)
	}
	_, err := s.db.Exec(
		`UPDATE workflow_step_runs SET status = 'pending', started_at = NULL,
		 finished_at = NULL, error = NULL, sent_back_by = ?
		 WHERE run_id = ? AND step_index = ?`,
		sentBackByJSON, runID, stepIndex,
	)
	return err
}

// ─── Resume / Restart ──────────────────────────────────────────────

func (s *sqliteStore) ResetRunForResume(_ context.Context, runID string, fromStepIndex int) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback() //nolint:errcheck // rollback after commit is no-op

	now := time.Now().UTC()

	// Reset run: status=running, clear error/finishedAt, set currentStepIndex
	if _, err := tx.Exec(
		`UPDATE workflow_runs SET status = 'running', current_step_index = ?,
		 finished_at = NULL, error = NULL WHERE id = ?`,
		fromStepIndex, runID,
	); err != nil {
		return fmt.Errorf("reset run status: %w", err)
	}

	// Archive output of the failed step and any subsequent steps, then reset them
	rows, err := tx.Query(
		`SELECT step_index, output, output_history, iteration FROM workflow_step_runs
		 WHERE run_id = ? AND step_index >= ? ORDER BY step_index`, runID, fromStepIndex,
	)
	if err != nil {
		return fmt.Errorf("query steps for resume: %w", err)
	}

	type stepToReset struct {
		index      int
		newHistory string
	}
	var stepsToReset []stepToReset

	for rows.Next() {
		var idx, iteration int
		var output, historyJSON string
		if err := rows.Scan(&idx, &output, &historyJSON, &iteration); err != nil {
			_ = rows.Close()
			return fmt.Errorf("scan step: %w", err)
		}
		newHistory := archiveOutputToHistory(output, historyJSON, iteration, now)
		stepsToReset = append(stepsToReset, stepToReset{index: idx, newHistory: newHistory})
	}
	_ = rows.Close()
	if err := rows.Err(); err != nil {
		return fmt.Errorf("iterate steps for resume: %w", err)
	}

	for _, sr := range stepsToReset {
		if _, err := tx.Exec(
			`UPDATE workflow_step_runs SET status = 'pending', output = '', iteration = 0,
			 output_history = ?, error = NULL, sent_back_by = NULL,
			 session_id = NULL, agent_id = NULL,
			 started_at = NULL, finished_at = NULL
			 WHERE run_id = ? AND step_index = ?`,
			sr.newHistory, runID, sr.index,
		); err != nil {
			return fmt.Errorf("reset step %d: %w", sr.index, err)
		}
	}

	// Append resume event to the first step being reset
	if len(stepsToReset) > 0 {
		if err := appendEventInTx(tx, runID, fromStepIndex, StepEvent{
			Kind:      "resumed",
			Timestamp: now.UnixMilli(),
			Detail:    "Retomado a partir deste step",
		}); err != nil {
			return fmt.Errorf("append resume event: %w", err)
		}
	}

	return tx.Commit()
}

func (s *sqliteStore) ResetRunForRestart(_ context.Context, runID string) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback() //nolint:errcheck // rollback after commit is no-op

	now := time.Now().UTC()

	// Reset run: status=running, currentStepIndex=0, clear error/finishedAt
	if _, err := tx.Exec(
		`UPDATE workflow_runs SET status = 'running', current_step_index = 0,
		 total_iterations = 0, finished_at = NULL, error = NULL WHERE id = ?`,
		runID,
	); err != nil {
		return fmt.Errorf("reset run status: %w", err)
	}

	// Archive output and reset ALL steps
	rows, err := tx.Query(
		`SELECT step_index, output, output_history, iteration FROM workflow_step_runs
		 WHERE run_id = ? ORDER BY step_index`, runID,
	)
	if err != nil {
		return fmt.Errorf("query steps for restart: %w", err)
	}

	type stepToReset struct {
		index      int
		newHistory string
	}
	var stepsToReset []stepToReset

	for rows.Next() {
		var idx, iteration int
		var output, historyJSON string
		if err := rows.Scan(&idx, &output, &historyJSON, &iteration); err != nil {
			_ = rows.Close()
			return fmt.Errorf("scan step: %w", err)
		}
		newHistory := archiveOutputToHistory(output, historyJSON, iteration, now)
		stepsToReset = append(stepsToReset, stepToReset{index: idx, newHistory: newHistory})
	}
	_ = rows.Close()
	if err := rows.Err(); err != nil {
		return fmt.Errorf("iterate steps for restart: %w", err)
	}

	for _, sr := range stepsToReset {
		if _, err := tx.Exec(
			`UPDATE workflow_step_runs SET status = 'pending', output = '', iteration = 0,
			 output_history = ?, error = NULL, sent_back_by = NULL,
			 session_id = NULL, agent_id = NULL,
			 started_at = NULL, finished_at = NULL
			 WHERE run_id = ? AND step_index = ?`,
			sr.newHistory, runID, sr.index,
		); err != nil {
			return fmt.Errorf("reset step %d: %w", sr.index, err)
		}
	}

	// Append restart event to step 0
	if err := appendEventInTx(tx, runID, 0, StepEvent{
		Kind:      "restarted",
		Timestamp: now.UnixMilli(),
		Detail:    "Workflow reiniciado do zero",
	}); err != nil {
		return fmt.Errorf("append restart event: %w", err)
	}

	return tx.Commit()
}

// archiveOutputToHistory appends current output to the history JSON if non-empty.
func archiveOutputToHistory(output, historyJSON string, iteration int, now time.Time) string {
	if output == "" {
		return historyJSON
	}
	var history []OutputHistoryEntry
	if err := json.Unmarshal([]byte(historyJSON), &history); err != nil {
		// Corrupted history — start fresh rather than silently dropping entries.
		history = []OutputHistoryEntry{}
	}
	history = append(history, OutputHistoryEntry{
		Iteration: iteration,
		Output:    output,
		Timestamp: now.UnixMilli(),
	})
	newJSON, err := json.Marshal(history)
	if err != nil {
		// Marshal should never fail for this type; return original to avoid data loss.
		return historyJSON
	}
	return string(newJSON)
}

// appendEventInTx appends an event inside an existing transaction.
// Returns an error if any DB operation or serialization fails.
func appendEventInTx(tx *sql.Tx, runID string, stepIndex int, event StepEvent) error {
	var eventsJSON string
	if err := tx.QueryRow(
		`SELECT events FROM workflow_step_runs WHERE run_id = ? AND step_index = ?`,
		runID, stepIndex,
	).Scan(&eventsJSON); err != nil {
		return fmt.Errorf("query events: %w", err)
	}
	var events []StepEvent
	if err := json.Unmarshal([]byte(eventsJSON), &events); err != nil {
		// Corrupted events — start fresh.
		events = []StepEvent{}
	}
	events = append(events, event)
	newJSON, err := json.Marshal(events)
	if err != nil {
		return fmt.Errorf("marshal events: %w", err)
	}
	if _, err := tx.Exec(
		`UPDATE workflow_step_runs SET events = ? WHERE run_id = ? AND step_index = ?`,
		string(newJSON), runID, stepIndex,
	); err != nil {
		return fmt.Errorf("update events: %w", err)
	}
	return nil
}

// ─── Lifecycle ───────────────────────────────────────────────────────

func (s *sqliteStore) CleanStaleRuns(_ context.Context, maxAgeSeconds int64) (int, error) {
	now := time.Now().UTC()
	cutoff := now.Add(-time.Duration(maxAgeSeconds) * time.Second)

	result, err := s.db.Exec(
		`UPDATE workflow_runs SET status = 'failed', finished_at = ?,
		 error = 'Timeout — execução interrompida'
		 WHERE status = 'running' AND started_at < ?`,
		now, cutoff,
	)
	if err != nil {
		return 0, err
	}
	n, _ := result.RowsAffected()

	// Also mark running/pending steps as failed/skipped
	s.db.Exec(
		`UPDATE workflow_step_runs SET status = 'failed', finished_at = ?,
		 error = 'Timeout — execução interrompida'
		 WHERE status = 'running' AND run_id IN
		 (SELECT id FROM workflow_runs WHERE status = 'failed' AND error = 'Timeout — execução interrompida')`,
		now,
	)
	s.db.Exec(
		`UPDATE workflow_step_runs SET status = 'skipped'
		 WHERE status = 'pending' AND run_id IN
		 (SELECT id FROM workflow_runs WHERE status = 'failed' AND error = 'Timeout — execução interrompida')`,
	)

	return int(n), nil
}

// ─── Helpers ─────────────────────────────────────────────────────────

func nullString(s string) interface{} {
	if s == "" {
		return nil
	}
	return s
}

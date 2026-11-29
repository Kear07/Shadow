package cronjob

import (
	"database/sql"
	"testing"
	"time"

	_ "modernc.org/sqlite"
)

func testDB(t *testing.T) *sql.DB {
	t.Helper()
	db, err := sql.Open("sqlite", ":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() }) //nolint:errcheck // test
	return db
}

func testStore(t *testing.T) *Store {
	t.Helper()
	s, err := NewStore(testDB(t))
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func seedJob(t *testing.T, s *Store) *Cronjob {
	t.Helper()
	job := &Cronjob{
		Name:         "test-job",
		AgentID:      "agent-1",
		Prompt:       "do stuff",
		Schedule:     "*/5 * * * *",
		Timezone:     "America/Sao_Paulo",
		Enabled:      true,
		Model:        "copilot/gpt-4o",
		MaxDurationS: 60,
	}
	if err := s.Create(job); err != nil {
		t.Fatal(err)
	}
	return job
}

func TestNewStore(t *testing.T) {
	s, err := NewStore(testDB(t))
	if err != nil {
		t.Fatalf("NewStore: %v", err)
	}
	if s == nil {
		t.Fatal("store is nil")
	}
}

func TestCreate(t *testing.T) {
	s := testStore(t)
	job := seedJob(t, s)

	if job.ID == "" {
		t.Error("expected ID to be set")
	}
	if job.CreatedAt.IsZero() {
		t.Error("expected CreatedAt to be set")
	}
}

func TestCreateWithExistingID(t *testing.T) {
	s := testStore(t)
	job := &Cronjob{
		ID:       "custom-id",
		Name:     "custom",
		AgentID:  "a1",
		Prompt:   "p",
		Schedule: "0 9 * * *",
		Timezone: "UTC",
		Enabled:  true,
	}
	if err := s.Create(job); err != nil {
		t.Fatal(err)
	}
	if job.ID != "custom-id" {
		t.Errorf("expected ID custom-id, got %s", job.ID)
	}
}

func TestGet(t *testing.T) {
	s := testStore(t)
	job := seedJob(t, s)

	got, err := s.Get(job.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.Name != "test-job" {
		t.Errorf("expected name test-job, got %s", got.Name)
	}
	if got.AgentID != "agent-1" {
		t.Errorf("expected agentID agent-1, got %s", got.AgentID)
	}
}

func TestGetNotFound(t *testing.T) {
	s := testStore(t)
	_, err := s.Get("nonexistent")
	if err == nil {
		t.Error("expected error for nonexistent ID")
	}
}

func TestList(t *testing.T) {
	s := testStore(t)
	seedJob(t, s)
	seedJob(t, s)

	jobs, err := s.List()
	if err != nil {
		t.Fatal(err)
	}
	if len(jobs) != 2 {
		t.Errorf("expected 2 jobs, got %d", len(jobs))
	}
}

func TestListEmpty(t *testing.T) {
	s := testStore(t)
	jobs, err := s.List()
	if err != nil {
		t.Fatal(err)
	}
	if len(jobs) != 0 {
		t.Errorf("expected 0 jobs, got %d", len(jobs))
	}
}

func TestUpdate(t *testing.T) {
	s := testStore(t)
	job := seedJob(t, s)

	err := s.Update(job.ID, map[string]interface{}{
		"name":    "renamed",
		"enabled": false,
	})
	if err != nil {
		t.Fatal(err)
	}

	got, _ := s.Get(job.ID)
	if got.Name != "renamed" {
		t.Errorf("expected name renamed, got %s", got.Name)
	}
	if got.Enabled {
		t.Error("expected enabled=false")
	}
}

func TestUpdateInvalidColumn(t *testing.T) {
	s := testStore(t)
	job := seedJob(t, s)

	err := s.Update(job.ID, map[string]interface{}{
		"malicious_col": "drop table",
	})
	if err == nil {
		t.Error("expected error for invalid column")
	}
}

func TestUpdateNotFound(t *testing.T) {
	s := testStore(t)
	err := s.Update("nonexistent", map[string]interface{}{"name": "x"})
	if err == nil {
		t.Error("expected error for nonexistent ID")
	}
}

func TestDelete(t *testing.T) {
	s := testStore(t)
	job := seedJob(t, s)

	if err := s.Delete(job.ID); err != nil {
		t.Fatal(err)
	}

	jobs, _ := s.List()
	if len(jobs) != 0 {
		t.Errorf("expected 0 jobs after delete, got %d", len(jobs))
	}
}

func TestCreateRun(t *testing.T) {
	s := testStore(t)
	job := seedJob(t, s)

	now := time.Now().UTC()
	run := &Run{
		CronjobID: job.ID,
		Status:    StatusRunning,
		StartedAt: now,
	}
	if err := s.CreateRun(run); err != nil {
		t.Fatal(err)
	}
	if run.ID == "" {
		t.Error("expected run ID to be set")
	}
}

func TestUpdateRun(t *testing.T) {
	s := testStore(t)
	job := seedJob(t, s)

	now := time.Now().UTC()
	run := &Run{
		CronjobID: job.ID,
		Status:    StatusRunning,
		StartedAt: now,
	}
	_ = s.CreateRun(run)

	fin := time.Now().UTC()
	run.Status = StatusCompleted
	run.FinishedAt = &fin
	run.DurationMs = 1234
	run.ResultSummary = "all good"

	if err := s.UpdateRun(run); err != nil {
		t.Fatal(err)
	}

	runs, _ := s.ListRuns(job.ID, 10)
	if len(runs) != 1 {
		t.Fatalf("expected 1 run, got %d", len(runs))
	}
	if runs[0].Status != StatusCompleted {
		t.Errorf("expected completed, got %s", runs[0].Status)
	}
	if runs[0].DurationMs != 1234 {
		t.Errorf("expected 1234ms, got %d", runs[0].DurationMs)
	}
}

func TestListRuns(t *testing.T) {
	s := testStore(t)
	job := seedJob(t, s)

	for range 5 {
		_ = s.CreateRun(&Run{
			CronjobID: job.ID,
			Status:    StatusCompleted,
			StartedAt: time.Now().UTC(),
		})
	}

	runs, err := s.ListRuns(job.ID, 3)
	if err != nil {
		t.Fatal(err)
	}
	if len(runs) != 3 {
		t.Errorf("expected 3 runs (limit), got %d", len(runs))
	}
}

func TestListRunsDefaultLimit(t *testing.T) {
	s := testStore(t)
	job := seedJob(t, s)
	_ = s.CreateRun(&Run{CronjobID: job.ID, Status: StatusCompleted, StartedAt: time.Now().UTC()})

	runs, err := s.ListRuns(job.ID, 0)
	if err != nil {
		t.Fatal(err)
	}
	if len(runs) != 1 {
		t.Errorf("expected 1 run, got %d", len(runs))
	}
}

func TestLastRun(t *testing.T) {
	s := testStore(t)
	job := seedJob(t, s)

	// No runs yet
	last, err := s.LastRun(job.ID)
	if err != nil {
		t.Fatal(err)
	}
	if last != nil {
		t.Error("expected nil for no runs")
	}

	// Add a run
	_ = s.CreateRun(&Run{CronjobID: job.ID, Status: StatusCompleted, StartedAt: time.Now().UTC()})

	last, err = s.LastRun(job.ID)
	if err != nil {
		t.Fatal(err)
	}
	if last == nil {
		t.Fatal("expected non-nil last run")
	}
	if last.Status != StatusCompleted {
		t.Errorf("expected completed, got %s", last.Status)
	}
}

func TestRunWithFinishedAt(t *testing.T) {
	s := testStore(t)
	job := seedJob(t, s)

	now := time.Now().UTC()
	fin := now.Add(time.Second)
	run := &Run{
		CronjobID:  job.ID,
		Status:     StatusCompleted,
		StartedAt:  now,
		FinishedAt: &fin,
	}
	_ = s.CreateRun(run)

	last, _ := s.LastRun(job.ID)
	if last.FinishedAt == nil {
		t.Error("expected FinishedAt to be set")
	}
}

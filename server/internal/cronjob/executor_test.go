package cronjob

import (
	"context"
	"errors"
	"testing"
	"time"
)

const (
	testModel       = "gpt-4o"
	fmtExpectSkip   = "expected 1 skip run, got %d"
	fmtExpectOneRun = "expected 1 run, got %d"
)

func TestParseModel(t *testing.T) {
	tests := []struct {
		input    string
		wantMod  string
		wantProv string
	}{
		{"", "", ""},
		{testModel, testModel, ""},
		{"copilot/gpt-4o", testModel, "copilot"},
		{"anthropic/claude-3.5-sonnet", "claude-3.5-sonnet", "anthropic"},
	}
	for _, tc := range tests {
		mod, prov := parseModel(tc.input)
		if mod != tc.wantMod || prov != tc.wantProv {
			t.Errorf("parseModel(%q) = (%q, %q), want (%q, %q)", tc.input, mod, prov, tc.wantMod, tc.wantProv)
		}
	}
}

func TestTruncate(t *testing.T) {
	if truncate("short", 10) != "short" {
		t.Error("short string should not be truncated")
	}
	result := truncate("this is a long string", 10)
	if len(result) > 10 {
		t.Errorf("truncated result too long: %d", len(result))
	}
	if result != "this is..." {
		t.Errorf("expected 'this is...', got %q", result)
	}
}

func TestRunNow(t *testing.T) {
	s := testStore(t)
	job := seedJob(t, s)

	eng := &mockEngine{result: "ok", sessionID: "s1", active: true}
	hub := &mockHub{}
	agents := &mockAgents{config: "{}", name: "TestAgent", emoji: "🤖"}
	models := &mockModels{provider: "copilot", model: testModel}

	sched := NewScheduler(s, eng, hub, agents, models, "/tmp")
	sched.Start(context.Background())
	defer sched.Stop()

	run, err := sched.RunNow(context.Background(), job.ID)
	if err != nil {
		t.Fatal(err)
	}
	if run.CronjobID != job.ID {
		t.Errorf("expected cronjobID %s, got %s", job.ID, run.CronjobID)
	}
	if run.Status != StatusRunning {
		t.Errorf("expected status running, got %s", run.Status)
	}
	// RunNow returns immediately with a placeholder; the goroutine runs async.
	// We test the actual execution flow via TestExecuteSuccess.
}

func TestRunNowNotFound(t *testing.T) {
	s := testStore(t)
	sched := NewScheduler(s, &mockEngine{}, &mockHub{}, &mockAgents{}, &mockModels{}, "/tmp")
	sched.Start(context.Background())
	defer sched.Stop()

	_, err := sched.RunNow(context.Background(), "nonexistent")
	if err == nil {
		t.Error("expected error for nonexistent job")
	}
}

func TestExecuteSkipsFlagDisabled(t *testing.T) {
	s := testStore(t)
	job := seedJob(t, s)
	hub := &mockHub{}

	sched := NewScheduler(s, &mockEngine{}, hub, &mockAgents{}, &mockModels{}, "/tmp")
	sched.SetFlags(&mockFlags{enabled: false}, "cronjobs")
	sched.Start(context.Background())
	defer sched.Stop()

	sched.execute(context.Background(), job)

	runs, _ := s.ListRuns(job.ID, 10)
	if len(runs) != 1 {
		t.Fatalf(fmtExpectSkip, len(runs))
	}
	if runs[0].Status != StatusSkipped {
		t.Errorf("expected skipped, got %s", runs[0].Status)
	}
	if runs[0].SkipReason != "feature-flag-disabled" {
		t.Errorf("expected reason feature-flag-disabled, got %s", runs[0].SkipReason)
	}
}

func TestExecuteSkipsDisabledJob(t *testing.T) {
	s := testStore(t)
	job := seedJob(t, s)
	_ = s.Update(job.ID, map[string]interface{}{"enabled": false})
	hub := &mockHub{}

	sched := NewScheduler(s, &mockEngine{}, hub, &mockAgents{}, &mockModels{}, "/tmp")
	sched.Start(context.Background())
	defer sched.Stop()

	sched.execute(context.Background(), job)

	runs, _ := s.ListRuns(job.ID, 10)
	if len(runs) != 1 {
		t.Fatalf(fmtExpectSkip, len(runs))
	}
	if runs[0].SkipReason != "disabled" {
		t.Errorf("expected reason disabled, got %s", runs[0].SkipReason)
	}
}

func TestExecuteAgentNotFound(t *testing.T) {
	s := testStore(t)
	job := seedJob(t, s)
	hub := &mockHub{}
	agents := &mockAgents{err: errors.New("agent not found")}

	sched := NewScheduler(s, &mockEngine{}, hub, agents, &mockModels{}, "/tmp")
	sched.Start(context.Background())
	defer sched.Stop()

	sched.execute(context.Background(), job)

	runs, _ := s.ListRuns(job.ID, 10)
	if len(runs) != 1 {
		t.Fatalf(fmtExpectOneRun, len(runs))
	}
	if runs[0].Status != StatusError {
		t.Errorf("expected error status, got %s", runs[0].Status)
	}
}

func TestExecuteSuccess(t *testing.T) {
	s := testStore(t)
	job := seedJob(t, s)
	hub := &mockHub{}
	eng := &mockEngine{result: "task done", sessionID: "sess-1"}
	agents := &mockAgents{config: "{}", name: "Agent", emoji: "🤖"}
	models := &mockModels{provider: "copilot", model: testModel}

	sched := NewScheduler(s, eng, hub, agents, models, "/tmp")
	sched.Start(context.Background())
	defer sched.Stop()

	sched.execute(context.Background(), job)

	runs, _ := s.ListRuns(job.ID, 10)
	if len(runs) != 1 {
		t.Fatalf(fmtExpectOneRun, len(runs))
	}
	if runs[0].Status != StatusCompleted {
		t.Errorf("expected completed, got %s", runs[0].Status)
	}
	if runs[0].SessionID != "sess-1" {
		t.Errorf("expected session sess-1, got %s", runs[0].SessionID)
	}
	if runs[0].ResultSummary != "task done" {
		t.Errorf("expected summary 'task done', got %s", runs[0].ResultSummary)
	}
}

func TestExecuteEngineError(t *testing.T) {
	s := testStore(t)
	job := seedJob(t, s)
	hub := &mockHub{}
	eng := &mockEngine{err: errors.New("engine failed")}
	agents := &mockAgents{config: "{}", name: "Agent"}

	sched := NewScheduler(s, eng, hub, agents, &mockModels{}, "/tmp")
	sched.Start(context.Background())
	defer sched.Stop()

	sched.execute(context.Background(), job)

	runs, _ := s.ListRuns(job.ID, 10)
	if len(runs) != 1 {
		t.Fatalf(fmtExpectOneRun, len(runs))
	}
	if runs[0].Status != StatusError {
		t.Errorf("expected error, got %s", runs[0].Status)
	}
}

func TestExecuteAlreadyRunning(t *testing.T) {
	s := testStore(t)
	job := seedJob(t, s)
	hub := &mockHub{}

	sched := NewScheduler(s, &mockEngine{}, hub, &mockAgents{config: "{}", name: "A"}, &mockModels{}, "/tmp")
	sched.Start(context.Background())
	defer sched.Stop()

	// Mark as running
	sched.mu.Lock()
	sched.running[job.ID] = struct{}{}
	sched.mu.Unlock()

	sched.execute(context.Background(), job)

	runs, _ := s.ListRuns(job.ID, 10)
	if len(runs) != 1 {
		t.Fatalf(fmtExpectSkip, len(runs))
	}
	if runs[0].SkipReason != "already-executing" {
		t.Errorf("expected reason already-executing, got %s", runs[0].SkipReason)
	}

	// Cleanup
	sched.mu.Lock()
	delete(sched.running, job.ID)
	sched.mu.Unlock()
}

func TestExecuteMaxConcurrent(t *testing.T) {
	s := testStore(t)
	job := seedJob(t, s)
	hub := &mockHub{}

	sched := NewScheduler(s, &mockEngine{}, hub, &mockAgents{config: "{}", name: "A"}, &mockModels{}, "/tmp")
	sched.Start(context.Background())
	defer sched.Stop()

	// Fill up concurrent slots
	sched.mu.Lock()
	for i := range maxConcurrent {
		sched.running["slot-"+string(rune('0'+i))] = struct{}{}
	}
	sched.mu.Unlock()

	sched.execute(context.Background(), job)

	runs, _ := s.ListRuns(job.ID, 10)
	if len(runs) != 1 {
		t.Fatalf(fmtExpectSkip, len(runs))
	}
	if runs[0].SkipReason != "max-concurrent-reached" {
		t.Errorf("expected reason max-concurrent-reached, got %s", runs[0].SkipReason)
	}

	// Cleanup
	sched.mu.Lock()
	sched.running = make(map[string]struct{})
	sched.mu.Unlock()
}

func TestBroadcastNilHub(t *testing.T) {
	s := testStore(t)
	sched := NewScheduler(s, &mockEngine{}, nil, &mockAgents{}, &mockModels{}, "/tmp")
	// Should not panic
	sched.broadcast("test", nil)
}

func TestFinalizeRunTruncatesError(t *testing.T) {
	s := testStore(t)
	sched := NewScheduler(s, &mockEngine{}, &mockHub{}, &mockAgents{}, &mockModels{}, "/tmp")

	run := &Run{StartedAt: time.Now().UTC()}
	longErr := errors.New(string(make([]byte, 1000)))
	sched.finalizeRun(run, "", "", longErr)

	if run.Status != StatusError {
		t.Errorf("expected error, got %s", run.Status)
	}
	if len(run.ResultSummary) > 500 {
		t.Errorf("expected truncated summary, got len %d", len(run.ResultSummary))
	}
}

func TestFinalizeRunTimeoutPTBR(t *testing.T) {
	s := testStore(t)
	sched := NewScheduler(s, &mockEngine{}, &mockHub{}, &mockAgents{}, &mockModels{}, "/tmp")

	run := &Run{StartedAt: time.Now().UTC()}
	sched.finalizeRun(run, "", "", context.DeadlineExceeded)

	if run.Status != StatusTimeout {
		t.Errorf("expected timeout, got %s", run.Status)
	}
	if run.ResultSummary != "execução excedeu o tempo limite" {
		t.Errorf("expected PT-BR timeout message, got %q", run.ResultSummary)
	}
}

func TestExecuteModelFallback(t *testing.T) {
	s := testStore(t)
	// Create job with no model
	job := &Cronjob{
		Name:     "no-model",
		AgentID:  "a1",
		Prompt:   "p",
		Schedule: "*/5 * * * *",
		Timezone: "UTC",
		Enabled:  true,
		Model:    "", // empty
	}
	_ = s.Create(job)

	hub := &mockHub{}
	eng := &mockEngine{result: "ok", sessionID: "s1"}
	agents := &mockAgents{config: "{}", name: "A"}
	models := &mockModels{provider: "default-prov", model: "default-mod"}

	sched := NewScheduler(s, eng, hub, agents, models, "/tmp")
	sched.Start(context.Background())
	defer sched.Stop()

	sched.execute(context.Background(), job)

	runs, _ := s.ListRuns(job.ID, 10)
	if len(runs) != 1 {
		t.Fatalf(fmtExpectOneRun, len(runs))
	}
	if runs[0].Status != StatusCompleted {
		t.Errorf("expected completed with fallback model, got %s", runs[0].Status)
	}
}

package cronjob

import (
	"context"
	"testing"
	"time"
)

// --- mocks ---

type mockEngine struct {
	result    string
	sessionID string
	err       error
	active    bool
}

func (m *mockEngine) RunSubAgentWithConfig(_ context.Context, _, _, _, _, _, _, _, _ string) (string, string, error) { // NOSONAR — interface-imposed signature
	return m.result, m.sessionID, m.err
}

func (m *mockEngine) IsActive() bool { return m.active }

type mockHub struct {
	events []string
}

func (m *mockHub) BroadcastRaw(_ string, event any) {
	if e, ok := event.(struct {
		Type       string      `json:"type"`
		Properties interface{} `json:"properties"`
	}); ok {
		m.events = append(m.events, e.Type)
	}
}

type mockAgents struct {
	config string
	name   string
	emoji  string
	err    error
}

func (m *mockAgents) GetAgentConfig(_ string) (string, string, string, error) {
	return m.config, m.name, m.emoji, m.err
}

type mockModels struct {
	provider string
	model    string
}

func (m *mockModels) DefaultProviderID() string { return m.provider }
func (m *mockModels) DefaultModelID() string    { return m.model }

type mockFlags struct {
	enabled bool
}

func (m *mockFlags) IsEnabled(_ string) bool { return m.enabled }

// --- tests ---

func TestNewScheduler(t *testing.T) {
	s := testStore(t)
	sched := NewScheduler(s, &mockEngine{}, &mockHub{}, &mockAgents{}, &mockModels{}, "/tmp")
	if sched == nil {
		t.Fatal("scheduler is nil")
	}
}

func TestStartAndStop(t *testing.T) {
	s := testStore(t)
	seedJob(t, s)

	sched := NewScheduler(s, &mockEngine{}, &mockHub{}, &mockAgents{}, &mockModels{}, "/tmp")
	sched.Start(context.Background())

	if len(sched.entries) != 1 {
		t.Errorf("expected 1 entry, got %d", len(sched.entries))
	}

	sched.Stop()
	if sched.cron != nil {
		t.Error("expected cron to be nil after stop")
	}
}

func TestStartSkipsDisabledJobs(t *testing.T) {
	s := testStore(t)
	job := seedJob(t, s)
	_ = s.Update(job.ID, map[string]interface{}{"enabled": false})

	sched := NewScheduler(s, &mockEngine{}, &mockHub{}, &mockAgents{}, &mockModels{}, "/tmp")
	sched.Start(context.Background())

	if len(sched.entries) != 0 {
		t.Errorf("expected 0 entries for disabled job, got %d", len(sched.entries))
	}
	sched.Stop()
}

func TestSync(t *testing.T) {
	s := testStore(t)
	sched := NewScheduler(s, &mockEngine{}, &mockHub{}, &mockAgents{}, &mockModels{}, "/tmp")
	sched.Start(context.Background())

	if len(sched.entries) != 0 {
		t.Errorf("expected 0 entries initially, got %d", len(sched.entries))
	}

	seedJob(t, s)
	sched.Sync()

	if len(sched.entries) != 1 {
		t.Errorf("expected 1 entry after sync, got %d", len(sched.entries))
	}
	sched.Stop()
}

func TestSyncBeforeStart(t *testing.T) {
	s := testStore(t)
	sched := NewScheduler(s, &mockEngine{}, &mockHub{}, &mockAgents{}, &mockModels{}, "/tmp")
	// cron is nil before Start — Sync should not panic
	sched.Sync()
}

func TestAddAndRemoveJob(t *testing.T) {
	s := testStore(t)
	sched := NewScheduler(s, &mockEngine{}, &mockHub{}, &mockAgents{}, &mockModels{}, "/tmp")
	sched.Start(context.Background())

	job := seedJob(t, s)
	sched.AddJob(context.Background(), job)
	if len(sched.entries) != 1 {
		t.Errorf("expected 1 entry after add, got %d", len(sched.entries))
	}

	sched.RemoveJob(job.ID)
	if len(sched.entries) != 0 {
		t.Errorf("expected 0 entries after remove, got %d", len(sched.entries))
	}
	sched.Stop()
}

func TestRemoveJobNotRegistered(t *testing.T) {
	s := testStore(t)
	sched := NewScheduler(s, &mockEngine{}, &mockHub{}, &mockAgents{}, &mockModels{}, "/tmp")
	sched.Start(context.Background())
	// Should not panic
	sched.RemoveJob("nonexistent")
	sched.Stop()
}

func TestNextRun(t *testing.T) {
	s := testStore(t)
	sched := NewScheduler(s, &mockEngine{}, &mockHub{}, &mockAgents{}, &mockModels{}, "/tmp")
	sched.Start(context.Background())

	job := seedJob(t, s)
	sched.AddJob(context.Background(), job)

	next := sched.NextRun(job.ID)
	if next == nil {
		t.Error("expected non-nil next run")
	}
	if next != nil && next.Before(time.Now()) {
		t.Error("next run should be in the future")
	}

	noNext := sched.NextRun("nonexistent")
	if noNext != nil {
		t.Error("expected nil for nonexistent job")
	}
	sched.Stop()
}

func TestNextRunBeforeStart(t *testing.T) {
	s := testStore(t)
	sched := NewScheduler(s, &mockEngine{}, &mockHub{}, &mockAgents{}, &mockModels{}, "/tmp")
	// cron is nil — should return nil
	if sched.NextRun("any") != nil {
		t.Error("expected nil before Start")
	}
}

func TestSetFlags(t *testing.T) {
	s := testStore(t)
	sched := NewScheduler(s, &mockEngine{}, &mockHub{}, &mockAgents{}, &mockModels{}, "/tmp")

	// No flag checker = always enabled
	if !sched.isFlagEnabled() {
		t.Error("expected enabled when no flag checker set")
	}

	sched.SetFlags(&mockFlags{enabled: false}, "test-flag")
	if sched.isFlagEnabled() {
		t.Error("expected disabled after setting flag to false")
	}

	sched.SetFlags(&mockFlags{enabled: true}, "test-flag")
	if !sched.isFlagEnabled() {
		t.Error("expected enabled after setting flag to true")
	}
}

func TestAddJobInvalidTimezone(t *testing.T) {
	s := testStore(t)
	sched := NewScheduler(s, &mockEngine{}, &mockHub{}, &mockAgents{}, &mockModels{}, "/tmp")
	sched.Start(context.Background())

	job := &Cronjob{
		ID:       "bad-tz",
		Name:     "bad tz",
		AgentID:  "a1",
		Prompt:   "p",
		Schedule: "*/5 * * * *",
		Timezone: "Invalid/Timezone",
		Enabled:  true,
	}
	_ = s.Create(job)
	sched.AddJob(context.Background(), job)

	// Should still register (falls back to UTC)
	if len(sched.entries) != 1 {
		t.Errorf("expected 1 entry with fallback TZ, got %d", len(sched.entries))
	}
	sched.Stop()
}

func TestDoubleStop(t *testing.T) {
	s := testStore(t)
	sched := NewScheduler(s, &mockEngine{}, &mockHub{}, &mockAgents{}, &mockModels{}, "/tmp")
	sched.Start(context.Background())
	sched.Stop()
	// Should not panic on double stop
	sched.Stop()
}

func TestDoubleStart(t *testing.T) {
	s := testStore(t)
	seedJob(t, s)
	sched := NewScheduler(s, &mockEngine{}, &mockHub{}, &mockAgents{}, &mockModels{}, "/tmp")
	sched.Start(context.Background())
	// Starting again should re-init cleanly
	sched.Start(context.Background())
	if len(sched.entries) != 1 {
		t.Errorf("expected 1 entry after re-start, got %d", len(sched.entries))
	}
	sched.Stop()
}

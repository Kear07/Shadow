package cronjob

import (
	"context"
	"log/slog"
	"sync"
	"time"

	cron "github.com/robfig/cron/v3"
)

// EngineRunner is the minimal interface the scheduler needs from the engine.
type EngineRunner interface {
	RunSubAgentWithConfig(ctx context.Context, prompt, agentConfigJSON, parentSessionID, directory, modelID, providerID, description, toolCallID string) (resultText string, sessionID string, err error)
	IsActive() bool
}

// SSEBroadcaster is the minimal interface for sending SSE events.
type SSEBroadcaster interface {
	BroadcastRaw(directory string, event any)
}

// FlagChecker is the minimal interface for checking feature flags.
type FlagChecker interface {
	IsEnabled(name string) bool
}

// AgentResolver looks up an agent by ID for config serialization.
type AgentResolver interface {
	GetAgentConfig(id string) (configJSON string, name string, emoji string, err error)
}

// ModelResolver returns the default provider/model when a cronjob has no model override.
type ModelResolver interface {
	DefaultProviderID() string
	DefaultModelID() string
}

const stopTimeout = 30 * time.Second

// Scheduler manages cron-based execution of agent tasks.
type Scheduler struct {
	cron    *cron.Cron
	store   *Store
	engine  EngineRunner
	hub     SSEBroadcaster
	agents  AgentResolver
	models  ModelResolver
	dir     string

	entries map[string]cron.EntryID   // cronjobID -> cron entryID
	running map[string]struct{}       // single-flight per cronjob
	mu      sync.Mutex

	flag   *flagWithKey
	cancel context.CancelFunc // cancels lifecycle context on Stop
	execCtxFn func() context.Context // returns current lifecycle context
}

type flagWithKey struct {
	checker FlagChecker
	key     string
}

// NewScheduler creates a Scheduler. Call Start to begin scheduling.
func NewScheduler(store *Store, engine EngineRunner, hub SSEBroadcaster, agents AgentResolver, models ModelResolver, dir string) *Scheduler {
	ctx, cancel := context.WithCancel(context.Background())
	return &Scheduler{
		store:     store,
		engine:    engine,
		hub:       hub,
		agents:    agents,
		models:    models,
		dir:       dir,
		entries:   make(map[string]cron.EntryID),
		running:   make(map[string]struct{}),
		cancel:    cancel,
		execCtxFn: func() context.Context { return ctx },
	}
}

// SetFlags injects a feature flag checker and the flag key to gate execution.
func (s *Scheduler) SetFlags(checker FlagChecker, key string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.flag = &flagWithKey{checker: checker, key: key}
}

// Start loads all enabled cronjobs from the DB and begins scheduling.
// Job execution uses an internal context that is cancelled on Stop.
// The passed context is currently unused and kept for API compatibility.
func (s *Scheduler) Start(_ context.Context) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.cancel != nil {
		s.cancel()
	}
	if s.cron != nil {
		s.cron.Stop()
	}

	ctx, cancel := context.WithCancel(context.Background())
	s.cancel = cancel
	s.execCtxFn = func() context.Context { return ctx }

	s.cron = cron.New(cron.WithParser(
		cron.NewParser(cron.Minute | cron.Hour | cron.Dom | cron.Month | cron.Dow | cron.Descriptor),
	))

	jobs, err := s.store.List()
	if err != nil {
		slog.Error("cronjob: failed to load jobs", "err", err)
		return
	}

	for _, job := range jobs {
		if !job.Enabled {
			continue
		}
		s.addJobLocked(job)
	}

	s.cron.Start()
	slog.Info("cronjob: scheduler started", "jobs", len(s.entries))
}

// Stop gracefully shuts down the scheduler with a timeout.
func (s *Scheduler) Stop() {
	s.mu.Lock()

	if s.cancel != nil {
		s.cancel()
		s.cancel = nil
	}

	// Copy and nil the cron pointer under lock, then release the mutex
	// before waiting. Running jobs hold s.mu in their deferred cleanup,
	// so waiting while holding the lock would cause a deadlock.
	c := s.cron
	s.cron = nil
	s.entries = make(map[string]cron.EntryID)
	s.mu.Unlock()

	if c != nil {
		stopCtx := c.Stop()
		select {
		case <-stopCtx.Done():
		case <-time.After(stopTimeout):
			slog.Warn("cronjob: stop timed out, some jobs may still be running")
		}
	}
}

// Sync reloads all jobs from the DB, reconciling with the cron scheduler.
func (s *Scheduler) Sync() {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.cron == nil {
		return
	}

	// Remove all existing entries
	for id, entryID := range s.entries {
		s.cron.Remove(entryID)
		delete(s.entries, id)
	}

	jobs, err := s.store.List()
	if err != nil {
		slog.Error("cronjob: sync failed to load jobs", "err", err)
		return
	}

	for _, job := range jobs {
		if !job.Enabled {
			continue
		}
		s.addJobLocked(job)
	}

	slog.Info("cronjob: synced", "active", len(s.entries))
}

// AddJob registers a single cronjob in the cron scheduler.
func (s *Scheduler) AddJob(_ context.Context, job *Cronjob) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.addJobLocked(job)
}

// RemoveJob unregisters a cronjob from the cron scheduler.
func (s *Scheduler) RemoveJob(id string) {
	s.mu.Lock()
	defer s.mu.Unlock()

	if entryID, ok := s.entries[id]; ok {
		if s.cron != nil {
			s.cron.Remove(entryID)
		}
		delete(s.entries, id)
	}
}

// NextRun returns the next scheduled execution time for a cronjob.
func (s *Scheduler) NextRun(id string) *time.Time {
	s.mu.Lock()
	entryID, ok := s.entries[id]
	c := s.cron
	s.mu.Unlock()

	if !ok || c == nil {
		return nil
	}

	entry := c.Entry(entryID)
	if entry.ID == 0 {
		return nil
	}
	next := entry.Next
	return &next
}

func (s *Scheduler) addJobLocked(job *Cronjob) {
	// Remove existing entry if re-adding
	if entryID, ok := s.entries[job.ID]; ok {
		if s.cron != nil {
			s.cron.Remove(entryID)
		}
		delete(s.entries, job.ID)
	}

	loc, err := time.LoadLocation(job.Timezone)
	if err != nil {
		slog.Warn("cronjob: invalid timezone, using UTC", "job", job.Name, "tz", job.Timezone)
		loc = time.UTC
	}

	schedule := "CRON_TZ=" + loc.String() + " " + job.Schedule
	jobCopy := *job // capture by value

	entryID, err := s.cron.AddFunc(schedule, func() {
		s.execute(s.execCtxFn(), &jobCopy)
	})
	if err != nil {
		slog.Error("cronjob: failed to register schedule", "job", job.Name, "schedule", job.Schedule, "err", err)
		return
	}

	s.entries[job.ID] = entryID
	slog.Info("cronjob: registered", "job", job.Name, "schedule", job.Schedule, "tz", job.Timezone)
}

func (s *Scheduler) isFlagEnabled() bool {
	s.mu.Lock()
	f := s.flag
	s.mu.Unlock()

	if f == nil {
		return true // no flag checker = always enabled
	}
	return f.checker.IsEnabled(f.key)
}

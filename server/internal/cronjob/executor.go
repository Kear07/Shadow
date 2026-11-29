package cronjob

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/google/uuid"
)

const (
	maxConcurrent  = 3
	defaultTimeout = 10 * time.Minute
)

func (s *Scheduler) execute(ctx context.Context, job *Cronjob) {
	log := slog.With("cronjob", job.Name, "id", job.ID)

	if !s.preflightChecks(job) {
		return
	}

	if reason := s.acquireSlot(job.ID); reason != "" {
		s.recordSkip(job, reason)
		return
	}

	defer s.releaseSlot(job.ID)

	// Resolve agent
	agentConfigJSON, agentName, _, agentErr := s.agents.GetAgentConfig(job.AgentID)
	if agentErr != nil {
		log.Error("agent not found", "agentId", job.AgentID, "err", agentErr)
		s.recordError(job, fmt.Sprintf("agent not found: %v", agentErr))
		return
	}

	// Create run record
	run := &Run{
		ID:        uuid.New().String(),
		CronjobID: job.ID,
		Status:    StatusRunning,
		StartedAt: time.Now().UTC(),
	}
	if err := s.store.CreateRun(run); err != nil {
		log.Error("failed to create run record", "err", err)
		return
	}

	s.broadcastStarted(job, run, agentName)
	log.Info("executing", "agentName", agentName)

	result, sessionID, execErr := s.runJob(ctx, job, agentConfigJSON)

	s.finalizeRun(run, sessionID, result, execErr)

	if err := s.store.UpdateRun(run); err != nil {
		log.Error("failed to update run", "err", err)
	}

	s.broadcastFinished(job, run, sessionID)
	log.Info("finished", "status", run.Status, "durationMs", run.DurationMs)
}

// preflightChecks validates the job is eligible to run (flag enabled, job enabled).
func (s *Scheduler) preflightChecks(job *Cronjob) bool {
	if !s.isFlagEnabled() {
		s.recordSkip(job, "feature-flag-disabled")
		return false
	}

	fresh, err := s.store.Get(job.ID)
	if err != nil {
		s.recordError(job, fmt.Sprintf("failed to reload job: %v", err))
		return false
	}
	if !fresh.Enabled {
		s.recordSkip(job, "disabled")
		return false
	}

	return true
}

// acquireSlot atomically checks single-flight and concurrency limits,
// then marks the job as running. Returns empty string on success, or
// a skip reason on failure.
func (s *Scheduler) acquireSlot(jobID string) string {
	s.mu.Lock()
	defer s.mu.Unlock()

	if _, held := s.running[jobID]; held {
		return "already-executing"
	}
	if len(s.running) >= maxConcurrent {
		return "max-concurrent-reached"
	}
	s.running[jobID] = struct{}{}
	return ""
}

// releaseSlot removes the job from the running set.
func (s *Scheduler) releaseSlot(jobID string) {
	s.mu.Lock()
	delete(s.running, jobID)
	s.mu.Unlock()
}

// runJob executes the sub-agent with the appropriate timeout and model.
func (s *Scheduler) runJob(ctx context.Context, job *Cronjob, agentConfigJSON string) (string, string, error) {
	timeout := defaultTimeout
	if job.MaxDurationS > 0 {
		timeout = time.Duration(job.MaxDurationS) * time.Second
	}
	execCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	modelID, providerID := parseModel(job.Model)
	if providerID == "" && s.models != nil {
		providerID = s.models.DefaultProviderID()
	}
	if modelID == "" && s.models != nil {
		modelID = s.models.DefaultModelID()
	}

	return s.engine.RunSubAgentWithConfig(
		execCtx,
		job.Prompt,
		agentConfigJSON,
		"",      // parentSessionID: root-level
		s.dir,
		modelID,
		providerID,
		"cronjob: " + job.Name,
		"",      // toolCallID: not a tool call
	)
}

// finalizeRun populates the run's final status, timing and summary.
func (s *Scheduler) finalizeRun(run *Run, sessionID, result string, execErr error) {
	run.SessionID = sessionID
	now := time.Now().UTC()
	run.FinishedAt = &now
	run.DurationMs = now.Sub(run.StartedAt).Milliseconds()

	switch {
	case execErr != nil && errors.Is(execErr, context.DeadlineExceeded):
		run.Status = StatusTimeout
		run.ResultSummary = "execução excedeu o tempo limite"
	case execErr != nil:
		run.Status = StatusError
		run.ResultSummary = truncate(execErr.Error(), 500)
	default:
		run.Status = StatusCompleted
		run.ResultSummary = truncate(result, 500)
	}
}

// broadcastStarted emits a cronjob.started SSE event.
func (s *Scheduler) broadcastStarted(job *Cronjob, run *Run, agentName string) {
	s.broadcast("cronjob.started", map[string]string{
		"cronjobId": job.ID,
		"runId":     run.ID,
		"name":      job.Name,
		"agentName": agentName,
	})
}

// broadcastFinished emits a cronjob.completed or cronjob.error SSE event.
func (s *Scheduler) broadcastFinished(job *Cronjob, run *Run, sessionID string) {
	eventType := "cronjob.completed"
	if run.Status == StatusError || run.Status == StatusTimeout {
		eventType = "cronjob.error"
	}
	s.broadcast(eventType, map[string]interface{}{
		"cronjobId":  job.ID,
		"runId":      run.ID,
		"name":       job.Name,
		"sessionId":  sessionID,
		"status":     string(run.Status),
		"summary":    run.ResultSummary,
		"durationMs": run.DurationMs,
	})
}

// RunNow triggers an immediate execution of a cronjob, ignoring its schedule.
func (s *Scheduler) RunNow(_ context.Context, id string) (*Run, error) {
	job, err := s.store.Get(id)
	if err != nil {
		return nil, fmt.Errorf("cronjob not found: %w", err)
	}

	go s.execute(s.execCtxFn(), job)

	// Return a pending run placeholder (the actual run is created async)
	return &Run{
		CronjobID: id,
		Status:    StatusRunning,
		StartedAt: time.Now().UTC(),
	}, nil
}

func (s *Scheduler) recordSkip(job *Cronjob, reason string) {
	now := time.Now().UTC()
	run := &Run{
		ID:            uuid.New().String(),
		CronjobID:     job.ID,
		Status:        StatusSkipped,
		SkipReason:    reason,
		StartedAt:     now,
		FinishedAt:    &now,
	}
	if err := s.store.CreateRun(run); err != nil {
		slog.Error("cronjob: failed to record skip", "job", job.Name, "err", err)
	}
	s.broadcast("cronjob.skipped", map[string]string{
		"cronjobId": job.ID,
		"runId":     run.ID,
		"reason":    reason,
	})
}

func (s *Scheduler) recordError(job *Cronjob, msg string) {
	now := time.Now().UTC()
	run := &Run{
		ID:            uuid.New().String(),
		CronjobID:     job.ID,
		Status:        StatusError,
		ResultSummary: msg,
		StartedAt:     now,
		FinishedAt:    &now,
	}
	if err := s.store.CreateRun(run); err != nil {
		slog.Error("cronjob: failed to record error", "job", job.Name, "err", err)
	}
	s.broadcast("cronjob.error", map[string]string{
		"cronjobId": job.ID,
		"runId":     run.ID,
		"name":      job.Name,
		"error":     msg,
	})
}

func (s *Scheduler) broadcast(eventType string, props interface{}) {
	if s.hub == nil {
		return
	}
	s.hub.BroadcastRaw(s.dir, struct {
		Type       string      `json:"type"`
		Properties interface{} `json:"properties"`
	}{
		Type:       eventType,
		Properties: props,
	})
}

// parseModel splits "provider/model" into (model, provider).
// If no slash, returns (input, "").
func parseModel(model string) (modelID, providerID string) {
	if model == "" {
		return "", ""
	}
	parts := strings.SplitN(model, "/", 2)
	if len(parts) == 2 {
		return parts[1], parts[0]
	}
	return model, ""
}

func truncate(s string, maxLen int) string {
	runes := []rune(s)
	if len(runes) <= maxLen {
		return s
	}
	return string(runes[:maxLen-3]) + "..."
}

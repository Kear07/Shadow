package workflow

import (
	"context"
	"encoding/json"
	"fmt"
	"errors"
	"strconv"
	"hash/fnv"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/kear07/ghost-server/internal/session"
)

// Sentinel errors for workflow operations.
var (
	ErrRunNotFound       = errors.New("run not found")
	ErrWorkflowNotFound  = errors.New("workflow not found")
	ErrInvalidRunStatus  = errors.New("invalid run status for this operation")
)

// Event type constants for SSE broadcasts and telemetry (step-level).
// Workflow-level events are defined in models.go.
const (
	eventStepStarted   = "workflow.step.started"
	eventStepFailed    = "workflow.step.failed"
	eventStepCompleted = "workflow.step.completed"
	eventStepRetried   = "workflow.step.retried"
	eventStepBack      = "workflow.step.back"
	eventStepAdvance   = "workflow.step.advance"
	eventWorkflowStarted = "workflow.started"
)

// ─── Dependencies (ISP interfaces) ──────────────────────────────────

// EnginePromptWaiter executes a prompt and blocks until completion.
type EnginePromptWaiter interface {
	PromptAndWait(ctx context.Context, sessionID, directory string, body json.RawMessage) error
	Abort(sessionID string)
}

// SessionCreator creates sessions in shadow.db.
type SessionCreator interface {
	CreateSession(s *session.Session) error
	CreateAgentSession(sess *session.Session, agentID, role string) error
	GetAgent(id string) (*session.Agent, error)
	GetMessages(sessionID string) ([]*session.Message, error)
	GetParts(messageID string) ([]*session.Part, error)
}

// Broadcaster emits SSE events. Decoupled from api.SSEHub to avoid import cycles.
type Broadcaster interface {
	BroadcastEvent(directory, eventType string, properties map[string]any)
}

// MemoryStore provides memory persistence for workflow learnings.
// Optional — nil-safe. When nil, memory extraction and injection are skipped.
type MemoryStore interface {
	SaveMemory(sessionID, memType, content, tags string) error
	SearchMemories(query, memType string, limit int) ([]MemoryEntry, error)
}

// TelemetryEmitter emits workflow telemetry to Thundera.
// Optional — nil-safe. When nil, telemetry is silently skipped.
type TelemetryEmitter interface {
	TrackLog(message, severity, sessionID, module string, attrs map[string]string)
	Count(name string, value float64, attrs map[string]string)
	Histogram(name string, values []float64, attrs map[string]string)
}

// MemoryEntry is a minimal view of a memory record.
type MemoryEntry struct {
	Content string
	Type    string
	Tags    string
}

// ─── Service ─────────────────────────────────────────────────────────

// Service orchestrates workflow definitions and runs.
type Service struct {
	store     Store
	sessions  SessionCreator
	engine    EnginePromptWaiter
	hub       Broadcaster
	memory    MemoryStore       // optional — nil-safe
	telemetry TelemetryEmitter  // optional — nil-safe

	active map[string]context.CancelFunc
	mu     sync.Mutex

	// runDirBase overrides the base directory for run isolation.
	// When empty (production), uses ~/workflow-runs/.
	// Tests set this to a temp directory to avoid polluting $HOME.
	runDirBase string

	// onRunDone is a test hook called when a runLoop goroutine finishes.
	// Production code leaves this nil. Tests set it to synchronize without time.Sleep.
	onRunDone func(runID string)
}

// NewService creates a WorkflowService.
// memory and telemetry are optional — pass nil to disable.
func NewService(store Store, sessions SessionCreator, engine EnginePromptWaiter, hub Broadcaster, memory MemoryStore) *Service {
	return &Service{
		store:    store,
		sessions: sessions,
		engine:   engine,
		hub:      hub,
		memory:   memory,
		active:   make(map[string]context.CancelFunc),
	}
}

// SetTelemetry sets the telemetry emitter. Call after NewService, before any runs.
func (s *Service) SetTelemetry(t TelemetryEmitter) {
	s.telemetry = t
}

// ─── Definitions CRUD ────────────────────────────────────────────────

func (s *Service) CreateWorkflow(ctx context.Context, req CreateWorkflowRequest) (*WorkflowDefinition, error) {
	if req.Name == "" {
		return nil, fmt.Errorf("name is required")
	}
	if len(req.Steps) == 0 {
		return nil, fmt.Errorf("at least one step is required")
	}

	now := time.Now().UTC()
	def := &WorkflowDefinition{
		ID:          uuid.New().String(),
		Name:        req.Name,
		Description: req.Description,
		Steps:       req.Steps,
		CreatedAt:   now,
		UpdatedAt:   now,
	}

	// Validate groups are contiguous
	groupLastIndex := map[string]int{}
	for i, step := range req.Steps {
		if step.Group != "" {
			if lastIdx, seen := groupLastIndex[step.Group]; seen && lastIdx != i-1 {
				return nil, fmt.Errorf("grupo '%s' deve ser contíguo (encontrado em índices %d e %d com gap)", step.Group, lastIdx, i)
			}
			groupLastIndex[step.Group] = i
		}
	}

	// Ensure each step has an ID
	for i := range def.Steps {
		if def.Steps[i].ID == "" {
			def.Steps[i].ID = uuid.New().String()
		}
		if def.Steps[i].MaxIterations < 1 {
			def.Steps[i].MaxIterations = 1
		}
	}

	if err := s.store.CreateDefinition(ctx, def); err != nil {
		return nil, fmt.Errorf("create workflow: %w", err)
	}
	return def, nil
}

func (s *Service) GetWorkflow(ctx context.Context, id string) (*WorkflowDefinition, error) {
	return s.store.GetDefinition(ctx, id)
}

func (s *Service) ListWorkflows(ctx context.Context) ([]*WorkflowDefinition, error) {
	return s.store.ListDefinitions(ctx)
}

func (s *Service) UpdateWorkflow(ctx context.Context, id string, req UpdateWorkflowRequest) error {
	return s.store.UpdateDefinition(ctx, id, &req)
}

func (s *Service) DeleteWorkflow(ctx context.Context, id string) error {
	return s.store.DeleteDefinition(ctx, id)
}

func (s *Service) DuplicateWorkflow(ctx context.Context, id string) (*WorkflowDefinition, error) {
	original, err := s.store.GetDefinition(ctx, id)
	if err != nil || original == nil {
		return nil, fmt.Errorf("workflow not found: %s", id)
	}

	// Deep copy steps with new IDs
	newSteps := make([]WorkflowStep, len(original.Steps))
	for i, step := range original.Steps {
		newSteps[i] = step
		newSteps[i].ID = uuid.New().String()
	}

	return s.CreateWorkflow(ctx, CreateWorkflowRequest{
		Name:        original.Name + " (cópia)",
		Description: original.Description,
		Steps:       newSteps,
	})
}

// ─── Run Management ──────────────────────────────────────────────────

func (s *Service) StartRun(ctx context.Context, workflowID, task, directory string) (*WorkflowRunWithSteps, error) {
	def, err := s.store.GetDefinition(ctx, workflowID)
	if err != nil || def == nil {
		return nil, fmt.Errorf("workflow not found: %s", workflowID)
	}
	if task == "" {
		return nil, fmt.Errorf("task is required")
	}

	now := time.Now().UTC()
	runID := uuid.New().String()

	// ── Create isolated output directory for this run ──
	// Files generated by the workflow go here, NOT in the project directory.
	// The engine's working directory stays as the user's project directory.
	runDir := s.resolveRunDirectory(runID)
	if err := os.MkdirAll(runDir, 0o750); err != nil {
		return nil, fmt.Errorf("create run directory: %w", err)
	}

	run := &WorkflowRun{
		ID:               runID,
		WorkflowID:       workflowID,
		WorkflowName:     def.Name,
		Status:           RunStatusRunning,
		Task:             task,
		Directory:        runDir,
		CurrentStepIndex: 0,
		TotalIterations:  0,
		StartedAt:        now,
	}

	// Create step runs
	steps := make([]StepRun, len(def.Steps))
	for i, step := range def.Steps {
		steps[i] = StepRun{
			ID:            uuid.New().String(),
			RunID:         run.ID,
			StepIndex:     i,
			StepID:        step.ID,
			Status:        StepPending,
			Iteration:     0,
			Output:        "",
			OutputHistory: []OutputHistoryEntry{},
			Events:        []StepEvent{},
		}
	}

	if err := s.store.CreateRun(ctx, run, steps); err != nil {
		return nil, fmt.Errorf("create run: %w", err)
	}

	result := &WorkflowRunWithSteps{WorkflowRun: *run, Steps: steps}

	// Register cancel and launch goroutine.
	// Background context is intentional: runLoop is a long-running goroutine that
	// must outlive the HTTP request that started the run.
	runCtx, cancel := context.WithCancel(context.Background()) //nolint:gosec // G118: cancel stored in s.active and called in CancelRun; background ctx intentional — runLoop outlives HTTP request
	s.mu.Lock()
	s.active[run.ID] = cancel
	s.mu.Unlock()

	// Use the original project directory for engine execution (tools, project
	// instructions, MCP routing). The isolated runDir is injected into the
	// step prompt as output context — not used as working directory.
	workingDir := directory
	if workingDir == "" {
		workingDir = runDir // fallback if no project directory was provided
	}

	s.broadcast(workingDir, eventWorkflowStarted, map[string]any{
		"runId":        run.ID,
		"workflowId":   workflowID,
		"workflowName": def.Name,
		"task":         task,
		"directory":    runDir,
	})

	s.trackLog("workflow.run.started", "INFO", "workflow", map[string]string{
		"run_id":        run.ID,
		"workflow_id":   workflowID,
		"workflow_name": def.Name,
		"total_steps":   strconv.Itoa(len(def.Steps)),
	})
	s.trackCount("workflow.run.started", map[string]string{
		"workflow_name": def.Name,
		"total_steps":   strconv.Itoa(len(def.Steps)),
	})

	go s.runLoop(runCtx, run.ID, def, task, workingDir, runDir)

	return result, nil
}

// resolveRunDirectory returns the path for an isolated workflow run directory.
// Layout: {base}/workflow-runs/{runID}/
// In production, base is $HOME. Tests can override via s.runDirBase.
func (s *Service) resolveRunDirectory(runID string) string {
	base := s.runDirBase
	if base == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			home = os.TempDir()
		}
		base = home
	}
	return filepath.Join(base, "workflow-runs", runID)
}

func (s *Service) CancelRun(ctx context.Context, runID string) error {
	s.mu.Lock()
	cancel, ok := s.active[runID]
	s.mu.Unlock()

	if ok {
		cancel()
	}

	// Also abort any active engine session for the current step
	run, err := s.store.GetRun(ctx, runID)
	if err != nil || run == nil {
		return err
	}
	if run.Status == RunStatusRunning {
		currentStep := run.Steps[run.CurrentStepIndex]
		if currentStep.SessionID != "" {
			s.engine.Abort(currentStep.SessionID)
		}
	}

	return s.finishRun(ctx, runID, RunStatusCancelled, "Cancelado pelo usuário", "")
}

func (s *Service) GetRun(ctx context.Context, id string) (*WorkflowRunWithSteps, error) {
	return s.store.GetRun(ctx, id)
}

func (s *Service) ListRuns(ctx context.Context, workflowID string) ([]*WorkflowRun, error) {
	return s.store.ListRuns(ctx, workflowID)
}

func (s *Service) ListAllRuns(ctx context.Context, limit, offset int) ([]*WorkflowRun, int, error) {
	return s.store.ListAllRuns(ctx, limit, offset)
}

func (s *Service) DeleteRun(ctx context.Context, id string) error {
	return s.store.DeleteRun(ctx, id)
}

func (s *Service) CleanStaleRuns(ctx context.Context) (int, error) {
	return s.store.CleanStaleRuns(ctx, 30*60) // 30 min
}

// ─── Resume / Restart ─────────────────────────────────────────────

// ResumeRun resumes a failed run from the step that failed.
// Completed steps are preserved — only the failed step and subsequent ones are re-executed.
func (s *Service) ResumeRun(ctx context.Context, runID string) (*WorkflowRunWithSteps, error) {
	run, err := s.store.GetRun(ctx, runID)
	if err != nil {
		return nil, fmt.Errorf("get run: %w", err)
	}
	if run == nil {
		return nil, fmt.Errorf("%w: %s", ErrRunNotFound, runID)
	}
	if run.Status != RunStatusFailed && run.Status != RunStatusCancelled {
		return nil, fmt.Errorf("%w: only failed or cancelled runs can be resumed (current: %s)", ErrInvalidRunStatus, run.Status)
	}

	// Find the first failed step — resume from there
	fromStep := len(run.Steps) // fallback: last+1
	for i, sr := range run.Steps {
		if sr.Status == StepFailed || sr.Status == StepRunning || sr.Status == StepPending {
			fromStep = i
			break
		}
	}
	if fromStep >= len(run.Steps) {
		// No failed step found — resume from currentStepIndex
		fromStep = run.CurrentStepIndex
	}

	return s.resumeRunFrom(ctx, run, fromStep, eventWorkflowResumed)
}

// RestartRun restarts a failed run from the beginning.
// All step outputs are archived to history and all steps are re-executed.
func (s *Service) RestartRun(ctx context.Context, runID string) (*WorkflowRunWithSteps, error) {
	run, err := s.store.GetRun(ctx, runID)
	if err != nil {
		return nil, fmt.Errorf("get run: %w", err)
	}
	if run == nil {
		return nil, fmt.Errorf("%w: %s", ErrRunNotFound, runID)
	}
	if run.Status != RunStatusFailed && run.Status != RunStatusCancelled {
		return nil, fmt.Errorf("%w: only failed or cancelled runs can be restarted (current: %s)", ErrInvalidRunStatus, run.Status)
	}

	if err := s.store.ResetRunForRestart(ctx, runID); err != nil {
		return nil, fmt.Errorf("reset run for restart: %w", err)
	}

	// Reload the updated run
	updated, err := s.store.GetRun(ctx, runID)
	if err != nil || updated == nil {
		return nil, fmt.Errorf("reload run after restart: %w", err)
	}

	return s.launchResumedRun(ctx, updated, 0, eventWorkflowRestarted)
}

// resumeRunFrom resets the run from a specific step and relaunches the run loop.
func (s *Service) resumeRunFrom(ctx context.Context, run *WorkflowRunWithSteps, fromStep int, sseEvent string) (*WorkflowRunWithSteps, error) {
	if err := s.store.ResetRunForResume(ctx, run.ID, fromStep); err != nil {
		return nil, fmt.Errorf("reset run for resume: %w", err)
	}

	updated, err := s.store.GetRun(ctx, run.ID)
	if err != nil || updated == nil {
		return nil, fmt.Errorf("reload run after resume: %w", err)
	}

	return s.launchResumedRun(ctx, updated, fromStep, sseEvent)
}

// launchResumedRun starts the run loop for a resumed/restarted run.
func (s *Service) launchResumedRun(_ context.Context, run *WorkflowRunWithSteps, startFromIndex int, sseEvent string) (*WorkflowRunWithSteps, error) {
	def, err := s.store.GetDefinition(context.Background(), run.WorkflowID)
	if err != nil || def == nil {
		return nil, fmt.Errorf("workflow definition not found: %s", run.WorkflowID)
	}

	// Resolve the working directory. The run.Directory is the isolated output dir.
	// We need the project directory — but it's not stored on the run.
	// Use runDir as working dir (same fallback as StartRun when directory is empty).
	workingDir := run.Directory

	runCtx, cancel := context.WithCancel(context.Background()) //nolint:gosec // G118: background ctx intentional — runLoop outlives HTTP request
	s.mu.Lock()
	s.active[run.ID] = cancel
	s.mu.Unlock()

	s.broadcast(workingDir, sseEvent, map[string]any{
		"runId":          run.ID,
		"workflowId":     run.WorkflowID,
		"workflowName":   run.WorkflowName,
		"fromStepIndex":  startFromIndex,
		"status":         string(run.Status),
	})

	s.trackLog("workflow.run."+sseEvent, "INFO", "workflow", map[string]string{
		"run_id":          run.ID,
		"workflow_name":   run.WorkflowName,
		"from_step_index": strconv.Itoa(startFromIndex),
	})
	s.trackCount("workflow.run."+sseEvent, map[string]string{
		"workflow_name": run.WorkflowName,
	})

	// Collect previousOutput from the last completed step before startFromIndex
	previousOutput := ""
	for i := startFromIndex - 1; i >= 0; i-- {
		if run.Steps[i].Status == StepDone && run.Steps[i].Output != "" {
			previousOutput = run.Steps[i].Output
			break
		}
	}

	go s.runLoopFrom(runCtx, run.ID, def, run.Task, workingDir, run.Directory, startFromIndex, previousOutput)

	return run, nil
}

// runLoopFrom is the same as runLoop but starts from a specific step index with pre-existing output.
func (s *Service) runLoopFrom(ctx context.Context, runID string, workflow *WorkflowDefinition, task, directory, runDir string, startFromIndex int, previousOutput string) {
	defer s.cleanupRun(runID)

	log := slog.With("runId", runID, "workflow", workflow.Name, "resumeFrom", startFromIndex)
	log.Info("workflow run resumed")

	s.startHeartbeat(ctx, runID, directory)

	run, err := s.store.GetRun(ctx, runID)
	if err != nil || run == nil {
		log.Error("failed to load run", "err", err)
		return
	}

	state := &loopState{
		stepIndex:      startFromIndex,
		previousOutput: previousOutput,
		run:            run,
	}

	for state.stepIndex < len(workflow.Steps) {
		if ctx.Err() != nil {
			log.Info("workflow cancelled")
			return
		}
		action := s.processStep(ctx, log, runID, workflow, task, directory, runDir, state)
		if action == loopStop {
			return
		}
	}

	s.finishRun(ctx, runID, RunStatusDone, "", directory) //nolint:errcheck // best-effort on completion
	log.Info("workflow run completed (resumed)")
}

// ─── Run Loop (goroutine) ────────────────────────────────────────────

func (s *Service) runLoop(ctx context.Context, runID string, workflow *WorkflowDefinition, task, directory, runDir string) {
	defer s.cleanupRun(runID)

	log := slog.With("runId", runID, "workflow", workflow.Name)
	log.Info("workflow run started")

	s.startHeartbeat(ctx, runID, directory)

	run, err := s.store.GetRun(ctx, runID)
	if err != nil || run == nil {
		log.Error("failed to load run", "err", err)
		return
	}

	state := &loopState{
		stepIndex:      run.CurrentStepIndex,
		previousOutput: "",
		run:            run,
	}

	for state.stepIndex < len(workflow.Steps) {
		if ctx.Err() != nil {
			log.Info("workflow cancelled")
			return
		}
		action := s.processStep(ctx, log, runID, workflow, task, directory, runDir, state)
		if action == loopStop {
			return
		}
	}

	s.finishRun(ctx, runID, RunStatusDone, "", directory) //nolint:errcheck // best-effort on completion
	log.Info("workflow run completed")
}

// loopState holds mutable state across loop iterations.
type loopState struct {
	stepIndex      int
	previousOutput string
	run            *WorkflowRunWithSteps
}

type loopAction int

const (
	loopContinue loopAction = iota
	loopStop
)

// processStep handles one iteration of the run loop. Returns loopStop to terminate.
func (s *Service) processStep(ctx context.Context, log *slog.Logger, runID string, workflow *WorkflowDefinition, task, directory, runDir string, st *loopState) loopAction {
	if s.checkIterationLimit(ctx, log, runID, st.run, st.stepIndex, directory) {
		return loopStop
	}

	step := workflow.Steps[st.stepIndex]
	totalSteps := len(workflow.Steps)
	log.Info("runLoop: processing step",
		"stepIndex", st.stepIndex, "role", step.Role,
		"directory", directory, "totalIterations", st.run.TotalIterations,
	)

	// Parallel group
	if step.Group != "" {
		return s.processParallelStep(ctx, runID, st, workflow, totalSteps, task, directory, runDir)
	}

	// Sequential step
	output, signal, _, err := s.executeSingleStep(ctx, runID, st.run, workflow, step, st.stepIndex, task, st.previousOutput, directory, false, runDir)
	if err != nil {
		return loopStop
	}

	action := s.handleSignal(ctx, log, runID, st.run, workflow, st.stepIndex, signal, directory)
	switch action.kind {
	case signalReturn:
		return loopStop
	case signalContinue:
		st.run = s.reloadRun(ctx, st.run, runID)
		if action.targetStep >= 0 {
			st.stepIndex = action.targetStep
		}
		return loopContinue
	}

	st.previousOutput = output
	st.stepIndex++
	if st.stepIndex < totalSteps {
		s.advanceToNextStep(ctx, log, runID, st.stepIndex, directory)
		st.run = s.reloadRun(ctx, st.run, runID)
	}
	return loopContinue
}

// processParallelStep handles a parallel group within the run loop.
func (s *Service) processParallelStep(ctx context.Context, runID string, st *loopState, workflow *WorkflowDefinition, totalSteps int, task, directory, runDir string) loopAction {
	nextIndex, output, done := s.runParallelGroup(ctx, runID, st.run, workflow, st.stepIndex, totalSteps, task, st.previousOutput, directory, runDir)
	if done {
		return loopStop
	}
	st.previousOutput = output
	st.stepIndex = nextIndex
	st.run = s.reloadRun(ctx, st.run, runID)
	return loopContinue
}

// startHeartbeat launches a goroutine that periodically broadcasts run status.
func (s *Service) startHeartbeat(ctx context.Context, runID, directory string) {
	go func() {
		ticker := time.NewTicker(15 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				run, err := s.store.GetRun(ctx, runID)
				if err != nil || run == nil || run.Status != RunStatusRunning {
					return
				}
				s.broadcast(directory, "workflow.heartbeat", map[string]any{
					"runId":            runID,
					"currentStepIndex": run.CurrentStepIndex,
					"status":           string(run.Status),
				})
			}
		}
	}()
}

// checkIterationLimit returns true if the global iteration limit was exceeded (run is failed).
func (s *Service) checkIterationLimit(ctx context.Context, log *slog.Logger, runID string, run *WorkflowRunWithSteps, stepIndex int, directory string) bool {
	if run.TotalIterations <= 20 {
		return false
	}
	errMsg := "Limite de iterações do workflow atingido (20). Possível loop entre steps."
	log.Error("iteration limit exceeded", "totalIterations", run.TotalIterations)
	s.trackCount("workflow.iteration.limit", map[string]string{
		"run_id":           runID,
		"total_iterations": strconv.Itoa(run.TotalIterations),
	})
	s.failStep(ctx, runID, stepIndex, errMsg, directory)
	s.finishRun(ctx, runID, RunStatusFailed, errMsg, directory) //nolint:errcheck // best-effort
	return true
}

// runParallelGroup executes a parallel step group and returns (nextStepIndex, mergedOutput, shouldReturn).
func (s *Service) runParallelGroup(ctx context.Context, runID string, run *WorkflowRunWithSteps, workflow *WorkflowDefinition, stepIndex, totalSteps int, task, previousOutput, directory, runDir string) (int, string, bool) {
	groupEnd := stepIndex + 1
	for groupEnd < totalSteps && workflow.Steps[groupEnd].Group == workflow.Steps[stepIndex].Group {
		groupEnd++
	}

	groupSteps := workflow.Steps[stepIndex:groupEnd]
	groupOutputs, groupErr := s.executeParallelGroup(ctx, runID, run, workflow, groupSteps, stepIndex, task, previousOutput, directory, runDir)
	if groupErr != nil {
		s.finishRun(ctx, runID, RunStatusFailed, groupErr.Error(), directory) //nolint:errcheck // best-effort
		return 0, "", true
	}

	output := mergeGroupOutputs(groupOutputs, groupSteps, stepIndex)
	if groupEnd < totalSteps {
		s.store.AdvanceStep(ctx, runID, groupEnd) //nolint:errcheck // best-effort
	}
	return groupEnd, output, false
}

type signalAction struct {
	kind       signalActionKind
	targetStep int // used by signalContinue when jumping to a different step
}

type signalActionKind int

const (
	signalAdvance  signalActionKind = iota // default: advance to next step
	signalReturn                           // terminate runLoop
	signalContinue                         // continue same or different step
)

// handleSignal processes the routing signal from a step and returns what the runLoop should do.
func (s *Service) handleSignal(ctx context.Context, log *slog.Logger, runID string, run *WorkflowRunWithSteps, workflow *WorkflowDefinition, stepIndex int, signal *RoutingSignal, directory string) signalAction {
	stepRun := run.Steps[stepIndex]
	step := workflow.Steps[stepIndex]
	label := GetStepLabel(step.Role, step.CustomLabel)
	totalSteps := len(workflow.Steps)

	if signal == nil {
		s.appendEvent(ctx, runID, stepIndex, "completed", stepRun.Iteration, "")
		s.completeStep(ctx, runID, stepIndex, directory)
		return signalAction{kind: signalAdvance}
	}

	switch signal.Type {
	case SignalFail:
		return s.handleSignalFail(ctx, log, runID, stepIndex, stepRun.Iteration, signal, directory)
	case SignalDone:
		return s.handleSignalDone(ctx, log, runID, stepIndex, totalSteps, directory)
	case SignalRetry:
		return s.handleSignalRetry(ctx, log, runID, stepIndex, step, stepRun, label, signal, directory)
	case SignalBack:
		return s.handleSignalBack(ctx, log, runID, run, workflow, stepIndex, step, stepRun, label, signal, directory)
	default:
		s.appendEvent(ctx, runID, stepIndex, "completed", stepRun.Iteration, "")
		s.completeStep(ctx, runID, stepIndex, directory)
		return signalAction{kind: signalAdvance}
	}
}

func (s *Service) handleSignalFail(ctx context.Context, log *slog.Logger, runID string, stepIndex, iteration int, signal *RoutingSignal, directory string) signalAction {
	log.Warn("step signaled FAIL", "step", stepIndex, "reason", signal.Reason)
	s.appendEvent(ctx, runID, stepIndex, "failed", iteration, signal.Reason)
	s.failStep(ctx, runID, stepIndex, signal.Reason, directory)
	s.finishRun(ctx, runID, RunStatusFailed, signal.Reason, directory) //nolint:errcheck // best-effort
	return signalAction{kind: signalReturn}
}

func (s *Service) handleSignalDone(ctx context.Context, log *slog.Logger, runID string, stepIndex, totalSteps int, directory string) signalAction {
	log.Info("step signaled DONE", "step", stepIndex)
	s.completeStep(ctx, runID, stepIndex, directory)
	for i := stepIndex + 1; i < totalSteps; i++ {
		s.store.UpdateStepStatus(ctx, runID, i, StepSkipped) //nolint:errcheck // best-effort
		s.appendEvent(ctx, runID, i, "skipped", 0, "")
	}
	s.finishRun(ctx, runID, RunStatusDone, "", directory) //nolint:errcheck // best-effort
	return signalAction{kind: signalReturn}
}

func (s *Service) handleSignalRetry(ctx context.Context, log *slog.Logger, runID string, stepIndex int, step WorkflowStep, stepRun StepRun, label string, signal *RoutingSignal, directory string) signalAction {
	currentIteration := stepRun.Iteration
	if currentIteration+1 >= step.MaxIterations {
		errMsg := fmt.Sprintf("Limite de tentativas atingido (%d) — step solicitou retry mas não há mais tentativas", step.MaxIterations)
		log.Warn("max iterations reached on retry, failing", "step", stepIndex, "maxIterations", step.MaxIterations)
		s.appendEvent(ctx, runID, stepIndex, "failed", currentIteration, errMsg)
		s.failStep(ctx, runID, stepIndex, errMsg, directory)
		s.finishRun(ctx, runID, RunStatusFailed, errMsg, directory) //nolint:errcheck // best-effort
		return signalAction{kind: signalReturn}
	}

	log.Info("step retrying", "step", stepIndex, "iteration", currentIteration+1, "reason", signal.Reason)
	s.appendEvent(ctx, runID, stepIndex, "retried", currentIteration, signal.Reason)
	s.trackCount(eventStepRetried, map[string]string{
		"run_id":     runID,
		"step_index": strconv.Itoa(stepIndex),
		"iteration":  strconv.Itoa(currentIteration + 1),
		"reason":     signal.Reason,
	})
	s.store.PushStepIteration(ctx, runID, stepIndex) //nolint:errcheck // best-effort
	s.store.IncrementIterations(ctx, runID) //nolint:errcheck // best-effort
	s.store.ResetStepForRetry(ctx, runID, stepIndex, &SentBackBy{ //nolint:errcheck // best-effort
		StepIndex: stepIndex, Role: label, Reason: signal.Reason,
	})
	return signalAction{kind: signalContinue, targetStep: -1} // same stepIndex
}

func (s *Service) handleSignalBack(ctx context.Context, log *slog.Logger, runID string, run *WorkflowRunWithSteps, workflow *WorkflowDefinition, stepIndex int, step WorkflowStep, stepRun StepRun, label string, signal *RoutingSignal, directory string) signalAction {
	_ = step // used implicitly via label
	targetIndex := stepIndex - signal.StepsBack
	if targetIndex < 0 {
		targetIndex = 0
	}

	targetStep := workflow.Steps[targetIndex]
	targetIteration := run.Steps[targetIndex].Iteration
	senderRole := label
	targetRole := GetStepLabel(targetStep.Role, targetStep.CustomLabel)

	s.appendEvent(ctx, runID, stepIndex, "sent-back", stepRun.Iteration,
		fmt.Sprintf("Devolveu para %s: %s", targetRole, signal.Reason))
	s.completeStep(ctx, runID, stepIndex, directory)

	s.broadcast(directory, eventStepBack, map[string]any{
		"runId": runID, "fromStep": stepIndex, "toStep": targetIndex, "reason": signal.Reason,
	})
	s.trackCount(eventStepBack, map[string]string{
		"run_id": runID, "from_step": strconv.Itoa(stepIndex),
		"to_step": strconv.Itoa(targetIndex), "reason": signal.Reason,
	})

	if targetIteration+1 >= targetStep.MaxIterations {
		errMsg := fmt.Sprintf("Limite de tentativas atingido (%d) no step %s — devolvido por %s mas sem mais tentativas", targetStep.MaxIterations, targetRole, senderRole)
		log.Warn("max iterations reached on back target, failing", "targetStep", targetIndex, "maxIterations", targetStep.MaxIterations)
		s.appendEvent(ctx, runID, targetIndex, "failed", targetIteration, errMsg)
		s.failStep(ctx, runID, targetIndex, errMsg, directory)
		s.finishRun(ctx, runID, RunStatusFailed, errMsg, directory) //nolint:errcheck // best-effort
		return signalAction{kind: signalReturn}
	}

	s.appendEvent(ctx, runID, targetIndex, "retried", targetIteration,
		fmt.Sprintf("Devolvido por %s: %s", senderRole, signal.Reason))
	s.store.PushStepIteration(ctx, runID, targetIndex) //nolint:errcheck // best-effort
	s.store.IncrementIterations(ctx, runID) //nolint:errcheck // best-effort
	s.store.ResetStepForRetry(ctx, runID, targetIndex, &SentBackBy{ //nolint:errcheck // best-effort
		StepIndex: stepIndex, Role: senderRole, Reason: signal.Reason,
	})
	s.store.AdvanceStep(ctx, runID, targetIndex) //nolint:errcheck // best-effort
	return signalAction{kind: signalContinue, targetStep: targetIndex}
}

// reloadRun fetches the latest run state from the store. Falls back to the previous state on error.
func (s *Service) reloadRun(ctx context.Context, current *WorkflowRunWithSteps, runID string) *WorkflowRunWithSteps {
	updated, _ := s.store.GetRun(ctx, runID)
	if updated != nil {
		return updated
	}
	return current
}

// advanceToNextStep updates the store and broadcasts the step advance event.
func (s *Service) advanceToNextStep(ctx context.Context, log *slog.Logger, runID string, stepIndex int, directory string) {
	s.store.AdvanceStep(ctx, runID, stepIndex) //nolint:errcheck // best-effort
	log.Info("runLoop: advancing to next step", "nextStepIndex", stepIndex)
	s.broadcast(directory, eventStepAdvance, map[string]any{
		"runId":     runID,
		"stepIndex": stepIndex,
	})
}

// ─── Single Step Execution ──────────────────────────────────────────

// executeSingleStep runs one workflow step end-to-end:
// creates session, builds prompt, calls engine, reads output, stores result.
// Returns (output, routingSignal, shouldAdvance, error).
// On error, the step and run are already marked failed — caller should return.
// parallel=true suppresses RETRY/BACK signals (treated as NEXT).
func (s *Service) executeSingleStep(
	ctx context.Context,
	runID string,
	run *WorkflowRunWithSteps,
	workflow *WorkflowDefinition,
	step WorkflowStep,
	stepIndex int,
	task string,
	previousOutput string,
	directory string,
	parallel bool,
	runDir string,
) (string, *RoutingSignal, bool, error) {
	log := slog.With("runId", runID, "step", stepIndex)
	label := GetStepLabel(step.Role, step.CustomLabel)
	totalSteps := len(workflow.Steps)
	stepRun := run.Steps[stepIndex]

	// ── Create session if needed ──
	sessionID := stepRun.SessionID
	if sessionID == "" {
		var createErr error
		sessionID, createErr = s.createStepSession(ctx, step, workflow.Name, stepIndex, runID)
		if createErr != nil {
			log.Error("failed to create step session", "err", createErr)
			s.failStep(ctx, runID, stepIndex, createErr.Error(), directory)
			if !parallel {
				s.finishRun(ctx, runID, RunStatusFailed, createErr.Error(), directory) //nolint:errcheck // best-effort
			}
			return "", nil, false, createErr
		}
		_ = s.store.SetStepSession(ctx, runID, stepIndex, sessionID, step.AgentID)
	}

	// ── Mark step started ──
	s.store.SetStepStarted(ctx, runID, stepIndex)
	s.appendEvent(ctx, runID, stepIndex, "started", stepRun.Iteration, "")

	s.broadcast(directory, eventStepStarted, map[string]any{
		"runId":     runID,
		"stepIndex": stepIndex,
		"sessionId": sessionID,
		"agentId":   step.AgentID,
		"role":      string(step.Role),
		"label":     label,
	})

	stepAttrs := map[string]string{
		"run_id":     runID,
		"step_index": strconv.Itoa(stepIndex),
		"role":       string(step.Role),
		"label":      label,
		"parallel":   strconv.FormatBool(parallel),
		"iteration":  strconv.Itoa(stepRun.Iteration),
	}
	s.trackLog(eventStepStarted, "INFO", "workflow", stepAttrs)
	s.trackCount(eventStepStarted, stepAttrs)

	stepStartTime := time.Now()

	// ── Build prompt ──
	lastAttemptOutput := ""
	if stepRun.Iteration > 0 && len(stepRun.OutputHistory) > 0 {
		lastAttemptOutput = stepRun.OutputHistory[len(stepRun.OutputHistory)-1].Output
	}

	var memories []MemoryEntry
	if s.memory != nil {
		memories, _ = s.memory.SearchMemories(
			fmt.Sprintf("workflow:%s", workflow.ID),
			"",
			10,
		)
	}

	prompt := BuildStepPrompt(
		workflow.Name, totalSteps, stepIndex, step,
		task, previousOutput,
		stepRun.Iteration, step.MaxIterations,
		lastAttemptOutput,
		memories,
		parallel,
		runDir,
	)

	// ── Execute via engine (blocking) ──
	body := map[string]any{
		"parts": []map[string]string{
			{"type": "text", "text": prompt},
		},
	}

	if step.ModelID != "" {
		parts := splitModelID(step.ModelID)
		body["model"] = map[string]string{
			"providerID": parts[0],
			"modelID":    parts[1],
		}
	}
	if step.ThinkingBudget != "" && step.ThinkingBudget != "off" {
		body["variant"] = step.ThinkingBudget
	}

	if info, ok := StepRoles[step.Role]; ok && info.ToolPolicy != "" && info.ToolPolicy != "full" {
		body["toolPolicy"] = info.ToolPolicy
	}

	promptBody, _ := json.Marshal(body)

	log.Info("executing step", "role", label, "session", sessionID, "parallel", parallel)

	stepTimeout := 10 * time.Minute
	maxEngineRetries := 1 // retry once if engine returns no output

	var output string
	for attempt := 0; attempt <= maxEngineRetries; attempt++ {
		if attempt > 0 {
			log.Warn("retrying step after empty output", "attempt", attempt, "step", stepIndex)
			s.appendEvent(ctx, runID, stepIndex, "retried", stepRun.Iteration,
				fmt.Sprintf("Retry automático (tentativa %d) — output vazio na tentativa anterior", attempt))
			// Create a new session for the retry to avoid stale state
			var retryErr error
			sessionID, retryErr = s.createStepSession(ctx, step, workflow.Name, stepIndex, runID)
			if retryErr != nil {
				log.Error("failed to create retry session", "err", retryErr)
				break
			}
			_ = s.store.SetStepSession(ctx, runID, stepIndex, sessionID, step.AgentID)
		}

		stepCtx, stepCancel := context.WithTimeout(ctx, stepTimeout)

		if err := s.engine.PromptAndWait(stepCtx, sessionID, directory, promptBody); err != nil {
			stepCancel()
			if ctx.Err() != nil {
				return "", nil, false, errors.New("cancelled")
			}
			errMsg := err.Error()
			if stepCtx.Err() == context.DeadlineExceeded {
				errMsg = fmt.Sprintf("Step timed out after %s — the LLM or a tool call may have hung", stepTimeout)
			}
			log.Error("engine prompt failed", "err", errMsg)
			s.failStep(ctx, runID, stepIndex, errMsg, directory)
			if !parallel {
				_ = s.finishRun(ctx, runID, RunStatusFailed, errMsg, directory)
			}
			return "", nil, false, fmt.Errorf("%s", errMsg)
		}
		stepCancel()

		// ── Read output ──
		output = s.readLastAssistantOutput(sessionID)
		if output != "" {
			break // success
		}
		log.Warn("step produced no output", "session", sessionID, "attempt", attempt)
	}

	if output == "" {
		errMsg := "Step produced no output after retries — LLM may have failed (check provider auth/model)"
		log.Error("step produced no output after all retries", "session", sessionID)
		s.appendEvent(ctx, runID, stepIndex, "failed", stepRun.Iteration, errMsg)
		s.failStep(ctx, runID, stepIndex, errMsg, directory)
		if !parallel {
			s.finishRun(ctx, runID, RunStatusFailed, errMsg, directory) //nolint:errcheck // best-effort
		}
		return "", nil, false, fmt.Errorf("%s", errMsg)
	}
	s.store.SetStepOutput(ctx, runID, stepIndex, output)

	// ── Telemetry: step completed (output received) ──
	stepDurationMs := float64(time.Since(stepStartTime).Milliseconds())
	stepDoneAttrs := map[string]string{
		"run_id":      runID,
		"step_index":  strconv.Itoa(stepIndex),
		"role":        string(step.Role),
		"label":       label,
		"parallel":    strconv.FormatBool(parallel),
		"iteration":   strconv.Itoa(stepRun.Iteration),
		"duration_ms": fmt.Sprintf("%.0f", stepDurationMs),
		"output_len":  strconv.Itoa(len(output)),
	}
	s.trackDuration("workflow.step.duration", stepDurationMs, stepDoneAttrs)

	// ── Loop detection: identical output on retry ──
	if stepRun.Iteration > 0 && lastAttemptOutput != "" {
		if fnvHash(output) == fnvHash(lastAttemptOutput) {
			errMsg := "Loop detectado: output idêntico à tentativa anterior. Abortando para evitar loop infinito."
			log.Error("loop detected — identical output", "iteration", stepRun.Iteration)
			s.trackCount("workflow.loop.detected", map[string]string{
				"run_id":     runID,
				"step_index": strconv.Itoa(stepIndex),
				"iteration":  strconv.Itoa(stepRun.Iteration),
			})
			s.appendEvent(ctx, runID, stepIndex, "failed", stepRun.Iteration, errMsg)
			s.failStep(ctx, runID, stepIndex, errMsg, directory)
			if !parallel {
				_ = s.finishRun(ctx, runID, RunStatusFailed, errMsg, directory)
			}
			return "", nil, false, fmt.Errorf("%s", errMsg)
		}
	}

	// ── Parse routing signal ──
	signal := ParseRoutingSignal(output)

	// In parallel mode, RETRY and BACK are not supported — treat as NEXT
	if parallel && signal != nil && (signal.Type == SignalRetry || signal.Type == SignalBack) {
		log.Info("parallel step emitted unsupported signal, treating as NEXT", "signal", signal.Type)
		signal = &RoutingSignal{Type: SignalNext}
	}

	// For parallel steps, handle DONE/FAIL/NEXT completion inline
	if parallel {
		switch {
		case signal != nil && signal.Type == SignalFail:
			s.appendEvent(ctx, runID, stepIndex, "failed", stepRun.Iteration, signal.Reason)
			s.failStep(ctx, runID, stepIndex, signal.Reason, directory)
			return "", signal, false, fmt.Errorf("step %d failed: %s", stepIndex, signal.Reason)
		case signal != nil && signal.Type == SignalDone:
			s.appendEvent(ctx, runID, stepIndex, "completed", stepRun.Iteration, "DONE signal (parallel)")
			s.completeStep(ctx, runID, stepIndex, directory)
		default:
			s.appendEvent(ctx, runID, stepIndex, "completed", stepRun.Iteration, "")
			s.completeStep(ctx, runID, stepIndex, directory)
		}
		return output, signal, true, nil
	}

	return output, signal, true, nil
}

// ─── Parallel Group Execution ───────────────────────────────────────

// executeParallelGroup runs all steps in a group concurrently.
// All steps share the same previousOutput. If any step fails, remaining are cancelled.
// Returns outputs in step order.
func (s *Service) executeParallelGroup(
	ctx context.Context,
	runID string,
	run *WorkflowRunWithSteps,
	workflow *WorkflowDefinition,
	groupSteps []WorkflowStep,
	startIndex int,
	task string,
	previousOutput string,
	directory string,
	runDir string,
) ([]string, error) {
	log := slog.With("runId", runID, "group", groupSteps[0].Group, "size", len(groupSteps))
	log.Info("executing parallel group")

	type result struct {
		index  int
		output string
		err    error
	}

	results := make(chan result, len(groupSteps))
	groupCtx, groupCancel := context.WithCancel(ctx)
	defer groupCancel()

	for i, gStep := range groupSteps {
		stepIdx := startIndex + i
		go func(idx int, step WorkflowStep) {
			output, _, _, err := s.executeSingleStep(groupCtx, runID, run, workflow, step, idx, task, previousOutput, directory, true, runDir)
			results <- result{index: idx, output: output, err: err}
		}(stepIdx, gStep)
	}

	outputs := make([]string, len(groupSteps))
	var firstErr error
	for range groupSteps {
		r := <-results
		if r.err != nil && firstErr == nil {
			firstErr = r.err
			groupCancel() // cancel remaining steps
		}
		outputs[r.index-startIndex] = r.output
	}

	if firstErr != nil {
		log.Error("parallel group failed", "err", firstErr)
	} else {
		log.Info("parallel group completed")
	}

	return outputs, firstErr
}

// mergeGroupOutputs combines parallel step outputs into a single context string
// for the next step/group.
func mergeGroupOutputs(outputs []string, steps []WorkflowStep, startIndex int) string {
	var b strings.Builder
	for i, output := range outputs {
		if output == "" {
			continue
		}
		label := GetStepLabel(steps[i].Role, steps[i].CustomLabel)
		fmt.Fprintf(&b, "=== Step %d (%s) ===\n%s\n\n", startIndex+i+1, label, truncateOutput(output, 3000))
	}
	return b.String()
}

// ─── Helpers ─────────────────────────────────────────────────────────

func (s *Service) createStepSession(_ context.Context, step WorkflowStep, workflowName string, stepIndex int, parentRunID string) (string, error) {
	label := GetStepLabel(step.Role, step.CustomLabel)
	title := fmt.Sprintf("WF: %s — Step %d (%s)", workflowName, stepIndex+1, label)
	sessionID := uuid.New().String()

	sess := &session.Session{
		ID:       sessionID,
		Title:    title,
		ParentID: parentRunID, // Mark as child — won't appear in sidebar
	}

	if step.AgentID != "" {
		// Create session bound to agent (real persona/skills)
		if err := s.sessions.CreateAgentSession(sess, step.AgentID, "primary"); err != nil {
			return "", fmt.Errorf("create agent session: %w", err)
		}
	} else {
		if err := s.sessions.CreateSession(sess); err != nil {
			return "", fmt.Errorf("create session: %w", err)
		}
	}

	return sessionID, nil
}

func (s *Service) readLastAssistantOutput(sessionID string) string {
	messages, err := s.sessions.GetMessages(sessionID)
	if err != nil || len(messages) == 0 {
		return ""
	}
	// Walk backwards to find last assistant message
	for i := len(messages) - 1; i >= 0; i-- {
		if messages[i].Role == "assistant" {
			// Read text parts for this message
			parts, err := s.sessions.GetParts(messages[i].ID)
			if err != nil {
				return ""
			}
			var text string
			for _, p := range parts {
				if p.Type == "text" {
					text += p.Text
				}
			}
			return text
		}
	}
	return ""
}

func (s *Service) completeStep(ctx context.Context, runID string, stepIndex int, directory string) {
	s.store.SetStepFinished(ctx, runID, stepIndex, StepDone, "")
	s.broadcast(directory, eventStepCompleted, map[string]any{
		"runId":     runID,
		"stepIndex": stepIndex,
	})
	s.trackCount(eventStepCompleted, map[string]string{
		"run_id":     runID,
		"step_index": strconv.Itoa(stepIndex),
	})
}

func (s *Service) failStep(ctx context.Context, runID string, stepIndex int, errorMsg, directory string) {
	s.store.SetStepFinished(ctx, runID, stepIndex, StepFailed, errorMsg)
	s.broadcast(directory, eventStepFailed, map[string]any{
		"runId":     runID,
		"stepIndex": stepIndex,
		"error":     errorMsg,
	})
	s.trackLog(eventStepFailed, "ERROR", "workflow", map[string]string{
		"run_id":     runID,
		"step_index": strconv.Itoa(stepIndex),
		"error":      errorMsg,
	})
	s.trackCount(eventStepFailed, map[string]string{
		"run_id":     runID,
		"step_index": strconv.Itoa(stepIndex),
	})
}

func (s *Service) finishRun(ctx context.Context, runID string, status RunStatus, errorMsg, directory string) error {
	if err := s.store.SetRunFinished(ctx, runID, status, errorMsg); err != nil {
		return err
	}

	var eventType string
	switch status {
	case RunStatusFailed:
		eventType = eventWorkflowFailed
	case RunStatusCancelled:
		eventType = eventWorkflowCancelled
	default:
		eventType = eventWorkflowCompleted
	}

	s.broadcast(directory, eventType, map[string]any{
		"runId":  runID,
		"status": string(status),
		"error":  errorMsg,
	})

	// ── Telemetry: run lifecycle ──
	run, _ := s.store.GetRun(ctx, runID)
	runAttrs := map[string]string{
		"run_id": runID,
		"status": string(status),
	}
	if run != nil {
		runAttrs["workflow_name"] = run.WorkflowName
		runAttrs["total_steps"] = strconv.Itoa(len(run.Steps))
		runAttrs["total_iterations"] = strconv.Itoa(run.TotalIterations)
		completedSteps := 0
		for _, sr := range run.Steps {
			if sr.Status == StepDone {
				completedSteps++
			}
		}
		runAttrs["completed_steps"] = strconv.Itoa(completedSteps)
		if run.FinishedAt != nil {
			durationMs := float64(run.FinishedAt.Sub(run.StartedAt).Milliseconds())
			runAttrs["duration_ms"] = fmt.Sprintf("%.0f", durationMs)
			s.trackDuration("workflow.run.duration", durationMs, runAttrs)
		}
	}

	switch status {
	case RunStatusDone:
		s.trackLog("workflow.run.completed", "INFO", "workflow", runAttrs)
		s.trackCount("workflow.run.completed", runAttrs)
	case RunStatusFailed:
		runAttrs["error"] = errorMsg
		s.trackLog("workflow.run.failed", "ERROR", "workflow", runAttrs)
		s.trackCount("workflow.run.failed", runAttrs)
	case RunStatusCancelled:
		s.trackLog("workflow.run.cancelled", "WARN", "workflow", runAttrs)
		s.trackCount("workflow.run.cancelled", runAttrs)
	}

	// Extract learnings from successful runs (fire-and-forget)
	if status == RunStatusDone && s.memory != nil {
		if run == nil {
			run, _ = s.store.GetRun(ctx, runID)
		}
		if run != nil {
			go s.extractLearnings(run, run.WorkflowID, run.WorkflowName, run.Task)
		}
	}

	return nil
}

func (s *Service) appendEvent(ctx context.Context, runID string, stepIndex int, kind string, iteration int, detail string) {
	s.store.AppendStepEvent(ctx, runID, stepIndex, StepEvent{
		Kind:      kind,
		Timestamp: time.Now().UnixMilli(),
		Iteration: iteration,
		Detail:    detail,
	})
}

func (s *Service) cleanupRun(runID string) {
	s.mu.Lock()
	delete(s.active, runID)
	cb := s.onRunDone
	s.mu.Unlock()
	if cb != nil {
		cb(runID)
	}
}

func (s *Service) broadcast(directory, eventType string, props map[string]any) {
	s.hub.BroadcastEvent(directory, eventType, props)
}

// ── Telemetry helpers (nil-safe) ────────────────────────────────────

func (s *Service) trackLog(message, severity, module string, attrs map[string]string) {
	if s.telemetry != nil {
		s.telemetry.TrackLog(message, severity, "", module, attrs)
	}
}

func (s *Service) trackCount(name string, attrs map[string]string) {
	if s.telemetry != nil {
		s.telemetry.Count(name, 1, attrs)
	}
}

func (s *Service) trackDuration(name string, durationMs float64, attrs map[string]string) {
	if s.telemetry != nil {
		s.telemetry.Histogram(name, []float64{durationMs}, attrs)
	}
}

// splitModelID splits "providerID/modelID" into [providerID, modelID].
// If no slash, returns ["", modelID].
func splitModelID(modelID string) [2]string {
	for i, c := range modelID {
		if c == '/' {
			return [2]string{modelID[:i], modelID[i+1:]}
		}
	}
	return [2]string{"", modelID}
}

// fnvHash returns a FNV-1a 64-bit hash for loop detection.
func fnvHash(s string) uint64 {
	h := fnv.New64a()
	h.Write([]byte(s))
	return h.Sum64()
}

// ─── Memory Extraction ──────────────────────────────────────────────

// extractLearnings extracts key observations from a completed run and saves
// them as memories tagged with the workflow ID. Fire-and-forget — failures
// are logged but never bubble up to the caller.
func (s *Service) extractLearnings(run *WorkflowRunWithSteps, workflowID, workflowName, task string) {
	if s.memory == nil {
		return
	}

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	log := slog.With("runId", run.ID, "workflow", workflowName)
	sessionID := fmt.Sprintf("wf-%s", workflowID)
	tags := fmt.Sprintf("workflow,workflow:%s", workflowID)

	// Duration
	var duration time.Duration
	if run.FinishedAt != nil {
		duration = run.FinishedAt.Sub(run.StartedAt)
	}

	// Count completed steps and detect retries/backs
	completedSteps := 0
	var retriedSteps []string
	hadBack := false

	for i, step := range run.Steps {
		if step.Status == StepDone {
			completedSteps++
		}
		if step.Iteration > 0 {
			retriedSteps = append(retriedSteps, fmt.Sprintf("step %d (%d tentativas)", i+1, step.Iteration+1))
		}
		for _, evt := range step.Events {
			if evt.Kind == "sent-back" {
				hadBack = true
			}
		}
	}

	// Truncate task for the summary
	taskSummary := task
	if len(taskSummary) > 200 {
		taskSummary = taskSummary[:200] + "..."
	}

	// 1. Main observation
	mainObs := fmt.Sprintf("Workflow '%s' executou %d steps em %s. Task: %s",
		workflowName, completedSteps, duration.Truncate(time.Second), taskSummary)
	if err := s.memory.SaveMemory(sessionID, "observation", mainObs, tags); err != nil {
		log.Warn("failed to save workflow main observation", "err", err)
	}

	_ = ctx // timeout governs the overall extraction

	// 2. Retry observation
	if len(retriedSteps) > 0 {
		retryObs := fmt.Sprintf("Workflow '%s' teve retries: %s", workflowName, strings.Join(retriedSteps, ", "))
		if err := s.memory.SaveMemory(sessionID, "observation", retryObs, tags); err != nil {
			log.Warn("failed to save workflow retry observation", "err", err)
		}
	}

	// 3. Back signal observation
	if hadBack {
		backObs := fmt.Sprintf("Workflow '%s' usou BACK signals — steps anteriores precisaram ser refeitos", workflowName)
		if err := s.memory.SaveMemory(sessionID, "observation", backObs, tags); err != nil {
			log.Warn("failed to save workflow back observation", "err", err)
		}
	}

	log.Info("workflow learnings extracted", "memories", 1+len(retriedSteps)+boolToInt(hadBack))
}

// boolToInt returns 1 if b is true, 0 otherwise.
func boolToInt(b bool) int {
	if b {
		return 1
	}
	return 0
}

// ─── Import (localStorage migration) ─────────────────────────────────

func (s *Service) ImportFromLocalStorage(ctx context.Context, req ImportRequest) error {
	for i := range req.Definitions {
		def := &req.Definitions[i]
		if def.ID == "" {
			def.ID = uuid.New().String()
		}
		if err := s.store.CreateDefinition(ctx, def); err != nil {
			slog.Warn("import: skipping duplicate definition", "id", def.ID, "err", err)
		}
	}
	return nil
}

// ─── AI-driven preset configuration ─────────────────────────────────

// ConfigurePresetRequest is the input for AI-driven preset configuration.
type ConfigurePresetRequest struct {
	Steps  []ConfigurePresetStep  `json:"steps"`
	Models []ConfigurePresetModel `json:"models"`
	Agents []ConfigurePresetAgent `json:"agents"`
}

// ConfigurePresetStep is a step from a preset template to be configured by AI.
type ConfigurePresetStep struct {
	Index       int    `json:"index"`
	Role        string `json:"role"`
	CustomLabel string `json:"customLabel,omitempty"`
	Description string `json:"description"`
	Group       string `json:"group,omitempty"`
}

// ConfigurePresetModel is an available model for AI to choose from.
type ConfigurePresetModel struct {
	ID       string `json:"id"`
	Label    string `json:"label"`
	Thinking bool   `json:"thinking,omitempty"`
}

// ConfigurePresetAgent is an existing agent for AI to potentially assign.
type ConfigurePresetAgent struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Role string `json:"role,omitempty"`
}

// ConfigurePresetResponse is the AI-determined configuration for each step.
type ConfigurePresetResponse struct {
	Steps []ConfiguredStep `json:"steps"`
}

// ConfiguredStep is a step with AI-determined configuration.
type ConfiguredStep struct {
	Index          int    `json:"index"`
	ModelID        string `json:"modelId,omitempty"`
	ThinkingBudget string `json:"thinkingBudget,omitempty"`
	AgentID        string `json:"agentId,omitempty"`
	AgentName      string `json:"agentName,omitempty"`
	Reasoning      string `json:"reasoning,omitempty"`
}

// ConfigurePreset uses AI to determine the optimal model, thinking budget,
// and agent assignment for each step in a preset workflow template.
func (s *Service) ConfigurePreset(ctx context.Context, req ConfigurePresetRequest) (*ConfigurePresetResponse, error) {
	log := slog.With("component", "workflow.configurePreset")

	// Create a temporary session for the AI call (hidden from sidebar)
	sessionID := uuid.New().String()
	sess := &session.Session{
		ID:       sessionID,
		Title:    "WF: Configure Preset (temp)",
		ParentID: "configure-preset", // Won't appear in sidebar
	}
	if err := s.sessions.CreateSession(sess); err != nil {
		return nil, fmt.Errorf("create temp session: %w", err)
	}

	// Build the prompt
	prompt := buildConfigurePresetPrompt(req)

	// Execute with no tools (pure reasoning) and a fast model
	body := map[string]any{
		"parts": []map[string]string{
			{"type": "text", "text": prompt},
		},
		"toolPolicy": "none",
	}

	// Use a fast model if available — the AI just needs to output JSON
	for _, m := range req.Models {
		lower := strings.ToLower(m.ID)
		if strings.Contains(lower, "haiku") || strings.Contains(lower, "mini") || strings.Contains(lower, "flash") {
			parts := splitModelID(m.ID)
			body["model"] = map[string]string{
				"providerID": parts[0],
				"modelID":    parts[1],
			}
			break
		}
	}

	promptBody, _ := json.Marshal(body)

	log.Info("configuring preset via AI", "steps", len(req.Steps), "models", len(req.Models), "agents", len(req.Agents))

	// 2-minute timeout for the AI call
	aiCtx, aiCancel := context.WithTimeout(ctx, 2*time.Minute)
	defer aiCancel()

	if err := s.engine.PromptAndWait(aiCtx, sessionID, "", promptBody); err != nil {
		log.Error("AI configuration failed", "err", err)
		return nil, fmt.Errorf("AI configuration failed: %w", err)
	}

	// Read the AI's response
	output := s.readLastAssistantOutput(sessionID)
	if output == "" {
		return nil, fmt.Errorf("AI returned empty response")
	}

	// Parse JSON from the response (handle markdown code blocks)
	jsonStr := extractJSON(output)
	if jsonStr == "" {
		log.Error("no JSON found in AI response", "output", truncateOutput(output, 500))
		return nil, fmt.Errorf("AI response did not contain valid JSON")
	}

	var resp ConfigurePresetResponse
	if err := json.Unmarshal([]byte(jsonStr), &resp); err != nil {
		log.Error("failed to parse AI JSON", "err", err, "json", truncateOutput(jsonStr, 500))
		return nil, fmt.Errorf("failed to parse AI response: %w", err)
	}

	log.Info("preset configured by AI", "configuredSteps", len(resp.Steps))
	s.trackLog("workflow.preset.applied", "INFO", "workflow", map[string]string{
		"total_steps":      strconv.Itoa(len(req.Steps)),
		"configured_steps": strconv.Itoa(len(resp.Steps)),
		"available_models": strconv.Itoa(len(req.Models)),
		"available_agents": strconv.Itoa(len(req.Agents)),
	})
	s.trackCount("workflow.preset.applied", map[string]string{
		"total_steps": strconv.Itoa(len(req.Steps)),
	})
	return &resp, nil
}

// buildConfigurePresetPrompt creates a structured prompt for AI to configure a workflow preset.
func buildConfigurePresetPrompt(req ConfigurePresetRequest) string {
	var b strings.Builder

	b.WriteString(`Você é um configurador de workflow AI. Sua tarefa é analisar os steps de um pipeline e determinar a melhor configuração de modelo, thinking budget e agente para cada um.

## Regras

1. **Modelo**: Escolha o modelo mais adequado para cada step com base na complexidade:
   - Steps de planejamento/design/review que precisam de análise profunda → modelo com thinking (ex: opus, o3)
   - Steps de desenvolvimento/implementação → modelo balanceado (ex: sonnet, gpt-4o)
   - Steps de QA/validação simples → modelo rápido (ex: haiku, mini, flash)

2. **Thinking Budget**: Defina o nível de raciocínio:
   - "high" → análise arquitetural complexa, planner, security review
   - "medium" → desenvolvimento, design, tester
   - "low" → QA, validação, documentação simples
   - "off" → steps que não precisam de raciocínio profundo

3. **Agente**: Se houver um agente existente cujo role/nome combina com o step, atribua-o. Se não houver match, deixe agentId vazio (o sistema criará um automaticamente).

## Modelos Disponíveis
`)

	for _, m := range req.Models {
		thinking := ""
		if m.Thinking {
			thinking = " [THINKING CAPABLE]"
		}
		fmt.Fprintf(&b, "- `%s` — %s%s\n", m.ID, m.Label, thinking)
	}

	b.WriteString("\n## Agentes Existentes\n")
	if len(req.Agents) == 0 {
		b.WriteString("Nenhum agente existente.\n")
	} else {
		for _, a := range req.Agents {
			role := a.Role
			if role == "" {
				role = "general"
			}
			fmt.Fprintf(&b, "- `%s` — %s (role: %s)\n", a.ID, a.Name, role)
		}
	}

	b.WriteString("\n## Steps do Pipeline\n")
	for _, s := range req.Steps {
		label := s.CustomLabel
		if label == "" {
			label = s.Role
		}
		group := ""
		if s.Group != "" {
			group = fmt.Sprintf(" [grupo paralelo: %s]", s.Group)
		}
		fmt.Fprintf(&b, "%d. **%s**%s — %s\n", s.Index+1, label, group, s.Description)
	}

	b.WriteString(`
## Formato de Resposta

Responda SOMENTE com JSON válido (sem markdown, sem explicação fora do JSON):

{"steps":[{"index":0,"modelId":"provider/model","thinkingBudget":"medium","agentId":"id-or-empty","agentName":"nome-do-agent","reasoning":"breve justificativa"}]}

Onde:
- index: número do step (0-based)
- modelId: ID completo do modelo escolhido (ex: "github-copilot/claude-sonnet-4.6")
- thinkingBudget: "off", "low", "medium", ou "high"
- agentId: ID do agente existente que combina, ou "" se nenhum combinar
- agentName: nome sugerido para o agente (usado se precisar criar um novo)
- reasoning: breve justificativa da escolha (1 frase)
`)

	return b.String()
}

// extractJSON finds JSON content in the AI response, handling markdown code blocks.
func extractJSON(s string) string {
	// Try direct parse first
	s = strings.TrimSpace(s)
	if strings.HasPrefix(s, "{") {
		return s
	}

	// Try extracting from markdown code block
	markers := []string{"```json\n", "```json\r\n", "```\n", "```\r\n"}
	for _, marker := range markers {
		start := strings.Index(s, marker)
		if start >= 0 {
			start += len(marker)
			end := strings.Index(s[start:], "```")
			if end >= 0 {
				return strings.TrimSpace(s[start : start+end])
			}
		}
	}

	// Try finding first { ... last }
	first := strings.Index(s, "{")
	last := strings.LastIndex(s, "}")
	if first >= 0 && last > first {
		return s[first : last+1]
	}

	return ""
}

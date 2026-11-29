package workflow

import "context"

// Store defines the persistence interface for workflow data.
// Implemented by sqliteStore against workflow.db (separate from shadow.db).
type Store interface {
	// ── Definitions ──

	CreateDefinition(ctx context.Context, def *WorkflowDefinition) error
	GetDefinition(ctx context.Context, id string) (*WorkflowDefinition, error)
	ListDefinitions(ctx context.Context) ([]*WorkflowDefinition, error)
	UpdateDefinition(ctx context.Context, id string, updates *UpdateWorkflowRequest) error
	DeleteDefinition(ctx context.Context, id string) error

	// ── Runs ──

	CreateRun(ctx context.Context, run *WorkflowRun, steps []StepRun) error
	GetRun(ctx context.Context, id string) (*WorkflowRunWithSteps, error)
	ListRuns(ctx context.Context, workflowID string) ([]*WorkflowRun, error)
	ListAllRuns(ctx context.Context, limit, offset int) ([]*WorkflowRun, int, error)
	UpdateRunStatus(ctx context.Context, id string, status RunStatus, errorMsg string) error
	SetRunFinished(ctx context.Context, id string, status RunStatus, errorMsg string) error
	AdvanceStep(ctx context.Context, runID string, stepIndex int) error
	IncrementIterations(ctx context.Context, runID string) error
	DeleteRun(ctx context.Context, id string) error

	// ── Step Runs ──

	SetStepSession(ctx context.Context, runID string, stepIndex int, sessionID, agentID string) error
	UpdateStepStatus(ctx context.Context, runID string, stepIndex int, status StepStatus) error
	SetStepStarted(ctx context.Context, runID string, stepIndex int) error
	SetStepFinished(ctx context.Context, runID string, stepIndex int, status StepStatus, errorMsg string) error
	SetStepOutput(ctx context.Context, runID string, stepIndex int, output string) error
	PushStepIteration(ctx context.Context, runID string, stepIndex int) error
	SetStepSentBackBy(ctx context.Context, runID string, stepIndex int, sentBackBy *SentBackBy) error
	AppendStepEvent(ctx context.Context, runID string, stepIndex int, event StepEvent) error
	ResetStepForRetry(ctx context.Context, runID string, stepIndex int, sentBackBy *SentBackBy) error

	// ── Resume / Restart ──

	// ResetRunForResume resets a failed run to resume from a specific step.
	// Steps before fromStepIndex keep their done status. The target step and
	// all subsequent steps are reset to pending (outputs archived to history).
	// The run status returns to running with currentStepIndex=fromStepIndex.
	ResetRunForResume(ctx context.Context, runID string, fromStepIndex int) error

	// ResetRunForRestart resets a failed run to restart from scratch.
	// All steps are reset to pending (current outputs archived to history).
	// The run status returns to running with currentStepIndex=0.
	ResetRunForRestart(ctx context.Context, runID string) error

	// ── Lifecycle ──

	CleanStaleRuns(ctx context.Context, maxAge int64) (int, error)

	Close() error
}

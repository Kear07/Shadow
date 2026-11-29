// Package workflow provides multi-agent workflow orchestration.
//
// Architecture:
//   - workflow.db (separate SQLite database) stores definitions and runs
//   - Each workflow step creates its own session (optionally bound to an agent)
//   - Steps execute sequentially via engine.PromptAndWait (blocking)
//   - Routing signals (NEXT/DONE/RETRY/BACK/FAIL) parsed from LLM output
//   - SSE events broadcast workflow progress to the frontend
package workflow

import (
	"encoding/json"
	"time"
)

// ─── Step Roles ──────────────────────────────────────────────────────

// StepRole defines the role template for a workflow step.
type StepRole string

const (
	RolePlanner   StepRole = "planner"
	RoleDesigner  StepRole = "designer"
	RoleDeveloper StepRole = "developer"
	RoleTester    StepRole = "tester"
	RoleReviewer  StepRole = "reviewer"
	RoleQA        StepRole = "qa"
	RoleCustom    StepRole = "custom"
)

// RoleInfo contains display and policy metadata for a step role.
type RoleInfo struct {
	Label      string `json:"label"`
	Color      string `json:"color"`
	Icon       string `json:"icon"`
	ToolPolicy string `json:"toolPolicy"`
}

const toolPolicyReadOnly = "read-only"

// StepRoles maps role keys to their display info.
var StepRoles = map[StepRole]RoleInfo{
	RolePlanner:   {Label: "Planner", Color: "text-info", Icon: "📋", ToolPolicy: toolPolicyReadOnly},
	RoleDesigner:  {Label: "Designer", Color: "text-purple", Icon: "🎨", ToolPolicy: toolPolicyReadOnly},
	RoleDeveloper: {Label: "Developer", Color: "text-success", Icon: "💻", ToolPolicy: "full"},
	RoleTester:    {Label: "Tester", Color: "text-warning", Icon: "🧪", ToolPolicy: "test-only"},
	RoleReviewer:  {Label: "Reviewer", Color: "text-warning", Icon: "🔍", ToolPolicy: toolPolicyReadOnly},
	RoleQA:        {Label: "QA", Color: "text-destructive", Icon: "✅", ToolPolicy: toolPolicyReadOnly},
	RoleCustom:    {Label: "Custom", Color: "text-muted-foreground", Icon: "⚙️", ToolPolicy: "full"},
}

// GetStepLabel resolves the display label for a step (respects customLabel).
func GetStepLabel(role StepRole, customLabel string) string {
	if customLabel != "" {
		return customLabel
	}
	if info, ok := StepRoles[role]; ok {
		return info.Label
	}
	return string(role)
}

// ─── Workflow Definition ─────────────────────────────────────────────

// WorkflowStep defines a single step within a workflow template.
type WorkflowStep struct {
	ID             string   `json:"id"`
	Role           StepRole `json:"role"`
	CustomLabel    string   `json:"customLabel,omitempty"`
	AgentID        string   `json:"agentId,omitempty"`
	AgentName      string   `json:"agentName,omitempty"`
	Description    string   `json:"description"`
	MaxIterations  int      `json:"maxIterations"`
	ModelID        string   `json:"modelId,omitempty"`
	ThinkingBudget string   `json:"thinkingBudget,omitempty"`
	Group          string   `json:"group,omitempty"` // parallel group name; steps with same group run concurrently
}

// WorkflowDefinition is a reusable workflow template.
type WorkflowDefinition struct {
	ID          string         `json:"id"`
	Name        string         `json:"name"`
	Description string         `json:"description"`
	Steps       []WorkflowStep `json:"steps"`
	CreatedAt   time.Time      `json:"createdAt"`
	UpdatedAt   time.Time      `json:"updatedAt"`
}

// MarshalSteps encodes steps to JSON for storage.
func (d *WorkflowDefinition) MarshalSteps() (string, error) {
	b, err := json.Marshal(d.Steps)
	if err != nil {
		return "", err
	}
	return string(b), nil
}

// UnmarshalSteps decodes steps from JSON storage.
func (d *WorkflowDefinition) UnmarshalSteps(raw string) error {
	return json.Unmarshal([]byte(raw), &d.Steps)
}

// ─── Run Status ──────────────────────────────────────────────────────

// RunStatus represents the lifecycle state of a workflow run.
type RunStatus string

const (
	RunStatusRunning   RunStatus = "running"
	RunStatusDone      RunStatus = "done"
	RunStatusFailed    RunStatus = "failed"
	RunStatusCancelled RunStatus = "cancelled"
)

// StepStatus represents the lifecycle state of a single step.
type StepStatus string

const (
	StepPending StepStatus = "pending"
	StepRunning StepStatus = "running"
	StepDone    StepStatus = "done"
	StepFailed  StepStatus = "failed"
	StepSkipped StepStatus = "skipped"
)

// ─── Workflow Run ────────────────────────────────────────────────────

// WorkflowRun represents a single execution of a workflow.
type WorkflowRun struct {
	ID               string    `json:"id"`
	WorkflowID       string    `json:"workflowId"`
	WorkflowName     string    `json:"workflowName"`
	Status           RunStatus `json:"status"`
	Task             string    `json:"task"`
	Directory        string    `json:"directory,omitempty"` // isolated run directory (~/workflow-runs/{runID}/)
	CurrentStepIndex int       `json:"currentStepIndex"`
	TotalIterations  int       `json:"totalIterations"`
	StartedAt        time.Time `json:"startedAt"`
	FinishedAt       *time.Time `json:"finishedAt,omitempty"`
	Error            string    `json:"error,omitempty"`
}

// StepEvent records an activity event during step execution.
type StepEvent struct {
	Kind      string `json:"kind"` // started|completed|failed|sent-back|retried|skipped
	Timestamp int64  `json:"timestamp"`
	Iteration int    `json:"iteration"`
	Detail    string `json:"detail,omitempty"`
}

// SentBackBy records who returned a step for re-execution.
type SentBackBy struct {
	StepIndex int    `json:"stepIndex"`
	Role      string `json:"role"`
	Reason    string `json:"reason,omitempty"`
}

// OutputHistoryEntry records output from a previous iteration.
type OutputHistoryEntry struct {
	Iteration int    `json:"iteration"`
	Output    string `json:"output"`
	Timestamp int64  `json:"timestamp"`
}

// StepRun tracks the execution state of a single step within a run.
type StepRun struct {
	ID            string               `json:"id"`
	RunID         string               `json:"runId"`
	StepIndex     int                  `json:"stepIndex"`
	StepID        string               `json:"stepId"`
	SessionID     string               `json:"sessionId,omitempty"`
	AgentID       string               `json:"agentId,omitempty"`
	Status        StepStatus           `json:"status"`
	Iteration     int                  `json:"iteration"`
	Output        string               `json:"output"`
	OutputHistory []OutputHistoryEntry `json:"outputHistory"`
	Error         string               `json:"error,omitempty"`
	SentBackBy    *SentBackBy          `json:"sentBackBy,omitempty"`
	Events        []StepEvent          `json:"events"`
	StartedAt     *time.Time           `json:"startedAt,omitempty"`
	FinishedAt    *time.Time           `json:"finishedAt,omitempty"`
}

// WorkflowRunWithSteps is a run with its step runs included.
type WorkflowRunWithSteps struct {
	WorkflowRun
	Steps []StepRun `json:"steps"`
}

// ─── Routing Signals ─────────────────────────────────────────────────

// RoutingSignalType represents the type of routing signal from LLM output.
type RoutingSignalType string

const (
	SignalNext  RoutingSignalType = "NEXT"
	SignalDone  RoutingSignalType = "DONE"
	SignalRetry RoutingSignalType = "RETRY"
	SignalBack  RoutingSignalType = "BACK"
	SignalFail  RoutingSignalType = "FAIL"
)

// RoutingSignal is a parsed control flow signal from LLM output.
type RoutingSignal struct {
	Type      RoutingSignalType `json:"type"`
	Reason    string            `json:"reason,omitempty"`
	StepsBack int               `json:"stepsBack,omitempty"` // only for BACK
}

// ─── API Request/Response ────────────────────────────────────────────

// CreateWorkflowRequest is the body for POST /workflow.
type CreateWorkflowRequest struct {
	Name        string         `json:"name"`
	Description string         `json:"description"`
	Steps       []WorkflowStep `json:"steps"`
}

// UpdateWorkflowRequest is the body for PUT /workflow/{id}.
type UpdateWorkflowRequest struct {
	Name        *string         `json:"name,omitempty"`
	Description *string         `json:"description,omitempty"`
	Steps       *[]WorkflowStep `json:"steps,omitempty"`
}

// StartRunRequest is the body for POST /workflow/{id}/run.
type StartRunRequest struct {
	Task string `json:"task"`
}

// ImportRequest is the body for POST /workflow/import.
type ImportRequest struct {
	Definitions []WorkflowDefinition   `json:"definitions"`
	Runs        []WorkflowRunWithSteps `json:"runs,omitempty"`
}

// PaginatedRunsResponse is the response for GET /workflow/runs.
type PaginatedRunsResponse struct {
	Runs   []*WorkflowRun `json:"runs"`
	Total  int            `json:"total"`
	Limit  int            `json:"limit"`
	Offset int            `json:"offset"`
}

// SSE event type constants for workflow lifecycle broadcasts.
const (
	eventWorkflowFailed    = "workflow.failed"
	eventWorkflowCancelled = "workflow.cancelled"
	eventWorkflowCompleted = "workflow.completed"
	eventWorkflowResumed   = "workflow.resumed"
	eventWorkflowRestarted = "workflow.restarted"
)

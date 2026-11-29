package tool

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/kear07/ghost-server/internal/workflow"
)

// WorkflowService is the minimal subset of *workflow.Service the tool needs.
// Defined as an interface for testability and to avoid leaking the full surface.
type WorkflowService interface {
	ListWorkflows(ctx context.Context) ([]*workflow.WorkflowDefinition, error)
	GetWorkflow(ctx context.Context, id string) (*workflow.WorkflowDefinition, error)
	CreateWorkflow(ctx context.Context, req workflow.CreateWorkflowRequest) (*workflow.WorkflowDefinition, error)
	StartRun(ctx context.Context, workflowID, task, directory string) (*workflow.WorkflowRunWithSteps, error)
	GetRun(ctx context.Context, id string) (*workflow.WorkflowRunWithSteps, error)
}

// Default model used for workflow steps when the agent does not override it.
const workflowDefaultModel = "github-copilot/claude-opus-4.7"

// WorkflowTool exposes workflow management to the agent: list existing workflows,
// create new ones, start runs and inspect status.
//
// The agent should ALWAYS confirm with the user before calling create/run.
// Use list to check for existing workflows before creating duplicates.
type WorkflowTool struct {
	svc WorkflowService
}

// NewWorkflowTool creates a new WorkflowTool.
func NewWorkflowTool(svc WorkflowService) *WorkflowTool {
	return &WorkflowTool{svc: svc}
}

// IsAvailable returns true when the underlying service is wired.
// Implements ConditionalTool so the tool is hidden from the LLM when
// the workflow service is disabled (e.g. running with a flag off).
func (t *WorkflowTool) IsAvailable() bool { return t.svc != nil }

func (t *WorkflowTool) Name() string { return "workflow" }

func (t *WorkflowTool) Description() string {
	return `Manage multi-step agent workflows (planner/developer/tester/reviewer pipelines).

WHEN TO USE — only suggest a workflow when ALL apply:
- The task has 3+ distinct phases with handoff between roles
  (e.g. plan → implement → test → review, or design → develop → QA)
- Each phase produces an output the next phase consumes
- Doing it in the current session would mean the agent juggling roles

DO NOT use for single-step tasks, simple bug fixes, or quick edits.

WORKFLOW BEFORE ACTING:
1. Call action="list" to check if a similar workflow already exists.
2. If yes — propose REUSING it (call action="run" with its id).
3. If no — describe the steps you'd create and ASK THE USER for confirmation.
   Only call action="create" AFTER explicit user approval.
4. After create, ask if they want to run it now (action="run").

Workflows execute in the SESSION'S WORKING DIRECTORY by default.
Default model for all steps is github-copilot/claude-opus-4.7.

Actions:
- list: List all workflow definitions (returns id, name, description, step count).
- get: Get full definition including steps (requires id).
- create: Create a new workflow definition (requires name, steps[]). Returns id.
- run: Start a run of an existing workflow (requires id, task). Returns runId.
       Non-blocking — poll with action="status".
- status: Get run progress (requires runId). Returns status, currentStep, steps[].

Step roles:
- planner: read-only, breaks task into plan
- designer: read-only, designs UI/architecture
- developer: full tools, implements code
- tester: test-only tools, runs/validates tests
- reviewer: read-only, reviews code quality
- qa: read-only, final QA pass
- custom: full tools, custom-purpose step`
}

func (t *WorkflowTool) Parameters() json.RawMessage {
	return json.RawMessage(`{
  "type": "object",
  "properties": {
    "action": {
      "type": "string",
      "description": "The operation to perform",
      "enum": ["list", "get", "create", "run", "status"]
    },
    "id": {
      "type": "string",
      "description": "Workflow definition ID (required for get/run)"
    },
    "runId": {
      "type": "string",
      "description": "Workflow run ID (required for status)"
    },
    "name": {
      "type": "string",
      "description": "Workflow name (required for create)"
    },
    "description": {
      "type": "string",
      "description": "Workflow description (optional for create)"
    },
    "steps": {
      "type": "array",
      "description": "Steps for create. Each step has role, description, and optionally customLabel/maxIterations/group.",
      "items": {
        "type": "object",
        "properties": {
          "role": {
            "type": "string",
            "enum": ["planner", "designer", "developer", "tester", "reviewer", "qa", "custom"]
          },
          "description": { "type": "string", "description": "Instructions for this step" },
          "customLabel": { "type": "string", "description": "Override display label" },
          "maxIterations": { "type": "integer", "description": "Max retries (default 3)" },
          "group": { "type": "string", "description": "Parallel group name; steps with same group run concurrently" }
        },
        "required": ["role", "description"]
      }
    },
    "task": {
      "type": "string",
      "description": "Task description for run (what the workflow should accomplish)"
    }
  },
  "required": ["action"]
}`)
}

type workflowParams struct {
	Action      string                 `json:"action"`
	ID          string                 `json:"id,omitempty"`
	RunID       string                 `json:"runId,omitempty"`
	Name        string                 `json:"name,omitempty"`
	Description string                 `json:"description,omitempty"`
	Steps       []workflowStepInput    `json:"steps,omitempty"`
	Task        string                 `json:"task,omitempty"`
}

type workflowStepInput struct {
	Role          string `json:"role"`
	Description   string `json:"description"`
	CustomLabel   string `json:"customLabel,omitempty"`
	MaxIterations int    `json:"maxIterations,omitempty"`
	Group         string `json:"group,omitempty"`
}

func (t *WorkflowTool) Execute(ctx context.Context, params json.RawMessage) (*Result, error) {
	if t.svc == nil {
		return &Result{Error: "workflow service not available"}, nil
	}

	var p workflowParams
	if err := json.Unmarshal(params, &p); err != nil {
		return nil, fmt.Errorf("invalid parameters: %w", err)
	}

	switch p.Action {
	case "list":
		return t.list(ctx)
	case "get":
		return t.get(ctx, p.ID)
	case "create":
		return t.create(ctx, p)
	case "run":
		return t.run(ctx, p)
	case "status":
		return t.status(ctx, p.RunID)
	default:
		return &Result{Error: fmt.Sprintf("unknown action %q (expected list|get|create|run|status)", p.Action)}, nil
	}
}

func (t *WorkflowTool) list(ctx context.Context) (*Result, error) {
	defs, err := t.svc.ListWorkflows(ctx)
	if err != nil {
		return &Result{Error: fmt.Sprintf("list failed: %v", err)}, nil
	}
	if len(defs) == 0 {
		return &Result{Output: "No workflows defined. Use action=\"create\" to add one."}, nil
	}
	type listItem struct {
		ID          string `json:"id"`
		Name        string `json:"name"`
		Description string `json:"description"`
		StepCount   int    `json:"stepCount"`
	}
	out := make([]listItem, 0, len(defs))
	for _, d := range defs {
		out = append(out, listItem{
			ID: d.ID, Name: d.Name, Description: d.Description, StepCount: len(d.Steps),
		})
	}
	b, _ := json.MarshalIndent(out, "", "  ")
	return &Result{Output: string(b)}, nil
}

func (t *WorkflowTool) get(ctx context.Context, id string) (*Result, error) {
	if id == "" {
		return &Result{Error: "id is required for action=get"}, nil
	}
	def, err := t.svc.GetWorkflow(ctx, id)
	if err != nil {
		return &Result{Error: fmt.Sprintf("get failed: %v", err)}, nil
	}
	if def == nil {
		return &Result{Error: fmt.Sprintf("workflow %q not found", id)}, nil
	}
	b, _ := json.MarshalIndent(def, "", "  ")
	return &Result{Output: string(b)}, nil
}

func (t *WorkflowTool) create(ctx context.Context, p workflowParams) (*Result, error) {
	if strings.TrimSpace(p.Name) == "" {
		return &Result{Error: "name is required for action=create"}, nil
	}
	if len(p.Steps) == 0 {
		return &Result{Error: "at least one step is required for action=create"}, nil
	}

	steps := make([]workflow.WorkflowStep, len(p.Steps))
	for i, s := range p.Steps {
		role := workflow.StepRole(s.Role)
		if _, ok := workflow.StepRoles[role]; !ok {
			return &Result{Error: fmt.Sprintf("invalid role %q at step %d", s.Role, i)}, nil
		}
		if strings.TrimSpace(s.Description) == "" {
			return &Result{Error: fmt.Sprintf("step %d: description is required", i)}, nil
		}
		maxIter := s.MaxIterations
		if maxIter <= 0 {
			maxIter = 3
		}
		steps[i] = workflow.WorkflowStep{
			ID:            fmt.Sprintf("step-%d", i),
			Role:          role,
			CustomLabel:   s.CustomLabel,
			Description:   s.Description,
			MaxIterations: maxIter,
			ModelID:       workflowDefaultModel,
			Group:         s.Group,
		}
	}

	def, err := t.svc.CreateWorkflow(ctx, workflow.CreateWorkflowRequest{
		Name:        p.Name,
		Description: p.Description,
		Steps:       steps,
	})
	if err != nil {
		return &Result{Error: fmt.Sprintf("create failed: %v", err)}, nil
	}

	b, _ := json.MarshalIndent(def, "", "  ")
	return &Result{Output: fmt.Sprintf("Workflow created with id %q.\n\n%s", def.ID, string(b))}, nil
}

func (t *WorkflowTool) run(ctx context.Context, p workflowParams) (*Result, error) {
	if p.ID == "" {
		return &Result{Error: "id is required for action=run"}, nil
	}
	if strings.TrimSpace(p.Task) == "" {
		return &Result{Error: "task is required for action=run"}, nil
	}

	// Run in the session's working directory (option A from user choice).
	directory := WorkDirFromContext(ctx)

	run, err := t.svc.StartRun(ctx, p.ID, p.Task, directory)
	if err != nil {
		return &Result{Error: fmt.Sprintf("run failed: %v", err)}, nil
	}

	out := map[string]any{
		"runId":      run.ID,
		"workflowId": run.WorkflowID,
		"status":     run.Status,
		"directory":  directory,
		"hint":       "Run started in background. Poll with action=\"status\" using runId.",
	}
	b, _ := json.MarshalIndent(out, "", "  ")
	return &Result{Output: string(b)}, nil
}

func (t *WorkflowTool) status(ctx context.Context, runID string) (*Result, error) {
	if runID == "" {
		return &Result{Error: "runId is required for action=status"}, nil
	}
	run, err := t.svc.GetRun(ctx, runID)
	if err != nil {
		return &Result{Error: fmt.Sprintf("status failed: %v", err)}, nil
	}
	if run == nil {
		return &Result{Error: fmt.Sprintf("run %q not found", runID)}, nil
	}

	type stepView struct {
		Index     int    `json:"index"`
		Role      string `json:"role,omitempty"`
		Status    string `json:"status"`
		Iteration int    `json:"iteration,omitempty"`
		Error     string `json:"error,omitempty"`
	}
	steps := make([]stepView, len(run.Steps))
	for i, s := range run.Steps {
		steps[i] = stepView{
			Index:     s.StepIndex,
			Status:    string(s.Status),
			Iteration: s.Iteration,
			Error:     s.Error,
		}
	}
	out := map[string]any{
		"runId":            run.ID,
		"workflowId":       run.WorkflowID,
		"workflowName":     run.WorkflowName,
		"status":           run.Status,
		"currentStepIndex": run.CurrentStepIndex,
		"totalIterations":  run.TotalIterations,
		"error":            run.Error,
		"steps":            steps,
	}
	b, _ := json.MarshalIndent(out, "", "  ")
	return &Result{Output: string(b)}, nil
}

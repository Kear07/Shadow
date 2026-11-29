package tool

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"github.com/kear07/ghost-server/internal/workflow"
)

// mockWorkflowSvc implements WorkflowService for testing.
type mockWorkflowSvc struct {
	defs map[string]*workflow.WorkflowDefinition
	runs map[string]*workflow.WorkflowRunWithSteps

	listErr   error
	getErr    error
	createErr error
	runErr    error

	startRunCalled struct {
		workflowID, task, directory string
	}
}

func newMockSvc() *mockWorkflowSvc {
	return &mockWorkflowSvc{
		defs: make(map[string]*workflow.WorkflowDefinition),
		runs: make(map[string]*workflow.WorkflowRunWithSteps),
	}
}

func (m *mockWorkflowSvc) ListWorkflows(_ context.Context) ([]*workflow.WorkflowDefinition, error) {
	if m.listErr != nil {
		return nil, m.listErr
	}
	out := make([]*workflow.WorkflowDefinition, 0, len(m.defs))
	for _, d := range m.defs {
		out = append(out, d)
	}
	return out, nil
}

func (m *mockWorkflowSvc) GetWorkflow(_ context.Context, id string) (*workflow.WorkflowDefinition, error) {
	if m.getErr != nil {
		return nil, m.getErr
	}
	return m.defs[id], nil
}

func (m *mockWorkflowSvc) CreateWorkflow(_ context.Context, req workflow.CreateWorkflowRequest) (*workflow.WorkflowDefinition, error) {
	if m.createErr != nil {
		return nil, m.createErr
	}
	def := &workflow.WorkflowDefinition{
		ID: "wf-" + req.Name, Name: req.Name, Description: req.Description, Steps: req.Steps,
	}
	m.defs[def.ID] = def
	return def, nil
}

func (m *mockWorkflowSvc) StartRun(_ context.Context, workflowID, task, directory string) (*workflow.WorkflowRunWithSteps, error) {
	if m.runErr != nil {
		return nil, m.runErr
	}
	m.startRunCalled.workflowID = workflowID
	m.startRunCalled.task = task
	m.startRunCalled.directory = directory
	run := &workflow.WorkflowRunWithSteps{
		WorkflowRun: workflow.WorkflowRun{
			ID: "run-1", WorkflowID: workflowID, Status: workflow.RunStatusRunning,
		},
	}
	m.runs[run.ID] = run
	return run, nil
}

func (m *mockWorkflowSvc) GetRun(_ context.Context, id string) (*workflow.WorkflowRunWithSteps, error) {
	return m.runs[id], nil
}

// ─── Tests ─────────────────────────────────────────────────────────────

func TestWorkflowTool_NameAndAvailability(t *testing.T) {
	svc := newMockSvc()
	tool := NewWorkflowTool(svc)
	if tool.Name() != "workflow" {
		t.Errorf("Name() = %q, want \"workflow\"", tool.Name())
	}
	if !tool.IsAvailable() {
		t.Error("expected available with non-nil svc")
	}
	if NewWorkflowTool(nil).IsAvailable() {
		t.Error("expected unavailable with nil svc")
	}
}

func TestWorkflowTool_NilService(t *testing.T) {
	tool := NewWorkflowTool(nil)
	res, err := tool.Execute(context.Background(), json.RawMessage(`{"action":"list"}`))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if res.Error == "" {
		t.Error("expected error when svc is nil")
	}
}

func TestWorkflowTool_InvalidJSON(t *testing.T) {
	tool := NewWorkflowTool(newMockSvc())
	_, err := tool.Execute(context.Background(), json.RawMessage(`{not json`))
	if err == nil {
		t.Error("expected error for invalid JSON")
	}
}

func TestWorkflowTool_UnknownAction(t *testing.T) {
	tool := NewWorkflowTool(newMockSvc())
	res, _ := tool.Execute(context.Background(), json.RawMessage(`{"action":"bogus"}`))
	if res.Error == "" || !strings.Contains(res.Error, "unknown action") {
		t.Errorf("expected unknown action error, got %q", res.Error)
	}
}

func TestWorkflowTool_ListEmpty(t *testing.T) {
	tool := NewWorkflowTool(newMockSvc())
	res, _ := tool.Execute(context.Background(), json.RawMessage(`{"action":"list"}`))
	if res.Error != "" {
		t.Errorf("unexpected error: %q", res.Error)
	}
	if !strings.Contains(res.Output, "No workflows defined") {
		t.Errorf("expected empty list message, got %q", res.Output)
	}
}

func TestWorkflowTool_ListWithItems(t *testing.T) {
	svc := newMockSvc()
	svc.defs["wf-1"] = &workflow.WorkflowDefinition{
		ID: "wf-1", Name: "Validador", Description: "Valida o back",
		Steps: []workflow.WorkflowStep{{ID: "s1", Role: workflow.RoleReviewer}},
	}
	tool := NewWorkflowTool(svc)
	res, _ := tool.Execute(context.Background(), json.RawMessage(`{"action":"list"}`))
	if res.Error != "" {
		t.Fatalf("unexpected error: %q", res.Error)
	}
	if !strings.Contains(res.Output, "Validador") || !strings.Contains(res.Output, "wf-1") {
		t.Errorf("expected list output to contain workflow info, got %q", res.Output)
	}
}

func TestWorkflowTool_ListError(t *testing.T) {
	svc := newMockSvc()
	svc.listErr = errors.New("boom")
	tool := NewWorkflowTool(svc)
	res, _ := tool.Execute(context.Background(), json.RawMessage(`{"action":"list"}`))
	if !strings.Contains(res.Error, "list failed") {
		t.Errorf("expected list failed error, got %q", res.Error)
	}
}

func TestWorkflowTool_GetMissingID(t *testing.T) {
	tool := NewWorkflowTool(newMockSvc())
	res, _ := tool.Execute(context.Background(), json.RawMessage(`{"action":"get"}`))
	if !strings.Contains(res.Error, "id is required") {
		t.Errorf("expected id required error, got %q", res.Error)
	}
}

func TestWorkflowTool_GetNotFound(t *testing.T) {
	tool := NewWorkflowTool(newMockSvc())
	res, _ := tool.Execute(context.Background(), json.RawMessage(`{"action":"get","id":"nope"}`))
	if !strings.Contains(res.Error, "not found") {
		t.Errorf("expected not found error, got %q", res.Error)
	}
}

func TestWorkflowTool_GetSuccess(t *testing.T) {
	svc := newMockSvc()
	svc.defs["wf-1"] = &workflow.WorkflowDefinition{ID: "wf-1", Name: "Test"}
	tool := NewWorkflowTool(svc)
	res, _ := tool.Execute(context.Background(), json.RawMessage(`{"action":"get","id":"wf-1"}`))
	if res.Error != "" {
		t.Fatalf("unexpected error: %q", res.Error)
	}
	if !strings.Contains(res.Output, "wf-1") {
		t.Errorf("expected output to include id, got %q", res.Output)
	}
}

func TestWorkflowTool_CreateMissingName(t *testing.T) {
	tool := NewWorkflowTool(newMockSvc())
	res, _ := tool.Execute(context.Background(), json.RawMessage(`{"action":"create","steps":[{"role":"developer","description":"x"}]}`))
	if !strings.Contains(res.Error, "name is required") {
		t.Errorf("expected name required error, got %q", res.Error)
	}
}

func TestWorkflowTool_CreateNoSteps(t *testing.T) {
	tool := NewWorkflowTool(newMockSvc())
	res, _ := tool.Execute(context.Background(), json.RawMessage(`{"action":"create","name":"X"}`))
	if !strings.Contains(res.Error, "at least one step") {
		t.Errorf("expected step required error, got %q", res.Error)
	}
}

func TestWorkflowTool_CreateInvalidRole(t *testing.T) {
	tool := NewWorkflowTool(newMockSvc())
	res, _ := tool.Execute(context.Background(), json.RawMessage(`{"action":"create","name":"X","steps":[{"role":"bogus","description":"x"}]}`))
	if !strings.Contains(res.Error, "invalid role") {
		t.Errorf("expected invalid role error, got %q", res.Error)
	}
}

func TestWorkflowTool_CreateMissingDescription(t *testing.T) {
	tool := NewWorkflowTool(newMockSvc())
	res, _ := tool.Execute(context.Background(), json.RawMessage(`{"action":"create","name":"X","steps":[{"role":"developer","description":"  "}]}`))
	if !strings.Contains(res.Error, "description is required") {
		t.Errorf("expected description error, got %q", res.Error)
	}
}

func TestWorkflowTool_CreateSuccess(t *testing.T) {
	svc := newMockSvc()
	tool := NewWorkflowTool(svc)
	body := `{
		"action":"create",
		"name":"Validador",
		"description":"Valida back",
		"steps":[
			{"role":"reviewer","description":"Revisa o codigo"},
			{"role":"tester","description":"Roda testes","maxIterations":5}
		]
	}`
	res, _ := tool.Execute(context.Background(), json.RawMessage(body))
	if res.Error != "" {
		t.Fatalf("unexpected error: %q", res.Error)
	}
	if !strings.Contains(res.Output, "Validador") {
		t.Errorf("expected output to include workflow name, got %q", res.Output)
	}
	def := svc.defs["wf-Validador"]
	if def == nil {
		t.Fatal("workflow not stored")
	}
	if len(def.Steps) != 2 {
		t.Fatalf("expected 2 steps, got %d", len(def.Steps))
	}
	if def.Steps[0].ModelID != workflowDefaultModel {
		t.Errorf("expected default model on step, got %q", def.Steps[0].ModelID)
	}
	if def.Steps[0].MaxIterations != 3 {
		t.Errorf("expected default maxIterations=3, got %d", def.Steps[0].MaxIterations)
	}
	if def.Steps[1].MaxIterations != 5 {
		t.Errorf("expected explicit maxIterations=5, got %d", def.Steps[1].MaxIterations)
	}
}

func TestWorkflowTool_RunMissingID(t *testing.T) {
	tool := NewWorkflowTool(newMockSvc())
	res, _ := tool.Execute(context.Background(), json.RawMessage(`{"action":"run","task":"do it"}`))
	if !strings.Contains(res.Error, "id is required") {
		t.Errorf("expected id required, got %q", res.Error)
	}
}

func TestWorkflowTool_RunMissingTask(t *testing.T) {
	tool := NewWorkflowTool(newMockSvc())
	res, _ := tool.Execute(context.Background(), json.RawMessage(`{"action":"run","id":"wf-1"}`))
	if !strings.Contains(res.Error, "task is required") {
		t.Errorf("expected task required, got %q", res.Error)
	}
}

func TestWorkflowTool_RunUsesWorkDir(t *testing.T) {
	svc := newMockSvc()
	tool := NewWorkflowTool(svc)
	ctx := context.WithValue(context.Background(), WorkDirKey, "/my/project")
	res, _ := tool.Execute(ctx, json.RawMessage(`{"action":"run","id":"wf-1","task":"go"}`))
	if res.Error != "" {
		t.Fatalf("unexpected error: %q", res.Error)
	}
	if svc.startRunCalled.directory != "/my/project" {
		t.Errorf("expected directory=/my/project, got %q", svc.startRunCalled.directory)
	}
	if !strings.Contains(res.Output, "run-1") {
		t.Errorf("expected runId in output, got %q", res.Output)
	}
}

func TestWorkflowTool_StatusMissingRunID(t *testing.T) {
	tool := NewWorkflowTool(newMockSvc())
	res, _ := tool.Execute(context.Background(), json.RawMessage(`{"action":"status"}`))
	if !strings.Contains(res.Error, "runId is required") {
		t.Errorf("expected runId required, got %q", res.Error)
	}
}

func TestWorkflowTool_StatusNotFound(t *testing.T) {
	tool := NewWorkflowTool(newMockSvc())
	res, _ := tool.Execute(context.Background(), json.RawMessage(`{"action":"status","runId":"missing"}`))
	if !strings.Contains(res.Error, "not found") {
		t.Errorf("expected not found, got %q", res.Error)
	}
}

func TestWorkflowTool_StatusSuccess(t *testing.T) {
	svc := newMockSvc()
	svc.runs["run-x"] = &workflow.WorkflowRunWithSteps{
		WorkflowRun: workflow.WorkflowRun{
			ID: "run-x", WorkflowName: "Test", Status: workflow.RunStatusRunning, CurrentStepIndex: 1,
		},
		Steps: []workflow.StepRun{
			{StepIndex: 0, Status: workflow.StepDone},
			{StepIndex: 1, Status: workflow.StepRunning, Iteration: 2},
		},
	}
	tool := NewWorkflowTool(svc)
	res, _ := tool.Execute(context.Background(), json.RawMessage(`{"action":"status","runId":"run-x"}`))
	if res.Error != "" {
		t.Fatalf("unexpected error: %q", res.Error)
	}
	if !strings.Contains(res.Output, "run-x") {
		t.Errorf("expected runId in output, got %q", res.Output)
	}
	if !strings.Contains(res.Output, "running") {
		t.Errorf("expected status in output, got %q", res.Output)
	}
}

func TestWorkflowTool_ParametersIsValidJSON(t *testing.T) {
	tool := NewWorkflowTool(newMockSvc())
	var schema map[string]any
	if err := json.Unmarshal(tool.Parameters(), &schema); err != nil {
		t.Errorf("Parameters() not valid JSON: %v", err)
	}
}

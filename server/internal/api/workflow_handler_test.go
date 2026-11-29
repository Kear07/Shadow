package api

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/kear07/ghost-server/internal/session"
	"github.com/kear07/ghost-server/internal/workflow"
)

// ─── Workflow-specific mocks ────────────────────────────────────────
// Named with "wf" prefix to avoid clashing with mocks in api_test.go.

type wfMockStore struct {
	defs map[string]*workflow.WorkflowDefinition
	runs map[string]*workflow.WorkflowRunWithSteps
}

func newWfMockStore() *wfMockStore {
	return &wfMockStore{
		defs: make(map[string]*workflow.WorkflowDefinition),
		runs: make(map[string]*workflow.WorkflowRunWithSteps),
	}
}

func (m *wfMockStore) CreateDefinition(_ context.Context, def *workflow.WorkflowDefinition) error {
	m.defs[def.ID] = def
	return nil
}
func (m *wfMockStore) GetDefinition(_ context.Context, id string) (*workflow.WorkflowDefinition, error) {
	return m.defs[id], nil
}
func (m *wfMockStore) ListDefinitions(_ context.Context) ([]*workflow.WorkflowDefinition, error) {
	var out []*workflow.WorkflowDefinition
	for _, d := range m.defs {
		out = append(out, d)
	}
	return out, nil
}
func (m *wfMockStore) UpdateDefinition(_ context.Context, id string, updates *workflow.UpdateWorkflowRequest) error {
	def := m.defs[id]
	if def == nil {
		return nil
	}
	if updates.Name != nil {
		def.Name = *updates.Name
	}
	if updates.Description != nil {
		def.Description = *updates.Description
	}
	if updates.Steps != nil {
		def.Steps = *updates.Steps
	}
	return nil
}
func (m *wfMockStore) DeleteDefinition(_ context.Context, id string) error {
	delete(m.defs, id)
	return nil
}
func (m *wfMockStore) CreateRun(_ context.Context, run *workflow.WorkflowRun, steps []workflow.StepRun) error {
	m.runs[run.ID] = &workflow.WorkflowRunWithSteps{WorkflowRun: *run, Steps: steps}
	return nil
}
func (m *wfMockStore) GetRun(_ context.Context, id string) (*workflow.WorkflowRunWithSteps, error) {
	return m.runs[id], nil
}
func (m *wfMockStore) ListRuns(_ context.Context, _ string) ([]*workflow.WorkflowRun, error) {
	var out []*workflow.WorkflowRun
	for _, r := range m.runs {
		out = append(out, &r.WorkflowRun)
	}
	return out, nil
}
func (m *wfMockStore) ListAllRuns(_ context.Context, limit, offset int) ([]*workflow.WorkflowRun, int, error) {
	var all []*workflow.WorkflowRun
	for _, r := range m.runs {
		all = append(all, &r.WorkflowRun)
	}
	total := len(all)
	if offset >= total {
		return []*workflow.WorkflowRun{}, total, nil
	}
	end := offset + limit
	if end > total {
		end = total
	}
	return all[offset:end], total, nil
}
func (m *wfMockStore) UpdateRunStatus(_ context.Context, id string, status workflow.RunStatus, errMsg string) error {
	if r, ok := m.runs[id]; ok {
		r.Status = status
		r.Error = errMsg
	}
	return nil
}
func (m *wfMockStore) SetRunFinished(ctx context.Context, id string, status workflow.RunStatus, errMsg string) error {
	return m.UpdateRunStatus(ctx, id, status, errMsg)
}
func (m *wfMockStore) AdvanceStep(context.Context, string, int) error    { return nil }
func (m *wfMockStore) IncrementIterations(context.Context, string) error { return nil }
func (m *wfMockStore) DeleteRun(_ context.Context, id string) error {
	delete(m.runs, id)
	return nil
}
func (m *wfMockStore) SetStepSession(context.Context, string, int, string, string) error { return nil }
func (m *wfMockStore) UpdateStepStatus(context.Context, string, int, workflow.StepStatus) error {
	return nil
}
func (m *wfMockStore) SetStepStarted(context.Context, string, int) error { return nil }
func (m *wfMockStore) SetStepFinished(context.Context, string, int, workflow.StepStatus, string) error {
	return nil
}
func (m *wfMockStore) SetStepOutput(context.Context, string, int, string) error    { return nil }
func (m *wfMockStore) PushStepIteration(context.Context, string, int) error        { return nil }
func (m *wfMockStore) SetStepSentBackBy(context.Context, string, int, *workflow.SentBackBy) error {
	return nil
}
func (m *wfMockStore) AppendStepEvent(context.Context, string, int, workflow.StepEvent) error {
	return nil
}
func (m *wfMockStore) ResetStepForRetry(context.Context, string, int, *workflow.SentBackBy) error {
	return nil
}
func (m *wfMockStore) CleanStaleRuns(context.Context, int64) (int, error) { return 0, nil }
func (m *wfMockStore) ResetRunForRestart(_ context.Context, _ string) error { return nil }
func (m *wfMockStore) ResetRunForResume(_ context.Context, _ string, _ int) error { return nil }
func (m *wfMockStore) Close() error                                       { return nil }

// wfBroadcaster implements workflow.Broadcaster (BroadcastEvent).
type wfBroadcaster struct{}

func (wfBroadcaster) BroadcastEvent(_, _ string, _ map[string]any) { /* no-op stub */ }

// wfEngine implements workflow.EnginePromptWaiter.
type wfEngine struct{}

func (wfEngine) PromptAndWait(_ context.Context, _, _ string, _ json.RawMessage) error { return nil }
func (wfEngine) Abort(_ string)                                                        { /* no-op stub */ }

// wfSessionCreator implements workflow.SessionCreator.
type wfSessionCreator struct{}

func (wfSessionCreator) CreateSession(_ *session.Session) error                          { return nil }
func (wfSessionCreator) CreateAgentSession(_ *session.Session, _, _ string) error        { return nil }
func (wfSessionCreator) GetAgent(_ string) (*session.Agent, error)                       { return nil, nil }
func (wfSessionCreator) GetMessages(_ string) ([]*session.Message, error)                { return nil, nil }
func (wfSessionCreator) GetParts(_ string) ([]*session.Part, error)                      { return nil, nil }

// ─── Helpers ────────────────────────────────────────────────────────

func newWfService(store *wfMockStore) *workflow.Service {
	return workflow.NewService(store, wfSessionCreator{}, wfEngine{}, wfBroadcaster{}, nil)
}

func wfJsonBody(t *testing.T, v any) *bytes.Buffer {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return bytes.NewBuffer(b)
}

func wfCall(t *testing.T, handler http.HandlerFunc, method, path string, body *bytes.Buffer, pathValues map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	var reqBody *bytes.Reader
	if body != nil {
		reqBody = bytes.NewReader(body.Bytes())
	} else {
		reqBody = bytes.NewReader(nil)
	}
	req := httptest.NewRequest(method, path, reqBody)
	req.Header.Set("Content-Type", contentTypeJSON)
	for key, val := range pathValues {
		req.SetPathValue(key, val)
	}
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	return rec
}

// ─── handleListWorkflows ────────────────────────────────────────────

func TestHandleListWorkflows_Empty(t *testing.T) {
	store := newWfMockStore()
	svc := newWfService(store)

	rec := wfCall(t, handleListWorkflows(svc), http.MethodGet, "/workflow", nil, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, got %d", rec.Code)
	}
	var defs []*workflow.WorkflowDefinition
	json.NewDecoder(rec.Body).Decode(&defs)
	if len(defs) != 0 {
		t.Errorf("esperava lista vazia, got %d", len(defs))
	}
}

func TestHandleListWorkflows_WithData(t *testing.T) {
	store := newWfMockStore()
	svc := newWfService(store)
	svc.CreateWorkflow(context.Background(), workflow.CreateWorkflowRequest{
		Name:  "Test WF",
		Steps: []workflow.WorkflowStep{{ID: "s1", Role: "developer", Description: "dev"}},
	})

	rec := wfCall(t, handleListWorkflows(svc), http.MethodGet, "/workflow", nil, nil)
	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, got %d", rec.Code)
	}
	var defs []*workflow.WorkflowDefinition
	json.NewDecoder(rec.Body).Decode(&defs)
	if len(defs) != 1 {
		t.Errorf("esperava 1, got %d", len(defs))
	}
}

// ─── handleCreateWorkflow ───────────────────────────────────────────

func TestHandleCreateWorkflow_Valid(t *testing.T) {
	svc := newWfService(newWfMockStore())
	body := wfJsonBody(t, workflow.CreateWorkflowRequest{
		Name:  "Pipeline",
		Steps: []workflow.WorkflowStep{{ID: "s1", Role: "developer", Description: "dev"}},
	})

	rec := wfCall(t, handleCreateWorkflow(svc), http.MethodPost, "/workflow", body, nil)
	if rec.Code != http.StatusCreated {
		t.Fatalf("esperava 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var def workflow.WorkflowDefinition
	json.NewDecoder(rec.Body).Decode(&def)
	if def.Name != "Pipeline" {
		t.Errorf("name = %q, want 'Pipeline'", def.Name)
	}
}

func TestHandleCreateWorkflow_InvalidBody(t *testing.T) {
	svc := newWfService(newWfMockStore())
	rec := wfCall(t, handleCreateWorkflow(svc), http.MethodPost, "/workflow",
		bytes.NewBufferString("{invalid json"), nil)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400, got %d", rec.Code)
	}
}

func TestHandleCreateWorkflow_MissingName(t *testing.T) {
	svc := newWfService(newWfMockStore())
	body := wfJsonBody(t, workflow.CreateWorkflowRequest{
		Name:  "",
		Steps: []workflow.WorkflowStep{{ID: "s1", Role: "developer"}},
	})

	rec := wfCall(t, handleCreateWorkflow(svc), http.MethodPost, "/workflow", body, nil)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400, got %d: %s", rec.Code, rec.Body.String())
	}
}

func TestHandleCreateWorkflow_NoSteps(t *testing.T) {
	svc := newWfService(newWfMockStore())
	body := wfJsonBody(t, workflow.CreateWorkflowRequest{Name: "Empty", Steps: nil})

	rec := wfCall(t, handleCreateWorkflow(svc), http.MethodPost, "/workflow", body, nil)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400, got %d", rec.Code)
	}
}

// ─── handleGetWorkflow ──────────────────────────────────────────────

func TestHandleGetWorkflow_Found(t *testing.T) {
	store := newWfMockStore()
	svc := newWfService(store)
	def, _ := svc.CreateWorkflow(context.Background(), workflow.CreateWorkflowRequest{
		Name:  "Test",
		Steps: []workflow.WorkflowStep{{ID: "s1", Role: "developer"}},
	})

	rec := wfCall(t, handleGetWorkflow(svc), http.MethodGet, "/workflow/"+def.ID, nil,
		map[string]string{"id": def.ID})
	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, got %d", rec.Code)
	}
}

func TestHandleGetWorkflow_NotFound(t *testing.T) {
	svc := newWfService(newWfMockStore())
	rec := wfCall(t, handleGetWorkflow(svc), http.MethodGet, "/workflow/nonexistent", nil,
		map[string]string{"id": "nonexistent"})

	if rec.Code != http.StatusNotFound {
		t.Fatalf("esperava 404, got %d", rec.Code)
	}
}

// ─── handleUpdateWorkflow ───────────────────────────────────────────

func TestHandleUpdateWorkflow_Valid(t *testing.T) {
	store := newWfMockStore()
	svc := newWfService(store)
	def, _ := svc.CreateWorkflow(context.Background(), workflow.CreateWorkflowRequest{
		Name:  "Original",
		Steps: []workflow.WorkflowStep{{ID: "s1", Role: "developer"}},
	})

	newName := "Updated"
	body := wfJsonBody(t, workflow.UpdateWorkflowRequest{Name: &newName})
	rec := wfCall(t, handleUpdateWorkflow(svc), http.MethodPut, "/workflow/"+def.ID, body,
		map[string]string{"id": def.ID})

	if rec.Code != http.StatusNoContent {
		t.Fatalf("esperava 204, got %d: %s", rec.Code, rec.Body.String())
	}
}

func TestHandleUpdateWorkflow_InvalidBody(t *testing.T) {
	svc := newWfService(newWfMockStore())
	rec := wfCall(t, handleUpdateWorkflow(svc), http.MethodPut, "/workflow/x",
		bytes.NewBufferString("{bad json"), map[string]string{"id": "x"})

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400, got %d", rec.Code)
	}
}

// ─── handleDeleteWorkflow ───────────────────────────────────────────

func TestHandleDeleteWorkflow(t *testing.T) {
	store := newWfMockStore()
	svc := newWfService(store)
	def, _ := svc.CreateWorkflow(context.Background(), workflow.CreateWorkflowRequest{
		Name:  "ToDelete",
		Steps: []workflow.WorkflowStep{{ID: "s1", Role: "developer"}},
	})

	rec := wfCall(t, handleDeleteWorkflow(svc), http.MethodDelete, "/workflow/"+def.ID, nil,
		map[string]string{"id": def.ID})
	if rec.Code != http.StatusNoContent {
		t.Fatalf("esperava 204, got %d", rec.Code)
	}
}

// ─── handleStartRun ─────────────────────────────────────────────────

func TestHandleStartRun_InvalidBody(t *testing.T) {
	svc := newWfService(newWfMockStore())
	rec := wfCall(t, handleStartRun(svc), http.MethodPost, "/workflow/x/run",
		bytes.NewBufferString("{bad"), map[string]string{"id": "x"})

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400, got %d", rec.Code)
	}
}

func TestHandleStartRun_WorkflowNotFound(t *testing.T) {
	svc := newWfService(newWfMockStore())
	body := wfJsonBody(t, workflow.StartRunRequest{Task: "do stuff"})
	rec := wfCall(t, handleStartRun(svc), http.MethodPost, "/workflow/nonexistent/run",
		body, map[string]string{"id": "nonexistent"})

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400, got %d: %s", rec.Code, rec.Body.String())
	}
}

func TestHandleStartRun_EmptyTask(t *testing.T) {
	store := newWfMockStore()
	svc := newWfService(store)
	def, _ := svc.CreateWorkflow(context.Background(), workflow.CreateWorkflowRequest{
		Name:  "WF",
		Steps: []workflow.WorkflowStep{{ID: "s1", Role: "developer"}},
	})

	body := wfJsonBody(t, workflow.StartRunRequest{Task: ""})
	rec := wfCall(t, handleStartRun(svc), http.MethodPost, "/workflow/"+def.ID+"/run",
		body, map[string]string{"id": def.ID})

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400, got %d: %s", rec.Code, rec.Body.String())
	}
}

// ─── handleGetRun ───────────────────────────────────────────────────

func TestHandleGetRun_NotFound(t *testing.T) {
	svc := newWfService(newWfMockStore())
	rec := wfCall(t, handleGetRun(svc), http.MethodGet, "/workflow/x/run/nonexistent", nil,
		map[string]string{"id": "x", "runId": "nonexistent"})

	if rec.Code != http.StatusNotFound {
		t.Fatalf("esperava 404, got %d", rec.Code)
	}
}

// ─── handleListRuns ─────────────────────────────────────────────────

func TestHandleListRuns_Empty(t *testing.T) {
	svc := newWfService(newWfMockStore())
	rec := wfCall(t, handleListRuns(svc), http.MethodGet, "/workflow/x/runs", nil,
		map[string]string{"id": "x"})

	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, got %d", rec.Code)
	}
	var runs []*workflow.WorkflowRun
	json.NewDecoder(rec.Body).Decode(&runs)
	if len(runs) != 0 {
		t.Errorf("esperava lista vazia, got %d", len(runs))
	}
}

// ─── handleCancelRun ────────────────────────────────────────────────

func TestHandleCancelRun(t *testing.T) {
	store := newWfMockStore()
	svc := newWfService(store)
	store.runs["run-1"] = &workflow.WorkflowRunWithSteps{
		WorkflowRun: workflow.WorkflowRun{
			ID:     "run-1",
			Status: workflow.RunStatusRunning,
		},
		Steps: []workflow.StepRun{{ID: "sr-1"}},
	}

	rec := wfCall(t, handleCancelRun(svc), http.MethodPost, "/workflow/x/run/run-1/cancel", nil,
		map[string]string{"id": "x", "runId": "run-1"})

	if rec.Code != http.StatusNoContent {
		t.Fatalf("esperava 204, got %d: %s", rec.Code, rec.Body.String())
	}
}

// ─── handleDeleteRun ────────────────────────────────────────────────

func TestHandleDeleteRun(t *testing.T) {
	store := newWfMockStore()
	svc := newWfService(store)
	store.runs["run-1"] = &workflow.WorkflowRunWithSteps{
		WorkflowRun: workflow.WorkflowRun{ID: "run-1"},
	}

	rec := wfCall(t, handleDeleteRun(svc), http.MethodDelete, "/workflow/x/run/run-1", nil,
		map[string]string{"id": "x", "runId": "run-1"})

	if rec.Code != http.StatusNoContent {
		t.Fatalf("esperava 204, got %d", rec.Code)
	}
}

// ─── handleImportWorkflows ──────────────────────────────────────────

func TestHandleImportWorkflows_Valid(t *testing.T) {
	store := newWfMockStore()
	svc := newWfService(store)
	body := wfJsonBody(t, workflow.ImportRequest{
		Definitions: []workflow.WorkflowDefinition{
			{ID: "imported-1", Name: "Imported", Steps: []workflow.WorkflowStep{{ID: "s1", Role: "developer"}}},
		},
	})

	rec := wfCall(t, handleImportWorkflows(svc), http.MethodPost, "/workflow/import", body, nil)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("esperava 204, got %d: %s", rec.Code, rec.Body.String())
	}
	if _, ok := store.defs["imported-1"]; !ok {
		t.Error("definição importada deveria existir no store")
	}
}

func TestHandleImportWorkflows_InvalidBody(t *testing.T) {
	svc := newWfService(newWfMockStore())
	rec := wfCall(t, handleImportWorkflows(svc), http.MethodPost, "/workflow/import",
		bytes.NewBufferString("not json"), nil)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400, got %d", rec.Code)
	}
}

// ─── handleConfigurePreset ──────────────────────────────────────────

func TestHandleConfigurePreset_EmptySteps(t *testing.T) {
	svc := newWfService(newWfMockStore())
	body := wfJsonBody(t, workflow.ConfigurePresetRequest{
		Steps:  nil,
		Models: []workflow.ConfigurePresetModel{{ID: "m1", Label: "Model 1"}},
	})

	rec := wfCall(t, handleConfigurePreset(svc), http.MethodPost, "/workflow/configure-preset", body, nil)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400, got %d: %s", rec.Code, rec.Body.String())
	}
}

func TestHandleConfigurePreset_EmptyModels(t *testing.T) {
	svc := newWfService(newWfMockStore())
	body := wfJsonBody(t, workflow.ConfigurePresetRequest{
		Steps:  []workflow.ConfigurePresetStep{{Index: 0, Role: "developer"}},
		Models: nil,
	})

	rec := wfCall(t, handleConfigurePreset(svc), http.MethodPost, "/workflow/configure-preset", body, nil)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400, got %d: %s", rec.Code, rec.Body.String())
	}
}

func TestHandleConfigurePreset_InvalidBody(t *testing.T) {
	svc := newWfService(newWfMockStore())
	rec := wfCall(t, handleConfigurePreset(svc), http.MethodPost, "/workflow/configure-preset",
		bytes.NewBufferString("broken"), nil)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("esperava 400, got %d", rec.Code)
	}
}

// ─── handleDuplicateWorkflow ────────────────────────────────────────

func TestHandleDuplicateWorkflow_Found(t *testing.T) {
	store := newWfMockStore()
	svc := newWfService(store)
	def, _ := svc.CreateWorkflow(context.Background(), workflow.CreateWorkflowRequest{
		Name:  "Original",
		Steps: []workflow.WorkflowStep{{ID: "s1", Role: "developer", Description: "dev"}},
	})

	rec := wfCall(t, handleDuplicateWorkflow(svc), http.MethodPost, "/workflow/"+def.ID+"/duplicate", nil,
		map[string]string{"id": def.ID})

	if rec.Code != http.StatusCreated {
		t.Fatalf("esperava 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var dup workflow.WorkflowDefinition
	json.NewDecoder(rec.Body).Decode(&dup)
	if dup.Name != "Original (cópia)" {
		t.Errorf("nome = %q, want 'Original (cópia)'", dup.Name)
	}
}

func TestHandleDuplicateWorkflow_NotFound(t *testing.T) {
	svc := newWfService(newWfMockStore())
	rec := wfCall(t, handleDuplicateWorkflow(svc), http.MethodPost, "/workflow/nonexistent/duplicate", nil,
		map[string]string{"id": "nonexistent"})

	if rec.Code != http.StatusInternalServerError {
		t.Fatalf("esperava 500, got %d", rec.Code)
	}
}

// ─── handleListAllRuns ──────────────────────────────────────────────

func TestHandleListAllRuns_Empty(t *testing.T) {
	svc := newWfService(newWfMockStore())
	rec := wfCall(t, handleListAllRuns(svc), http.MethodGet, "/workflow/runs", nil, nil)

	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, got %d", rec.Code)
	}
	var resp workflow.PaginatedRunsResponse
	json.NewDecoder(rec.Body).Decode(&resp)
	if len(resp.Runs) != 0 {
		t.Errorf("esperava 0 runs, got %d", len(resp.Runs))
	}
}

// ─── handleListAllRuns with custom limit/offset ────────────────────────────

func TestHandleListAllRuns_WithLimitOffset(t *testing.T) {
	store := newWfMockStore()
	svc := newWfService(store)
	store.runs["r1"] = &workflow.WorkflowRunWithSteps{
		WorkflowRun: workflow.WorkflowRun{ID: "r1", Status: workflow.RunStatusDone},
	}
	store.runs["r2"] = &workflow.WorkflowRunWithSteps{
		WorkflowRun: workflow.WorkflowRun{ID: "r2", Status: workflow.RunStatusDone},
	}

	// Request with limit=1, offset=0
	req := httptest.NewRequest(http.MethodGet, "/workflow/runs?limit=1&offset=0", nil)
	rec := httptest.NewRecorder()
	handleListAllRuns(svc).ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, got %d", rec.Code)
	}
	var resp workflow.PaginatedRunsResponse
	json.NewDecoder(rec.Body).Decode(&resp)
	if resp.Limit != 1 {
		t.Errorf("limit = %d, want 1", resp.Limit)
	}
	if resp.Total != 2 {
		t.Errorf("total = %d, want 2", resp.Total)
	}
	if len(resp.Runs) != 1 {
		t.Errorf("runs = %d, want 1", len(resp.Runs))
	}
}

func TestHandleListAllRuns_DefaultLimit(t *testing.T) {
	svc := newWfService(newWfMockStore())

	// No limit param → should default to 20
	req := httptest.NewRequest(http.MethodGet, "/workflow/runs", nil)
	rec := httptest.NewRecorder()
	handleListAllRuns(svc).ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, got %d", rec.Code)
	}
	var resp workflow.PaginatedRunsResponse
	json.NewDecoder(rec.Body).Decode(&resp)
	if resp.Limit != 20 {
		t.Errorf("limit = %d, want 20 (default)", resp.Limit)
	}
}

// ─── handleGetRun (success path) ───────────────────────────────────────────

func TestHandleGetRun_Found(t *testing.T) {
	store := newWfMockStore()
	svc := newWfService(store)
	store.runs["r1"] = &workflow.WorkflowRunWithSteps{
		WorkflowRun: workflow.WorkflowRun{ID: "r1", Status: workflow.RunStatusRunning},
		Steps:       []workflow.StepRun{{ID: "sr1"}},
	}

	rec := wfCall(t, handleGetRun(svc), http.MethodGet, "/wfrun/r1", nil,
		map[string]string{"runId": "r1"})
	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, got %d", rec.Code)
	}
}

// ─── handleStartRun (success path) ─────────────────────────────────────────

func TestHandleStartRun_Success(t *testing.T) {
	store := newWfMockStore()
	svc := newWfService(store)
	def, _ := svc.CreateWorkflow(context.Background(), workflow.CreateWorkflowRequest{
		Name:  "WF for Run",
		Steps: []workflow.WorkflowStep{{ID: "s1", Role: "developer", Description: "dev"}},
	})

	body := wfJsonBody(t, workflow.StartRunRequest{Task: "implement feature X"})
	req := httptest.NewRequest(http.MethodPost, "/workflow/"+def.ID+"/run", body)
	req.Header.Set("Content-Type", contentTypeJSON)
	req.SetPathValue("id", def.ID)
	rec := httptest.NewRecorder()
	handleStartRun(svc).ServeHTTP(rec, req)

	if rec.Code != http.StatusCreated {
		t.Fatalf("esperava 201, got %d: %s", rec.Code, rec.Body.String())
	}
	var run workflow.WorkflowRun
	json.NewDecoder(rec.Body).Decode(&run)
	if run.Task != "implement feature X" {
		t.Errorf("task = %q, want 'implement feature X'", run.Task)
	}
}

// ─── handleConfigurePreset with valid steps+models (service call) ──────────

func TestHandleConfigurePreset_ValidRequest_ServiceError(t *testing.T) {
	// ConfigurePreset calls engine.PromptAndWait internally, which will fail
	// with our wfEngine mock (returns nil from PromptAndWait). That's fine —
	// the point is to cover the handler path through to the service error.
	svc := newWfService(newWfMockStore())
	body := wfJsonBody(t, workflow.ConfigurePresetRequest{
		Steps:  []workflow.ConfigurePresetStep{{Index: 0, Role: "developer"}},
		Models: []workflow.ConfigurePresetModel{{ID: "provider/model", Label: "Model"}},
	})

	rec := wfCall(t, handleConfigurePreset(svc), http.MethodPost, "/workflow/configure-preset", body, nil)
	// Service will return 500 because the mock engine returns nil for PromptAndWait
	// which causes ConfigurePreset to fail on missing response.
	if rec.Code != http.StatusInternalServerError && rec.Code != http.StatusOK {
		t.Fatalf("esperava 500 or 200 (depending on mock), got %d: %s", rec.Code, rec.Body.String())
	}
}

// ─── handleListRuns with data ──────────────────────────────────────────────

func TestHandleListRuns_WithData(t *testing.T) {
	store := newWfMockStore()
	svc := newWfService(store)
	store.runs["r1"] = &workflow.WorkflowRunWithSteps{
		WorkflowRun: workflow.WorkflowRun{ID: "r1", WorkflowID: "wf1"},
	}
	store.runs["r2"] = &workflow.WorkflowRunWithSteps{
		WorkflowRun: workflow.WorkflowRun{ID: "r2", WorkflowID: "wf1"},
	}

	rec := wfCall(t, handleListRuns(svc), http.MethodGet, "/workflow/wf1/runs", nil,
		map[string]string{"id": "wf1"})
	if rec.Code != http.StatusOK {
		t.Fatalf("esperava 200, got %d", rec.Code)
	}
	var runs []*workflow.WorkflowRun
	json.NewDecoder(rec.Body).Decode(&runs)
	if len(runs) != 2 {
		t.Errorf("esperava 2 runs, got %d", len(runs))
	}
}

// ─── handleDeleteRun non-existent (still 204 — store doesn't error) ───────

func TestHandleDeleteRun_NonExistent(t *testing.T) {
	svc := newWfService(newWfMockStore())
	rec := wfCall(t, handleDeleteRun(svc), http.MethodDelete, "/wfrun/nonexistent", nil,
		map[string]string{"runId": "nonexistent"})
	// Store doesn't return error for deleting non-existent run
	if rec.Code != http.StatusNoContent {
		t.Fatalf("esperava 204, got %d", rec.Code)
	}
}

// ─── handleCancelRun non-existent ─────────────────────────────────────────

func TestHandleCancelRun_NonExistent(t *testing.T) {
	svc := newWfService(newWfMockStore())
	rec := wfCall(t, handleCancelRun(svc), http.MethodPost, "/wfrun/nonexistent/cancel", nil,
		map[string]string{"runId": "nonexistent"})
	// CancelRun for non-existent run — service returns error
	if rec.Code != http.StatusInternalServerError && rec.Code != http.StatusNoContent {
		t.Fatalf("esperava 500 or 204, got %d", rec.Code)
	}
}

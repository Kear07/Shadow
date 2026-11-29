package api

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/kear07/ghost-server/internal/auth"
	"github.com/kear07/ghost-server/internal/config"
	"github.com/kear07/ghost-server/internal/mcp"
	"github.com/kear07/ghost-server/internal/workflow"
)

// newRouterDeps returns minimal Dependencies that won't panic during route registration.
func newRouterDeps(t *testing.T, wfSvc *workflow.Service) *Dependencies {
	t.Helper()
	hub := NewSSEHub()
	authMgr := auth.NewManager(t.TempDir())
mcpMgr := mcp.NewManager(map[string]config.MCPConfig{}, t.TempDir())
	t.Cleanup(mcpMgr.CloseAll)

	return &Dependencies{
		Store:     newMockStore(),
		Agents:    newMockStore(),
		Hub:       hub,
		Engine:    &stubEngine{},
		Registry:  &mockRegistry{},
		Config:    &config.Config{},
		Questions: NewQuestionManager(),
		Auth:      authMgr,
		MCP:       mcpMgr,
		Workflow:  wfSvc,
	}
}

// localReq creates a request with Host set to localhost to pass HostValidation middleware.
func localReq(method, path string) *http.Request {
	req := httptest.NewRequest(method, path, nil)
	req.Host = "localhost:4070"
	return req
}

// ── Workflow routes registered when Service is non-nil ──────────────────────

func TestNewRouter_WorkflowRoutesRegistered(t *testing.T) {
	store := newWfMockStore()
	svc := newWfService(store)

	deps := newRouterDeps(t, svc)
	router := NewRouter(deps)

	// Test a subset of workflow routes that don't conflict with catch-alls.
	// Use POST/PUT/DELETE routes (no catch-all interference) + specific GET routes.
	tests := []struct {
		method string
		path   string
	}{
		{http.MethodGet, "/workflow"},
		{http.MethodPost, "/workflow"},
		{http.MethodPost, "/workflow/import"},
		{http.MethodPost, "/workflow/configure-preset"},
		{http.MethodGet, "/workflow/runs"},
		{http.MethodPut, "/workflow/some-id"},
		{http.MethodDelete, "/workflow/some-id"},
		{http.MethodPost, "/workflow/some-id/duplicate"},
		{http.MethodPost, "/workflow/some-id/run"},
		{http.MethodGet, "/workflow/some-id/runs"},
		{http.MethodDelete, "/wfrun/some-run-id"},
		{http.MethodPost, "/wfrun/some-run-id/cancel"},
	}

	for _, tt := range tests {
		t.Run(tt.method+" "+tt.path, func(t *testing.T) {
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, localReq(tt.method, tt.path))

			if rec.Code == http.StatusNotFound {
				t.Errorf("expected route to be registered, got 404")
			}
		})
	}
}

// ── Workflow GET list returns proper JSON ────────────────────────────────────

func TestNewRouter_WorkflowListReturnsJSON(t *testing.T) {
	store := newWfMockStore()
	svc := newWfService(store)
	deps := newRouterDeps(t, svc)
	router := NewRouter(deps)

	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, localReq(http.MethodGet, "/workflow"))

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	ct := rec.Header().Get("Content-Type")
	if ct != contentTypeJSON {
		t.Errorf("Content-Type = %q, want application/json", ct)
	}
}

// ── Health endpoint always works ────────────────────────────────────────────

func TestNewRouter_HealthEndpoint(t *testing.T) {
	deps := newRouterDeps(t, nil)
	router := NewRouter(deps)

	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, localReq(http.MethodGet, "/healthz"))

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
}

// ── Wrong method on registered workflow route returns 405 ───────────────────

func TestNewRouter_WorkflowWrongMethod(t *testing.T) {
	store := newWfMockStore()
	svc := newWfService(store)
	deps := newRouterDeps(t, svc)
	router := NewRouter(deps)

	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, localReq(http.MethodPatch, "/workflow"))

	if rec.Code != http.StatusMethodNotAllowed {
		t.Errorf("expected 405 for PATCH /workflow, got %d", rec.Code)
	}
}

// ── Workflow route handlers are functional via handler-level tests ──────────

func TestNewRouter_WorkflowGetByID(t *testing.T) {
	// Test the handler directly to avoid full-router ambiguity issues.
	store := newWfMockStore()
	svc := newWfService(store)
	def, _ := svc.CreateWorkflow(context.Background(), workflow.CreateWorkflowRequest{
		Name:  "TestWF",
		Steps: []workflow.WorkflowStep{{ID: "s1", Role: "developer"}},
	})

	handler := handleGetWorkflow(svc)
	rec := wfCall(t, handler, http.MethodGet, "/workflow/"+def.ID, nil,
		map[string]string{"id": def.ID})

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
}

func TestNewRouter_WorkflowGetRunByID(t *testing.T) {
	store := newWfMockStore()
	svc := newWfService(store)
	store.runs["run-1"] = &workflow.WorkflowRunWithSteps{
		WorkflowRun: workflow.WorkflowRun{ID: "run-1", Status: workflow.RunStatusDone},
		Steps:       []workflow.StepRun{{ID: "sr-1"}},
	}

	handler := handleGetRun(svc)
	rec := wfCall(t, handler, http.MethodGet, "/wfrun/run-1", nil,
		map[string]string{"runId": "run-1"})

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}
}

// ── Verify router construction doesn't panic with/without Workflow ──────────

func TestNewRouter_ConstructionWithWorkflow(t *testing.T) {
	svc := newWfService(newWfMockStore())
	deps := newRouterDeps(t, svc)
	router := NewRouter(deps)
	if router == nil {
		t.Fatal("expected non-nil router")
	}
}

func TestNewRouter_ConstructionWithoutWorkflow(t *testing.T) {
	deps := newRouterDeps(t, nil)
	router := NewRouter(deps)
	if router == nil {
		t.Fatal("expected non-nil router")
	}
}

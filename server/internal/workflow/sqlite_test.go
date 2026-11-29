package workflow

import (
	"context"
	"path/filepath"
	"testing"
	"time"
)

const testErrorBroke = "something broke"

// ─── Helper ──────────────────────────────────────────────────────────

func newTestStore(t *testing.T) Store {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "test-workflow.db")
	store, err := NewSQLiteStore(dbPath)
	if err != nil {
		t.Fatalf("NewSQLiteStore: %v", err)
	}
	t.Cleanup(func() { store.Close() })
	return store
}

func sampleDefinition(id, name string) *WorkflowDefinition {
	return &WorkflowDefinition{
		ID:          id,
		Name:        name,
		Description: "Descrição de teste",
		Steps: []WorkflowStep{
			{ID: "s1", Role: RolePlanner, Description: "Planejar"},
			{ID: "s2", Role: RoleDeveloper, Description: "Implementar"},
			{ID: "s3", Role: RoleTester, Description: "Testar"},
		},
	}
}

func sampleRun(id, workflowID, name string, steps []WorkflowStep) (*WorkflowRun, []StepRun) {
	run := &WorkflowRun{
		ID:           id,
		WorkflowID:   workflowID,
		WorkflowName: name,
		Status:       RunStatusRunning,
		Task:         "Implementar feature X",
	}
	stepRuns := make([]StepRun, len(steps))
	for i, s := range steps {
		stepRuns[i] = StepRun{
			ID:            id + "-sr-" + s.ID, // unique per run
			RunID:         id,
			StepIndex:     i,
			StepID:        s.ID,
			Status:        StepPending,
			Events:        []StepEvent{},
			OutputHistory: []OutputHistoryEntry{},
		}
	}
	return run, stepRuns
}

// ─── NewSQLiteStore ──────────────────────────────────────────────────

func TestNewSQLiteStore_InvalidPath(t *testing.T) {
	_, err := NewSQLiteStore("/nonexistent/dir/deep/nested/db.sqlite")
	if err == nil {
		t.Fatal("esperava erro ao abrir DB em diretório inexistente")
	}
}

// ─── Definition CRUD ─────────────────────────────────────────────────

func TestCreateAndGetDefinition(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()

	def := sampleDefinition("wf-1", "Pipeline de Teste")

	if err := store.CreateDefinition(ctx, def); err != nil {
		t.Fatalf("CreateDefinition: %v", err)
	}

	got, err := store.GetDefinition(ctx, "wf-1")
	if err != nil {
		t.Fatalf("GetDefinition: %v", err)
	}
	if got == nil {
		t.Fatal("GetDefinition retornou nil")
	}

	if got.Name != "Pipeline de Teste" {
		t.Errorf("Name = %q, want %q", got.Name, "Pipeline de Teste")
	}
	if got.Description != "Descrição de teste" {
		t.Errorf("Description = %q, want %q", got.Description, "Descrição de teste")
	}
	if len(got.Steps) != 3 {
		t.Fatalf("Steps len = %d, want 3", len(got.Steps))
	}
	if got.Steps[0].Role != RolePlanner {
		t.Errorf("Steps[0].Role = %q, want %q", got.Steps[0].Role, RolePlanner)
	}
	if got.Steps[1].Role != RoleDeveloper {
		t.Errorf("Steps[1].Role = %q, want %q", got.Steps[1].Role, RoleDeveloper)
	}
	if got.CreatedAt.IsZero() {
		t.Error("CreatedAt não deveria ser zero")
	}
}

func TestGetDefinition_NotFound(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()

	got, err := store.GetDefinition(ctx, "nao-existe")
	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	if got != nil {
		t.Fatal("deveria retornar nil para ID inexistente")
	}
}

func TestCreateDefinition_DuplicateID(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()

	def := sampleDefinition("wf-dup", "Original")
	if err := store.CreateDefinition(ctx, def); err != nil {
		t.Fatalf("primeiro create: %v", err)
	}

	def2 := sampleDefinition("wf-dup", "Duplicata")
	err := store.CreateDefinition(ctx, def2)
	if err == nil {
		t.Fatal("esperava erro ao inserir ID duplicado")
	}
}

func TestListDefinitions(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()

	// Lista vazia
	defs, err := store.ListDefinitions(ctx)
	if err != nil {
		t.Fatalf("ListDefinitions vazio: %v", err)
	}
	if len(defs) != 0 {
		t.Fatalf("esperava lista vazia, got %d", len(defs))
	}

	// Inserir 3
	for i, name := range []string{"Alpha", "Beta", "Gamma"} {
		def := sampleDefinition("wf-list-"+name, name)
		def.UpdatedAt = time.Now().UTC().Add(time.Duration(i) * time.Second)
		if err := store.CreateDefinition(ctx, def); err != nil {
			t.Fatalf("create %s: %v", name, err)
		}
	}

	defs, err = store.ListDefinitions(ctx)
	if err != nil {
		t.Fatalf("ListDefinitions: %v", err)
	}
	if len(defs) != 3 {
		t.Fatalf("len = %d, want 3", len(defs))
	}

	// Ordenação: updated_at DESC → Gamma primeiro
	if defs[0].Name != "Gamma" {
		t.Errorf("primeiro deveria ser Gamma (mais recente), got %q", defs[0].Name)
	}
}

func TestUpdateDefinition(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()

	def := sampleDefinition("wf-upd", "Original")
	if err := store.CreateDefinition(ctx, def); err != nil {
		t.Fatalf("create: %v", err)
	}

	// Atualizar nome
	newName := "Renomeado"
	if err := store.UpdateDefinition(ctx, "wf-upd", &UpdateWorkflowRequest{
		Name: &newName,
	}); err != nil {
		t.Fatalf("update name: %v", err)
	}

	got, _ := store.GetDefinition(ctx, "wf-upd")
	if got.Name != "Renomeado" {
		t.Errorf("Name = %q, want %q", got.Name, "Renomeado")
	}

	// Atualizar description
	newDesc := "Nova descrição"
	if err := store.UpdateDefinition(ctx, "wf-upd", &UpdateWorkflowRequest{
		Description: &newDesc,
	}); err != nil {
		t.Fatalf("update desc: %v", err)
	}
	got, _ = store.GetDefinition(ctx, "wf-upd")
	if got.Description != "Nova descrição" {
		t.Errorf("Description = %q, want %q", got.Description, "Nova descrição")
	}

	// Atualizar steps
	newSteps := []WorkflowStep{
		{ID: "new-s1", Role: RoleReviewer, Description: "Revisar"},
	}
	if err := store.UpdateDefinition(ctx, "wf-upd", &UpdateWorkflowRequest{
		Steps: &newSteps,
	}); err != nil {
		t.Fatalf("update steps: %v", err)
	}
	got, _ = store.GetDefinition(ctx, "wf-upd")
	if len(got.Steps) != 1 {
		t.Fatalf("Steps len = %d, want 1", len(got.Steps))
	}
	if got.Steps[0].Role != RoleReviewer {
		t.Errorf("Steps[0].Role = %q, want %q", got.Steps[0].Role, RoleReviewer)
	}
}

func TestUpdateDefinition_PartialNoOp(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()

	def := sampleDefinition("wf-noop", "Original")
	if err := store.CreateDefinition(ctx, def); err != nil {
		t.Fatalf("create: %v", err)
	}

	// Update com nenhum campo preenchido
	if err := store.UpdateDefinition(ctx, "wf-noop", &UpdateWorkflowRequest{}); err != nil {
		t.Fatalf("update vazio: %v", err)
	}

	got, _ := store.GetDefinition(ctx, "wf-noop")
	if got.Name != "Original" {
		t.Errorf("Name deveria permanecer %q, got %q", "Original", got.Name)
	}
}

func TestDeleteDefinition(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()

	def := sampleDefinition("wf-del", "Para deletar")
	if err := store.CreateDefinition(ctx, def); err != nil {
		t.Fatalf("create: %v", err)
	}

	// Criar um run associado pra testar cascade
	run, stepRuns := sampleRun("run-del", "wf-del", "Para deletar", def.Steps)
	if err := store.CreateRun(ctx, run, stepRuns); err != nil {
		t.Fatalf("create run: %v", err)
	}

	// Deletar definição (deve deletar runs e step_runs)
	if err := store.DeleteDefinition(ctx, "wf-del"); err != nil {
		t.Fatalf("delete: %v", err)
	}

	got, _ := store.GetDefinition(ctx, "wf-del")
	if got != nil {
		t.Error("definição deveria ter sido deletada")
	}

	gotRun, _ := store.GetRun(ctx, "run-del")
	if gotRun != nil {
		t.Error("run associado deveria ter sido deletado")
	}
}

// ─── Run CRUD ────────────────────────────────────────────────────────

func TestCreateAndGetRun(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()

	def := sampleDefinition("wf-run", "Run Test")
	store.CreateDefinition(ctx, def)

	run, stepRuns := sampleRun("run-1", "wf-run", "Run Test", def.Steps)
	if err := store.CreateRun(ctx, run, stepRuns); err != nil {
		t.Fatalf("CreateRun: %v", err)
	}

	got, err := store.GetRun(ctx, "run-1")
	if err != nil {
		t.Fatalf("GetRun: %v", err)
	}
	if got == nil {
		t.Fatal("GetRun retornou nil")
	}

	if got.Status != RunStatusRunning {
		t.Errorf("Status = %q, want %q", got.Status, RunStatusRunning)
	}
	if got.Task != "Implementar feature X" {
		t.Errorf("Task = %q", got.Task)
	}
	if len(got.Steps) != 3 {
		t.Fatalf("Steps len = %d, want 3", len(got.Steps))
	}

	for i, step := range got.Steps {
		if step.StepIndex != i {
			t.Errorf("step %d: StepIndex = %d", i, step.StepIndex)
		}
		if step.Status != StepPending {
			t.Errorf("step %d: Status = %q, want pending", i, step.Status)
		}
		if step.Events == nil {
			t.Errorf("step %d: Events deveria ser slice vazio, não nil", i)
		}
		if step.OutputHistory == nil {
			t.Errorf("step %d: OutputHistory deveria ser slice vazio, não nil", i)
		}
	}
}

func TestGetRun_NotFound(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()

	got, err := store.GetRun(ctx, "nao-existe")
	if err != nil {
		t.Fatalf("erro inesperado: %v", err)
	}
	if got != nil {
		t.Fatal("deveria retornar nil para ID inexistente")
	}
}

func TestListRuns_ByWorkflowID(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()

	def := sampleDefinition("wf-lr", "List Runs")
	store.CreateDefinition(ctx, def)

	for _, id := range []string{"r1", "r2", "r3"} {
		run, stepRuns := sampleRun(id, "wf-lr", "List Runs", def.Steps)
		run.StartedAt = time.Now().UTC()
		store.CreateRun(ctx, run, stepRuns)
	}

	// Outro workflow
	def2 := sampleDefinition("wf-other", "Outro")
	store.CreateDefinition(ctx, def2)
	run, stepRuns := sampleRun("r-other", "wf-other", "Outro", def2.Steps)
	store.CreateRun(ctx, run, stepRuns)

	runs, err := store.ListRuns(ctx, "wf-lr")
	if err != nil {
		t.Fatalf("ListRuns: %v", err)
	}
	if len(runs) != 3 {
		t.Fatalf("len = %d, want 3", len(runs))
	}
}

func TestListAllRuns_Pagination(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()

	def := sampleDefinition("wf-pag", "Pagination")
	store.CreateDefinition(ctx, def)

	for i := 0; i < 5; i++ {
		run, stepRuns := sampleRun("pag-"+string(rune('a'+i)), "wf-pag", "Pagination", def.Steps)
		run.StartedAt = time.Now().UTC().Add(time.Duration(i) * time.Second)
		store.CreateRun(ctx, run, stepRuns)
	}

	// Primeira página
	runs, total, err := store.ListAllRuns(ctx, 2, 0)
	if err != nil {
		t.Fatalf("ListAllRuns: %v", err)
	}
	if total != 5 {
		t.Errorf("total = %d, want 5", total)
	}
	if len(runs) != 2 {
		t.Errorf("len = %d, want 2", len(runs))
	}

	// Segunda página
	runs2, _, err := store.ListAllRuns(ctx, 2, 2)
	if err != nil {
		t.Fatalf("ListAllRuns page 2: %v", err)
	}
	if len(runs2) != 2 {
		t.Errorf("page 2 len = %d, want 2", len(runs2))
	}

	// Terceira página (parcial)
	runs3, _, err := store.ListAllRuns(ctx, 2, 4)
	if err != nil {
		t.Fatalf("ListAllRuns page 3: %v", err)
	}
	if len(runs3) != 1 {
		t.Errorf("page 3 len = %d, want 1", len(runs3))
	}
}

func TestListAllRuns_LimitBounds(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()

	// limit <= 0 deve usar 20 (default)
	_, _, err := store.ListAllRuns(ctx, 0, 0)
	if err != nil {
		t.Fatalf("limit=0 falhou: %v", err)
	}

	// limit > 100 deve clipar em 100
	_, _, err = store.ListAllRuns(ctx, 200, 0)
	if err != nil {
		t.Fatalf("limit=200 falhou: %v", err)
	}
}

func TestUpdateRunStatus(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()

	def := sampleDefinition("wf-status", "Status")
	store.CreateDefinition(ctx, def)

	run, stepRuns := sampleRun("r-status", "wf-status", "Status", def.Steps)
	store.CreateRun(ctx, run, stepRuns)

	if err := store.UpdateRunStatus(ctx, "r-status", RunStatusFailed, testErrorBroke); err != nil {
		t.Fatalf("UpdateRunStatus: %v", err)
	}

	got, _ := store.GetRun(ctx, "r-status")
	if got.Status != RunStatusFailed {
		t.Errorf("Status = %q, want %q", got.Status, RunStatusFailed)
	}
	if got.Error != testErrorBroke {
		t.Errorf("Error = %q, want %q", got.Error, testErrorBroke)
	}
}

func TestSetRunFinished(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()

	def := sampleDefinition("wf-fin", "Finished")
	store.CreateDefinition(ctx, def)

	run, stepRuns := sampleRun("r-fin", "wf-fin", "Finished", def.Steps)
	store.CreateRun(ctx, run, stepRuns)

	if err := store.SetRunFinished(ctx, "r-fin", RunStatusDone, ""); err != nil {
		t.Fatalf("SetRunFinished: %v", err)
	}

	got, _ := store.GetRun(ctx, "r-fin")
	if got.Status != RunStatusDone {
		t.Errorf("Status = %q, want %q", got.Status, RunStatusDone)
	}
	if got.FinishedAt == nil {
		t.Error("FinishedAt deveria estar preenchido")
	}
}

func TestAdvanceStep(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()

	def := sampleDefinition("wf-adv", "Advance")
	store.CreateDefinition(ctx, def)

	run, stepRuns := sampleRun("r-adv", "wf-adv", "Advance", def.Steps)
	store.CreateRun(ctx, run, stepRuns)

	if err := store.AdvanceStep(ctx, "r-adv", 2); err != nil {
		t.Fatalf("AdvanceStep: %v", err)
	}

	got, _ := store.GetRun(ctx, "r-adv")
	if got.CurrentStepIndex != 2 {
		t.Errorf("CurrentStepIndex = %d, want 2", got.CurrentStepIndex)
	}
}

func TestIncrementIterations(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()

	def := sampleDefinition("wf-iter", "Iterations")
	store.CreateDefinition(ctx, def)

	run, stepRuns := sampleRun("r-iter", "wf-iter", "Iterations", def.Steps)
	store.CreateRun(ctx, run, stepRuns)

	for i := 0; i < 3; i++ {
		if err := store.IncrementIterations(ctx, "r-iter"); err != nil {
			t.Fatalf("IncrementIterations %d: %v", i, err)
		}
	}

	got, _ := store.GetRun(ctx, "r-iter")
	if got.TotalIterations != 3 {
		t.Errorf("TotalIterations = %d, want 3", got.TotalIterations)
	}
}

func TestDeleteRun(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()

	def := sampleDefinition("wf-delr", "Delete Run")
	store.CreateDefinition(ctx, def)

	run, stepRuns := sampleRun("r-delr", "wf-delr", "Delete Run", def.Steps)
	store.CreateRun(ctx, run, stepRuns)

	if err := store.DeleteRun(ctx, "r-delr"); err != nil {
		t.Fatalf("DeleteRun: %v", err)
	}

	got, _ := store.GetRun(ctx, "r-delr")
	if got != nil {
		t.Error("run deveria ter sido deletado")
	}
}

// ─── Step Run Operations ─────────────────────────────────────────────

func setupRunForStepTests(t *testing.T) (Store, context.Context) {
	t.Helper()
	store := newTestStore(t)
	ctx := context.Background()

	def := sampleDefinition("wf-step", "Step Test")
	store.CreateDefinition(ctx, def)

	run, stepRuns := sampleRun("r-step", "wf-step", "Step Test", def.Steps)
	if err := store.CreateRun(ctx, run, stepRuns); err != nil {
		t.Fatalf("setup run: %v", err)
	}
	return store, ctx
}

func TestSetStepSession(t *testing.T) {
	store, ctx := setupRunForStepTests(t)

	if err := store.SetStepSession(ctx, "r-step", 0, "session-abc", "agent-xyz"); err != nil {
		t.Fatalf("SetStepSession: %v", err)
	}

	got, _ := store.GetRun(ctx, "r-step")
	if got.Steps[0].SessionID != "session-abc" {
		t.Errorf("SessionID = %q, want %q", got.Steps[0].SessionID, "session-abc")
	}
	if got.Steps[0].AgentID != "agent-xyz" {
		t.Errorf("AgentID = %q, want %q", got.Steps[0].AgentID, "agent-xyz")
	}
}

func TestUpdateStepStatus(t *testing.T) {
	store, ctx := setupRunForStepTests(t)

	if err := store.UpdateStepStatus(ctx, "r-step", 1, StepRunning); err != nil {
		t.Fatalf("UpdateStepStatus: %v", err)
	}

	got, _ := store.GetRun(ctx, "r-step")
	if got.Steps[1].Status != StepRunning {
		t.Errorf("Status = %q, want %q", got.Steps[1].Status, StepRunning)
	}
}

func TestSetStepStarted(t *testing.T) {
	store, ctx := setupRunForStepTests(t)

	if err := store.SetStepStarted(ctx, "r-step", 0); err != nil {
		t.Fatalf("SetStepStarted: %v", err)
	}

	got, _ := store.GetRun(ctx, "r-step")
	if got.Steps[0].Status != StepRunning {
		t.Errorf("Status = %q, want %q", got.Steps[0].Status, StepRunning)
	}
	if got.Steps[0].StartedAt == nil {
		t.Error("StartedAt deveria estar preenchido")
	}
}

func TestSetStepFinished(t *testing.T) {
	store, ctx := setupRunForStepTests(t)

	store.SetStepStarted(ctx, "r-step", 0)

	if err := store.SetStepFinished(ctx, "r-step", 0, StepDone, ""); err != nil {
		t.Fatalf("SetStepFinished: %v", err)
	}

	got, _ := store.GetRun(ctx, "r-step")
	if got.Steps[0].Status != StepDone {
		t.Errorf("Status = %q, want %q", got.Steps[0].Status, StepDone)
	}
	if got.Steps[0].FinishedAt == nil {
		t.Error("FinishedAt deveria estar preenchido")
	}
}

func TestSetStepFinished_WithError(t *testing.T) {
	store, ctx := setupRunForStepTests(t)

	if err := store.SetStepFinished(ctx, "r-step", 0, StepFailed, "compilação quebrou"); err != nil {
		t.Fatalf("SetStepFinished: %v", err)
	}

	got, _ := store.GetRun(ctx, "r-step")
	if got.Steps[0].Error != "compilação quebrou" {
		t.Errorf("Error = %q", got.Steps[0].Error)
	}
}

func TestSetStepOutput(t *testing.T) {
	store, ctx := setupRunForStepTests(t)

	if err := store.SetStepOutput(ctx, "r-step", 0, "Resultado da execução"); err != nil {
		t.Fatalf("SetStepOutput: %v", err)
	}

	got, _ := store.GetRun(ctx, "r-step")
	if got.Steps[0].Output != "Resultado da execução" {
		t.Errorf("Output = %q", got.Steps[0].Output)
	}
}

func TestPushStepIteration(t *testing.T) {
	store, ctx := setupRunForStepTests(t)

	// Setar output antes do push
	store.SetStepOutput(ctx, "r-step", 0, "Output da iteração 0")

	if err := store.PushStepIteration(ctx, "r-step", 0); err != nil {
		t.Fatalf("PushStepIteration: %v", err)
	}

	got, _ := store.GetRun(ctx, "r-step")
	step := got.Steps[0]

	if step.Iteration != 1 {
		t.Errorf("Iteration = %d, want 1", step.Iteration)
	}
	if step.Output != "" {
		t.Errorf("Output deveria estar vazio após push, got %q", step.Output)
	}
	if len(step.OutputHistory) != 1 {
		t.Fatalf("OutputHistory len = %d, want 1", len(step.OutputHistory))
	}
	if step.OutputHistory[0].Output != "Output da iteração 0" {
		t.Errorf("OutputHistory[0].Output = %q", step.OutputHistory[0].Output)
	}
	if step.OutputHistory[0].Iteration != 0 {
		t.Errorf("OutputHistory[0].Iteration = %d, want 0", step.OutputHistory[0].Iteration)
	}
}

func TestPushStepIteration_Multiple(t *testing.T) {
	store, ctx := setupRunForStepTests(t)

	// Push 3 iterações
	for i := 0; i < 3; i++ {
		store.SetStepOutput(ctx, "r-step", 0, "Output "+string(rune('A'+i)))
		if err := store.PushStepIteration(ctx, "r-step", 0); err != nil {
			t.Fatalf("PushStepIteration %d: %v", i, err)
		}
	}

	got, _ := store.GetRun(ctx, "r-step")
	step := got.Steps[0]

	if step.Iteration != 3 {
		t.Errorf("Iteration = %d, want 3", step.Iteration)
	}
	if len(step.OutputHistory) != 3 {
		t.Errorf("OutputHistory len = %d, want 3", len(step.OutputHistory))
	}
}

func TestAppendStepEvent(t *testing.T) {
	store, ctx := setupRunForStepTests(t)

	events := []StepEvent{
		{Kind: "started", Timestamp: time.Now().UnixMilli(), Iteration: 0},
		{Kind: "completed", Timestamp: time.Now().UnixMilli(), Iteration: 0, Detail: "tudo certo"},
	}

	for _, ev := range events {
		if err := store.AppendStepEvent(ctx, "r-step", 0, ev); err != nil {
			t.Fatalf("AppendStepEvent %s: %v", ev.Kind, err)
		}
	}

	got, _ := store.GetRun(ctx, "r-step")
	if len(got.Steps[0].Events) != 2 {
		t.Fatalf("Events len = %d, want 2", len(got.Steps[0].Events))
	}
	if got.Steps[0].Events[0].Kind != "started" {
		t.Errorf("Events[0].Kind = %q", got.Steps[0].Events[0].Kind)
	}
	if got.Steps[0].Events[1].Detail != "tudo certo" {
		t.Errorf("Events[1].Detail = %q", got.Steps[0].Events[1].Detail)
	}
}

func TestSetStepSentBackBy(t *testing.T) {
	store, ctx := setupRunForStepTests(t)

	sb := &SentBackBy{StepIndex: 2, Role: "reviewer", Reason: "código precisa de ajustes"}
	if err := store.SetStepSentBackBy(ctx, "r-step", 0, sb); err != nil {
		t.Fatalf("SetStepSentBackBy: %v", err)
	}

	got, _ := store.GetRun(ctx, "r-step")
	if got.Steps[0].SentBackBy == nil {
		t.Fatal("SentBackBy deveria estar preenchido")
	}
	if got.Steps[0].SentBackBy.StepIndex != 2 {
		t.Errorf("SentBackBy.StepIndex = %d", got.Steps[0].SentBackBy.StepIndex)
	}
	if got.Steps[0].SentBackBy.Reason != "código precisa de ajustes" {
		t.Errorf("SentBackBy.Reason = %q", got.Steps[0].SentBackBy.Reason)
	}
}

func TestSetStepSentBackBy_ClearWithNil(t *testing.T) {
	store, ctx := setupRunForStepTests(t)

	sb := &SentBackBy{StepIndex: 1, Role: "qa"}
	store.SetStepSentBackBy(ctx, "r-step", 0, sb)

	// Limpar
	if err := store.SetStepSentBackBy(ctx, "r-step", 0, nil); err != nil {
		t.Fatalf("clear SentBackBy: %v", err)
	}

	got, _ := store.GetRun(ctx, "r-step")
	if got.Steps[0].SentBackBy != nil {
		t.Error("SentBackBy deveria ser nil após clear")
	}
}

func TestResetStepForRetry(t *testing.T) {
	store, ctx := setupRunForStepTests(t)

	// Simular que o step rodou e finalizou
	store.SetStepStarted(ctx, "r-step", 1)
	store.SetStepFinished(ctx, "r-step", 1, StepDone, "")
	store.SetStepOutput(ctx, "r-step", 1, "output anterior")

	// Reset para retry
	sb := &SentBackBy{StepIndex: 2, Role: "reviewer", Reason: "refazer"}
	if err := store.ResetStepForRetry(ctx, "r-step", 1, sb); err != nil {
		t.Fatalf("ResetStepForRetry: %v", err)
	}

	got, _ := store.GetRun(ctx, "r-step")
	step := got.Steps[1]

	if step.Status != StepPending {
		t.Errorf("Status = %q, want pending", step.Status)
	}
	if step.StartedAt != nil {
		t.Error("StartedAt deveria ser nil após reset")
	}
	if step.FinishedAt != nil {
		t.Error("FinishedAt deveria ser nil após reset")
	}
	if step.SentBackBy == nil {
		t.Fatal("SentBackBy deveria estar preenchido")
	}
	if step.SentBackBy.Reason != "refazer" {
		t.Errorf("SentBackBy.Reason = %q", step.SentBackBy.Reason)
	}
}

// ─── CleanStaleRuns ──────────────────────────────────────────────────

func TestCleanStaleRuns(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()

	def := sampleDefinition("wf-stale", "Stale")
	store.CreateDefinition(ctx, def)

	// Run antigo (startedAt = 2h atrás)
	oldRun, oldSteps := sampleRun("r-old", "wf-stale", "Stale", def.Steps)
	oldRun.StartedAt = time.Now().UTC().Add(-2 * time.Hour)
	store.CreateRun(ctx, oldRun, oldSteps)

	// Run recente (startedAt = agora)
	newRun, newSteps := sampleRun("r-new", "wf-stale", "Stale", def.Steps)
	newRun.StartedAt = time.Now().UTC()
	store.CreateRun(ctx, newRun, newSteps)

	// Limpar runs mais antigos que 1h
	cleaned, err := store.CleanStaleRuns(ctx, 3600)
	if err != nil {
		t.Fatalf("CleanStaleRuns: %v", err)
	}
	if cleaned != 1 {
		t.Errorf("cleaned = %d, want 1", cleaned)
	}

	// Run antigo deve estar failed
	got, _ := store.GetRun(ctx, "r-old")
	if got.Status != RunStatusFailed {
		t.Errorf("old run Status = %q, want failed", got.Status)
	}
	if got.Error != "Timeout — execução interrompida" {
		t.Errorf("old run Error = %q", got.Error)
	}

	// Run recente deve permanecer running
	gotNew, _ := store.GetRun(ctx, "r-new")
	if gotNew.Status != RunStatusRunning {
		t.Errorf("new run Status = %q, want running", gotNew.Status)
	}
}

func TestCleanStaleRuns_NoStaleRuns(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()

	cleaned, err := store.CleanStaleRuns(ctx, 3600)
	if err != nil {
		t.Fatalf("CleanStaleRuns: %v", err)
	}
	if cleaned != 0 {
		t.Errorf("cleaned = %d, want 0", cleaned)
	}
}

// ─── MarshalSteps / UnmarshalSteps ───────────────────────────────────

func TestWorkflowDefinition_MarshalUnmarshalSteps(t *testing.T) {
	def := sampleDefinition("wf-marshal", "Marshal")
	def.Steps[0].Group = "grupo-a"
	def.Steps[0].MaxIterations = 5
	def.Steps[0].ModelID = "claude-sonnet"
	def.Steps[0].ThinkingBudget = "high"

	raw, err := def.MarshalSteps()
	if err != nil {
		t.Fatalf("MarshalSteps: %v", err)
	}

	var def2 WorkflowDefinition
	if err := def2.UnmarshalSteps(raw); err != nil {
		t.Fatalf("UnmarshalSteps: %v", err)
	}

	if len(def2.Steps) != 3 {
		t.Fatalf("len = %d, want 3", len(def2.Steps))
	}
	if def2.Steps[0].Group != "grupo-a" {
		t.Errorf("Group = %q, want %q", def2.Steps[0].Group, "grupo-a")
	}
	if def2.Steps[0].MaxIterations != 5 {
		t.Errorf("MaxIterations = %d, want 5", def2.Steps[0].MaxIterations)
	}
	if def2.Steps[0].ModelID != "claude-sonnet" {
		t.Errorf("ModelID = %q", def2.Steps[0].ModelID)
	}
	if def2.Steps[0].ThinkingBudget != "high" {
		t.Errorf("ThinkingBudget = %q", def2.Steps[0].ThinkingBudget)
	}
}

// ─── Full Workflow Lifecycle (integration) ───────────────────────────

func TestFullWorkflowLifecycle(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()

	// 1. Criar definição
	def := sampleDefinition("wf-life", "Lifecycle")
	if err := store.CreateDefinition(ctx, def); err != nil {
		t.Fatalf("create def: %v", err)
	}

	// 2. Iniciar run
	run, stepRuns := sampleRun("r-life", "wf-life", "Lifecycle", def.Steps)
	if err := store.CreateRun(ctx, run, stepRuns); err != nil {
		t.Fatalf("create run: %v", err)
	}

	// 3. Step 0: start → output → finish
	store.SetStepStarted(ctx, "r-life", 0)
	store.SetStepOutput(ctx, "r-life", 0, "Plano criado")
	store.SetStepFinished(ctx, "r-life", 0, StepDone, "")
	store.AdvanceStep(ctx, "r-life", 1)
	store.IncrementIterations(ctx, "r-life")

	// 4. Step 1: start → output → retry (push iteration) → start again → finish
	store.SetStepStarted(ctx, "r-life", 1)
	store.SetStepOutput(ctx, "r-life", 1, "Primeira tentativa falhou")
	store.PushStepIteration(ctx, "r-life", 1)

	store.SetStepStarted(ctx, "r-life", 1)
	store.SetStepOutput(ctx, "r-life", 1, "Segunda tentativa OK")
	store.SetStepFinished(ctx, "r-life", 1, StepDone, "")
	store.AdvanceStep(ctx, "r-life", 2)
	store.IncrementIterations(ctx, "r-life")
	store.IncrementIterations(ctx, "r-life")

	// 5. Step 2: start → finish
	store.SetStepStarted(ctx, "r-life", 2)
	store.SetStepOutput(ctx, "r-life", 2, "Testes passaram")
	store.SetStepFinished(ctx, "r-life", 2, StepDone, "")
	store.IncrementIterations(ctx, "r-life")

	// 6. Finalizar run
	store.SetRunFinished(ctx, "r-life", RunStatusDone, "")

	// Verificar estado final
	got, err := store.GetRun(ctx, "r-life")
	if err != nil {
		t.Fatalf("GetRun final: %v", err)
	}

	if got.Status != RunStatusDone {
		t.Errorf("Status = %q, want done", got.Status)
	}
	if got.TotalIterations != 4 {
		t.Errorf("TotalIterations = %d, want 4", got.TotalIterations)
	}
	if got.CurrentStepIndex != 2 {
		t.Errorf("CurrentStepIndex = %d, want 2", got.CurrentStepIndex)
	}
	if got.FinishedAt == nil {
		t.Error("FinishedAt deveria estar preenchido")
	}

	// Step 0: done, output preservado
	if got.Steps[0].Status != StepDone {
		t.Errorf("step 0 Status = %q", got.Steps[0].Status)
	}
	if got.Steps[0].Output != "Plano criado" {
		t.Errorf("step 0 Output = %q", got.Steps[0].Output)
	}

	// Step 1: done, iteration=1, tem history
	if got.Steps[1].Status != StepDone {
		t.Errorf("step 1 Status = %q", got.Steps[1].Status)
	}
	if got.Steps[1].Iteration != 1 {
		t.Errorf("step 1 Iteration = %d, want 1", got.Steps[1].Iteration)
	}
	if len(got.Steps[1].OutputHistory) != 1 {
		t.Errorf("step 1 OutputHistory len = %d, want 1", len(got.Steps[1].OutputHistory))
	}
	if got.Steps[1].Output != "Segunda tentativa OK" {
		t.Errorf("step 1 Output = %q", got.Steps[1].Output)
	}

	// Step 2: done
	if got.Steps[2].Status != StepDone {
		t.Errorf("step 2 Status = %q", got.Steps[2].Status)
	}
	if got.Steps[2].Output != "Testes passaram" {
		t.Errorf("step 2 Output = %q", got.Steps[2].Output)
	}
}

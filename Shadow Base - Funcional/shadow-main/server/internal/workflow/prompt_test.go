package workflow

import (
	"strings"
	"testing"
)

// ─── truncateOutput ──────────────────────────────────────────────────

func TestTruncateOutput(t *testing.T) {
	tests := []struct {
		name     string
		input    string
		maxLen   int
		wantFull bool   // se true, espera saída igual ao input
		wantHas  string // substring que deve estar presente
	}{
		{
			name:     "texto curto retorna intacto",
			input:    "hello world",
			maxLen:   100,
			wantFull: true,
		},
		{
			name:     "exatamente no limite retorna intacto",
			input:    strings.Repeat("a", 8000),
			maxLen:   8000,
			wantFull: true,
		},
		{
			name:    "acima do limite trunca com indicador",
			input:   strings.Repeat("x", 10000),
			maxLen:  8000,
			wantHas: "chars omitidos",
		},
		{
			name:   "string vazia retorna vazia",
			input:  "",
			maxLen: 100,
			wantFull: true,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := truncateOutput(tt.input, tt.maxLen)

			if tt.wantFull {
				if got != tt.input {
					t.Errorf("esperava output intacto, got len=%d want len=%d", len(got), len(tt.input))
				}
				return
			}

			if tt.wantHas != "" && !strings.Contains(got, tt.wantHas) {
				t.Errorf("output deveria conter %q", tt.wantHas)
			}
		})
	}
}

func TestTruncateOutput_PreservesBeginningAndEnd(t *testing.T) {
	// Monta um input onde início e fim são identificáveis
	beginning := strings.Repeat("A", 3000)
	middle := strings.Repeat("M", 5000)
	end := strings.Repeat("Z", 3000)
	input := beginning + middle + end

	got := truncateOutput(input, 8000)

	if !strings.HasPrefix(got, "AAA") {
		t.Error("começo não foi preservado")
	}
	if !strings.HasSuffix(got, "ZZZ") {
		t.Error("final não foi preservado")
	}
	if !strings.Contains(got, "chars omitidos") {
		t.Error("indicador de truncamento ausente")
	}
	// O tamanho deve ser menor que o input original
	if len(got) >= len(input) {
		t.Errorf("output (%d) deveria ser menor que input (%d)", len(got), len(input))
	}
}

// ─── ParseRoutingSignal ──────────────────────────────────────────────

func TestParseRoutingSignal(t *testing.T) {
	tests := []struct {
		name      string
		input     string
		wantNil   bool
		wantType  RoutingSignalType
		wantBack  int
		wantReason string
	}{
		// Nenhum sinal
		{
			name:    "sem sinal retorna nil",
			input:   "Tarefa concluída com sucesso.",
			wantNil: true,
		},
		{
			name:    "texto vazio retorna nil",
			input:   "",
			wantNil: true,
		},

		// NEXT
		{
			name:     "WORKFLOW_NEXT",
			input:    "Tudo pronto.\nWORKFLOW_NEXT",
			wantType: SignalNext,
		},
		{
			name:     "WORKFLOW_NEXT com whitespace trailing",
			input:    "Resultado ok.\nWORKFLOW_NEXT  \n\n",
			wantType: SignalNext,
		},

		// DONE
		{
			name:     "WORKFLOW_DONE",
			input:    "Workflow finalizado.\nWORKFLOW_DONE",
			wantType: SignalDone,
		},
		{
			name:     "WORKFLOW_DONE sozinho",
			input:    "WORKFLOW_DONE",
			wantType: SignalDone,
		},

		// RETRY
		{
			name:       "WORKFLOW_RETRY sem motivo",
			input:      "Resultado insatisfatório.\nWORKFLOW_RETRY",
			wantType:   SignalRetry,
			wantReason: "",
		},
		{
			name:       "WORKFLOW_RETRY com motivo",
			input:      "Não funcionou.\nWORKFLOW_RETRY: testes falharam",
			wantType:   SignalRetry,
			wantReason: "testes falharam",
		},
		{
			name:       "WORKFLOW_RETRY com espaços extras",
			input:      "Output.\nWORKFLOW_RETRY :  resultado ruim  ",
			wantType:   SignalRetry,
			wantReason: "resultado ruim",
		},

		// BACK
		{
			name:       "WORKFLOW_BACK sem N (default 1)",
			input:      "Precisa replanejar.\nWORKFLOW_BACK",
			wantType:   SignalBack,
			wantBack:   1,
			wantReason: "",
		},
		{
			name:       "WORKFLOW_BACK:2 com motivo",
			input:      "Plano errado.\nWORKFLOW_BACK:2: precisa replanejar",
			wantType:   SignalBack,
			wantBack:   2,
			wantReason: "precisa replanejar",
		},
		{
			name:       "WORKFLOW_BACK:1 sem motivo",
			input:      "Refazer.\nWORKFLOW_BACK:1",
			wantType:   SignalBack,
			wantBack:   1,
			wantReason: "",
		},
		{
			name:       "WORKFLOW_BACK com espaços ao redor do N",
			input:      "Voltar.\nWORKFLOW_BACK : 3 : motivo aqui",
			wantType:   SignalBack,
			wantBack:   3,
			wantReason: "motivo aqui",
		},

		// FAIL
		{
			name:       "WORKFLOW_FAIL com motivo",
			input:      "Erro fatal.\nWORKFLOW_FAIL: compilação quebrada",
			wantType:   SignalFail,
			wantReason: "compilação quebrada",
		},
		{
			name:       "WORKFLOW_FAIL sem motivo usa default",
			input:      "Erro.\nWORKFLOW_FAIL",
			wantType:   SignalFail,
			wantReason: "Step failed",
		},
		{
			name:    "WORKFLOW_FAIL com apenas espaços após : não faz match (trimmed fica WORKFLOW_FAIL:)",
			input:   "Erro.\nWORKFLOW_FAIL:   ",
			wantNil: true,
		},

		// Sinal no meio do texto (não na última linha) — NÃO deve ser capturado
		{
			name:    "sinal no meio do texto não é capturado",
			input:   "WORKFLOW_DONE\nmas depois tem mais texto aqui",
			wantNil: true,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := ParseRoutingSignal(tt.input)

			if tt.wantNil {
				if got != nil {
					t.Fatalf("esperava nil, got %+v", got)
				}
				return
			}

			if got == nil {
				t.Fatal("esperava sinal, got nil")
			}

			if got.Type != tt.wantType {
				t.Errorf("Type = %q, want %q", got.Type, tt.wantType)
			}
			if tt.wantBack > 0 && got.StepsBack != tt.wantBack {
				t.Errorf("StepsBack = %d, want %d", got.StepsBack, tt.wantBack)
			}
			if got.Reason != tt.wantReason {
				t.Errorf("Reason = %q, want %q", got.Reason, tt.wantReason)
			}
		})
	}
}

// ─── BuildStepPrompt ─────────────────────────────────────────────────

func TestBuildStepPrompt_BasicStructure(t *testing.T) {
	step := WorkflowStep{
		ID:          "step-1",
		Role:        RoleDeveloper,
		Description: "Implementar a feature X",
	}

	got := BuildStepPrompt(
		"Meu Workflow",   // workflowName
		3,                // totalSteps
		0,                // stepIndex
		step,             // step
		"Criar um CLI",   // task
		"",               // previousOutput
		0,                // iteration
		3,                // maxIterations
		"",               // lastAttemptOutput
		nil,              // memories
		false,            // parallel
		"", // runDir
	)

	mustContain := []string{
		"[WORKFLOW STEP 1/3 — DEVELOPER]",
		"**Developer**",
		`"Meu Workflow"`,
		"Implementar a feature X",
		"Criar um CLI",
		"WORKFLOW_NEXT",
		"WORKFLOW_DONE",
		"WORKFLOW_RETRY",
		"WORKFLOW_BACK",
		"WORKFLOW_FAIL",
	}
	for _, s := range mustContain {
		if !strings.Contains(got, s) {
			t.Errorf("prompt deveria conter %q", s)
		}
	}
}

func TestBuildStepPrompt_WithPreviousOutput(t *testing.T) {
	step := WorkflowStep{
		ID:   "step-2",
		Role: RoleTester,
	}

	got := BuildStepPrompt(
		"Pipeline", 2, 1, step,
		"Testar o módulo",
		"O módulo foi implementado com sucesso e está em src/mod.go",
		0, 3, "", nil, false,
		"", // runDir
	)

	if !strings.Contains(got, "Output da Etapa Anterior") {
		t.Error("deveria conter seção de output anterior")
	}
	if !strings.Contains(got, "O módulo foi implementado") {
		t.Error("deveria conter o conteúdo do output anterior")
	}
	if !strings.Contains(got, "<previous_step_output>") {
		t.Error("deveria ter tag XML de output anterior")
	}
}

func TestBuildStepPrompt_PreviousOutputTruncation(t *testing.T) {
	step := WorkflowStep{ID: "s", Role: RoleTester}
	longOutput := strings.Repeat("X", 12000)

	got := BuildStepPrompt(
		"WF", 2, 1, step, "task", longOutput,
		0, 3, "", nil, false,
		"", // runDir
	)

	if !strings.Contains(got, "chars omitidos") {
		t.Error("output longo deveria ser truncado")
	}
}

func TestBuildStepPrompt_RetryBlock(t *testing.T) {
	step := WorkflowStep{ID: "s", Role: RoleDeveloper}

	got := BuildStepPrompt(
		"WF", 2, 0, step, "task", "",
		2, 5, "output da tentativa anterior",
		nil, false,
		"", // runDir
	)

	if !strings.Contains(got, "Tentativa Anterior") {
		t.Error("deveria ter bloco de retry")
	}
	if !strings.Contains(got, "tentativa 3/5") {
		t.Error("deveria mostrar número da tentativa corretamente")
	}
	if !strings.Contains(got, "output da tentativa anterior") {
		t.Error("deveria conter o output da última tentativa")
	}
	if !strings.Contains(got, "TENTATIVA 3") {
		t.Error("header deveria indicar número da tentativa")
	}
}

func TestBuildStepPrompt_RetryBlockTruncatesLongAttempt(t *testing.T) {
	step := WorkflowStep{ID: "s", Role: RoleDeveloper}
	longAttempt := strings.Repeat("Y", 5000)

	got := BuildStepPrompt(
		"WF", 2, 0, step, "task", "",
		1, 3, longAttempt, nil, false,
		"", // runDir
	)

	if !strings.Contains(got, "[...truncado]") {
		t.Error("tentativa anterior longa deveria ser truncada")
	}
}

func TestBuildStepPrompt_WithMemories(t *testing.T) {
	step := WorkflowStep{ID: "s", Role: RolePlanner}
	memories := []MemoryEntry{
		{Content: "Sempre usar gofmt antes de commit", Type: "observation", Tags: "workflow:w1"},
		{Content: "Módulo X precisa de flag -v", Type: "observation", Tags: "workflow:w1"},
	}

	got := BuildStepPrompt(
		"Pipeline", 3, 0, step, "task", "",
		0, 3, "", memories, false,
		"", // runDir
	)

	if !strings.Contains(got, "Contexto de Execuções Anteriores") {
		t.Error("deveria ter seção de memórias")
	}
	if !strings.Contains(got, "Sempre usar gofmt") {
		t.Error("deveria conter conteúdo da memória 1")
	}
	if !strings.Contains(got, "Módulo X precisa de flag -v") {
		t.Error("deveria conter conteúdo da memória 2")
	}
}

func TestBuildStepPrompt_NoMemories_NoSection(t *testing.T) {
	step := WorkflowStep{ID: "s", Role: RoleDeveloper}

	got := BuildStepPrompt(
		"WF", 1, 0, step, "task", "",
		0, 3, "", nil, false,
		"", // runDir
	)

	if strings.Contains(got, "Contexto de Execuções Anteriores") {
		t.Error("sem memórias não deveria ter seção de contexto anterior")
	}
}

func TestBuildStepPrompt_ToolConstraints(t *testing.T) {
	tests := []struct {
		name            string
		role            StepRole
		wantConstraint  string
		wantNoConstrain bool
	}{
		{
			name:           "planner tem restrição read-only",
			role:           RolePlanner,
			wantConstraint: "Restrições de Tools",
		},
		{
			name:           "reviewer tem restrição read-only",
			role:           RoleReviewer,
			wantConstraint: "Restrições de Tools",
		},
		{
			name:           "tester tem restrição test-only",
			role:           RoleTester,
			wantConstraint: "APENAS por TESTES",
		},
		{
			name:            "developer sem restrição (full)",
			role:            RoleDeveloper,
			wantNoConstrain: true,
		},
		{
			name:            "custom sem restrição (full)",
			role:            RoleCustom,
			wantNoConstrain: true,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			step := WorkflowStep{ID: "s", Role: tt.role}
			got := BuildStepPrompt("WF", 1, 0, step, "task", "", 0, 3, "", nil, false, "")

			if tt.wantNoConstrain {
				if strings.Contains(got, "Restrições de Tools") {
					t.Error("não deveria ter restrições de tools para role", tt.role)
				}
			} else {
				if !strings.Contains(got, tt.wantConstraint) {
					t.Errorf("deveria conter %q para role %s", tt.wantConstraint, tt.role)
				}
			}
		})
	}
}

func TestBuildStepPrompt_ParallelMode(t *testing.T) {
	step := WorkflowStep{ID: "s", Role: RoleDeveloper}

	got := BuildStepPrompt(
		"WF", 3, 1, step, "task", "",
		0, 3, "", nil, true, // parallel = true
		"", // runDir
	)

	if strings.Contains(got, "WORKFLOW_RETRY") {
		t.Error("modo paralelo NÃO deveria ter RETRY")
	}
	if strings.Contains(got, "WORKFLOW_BACK") {
		t.Error("modo paralelo NÃO deveria ter BACK")
	}
	if !strings.Contains(got, "WORKFLOW_NEXT") {
		t.Error("modo paralelo deveria ter NEXT")
	}
	if !strings.Contains(got, "WORKFLOW_DONE") {
		t.Error("modo paralelo deveria ter DONE")
	}
	if !strings.Contains(got, "WORKFLOW_FAIL") {
		t.Error("modo paralelo deveria ter FAIL")
	}
	if !strings.Contains(got, "RETRY e BACK não estão disponíveis") {
		t.Error("deveria avisar que RETRY/BACK não estão disponíveis")
	}
}

func TestBuildStepPrompt_SequentialMode(t *testing.T) {
	step := WorkflowStep{ID: "s", Role: RoleDeveloper}

	got := BuildStepPrompt(
		"WF", 3, 1, step, "task", "",
		0, 3, "", nil, false, // parallel = false
		"", // runDir
	)

	for _, signal := range []string{"WORKFLOW_NEXT", "WORKFLOW_DONE", "WORKFLOW_RETRY", "WORKFLOW_BACK", "WORKFLOW_FAIL"} {
		if !strings.Contains(got, signal) {
			t.Errorf("modo sequencial deveria conter %s", signal)
		}
	}
}

func TestBuildStepPrompt_CustomLabel(t *testing.T) {
	step := WorkflowStep{
		ID:          "s",
		Role:        RoleCustom,
		CustomLabel: "Arquiteto de Soluções",
		Description: "Desenhar a arquitetura",
	}

	got := BuildStepPrompt("WF", 1, 0, step, "task", "", 0, 3, "", nil, false, "")

	if !strings.Contains(got, "ARQUITETO DE SOLUÇÕES") {
		t.Error("header deveria usar o customLabel em uppercase")
	}
	if !strings.Contains(got, "**Arquiteto de Soluções**") {
		t.Error("corpo deveria usar o customLabel")
	}
}

func TestBuildStepPrompt_DefaultDescription(t *testing.T) {
	step := WorkflowStep{
		ID:          "s",
		Role:        RolePlanner,
		Description: "", // vazio — deve usar default
	}

	got := BuildStepPrompt("WF", 1, 0, step, "task", "", 0, 3, "", nil, false, "")

	if !strings.Contains(got, "Executar a etapa de planner") {
		t.Error("deveria gerar descrição default baseada no label")
	}
}

// ─── GetStepLabel ────────────────────────────────────────────────────

func TestGetStepLabel(t *testing.T) {
	tests := []struct {
		name        string
		role        StepRole
		customLabel string
		want        string
	}{
		{"custom label override", RoleDeveloper, "My Dev", "My Dev"},
		{"role fallback", RoleDeveloper, "", "Developer"},
		{"planner", RolePlanner, "", "Planner"},
		{"unknown role", StepRole("unknown"), "", "unknown"},
		{"unknown role with custom", StepRole("unknown"), "Custom", "Custom"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := GetStepLabel(tt.role, tt.customLabel)
			if got != tt.want {
				t.Errorf("GetStepLabel(%q, %q) = %q, want %q", tt.role, tt.customLabel, got, tt.want)
			}
		})
	}
}

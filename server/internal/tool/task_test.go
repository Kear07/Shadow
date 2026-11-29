package tool

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"
)

// ---------------------------------------------------------------------------
// Mock SubAgentRunner
// ---------------------------------------------------------------------------

type mockRunner struct {
	output string
	err    error

	// captured args
	calledPrompt      string
	calledSessionID   string
	calledDirectory   string
	calledModelID     string
	calledProviderID  string
	calledDescription string
	calledAgentID     string
	calledToolCallID  string
}

func (m *mockRunner) RunSubAgent(ctx context.Context, prompt, parentSessionID, directory, modelID, providerID, description, agentID, toolCallID string) (string, string, error) {
	m.calledPrompt = prompt
	m.calledSessionID = parentSessionID
	m.calledDirectory = directory
	m.calledModelID = modelID
	m.calledProviderID = providerID
	m.calledDescription = description
	m.calledAgentID = agentID
	m.calledToolCallID = toolCallID
	return m.output, "", m.err
}

// ---------------------------------------------------------------------------
// TaskTool constructor
// ---------------------------------------------------------------------------

func TestNewTaskTool(t *testing.T) {
	runner := &mockRunner{}
	tt := NewTaskTool(runner)
	if tt == nil {
		t.Fatal("NewTaskTool returned nil")
	}
	if tt.Name() != "task" {
		t.Errorf("Name() = %q, want %q", tt.Name(), "task")
	}
	if tt.Description() == "" {
		t.Error("Description() should not be empty")
	}
}

func TestTaskToolParameters(t *testing.T) {
	tt := NewTaskTool(&mockRunner{})
	params := tt.Parameters()

	var schema map[string]any
	if err := json.Unmarshal(params, &schema); err != nil {
		t.Fatalf("Parameters() is not valid JSON: %v", err)
	}

	props := schema["properties"].(map[string]any)
	for _, key := range []string{"description", "prompt", "subagent_type", "agent_id"} {
		if _, exists := props[key]; !exists {
			t.Errorf("propriedade %q ausente no schema", key)
		}
	}

	required := schema["required"].([]any)
	reqSet := map[string]bool{}
	for _, r := range required {
		reqSet[r.(string)] = true
	}
	if reqSet["agent_id"] {
		t.Error("agent_id NÃO deve ser required")
	}
}

func TestTaskToolDescription_MencionaAgentID(t *testing.T) {
	tt := NewTaskTool(&mockRunner{})
	desc := tt.Description()
	if !strings.Contains(desc, "agent_id") {
		t.Error("Description deve mencionar agent_id")
	}
}

// ---------------------------------------------------------------------------
// Execute — happy path
// ---------------------------------------------------------------------------

func TestTaskToolExecute_HappyPath(t *testing.T) {
	runner := &mockRunner{output: "sub-agent result"}
	tt := NewTaskTool(runner)

	ctx := context.Background()
	ctx = context.WithValue(ctx, SessionIDKey, "parent-sess")
	ctx = context.WithValue(ctx, DirectoryKey, "/work")
	ctx = context.WithValue(ctx, ModelIDKey, "claude-sonnet")
	ctx = context.WithValue(ctx, ProviderIDKey, "copilot")

	params, _ := json.Marshal(map[string]string{
		"description": "find files",
		"prompt":      "list all go files",
	})

	result, err := tt.Execute(ctx, params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error != "" {
		t.Errorf("unexpected error: %s", result.Error)
	}
	if result.Output != "sub-agent result" {
		t.Errorf("output = %q, want %q", result.Output, "sub-agent result")
	}

	// Verify runner received correct args
	if runner.calledPrompt != "list all go files" {
		t.Errorf("prompt = %q", runner.calledPrompt)
	}
	if runner.calledSessionID != "parent-sess" {
		t.Errorf("sessionID = %q", runner.calledSessionID)
	}
	if runner.calledDirectory != "/work" {
		t.Errorf("directory = %q", runner.calledDirectory)
	}
	if runner.calledModelID != "claude-sonnet" {
		t.Errorf("modelID = %q", runner.calledModelID)
	}
	if runner.calledProviderID != "copilot" {
		t.Errorf("providerID = %q", runner.calledProviderID)
	}
	if runner.calledDescription != "find files" {
		t.Errorf("description = %q", runner.calledDescription)
	}
}

// ---------------------------------------------------------------------------
// Execute — agentID inheritance from context
// ---------------------------------------------------------------------------

func TestTaskToolExecute_HerdaAgentIDDoContexto(t *testing.T) {
	runner := &mockRunner{output: "ok"}
	tt := NewTaskTool(runner)

	ctx := context.Background()
	ctx = context.WithValue(ctx, SessionIDKey, "s1")
	ctx = context.WithValue(ctx, DirectoryKey, "/d")
	ctx = context.WithValue(ctx, ModelIDKey, "m")
	ctx = context.WithValue(ctx, ProviderIDKey, "p")
	ctx = context.WithValue(ctx, AgentIDKey, "inherited-agent")

	params, _ := json.Marshal(map[string]string{
		"description": "task",
		"prompt":      "do something",
	})

	result, err := tt.Execute(ctx, params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}

	// agentID deve ser herdado do contexto quando não definido nos params
	if runner.calledAgentID != "inherited-agent" {
		t.Errorf("agentID = %q, want %q", runner.calledAgentID, "inherited-agent")
	}
}

// ---------------------------------------------------------------------------
// Execute — explicit agent_id overrides context
// ---------------------------------------------------------------------------

func TestTaskToolExecute_AgentIDExplicitoSobrescreveContexto(t *testing.T) {
	runner := &mockRunner{output: "ok"}
	tt := NewTaskTool(runner)

	ctx := context.Background()
	ctx = context.WithValue(ctx, SessionIDKey, "s1")
	ctx = context.WithValue(ctx, DirectoryKey, "/d")
	ctx = context.WithValue(ctx, ModelIDKey, "m")
	ctx = context.WithValue(ctx, ProviderIDKey, "p")
	ctx = context.WithValue(ctx, AgentIDKey, "context-agent")

	params, _ := json.Marshal(map[string]string{
		"description": "task",
		"prompt":      "do something",
		"agent_id":    "explicit-agent",
	})

	result, err := tt.Execute(ctx, params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}

	// agent_id explícito deve ter prioridade sobre contexto
	if runner.calledAgentID != "explicit-agent" {
		t.Errorf("agentID = %q, want %q", runner.calledAgentID, "explicit-agent")
	}
}

// ---------------------------------------------------------------------------
// Execute — toolCallID from context
// ---------------------------------------------------------------------------

func TestTaskToolExecute_PassaToolCallIDDoContexto(t *testing.T) {
	runner := &mockRunner{output: "ok"}
	tt := NewTaskTool(runner)

	ctx := context.Background()
	ctx = context.WithValue(ctx, SessionIDKey, "s1")
	ctx = context.WithValue(ctx, DirectoryKey, "/d")
	ctx = context.WithValue(ctx, ModelIDKey, "m")
	ctx = context.WithValue(ctx, ProviderIDKey, "p")
	ctx = context.WithValue(ctx, ToolCallIDKey, "call_abc123")

	params, _ := json.Marshal(map[string]string{
		"description": "task",
		"prompt":      "work",
	})

	result, err := tt.Execute(ctx, params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}

	if runner.calledToolCallID != "call_abc123" {
		t.Errorf("toolCallID = %q, want %q", runner.calledToolCallID, "call_abc123")
	}
}

// ---------------------------------------------------------------------------
// Execute — runner error wrapping
// ---------------------------------------------------------------------------

func TestTaskToolExecute_RunnerError(t *testing.T) {
	runner := &mockRunner{err: errors.New("provider timeout")}
	tt := NewTaskTool(runner)

	ctx := context.Background()
	ctx = context.WithValue(ctx, SessionIDKey, "s1")
	ctx = context.WithValue(ctx, DirectoryKey, "/d")
	ctx = context.WithValue(ctx, ModelIDKey, "m")
	ctx = context.WithValue(ctx, ProviderIDKey, "p")

	params, _ := json.Marshal(map[string]string{
		"description": "task",
		"prompt":      "do it",
	})

	result, err := tt.Execute(ctx, params)
	if err != nil {
		t.Fatalf("Execute should not return Go error, got: %v", err)
	}
	if result.Error == "" {
		t.Fatal("expected error in result")
	}
	if !containsStr(result.Error, "provider timeout") {
		t.Errorf("error = %q, should contain %q", result.Error, "provider timeout")
	}
}

// ---------------------------------------------------------------------------
// Execute — invalid params
// ---------------------------------------------------------------------------

func TestTaskToolExecute_JSONInvalido(t *testing.T) {
	tt := NewTaskTool(&mockRunner{})

	result, err := tt.Execute(context.Background(), json.RawMessage(`{invalid`))
	if err != nil {
		t.Fatalf("Execute should not return Go error: %v", err)
	}
	if result.Error == "" {
		t.Fatal("expected error for invalid JSON")
	}
	if !containsStr(result.Error, "invalid parameters") {
		t.Errorf("error = %q, should mention invalid parameters", result.Error)
	}
}

func TestTaskToolExecute_PromptVazio(t *testing.T) {
	tt := NewTaskTool(&mockRunner{})

	params, _ := json.Marshal(map[string]string{
		"description": "task",
		"prompt":      "",
	})

	result, err := tt.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error == "" {
		t.Fatal("expected error for empty prompt")
	}
	if !containsStr(result.Error, "prompt is required") {
		t.Errorf("error = %q", result.Error)
	}
}

// ---------------------------------------------------------------------------
// Execute — default description
// ---------------------------------------------------------------------------

func TestTaskToolExecute_DescricaoPadrao(t *testing.T) {
	runner := &mockRunner{output: "ok"}
	tt := NewTaskTool(runner)

	ctx := context.Background()
	ctx = context.WithValue(ctx, SessionIDKey, "s1")
	ctx = context.WithValue(ctx, DirectoryKey, "/d")
	ctx = context.WithValue(ctx, ModelIDKey, "m")
	ctx = context.WithValue(ctx, ProviderIDKey, "p")

	params, _ := json.Marshal(map[string]string{
		"description": "",
		"prompt":      "do stuff",
	})

	_, err := tt.Execute(ctx, params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}

	if runner.calledDescription != "sub-agent task" {
		t.Errorf("description = %q, want %q", runner.calledDescription, "sub-agent task")
	}
}

// ---------------------------------------------------------------------------
// Execute — default subagent_type
// ---------------------------------------------------------------------------

func TestTaskToolExecute_SubagentTypePadrao(t *testing.T) {
	runner := &mockRunner{output: "ok"}
	tt := NewTaskTool(runner)

	ctx := context.Background()
	ctx = context.WithValue(ctx, SessionIDKey, "s1")
	ctx = context.WithValue(ctx, DirectoryKey, "/d")
	ctx = context.WithValue(ctx, ModelIDKey, "m")
	ctx = context.WithValue(ctx, ProviderIDKey, "p")

	// Sem subagent_type → deve usar "general" por padrão
	params, _ := json.Marshal(map[string]string{
		"description": "task",
		"prompt":      "do something",
	})

	result, err := tt.Execute(ctx, params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error != "" {
		t.Errorf("unexpected error: %s", result.Error)
	}
}

// ---------------------------------------------------------------------------
// Execute — no agentID at all (neither param nor context)
// ---------------------------------------------------------------------------

func TestTaskToolExecute_SemAgentID(t *testing.T) {
	runner := &mockRunner{output: "ok"}
	tt := NewTaskTool(runner)

	ctx := context.Background()
	ctx = context.WithValue(ctx, SessionIDKey, "s1")
	ctx = context.WithValue(ctx, DirectoryKey, "/d")
	ctx = context.WithValue(ctx, ModelIDKey, "m")
	ctx = context.WithValue(ctx, ProviderIDKey, "p")
	// Sem AgentIDKey, sem agent_id param

	params, _ := json.Marshal(map[string]string{
		"description": "task",
		"prompt":      "work",
	})

	result, err := tt.Execute(ctx, params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}

	if runner.calledAgentID != "" {
		t.Errorf("agentID deveria ser vazio quando não definido, got %q", runner.calledAgentID)
	}
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

func containsStr(s, sub string) bool {
	for i := 0; i <= len(s)-len(sub); i++ {
		if s[i:i+len(sub)] == sub {
			return true
		}
	}
	return false
}

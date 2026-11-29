package tool

import (
	"context"
	"encoding/json"
	"fmt"
	"testing"

	"github.com/kear07/ghost-server/internal/flags"
)

// ── Mock implementations ────────────────────────────────────────────────────

// mockFlagReader implements flags.FlagReader for tests.
type mockFlagReader struct {
	enabled map[flags.FlagName]bool
}

func (m *mockFlagReader) IsEnabled(name flags.FlagName) bool {
	return m.enabled[name]
}

func (m *mockFlagReader) StringValue(name flags.FlagName) string { return "" }

func (m *mockFlagReader) GetAll() flags.FlagsSnapshot { return flags.FlagsSnapshot{} }

func (m *mockFlagReader) GetFlag(name flags.FlagName) (flags.FlagValue, bool) {
	return flags.FlagValue{}, false
}

func (m *mockFlagReader) BannedPlugins() []string { return nil }

// ── Mock implementations ────────────────────────────────────────────────────

type mockInvokeRunner struct {
	lastPrompt      string
	lastAgentConfig string
	lastDescription string
	output          string
	err             error
}

func (m *mockInvokeRunner) RunSubAgentWithConfig(ctx context.Context, prompt, agentConfigJSON, parentSessionID, directory, modelID, providerID, description, toolCallID string) (string, error) {
	m.lastPrompt = prompt
	m.lastAgentConfig = agentConfigJSON
	m.lastDescription = description
	return m.output, m.err
}

type mockAgentLookup struct {
	agents map[string]*AgentInfo
}

func (m *mockAgentLookup) GetAgent(id string) (*AgentInfo, error) {
	ag, ok := m.agents[id]
	if !ok {
		return nil, fmt.Errorf("agent not found: %s", id)
	}
	return ag, nil
}

func (m *mockAgentLookup) ListAgents() ([]AgentInfo, error) {
	out := make([]AgentInfo, 0, len(m.agents))
	for _, ag := range m.agents {
		out = append(out, *ag)
	}
	return out, nil
}

// ── Tests ───────────────────────────────────────────────────────────────────

func TestInvokeTool_Name(t *testing.T) {
	tool := NewInvokeTool(nil, nil, nil)
	if tool.Name() != "invoke" {
		t.Errorf("expected name 'invoke', got %q", tool.Name())
	}
}

func TestInvokeTool_Parameters(t *testing.T) {
	tool := NewInvokeTool(nil, nil, nil)
	var schema map[string]any
	if err := json.Unmarshal(tool.Parameters(), &schema); err != nil {
		t.Fatalf("failed to parse parameters schema: %v", err)
	}
	props, ok := schema["properties"].(map[string]any)
	if !ok {
		t.Fatal("expected properties in schema")
	}
	if _, ok := props["agent_id"]; !ok {
		t.Error("missing agent_id in schema properties")
	}
	if _, ok := props["prompt"]; !ok {
		t.Error("missing prompt in schema properties")
	}
	required, ok := schema["required"].([]any)
	if !ok {
		t.Fatal("expected required array in schema")
	}
	requiredSet := map[string]bool{}
	for _, r := range required {
		requiredSet[r.(string)] = true
	}
	if !requiredSet["agent_id"] {
		t.Error("agent_id should be required")
	}
	if !requiredSet["prompt"] {
		t.Error("prompt should be required")
	}
}

func TestInvokeTool_EmptyAgentID(t *testing.T) {
	tool := NewInvokeTool(nil, nil, nil)
	params, _ := json.Marshal(map[string]string{"agent_id": "", "prompt": "do stuff"})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if result.Error == "" {
		t.Error("expected error for empty agent_id")
	}
}

func TestInvokeTool_EmptyPrompt(t *testing.T) {
	tool := NewInvokeTool(nil, nil, nil)
	params, _ := json.Marshal(map[string]string{"agent_id": "abc", "prompt": ""})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if result.Error == "" {
		t.Error("expected error for empty prompt")
	}
}

func TestInvokeTool_NilAgentStore(t *testing.T) {
	tool := NewInvokeTool(&mockInvokeRunner{}, nil, nil)
	params, _ := json.Marshal(map[string]string{"agent_id": "abc", "prompt": "do stuff"})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if result.Error == "" {
		t.Error("expected error when agent store is nil")
	}
}

func TestInvokeTool_AgentNotFound(t *testing.T) {
	lookup := &mockAgentLookup{
		agents: map[string]*AgentInfo{
			"agent-1": {ID: "agent-1", Name: "Backend Pro", Emoji: "🔧", Role: "Backend Developer"},
		},
	}
	tool := NewInvokeTool(&mockInvokeRunner{}, lookup, nil)
	params, _ := json.Marshal(map[string]string{"agent_id": "nonexistent", "prompt": "do stuff"})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if result.Error == "" {
		t.Error("expected error for nonexistent agent")
	}
	// Should list available agents in error message
	if result.Output != "" {
		t.Error("expected no output for failed lookup")
	}
}

func TestInvokeTool_SuccessfulInvoke(t *testing.T) {
	runner := &mockInvokeRunner{output: "task completed successfully"}
	lookup := &mockAgentLookup{
		agents: map[string]*AgentInfo{
			"agent-1": {
				ID:       "agent-1",
				Name:     "Security Expert",
				Emoji:    "🔒",
				Role:     "AppSec Engineer",
				Tone:     "profissional",
				Behavior: "Review code for vulnerabilities",
			},
		},
	}
	tool := NewInvokeTool(runner, lookup, nil)

	ctx := context.WithValue(context.Background(), SessionIDKey, "parent-session-1")
	ctx = context.WithValue(ctx, DirectoryKey, "/projects/test")
	ctx = context.WithValue(ctx, ModelIDKey, "claude-sonnet")
	ctx = context.WithValue(ctx, ProviderIDKey, "copilot")

	params, _ := json.Marshal(map[string]string{
		"agent_id": "agent-1",
		"prompt":   "Review auth module for SQLi",
	})

	result, err := tool.Execute(ctx, params)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected tool error: %s", result.Error)
	}
	if result.Output != "task completed successfully" {
		t.Errorf("expected output 'task completed successfully', got %q", result.Output)
	}

	// Verify runner received correct prompt
	if runner.lastPrompt != "Review auth module for SQLi" {
		t.Errorf("runner got wrong prompt: %q", runner.lastPrompt)
	}

	// Verify agent config was passed
	var config map[string]any
	if err := json.Unmarshal([]byte(runner.lastAgentConfig), &config); err != nil {
		t.Fatalf("failed to parse agent config: %v", err)
	}
	if config["name"] != "Security Expert" {
		t.Errorf("expected agent name 'Security Expert', got %v", config["name"])
	}
	if config["emoji"] != "🔒" {
		t.Errorf("expected emoji '🔒', got %v", config["emoji"])
	}
}

func TestInvokeTool_RunnerError(t *testing.T) {
	runner := &mockInvokeRunner{err: fmt.Errorf("context deadline exceeded")}
	lookup := &mockAgentLookup{
		agents: map[string]*AgentInfo{
			"agent-1": {ID: "agent-1", Name: "Slow Agent", Emoji: "🐌"},
		},
	}
	tool := NewInvokeTool(runner, lookup, nil)

	params, _ := json.Marshal(map[string]string{"agent_id": "agent-1", "prompt": "do stuff"})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("unexpected Go error: %v", err)
	}
	if result.Error == "" {
		t.Error("expected tool error when runner fails")
	}
}

func TestInvokeTool_DescriptionFallback(t *testing.T) {
	runner := &mockInvokeRunner{output: "done"}
	lookup := &mockAgentLookup{
		agents: map[string]*AgentInfo{
			"agent-1": {ID: "agent-1", Name: "Code Reviewer", Emoji: "👀"},
		},
	}
	tool := NewInvokeTool(runner, lookup, nil)

	// Without description → should use agent name
	params, _ := json.Marshal(map[string]string{"agent_id": "agent-1", "prompt": "review this"})
	result, _ := tool.Execute(context.Background(), params)
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	if runner.lastDescription != "Code Reviewer" {
		t.Errorf("expected description 'Code Reviewer', got %q", runner.lastDescription)
	}

	// With explicit description
	params, _ = json.Marshal(map[string]any{"agent_id": "agent-1", "prompt": "review this", "description": "Security audit"})
	result, _ = tool.Execute(context.Background(), params)
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	if runner.lastDescription != "Security audit" {
		t.Errorf("expected description 'Security audit', got %q", runner.lastDescription)
	}
}

func TestInvokeTool_InvalidJSON(t *testing.T) {
	tool := NewInvokeTool(nil, nil, nil)
	result, err := tool.Execute(context.Background(), json.RawMessage(`{invalid`))
	if err != nil {
		t.Fatalf("unexpected Go error: %v", err)
	}
	if result.Error == "" {
		t.Error("expected error for invalid JSON params")
	}
}

// ── Feature flag tests ─────────────────────────────────────────────────────

func TestInvokeTool_IsAvailable_NilFlags(t *testing.T) {
	tool := NewInvokeTool(nil, nil, nil)
	if !tool.IsAvailable() {
		t.Error("expected IsAvailable()=true when FlagReader is nil (dev/test mode)")
	}
}

func TestInvokeTool_IsAvailable_FlagEnabled(t *testing.T) {
	fr := &mockFlagReader{enabled: map[flags.FlagName]bool{
		flags.FlagIsEnableInvokeAgent: true,
	}}
	tool := NewInvokeTool(nil, nil, fr)
	if !tool.IsAvailable() {
		t.Error("expected IsAvailable()=true when flag is enabled")
	}
}

func TestInvokeTool_IsAvailable_FlagDisabled(t *testing.T) {
	fr := &mockFlagReader{enabled: map[flags.FlagName]bool{
		flags.FlagIsEnableInvokeAgent: false,
	}}
	tool := NewInvokeTool(nil, nil, fr)
	if tool.IsAvailable() {
		t.Error("expected IsAvailable()=false when flag is disabled")
	}
}

func TestInvokeTool_Execute_FlagDisabled_ReturnsError(t *testing.T) {
	fr := &mockFlagReader{enabled: map[flags.FlagName]bool{
		flags.FlagIsEnableInvokeAgent: false,
	}}
	tool := NewInvokeTool(nil, nil, fr)
	params := json.RawMessage(`{"agent_id":"test","prompt":"hello"}`)
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("unexpected Go error: %v", err)
	}
	if result.Error == "" {
		t.Error("expected error when flag is disabled")
	}
	if result.Error != "invoke tool is not enabled" {
		t.Errorf("unexpected error message: %s", result.Error)
	}
}

func TestInvokeTool_SetFlagReader(t *testing.T) {
	tool := NewInvokeTool(nil, nil, nil)
	if !tool.IsAvailable() {
		t.Error("expected available with nil flags")
	}

	// Inject a flag reader that disables invoke
	fr := &mockFlagReader{enabled: map[flags.FlagName]bool{
		flags.FlagIsEnableInvokeAgent: false,
	}}
	tool.SetFlagReader(fr)
	if tool.IsAvailable() {
		t.Error("expected unavailable after SetFlagReader with flag=false")
	}

	// Re-enable
	fr.enabled[flags.FlagIsEnableInvokeAgent] = true
	if !tool.IsAvailable() {
		t.Error("expected available after flag toggled to true")
	}
}

func TestInvokeTool_ConditionalToolInterface(t *testing.T) {
	tool := NewInvokeTool(nil, nil, nil)
	// Ensure InvokeTool implements ConditionalTool
	var ct ConditionalTool = tool
	if !ct.IsAvailable() {
		t.Error("expected ConditionalTool.IsAvailable()=true with nil flags")
	}
}

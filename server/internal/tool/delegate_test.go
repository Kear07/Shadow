package tool

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/kear07/ghost-server/internal/flags"
)

// ── mock DelegateAsker ────────────────────────────────────────────────

type mockDelegateAsker struct {
	action    string // "accept", "inline", "discard"
	delay     time.Duration
	cancelled []string // track cancelled requestIDs
}

func (m *mockDelegateAsker) ProposeDelegation(requestID string) <-chan DelegateReply {
	ch := make(chan DelegateReply, 1)
	go func() {
		if m.delay > 0 {
			time.Sleep(m.delay)
		}
		ch <- DelegateReply{Action: m.action}
		close(ch)
	}()
	return ch
}

func (m *mockDelegateAsker) CancelProposal(requestID string) {
	m.cancelled = append(m.cancelled, requestID)
}

// ── mock SSEBroadcaster ───────────────────────────────────────────────

type mockDelegateBroadcaster struct {
	events []any
}

func (m *mockDelegateBroadcaster) BroadcastRaw(directory string, event any) {
	m.events = append(m.events, event)
}

// ── mock DelegateSessionRunner (for accept path) ──────────────────────

type mockDelegateSessionRunner struct {
	sessionID string
	err       error
	called    bool
	// Captured args for assertions
	agentID string
	title   string
	prompt  string
}

func (m *mockDelegateSessionRunner) CreateAgentSessionAndPrompt(
	ctx context.Context,
	agentID, title, prompt, directory, providerID, modelID string,
) (string, error) {
	m.called = true
	m.agentID = agentID
	m.title = title
	m.prompt = prompt
	if m.err != nil {
		return "", m.err
	}
	if m.sessionID == "" {
		m.sessionID = "new-session-id"
	}
	return m.sessionID, nil
}

// ── mock InvokeAgentRunner (for inline path) ──────────────────────────

type mockDelegateInvokeRunner struct {
	output string
	err    error
	called bool
}

func (m *mockDelegateInvokeRunner) RunSubAgentWithConfig(ctx context.Context, prompt, agentConfigJSON, parentSessionID, directory, modelID, providerID, description, toolCallID string) (string, error) {
	m.called = true
	if m.err != nil {
		return "", m.err
	}
	return m.output, nil
}

// ── mock AgentLookup ──────────────────────────────────────────────────

type mockDelegateAgentLookup struct {
	agents map[string]*AgentInfo
}

func (m *mockDelegateAgentLookup) GetAgent(id string) (*AgentInfo, error) {
	ag, ok := m.agents[id]
	if !ok {
		return nil, fmt.Errorf("agent %q not found", id)
	}
	return ag, nil
}

func (m *mockDelegateAgentLookup) ListAgents() ([]AgentInfo, error) {
	var result []AgentInfo
	for _, a := range m.agents {
		result = append(result, *a)
	}
	return result, nil
}

// ── helpers ────────────────────────────────────────────────────────────

func newTestAgent() *AgentInfo {
	return &AgentInfo{
		ID:    "agent-123",
		Name:  "Test Agent",
		Emoji: "🧪",
		Role:  "Tester",
	}
}

func newTestLookup() *mockDelegateAgentLookup {
	return &mockDelegateAgentLookup{
		agents: map[string]*AgentInfo{
			"agent-123": newTestAgent(),
			"caller-agent": {
				ID:    "caller-agent",
				Name:  "Caller Agent",
				Emoji: "🔀",
				Role:  "Engineer",
			},
		},
	}
}

func delegateCtx() context.Context {
	ctx := context.Background()
	ctx = context.WithValue(ctx, SessionIDKey, "test-session")
	ctx = context.WithValue(ctx, DirectoryKey, "/test")
	ctx = context.WithValue(ctx, ModelIDKey, "gpt-4o")
	ctx = context.WithValue(ctx, ProviderIDKey, "copilot")
	ctx = context.WithValue(ctx, ToolCallIDKey, "call-1")
	ctx = context.WithValue(ctx, AgentIDKey, "caller-agent")
	return ctx
}

func mustMarshal(v any) json.RawMessage {
	b, _ := json.Marshal(v)
	return b
}

// ── Tests ─────────────────────────────────────────────────────────────

func TestDelegateTool_Name(t *testing.T) {
	dt := NewDelegateTool(nil, nil, nil, nil, nil)
	if dt.Name() != "delegate" {
		t.Errorf("Name() = %q, want %q", dt.Name(), "delegate")
	}
}

func TestDelegateTool_Description(t *testing.T) {
	dt := NewDelegateTool(nil, nil, nil, nil, nil)
	desc := dt.Description()
	if desc == "" {
		t.Fatal("Description() is empty")
	}
	if !strings.Contains(desc, "delegate") && !strings.Contains(desc, "Propose") {
		t.Error("Description should mention delegation")
	}
}

func TestDelegateTool_Parameters(t *testing.T) {
	dt := NewDelegateTool(nil, nil, nil, nil, nil)
	params := dt.Parameters()
	var schema map[string]any
	if err := json.Unmarshal(params, &schema); err != nil {
		t.Fatalf("Parameters() is not valid JSON: %v", err)
	}
	props := schema["properties"].(map[string]any)
	if _, ok := props["agent_id"]; !ok {
		t.Error("missing agent_id property")
	}
	if _, ok := props["prompt"]; !ok {
		t.Error("missing prompt property")
	}
	if _, ok := props["description"]; !ok {
		t.Error("missing description property")
	}
	if _, ok := props["reason"]; !ok {
		t.Error("missing reason property")
	}
}

func TestDelegateTool_MissingParams(t *testing.T) {
	dt := NewDelegateTool(&mockDelegateAsker{action: "discard"}, &mockDelegateBroadcaster{}, nil, nil, newTestLookup())

	tests := []struct {
		name   string
		params map[string]any
		errMsg string
	}{
		{"empty agent_id", map[string]any{"prompt": "test", "description": "test"}, "agent_id is required"},
		{"empty prompt", map[string]any{"agent_id": "agent-123", "description": "test"}, "prompt is required"},
		{"empty description", map[string]any{"agent_id": "agent-123", "prompt": "test"}, "description is required"},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			result, err := dt.Execute(delegateCtx(), mustMarshal(tc.params))
			if err != nil {
				t.Fatalf("Execute returned error: %v", err)
			}
			if result.Error == "" {
				t.Fatal("expected error in result")
			}
			if !strings.Contains(result.Error, tc.errMsg) {
				t.Errorf("error = %q, want to contain %q", result.Error, tc.errMsg)
			}
		})
	}
}

func TestDelegateTool_InvalidJSON(t *testing.T) {
	dt := NewDelegateTool(nil, nil, nil, nil, nil)
	result, err := dt.Execute(delegateCtx(), json.RawMessage(`{invalid`))
	if err != nil {
		t.Fatalf("Execute returned error: %v", err)
	}
	if !strings.Contains(result.Error, "invalid parameters") {
		t.Errorf("error = %q, want 'invalid parameters'", result.Error)
	}
}

func TestDelegateTool_AgentNotFound(t *testing.T) {
	dt := NewDelegateTool(
		&mockDelegateAsker{action: "discard"},
		&mockDelegateBroadcaster{},
		nil, nil,
		newTestLookup(),
	)

	params := mustMarshal(map[string]any{
		"agent_id":    "nonexistent",
		"prompt":      "do something",
		"description": "test task",
	})

	result, err := dt.Execute(delegateCtx(), params)
	if err != nil {
		t.Fatalf("Execute returned error: %v", err)
	}
	if !strings.Contains(result.Error, "not found") {
		t.Errorf("error = %q, want 'not found'", result.Error)
	}
}

func TestDelegateTool_NoAgentStore(t *testing.T) {
	dt := NewDelegateTool(
		&mockDelegateAsker{action: "discard"},
		&mockDelegateBroadcaster{},
		nil, nil,
		nil, // no agent store
	)

	params := mustMarshal(map[string]any{
		"agent_id":    "agent-123",
		"prompt":      "do something",
		"description": "test task",
	})

	result, err := dt.Execute(delegateCtx(), params)
	if err != nil {
		t.Fatalf("Execute returned error: %v", err)
	}
	if !strings.Contains(result.Error, "no agents available") {
		t.Errorf("error = %q, want 'no agents available'", result.Error)
	}
}

func TestDelegateTool_EmitsSSEEvent(t *testing.T) {
	broadcaster := &mockDelegateBroadcaster{}
	dt := NewDelegateTool(
		&mockDelegateAsker{action: "discard"},
		broadcaster,
		nil, nil,
		newTestLookup(),
	)

	params := mustMarshal(map[string]any{
		"agent_id":    "agent-123",
		"prompt":      "do something interesting",
		"description": "test task",
		"reason":      "because I can",
	})

	_, err := dt.Execute(delegateCtx(), params)
	if err != nil {
		t.Fatalf("Execute returned error: %v", err)
	}

	if len(broadcaster.events) != 1 {
		t.Fatalf("expected 1 SSE event, got %d", len(broadcaster.events))
	}

	event := broadcaster.events[0].(map[string]any)
	if event["type"] != "delegate.proposed" {
		t.Errorf("event type = %q, want 'delegate.proposed'", event["type"])
	}

	props := event["properties"].(map[string]any)
	if props["description"] != "test task" {
		t.Errorf("description = %q, want 'test task'", props["description"])
	}
	if props["reason"] != "because I can" {
		t.Errorf("reason = %q, want 'because I can'", props["reason"])
	}

	agent := props["agent"].(map[string]any)
	if agent["name"] != "Test Agent" {
		t.Errorf("agent name = %q, want 'Test Agent'", agent["name"])
	}

	caller := props["caller"].(map[string]any)
	if caller["name"] != "Caller Agent" {
		t.Errorf("caller name = %q, want 'Caller Agent'", caller["name"])
	}
	if caller["emoji"] != "🔀" {
		t.Errorf("caller emoji = %q, want '🔀'", caller["emoji"])
	}
}

func TestDelegateTool_Accept_CreatesIndependentSession(t *testing.T) {
	sessionRunner := &mockDelegateSessionRunner{sessionID: "new-agent-session-42"}
	broadcaster := &mockDelegateBroadcaster{}
	dt := NewDelegateTool(
		&mockDelegateAsker{action: "accept"},
		broadcaster,
		sessionRunner,
		nil,
		newTestLookup(),
	)

	params := mustMarshal(map[string]any{
		"agent_id":    "agent-123",
		"prompt":      "do something important",
		"description": "test task",
	})

	result, err := dt.Execute(delegateCtx(), params)
	if err != nil {
		t.Fatalf("Execute returned error: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}

	// Verify session runner was called with correct args
	if !sessionRunner.called {
		t.Fatal("session runner was not called")
	}
	if sessionRunner.agentID != "agent-123" {
		t.Errorf("agentID = %q, want 'agent-123'", sessionRunner.agentID)
	}
	if sessionRunner.title != "test task" {
		t.Errorf("title = %q, want 'test task'", sessionRunner.title)
	}
	// Prompt should be prefixed with caller info
	if !strings.Contains(sessionRunner.prompt, "Caller Agent") {
		t.Errorf("prompt = %q, want to contain caller agent name", sessionRunner.prompt)
	}
	if !strings.Contains(sessionRunner.prompt, "🔀") {
		t.Errorf("prompt = %q, want to contain caller emoji", sessionRunner.prompt)
	}
	if !strings.Contains(sessionRunner.prompt, "do something important") {
		t.Errorf("prompt = %q, want to contain original prompt", sessionRunner.prompt)
	}

	// Verify the output mentions independent session and caller
	if !strings.Contains(result.Output, "new-agent-session-42") {
		t.Errorf("output = %q, want to contain session ID", result.Output)
	}
	if !strings.Contains(result.Output, "Test Agent") {
		t.Errorf("output = %q, want to contain agent name", result.Output)
	}
	if !strings.Contains(result.Output, "Caller Agent") {
		t.Errorf("output = %q, want to contain caller name", result.Output)
	}

	// Verify SSE events: 1 = delegate.proposed, 2 = delegate.accepted
	if len(broadcaster.events) != 2 {
		t.Fatalf("expected 2 SSE events, got %d", len(broadcaster.events))
	}

	acceptedEvent := broadcaster.events[1].(map[string]any)
	if acceptedEvent["type"] != "delegate.accepted" {
		t.Errorf("event type = %q, want 'delegate.accepted'", acceptedEvent["type"])
	}
	acceptedProps := acceptedEvent["properties"].(map[string]any)
	if acceptedProps["sessionID"] != "new-agent-session-42" {
		t.Errorf("sessionID = %q, want 'new-agent-session-42'", acceptedProps["sessionID"])
	}

	// Verify caller info in accepted event
	acceptedCaller := acceptedProps["caller"].(map[string]any)
	if acceptedCaller["name"] != "Caller Agent" {
		t.Errorf("accepted caller name = %q, want 'Caller Agent'", acceptedCaller["name"])
	}
}

func TestDelegateTool_CallerFallbackToShadow(t *testing.T) {
	// When no agentID in context, caller should default to Shadow 🐺
	sessionRunner := &mockDelegateSessionRunner{sessionID: "shadow-session"}
	broadcaster := &mockDelegateBroadcaster{}
	dt := NewDelegateTool(
		&mockDelegateAsker{action: "accept"},
		broadcaster,
		sessionRunner,
		nil,
		newTestLookup(),
	)

	// Context WITHOUT AgentIDKey
	ctx := context.Background()
	ctx = context.WithValue(ctx, SessionIDKey, "test-session")
	ctx = context.WithValue(ctx, DirectoryKey, "/test")
	ctx = context.WithValue(ctx, ModelIDKey, "gpt-4o")
	ctx = context.WithValue(ctx, ProviderIDKey, "copilot")

	params := mustMarshal(map[string]any{
		"agent_id":    "agent-123",
		"prompt":      "do something",
		"description": "test task",
	})

	result, err := dt.Execute(ctx, params)
	if err != nil {
		t.Fatalf("Execute returned error: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}

	// Prompt should contain "Ghost" as caller
	if !strings.Contains(sessionRunner.prompt, "Ghost") {
		t.Errorf("prompt = %q, want to contain 'Shadow' as fallback caller", sessionRunner.prompt)
	}
	if !strings.Contains(sessionRunner.prompt, "🐺") {
		t.Errorf("prompt = %q, want to contain '🐺' as fallback emoji", sessionRunner.prompt)
	}

	// SSE proposed event should have Shadow as caller
	proposedEvent := broadcaster.events[0].(map[string]any)
	proposedProps := proposedEvent["properties"].(map[string]any)
	caller := proposedProps["caller"].(map[string]any)
	if caller["name"] != "Ghost" {
		t.Errorf("caller name = %q, want 'Shadow'", caller["name"])
	}
}

func TestDelegateTool_Accept_SessionRunnerError(t *testing.T) {
	sessionRunner := &mockDelegateSessionRunner{err: fmt.Errorf("database locked")}
	dt := NewDelegateTool(
		&mockDelegateAsker{action: "accept"},
		&mockDelegateBroadcaster{},
		sessionRunner,
		nil,
		newTestLookup(),
	)

	params := mustMarshal(map[string]any{
		"agent_id":    "agent-123",
		"prompt":      "do something",
		"description": "test task",
	})

	result, err := dt.Execute(delegateCtx(), params)
	if err != nil {
		t.Fatalf("Execute returned error: %v", err)
	}
	if result.Error == "" {
		t.Fatal("expected error in result")
	}
	if !strings.Contains(result.Error, "database locked") {
		t.Errorf("error = %q, want to contain 'database locked'", result.Error)
	}
}

func TestDelegateTool_Inline(t *testing.T) {
	invokeRunner := &mockDelegateInvokeRunner{output: "inline result data"}
	dt := NewDelegateTool(
		&mockDelegateAsker{action: "inline"},
		&mockDelegateBroadcaster{},
		nil,
		invokeRunner,
		newTestLookup(),
	)

	params := mustMarshal(map[string]any{
		"agent_id":    "agent-123",
		"prompt":      "do something",
		"description": "test task",
	})

	result, err := dt.Execute(delegateCtx(), params)
	if err != nil {
		t.Fatalf("Execute returned error: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	if result.Output != "inline result data" {
		t.Errorf("output = %q, want 'inline result data'", result.Output)
	}
	if !invokeRunner.called {
		t.Error("invoke runner was not called")
	}
}

func TestDelegateTool_Discard(t *testing.T) {
	dt := NewDelegateTool(
		&mockDelegateAsker{action: "discard"},
		&mockDelegateBroadcaster{},
		nil, nil,
		newTestLookup(),
	)

	params := mustMarshal(map[string]any{
		"agent_id":    "agent-123",
		"prompt":      "do something",
		"description": "test task",
	})

	result, err := dt.Execute(delegateCtx(), params)
	if err != nil {
		t.Fatalf("Execute returned error: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	if !strings.Contains(result.Output, "discarded") {
		t.Errorf("output = %q, want to contain 'discarded'", result.Output)
	}
}

func TestDelegateTool_Timeout(t *testing.T) {
	// Use a never-replying asker
	neverReply := &neverDelegateAsker{}
	dt := NewDelegateTool(
		neverReply,
		&mockDelegateBroadcaster{},
		nil, nil,
		newTestLookup(),
	)

	// Override delegateTimeout by using a short-lived context
	ctx, cancel := context.WithTimeout(delegateCtx(), 50*time.Millisecond)
	defer cancel()

	params := mustMarshal(map[string]any{
		"agent_id":    "agent-123",
		"prompt":      "do something",
		"description": "test task",
	})

	result, err := dt.Execute(ctx, params)
	if err != nil {
		t.Fatalf("Execute returned error: %v", err)
	}
	// Should get either "cancelada" or "expirou"
	if result.Error == "" {
		t.Fatal("expected error on timeout")
	}

	// Verify CancelProposal was called to cleanup the pending entry
	if len(neverReply.cancelled) == 0 {
		t.Error("CancelProposal should have been called on timeout")
	}
}

type neverDelegateAsker struct {
	cancelled []string
}

func (n *neverDelegateAsker) ProposeDelegation(requestID string) <-chan DelegateReply {
	return make(chan DelegateReply) // never sends
}

func (n *neverDelegateAsker) CancelProposal(requestID string) {
	n.cancelled = append(n.cancelled, requestID)
}

func TestDelegateTool_InlineError(t *testing.T) {
	invokeRunner := &mockDelegateInvokeRunner{err: fmt.Errorf("connection lost")}
	dt := NewDelegateTool(
		&mockDelegateAsker{action: "inline"},
		&mockDelegateBroadcaster{},
		nil,
		invokeRunner,
		newTestLookup(),
	)

	params := mustMarshal(map[string]any{
		"agent_id":    "agent-123",
		"prompt":      "do something",
		"description": "test task",
	})

	result, err := dt.Execute(delegateCtx(), params)
	if err != nil {
		t.Fatalf("Execute returned error: %v", err)
	}
	if result.Error == "" {
		t.Fatal("expected error in result")
	}
	if !strings.Contains(result.Error, "connection lost") {
		t.Errorf("error = %q, want to contain 'connection lost'", result.Error)
	}
}

func TestDelegateTool_PromptTruncation(t *testing.T) {
	broadcaster := &mockDelegateBroadcaster{}
	dt := NewDelegateTool(
		&mockDelegateAsker{action: "discard"},
		broadcaster,
		nil, nil,
		newTestLookup(),
	)

	// Create a long prompt (>200 chars)
	longPrompt := strings.Repeat("x", 300)

	params := mustMarshal(map[string]any{
		"agent_id":    "agent-123",
		"prompt":      longPrompt,
		"description": "test task",
	})

	_, err := dt.Execute(delegateCtx(), params)
	if err != nil {
		t.Fatalf("Execute returned error: %v", err)
	}

	event := broadcaster.events[0].(map[string]any)
	props := event["properties"].(map[string]any)
	prompt := props["prompt"].(string)

	if len(prompt) > 200 {
		t.Errorf("prompt should be truncated to 200 chars, got %d", len(prompt))
	}
	if !strings.HasSuffix(prompt, "...") {
		t.Error("truncated prompt should end with '...'")
	}
}

// ── Feature flag tests ────────────────────────────────────────────────

func TestDelegateTool_IsAvailable_NilFlags(t *testing.T) {
	dt := NewDelegateTool(nil, nil, nil, nil, nil)
	// No flag reader → always available (dev/test mode)
	if !dt.IsAvailable() {
		t.Error("IsAvailable() should be true when flags is nil")
	}
}

func TestDelegateTool_IsAvailable_FlagEnabled(t *testing.T) {
	dt := NewDelegateTool(nil, nil, nil, nil, nil)
	dt.SetFlagReader(&mockFlagReader{
		enabled: map[flags.FlagName]bool{
			flags.FlagIsEnableDelegateAgent: true,
		},
	})
	if !dt.IsAvailable() {
		t.Error("IsAvailable() should be true when flag is enabled")
	}
}

func TestDelegateTool_IsAvailable_FlagDisabled(t *testing.T) {
	dt := NewDelegateTool(nil, nil, nil, nil, nil)
	dt.SetFlagReader(&mockFlagReader{
		enabled: map[flags.FlagName]bool{
			flags.FlagIsEnableDelegateAgent: false,
		},
	})
	if dt.IsAvailable() {
		t.Error("IsAvailable() should be false when flag is disabled")
	}
}

func TestDelegateTool_Execute_FlagDisabled(t *testing.T) {
	dt := NewDelegateTool(
		&mockDelegateAsker{action: "discard"},
		&mockDelegateBroadcaster{},
		nil, nil,
		newTestLookup(),
	)
	dt.SetFlagReader(&mockFlagReader{
		enabled: map[flags.FlagName]bool{
			flags.FlagIsEnableDelegateAgent: false,
		},
	})

	params := mustMarshal(map[string]any{
		"agent_id":    "agent-123",
		"prompt":      "do something",
		"description": "test task",
	})

	result, err := dt.Execute(delegateCtx(), params)
	if err != nil {
		t.Fatalf("Execute returned error: %v", err)
	}
	if result.Error != "delegate tool is not enabled" {
		t.Errorf("error = %q, want 'delegate tool is not enabled'", result.Error)
	}
}

// ── Coverage gap tests ───────────────────────────────────────────────

// mockEmptyAgentLookup returns error on GetAgent AND error on ListAgents.
type mockEmptyAgentLookup struct {
	listErr error
}

func (m *mockEmptyAgentLookup) GetAgent(id string) (*AgentInfo, error) {
	return nil, fmt.Errorf("agent %q not found", id)
}

func (m *mockEmptyAgentLookup) ListAgents() ([]AgentInfo, error) {
	if m.listErr != nil {
		return nil, m.listErr
	}
	return nil, nil // empty list
}

// delegate.go:181 — ListAgents returns error when agent not found
func TestDelegateTool_AgentNotFound_ListAgentsError(t *testing.T) {
	dt := NewDelegateTool(
		&mockDelegateAsker{action: "discard"},
		&mockDelegateBroadcaster{},
		nil, nil,
		&mockEmptyAgentLookup{listErr: fmt.Errorf("db connection lost")},
	)

	params := mustMarshal(map[string]any{
		"agent_id":    "nonexistent",
		"prompt":      "do something",
		"description": "test task",
	})

	result, err := dt.Execute(delegateCtx(), params)
	if err != nil {
		t.Fatalf("Execute returned error: %v", err)
	}
	// Should get the simple "not found" message (without listing agents)
	if !strings.Contains(result.Error, `"nonexistent" not found`) {
		t.Errorf("error = %q, want to contain '\"nonexistent\" not found'", result.Error)
	}
	// Should NOT contain "Available agents" since ListAgents failed
	if strings.Contains(result.Error, "Available agents") {
		t.Error("should not list agents when ListAgents returns error")
	}
}

// delegate.go:181 — ListAgents returns empty list when agent not found
func TestDelegateTool_AgentNotFound_EmptyAgentList(t *testing.T) {
	dt := NewDelegateTool(
		&mockDelegateAsker{action: "discard"},
		&mockDelegateBroadcaster{},
		nil, nil,
		&mockEmptyAgentLookup{}, // empty list, no error
	)

	params := mustMarshal(map[string]any{
		"agent_id":    "ghost",
		"prompt":      "do something",
		"description": "test task",
	})

	result, err := dt.Execute(delegateCtx(), params)
	if err != nil {
		t.Fatalf("Execute returned error: %v", err)
	}
	if !strings.Contains(result.Error, `"ghost" not found`) {
		t.Errorf("error = %q, want to contain '\"ghost\" not found'", result.Error)
	}
	if strings.Contains(result.Error, "Available agents") {
		t.Error("should not list agents when list is empty")
	}
}

// delegate.go:255 — context.Canceled (parent ctx cancelled, not timeout)
func TestDelegateTool_ContextCancelled(t *testing.T) {
	neverReply := &neverDelegateAsker{}
	dt := NewDelegateTool(
		neverReply,
		&mockDelegateBroadcaster{},
		nil, nil,
		newTestLookup(),
	)

	ctx, cancel := context.WithCancel(delegateCtx())

	params := mustMarshal(map[string]any{
		"agent_id":    "agent-123",
		"prompt":      "do something",
		"description": "test task",
	})

	// Cancel the parent context — Execute listens on ctx.Done()
	cancel()

	result, err := dt.Execute(ctx, params)
	if err != nil {
		t.Fatalf("Execute returned error: %v", err)
	}
	if !strings.Contains(result.Error, "cancelada") {
		t.Errorf("error = %q, want to contain 'cancelada'", result.Error)
	}
	// Should NOT mention "expirou"
	if strings.Contains(result.Error, "expirou") {
		t.Error("should say 'cancelada', not 'expirou'")
	}
	// CancelProposal should still be called for cleanup
	if len(neverReply.cancelled) == 0 {
		t.Error("CancelProposal should have been called on cancel")
	}
}

// delegate.go:279 — unknown action in handleReply default case
func TestDelegateTool_UnknownAction(t *testing.T) {
	dt := NewDelegateTool(
		&mockDelegateAsker{action: "bogus_action"},
		&mockDelegateBroadcaster{},
		nil, nil,
		newTestLookup(),
	)

	params := mustMarshal(map[string]any{
		"agent_id":    "agent-123",
		"prompt":      "do something",
		"description": "test task",
	})

	result, err := dt.Execute(delegateCtx(), params)
	if err != nil {
		t.Fatalf("Execute returned error: %v", err)
	}
	if !strings.Contains(result.Error, "unknown delegate action") {
		t.Errorf("error = %q, want to contain 'unknown delegate action'", result.Error)
	}
	if !strings.Contains(result.Error, "bogus_action") {
		t.Errorf("error = %q, want to contain 'bogus_action'", result.Error)
	}
}

func TestDelegateTool_Execute_FlagEnabled(t *testing.T) {
	dt := NewDelegateTool(
		&mockDelegateAsker{action: "discard"},
		&mockDelegateBroadcaster{},
		nil, nil,
		newTestLookup(),
	)
	dt.SetFlagReader(&mockFlagReader{
		enabled: map[flags.FlagName]bool{
			flags.FlagIsEnableDelegateAgent: true,
		},
	})

	params := mustMarshal(map[string]any{
		"agent_id":    "agent-123",
		"prompt":      "do something",
		"description": "test task",
	})

	result, err := dt.Execute(delegateCtx(), params)
	if err != nil {
		t.Fatalf("Execute returned error: %v", err)
	}
	// Should succeed (discard) — not blocked by flag
	if result.Error != "" {
		t.Errorf("unexpected error: %s", result.Error)
	}
	if !strings.Contains(result.Output, "discarded") {
		t.Errorf("output = %q, want to contain 'discarded'", result.Output)
	}
}

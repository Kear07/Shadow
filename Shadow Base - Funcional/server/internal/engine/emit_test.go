package engine

import (
	"testing"

	"github.com/kear07/ghost-server/internal/api"
	"github.com/kear07/ghost-server/internal/provider"
	"github.com/kear07/ghost-server/internal/session"
	"github.com/kear07/ghost-server/internal/tool"
)

// ---------------------------------------------------------------------------
// Testes para emitRetrying
// ---------------------------------------------------------------------------

func TestEmitRetrying(t *testing.T) {
	prov := &mockProvider{
		id:     testProviderID,
		models: []provider.Model{{ID: testModelID, Name: "Test"}},
	}
	eng, hub, _ := newTestEngine(t, prov)

	dir := "/tmp/test-emit-retry"
	ch := make(chan api.SSEEvent, 10)
	hub.Register(dir, ch)
	defer hub.Unregister(dir, ch)

	eng.emitRetrying(dir, "s1", 2, 4, "server_error")

	select {
	case evt := <-ch:
		if evt.Type != testEventRetrying {
			t.Errorf("esperava type=session.retrying, got %s", evt.Type)
		}
		props := getEventProps(evt)
		if props == nil {
			t.Fatal("properties é nil")
		}
		if props["sessionID"] != "s1" {
			t.Errorf("sessionID esperado=s1, got %v", props["sessionID"])
		}
		if props["attempt"] != 2 {
			t.Errorf("attempt esperado=2, got %v", props["attempt"])
		}
		if props["maxAttempts"] != 4 {
			t.Errorf("maxAttempts esperado=4, got %v", props["maxAttempts"])
		}
		if props["reason"] != "server_error" {
			t.Errorf("reason esperado=server_error, got %v", props["reason"])
		}
	default:
		t.Error("nenhum evento recebido no hub")
	}
}

func TestEmitRetryingAttemptOne(t *testing.T) {
	prov := &mockProvider{
		id:     testProviderID,
		models: []provider.Model{{ID: testModelID, Name: "Test"}},
	}
	eng, hub, _ := newTestEngine(t, prov)

	dir := "/tmp/test-emit-retry-1"
	ch := make(chan api.SSEEvent, 10)
	hub.Register(dir, ch)
	defer hub.Unregister(dir, ch)

	eng.emitRetrying(dir, "s2", 1, 4, "timeout")

	evt := <-ch
	props := getEventProps(evt)
	if props["attempt"] != 1 {
		t.Errorf("attempt esperado=1, got %v", props["attempt"])
	}
	if props["reason"] != "timeout" {
		t.Errorf("reason esperado=timeout, got %v", props["reason"])
	}
}

// ---------------------------------------------------------------------------
// Testes para persistErrorOnMessage
// ---------------------------------------------------------------------------

func TestPersistErrorOnMessage(t *testing.T) {
	prov := &mockProvider{
		id:     testProviderID,
		models: []provider.Model{{ID: testModelID, Name: "Test"}},
	}
	eng, _, store := newTestEngine(t, prov)

	// Criar sessão e mensagem
	sess := &session.Session{ID: "persist-err-1", Title: "Test"}
	if err := store.CreateSession(sess); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}
	msg := &session.Message{
		ID:        "msg-1",
		SessionID: "persist-err-1",
		Role:      "assistant",
		IsSummary: true,
		Finish:    "",
	}
	if err := store.AddMessage(msg); err != nil {
		t.Fatalf("AddMessage: %v", err)
	}

	// Persistir erro
	eng.persistErrorOnMessage(msg, "Internal Server Error")

	// Verificar que a mensagem foi atualizada
	if msg.IsSummary {
		t.Error("IsSummary deveria ser false após persistir erro")
	}
	if msg.Finish != statusError {
		t.Errorf("Finish esperado=error, got %q", msg.Finish)
	}

	// Verificar que o part de erro foi adicionado
	msgs, err := store.GetMessages(sess.ID)
	if err != nil {
		t.Fatalf("ListMessages: %v", err)
	}
	if len(msgs) != 1 {
		t.Fatalf("esperava 1 mensagem, got %d", len(msgs))
	}
	parts, err := store.GetParts(msg.ID)
	if err != nil {
		t.Fatalf("ListParts: %v", err)
	}
	if len(parts) != 1 {
		t.Fatalf("esperava 1 part, got %d", len(parts))
	}
	if parts[0].Type != "text" {
		t.Errorf("part type esperado=text, got %s", parts[0].Type)
	}
	if parts[0].Text != "Internal Server Error" {
		t.Errorf("part text esperado='Internal Server Error', got %q", parts[0].Text)
	}
}

func TestPersistErrorOnMessageNilGuard(t *testing.T) {
	prov := &mockProvider{
		id:     testProviderID,
		models: []provider.Model{{ID: testModelID, Name: "Test"}},
	}
	eng, _, _ := newTestEngine(t, prov)

	// Não deve dar panic com msg nil
	eng.persistErrorOnMessage(nil, "some error")
	// Se chegou aqui sem panic, passou
}

// ---------------------------------------------------------------------------
// Testes para emitError com errorCategory
// ---------------------------------------------------------------------------

func TestEmitErrorWithCategory(t *testing.T) {
	prov := &mockProvider{
		id:     testProviderID,
		models: []provider.Model{{ID: testModelID, Name: "Test"}},
	}
	eng, hub, _ := newTestEngine(t, prov)

	dir := "/tmp/test-emit-error-cat"
	ch := make(chan api.SSEEvent, 10)
	hub.Register(dir, ch)
	defer hub.Unregister(dir, ch)

	eng.emitError(dir, "s1", "token expired", "auth")

	evt := <-ch
	if evt.Type != "session.error" {
		t.Errorf("type esperado=session.error, got %s", evt.Type)
	}
	props := getEventProps(evt)
	if props["errorCategory"] != "auth" {
		t.Errorf("errorCategory esperado=auth, got %v", props["errorCategory"])
	}
}

func TestEmitErrorWithoutCategory(t *testing.T) {
	prov := &mockProvider{
		id:     testProviderID,
		models: []provider.Model{{ID: testModelID, Name: "Test"}},
	}
	eng, hub, _ := newTestEngine(t, prov)

	dir := "/tmp/test-emit-error-nocat"
	ch := make(chan api.SSEEvent, 10)
	hub.Register(dir, ch)
	defer hub.Unregister(dir, ch)

	eng.emitError(dir, "s1", "generic error")

	evt := <-ch
	props := getEventProps(evt)
	if _, exists := props["errorCategory"]; exists {
		t.Error("não deveria ter errorCategory quando não fornecido")
	}
}

// ---------------------------------------------------------------------------
// Testes para emitToolStatus — toolCallId propagation
// ---------------------------------------------------------------------------

func TestEmitToolStatus_WithToolCallID(t *testing.T) {
	prov := &mockProvider{
		id:     testProviderID,
		models: []provider.Model{{ID: testModelID, Name: "Test"}},
	}
	eng, hub, _ := newTestEngine(t, prov)

	dir := "/tmp/test-emit-tool-status-callid"
	ch := make(chan api.SSEEvent, 10)
	hub.Register(dir, ch)
	defer hub.Unregister(dir, ch)

	tc := provider.ToolCall{
		ID: "toolu_abc123",
		Function: provider.FunctionCall{
			Name:      "task",
			Arguments: `{"prompt":"do stuff"}`,
		},
	}

	eng.emitToolStatus(dir, "s1", "msg-1", "part-1", tc, "running", nil)

	evt := <-ch
	if evt.Type != testEventPartUpdated {
		t.Errorf("type expected=message.part.updated, got %s", evt.Type)
	}
	part, ok := evt.Properties.(map[string]any)["part"].(map[string]any)
	if !ok {
		t.Fatal("properties.part is not a map")
	}
	if part["toolCallId"] != "toolu_abc123" {
		t.Errorf("toolCallId expected=toolu_abc123, got %v", part["toolCallId"])
	}
	if part["tool"] != "task" {
		t.Errorf("tool expected=task, got %v", part["tool"])
	}
}

func TestEmitToolStatus_WithoutToolCallID(t *testing.T) {
	prov := &mockProvider{
		id:     testProviderID,
		models: []provider.Model{{ID: testModelID, Name: "Test"}},
	}
	eng, hub, _ := newTestEngine(t, prov)

	dir := "/tmp/test-emit-tool-status-no-callid"
	ch := make(chan api.SSEEvent, 10)
	hub.Register(dir, ch)
	defer hub.Unregister(dir, ch)

	tc := provider.ToolCall{
		ID: "",
		Function: provider.FunctionCall{
			Name:      "bash",
			Arguments: `{"command":"ls"}`,
		},
	}

	eng.emitToolStatus(dir, "s1", "msg-1", "part-1", tc, statusCompleted, nil)

	evt := <-ch
	part, ok := evt.Properties.(map[string]any)["part"].(map[string]any)
	if !ok {
		t.Fatal("properties.part is not a map")
	}
	if _, exists := part["toolCallId"]; exists {
		t.Error("toolCallId should not be present when tc.ID is empty")
	}
}

func TestEmitToolStatus_WithResult(t *testing.T) {
	prov := &mockProvider{
		id:     testProviderID,
		models: []provider.Model{{ID: testModelID, Name: "Test"}},
	}
	eng, hub, _ := newTestEngine(t, prov)

	dir := "/tmp/test-emit-tool-result"
	ch := make(chan api.SSEEvent, 10)
	hub.Register(dir, ch)
	defer hub.Unregister(dir, ch)

	tc := provider.ToolCall{
		ID: "call-1",
		Function: provider.FunctionCall{
			Name:      "read",
			Arguments: `{"filePath":"test.go"}`,
		},
	}

	eng.emitToolStatus(dir, "s1", "msg-1", "part-1", tc, statusCompleted, &tool.Result{Output: "file contents"})

	evt := <-ch
	part := evt.Properties.(map[string]any)["part"].(map[string]any)
	state, ok := part["state"].(session.ToolState)
	if !ok {
		t.Fatal("state is not a ToolState")
	}
	if state.Status != statusCompleted {
		t.Errorf("state.Status = %q, want %q", state.Status, statusCompleted)
	}
	if state.Output != "file contents" {
		t.Errorf("state.Output = %q, want %q", state.Output, "file contents")
	}
}

func TestEmitToolStatus_WithErrorResult(t *testing.T) {
	prov := &mockProvider{
		id:     testProviderID,
		models: []provider.Model{{ID: testModelID, Name: "Test"}},
	}
	eng, hub, _ := newTestEngine(t, prov)

	dir := "/tmp/test-emit-tool-error"
	ch := make(chan api.SSEEvent, 10)
	hub.Register(dir, ch)
	defer hub.Unregister(dir, ch)

	tc := provider.ToolCall{
		ID: "call-err",
		Function: provider.FunctionCall{
			Name:      "bash",
			Arguments: `{"command":"fail"}`,
		},
	}

	eng.emitToolStatus(dir, "s1", "msg-1", "part-1", tc, statusError, &tool.Result{Error: "command failed"})

	evt := <-ch
	part := evt.Properties.(map[string]any)["part"].(map[string]any)
	state := part["state"].(session.ToolState)
	if state.Output != "command failed" {
		t.Errorf("state.Output = %q, want error text %q", state.Output, "command failed")
	}
}

func TestEmitToolStatus_NilResult(t *testing.T) {
	prov := &mockProvider{
		id:     testProviderID,
		models: []provider.Model{{ID: testModelID, Name: "Test"}},
	}
	eng, hub, _ := newTestEngine(t, prov)

	dir := "/tmp/test-emit-tool-nil"
	ch := make(chan api.SSEEvent, 10)
	hub.Register(dir, ch)
	defer hub.Unregister(dir, ch)

	tc := provider.ToolCall{
		ID: "call-nil",
		Function: provider.FunctionCall{
			Name:      "task",
			Arguments: `{}`,
		},
	}

	eng.emitToolStatus(dir, "s1", "msg-1", "part-1", tc, "running", nil)

	evt := <-ch
	part := evt.Properties.(map[string]any)["part"].(map[string]any)
	state := part["state"].(session.ToolState)
	if state.Output != "" {
		t.Errorf("state.Output should be empty for nil result, got %q", state.Output)
	}
}

// ---------------------------------------------------------------------------
// Testes para emitMessageUpdated — agent field
// ---------------------------------------------------------------------------

func TestEmitMessageUpdated_WithAgent(t *testing.T) {
	prov := &mockProvider{
		id:     testProviderID,
		models: []provider.Model{{ID: testModelID, Name: "Test"}},
	}
	eng, hub, _ := newTestEngine(t, prov)

	dir := "/tmp/test-emit-msg-agent"
	ch := make(chan api.SSEEvent, 10)
	hub.Register(dir, ch)
	defer hub.Unregister(dir, ch)

	msg := &session.Message{
		ID:        "msg-a",
		SessionID: "s1",
		Role:      "assistant",
		Agent:     "Artesão 🔀",
	}

	eng.emitMessageUpdated(dir, msg, "stop")

	evt := <-ch
	if evt.Type != "message.updated" {
		t.Errorf("type = %s, want message.updated", evt.Type)
	}
	info := evt.Properties.(map[string]any)["info"].(map[string]any)
	if info["agent"] != "Artesão 🔀" {
		t.Errorf("agent = %v, want %q", info["agent"], "Artesão 🔀")
	}
	if info["finish"] != "stop" {
		t.Errorf("finish = %v, want %q", info["finish"], "stop")
	}
}

// ---------------------------------------------------------------------------
// Testes para emitSDKContextWindow
// ---------------------------------------------------------------------------

func TestEmitSDKContextWindow(t *testing.T) {
	prov := &mockProvider{
		id:     testProviderID,
		models: []provider.Model{{ID: testModelID, Name: "Test"}},
	}
	eng, hub, _ := newTestEngine(t, prov)

	dir := "/tmp/test-emit-sdk-ctx"
	ch := make(chan api.SSEEvent, 10)
	hub.Register(dir, ch)
	defer hub.Unregister(dir, ch)

	ev := provider.StreamEvent{
		ContextWindowTokens: 45000,
		ConversationTokens:  30000,
		SystemTokens:        5000,
		ToolDefsTokens:      10000,
		MessagesCount:       42,
		ModelUsed:            "claude-sonnet-4-20250514",
	}

	eng.emitSDKContextWindow(dir, "s1", ev)

	evt := <-ch
	if evt.Type != "session.context" {
		t.Errorf("type esperado=session.context, got %s", evt.Type)
	}
	props := getEventProps(evt)
	if props["sessionID"] != "s1" {
		t.Errorf("sessionID esperado=s1, got %v", props["sessionID"])
	}
	if props["estimatedTokens"] != 45000 {
		t.Errorf("estimatedTokens esperado=45000, got %v", props["estimatedTokens"])
	}
	if props["contextLimit"] != 0 {
		t.Errorf("contextLimit esperado=0, got %v", props["contextLimit"])
	}
	if props["messageCount"] != 42 {
		t.Errorf("messageCount esperado=42, got %v", props["messageCount"])
	}
	if props["model"] != "claude-sonnet-4-20250514" {
		t.Errorf("model esperado=claude-sonnet-4-20250514, got %v", props["model"])
	}
	breakdown, ok := props["breakdown"].(map[string]any)
	if !ok {
		t.Fatal("breakdown não é um map")
	}
	if breakdown["conversation"] != 30000 {
		t.Errorf("breakdown.conversation esperado=30000, got %v", breakdown["conversation"])
	}
	if breakdown["system"] != 5000 {
		t.Errorf("breakdown.system esperado=5000, got %v", breakdown["system"])
	}
	if breakdown["toolDefs"] != 10000 {
		t.Errorf("breakdown.toolDefs esperado=10000, got %v", breakdown["toolDefs"])
	}
}

func TestEmitSDKContextWindow_ZeroValues(t *testing.T) {
	prov := &mockProvider{
		id:     testProviderID,
		models: []provider.Model{{ID: testModelID, Name: "Test"}},
	}
	eng, hub, _ := newTestEngine(t, prov)

	dir := "/tmp/test-emit-sdk-ctx-zero"
	ch := make(chan api.SSEEvent, 10)
	hub.Register(dir, ch)
	defer hub.Unregister(dir, ch)

	eng.emitSDKContextWindow(dir, "s1", provider.StreamEvent{})

	evt := <-ch
	props := getEventProps(evt)
	if props["estimatedTokens"] != 0 {
		t.Errorf("estimatedTokens esperado=0, got %v", props["estimatedTokens"])
	}
	if props["model"] != "" {
		t.Errorf("model esperado vazio, got %v", props["model"])
	}
}

// ---------------------------------------------------------------------------
// Testes para emitQuotaUpdate
// ---------------------------------------------------------------------------

func TestEmitQuotaUpdate(t *testing.T) {
	prov := &mockProvider{
		id:     testProviderID,
		models: []provider.Model{{ID: testModelID, Name: "Test"}},
	}
	eng, hub, _ := newTestEngine(t, prov)

	dir := "/tmp/test-emit-quota"
	ch := make(chan api.SSEEvent, 10)
	hub.Register(dir, ch)
	defer hub.Unregister(dir, ch)

	ev := provider.StreamEvent{
		QuotaUsedRequests:  150,
		QuotaRemainingPct:  85.0,
		QuotaResetDate:     "2026-02-01",
		QuotaIsUnlimited:   false,
	}

	eng.emitQuotaUpdate(dir, "s1", ev)

	evt := <-ch
	if evt.Type != "session.quota" {
		t.Errorf("type esperado=session.quota, got %s", evt.Type)
	}
	props := getEventProps(evt)
	if props["sessionID"] != "s1" {
		t.Errorf("sessionID esperado=s1, got %v", props["sessionID"])
	}
	if props["usedRequests"] != 150 {
		t.Errorf("usedRequests esperado=150, got %v", props["usedRequests"])
	}
	if props["remainingPct"] != 85.0 {
		t.Errorf("remainingPct esperado=85.0, got %v", props["remainingPct"])
	}
	if props["resetDate"] != "2026-02-01" {
		t.Errorf("resetDate esperado=2026-02-01, got %v", props["resetDate"])
	}
	if props["isUnlimited"] != false {
		t.Errorf("isUnlimited esperado=false, got %v", props["isUnlimited"])
	}
}

func TestEmitQuotaUpdate_Unlimited(t *testing.T) {
	prov := &mockProvider{
		id:     testProviderID,
		models: []provider.Model{{ID: testModelID, Name: "Test"}},
	}
	eng, hub, _ := newTestEngine(t, prov)

	dir := "/tmp/test-emit-quota-unlimited"
	ch := make(chan api.SSEEvent, 10)
	hub.Register(dir, ch)
	defer hub.Unregister(dir, ch)

	ev := provider.StreamEvent{
		QuotaIsUnlimited: true,
	}

	eng.emitQuotaUpdate(dir, "s1", ev)

	evt := <-ch
	props := getEventProps(evt)
	if props["isUnlimited"] != true {
		t.Errorf("isUnlimited esperado=true, got %v", props["isUnlimited"])
	}
}

// ---------------------------------------------------------------------------
// Testes para emitSessionSummary
// ---------------------------------------------------------------------------

func TestEmitSessionSummary(t *testing.T) {
	prov := &mockProvider{
		id:     testProviderID,
		models: []provider.Model{{ID: testModelID, Name: "Test"}},
	}
	eng, hub, _ := newTestEngine(t, prov)

	dir := "/tmp/test-emit-summary"
	ch := make(chan api.SSEEvent, 10)
	hub.Register(dir, ch)
	defer hub.Unregister(dir, ch)

	ev := provider.StreamEvent{
		SummaryPayload: map[string]any{
			"shutdownType":         "routine",
			"totalAPIDurationMs":   12345.0,
			"totalPremiumRequests": 5.0,
			"models": map[string]any{
				"claude-sonnet-4-20250514": map[string]any{
					"requests":    3,
					"inputTokens": 10000,
				},
			},
		},
	}

	eng.emitSessionSummary(dir, "s1", ev)

	evt := <-ch
	if evt.Type != "session.summary" {
		t.Errorf("type esperado=session.summary, got %s", evt.Type)
	}
	props := getEventProps(evt)
	if props["sessionID"] != "s1" {
		t.Errorf("sessionID esperado=s1, got %v", props["sessionID"])
	}
	if props["shutdownType"] != "routine" {
		t.Errorf("shutdownType esperado=routine, got %v", props["shutdownType"])
	}
	if props["totalAPIDurationMs"] != 12345.0 {
		t.Errorf("totalAPIDurationMs esperado=12345.0, got %v", props["totalAPIDurationMs"])
	}
	if props["totalPremiumRequests"] != 5.0 {
		t.Errorf("totalPremiumRequests esperado=5.0, got %v", props["totalPremiumRequests"])
	}
	models, ok := props["models"].(map[string]any)
	if !ok {
		t.Fatal("models não é um map")
	}
	if _, exists := models["claude-sonnet-4-20250514"]; !exists {
		t.Error("modelo claude-sonnet-4-20250514 não encontrado no summary")
	}
}

func TestEmitSessionSummary_EmptyPayload(t *testing.T) {
	prov := &mockProvider{
		id:     testProviderID,
		models: []provider.Model{{ID: testModelID, Name: "Test"}},
	}
	eng, hub, _ := newTestEngine(t, prov)

	dir := "/tmp/test-emit-summary-empty"
	ch := make(chan api.SSEEvent, 10)
	hub.Register(dir, ch)
	defer hub.Unregister(dir, ch)

	ev := provider.StreamEvent{
		SummaryPayload: map[string]any{},
	}

	eng.emitSessionSummary(dir, "s1", ev)

	evt := <-ch
	props := getEventProps(evt)
	// Deve ter apenas sessionID quando payload é vazio
	if props["sessionID"] != "s1" {
		t.Errorf("sessionID esperado=s1, got %v", props["sessionID"])
	}
}

func TestEmitSessionSummary_NilPayload(t *testing.T) {
	prov := &mockProvider{
		id:     testProviderID,
		models: []provider.Model{{ID: testModelID, Name: "Test"}},
	}
	eng, hub, _ := newTestEngine(t, prov)

	dir := "/tmp/test-emit-summary-nil"
	ch := make(chan api.SSEEvent, 10)
	hub.Register(dir, ch)
	defer hub.Unregister(dir, ch)

	ev := provider.StreamEvent{
		SummaryPayload: nil,
	}

	eng.emitSessionSummary(dir, "s1", ev)

	evt := <-ch
	props := getEventProps(evt)
	if props["sessionID"] != "s1" {
		t.Errorf("sessionID esperado=s1, got %v", props["sessionID"])
	}
}

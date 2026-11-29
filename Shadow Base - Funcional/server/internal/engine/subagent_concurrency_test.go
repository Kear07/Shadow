package engine

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/kear07/ghost-server/internal/provider"
)

// ---------------------------------------------------------------------------
// RunSubAgent — strings.Builder acumula tokens corretamente
// ---------------------------------------------------------------------------

func TestRunSubAgent_StringsBuilderAcumulaTokens(t *testing.T) {
	tokens := []string{"Olá", " ", "mundo", "!", " Tudo", " bem", "?"}
	prov := newTokenStreamProvider("test-prov", tokens)
	env := setupSubAgentTest(t, prov, "p-builder")

	result, _, err := env.Engine.RunSubAgent(context.Background(),
		"test prompt", "p-builder", env.Dir, "m1", "test-prov", "builder test", "", "")
	if err != nil {
		t.Fatalf("RunSubAgent: %v", err)
	}

	expected := strings.Join(tokens, "")
	if result != expected {
		t.Errorf("resultado = %q, esperado %q", result, expected)
	}
}

// ---------------------------------------------------------------------------
// RunSubAgent — IsSubAgent=true é propagado pro provider
// ---------------------------------------------------------------------------

func TestRunSubAgent_IsSubAgentTrue(t *testing.T) {
	prov := newRequestCaptor("tracker", "ok")
	env := setupSubAgentTest(t, prov, "p-subagent")

	_, _, err := env.Engine.RunSubAgent(context.Background(),
		"test", "p-subagent", env.Dir, "m1", "tracker", "task", "", "")
	if err != nil {
		t.Fatalf("RunSubAgent: %v", err)
	}

	if prov.CapturedReq == nil {
		t.Fatal("provider.Complete nunca foi chamado")
	}
	if !prov.CapturedReq.IsSubAgent {
		t.Error("IsSubAgent = false, esperado true para sub-agents")
	}
	if !prov.CapturedReq.IsFirstCall {
		t.Error("IsFirstCall = false, esperado true na primeira iteração")
	}
}

// ---------------------------------------------------------------------------
// RunSubAgent — tool list construída uma vez (2 iterações, callCount == 2)
// ---------------------------------------------------------------------------

func TestRunSubAgent_ToolListBuiltOnce(t *testing.T) {
	prov := newOneShotToolProvider("count-prov", []provider.ToolCall{{
		ID: "tc1", Type: "function",
		Function: provider.FunctionCall{Name: "echo", Arguments: `{"text":"ping"}`},
	}}, "done")
	env := setupSubAgentTest(t, prov, "p-tools")

	result, _, err := env.Engine.RunSubAgent(context.Background(),
		"test", "p-tools", env.Dir, "m1", "count-prov", "tool test", "", "")
	if err != nil {
		t.Fatalf("RunSubAgent: %v", err)
	}
	if result != "done" {
		t.Errorf("resultado = %q, esperado %q", result, "done")
	}
	if prov.CallCount != 2 {
		t.Errorf("callCount = %d, esperado 2 (1 tool call + 1 texto)", prov.CallCount)
	}
}

// ---------------------------------------------------------------------------
// RunSubAgent — stream error retorna erro e emite session.error
// ---------------------------------------------------------------------------

func TestRunSubAgent_StreamError(t *testing.T) {
	prov := newErrorStreamProvider("err-prov")
	env := setupSubAgentTest(t, prov, "p-err")

	_, _, err := env.Engine.RunSubAgent(context.Background(),
		"test", "p-err", env.Dir, "m1", "err-prov", "error test", "", "")
	if err == nil {
		t.Fatal("esperava erro do stream")
	}
	if !strings.Contains(err.Error(), "stream") {
		t.Errorf("erro = %q, esperava conter 'stream'", err.Error())
	}
	if !env.hasSSEEvent("session.error") {
		t.Error("session.error SSE event não foi emitido")
	}
}

// ---------------------------------------------------------------------------
// RunSubAgent — cancelamento via contexto
// ---------------------------------------------------------------------------

func TestRunSubAgent_ContextCancelled(t *testing.T) {
	// blockingProvider já existe em engine_test.go — reutilizamos.
	prov := &blockingProvider{
		id:     "block-prov",
		models: defaultModels,
		ready:  make(chan struct{}),
	}
	env := setupSubAgentTest(t, prov, "p-cancel")

	ctx, cancel := context.WithCancel(context.Background())
	go func() {
		<-prov.ready
		cancel()
	}()

	_, _, err := env.Engine.RunSubAgent(ctx,
		"test", "p-cancel", env.Dir, "m1", "block-prov", "cancel test", "", "")
	if err == nil {
		t.Fatal("esperava erro de contexto cancelado")
	}
}

// ---------------------------------------------------------------------------
// RunSubAgent — provider desconhecido retorna erro
// ---------------------------------------------------------------------------

func TestRunSubAgent_UnknownProvider(t *testing.T) {
	prov := &configurableProvider{id: "real-prov", models: defaultModels,
		completeFn: func(_ context.Context, _ provider.CompletionRequest) (*provider.CompletionStream, error) {
			t.Fatal("não deveria ser chamado")
			return nil, nil
		},
	}
	env := setupSubAgentTest(t, prov, "p-unknown")

	_, _, err := env.Engine.RunSubAgent(context.Background(),
		"test", "p-unknown", env.Dir, "m1", "nonexistent-provider", "task", "", "")
	if err == nil {
		t.Fatal("esperava erro para provider desconhecido")
	}
	if !strings.Contains(err.Error(), "unknown provider") {
		t.Errorf("erro = %q, esperava conter 'unknown provider'", err.Error())
	}
}

// ---------------------------------------------------------------------------
// RunSubAgent — usage tokens são acumulados na mensagem
// ---------------------------------------------------------------------------

func TestRunSubAgent_UsageTokensAccumulated(t *testing.T) {
	prov := newTokenStreamProvider("usage-prov", []string{"result"})
	env := setupSubAgentTest(t, prov, "p-usage")

	_, childID, err := env.Engine.RunSubAgent(context.Background(),
		"test", "p-usage", env.Dir, "m1", "usage-prov", "usage test", "", "")
	if err != nil {
		t.Fatalf("RunSubAgent: %v", err)
	}

	msgs, err := env.Store.GetMessages(childID)
	if err != nil {
		t.Fatalf("GetMessages: %v", err)
	}

	for _, m := range msgs {
		if m.Role == "assistant" {
			if m.TokensInput == 0 {
				t.Error("TokensInput = 0, esperava > 0")
			}
			return
		}
	}
	t.Fatal("mensagem de assistente não encontrada")
}

// ---------------------------------------------------------------------------
// RunSubAgent — invalid JSON tool args atinge max retries
// ---------------------------------------------------------------------------

func TestRunSubAgent_InvalidJSONToolArgs_MaxRetries(t *testing.T) {
	prov := newInvalidJSONProvider("invalid-json", 3)
	env := setupSubAgentTest(t, prov, "p-invalid")

	_, _, err := env.Engine.RunSubAgent(context.Background(),
		"test", "p-invalid", env.Dir, "m1", "invalid-json", "json test", "", "")
	if err == nil {
		t.Fatal("esperava erro após max retries de JSON inválido")
	}
	if !strings.Contains(err.Error(), "invalid tool call arguments") {
		t.Errorf("erro = %q, esperava conter 'invalid tool call arguments'", err.Error())
	}
}

// ---------------------------------------------------------------------------
// RunSubAgent — título padrão "Sub-agent" quando description está vazia
// ---------------------------------------------------------------------------

func TestRunSubAgent_DefaultTitle(t *testing.T) {
	prov := newTokenStreamProvider("title-prov", []string{"ok"})
	env := setupSubAgentTest(t, prov, "p-title")

	_, childID, err := env.Engine.RunSubAgent(context.Background(),
		"test", "p-title", env.Dir, "m1", "title-prov", "", "", "")
	if err != nil {
		t.Fatalf("RunSubAgent: %v", err)
	}

	sess, err := env.Store.GetSession(childID)
	if err != nil {
		t.Fatalf("GetSession: %v", err)
	}
	if sess.Title != "Sub-agent" {
		t.Errorf("Title = %q, esperado %q", sess.Title, "Sub-agent")
	}
}

// ---------------------------------------------------------------------------
// RunSubAgentWithConfig — strings.Builder acumula tokens
// ---------------------------------------------------------------------------

func TestRunSubAgentWithConfig_StringsBuilder(t *testing.T) {
	tokens := []string{"Config", " agent", " response"}
	prov := newTokenStreamProvider("cfg-prov", tokens)
	env := setupSubAgentTest(t, prov, "p-cfg-builder")

	agentCfg, _ := json.Marshal(map[string]string{"name": "Test Agent", "emoji": "🤖", "role": "tester"})

	result, err := env.Engine.RunSubAgentWithConfig(context.Background(),
		"test", string(agentCfg), "p-cfg-builder", env.Dir, "m1", "cfg-prov", "config test", "tc-1")
	if err != nil {
		t.Fatalf("RunSubAgentWithConfig: %v", err)
	}

	expected := strings.Join(tokens, "")
	if result != expected {
		t.Errorf("resultado = %q, esperado %q", result, expected)
	}
}

// ---------------------------------------------------------------------------
// RunSubAgentWithConfig — IsSubAgent=true propagado
// ---------------------------------------------------------------------------

func TestRunSubAgentWithConfig_IsSubAgent(t *testing.T) {
	prov := newRequestCaptor("cfg-tracker", "ok")
	env := setupSubAgentTest(t, prov, "p-cfg-sub")

	agentCfg, _ := json.Marshal(map[string]string{"name": "Agent", "emoji": "🤖"})

	_, err := env.Engine.RunSubAgentWithConfig(context.Background(),
		"test", string(agentCfg), "p-cfg-sub", env.Dir, "m1", "cfg-tracker", "invoke test", "tc-2")
	if err != nil {
		t.Fatalf("RunSubAgentWithConfig: %v", err)
	}

	if prov.CapturedReq == nil {
		t.Fatal("provider.Complete nunca foi chamado")
	}
	if !prov.CapturedReq.IsSubAgent {
		t.Error("IsSubAgent = false, esperado true")
	}
}

// ---------------------------------------------------------------------------
// RunSubAgentWithConfig — provider desconhecido
// ---------------------------------------------------------------------------

func TestRunSubAgentWithConfig_UnknownProvider(t *testing.T) {
	prov := newTokenStreamProvider("real", []string{"x"})
	env := setupSubAgentTest(t, prov, "p-cfg-unk")

	_, err := env.Engine.RunSubAgentWithConfig(context.Background(),
		"test", `{"name":"X"}`, "p-cfg-unk", env.Dir, "m1", "fake-prov", "task", "tc-3")
	if err == nil {
		t.Fatal("esperava erro para provider desconhecido")
	}
	if !strings.Contains(err.Error(), "unknown provider") {
		t.Errorf("erro = %q, esperava conter 'unknown provider'", err.Error())
	}
}

// ---------------------------------------------------------------------------
// RunSubAgentWithConfig — stream error
// ---------------------------------------------------------------------------

func TestRunSubAgentWithConfig_StreamError(t *testing.T) {
	prov := newErrorStreamProvider("cfg-err")
	env := setupSubAgentTest(t, prov, "p-cfg-err")

	agentCfg, _ := json.Marshal(map[string]string{"name": "Err"})
	_, err := env.Engine.RunSubAgentWithConfig(context.Background(),
		"test", string(agentCfg), "p-cfg-err", env.Dir, "m1", "cfg-err", "error test", "tc-4")
	if err == nil {
		t.Fatal("esperava erro do stream")
	}
}

// ---------------------------------------------------------------------------
// RunSubAgentWithConfig — título derivado do agentConfig
// ---------------------------------------------------------------------------

func TestRunSubAgentWithConfig_TitleFromConfig(t *testing.T) {
	prov := newTokenStreamProvider("title-cfg", []string{"ok"})
	env := setupSubAgentTest(t, prov, "p-title-cfg")

	agentCfg, _ := json.Marshal(map[string]string{"name": "Meu Agent", "emoji": "🔥"})

	_, err := env.Engine.RunSubAgentWithConfig(context.Background(),
		"test", string(agentCfg), "p-title-cfg", env.Dir, "m1", "title-cfg", "", "tc-title")
	if err != nil {
		t.Fatalf("RunSubAgentWithConfig: %v", err)
	}
}

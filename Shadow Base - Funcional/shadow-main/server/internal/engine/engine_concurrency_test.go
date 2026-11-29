package engine

import (
	"context"
	"testing"

	"github.com/kear07/ghost-server/internal/mcp"
)

// ---------------------------------------------------------------------------
// filterMcpTools — filtragem de tools MCP por disabled list
// ---------------------------------------------------------------------------

func TestFilterMcpTools_SemDisabled(t *testing.T) {
	tools := []mcp.MCPToolRef{{ServerKey: "server-a"}, {ServerKey: "server-b"}}

	if r := filterMcpTools(tools, nil); len(r) != 2 {
		t.Errorf("nil disabled: len = %d, esperado 2", len(r))
	}
	if r := filterMcpTools(tools, []string{}); len(r) != 2 {
		t.Errorf("empty disabled: len = %d, esperado 2", len(r))
	}
}

func TestFilterMcpTools_ComDisabled(t *testing.T) {
	tools := []mcp.MCPToolRef{
		{ServerKey: "server-a"}, {ServerKey: "server-b"}, {ServerKey: "server-c"},
	}
	result := filterMcpTools(tools, []string{"server-b"})
	if len(result) != 2 {
		t.Errorf("len = %d, esperado 2 (server-b bloqueado)", len(result))
	}
	for _, r := range result {
		if r.ServerKey == "server-b" {
			t.Error("server-b deveria estar filtrado")
		}
	}
}

func TestFilterMcpTools_TodosDisabled(t *testing.T) {
	tools := []mcp.MCPToolRef{{ServerKey: "a"}, {ServerKey: "b"}}
	if r := filterMcpTools(tools, []string{"a", "b"}); len(r) != 0 {
		t.Errorf("len = %d, esperado 0 (todos bloqueados)", len(r))
	}
}

func TestFilterMcpTools_ListaVazia(t *testing.T) {
	if r := filterMcpTools(nil, []string{"a"}); len(r) != 0 {
		t.Errorf("len = %d, esperado 0 (tools nil)", len(r))
	}
}

// ---------------------------------------------------------------------------
// GenerateText — strings.Builder + paths de erro
// Os providers são criados via factory functions do test_helpers_test.go.
// ---------------------------------------------------------------------------

func TestGenerateText_AcumulaTokens(t *testing.T) {
	prov := newTokenStreamProvider("gen-prov", []string{"Hello", " ", "world"})
	eng, _, _ := newTestEngine(t, prov)

	result, err := eng.GenerateText(context.Background(), "system prompt", "user prompt", "gen-prov", "m1")
	if err != nil {
		t.Fatalf("GenerateText: %v", err)
	}
	if result != "Hello world" {
		t.Errorf("resultado = %q, esperado %q", result, "Hello world")
	}
}

func TestGenerateText_StreamError(t *testing.T) {
	prov := newErrorStreamProvider("gen-err")
	eng, _, _ := newTestEngine(t, prov)

	_, err := eng.GenerateText(context.Background(), "sys", "prompt", "gen-err", "m1")
	if err == nil {
		t.Fatal("esperava erro do stream")
	}
}

func TestGenerateText_ProviderDesconhecido(t *testing.T) {
	prov := newTokenStreamProvider("real", []string{"x"})
	eng, _, _ := newTestEngine(t, prov)

	_, err := eng.GenerateText(context.Background(), "sys", "prompt", "fake", "m1")
	if err == nil {
		t.Fatal("esperava erro para provider desconhecido")
	}
}

// ---------------------------------------------------------------------------
// GenerateText — IsSubAgent é true (background utility)
// ---------------------------------------------------------------------------

func TestGenerateText_IsSubAgent(t *testing.T) {
	prov := newRequestCaptor("gen-cap", "text")
	eng, _, _ := newTestEngine(t, prov)

	_, err := eng.GenerateText(context.Background(), "sys", "prompt", "gen-cap", "m1")
	if err != nil {
		t.Fatalf("GenerateText: %v", err)
	}
	if prov.CapturedReq == nil {
		t.Fatal("Complete nunca foi chamado")
	}
	if !prov.CapturedReq.IsSubAgent {
		t.Error("IsSubAgent = false, esperado true (GenerateText é background utility)")
	}
}

// ---------------------------------------------------------------------------
// GenerateText — texto vazio retorna string vazia sem erro
// ---------------------------------------------------------------------------

func TestGenerateText_TextoVazio(t *testing.T) {
	prov := newTokenStreamProvider("empty-prov", []string{})
	eng, _, _ := newTestEngine(t, prov)

	result, err := eng.GenerateText(context.Background(), "sys", "prompt", "empty-prov", "m1")
	if err != nil {
		t.Fatalf("GenerateText: %v", err)
	}
	if result != "" {
		t.Errorf("resultado = %q, esperado string vazia", result)
	}
}

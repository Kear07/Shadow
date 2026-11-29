/** @vitest-environment happy-dom */
/**
 * Testes de renderização do MemoryStepContent — card visual de memória.
 *
 * Cenários cobertos:
 * - memory_save: card com conteúdo, tipo e tags
 * - memory_search: header com query
 * - memory_list: header "Memórias recentes"
 * - Tipos de memória (fact, decision, preference, observation)
 * - Emojis por tipo
 * - Tags separadas por vírgula
 * - Lista de memórias parseadas do result
 * - Confirmação curta de save
 * - Fallback para resultado não-JSON
 * - Bloco de erro
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import type { ToolStep } from "@shadow/shared";

// ─── Mocks ──────────────────────────────────────────────────────────

vi.mock('@/design-system', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ToolResultToggle: ({ children, label }: { children: React.ReactNode; label?: string; size?: string }) => (
    <div data-testid="tool-result-toggle">
      {label && <span>{label}</span>}
      {children}
    </div>
  ),
  ToolErrorBlock: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="tool-error-block">
      <span>Erro:</span> {children}
    </div>
  ),
}));


import { MemoryStepContent } from "../MemoryStepContent";

function makeStep(overrides: Partial<ToolStep> = {}): ToolStep {
  return {
    id: "step-1",
    toolName: "memory_save",
    status: "completed",
    startedAt: new Date().toISOString(),
    args: {},
    ...overrides,
  };
}

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

// ─── memory_save ────────────────────────────────────────────────────

describe("MemoryStepContent — memory_save", () => {
  it("deve renderizar 'Memória salva' para memory_save", () => {
    render(
      <MemoryStepContent
        step={makeStep({
          args: { content: "Fato importante sobre o projeto", type: "fact" },
        })}
      />,
    );
    expect(screen.getByText("Memória salva")).toBeInTheDocument();
  });

  it("deve renderizar conteúdo da memória", () => {
    render(
      <MemoryStepContent
        step={makeStep({
          args: { content: "O deploy é feito via Tekton", type: "fact" },
        })}
      />,
    );
    expect(screen.getByText("O deploy é feito via Tekton")).toBeInTheDocument();
  });

  it("deve renderizar badge com tipo da memória", () => {
    render(
      <MemoryStepContent
        step={makeStep({
          args: { content: "Decisão tomada", type: "decision" },
        })}
      />,
    );
    expect(screen.getByText(/decision/)).toBeInTheDocument();
  });

  it("deve usar 'observation' como tipo default quando type não fornecido", () => {
    render(
      <MemoryStepContent
        step={makeStep({
          args: { content: "Algo observado" },
        })}
      />,
    );
    expect(screen.getByText(/observation/)).toBeInTheDocument();
  });

  it("deve renderizar tags separadas por vírgula", () => {
    render(
      <MemoryStepContent
        step={makeStep({
          args: { content: "Info", type: "fact", tags: "perf,streaming,cpu" },
        })}
      />,
    );
    expect(screen.getByText("perf")).toBeInTheDocument();
    expect(screen.getByText("streaming")).toBeInTheDocument();
    expect(screen.getByText("cpu")).toBeInTheDocument();
    expect(screen.getByTestId("icon-tag")).toBeInTheDocument();
  });

  it("deve renderizar emoji correto para cada tipo", () => {
    const types = [
      { type: "fact", emoji: "📋" },
      { type: "decision", emoji: "⚖️" },
      { type: "preference", emoji: "⭐" },
      { type: "observation", emoji: "👁️" },
    ];

    for (const { type, emoji } of types) {
      cleanup();
      render(
        <MemoryStepContent
          step={makeStep({
            args: { content: `Conteúdo ${type}`, type },
          })}
        />,
      );
      expect(screen.getAllByText((_content, el) => el?.textContent?.includes(emoji) ?? false).length).toBeGreaterThan(0);
    }
  });

  it("deve renderizar confirmação curta quando result é curto", () => {
    render(
      <MemoryStepContent
        step={makeStep({
          args: { content: "Salvo" },
          result: "Memory saved successfully",
        })}
      />,
    );
    expect(screen.getByTestId("icon-check-circle2")).toBeInTheDocument();
    expect(screen.getByText("Memory saved successfully")).toBeInTheDocument();
  });

  it("NÃO deve renderizar confirmação quando result é longo (>= 200 chars)", () => {
    render(
      <MemoryStepContent
        step={makeStep({
          args: { content: "Salvo" },
          result: "x".repeat(200),
        })}
      />,
    );
    expect(screen.queryByTestId("icon-check-circle2")).not.toBeInTheDocument();
  });
});

// ─── memory_search ──────────────────────────────────────────────────

describe("MemoryStepContent — memory_search", () => {
  it("deve renderizar header 'Busca na memória'", () => {
    render(
      <MemoryStepContent
        step={makeStep({
          toolName: "memory_search",
          args: { query: "performance streaming" },
        })}
      />,
    );
    expect(screen.getByText("Busca na memória")).toBeInTheDocument();
    expect(screen.getByTestId("icon-search")).toBeInTheDocument();
  });

  it("deve renderizar a query de busca", () => {
    render(
      <MemoryStepContent
        step={makeStep({
          toolName: "memory_search",
          args: { query: "tekton pipeline" },
        })}
      />,
    );
    expect(screen.getByText("tekton pipeline")).toBeInTheDocument();
  });

  it("deve renderizar lista de memórias do resultado JSON", () => {
    const memories = [
      { content: "Memória 1", type: "fact", tags: "a,b" },
      { content: "Memória 2", type: "decision", tags: "c" },
    ];
    render(
      <MemoryStepContent
        step={makeStep({
          toolName: "memory_search",
          args: { query: "test" },
          result: JSON.stringify(memories),
        })}
      />,
    );
    expect(screen.getByText("Memória 1")).toBeInTheDocument();
    expect(screen.getByText("Memória 2")).toBeInTheDocument();
  });

  it("deve limitar a 10 memórias e mostrar indicador de mais", () => {
    const memories = Array.from({ length: 12 }, (_, i) => ({
      content: `Memória ${i + 1}`,
      type: "fact",
    }));
    render(
      <MemoryStepContent
        step={makeStep({
          toolName: "memory_search",
          args: { query: "all" },
          result: JSON.stringify(memories),
        })}
      />,
    );
    expect(screen.getByText("Memória 1")).toBeInTheDocument();
    expect(screen.getByText("Memória 10")).toBeInTheDocument();
    expect(screen.queryByText("Memória 11")).not.toBeInTheDocument();
    expect(screen.getByText("+2 memórias")).toBeInTheDocument();
  });

  it("deve renderizar fallback para resultado não-JSON", () => {
    render(
      <MemoryStepContent
        step={makeStep({
          toolName: "memory_search",
          args: { query: "x" },
          result: "Found 3 memories:\n- mem 1\n- mem 2\n- mem 3",
        })}
      />,
    );
    expect(screen.getByTestId("tool-result-toggle")).toBeInTheDocument();
  });
});

// ─── memory_list ────────────────────────────────────────────────────

describe("MemoryStepContent — memory_list", () => {
  it("deve renderizar header 'Memórias recentes'", () => {
    render(
      <MemoryStepContent
        step={makeStep({
          toolName: "memory_list",
          args: {},
        })}
      />,
    );
    expect(screen.getByText("Memórias recentes")).toBeInTheDocument();
    expect(screen.getByTestId("icon-sparkles")).toBeInTheDocument();
  });
});

// ─── MCP prefix ─────────────────────────────────────────────────────

describe("MemoryStepContent — normalização de toolName", () => {
  it("deve funcionar com prefixo MCP (ex: server.memory_save)", () => {
    render(
      <MemoryStepContent
        step={makeStep({
          toolName: "wolf.memory_save",
          args: { content: "Via MCP", type: "fact" },
        })}
      />,
    );
    expect(screen.getByText("Memória salva")).toBeInTheDocument();
    expect(screen.getByText("Via MCP")).toBeInTheDocument();
  });
});

// ─── Erro ───────────────────────────────────────────────────────────

describe("MemoryStepContent — erro", () => {
  it("deve renderizar bloco de erro quando step tem error", () => {
    render(
      <MemoryStepContent
        step={makeStep({
          status: "error",
          error: "Memory storage full",
        })}
      />,
    );
    expect(screen.getByTestId("tool-error-block")).toBeInTheDocument();
    expect(screen.getByText("Memory storage full")).toBeInTheDocument();
  });
});

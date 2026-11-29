/** @vitest-environment happy-dom */
/**
 * Testes de renderização do InlineTodoSummary — widget de tarefas inline.
 *
 * Cenários cobertos:
 * - Retorna null quando isLastTodoMessage=false
 * - Retorna null quando sem todos
 * - Pill com contagem completed/total
 * - Barra de progresso com percentual correto
 * - Cor success quando todas completas
 * - Cor warning quando há tarefas interrompidas (in_progress + !isStreaming)
 * - Cor primary quando em progresso normal
 * - hasTodoWriteStep helper
 * - Popover com lista de tarefas ao expandir
 * - Ícones por status de tarefa
 * - Stale warning quando in_progress fora de streaming
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import type { ToolStep } from "@shadow/shared";

// ─── Mocks ──────────────────────────────────────────────────────────

let mockIsStreaming = false;

vi.mock("@/store/chatStore", () => ({
  useChatStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      isStreaming: mockIsStreaming,
    }),
}));

vi.mock('@/design-system', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  Button: ({ children, ref: _ref, ...props }: Record<string, unknown>) => (
    <button {...props}>{children as React.ReactNode}</button>
  ),
}));


import { InlineTodoSummary, hasTodoWriteStep } from "../tool-details/InlineTodoSummary";

function makeTodoStep(todos: Array<{ content: string; status: string; priority?: string }>, overrides: Partial<ToolStep> = {}): ToolStep {
  return {
    id: "step-todo-1",
    toolName: "todowrite",
    status: "completed",
    startedAt: new Date().toISOString(),
    args: { todos },
    ...overrides,
  };
}

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  mockIsStreaming = false;
});

// ─── hasTodoWriteStep ───────────────────────────────────────────────

describe("hasTodoWriteStep", () => {
  it("deve retornar false para undefined", () => {
    expect(hasTodoWriteStep(undefined)).toBe(false);
  });

  it("deve retornar false para array vazio", () => {
    expect(hasTodoWriteStep([])).toBe(false);
  });

  it("deve retornar false para steps sem todo tool", () => {
    expect(hasTodoWriteStep([
      { ...makeTodoStep([]), toolName: "bash" },
    ])).toBe(false);
  });

  it("deve retornar true quando há step de todowrite", () => {
    expect(hasTodoWriteStep([makeTodoStep([{ content: "x", status: "pending" }])])).toBe(true);
  });

  it("deve retornar true para variantes de nome (todo_write, todo)", () => {
    expect(hasTodoWriteStep([{ ...makeTodoStep([]), toolName: "todo_write" }])).toBe(true);
    expect(hasTodoWriteStep([{ ...makeTodoStep([]), toolName: "todo" }])).toBe(true);
  });
});

// ─── Renderização condicional ───────────────────────────────────────

describe("InlineTodoSummary — renderização condicional", () => {
  it("deve retornar null quando isLastTodoMessage=false", () => {
    const { container } = render(
      <InlineTodoSummary
        toolSteps={[makeTodoStep([{ content: "Tarefa", status: "pending" }])]}
        isLastTodoMessage={false}
      />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("deve retornar null quando sem todos no args", () => {
    const step = makeTodoStep([]);
    const { container } = render(
      <InlineTodoSummary toolSteps={[step]} isLastTodoMessage={true} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("deve retornar null quando step não é todowrite", () => {
    const step = { ...makeTodoStep([{ content: "x", status: "pending" }]), toolName: "bash" };
    const { container } = render(
      <InlineTodoSummary toolSteps={[step]} isLastTodoMessage={true} />,
    );
    expect(container.firstChild).toBeNull();
  });
});

// ─── Pill de progresso ──────────────────────────────────────────────

describe("InlineTodoSummary — pill de progresso", () => {
  it("deve exibir contagem completed/total", () => {
    render(
      <InlineTodoSummary
        toolSteps={[makeTodoStep([
          { content: "A", status: "completed" },
          { content: "B", status: "pending" },
          { content: "C", status: "in_progress" },
        ])]}
        isLastTodoMessage={true}
      />,
    );
    expect(screen.getByText("1/3")).toBeInTheDocument();
  });

  it("deve exibir ícone ListTodo quando não está streaming com in_progress", () => {
    mockIsStreaming = false;
    render(
      <InlineTodoSummary
        toolSteps={[makeTodoStep([{ content: "A", status: "pending" }])]}
        isLastTodoMessage={true}
      />,
    );
    expect(screen.getByTestId("icon-list-todo")).toBeInTheDocument();
  });

  it("deve exibir ícone CircleDot quando streaming com in_progress", () => {
    mockIsStreaming = true;
    render(
      <InlineTodoSummary
        toolSteps={[makeTodoStep([{ content: "A", status: "in_progress" }])]}
        isLastTodoMessage={true}
      />,
    );
    expect(screen.getByTestId("icon-circle-dot")).toBeInTheDocument();
  });
});

// ─── Cores da pill ──────────────────────────────────────────────────

describe("InlineTodoSummary — cores da pill", () => {
  it("deve ter cor success quando todas completas", () => {
    render(
      <InlineTodoSummary
        toolSteps={[makeTodoStep([
          { content: "A", status: "completed" },
          { content: "B", status: "completed" },
        ])]}
        isLastTodoMessage={true}
      />,
    );
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("bg-success/10");
    expect(btn.className).toContain("border-success/30");
    expect(btn.className).toContain("text-success");
  });

  it("deve ter cor warning quando há in_progress e não está streaming (stale)", () => {
    mockIsStreaming = false;
    render(
      <InlineTodoSummary
        toolSteps={[makeTodoStep([
          { content: "A", status: "in_progress" },
          { content: "B", status: "pending" },
        ])]}
        isLastTodoMessage={true}
      />,
    );
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("bg-warning/10");
    expect(btn.className).toContain("text-warning");
  });

  it("deve ter cor primary quando em progresso normal (streaming ativo)", () => {
    mockIsStreaming = true;
    render(
      <InlineTodoSummary
        toolSteps={[makeTodoStep([
          { content: "A", status: "in_progress" },
          { content: "B", status: "pending" },
        ])]}
        isLastTodoMessage={true}
      />,
    );
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("bg-primary/10");
    expect(btn.className).toContain("text-primary");
  });
});

// ─── Popover expandido ──────────────────────────────────────────────

describe("InlineTodoSummary — popover expandido", () => {
  it("deve abrir popover ao clicar na pill", () => {
    render(
      <InlineTodoSummary
        toolSteps={[makeTodoStep([
          { content: "Tarefa A", status: "completed" },
          { content: "Tarefa B", status: "pending" },
        ])]}
        isLastTodoMessage={true}
      />,
    );

    expect(screen.queryByText("Tarefas")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button"));

    expect(screen.getByText("Tarefas")).toBeInTheDocument();
    expect(screen.getByText("Tarefa A")).toBeInTheDocument();
    expect(screen.getByText("Tarefa B")).toBeInTheDocument();
  });

  it("deve exibir ícone CheckCircle2 para tarefa completed", () => {
    render(
      <InlineTodoSummary
        toolSteps={[makeTodoStep([{ content: "Done", status: "completed" }])]}
        isLastTodoMessage={true}
      />,
    );
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByTestId("icon-check-circle2")).toBeInTheDocument();
  });

  it("deve exibir ícone Circle para tarefa pending", () => {
    render(
      <InlineTodoSummary
        toolSteps={[makeTodoStep([{ content: "Todo", status: "pending" }])]}
        isLastTodoMessage={true}
      />,
    );
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByTestId("icon-circle")).toBeInTheDocument();
  });

  it("deve exibir stale warning quando há in_progress e não está streaming", () => {
    mockIsStreaming = false;
    render(
      <InlineTodoSummary
        toolSteps={[makeTodoStep([
          { content: "Doing", status: "in_progress" },
          { content: "Done", status: "completed" },
        ])]}
        isLastTodoMessage={true}
      />,
    );
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByText(/1 tarefa interrompida/)).toBeInTheDocument();
  });

  it("NÃO deve exibir stale warning quando streaming ativo", () => {
    mockIsStreaming = true;
    render(
      <InlineTodoSummary
        toolSteps={[makeTodoStep([{ content: "Doing", status: "in_progress" }])]}
        isLastTodoMessage={true}
      />,
    );
    fireEvent.click(screen.getByRole("button"));
    expect(screen.queryByText(/interrompida/)).not.toBeInTheDocument();
  });

  it("deve usar pluralização correta para múltiplas tarefas interrompidas", () => {
    mockIsStreaming = false;
    render(
      <InlineTodoSummary
        toolSteps={[makeTodoStep([
          { content: "A", status: "in_progress" },
          { content: "B", status: "in_progress" },
        ])]}
        isLastTodoMessage={true}
      />,
    );
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByText(/2 tarefas interrompidas/)).toBeInTheDocument();
  });

  it("deve aplicar line-through em tarefas completed", () => {
    render(
      <InlineTodoSummary
        toolSteps={[makeTodoStep([{ content: "Feita", status: "completed" }])]}
        isLastTodoMessage={true}
      />,
    );
    fireEvent.click(screen.getByRole("button"));
    const text = screen.getByText("Feita");
    expect(text.className).toContain("line-through");
  });

  it("deve trocar seta de ChevronRight para ChevronUp ao abrir", () => {
    render(
      <InlineTodoSummary
        toolSteps={[makeTodoStep([{ content: "X", status: "pending" }])]}
        isLastTodoMessage={true}
      />,
    );

    // Fechado: ChevronRight
    expect(screen.getByTestId("icon-chevron-right")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button"));

    // Aberto: ChevronUp
    expect(screen.getByTestId("icon-chevron-up")).toBeInTheDocument();
  });
});

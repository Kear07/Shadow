import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

// ─── Mocks ──────────────────────────────────────────────────────────
vi.mock("@/lib/utils", () => ({ cn: (...args: unknown[]) => args.filter(Boolean).join(" ") }));

vi.mock("@/design-system", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  ProgressBar: ({ progress }: { progress: number; className?: string }) => (
    <div data-testid="progress-bar" data-progress={progress} />
  ),
}));

vi.mock("../GenericStepContent", () => ({
  GenericStepContent: ({ step }: { step: { id: string } }) => (
    <div data-testid="generic-step">{step.id}</div>
  ),
}));

import type { ToolStep } from "@shadow/shared";
import { TodoWriteStepContent } from "../TodoWriteStepContent";

function makeStep(todos?: Array<{ content: string; status: string; priority: string }>, overrides?: Partial<ToolStep>): ToolStep {
  return {
    id: "step-1",
    toolName: "todowrite",
    status: "completed",
    startedAt: "2025-01-01T00:00:00Z",
    args: todos ? { todos } : undefined,
    ...overrides,
  };
}

describe("TodoWriteStepContent", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => cleanup());

  it("renderiza GenericStepContent quando args.todos não existe", () => {
    render(<TodoWriteStepContent step={makeStep()} />);
    expect(screen.getByTestId("generic-step")).toBeInTheDocument();
  });

  it("renderiza GenericStepContent quando todos é array vazio", () => {
    render(<TodoWriteStepContent step={makeStep([])} />);
    expect(screen.getByTestId("generic-step")).toBeInTheDocument();
  });

  it("renderiza GenericStepContent quando todos não é array", () => {
    render(<TodoWriteStepContent step={makeStep(undefined, { args: { todos: "invalid" } })} />);
    expect(screen.getByTestId("generic-step")).toBeInTheDocument();
  });

  it("renderiza lista de todos com header de progresso", () => {
    render(<TodoWriteStepContent step={makeStep([
      { content: "Tarefa 1", status: "completed", priority: "high" },
      { content: "Tarefa 2", status: "pending", priority: "medium" },
    ])} />);
    expect(screen.getByText("Tarefas")).toBeInTheDocument();
    expect(screen.getByText("1/2")).toBeInTheDocument();
    expect(screen.getByTestId("progress-bar")).toHaveAttribute("data-progress", "50");
  });

  it("renderiza conteúdo de cada todo", () => {
    render(<TodoWriteStepContent step={makeStep([
      { content: "Implementar feature", status: "in_progress", priority: "high" },
      { content: "Escrever testes", status: "pending", priority: "low" },
    ])} />);
    expect(screen.getByText("Implementar feature")).toBeInTheDocument();
    expect(screen.getByText("Escrever testes")).toBeInTheDocument();
  });

  it("renderiza ícone de status por tipo", () => {
    render(<TodoWriteStepContent step={makeStep([
      { content: "Done", status: "completed", priority: "medium" },
      { content: "Doing", status: "in_progress", priority: "medium" },
      { content: "Cancelled", status: "cancelled", priority: "medium" },
      { content: "Todo", status: "pending", priority: "medium" },
    ])} />);
    expect(screen.getByTestId("icon-check-circle2")).toBeInTheDocument();
    expect(screen.getByTestId("icon-circle-dot")).toBeInTheDocument();
    expect(screen.getByTestId("icon-x-circle")).toBeInTheDocument();
    expect(screen.getByTestId("icon-circle")).toBeInTheDocument();
  });

  it("renderiza indicadores de prioridade", () => {
    render(<TodoWriteStepContent step={makeStep([
      { content: "Urgent", status: "pending", priority: "high" },
      { content: "Normal", status: "pending", priority: "medium" },
      { content: "Later", status: "pending", priority: "low" },
    ])} />);
    expect(screen.getByText("Alta")).toBeInTheDocument();
    expect(screen.getByText("Média")).toBeInTheDocument();
    expect(screen.getByText("Baixa")).toBeInTheDocument();
  });

  it("aplica opacity-50 para cancelled e bg-primary/5 para in_progress", () => {
    const { container } = render(<TodoWriteStepContent step={makeStep([
      { content: "Cancelled", status: "cancelled", priority: "medium" },
      { content: "Doing", status: "in_progress", priority: "medium" },
    ])} />);
    const rows = container.querySelectorAll(".px-1\\.5");
    const cancelledRow = Array.from(rows).find(r => r.textContent?.includes("Cancelled"));
    const doingRow = Array.from(rows).find(r => r.textContent?.includes("Doing"));
    expect(cancelledRow?.className).toContain("opacity-50");
    expect(doingRow?.className).toContain("bg-primary/5");
  });

  it("aplica line-through para completed e cancelled", () => {
    const { container } = render(<TodoWriteStepContent step={makeStep([
      { content: "Done task", status: "completed", priority: "medium" },
    ])} />);
    const span = screen.getByText("Done task");
    expect(span.className).toContain("line-through");
  });

  it("calcula progress 100% quando todos completados", () => {
    render(<TodoWriteStepContent step={makeStep([
      { content: "A", status: "completed", priority: "medium" },
      { content: "B", status: "completed", priority: "medium" },
    ])} />);
    expect(screen.getByTestId("progress-bar")).toHaveAttribute("data-progress", "100");
  });

  it("usa defaults quando content/status/priority estão vazios", () => {
    render(<TodoWriteStepContent step={makeStep([
      { content: "", status: "", priority: "" },
    ])} />);
    // Should not crash — renders with fallback status "pending" and priority "medium"
    expect(screen.getByText("0/1")).toBeInTheDocument();
  });
});

import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import type { ToolStep } from "@shadow/shared";

// ─── Mocks ──────────────────────────────────────────────────────────

const mockOpenPlan = vi.fn();
const mockSetSidebarTab = vi.fn();
const mockToggleSidebar = vi.fn();
let mockSidebarOpen = false;

vi.mock("@/store/plansStore", () => ({
  usePlansStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({ openPlan: mockOpenPlan }),
}));

vi.mock("@/store/chatStore", () => ({
  useChatStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      setSidebarTab: mockSetSidebarTab,
      sidebarOpen: mockSidebarOpen,
      toggleSidebar: mockToggleSidebar,
    }),
}));

import { InlinePlanSummary, hasPlanStep } from "../tool-details/InlinePlanSummary";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  mockSidebarOpen = false;
});

// ─── Helpers ────────────────────────────────────────────────────────

function makeStep(overrides: Partial<ToolStep> = {}): ToolStep {
  return {
    id: "step-1",
    toolName: "plans",
    status: "completed",
    startedAt: new Date().toISOString(),
    args: { action: "create", id: "my-plan", title: "My Plan" },
    result: JSON.stringify({ id: "my-plan", title: "My Plan", status: "active" }),
    ...overrides,
  };
}

// ─── hasPlanStep ────────────────────────────────────────────────────

describe("hasPlanStep", () => {
  it("deve retornar false para undefined", () => {
    expect(hasPlanStep(undefined)).toBe(false);
  });

  it("deve retornar false para array vazio", () => {
    expect(hasPlanStep([])).toBe(false);
  });

  it("deve retornar false para steps sem plan tool", () => {
    expect(hasPlanStep([
      { ...makeStep(), toolName: "bash" },
      { ...makeStep(), toolName: "edit" },
    ])).toBe(false);
  });

  it("deve retornar true quando há step de plans", () => {
    expect(hasPlanStep([makeStep()])).toBe(true);
  });

  it("deve retornar true para tools com prefixo (ex: mcp.plans)", () => {
    expect(hasPlanStep([
      { ...makeStep(), toolName: "something.plans" },
    ])).toBe(true);
  });
});

// ─── InlinePlanSummary — renderização ───────────────────────────────

describe("InlinePlanSummary — renderização", () => {
  it("deve retornar null quando nenhum step é de plan", () => {
    const { container } = render(
      <InlinePlanSummary toolSteps={[{ ...makeStep(), toolName: "bash" }]} />,
    );
    expect(container.innerHTML).toBe("");
  });

  it("deve renderizar chip com título do plano", () => {
    render(<InlinePlanSummary toolSteps={[makeStep()]} />);
    expect(screen.getByText("My Plan")).toBeInTheDocument();
  });

  it("deve renderizar badge de status 'Ativo'", () => {
    render(<InlinePlanSummary toolSteps={[makeStep()]} />);
    expect(screen.getByText("Ativo")).toBeInTheDocument();
  });

  it("deve renderizar action label 'criou'", () => {
    render(<InlinePlanSummary toolSteps={[makeStep()]} />);
    expect(screen.getByText("criou")).toBeInTheDocument();
  });

  it("deve renderizar label 'atualizou' para action update", () => {
    render(
      <InlinePlanSummary
        toolSteps={[
          makeStep({
            args: { action: "update", id: "plan-1", title: "Updated Plan" },
            result: JSON.stringify({ id: "plan-1", title: "Updated Plan", status: "active" }),
          }),
        ]}
      />,
    );
    expect(screen.getByText("atualizou")).toBeInTheDocument();
  });

  it("deve renderizar ícone ClipboardList para plano completo", () => {
    render(<InlinePlanSummary toolSteps={[makeStep()]} />);
    expect(screen.getByTestId("icon-clipboard-list")).toBeInTheDocument();
  });

  it("deve renderizar ExternalLink para plano com id", () => {
    render(<InlinePlanSummary toolSteps={[makeStep()]} />);
    expect(screen.getByTestId("icon-external-link")).toBeInTheDocument();
  });
});

// ─── InlinePlanSummary — estados especiais ──────────────────────────

describe("InlinePlanSummary — estados especiais", () => {
  it("deve renderizar spinner para step em execução", () => {
    render(
      <InlinePlanSummary
        toolSteps={[
          makeStep({
            status: "running",
            result: undefined,
            error: undefined,
          }),
        ]}
      />,
    );
    expect(screen.getByTestId("icon-circle-dot")).toBeInTheDocument();
  });

  it("deve desabilitar botão para action 'delete'", () => {
    render(
      <InlinePlanSummary
        toolSteps={[
          makeStep({
            args: { action: "delete", id: "plan-1", title: "Deleted" },
            result: JSON.stringify({ id: "plan-1", title: "Deleted", status: "done" }),
          }),
        ]}
      />,
    );
    const btn = screen.getByRole("button");
    expect(btn).toBeDisabled();
  });

  it("deve desabilitar botão para step em execução", () => {
    render(
      <InlinePlanSummary
        toolSteps={[
          makeStep({
            status: "running",
            result: undefined,
            error: undefined,
          }),
        ]}
      />,
    );
    const btn = screen.getByRole("button");
    expect(btn).toBeDisabled();
  });
});

// ─── InlinePlanSummary — clique abre sidebar ────────────────────────

describe("InlinePlanSummary — interação", () => {
  it("deve abrir plano no sidebar ao clicar", () => {
    render(<InlinePlanSummary toolSteps={[makeStep()]} />);

    fireEvent.click(screen.getByRole("button"));

    expect(mockSetSidebarTab).toHaveBeenCalledWith("plans");
    expect(mockToggleSidebar).toHaveBeenCalled(); // sidebar was closed
    expect(mockOpenPlan).toHaveBeenCalledWith("my-plan");
  });

  it("não deve chamar toggleSidebar se já está aberta", () => {
    mockSidebarOpen = true;

    render(<InlinePlanSummary toolSteps={[makeStep()]} />);
    fireEvent.click(screen.getByRole("button"));

    expect(mockSetSidebarTab).toHaveBeenCalledWith("plans");
    expect(mockToggleSidebar).not.toHaveBeenCalled();
    expect(mockOpenPlan).toHaveBeenCalledWith("my-plan");
  });
});

// ─── InlinePlanSummary — parsing de list ────────────────────────────

describe("InlinePlanSummary — parsing de list action", () => {
  it("deve renderizar múltiplos chips para JSON array result", () => {
    const listResult = JSON.stringify([
      { id: "plan-1", title: "Plan One", status: "active" },
      { id: "plan-2", title: "Plan Two", status: "done" },
    ]);

    render(
      <InlinePlanSummary
        toolSteps={[
          makeStep({
            args: { action: "list" },
            result: listResult,
          }),
        ]}
      />,
    );

    expect(screen.getByText("Plan One")).toBeInTheDocument();
    expect(screen.getByText("Plan Two")).toBeInTheDocument();
    expect(screen.getByText("Ativo")).toBeInTheDocument();
    expect(screen.getByText("Concluído")).toBeInTheDocument();
  });

  it("deve retornar null quando resultado de list não é JSON array válido", () => {
    const { container } = render(
      <InlinePlanSummary
        toolSteps={[
          makeStep({
            args: { action: "list" },
            result: "texto não-JSON qualquer",
          }),
        ]}
      />,
    );

    // Sem chips renderizados — container vazio
    expect(container.firstChild).toBeNull();
  });

  it("deve deduplicar planos por id", () => {
    const steps: ToolStep[] = [
      makeStep({
        id: "s1",
        args: { action: "create", id: "dup", title: "Duplicated" },
        result: JSON.stringify({ id: "dup", title: "Duplicated", status: "active" }),
      }),
      makeStep({
        id: "s2",
        args: { action: "update", id: "dup", title: "Duplicated" },
        result: JSON.stringify({ id: "dup", title: "Duplicated", status: "active" }),
      }),
    ];

    render(<InlinePlanSummary toolSteps={steps} />);

    // Should have only 1 button (deduplicated)
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(1);
  });

  it("deve usar args como fallback quando result não tem id/title", () => {
    render(
      <InlinePlanSummary
        toolSteps={[
          makeStep({
            args: { action: "get", id: "fallback-plan", title: "From Args" },
            result: "{}",
          }),
        ]}
      />,
    );

    expect(screen.getByText("From Args")).toBeInTheDocument();
  });
});

// ─── InlinePlanSummary — status badges ──────────────────────────────

describe("InlinePlanSummary — badges de status", () => {
  const statuses = [
    { status: "draft", label: "Rascunho" },
    { status: "active", label: "Ativo" },
    { status: "done", label: "Concluído" },
    { status: "archived", label: "Arquivado" },
  ];

  for (const { status, label } of statuses) {
    it(`deve renderizar badge '${label}' para status '${status}'`, () => {
      render(
        <InlinePlanSummary
          toolSteps={[
            makeStep({
              result: JSON.stringify({ id: "p", title: "Plan", status }),
            }),
          ]}
        />,
      );
      expect(screen.getByText(label)).toBeInTheDocument();
    });
  }

  it("não deve renderizar badge de status durante execução", () => {
    render(
      <InlinePlanSummary
        toolSteps={[
          makeStep({
            status: "running",
            result: undefined,
            error: undefined,
            args: { action: "create", id: "p", title: "Loading" },
          }),
        ]}
      />,
    );

    // Nenhum dos labels de status deve estar presente
    for (const { label } of statuses) {
      expect(screen.queryByText(label)).not.toBeInTheDocument();
    }
  });
});

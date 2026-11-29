import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import type { ToolStep } from "@shadow/shared";

// ─── Mocks ──────────────────────────────────────────────────────────

const mockOpenPlan = vi.fn();
const mockSetSidebarTab = vi.fn();
const mockToggleSidebar = vi.fn();

vi.mock("@/store/plansStore", () => ({
  usePlansStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({ openPlan: mockOpenPlan }),
}));

vi.mock("@/store/chatStore", () => ({
  useChatStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      setSidebarTab: mockSetSidebarTab,
      sidebarOpen: false,
      toggleSidebar: mockToggleSidebar,
    }),
}));

vi.mock("@/components/MarkdownLazy", () => ({
  MarkdownLazy: ({ content }: { content: string }) => (
    <div data-testid="markdown">{content.slice(0, 100)}</div>
  ),
}));

vi.mock("../tool-details/GenericStepContent", () => ({
  GenericStepContent: ({ step }: { step: ToolStep }) => (
    <div data-testid="generic-step">{step.toolName}</div>
  ),
}));

import { PlanStepContent } from "../tool-details/PlanStepContent";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

// ─── Helpers ────────────────────────────────────────────────────────

function makeStep(overrides: Partial<ToolStep> = {}): ToolStep {
  return {
    id: "step-1",
    toolName: "plans",
    status: "completed",
    startedAt: new Date().toISOString(),
    args: { action: "create" },
    ...overrides,
  };
}

function makePlanResult(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    id: "my-plan",
    title: "Test Plan",
    status: "active",
    tags: ["feat", "v2"],
    createdAt: "2025-06-01T10:00:00Z",
    updatedAt: "2025-06-02T15:30:00Z",
    content: "## Tasks\n- [ ] Item 1\n- [x] Item 2",
    ...overrides,
  });
}

// ─── Loading state ──────────────────────────────────────────────────

describe("PlanStepContent — loading state", () => {
  it("deve renderizar spinner durante execução", () => {
    render(
      <PlanStepContent
        step={makeStep({
          status: "running",
          result: undefined,
          args: { action: "create", title: "New Plan" },
        })}
      />,
    );
    expect(screen.getByTestId("icon-circle-dot")).toBeInTheDocument();
  });

  it("deve mostrar título dos args durante execução", () => {
    render(
      <PlanStepContent
        step={makeStep({
          status: "running",
          result: undefined,
          args: { action: "update", title: "My Pending Plan", status: "active" },
        })}
      />,
    );
    expect(screen.getByText("My Pending Plan")).toBeInTheDocument();
    expect(screen.getByText("Ativo")).toBeInTheDocument();
  });

  it("deve mostrar action label durante execução", () => {
    render(
      <PlanStepContent
        step={makeStep({
          status: "running",
          result: undefined,
          args: { action: "create", title: "X" },
        })}
      />,
    );
    expect(screen.getByText("Plano criado")).toBeInTheDocument();
  });

  it("deve renderizar placeholders skeleton para list action em execução", () => {
    const { container } = render(
      <PlanStepContent
        step={makeStep({
          status: "running",
          result: undefined,
          args: { action: "list" },
        })}
      />,
    );
    // 3 skeleton items
    const skeletons = container.querySelectorAll(".animate-pulse");
    expect(skeletons.length).toBeGreaterThanOrEqual(3);
  });

  it("deve mostrar id dos args durante execução quando disponível", () => {
    render(
      <PlanStepContent
        step={makeStep({
          status: "running",
          result: undefined,
          args: { action: "get", id: "plan-abc-123" },
        })}
      />,
    );
    expect(screen.getByText("plan-abc-123")).toBeInTheDocument();
  });
});

// ─── Single plan card ───────────────────────────────────────────────

describe("PlanStepContent — plano único", () => {
  it("deve renderizar título do plano", () => {
    render(
      <PlanStepContent
        step={makeStep({ result: makePlanResult() })}
      />,
    );
    expect(screen.getByText("Test Plan")).toBeInTheDocument();
  });

  it("deve renderizar badge de status", () => {
    render(
      <PlanStepContent
        step={makeStep({ result: makePlanResult({ status: "done" }) })}
      />,
    );
    expect(screen.getByText("Concluído")).toBeInTheDocument();
  });

  it("deve renderizar tags", () => {
    render(
      <PlanStepContent
        step={makeStep({ result: makePlanResult() })}
      />,
    );
    expect(screen.getByText("feat")).toBeInTheDocument();
    expect(screen.getByText("v2")).toBeInTheDocument();
    expect(screen.getByTestId("icon-tag")).toBeInTheDocument();
  });

  it("deve renderizar id discreto", () => {
    render(
      <PlanStepContent
        step={makeStep({ result: makePlanResult() })}
      />,
    );
    expect(screen.getByText("my-plan")).toBeInTheDocument();
  });

  it("deve renderizar botão 'Ver no painel'", () => {
    render(
      <PlanStepContent
        step={makeStep({ result: makePlanResult() })}
      />,
    );
    expect(screen.getByText("Ver no painel")).toBeInTheDocument();
  });

  it("deve abrir plano ao clicar 'Ver no painel'", () => {
    render(
      <PlanStepContent
        step={makeStep({ result: makePlanResult() })}
      />,
    );
    fireEvent.click(screen.getByText("Ver no painel"));

    expect(mockSetSidebarTab).toHaveBeenCalledWith("plans");
    expect(mockOpenPlan).toHaveBeenCalledWith("my-plan");
  });

  it("deve renderizar action label no header", () => {
    render(
      <PlanStepContent
        step={makeStep({
          args: { action: "update" },
          result: makePlanResult(),
        })}
      />,
    );
    expect(screen.getByText("Plano atualizado")).toBeInTheDocument();
  });

  it("deve renderizar datas formatadas em pt-BR", () => {
    render(
      <PlanStepContent
        step={makeStep({ result: makePlanResult() })}
      />,
    );
    // Should contain date icons
    expect(screen.getByTestId("icon-calendar")).toBeInTheDocument();
    expect(screen.getByTestId("icon-clock")).toBeInTheDocument();
  });

  it("não deve renderizar data de atualização quando igual à criação", () => {
    render(
      <PlanStepContent
        step={makeStep({
          result: makePlanResult({
            createdAt: "2025-06-01T10:00:00Z",
            updatedAt: "2025-06-01T10:00:00Z",
          }),
        })}
      />,
    );
    // Should have Calendar but NOT Clock (same dates)
    expect(screen.getByTestId("icon-calendar")).toBeInTheDocument();
    expect(screen.queryByTestId("icon-clock")).not.toBeInTheDocument();
  });
});

// ─── Collapsible content ────────────────────────────────────────────

describe("PlanStepContent — conteúdo colapsável", () => {
  it("deve ter botão 'Conteúdo' para expandir markdown", () => {
    render(
      <PlanStepContent
        step={makeStep({ result: makePlanResult() })}
      />,
    );
    expect(screen.getByText("Conteúdo")).toBeInTheDocument();
  });

  it("deve expandir conteúdo ao clicar no botão", () => {
    render(
      <PlanStepContent
        step={makeStep({ result: makePlanResult() })}
      />,
    );

    // Initially, markdown should not be visible (collapsed via CSS)
    const contentWrapper = document.querySelector("[data-open]");
    expect(contentWrapper).toHaveAttribute("data-open", "false");

    // Click to expand
    fireEvent.click(screen.getByText("Conteúdo"));

    const updatedWrapper = document.querySelector("[data-open]");
    expect(updatedWrapper).toHaveAttribute("data-open", "true");
  });
});

// ─── List action ────────────────────────────────────────────────────

describe("PlanStepContent — list action", () => {
  it("deve renderizar lista de planos para action list", () => {
    const listResult = JSON.stringify([
      { id: "p1", title: "First Plan", status: "active" },
      { id: "p2", title: "Second Plan", status: "done" },
    ]);

    render(
      <PlanStepContent
        step={makeStep({
          args: { action: "list" },
          result: listResult,
        })}
      />,
    );

    expect(screen.getByText("First Plan")).toBeInTheDocument();
    expect(screen.getByText("Second Plan")).toBeInTheDocument();
    expect(screen.getByText("Ativo")).toBeInTheDocument();
    expect(screen.getByText("Concluído")).toBeInTheDocument();
  });

  it("deve abrir plano ao clicar item da lista", () => {
    const listResult = JSON.stringify([
      { id: "p-click", title: "Click Me", status: "draft" },
    ]);

    render(
      <PlanStepContent
        step={makeStep({
          args: { action: "list" },
          result: listResult,
        })}
      />,
    );

    fireEvent.click(screen.getByText("Click Me"));
    expect(mockOpenPlan).toHaveBeenCalledWith("p-click");
  });

  it("deve exibir resultado cru quando line-by-line JSON não é parseável como array", () => {
    // PlanStepContent's list parser requires JSON.parse to succeed first (parsed must be truthy)
    // Two concatenated JSON objects fail JSON.parse entirely → falls back to raw
    const lineResult = '{"id":"lp1","title":"Line Plan","status":"draft"}\n{"id":"lp2","title":"Line Plan 2","status":"active"}';

    render(
      <PlanStepContent
        step={makeStep({
          args: { action: "list" },
          result: lineResult,
        })}
      />,
    );

    // Falls back to raw <pre> display since JSON.parse fails on multiline
    expect(screen.getByText(/Line Plan/)).toBeInTheDocument();
  });
});

// ─── Fallback and error ─────────────────────────────────────────────

describe("PlanStepContent — fallback e erro", () => {
  it("deve renderizar GenericStepContent quando sem result e sem erro", () => {
    render(
      <PlanStepContent
        step={makeStep({
          status: "completed",
          result: undefined,
          error: undefined,
        })}
      />,
    );
    expect(screen.getByTestId("generic-step")).toBeInTheDocument();
  });

  it("deve renderizar resultado cru quando não é JSON de plano", () => {
    render(
      <PlanStepContent
        step={makeStep({
          result: "some random output that is not JSON",
        })}
      />,
    );
    expect(screen.getByText(/some random output/)).toBeInTheDocument();
  });

  it("deve truncar resultado cru em 2000 caracteres", () => {
    const longResult = "x".repeat(3000);
    render(
      <PlanStepContent
        step={makeStep({ result: longResult })}
      />,
    );
    expect(screen.getByText(/truncado/)).toBeInTheDocument();
  });

  it("deve renderizar bloco de erro quando step tem error", () => {
    render(
      <PlanStepContent
        step={makeStep({
          status: "error",
          result: JSON.stringify({ id: "err-plan", title: "Error Plan", status: "draft" }),
          error: "Plan not found: unknown-id",
        })}
      />,
    );
    expect(screen.getByText("Erro:")).toBeInTheDocument();
    expect(screen.getByText("Plan not found: unknown-id")).toBeInTheDocument();
  });
});

// ─── Status badges ──────────────────────────────────────────────────

describe("PlanStepContent — badges de status", () => {
  const statuses = [
    { status: "draft", label: "Rascunho" },
    { status: "active", label: "Ativo" },
    { status: "done", label: "Concluído" },
    { status: "archived", label: "Arquivado" },
  ];

  for (const { status, label } of statuses) {
    it(`deve renderizar badge '${label}' para status '${status}'`, () => {
      render(
        <PlanStepContent
          step={makeStep({
            result: makePlanResult({ status }),
          })}
        />,
      );
      expect(screen.getByText(label)).toBeInTheDocument();
    });
  }
});

/** @vitest-environment happy-dom */
/**
 * Testes de renderização do PlanOverlay — overlay que mostra um plano aberto.
 *
 * Cenários cobertos:
 * - Renderiza título do plano
 * - Badge de status com cores DS por status (active/draft/done/archived)
 * - Botão Voltar chama onClose
 * - Botão Deletar presente com aria-label
 * - Tags renderizadas (até 4)
 * - Data formatada em pt-BR
 * - Conteúdo markdown renderizado
 * - Esc fecha o overlay
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import type { Plan } from "@shadow/shared";

// ─── Mocks ──────────────────────────────────────────────────────────

const mockDeletePlan = vi.fn();

vi.mock("@/store/plansStore", () => ({
  usePlansStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({ deletePlan: mockDeletePlan }),
}));

vi.mock("@/components/MarkdownLazy", () => ({
  MarkdownLazy: ({ content }: { content: string }) => (
    <div data-testid="markdown">{content.slice(0, 100)}</div>
  ),
}));

vi.mock('@/design-system', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  Button: ({ children, ref: _ref, ...props }: Record<string, unknown>) => (
    <button {...props}>{children as React.ReactNode}</button>
  ),
  IconButton: ({ children, ref: _ref, ...props }: Record<string, unknown>) => (
    <button {...props}>{children as React.ReactNode}</button>
  ),
}));


import { PlanOverlay } from "../PlanOverlay";

function makePlan(overrides: Partial<Plan> = {}): Plan {
  return {
    id: "plan-1",
    title: "Meu Plano de Teste",
    status: "active",
    content: "## Tarefas\n- Item 1\n- Item 2",
    tags: ["feat", "v2"],
    format: "markdown",
    createdAt: "2025-06-01T10:00:00Z",
    updatedAt: "2025-06-02T15:30:00Z",
    ...overrides,
  };
}

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  // happy-dom may not define window.confirm — ensure it exists for spying
  if (!window.confirm) window.confirm = () => false;
});

// ─── Renderização básica ────────────────────────────────────────────

describe("PlanOverlay — renderização básica", () => {
  it("deve renderizar título do plano", () => {
    render(<PlanOverlay plan={makePlan()} onClose={vi.fn()} />);
    expect(screen.getByText("Meu Plano de Teste")).toBeInTheDocument();
  });

  it("deve renderizar botão Voltar", () => {
    render(<PlanOverlay plan={makePlan()} onClose={vi.fn()} />);
    expect(screen.getByText("Voltar")).toBeInTheDocument();
    expect(screen.getByTestId("icon-arrow-left")).toBeInTheDocument();
  });

  it("deve renderizar conteúdo markdown", () => {
    render(<PlanOverlay plan={makePlan()} onClose={vi.fn()} />);
    expect(screen.getByTestId("markdown")).toBeInTheDocument();
    expect(screen.getByTestId("markdown").textContent).toContain("Tarefas");
  });

  it("deve renderizar botão Deletar com aria-label", () => {
    render(<PlanOverlay plan={makePlan()} onClose={vi.fn()} />);
    expect(screen.getByLabelText("Deletar plano")).toBeInTheDocument();
    expect(screen.getByTestId("icon-trash2")).toBeInTheDocument();
  });
});

// ─── Status badges com cores DS ─────────────────────────────────────

describe("PlanOverlay — badges de status", () => {
  const statuses = [
    { status: "active" as const, label: "Ativo", textClass: "text-success", bgClass: "bg-success/20" },
    { status: "draft" as const, label: "Rascunho", textClass: "text-warning", bgClass: "bg-warning/20" },
    { status: "done" as const, label: "Concluído", textClass: "text-info", bgClass: "bg-info/20" },
    { status: "archived" as const, label: "Arquivado", textClass: "text-muted-foreground", bgClass: "bg-muted/30" },
  ];

  for (const { status, label, textClass, bgClass } of statuses) {
    it(`deve renderizar badge '${label}' para status '${status}' com cores corretas`, () => {
      render(<PlanOverlay plan={makePlan({ status })} onClose={vi.fn()} />);
      const badge = screen.getByText(label);
      expect(badge).toBeInTheDocument();
      expect(badge.className).toContain(textClass);
      expect(badge.className).toContain(bgClass);
    });
  }

  it("deve usar estilo draft como fallback para status desconhecido", () => {
    render(<PlanOverlay plan={makePlan({ status: "unknown" as Plan["status"] })} onClose={vi.fn()} />);
    expect(screen.getByText("Rascunho")).toBeInTheDocument();
  });
});

// ─── Tags ───────────────────────────────────────────────────────────

describe("PlanOverlay — tags", () => {
  it("deve renderizar tags do plano", () => {
    render(<PlanOverlay plan={makePlan({ tags: ["alpha", "beta", "gamma"] })} onClose={vi.fn()} />);
    expect(screen.getByText("alpha, beta, gamma")).toBeInTheDocument();
    expect(screen.getByTestId("icon-tag")).toBeInTheDocument();
  });

  it("deve limitar a 4 tags", () => {
    render(<PlanOverlay plan={makePlan({ tags: ["a", "b", "c", "d", "e"] })} onClose={vi.fn()} />);
    expect(screen.getByText("a, b, c, d")).toBeInTheDocument();
  });

  it("NÃO deve renderizar ícone de tag quando array vazio", () => {
    render(<PlanOverlay plan={makePlan({ tags: [] })} onClose={vi.fn()} />);
    expect(screen.queryByTestId("icon-tag")).not.toBeInTheDocument();
  });
});

// ─── Data formatada ─────────────────────────────────────────────────

describe("PlanOverlay — datas", () => {
  it("deve renderizar ícone de calendário", () => {
    render(<PlanOverlay plan={makePlan()} onClose={vi.fn()} />);
    expect(screen.getByTestId("icon-calendar")).toBeInTheDocument();
  });
});

// ─── Interações ─────────────────────────────────────────────────────

describe("PlanOverlay — interações", () => {
  it("deve chamar onClose ao clicar em Voltar", () => {
    const onClose = vi.fn();
    render(<PlanOverlay plan={makePlan()} onClose={onClose} />);
    fireEvent.click(screen.getByText("Voltar"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("deve chamar onClose ao pressionar Esc", () => {
    const onClose = vi.fn();
    render(<PlanOverlay plan={makePlan()} onClose={onClose} />);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("deve chamar deletePlan ao confirmar delete", () => {
    // Mock window.confirm para retornar true
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<PlanOverlay plan={makePlan()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByLabelText("Deletar plano"));
    expect(mockDeletePlan).toHaveBeenCalledWith("plan-1");
  });

  it("NÃO deve chamar deletePlan quando confirm retorna false", () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<PlanOverlay plan={makePlan()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByLabelText("Deletar plano"));
    expect(mockDeletePlan).not.toHaveBeenCalled();
  });
});

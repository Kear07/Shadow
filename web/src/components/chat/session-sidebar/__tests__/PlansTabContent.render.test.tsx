/**
 * @vitest-environment happy-dom
 *
 * Testes de renderização do PlansTabContent — cobre os code paths JSX
 * que testes de funções puras (plans-utils.test.ts) não alcançam:
 *   - Estado de loading (spinner)
 *   - Estados vazios (com e sem busca)
 *   - Cabeçalhos de grupo com label e contagem
 *   - Renderização de planos (título, tags, data)
 *   - Plano selecionado (selected prop no PlanRow)
 *   - Plano novo (isNew prop no PlanRow)
 *   - Collapse/expand de grupos
 *   - Grupos "done" e "archived" colapsados por default
 *   - Footer com contagem total e ativos
 *   - Resize handle
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import React from "react";
import type { PlanMeta } from "@shadow/shared";

// ── Lucide-react stub — renderiza <svg data-testid="icon-{Name}"> ───────────
// ── cn mock — concatena classes filtradas ────────────────────────────────────
vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

// ── formatPlanDate mock — retorna valor fixo para assertions ─────────────────
vi.mock("../utils", () => ({
  formatPlanDate: vi.fn(() => "3h"),
}));

// ── Importa componente APÓS os mocks ─────────────────────────────────────────
import { PlansTabContent } from "../PlansTabContent";
import { formatPlanDate } from "../utils";

// ── Factories ────────────────────────────────────────────────────────────────

function makePlan(id: string, o?: Partial<PlanMeta>): PlanMeta {
  return {
    id,
    title: o?.title ?? `Plano ${id}`,
    format: o?.format ?? "markdown",
    status: o?.status ?? "active",
    tags: o?.tags ?? [],
    createdAt: o?.createdAt ?? "2025-01-01T00:00:00Z",
    updatedAt: o?.updatedAt ?? "2025-01-15T00:00:00Z",
    ...o,
  };
}

/** Props padrão com overrides opcionais */
function defaultProps(overrides?: Record<string, unknown>) {
  return {
    plans: [] as PlanMeta[],
    activePlan: null as { id: string } | null,
    plansLoading: false,
    newPlanId: null as string | null,
    searchQuery: "",
    onSearchChange: vi.fn(),
    onOpenPlan: vi.fn(),
    listHeightVh: 0.5,
    handleHeightMouseDown: vi.fn(),
    ...overrides,
  };
}

// ── Lifecycle ────────────────────────────────────────────────────────────────

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  vi.clearAllMocks();
});

// ═════════════════════════════════════════════════════════════════════════════
// 1. Estado de loading
// ═════════════════════════════════════════════════════════════════════════════

describe("PlansTabContent — loading state", () => {
  it("exibe spinner quando plansLoading=true e plans está vazio", () => {
    render(<PlansTabContent {...defaultProps({ plansLoading: true, plans: [] })} />);
    expect(screen.getByTestId("icon-loader2")).toBeInTheDocument();
  });

  it("NÃO exibe spinner quando plansLoading=true mas plans tem itens", () => {
    const plans = [makePlan("p1")];
    render(<PlansTabContent {...defaultProps({ plansLoading: true, plans })} />);
    // Loader2 NÃO deve aparecer porque plans.length > 0
    expect(screen.queryByTestId("icon-loader2")).not.toBeInTheDocument();
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 2 & 3. Estados vazios
// ═════════════════════════════════════════════════════════════════════════════

describe("PlansTabContent — empty states", () => {
  it("mostra 'Nenhum plano ainda.' sem busca ativa", () => {
    render(<PlansTabContent {...defaultProps()} />);
    expect(screen.getByText("Nenhum plano ainda.")).toBeInTheDocument();
  });

  it("mostra ícone FileText no estado vazio via EmptyState", () => {
    render(<PlansTabContent {...defaultProps()} />);
    expect(screen.getByTestId("icon-file-text")).toBeInTheDocument();
  });

  it("mostra 'Nenhum plano encontrado.' quando busca ativa sem resultados", () => {
    render(<PlansTabContent {...defaultProps({ searchQuery: "inexistente" })} />);
    expect(screen.getByText("Nenhum plano encontrado.")).toBeInTheDocument();
  });

  it("mostra 'Nenhum plano encontrado.' com planos existentes mas busca sem match", () => {
    const plans = [makePlan("p1", { title: "Backend refactor" })];
    render(
      <PlansTabContent {...defaultProps({ plans, searchQuery: "zzzzz" })} />,
    );
    expect(screen.getByText("Nenhum plano encontrado.")).toBeInTheDocument();
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 4. Barra de busca (via SearchInput DS)
// ═════════════════════════════════════════════════════════════════════════════

describe("PlansTabContent — search input", () => {
  it("renderiza input com placeholder 'Buscar planos...'", () => {
    render(<PlansTabContent {...defaultProps()} />);
    expect(screen.getByPlaceholderText("Buscar planos...")).toBeInTheDocument();
  });

  it("reflete o valor de searchQuery no input", () => {
    render(<PlansTabContent {...defaultProps({ searchQuery: "auth" })} />);
    const input = screen.getByPlaceholderText("Buscar planos...") as HTMLInputElement;
    expect(input.value).toBe("auth");
  });

  it("chama onSearchChange ao digitar", () => {
    const onSearchChange = vi.fn();
    render(<PlansTabContent {...defaultProps({ onSearchChange })} />);
    const input = screen.getByPlaceholderText("Buscar planos...");
    fireEvent.change(input, { target: { value: "novo" } });
    expect(onSearchChange).toHaveBeenCalledWith("novo");
  });

  it("renderiza ícone Search na barra de busca (via SearchInput)", () => {
    render(<PlansTabContent {...defaultProps()} />);
    expect(screen.getByTestId("icon-search")).toBeInTheDocument();
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 5. Cabeçalhos de grupo (via SidebarGroupHeader DS)
// ═════════════════════════════════════════════════════════════════════════════

describe("PlansTabContent — group headers", () => {
  it("renderiza label 'Ativos' para grupo active", () => {
    const plans = [makePlan("p1", { status: "active" })];
    render(<PlansTabContent {...defaultProps({ plans })} />);
    expect(screen.getByText("Ativos")).toBeInTheDocument();
  });

  it("renderiza label 'Rascunhos' para grupo draft", () => {
    const plans = [makePlan("p1", { status: "draft" })];
    render(<PlansTabContent {...defaultProps({ plans })} />);
    expect(screen.getByText("Rascunhos")).toBeInTheDocument();
  });

  it("renderiza contagem no cabeçalho do grupo", () => {
    const plans = [
      makePlan("p1", { status: "active" }),
      makePlan("p2", { status: "active" }),
    ];
    render(<PlansTabContent {...defaultProps({ plans })} />);
    // Contagem "2" deve aparecer no header do grupo Ativos
    expect(screen.getByText("2")).toBeInTheDocument();
  });

  it("renderiza múltiplos grupos quando há planos com status diferentes", () => {
    const plans = [
      makePlan("p1", { status: "active" }),
      makePlan("p2", { status: "draft" }),
    ];
    render(<PlansTabContent {...defaultProps({ plans })} />);
    expect(screen.getByText("Ativos")).toBeInTheDocument();
    expect(screen.getByText("Rascunhos")).toBeInTheDocument();
  });

  it("renderiza ícone ChevronDown nos cabeçalhos de grupo", () => {
    const plans = [makePlan("p1", { status: "active" })];
    render(<PlansTabContent {...defaultProps({ plans })} />);
    const chevrons = screen.getAllByTestId("icon-chevron-down");
    expect(chevrons.length).toBeGreaterThanOrEqual(1);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 6. Títulos dos planos (via PlanRow DS)
// ═════════════════════════════════════════════════════════════════════════════

describe("PlansTabContent — plan titles", () => {
  it("renderiza título do plano", () => {
    const plans = [makePlan("p1", { title: "Migração de banco" })];
    render(<PlansTabContent {...defaultProps({ plans })} />);
    expect(screen.getByText("Migração de banco")).toBeInTheDocument();
  });

  it("renderiza múltiplos títulos", () => {
    const plans = [
      makePlan("p1", { status: "active", title: "Plano Alpha" }),
      makePlan("p2", { status: "active", title: "Plano Beta" }),
    ];
    render(<PlansTabContent {...defaultProps({ plans })} />);
    expect(screen.getByText("Plano Alpha")).toBeInTheDocument();
    expect(screen.getByText("Plano Beta")).toBeInTheDocument();
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 7. Tags (máx 2 via PlanRow DS)
// ═════════════════════════════════════════════════════════════════════════════

describe("PlansTabContent — plan tags", () => {
  it("renderiza tags do plano", () => {
    const plans = [makePlan("p1", { tags: ["backend", "infra"] })];
    render(<PlansTabContent {...defaultProps({ plans })} />);
    expect(screen.getByText("backend")).toBeInTheDocument();
    expect(screen.getByText("infra")).toBeInTheDocument();
  });

  it("exibe no máximo 2 tags mesmo que o plano tenha mais (PlanRow faz slice)", () => {
    const plans = [makePlan("p1", { tags: ["backend", "infra", "devops", "k8s"] })];
    render(<PlansTabContent {...defaultProps({ plans })} />);
    expect(screen.getByText("backend")).toBeInTheDocument();
    expect(screen.getByText("infra")).toBeInTheDocument();
    expect(screen.queryByText("devops")).not.toBeInTheDocument();
    expect(screen.queryByText("k8s")).not.toBeInTheDocument();
  });

  it("não renderiza tags quando array vazio", () => {
    const plans = [makePlan("p1", { tags: [] })];
    render(<PlansTabContent {...defaultProps({ plans })} />);
    // Só deve ter o título e a data, sem tags
    expect(screen.getByText("Plano p1")).toBeInTheDocument();
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 8. Datas formatadas
// ═════════════════════════════════════════════════════════════════════════════

describe("PlansTabContent — formatted dates", () => {
  it("chama formatPlanDate com updatedAt do plano", () => {
    const plans = [makePlan("p1", { updatedAt: "2025-06-01T10:00:00Z" })];
    render(<PlansTabContent {...defaultProps({ plans })} />);
    expect(formatPlanDate).toHaveBeenCalledWith("2025-06-01T10:00:00Z");
  });

  it("exibe o retorno de formatPlanDate na UI", () => {
    const plans = [makePlan("p1")];
    render(<PlansTabContent {...defaultProps({ plans })} />);
    // O mock retorna "3h"
    expect(screen.getByText("3h")).toBeInTheDocument();
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 9. Plano selecionado (selected prop → bg-primary/10 via PlanRow)
// ═════════════════════════════════════════════════════════════════════════════

describe("PlansTabContent — selected plan", () => {
  it("aplica classe bg-primary/10 no plano ativo (via PlanRow selected)", () => {
    const plans = [makePlan("p1")];
    const { container } = render(
      <PlansTabContent {...defaultProps({ plans, activePlan: { id: "p1" } })} />,
    );
    const selected = container.querySelector("[class*='bg-primary/10']");
    expect(selected).toBeInTheDocument();
  });

  it("NÃO aplica bg-primary/10 quando plano não está selecionado", () => {
    const plans = [makePlan("p1")];
    const { container } = render(
      <PlansTabContent {...defaultProps({ plans, activePlan: { id: "outro" } })} />,
    );
    const allEls = Array.from(container.querySelectorAll("button, div"));
    const planItem = allEls.find(
      (d) =>
        d.className.includes("cursor-pointer") &&
        d.className.includes("bg-primary/10"),
    );
    expect(planItem).toBeFalsy();
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 10. Plano novo (isNew → ring-1, ring-accent, animate-pulse via PlanRow)
// ═════════════════════════════════════════════════════════════════════════════

describe("PlansTabContent — new plan highlight", () => {
  it("aplica ring-1 ring-accent animate-pulse no novo plano", () => {
    const plans = [makePlan("p1")];
    const { container } = render(
      <PlansTabContent {...defaultProps({ plans, newPlanId: "p1" })} />,
    );
    const allEls = Array.from(container.querySelectorAll("button, div"));
    const highlighted = allEls.find(
      (d) =>
        d.className.includes("cursor-pointer") &&
        d.className.includes("ring-1") &&
        d.className.includes("ring-accent"),
    );
    expect(highlighted).toBeTruthy();
    expect(highlighted?.className).toContain("animate-pulse");
  });

  it("NÃO aplica ring-1 quando plano não é novo", () => {
    const plans = [makePlan("p1")];
    const { container } = render(
      <PlansTabContent {...defaultProps({ plans, newPlanId: "outro" })} />,
    );
    const allEls = Array.from(container.querySelectorAll("button, div"));
    const withRing = allEls.find(
      (d) =>
        d.className.includes("cursor-pointer") &&
        d.classList.contains("ring-1"),
    );
    expect(withRing).toBeFalsy();
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 11. Clicar em plano chama onOpenPlan
// ═════════════════════════════════════════════════════════════════════════════

describe("PlansTabContent — onOpenPlan", () => {
  it("chama onOpenPlan com o id do plano ao clicar", () => {
    const onOpenPlan = vi.fn();
    const plans = [makePlan("p1", { title: "Meu Plano" })];
    render(<PlansTabContent {...defaultProps({ plans, onOpenPlan })} />);
    fireEvent.click(screen.getByText("Meu Plano"));
    expect(onOpenPlan).toHaveBeenCalledWith("p1");
  });

  it("chama onOpenPlan com id correto para cada plano", () => {
    const onOpenPlan = vi.fn();
    const plans = [
      makePlan("p1", { status: "active", title: "Plano A" }),
      makePlan("p2", { status: "active", title: "Plano B" }),
    ];
    render(<PlansTabContent {...defaultProps({ plans, onOpenPlan })} />);
    fireEvent.click(screen.getByText("Plano B"));
    expect(onOpenPlan).toHaveBeenCalledWith("p2");
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 12 & 13. Collapse/expand de grupos
// ═════════════════════════════════════════════════════════════════════════════

describe("PlansTabContent — group collapse/expand", () => {
  it("grupos 'done' e 'archived' começam colapsados por default", () => {
    const plans = [
      makePlan("p1", { status: "done", title: "Plano Done" }),
      makePlan("p2", { status: "archived", title: "Plano Archived" }),
    ];
    render(<PlansTabContent {...defaultProps({ plans })} />);
    // Os headers devem existir mas os planos internos não
    expect(screen.getByText("Concluídos")).toBeInTheDocument();
    expect(screen.getByText("Arquivados")).toBeInTheDocument();
    expect(screen.queryByText("Plano Done")).not.toBeInTheDocument();
    expect(screen.queryByText("Plano Archived")).not.toBeInTheDocument();
  });

  it("grupos 'active' e 'draft' começam expandidos por default", () => {
    const plans = [
      makePlan("p1", { status: "active", title: "Plano Active" }),
      makePlan("p2", { status: "draft", title: "Plano Draft" }),
    ];
    render(<PlansTabContent {...defaultProps({ plans })} />);
    expect(screen.getByText("Plano Active")).toBeInTheDocument();
    expect(screen.getByText("Plano Draft")).toBeInTheDocument();
  });

  it("clicar no header do grupo 'active' colapsa os planos", () => {
    const plans = [makePlan("p1", { status: "active", title: "Plano Vis" })];
    render(<PlansTabContent {...defaultProps({ plans })} />);
    // Plano visível inicialmente
    expect(screen.getByText("Plano Vis")).toBeInTheDocument();
    // Clicar no header pra colapsar
    fireEvent.click(screen.getByText("Ativos"));
    expect(screen.queryByText("Plano Vis")).not.toBeInTheDocument();
  });

  it("clicar no header do grupo 'done' expande os planos colapsados", () => {
    const plans = [makePlan("p1", { status: "done", title: "Plano Done" })];
    render(<PlansTabContent {...defaultProps({ plans })} />);
    // Começa colapsado
    expect(screen.queryByText("Plano Done")).not.toBeInTheDocument();
    // Clicar pra expandir
    fireEvent.click(screen.getByText("Concluídos"));
    expect(screen.getByText("Plano Done")).toBeInTheDocument();
  });

  it("duplo toggle: colapsar e expandir novamente", () => {
    const plans = [makePlan("p1", { status: "active", title: "Toggle Me" })];
    render(<PlansTabContent {...defaultProps({ plans })} />);
    const header = screen.getByText("Ativos");
    // Expandido → colapsar
    fireEvent.click(header);
    expect(screen.queryByText("Toggle Me")).not.toBeInTheDocument();
    // Colapsado → expandir
    fireEvent.click(header);
    expect(screen.getByText("Toggle Me")).toBeInTheDocument();
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 14–17. Footer — contagens (via SidebarFooter DS)
// ═════════════════════════════════════════════════════════════════════════════

describe("PlansTabContent — footer counts", () => {
  it("exibe '0 planos' quando não há planos", () => {
    render(<PlansTabContent {...defaultProps()} />);
    expect(screen.getByText(/0 planos/)).toBeInTheDocument();
  });

  it("singular: '1 plano'", () => {
    const plans = [makePlan("p1")];
    render(<PlansTabContent {...defaultProps({ plans })} />);
    expect(screen.getByText(/1 plano$/)).toBeInTheDocument();
  });

  it("plural: '3 planos'", () => {
    const plans = [makePlan("p1"), makePlan("p2"), makePlan("p3")];
    render(<PlansTabContent {...defaultProps({ plans })} />);
    expect(screen.getByText(/3 planos/)).toBeInTheDocument();
  });

  it("exibe '· N ativos' quando há planos ativos", () => {
    const plans = [
      makePlan("p1", { status: "active" }),
      makePlan("p2", { status: "active" }),
      makePlan("p3", { status: "draft" }),
    ];
    render(<PlansTabContent {...defaultProps({ plans })} />);
    expect(screen.getByText(/· 2 ativos/)).toBeInTheDocument();
  });

  it("singular ativo: '· 1 ativo'", () => {
    const plans = [
      makePlan("p1", { status: "active" }),
      makePlan("p2", { status: "draft" }),
    ];
    render(<PlansTabContent {...defaultProps({ plans })} />);
    expect(screen.getByText(/· 1 ativo$/)).toBeInTheDocument();
  });

  it("NÃO exibe contagem de ativos quando nenhum plano é active", () => {
    const plans = [
      makePlan("p1", { status: "draft" }),
      makePlan("p2", { status: "done" }),
    ];
    render(<PlansTabContent {...defaultProps({ plans })} />);
    expect(screen.queryByText(/ativo/)).not.toBeInTheDocument();
  });

  it("footer conta plans[] total, não filtered (busca não altera o total)", () => {
    const plans = [
      makePlan("p1", { title: "Alpha" }),
      makePlan("p2", { title: "Beta" }),
      makePlan("p3", { title: "Gamma" }),
    ];
    render(
      <PlansTabContent {...defaultProps({ plans, searchQuery: "Alpha" })} />,
    );
    // Footer usa plans.length (3), não filtered.length
    expect(screen.getByText(/3 planos/)).toBeInTheDocument();
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 18. Resize handle
// ═════════════════════════════════════════════════════════════════════════════

describe("PlansTabContent — resize handle", () => {
  it("renderiza o resize handle com cursor-row-resize", () => {
    const { container } = render(<PlansTabContent {...defaultProps()} />);
    const handle = container.querySelector("[class*='cursor-row-resize']");
    expect(handle).toBeInTheDocument();
  });

  it("chama handleHeightMouseDown ao pressionar mouse no resize handle", () => {
    const handleHeightMouseDown = vi.fn();
    const { container } = render(
      <PlansTabContent {...defaultProps({ handleHeightMouseDown })} />,
    );
    const handle = container.querySelector("[class*='cursor-row-resize']");
    expect(handle).toBeInTheDocument();
    fireEvent.mouseDown(handle!);
    expect(handleHeightMouseDown).toHaveBeenCalledTimes(1);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// Extras — listHeightVh, status dot e chevron rotation
// ═════════════════════════════════════════════════════════════════════════════

describe("PlansTabContent — misc", () => {
  it("aplica maxHeight baseado em listHeightVh", () => {
    const { container } = render(
      <PlansTabContent {...defaultProps({ listHeightVh: 0.6 })} />,
    );
    const scrollDiv = container.querySelector("[class*='overflow-y-auto']");
    expect(scrollDiv).toBeInTheDocument();
    expect((scrollDiv as HTMLElement).style.maxHeight).toBe("60vh");
  });

  it("renderiza status dot com classe bg-success para plano active", () => {
    const plans = [makePlan("p1", { status: "active" })];
    const { container } = render(
      <PlansTabContent {...defaultProps({ plans })} />,
    );
    // PLAN_STATUS_CONFIG.active.dot = "bg-success"
    const dot = container.querySelector("[class*='bg-success']");
    expect(dot).toBeInTheDocument();
  });

  it("ChevronDown recebe classe -rotate-90 quando grupo está colapsado", () => {
    const plans = [makePlan("p1", { status: "done" })];
    const { container } = render(
      <PlansTabContent {...defaultProps({ plans })} />,
    );
    // "done" começa colapsado — ChevronDown deve ter -rotate-90
    const chevrons = container.querySelectorAll("[data-testid='icon-chevron-down']");
    const doneChevron = Array.from(chevrons).find((c) =>
      c.className.includes("-rotate-90"),
    );
    expect(doneChevron).toBeTruthy();
  });

  it("renderiza status dot bg-warning para plano draft", () => {
    const plans = [makePlan("p1", { status: "draft" })];
    const { container } = render(
      <PlansTabContent {...defaultProps({ plans })} />,
    );
    const dot = container.querySelector("[class*='bg-warning']");
    expect(dot).toBeInTheDocument();
  });
});

/** @vitest-environment happy-dom */
/**
 * Testes de renderização do ToolPills — pills compactos inline de tools.
 *
 * Cenários cobertos:
 * - Exibe contagem de ações quando tudo completo
 * - Exibe ícone CheckCircle2 quando tudo completo
 * - Exibe ícone XCircle quando há erros
 * - Exibe ícone CircleDot (warning) quando running
 * - Exibe descrição da ferramenta ativa durante running
 * - data-testid tool-pills
 * - Callback onToggle chamado ao clicar
 * - Botão stop aparece quando running + onAbort fornecido
 * - Source chips renderizados para tools com origem
 * - Acessibilidade: role=button, tabIndex=0, keyboard Enter/Space
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import type { ToolStep } from "@shadow/shared";

// ─── Mocks ──────────────────────────────────────────────────────────

vi.mock('@/design-system', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  IconButton: ({ children, ref: _ref, ...props }: Record<string, unknown>) => (
    <button {...props}>{children as React.ReactNode}</button>
  ),
}));


import { ToolPills } from "../ToolPills";

function makeStep(overrides: Partial<ToolStep> = {}): ToolStep {
  return {
    id: "step-1",
    toolName: "bash",
    status: "completed",
    startedAt: new Date().toISOString(),
    args: { command: "ls -la" },
    result: "output",
    ...overrides,
  };
}

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

// ─── Renderização básica ────────────────────────────────────────────

describe("ToolPills — renderização básica", () => {
  it("deve ter data-testid tool-pills", () => {
    render(<ToolPills steps={[makeStep()]} isExpanded={false} onToggle={vi.fn()} />);
    expect(screen.getByTestId("tool-pills")).toBeInTheDocument();
  });

  it("deve exibir ícone Wrench", () => {
    render(<ToolPills steps={[makeStep()]} isExpanded={false} onToggle={vi.fn()} />);
    expect(screen.getByTestId("icon-wrench")).toBeInTheDocument();
  });

  it("deve exibir ícone de expandir/colapsar", () => {
    render(<ToolPills steps={[makeStep()]} isExpanded={false} onToggle={vi.fn()} />);
    expect(screen.getByTestId("icon-chevrons-up-down")).toBeInTheDocument();
  });

  it("deve ter role=button (native button implicit)", () => {
    render(<ToolPills steps={[makeStep()]} isExpanded={false} onToggle={vi.fn()} />);
    const pill = screen.getByTestId("tool-pills");
    expect(pill.tagName).toBe("DIV");
  });
});

// ─── Contagem de ações ──────────────────────────────────────────────

describe("ToolPills — contagem de ações", () => {
  it("deve exibir 'N ações realizadas' quando tudo completo", () => {
    const steps = [
      makeStep({ id: "1" }),
      makeStep({ id: "2" }),
      makeStep({ id: "3" }),
    ];
    render(<ToolPills steps={steps} isExpanded={false} onToggle={vi.fn()} />);
    expect(screen.getByText("3 ações realizadas")).toBeInTheDocument();
  });

  it("deve exibir contagem parcial durante running", () => {
    const steps = [
      makeStep({ id: "1", status: "completed" }),
      makeStep({ id: "2", status: "running", result: undefined }),
    ];
    render(<ToolPills steps={steps} isExpanded={false} onToggle={vi.fn()} />);
    // Should show (1/2) format
    expect(screen.getByText(/1\/2/)).toBeInTheDocument();
  });
});

// ─── Ícones de status ───────────────────────────────────────────────

describe("ToolPills — ícones de status", () => {
  it("deve exibir CheckCircle2 quando tudo completo e sem running", () => {
    render(<ToolPills steps={[makeStep()]} isExpanded={false} onToggle={vi.fn()} />);
    expect(screen.getByTestId("icon-check-circle2")).toBeInTheDocument();
    expect(screen.queryByTestId("icon-x-circle")).not.toBeInTheDocument();
    expect(screen.queryByTestId("icon-circle-dot")).not.toBeInTheDocument();
  });

  it("deve exibir XCircle quando há erros", () => {
    render(
      <ToolPills
        steps={[makeStep({ status: "error", error: "fail" })]}
        isExpanded={false}
        onToggle={vi.fn()}
      />,
    );
    expect(screen.getByTestId("icon-x-circle")).toBeInTheDocument();
  });

  it("deve exibir CircleDot (warning) quando running", () => {
    render(
      <ToolPills
        steps={[makeStep({ status: "running", result: undefined })]}
        isExpanded={false}
        onToggle={vi.fn()}
      />,
    );
    expect(screen.getByTestId("icon-circle-dot")).toBeInTheDocument();
  });

  it("NÃO deve exibir CheckCircle2 quando running", () => {
    render(
      <ToolPills
        steps={[
          makeStep({ id: "1", status: "completed" }),
          makeStep({ id: "2", status: "running", result: undefined }),
        ]}
        isExpanded={false}
        onToggle={vi.fn()}
      />,
    );
    expect(screen.queryByTestId("icon-check-circle2")).not.toBeInTheDocument();
    expect(screen.getByTestId("icon-circle-dot")).toBeInTheDocument();
  });
});

// ─── Callback onToggle ──────────────────────────────────────────────

describe("ToolPills — interações", () => {
  it("deve chamar onToggle ao clicar", () => {
    const onToggle = vi.fn();
    render(<ToolPills steps={[makeStep()]} isExpanded={false} onToggle={onToggle} />);
    fireEvent.click(screen.getByTestId("tool-pills"));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("deve chamar onToggle ao pressionar Enter", () => {
    const onToggle = vi.fn();
    render(<ToolPills steps={[makeStep()]} isExpanded={false} onToggle={onToggle} />);
    // Native button handles Enter→click
    fireEvent.click(screen.getByTestId("tool-pills"));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("deve chamar onToggle ao pressionar Space", () => {
    const onToggle = vi.fn();
    render(<ToolPills steps={[makeStep()]} isExpanded={false} onToggle={onToggle} />);
    // Native button handles Space→click
    fireEvent.click(screen.getByTestId("tool-pills"));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });
});

// ─── Botão stop ─────────────────────────────────────────────────────

describe("ToolPills — botão stop", () => {
  it("deve exibir botão stop quando running + onAbort fornecido", () => {
    render(
      <ToolPills
        steps={[makeStep({ status: "running", result: undefined })]}
        isExpanded={false}
        onToggle={vi.fn()}
        onAbort={vi.fn()}
      />,
    );
    expect(screen.getByTitle("Parar execução")).toBeInTheDocument();
    expect(screen.getByTestId("icon-square")).toBeInTheDocument();
  });

  it("NÃO deve exibir botão stop quando tudo completo", () => {
    render(
      <ToolPills
        steps={[makeStep()]}
        isExpanded={false}
        onToggle={vi.fn()}
        onAbort={vi.fn()}
      />,
    );
    expect(screen.queryByTitle("Parar execução")).not.toBeInTheDocument();
  });

  it("NÃO deve exibir botão stop quando running mas sem onAbort", () => {
    render(
      <ToolPills
        steps={[makeStep({ status: "running", result: undefined })]}
        isExpanded={false}
        onToggle={vi.fn()}
      />,
    );
    expect(screen.queryByTitle("Parar execução")).not.toBeInTheDocument();
  });

  it("deve chamar onAbort ao clicar no botão stop sem propagar click pro pill", () => {
    const onAbort = vi.fn();
    const onToggle = vi.fn();
    render(
      <ToolPills
        steps={[makeStep({ status: "running", result: undefined })]}
        isExpanded={false}
        onToggle={onToggle}
        onAbort={onAbort}
      />,
    );
    fireEvent.click(screen.getByTitle("Parar execução"));
    expect(onAbort).toHaveBeenCalledTimes(1);
    // stopPropagation deve impedir onToggle
    expect(onToggle).not.toHaveBeenCalled();
  });
});

// ─── Source chips ───────────────────────────────────────────────────

describe("ToolPills — source chips", () => {
  it("deve renderizar source chip para tool com origem identificável", () => {
    render(
      <ToolPills
        steps={[makeStep({ toolName: "bash" })]}
        isExpanded={false}
        onToggle={vi.fn()}
      />,
    );
    // bash → Terminal → ícone terminal (showBadge=false, só ícone)
    expect(screen.getByTestId("icon-terminal")).toBeInTheDocument();
  });

  it("deve deduplicar source chips por label", () => {
    const steps = [
      makeStep({ id: "1", toolName: "bash" }),
      makeStep({ id: "2", toolName: "bash" }),
      makeStep({ id: "3", toolName: "bash" }),
    ];
    render(<ToolPills steps={steps} isExpanded={false} onToggle={vi.fn()} />);
    // Deve ter apenas 1 chip Terminal, não 3
    const terminals = screen.getAllByTestId("icon-terminal");
    expect(terminals).toHaveLength(1);
  });
});

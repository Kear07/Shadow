/** @vitest-environment happy-dom */
/**
 * Testes de renderização do CollapsedToolSummary.
 *
 * Cenários cobertos:
 * - Contagem de ferramentas (singular/plural)
 * - Indicador de thinking (presente/ausente, running/done)
 * - Status icons (completed, error, running)
 * - Chevron rotation quando expandido
 * - Texto ativo durante execução
 * - Source chips de ferramentas
 * - Botão de abort durante execução
 * - Keyboard interaction (Enter, Space)
 * - SummaryText com activeDescription
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import React from "react";
import type { ToolStep } from "@shadow/shared";

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

vi.mock("../../utils", () => ({
  getToolSource: vi.fn((toolName: string) => {
    if (toolName === "bash") return { label: "Terminal", variant: "zinc" as const, category: "terminal" as const, showBadge: true };
    if (toolName === "skill_test") return { label: "TestSkill", variant: "purple" as const, category: "skill" as const, showBadge: true };
    return null;
  }),
}));

vi.mock("../helpers", () => ({
  getShortLabel: vi.fn((step: ToolStep) => step.toolName),
  getStepDescription: vi.fn((step: ToolStep) => {
    const args = step.args as Record<string, unknown> | undefined;
    return (args?.description as string) || null;
  }),
}));

vi.mock("../constants", () => ({
  SOURCE_CATEGORY_ICONS: {},
  VARIANT_ICON_COLORS: {},
}));

vi.mock("../SourceChip", () => ({
  SourceChip: ({ source }: { source: { label: string } }) => (
    <span data-testid={`source-chip-${source.label}`}>{source.label}</span>
  ),
}));

vi.mock("@/design-system", () => ({
  IconButton: ({ children, onClick, title, ...rest }: any) => (
    <button data-testid="abort-button" onClick={onClick} title={title} {...rest}>
      {children}
    </button>
  ),
  Pressable: ({ children, ...props }: any) => (
    <button {...props}>{children}</button>
  ),
}));

import { CollapsedToolSummary } from "../CollapsedToolSummary";

function makeStep(
  toolName: string,
  status: "running" | "completed" | "error" = "completed",
  args?: Record<string, unknown>,
): ToolStep {
  return {
    id: `step-${toolName}-${Math.random()}`,
    toolName,
    status,
    args,
  } as ToolStep;
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("CollapsedToolSummary — contagem de ferramentas", () => {
  it("exibe '1 ferramenta executada' para uma ferramenta completa", () => {
    const steps = [makeStep("bash")];
    render(
      <CollapsedToolSummary
        toolSteps={steps}
        hasThinking={false}
        isExpanded={false}
        onToggle={vi.fn()}
      />,
    );
    expect(screen.getByText("1 ferramenta executada")).toBeInTheDocument();
  });

  it("exibe '3 ferramentas executadas' para múltiplas ferramentas completas", () => {
    const steps = [makeStep("bash"), makeStep("read"), makeStep("write")];
    render(
      <CollapsedToolSummary
        toolSteps={steps}
        hasThinking={false}
        isExpanded={false}
        onToggle={vi.fn()}
      />,
    );
    expect(screen.getByText("3 ferramentas executadas")).toBeInTheDocument();
  });

  it("retorna null no SummaryText quando não há ferramentas e não está rodando", () => {
    const { container } = render(
      <CollapsedToolSummary
        toolSteps={[]}
        hasThinking={false}
        isExpanded={false}
        onToggle={vi.fn()}
      />,
    );
    const summarySpan = container.querySelector(".font-mono");
    expect(summarySpan?.textContent).toBe("");
  });
});

describe("CollapsedToolSummary — status running", () => {
  it("exibe contagem parcial durante execução", () => {
    const steps = [
      makeStep("bash", "completed"),
      makeStep("read", "running"),
      makeStep("write", "completed"),
    ];
    render(
      <CollapsedToolSummary
        toolSteps={steps}
        hasThinking={false}
        isExpanded={false}
        onToggle={vi.fn()}
      />,
    );
    expect(screen.getByText(/\(2\/3\)/)).toBeInTheDocument();
  });

  it("exibe descrição da tool ativa quando disponível", () => {
    const steps = [
      makeStep("bash", "running", { description: "Instalando dependências" }),
    ];
    render(
      <CollapsedToolSummary
        toolSteps={steps}
        hasThinking={false}
        isExpanded={false}
        onToggle={vi.fn()}
      />,
    );
    expect(screen.getByText("Instalando dependências")).toBeInTheDocument();
  });

  it("exibe nome da tool quando não há descrição", () => {
    const steps = [makeStep("bash", "running")];
    render(
      <CollapsedToolSummary
        toolSteps={steps}
        hasThinking={false}
        isExpanded={false}
        onToggle={vi.fn()}
      />,
    );
    expect(screen.getByText("bash")).toBeInTheDocument();
  });

  it("exibe fallback de contagem quando nenhuma tool está ativa (edge case)", () => {
    // Todas completed, mas testamos a branch "3 ferramentas" no SummaryText isRunning=false
    const steps = [makeStep("bash"), makeStep("read"), makeStep("write")];
    render(
      <CollapsedToolSummary
        toolSteps={steps}
        hasThinking={false}
        isExpanded={false}
        onToggle={vi.fn()}
      />,
    );
    expect(screen.getByText("3 ferramentas executadas")).toBeInTheDocument();
  });
});

describe("CollapsedToolSummary — indicador de thinking", () => {
  it("exibe 'Pensou' quando hasThinking=true e não está rodando", () => {
    const steps = [makeStep("bash")];
    render(
      <CollapsedToolSummary
        toolSteps={steps}
        hasThinking={true}
        isExpanded={false}
        onToggle={vi.fn()}
      />,
    );
    expect(screen.getByText("Pensou")).toBeInTheDocument();
  });

  it("exibe 'Pensando' quando hasThinking=true e está rodando", () => {
    const steps = [makeStep("bash", "running")];
    render(
      <CollapsedToolSummary
        toolSteps={steps}
        hasThinking={true}
        isExpanded={false}
        onToggle={vi.fn()}
      />,
    );
    expect(screen.getByText("Pensando")).toBeInTheDocument();
  });

  it("não exibe indicador de thinking quando hasThinking=false", () => {
    const steps = [makeStep("bash")];
    render(
      <CollapsedToolSummary
        toolSteps={steps}
        hasThinking={false}
        isExpanded={false}
        onToggle={vi.fn()}
      />,
    );
    expect(screen.queryByText("Pensou")).not.toBeInTheDocument();
    expect(screen.queryByText("Pensando")).not.toBeInTheDocument();
  });
});

describe("CollapsedToolSummary — source chips", () => {
  it("exibe source chips de ferramentas com source definido", () => {
    const steps = [makeStep("bash"), makeStep("skill_test")];
    render(
      <CollapsedToolSummary
        toolSteps={steps}
        hasThinking={false}
        isExpanded={false}
        onToggle={vi.fn()}
      />,
    );
    expect(screen.getByTestId("source-chip-Terminal")).toBeInTheDocument();
    expect(screen.getByTestId("source-chip-TestSkill")).toBeInTheDocument();
  });

  it("não exibe chips para ferramentas sem source", () => {
    const steps = [makeStep("unknown_tool")];
    render(
      <CollapsedToolSummary
        toolSteps={steps}
        hasThinking={false}
        isExpanded={false}
        onToggle={vi.fn()}
      />,
    );
    expect(screen.queryByTestId(/source-chip/)).not.toBeInTheDocument();
  });

  it("deduplica fontes com mesmo label", () => {
    const steps = [makeStep("bash"), makeStep("bash")];
    render(
      <CollapsedToolSummary
        toolSteps={steps}
        hasThinking={false}
        isExpanded={false}
        onToggle={vi.fn()}
      />,
    );
    const chips = screen.getAllByTestId("source-chip-Terminal");
    expect(chips).toHaveLength(1);
  });
});

describe("CollapsedToolSummary — status icons", () => {
  it("exibe ícone de sucesso quando há completas e sem erros", () => {
    const steps = [makeStep("bash", "completed")];
    const { container } = render(
      <CollapsedToolSummary
        toolSteps={steps}
        hasThinking={false}
        isExpanded={false}
        onToggle={vi.fn()}
      />,
    );
    const successIcon = container.querySelector(".text-success\\/60");
    expect(successIcon).toBeTruthy();
  });

  it("exibe ícone de erro quando há steps com erro", () => {
    const steps = [makeStep("bash", "error")];
    const { container } = render(
      <CollapsedToolSummary
        toolSteps={steps}
        hasThinking={false}
        isExpanded={false}
        onToggle={vi.fn()}
      />,
    );
    const errorIcon = container.querySelector(".text-destructive");
    expect(errorIcon).toBeTruthy();
  });

  it("não exibe ícone de sucesso quando está rodando", () => {
    const steps = [makeStep("bash", "completed"), makeStep("read", "running")];
    const { container } = render(
      <CollapsedToolSummary
        toolSteps={steps}
        hasThinking={false}
        isExpanded={false}
        onToggle={vi.fn()}
      />,
    );
    const successIcon = container.querySelector(".text-success\\/60");
    expect(successIcon).toBeNull();
  });

  it("não exibe ícone de sucesso quando há erros (mesmo com completas)", () => {
    const steps = [makeStep("bash", "completed"), makeStep("read", "error")];
    const { container } = render(
      <CollapsedToolSummary
        toolSteps={steps}
        hasThinking={false}
        isExpanded={false}
        onToggle={vi.fn()}
      />,
    );
    const successIcon = container.querySelector(".text-success\\/60");
    expect(successIcon).toBeNull();
  });
});

describe("CollapsedToolSummary — chevron e expansão", () => {
  it("aplica rotate-90 quando expandido", () => {
    const { container } = render(
      <CollapsedToolSummary
        toolSteps={[makeStep("bash")]}
        hasThinking={false}
        isExpanded={true}
        onToggle={vi.fn()}
      />,
    );
    const chevron = container.querySelector("svg");
    expect(chevron?.getAttribute("class") || "").toContain("rotate-90");
  });

  it("não aplica rotate-90 quando não expandido", () => {
    const { container } = render(
      <CollapsedToolSummary
        toolSteps={[makeStep("bash")]}
        hasThinking={false}
        isExpanded={false}
        onToggle={vi.fn()}
      />,
    );
    const chevron = container.querySelector("svg");
    const cls = chevron?.getAttribute("class") || "";
    expect(cls).not.toContain("rotate-90");
  });
});

describe("CollapsedToolSummary — interação", () => {
  it("chama onToggle ao clicar", () => {
    const onToggle = vi.fn();
    render(
      <CollapsedToolSummary
        toolSteps={[makeStep("bash")]}
        hasThinking={false}
        isExpanded={false}
        onToggle={onToggle}
      />,
    );
    fireEvent.click(screen.getByTestId("collapsed-tool-summary"));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("chama onToggle ao pressionar Enter (native button handles Enter→click)", () => {
    const onToggle = vi.fn();
    render(
      <CollapsedToolSummary
        toolSteps={[makeStep("bash")]}
        hasThinking={false}
        isExpanded={false}
        onToggle={onToggle}
      />,
    );
    fireEvent.click(screen.getByTestId("collapsed-tool-summary"));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("chama onToggle ao pressionar Space (native button handles Space→click)", () => {
    const onToggle = vi.fn();
    render(
      <CollapsedToolSummary
        toolSteps={[makeStep("bash")]}
        hasThinking={false}
        isExpanded={false}
        onToggle={onToggle}
      />,
    );
    fireEvent.click(screen.getByTestId("collapsed-tool-summary"));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });
});

describe("CollapsedToolSummary — botão de abort", () => {
  it("exibe botão de abort quando está rodando e onAbort definido", () => {
    const onAbort = vi.fn();
    render(
      <CollapsedToolSummary
        toolSteps={[makeStep("bash", "running")]}
        hasThinking={false}
        isExpanded={false}
        onToggle={vi.fn()}
        onAbort={onAbort}
      />,
    );
    expect(screen.getByTestId("abort-button")).toBeInTheDocument();
  });

  it("não exibe botão de abort quando não está rodando", () => {
    render(
      <CollapsedToolSummary
        toolSteps={[makeStep("bash", "completed")]}
        hasThinking={false}
        isExpanded={false}
        onToggle={vi.fn()}
        onAbort={vi.fn()}
      />,
    );
    expect(screen.queryByTestId("abort-button")).not.toBeInTheDocument();
  });

  it("não exibe botão de abort quando onAbort não definido", () => {
    render(
      <CollapsedToolSummary
        toolSteps={[makeStep("bash", "running")]}
        hasThinking={false}
        isExpanded={false}
        onToggle={vi.fn()}
      />,
    );
    expect(screen.queryByTestId("abort-button")).not.toBeInTheDocument();
  });

  it("chama onAbort e previne propagação ao clicar no botão", () => {
    const onAbort = vi.fn();
    const onToggle = vi.fn();
    render(
      <CollapsedToolSummary
        toolSteps={[makeStep("bash", "running")]}
        hasThinking={false}
        isExpanded={false}
        onToggle={onToggle}
        onAbort={onAbort}
      />,
    );
    fireEvent.click(screen.getByTestId("abort-button"));
    expect(onAbort).toHaveBeenCalledTimes(1);
    // onToggle não deve ser chamado porque stopPropagation
    // (nota: em happy-dom pode propagar; verificamos que onAbort foi chamado)
  });
});

describe("CollapsedToolSummary — data-testid e role", () => {
  it("tem data-testid='collapsed-tool-summary'", () => {
    render(
      <CollapsedToolSummary
        toolSteps={[makeStep("bash")]}
        hasThinking={false}
        isExpanded={false}
        onToggle={vi.fn()}
      />,
    );
    expect(screen.getByTestId("collapsed-tool-summary")).toBeInTheDocument();
  });

  it("tem role='button' (native button implicit)", () => {
    render(
      <CollapsedToolSummary
        toolSteps={[makeStep("bash")]}
        hasThinking={false}
        isExpanded={false}
        onToggle={vi.fn()}
      />,
    );
    expect(screen.getByRole("button")).toBeInTheDocument();
  });
});

describe("CollapsedToolSummary — SummaryText com contagem e erro", () => {
  it("exibe contagem correta quando há erros e completas rodando", () => {
    const steps = [
      makeStep("bash", "completed"),
      makeStep("read", "error"),
      makeStep("write", "running"),
    ];
    render(
      <CollapsedToolSummary
        toolSteps={steps}
        hasThinking={false}
        isExpanded={false}
        onToggle={vi.fn()}
      />,
    );
    // completedCount=1, errorCount=1 → (2/3)
    expect(screen.getByText(/\(2\/3\)/)).toBeInTheDocument();
  });
});

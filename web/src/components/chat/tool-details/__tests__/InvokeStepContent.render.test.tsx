/**
 * Testes de renderização do InvokeStepContent — conteúdo de tool step invoke.
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

// ─── Mocks ──────────────────────────────────────────────────────

vi.mock("@/lib/utils", () => ({ cn: (...args: unknown[]) => args.filter(Boolean).join(" ") }));

vi.mock('@/design-system', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  Badge: ({ children, ...props }: { children: React.ReactNode; [k: string]: unknown }) => (
    <span data-testid="badge" {...props}>{children}</span>
  ),
}));


vi.mock("@/components/MarkdownLazy", () => ({
  MarkdownLazy: ({ content }: { content: string }) => <div data-testid="markdown">{content}</div>,
}));

import type { ToolStep, ChildSessionInfo } from "@shadow/shared";
import { InvokeStepContent } from "../InvokeStepContent";

function makeStep(overrides: Partial<ToolStep> = {}): ToolStep {
  return {
    toolName: "invoke",
    toolCallId: "tc-1",
    status: "completed",
    args: {
      description: "Analyze code",
      prompt: "Please analyze the codebase for issues",
    },
    ...overrides,
  } as ToolStep;
}

function makeChild(overrides: Partial<ChildSessionInfo> = {}): ChildSessionInfo {
  return {
    sessionId: "child-1",
    parentSessionId: "parent-1",
    description: "Analyze code",
    agent: "general",
    status: "completed",
    messageCount: 3,
    toolCount: 2,
    ...overrides,
  };
}

describe("InvokeStepContent — renderização", () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  // ─── Agent identity ─────────────────────────────────────────

  it("deve exibir nome do agente de args.description", () => {
    render(<InvokeStepContent step={makeStep()} />);
    expect(screen.getByText("Analyze code")).toBeInTheDocument();
  });

  it("deve exibir emoji padrão 🤖", () => {
    render(<InvokeStepContent step={makeStep()} />);
    expect(screen.getByText("🤖")).toBeInTheDocument();
  });

  it("deve exibir badge 'invoke'", () => {
    render(<InvokeStepContent step={makeStep()} />);
    expect(screen.getByText("invoke")).toBeInTheDocument();
  });

  it("deve exibir agentInfo de childSessionInfo quando disponível", () => {
    render(
      <InvokeStepContent
        step={makeStep()}
        childSessionInfo={makeChild({
          agentInfo: { id: "wolf-1", name: "Ghost", emoji: "🐺", role: "Staff Engineer" },
        })}
      />,
    );
    expect(screen.getByText("Ghost")).toBeInTheDocument();
    expect(screen.getByText("🐺")).toBeInTheDocument();
    expect(screen.getByText("Staff Engineer")).toBeInTheDocument();
  });

  it("deve exibir 'Agent' como fallback quando sem description", () => {
    render(<InvokeStepContent step={makeStep({ args: { prompt: "hello" } })} />);
    expect(screen.getByText("Agent")).toBeInTheDocument();
  });

  // ─── Prompt ────────────────────────────────────────────────

  it("deve exibir preview do prompt", () => {
    render(<InvokeStepContent step={makeStep()} />);
    expect(screen.getByText("Please analyze the codebase for issues")).toBeInTheDocument();
  });

  it("deve truncar prompt longo e mostrar botão 'ver mais'", () => {
    const longPrompt = "A".repeat(200);
    render(
      <InvokeStepContent step={makeStep({ args: { prompt: longPrompt, description: "Test" } })} />,
    );
    expect(screen.getByText("ver mais")).toBeInTheDocument();
  });

  it("deve expandir prompt ao clicar 'ver mais'", () => {
    const longPrompt = "B".repeat(200);
    render(
      <InvokeStepContent step={makeStep({ args: { prompt: longPrompt, description: "Test" } })} />,
    );
    fireEvent.click(screen.getByText("ver mais"));
    expect(screen.getByText("ver menos")).toBeInTheDocument();
  });

  // ─── Status indicators ─────────────────────────────────────

  it("deve mostrar CircleDot quando step running sem childSessionInfo", () => {
    render(<InvokeStepContent step={makeStep({ status: "running" })} />);
    expect(screen.getByTestId("icon-circle-dot")).toBeInTheDocument();
  });

  it("deve mostrar Loader quando running", () => {
    render(
      <InvokeStepContent
        step={makeStep({ status: "running" })}
        childSessionInfo={makeChild({ status: "running" })}
      />,
    );
    expect(screen.getByTestId("icon-circle-dot")).toBeInTheDocument();
    expect(screen.getByText("Executando...")).toBeInTheDocument();
  });

  it("deve mostrar CheckCircle quando completed", () => {
    render(
      <InvokeStepContent
        step={makeStep()}
        childSessionInfo={makeChild({ status: "completed" })}
      />,
    );
    expect(screen.getByTestId("icon-check-circle2")).toBeInTheDocument();
    expect(screen.getByText("Concluído")).toBeInTheDocument();
  });

  it("deve mostrar XCircle quando error", () => {
    render(
      <InvokeStepContent
        step={makeStep({ status: "error" })}
        childSessionInfo={makeChild({ status: "error" })}
      />,
    );
    expect(screen.getByTestId("icon-x-circle")).toBeInTheDocument();
    expect(screen.getByText("Erro")).toBeInTheDocument();
  });

  it("deve mostrar 'Idle' para status idle", () => {
    render(
      <InvokeStepContent
        step={makeStep()}
        childSessionInfo={makeChild({ status: "idle" as ChildSessionInfo["status"] })}
      />,
    );
    expect(screen.getByTestId("icon-check-circle2")).toBeInTheDocument();
  });

  // ─── Counters ──────────────────────────────────────────────

  it("deve exibir contadores de msgs e tools", () => {
    render(
      <InvokeStepContent
        step={makeStep()}
        childSessionInfo={makeChild({ messageCount: 5, toolCount: 3 })}
      />,
    );
    expect(screen.getByText(/5 msgs/)).toBeInTheDocument();
    expect(screen.getByText(/3 tools/)).toBeInTheDocument();
  });

  it("deve exibir singular para 1 msg", () => {
    render(
      <InvokeStepContent
        step={makeStep()}
        childSessionInfo={makeChild({ messageCount: 1, toolCount: 1 })}
      />,
    );
    expect(screen.getByText(/1 msg(?!s)/)).toBeInTheDocument();
    expect(screen.getByText(/1 tool(?!s)/)).toBeInTheDocument();
  });

  it("NÃO deve exibir contadores quando são zero", () => {
    render(
      <InvokeStepContent
        step={makeStep()}
        childSessionInfo={makeChild({ messageCount: 0, toolCount: 0 })}
      />,
    );
    expect(screen.queryByText(/msg/)).not.toBeInTheDocument();
  });

  // ─── Navigate button ──────────────────────────────────────

  it("deve exibir botão 'Ver conversa do agente' quando onNavigate fornecido", () => {
    const onNavigate = vi.fn();
    render(
      <InvokeStepContent
        step={makeStep()}
        childSessionInfo={makeChild()}
        onNavigate={onNavigate}
      />,
    );
    const btn = screen.getByText("Ver conversa do agente");
    fireEvent.click(btn);
    expect(onNavigate).toHaveBeenCalledWith("child-1");
  });

  it("NÃO deve exibir botão de navegação sem onNavigate", () => {
    render(
      <InvokeStepContent
        step={makeStep()}
        childSessionInfo={makeChild()}
      />,
    );
    expect(screen.queryByText("Ver conversa do agente")).not.toBeInTheDocument();
  });

  // ─── Result collapsible ────────────────────────────────────

  it("deve exibir botão de resultado quando step tem result", () => {
    render(
      <InvokeStepContent step={makeStep({ result: "Analysis complete. Found 3 issues." })} />,
    );
    expect(screen.getByText("Resultado")).toBeInTheDocument();
  });

  it("deve expandir resultado ao clicar", () => {
    render(
      <InvokeStepContent step={makeStep({ result: "Analysis complete." })} />,
    );
    fireEvent.click(screen.getByText("Resultado"));
    expect(screen.getByTestId("markdown")).toBeInTheDocument();
  });

  it("NÃO deve exibir resultado quando step não tem result", () => {
    render(<InvokeStepContent step={makeStep()} />);
    expect(screen.queryByText("Resultado")).not.toBeInTheDocument();
  });

  it("deve exibir tamanho em KB para result longo", () => {
    const longResult = "A".repeat(500);
    render(<InvokeStepContent step={makeStep({ result: longResult })} />);
    expect(screen.getByText(/KB/)).toBeInTheDocument();
  });

  it("deve exibir tamanho em chars para result curto", () => {
    render(<InvokeStepContent step={makeStep({ result: "ok" })} />);
    expect(screen.getByText(/2 chars/)).toBeInTheDocument();
  });

  // ─── lastActivity timestamp ────────────────────────────────

  it("deve exibir horário de lastActivity quando presente", () => {
    render(
      <InvokeStepContent
        step={makeStep()}
        childSessionInfo={makeChild({
          lastActivity: "2026-01-01T14:30:00Z",
        })}
      />,
    );
    // Horário formatado em pt-BR
    const timeEl = screen.getByText(/\d{2}:\d{2}/);
    expect(timeEl).toBeInTheDocument();
  });
});

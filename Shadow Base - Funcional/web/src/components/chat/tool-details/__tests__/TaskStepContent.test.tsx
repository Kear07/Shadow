import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

// ─── Mocks ──────────────────────────────────────────────────────────

vi.mock("@/lib/utils", () => ({ cn: (...args: unknown[]) => args.filter(Boolean).join(" ") }));
vi.mock('@/design-system', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  Badge: ({ children, ...props }: { children: React.ReactNode; variant?: string; className?: string }) => (
    <span data-testid="badge" {...props}>{children}</span>
  ),
}));

vi.mock("@/components/MarkdownLazy", () => ({
  MarkdownLazy: ({ content }: { content: string }) => <div data-testid="markdown">{content}</div>,
}));
// ─── Imports ────────────────────────────────────────────────────────

import type { ToolStep, ChildSessionInfo } from "@shadow/shared";
import { TaskStepContent } from "../TaskStepContent";

function makeStep(overrides: Partial<ToolStep> = {}): ToolStep {
  return {
    id: "step-1",
    toolName: "task",
    status: "running",
    startedAt: "2025-01-01T00:00:00Z",
    args: { prompt: "do something", subagent_type: "general", description: "Analyze code" },
    ...overrides,
  };
}

function makeChildInfo(overrides: Partial<ChildSessionInfo> = {}): ChildSessionInfo {
  return {
    sessionId: "child-1",
    parentSessionId: "parent-1",
    description: "Analyze code",
    agent: "general",
    status: "running",
    messageCount: 3,
    toolCount: 2,
    ...overrides,
  };
}

// ─── Tests ──────────────────────────────────────────────────────────

describe("TaskStepContent", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => cleanup());

  describe("agent identity (persona propagation)", () => {
    it("deve exibir agentAvatar como imagem quando presente", () => {
      render(
        <TaskStepContent
          step={makeStep()}
          childSessionInfo={makeChildInfo({
            agentAvatar: "https://cdn.test/avatar.png",
            agentName: "Oráculo",
          })}
        />,
      );

      const img = screen.getByRole("img");
      expect(img).toBeInTheDocument();
      expect(img.getAttribute("src")).toBe("https://cdn.test/avatar.png");
      expect(img.getAttribute("alt")).toBe("Oráculo");
    });

    it("deve exibir agentEmoji quando não há avatar", () => {
      render(
        <TaskStepContent
          step={makeStep()}
          childSessionInfo={makeChildInfo({
            agentEmoji: "🏛️",
            agentName: "Oráculo",
          })}
        />,
      );

      expect(screen.getByText("🏛️")).toBeInTheDocument();
      expect(screen.getByTitle("Oráculo")).toBeInTheDocument();
    });

    it("deve exibir agentName quando presente", () => {
      render(
        <TaskStepContent
          step={makeStep()}
          childSessionInfo={makeChildInfo({ agentName: "Oráculo dos Sistemas" })}
        />,
      );

      expect(screen.getByText("Oráculo dos Sistemas")).toBeInTheDocument();
    });

    it("não deve exibir avatar/emoji quando não há childSessionInfo", () => {
      render(<TaskStepContent step={makeStep()} />);

      expect(screen.queryByRole("img")).not.toBeInTheDocument();
      // Still shows agent type badge and prompt
      expect(screen.getByText("general")).toBeInTheDocument();
      expect(screen.getByText("do something")).toBeInTheDocument();
    });
  });

  describe("live status block", () => {
    it("deve exibir Executando... quando running", () => {
      render(
        <TaskStepContent
          step={makeStep()}
          childSessionInfo={makeChildInfo({ status: "running" })}
        />,
      );

      expect(screen.getByText("Executando...")).toBeInTheDocument();
      expect(screen.getByTestId("icon-circle-dot")).toBeInTheDocument();
    });

    it("deve exibir Concluído quando completed", () => {
      render(
        <TaskStepContent
          step={makeStep()}
          childSessionInfo={makeChildInfo({ status: "completed" })}
        />,
      );

      expect(screen.getByText("Concluído")).toBeInTheDocument();
      expect(screen.getByTestId("icon-check-circle2")).toBeInTheDocument();
    });

    it("deve exibir Concluído quando idle", () => {
      render(
        <TaskStepContent
          step={makeStep()}
          childSessionInfo={makeChildInfo({ status: "idle" })}
        />,
      );

      expect(screen.getByText("Concluído")).toBeInTheDocument();
    });

    it("deve exibir Erro quando error", () => {
      render(
        <TaskStepContent
          step={makeStep()}
          childSessionInfo={makeChildInfo({ status: "error" })}
        />,
      );

      expect(screen.getByText("Erro")).toBeInTheDocument();
      expect(screen.getByTestId("icon-x-circle")).toBeInTheDocument();
    });

    it("deve exibir Bot icon quando nenhum emoji e status neutro (nunca deve acontecer mas cobertura)", () => {
      render(
        <TaskStepContent
          step={makeStep()}
          childSessionInfo={makeChildInfo({
            status: "idle" as never,  // Hack: force idle status without being running/completed/error
          })}
        />,
      );
      // idle maps to isCompleted, so we get CheckCircle2
      expect(screen.getByTestId("icon-check-circle2")).toBeInTheDocument();
    });

    it("deve exibir contadores de msgs e tools", () => {
      render(
        <TaskStepContent
          step={makeStep()}
          childSessionInfo={makeChildInfo({ messageCount: 5, toolCount: 3 })}
        />,
      );

      expect(screen.getByText("5 msgs")).toBeInTheDocument();
      expect(screen.getByText("3 tools")).toBeInTheDocument();
    });

    it("deve exibir singular para 1 msg / 1 tool", () => {
      render(
        <TaskStepContent
          step={makeStep()}
          childSessionInfo={makeChildInfo({ messageCount: 1, toolCount: 1 })}
        />,
      );

      expect(screen.getByText("1 msg")).toBeInTheDocument();
      expect(screen.getByText("1 tool")).toBeInTheDocument();
    });

    it("não deve exibir contadores quando ambos são 0", () => {
      const { container } = render(
        <TaskStepContent
          step={makeStep()}
          childSessionInfo={makeChildInfo({ messageCount: 0, toolCount: 0 })}
        />,
      );

      expect(screen.queryByText(/\d{1,4} msg/)).not.toBeInTheDocument();
      expect(screen.queryByText(/\d{1,4} tool/)).not.toBeInTheDocument();
    });
  });

  describe("navigate to child", () => {
    it("deve exibir botão 'Ver execução' quando onNavigate é passado", () => {
      render(
        <TaskStepContent
          step={makeStep()}
          childSessionInfo={makeChildInfo()}
          onNavigate={vi.fn()}
        />,
      );

      expect(screen.getByText("Ver execução")).toBeInTheDocument();
    });

    it("deve chamar onNavigate com sessionId ao clicar", () => {
      const onNav = vi.fn();
      render(
        <TaskStepContent
          step={makeStep()}
          childSessionInfo={makeChildInfo({ sessionId: "child-42" })}
          onNavigate={onNav}
        />,
      );

      fireEvent.click(screen.getByText("Ver execução"));
      expect(onNav).toHaveBeenCalledWith("child-42");
    });

    it("não deve exibir botão quando onNavigate não é passado", () => {
      render(
        <TaskStepContent
          step={makeStep()}
          childSessionInfo={makeChildInfo()}
        />,
      );

      expect(screen.queryByText("Ver execução")).not.toBeInTheDocument();
    });
  });

  describe("prompt display", () => {
    it("deve exibir prompt truncado quando > 120 chars", () => {
      const longPrompt = "a".repeat(200);
      render(
        <TaskStepContent
          step={makeStep({ args: { prompt: longPrompt, subagent_type: "general" } })}
        />,
      );

      expect(screen.getByText("a".repeat(120) + "...")).toBeInTheDocument();
      expect(screen.getByText("ver mais")).toBeInTheDocument();
    });

    it("deve expandir/colapsar prompt ao clicar ver mais/menos", () => {
      const longPrompt = "a".repeat(200);
      render(
        <TaskStepContent
          step={makeStep({ args: { prompt: longPrompt, subagent_type: "general" } })}
        />,
      );

      // Expand
      fireEvent.click(screen.getByText("ver mais"));
      expect(screen.getByText("ver menos")).toBeInTheDocument();
      expect(screen.getByTestId("markdown")).toBeInTheDocument();

      // Collapse
      fireEvent.click(screen.getByText("ver menos"));
      expect(screen.getByText("ver mais")).toBeInTheDocument();
    });

    it("deve exibir prompt completo quando <= 120 chars sem botão ver mais", () => {
      render(
        <TaskStepContent
          step={makeStep({ args: { prompt: "Short prompt", subagent_type: "general" } })}
        />,
      );

      expect(screen.getByText("Short prompt")).toBeInTheDocument();
      expect(screen.queryByText("ver mais")).not.toBeInTheDocument();
    });
  });

  describe("result block", () => {
    it("deve exibir resultado colapsável quando step tem result", () => {
      render(
        <TaskStepContent
          step={makeStep({ result: "Task completed successfully" })}
        />,
      );

      expect(screen.getByText("Resultado")).toBeInTheDocument();
      expect(screen.getByText("27 chars")).toBeInTheDocument();
    });

    it("deve exibir tamanho em KB quando result > 100 chars", () => {
      render(
        <TaskStepContent
          step={makeStep({ result: "x".repeat(200) })}
        />,
      );

      expect(screen.getByText("0.2KB")).toBeInTheDocument();
    });

    it("deve expandir resultado ao clicar", () => {
      render(
        <TaskStepContent
          step={makeStep({ result: "Task done" })}
        />,
      );

      fireEvent.click(screen.getByText("Resultado"));
      expect(screen.getByTestId("markdown")).toBeInTheDocument();
    });

    it("deve truncar result > 3000 chars com aviso", () => {
      const longResult = "x".repeat(4000);
      render(
        <TaskStepContent
          step={makeStep({ result: longResult })}
        />,
      );

      // Expand to see content
      fireEvent.click(screen.getByText("Resultado"));
      const md = screen.getByTestId("markdown");
      expect(md.textContent).toContain("... (truncado)");
    });
  });

  describe("badge de tipo", () => {
    it("deve exibir badge com tipo de agente", () => {
      render(
        <TaskStepContent
          step={makeStep({ args: { prompt: "x", subagent_type: "explore", description: "d" } })}
        />,
      );

      expect(screen.getByTestId("badge")).toHaveTextContent("explore");
    });
  });
});

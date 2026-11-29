import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

// ─── Mocks ──────────────────────────────────────────────────────────

vi.mock("@/lib/utils", () => ({ cn: (...args: unknown[]) => args.filter(Boolean).join(" ") }));
// ─── Imports ────────────────────────────────────────────────────────

import type { ChildSessionInfo } from "@shadow/shared";
import { SubAgentBreadcrumb } from "../SubAgentBreadcrumb";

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

describe("SubAgentBreadcrumb", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => cleanup());

  describe("agent identity display", () => {
    it("deve exibir agentAvatar como img quando presente", () => {
      render(
        <SubAgentBreadcrumb
          parentTitle="Main"
          childInfo={makeChildInfo({
            agentAvatar: "https://cdn.test/avatar.png",
            agentName: "Artesão",
          })}
          onBack={vi.fn()}
        />,
      );

      const img = screen.getByRole("img");
      expect(img).toBeInTheDocument();
      expect(img.getAttribute("src")).toBe("https://cdn.test/avatar.png");
      expect(img.getAttribute("alt")).toBe("Artesão");
    });

    it("deve exibir agentEmoji quando não há avatar", () => {
      render(
        <SubAgentBreadcrumb
          parentTitle="Main"
          childInfo={makeChildInfo({
            agentEmoji: "🏛️",
            agentName: "Oráculo",
          })}
          onBack={vi.fn()}
        />,
      );

      expect(screen.getByText("🏛️")).toBeInTheDocument();
      expect(screen.getByTitle("Oráculo")).toBeInTheDocument();
    });

    it("deve exibir Bot icon quando não há avatar nem emoji", () => {
      render(
        <SubAgentBreadcrumb
          parentTitle="Main"
          childInfo={makeChildInfo()}
          onBack={vi.fn()}
        />,
      );

      expect(screen.getByTestId("icon-bot")).toBeInTheDocument();
    });

    it("deve formatar descrição com agentName quando presente", () => {
      render(
        <SubAgentBreadcrumb
          parentTitle="Main"
          childInfo={makeChildInfo({
            agentName: "Oráculo",
            description: "Analyze system",
          })}
          onBack={vi.fn()}
        />,
      );

      expect(screen.getByText("Oráculo: Analyze system")).toBeInTheDocument();
    });

    it("deve usar description sozinha quando sem agentName", () => {
      render(
        <SubAgentBreadcrumb
          parentTitle="Main"
          childInfo={makeChildInfo({ agentName: undefined, description: "Analyze system" })}
          onBack={vi.fn()}
        />,
      );

      expect(screen.getByText("Analyze system")).toBeInTheDocument();
    });

    it("deve usar agent type quando sem agentName e sem description", () => {
      render(
        <SubAgentBreadcrumb
          parentTitle="Main"
          childInfo={makeChildInfo({
            agentName: undefined,
            description: undefined as unknown as string,
            agent: "explore",
          })}
          onBack={vi.fn()}
        />,
      );

      expect(screen.getByText("explore")).toBeInTheDocument();
    });

    it("deve exibir 'Sub-agent' quando nada disponível", () => {
      render(
        <SubAgentBreadcrumb
          parentTitle="Main"
          onBack={vi.fn()}
        />,
      );

      expect(screen.getByText("Sub-agent")).toBeInTheDocument();
    });
  });

  describe("status display", () => {
    it("deve exibir Executando com spinner quando running", () => {
      render(
        <SubAgentBreadcrumb
          parentTitle="Main"
          childInfo={makeChildInfo({ status: "running" })}
          onBack={vi.fn()}
        />,
      );

      expect(screen.getByText("Executando")).toBeInTheDocument();
      expect(screen.getByTestId("icon-circle-dot")).toBeInTheDocument();
    });

    it("deve exibir Concluído quando completed", () => {
      render(
        <SubAgentBreadcrumb
          parentTitle="Main"
          childInfo={makeChildInfo({ status: "completed" })}
          onBack={vi.fn()}
        />,
      );

      expect(screen.getByText("Concluído")).toBeInTheDocument();
    });

    it("deve exibir Concluído quando idle", () => {
      render(
        <SubAgentBreadcrumb
          parentTitle="Main"
          childInfo={makeChildInfo({ status: "idle" })}
          onBack={vi.fn()}
        />,
      );

      expect(screen.getByText("Concluído")).toBeInTheDocument();
    });

    it("deve exibir Erro quando error", () => {
      render(
        <SubAgentBreadcrumb
          parentTitle="Main"
          childInfo={makeChildInfo({ status: "error" })}
          onBack={vi.fn()}
        />,
      );

      expect(screen.getByText("Erro")).toBeInTheDocument();
    });

    it("não deve exibir status quando childInfo undefined", () => {
      render(
        <SubAgentBreadcrumb
          parentTitle="Main"
          onBack={vi.fn()}
        />,
      );

      expect(screen.queryByText("Executando")).not.toBeInTheDocument();
      expect(screen.queryByText("Concluído")).not.toBeInTheDocument();
      expect(screen.queryByText("Erro")).not.toBeInTheDocument();
    });
  });

  describe("counters", () => {
    it("deve exibir contadores de msg e tools", () => {
      render(
        <SubAgentBreadcrumb
          parentTitle="Main"
          childInfo={makeChildInfo({ messageCount: 5, toolCount: 3 })}
          onBack={vi.fn()}
        />,
      );

      expect(screen.getByText("5msg")).toBeInTheDocument();
      expect(screen.getByText("3tools")).toBeInTheDocument();
    });

    it("não deve exibir contadores quando ambos são 0", () => {
      render(
        <SubAgentBreadcrumb
          parentTitle="Main"
          childInfo={makeChildInfo({ messageCount: 0, toolCount: 0 })}
          onBack={vi.fn()}
        />,
      );

      expect(screen.queryByText(/\d{1,6}msg/)).not.toBeInTheDocument();
    });
  });

  describe("navigation", () => {
    it("deve chamar onBack ao clicar no botão Voltar", () => {
      const onBack = vi.fn();
      render(
        <SubAgentBreadcrumb
          parentTitle="Main"
          onBack={onBack}
        />,
      );

      fireEvent.click(screen.getByLabelText("Voltar para sessão pai"));
      expect(onBack).toHaveBeenCalledOnce();
    });

    it("deve chamar onBack ao pressionar Escape", () => {
      const onBack = vi.fn();
      render(
        <SubAgentBreadcrumb
          parentTitle="Main"
          onBack={onBack}
        />,
      );

      fireEvent.keyDown(window, { key: "Escape" });
      expect(onBack).toHaveBeenCalledOnce();
    });

    it("não deve chamar onBack ao pressionar outra tecla", () => {
      const onBack = vi.fn();
      render(
        <SubAgentBreadcrumb
          parentTitle="Main"
          onBack={onBack}
        />,
      );

      fireEvent.keyDown(window, { key: "Enter" });
      expect(onBack).not.toHaveBeenCalled();
    });
  });

  describe("parent title display", () => {
    it("deve exibir parentTitle", () => {
      render(
        <SubAgentBreadcrumb
          parentTitle="My Session"
          onBack={vi.fn()}
        />,
      );

      expect(screen.getByText("My Session")).toBeInTheDocument();
    });

    it("deve exibir 'Sessão' quando parentTitle é vazio", () => {
      render(
        <SubAgentBreadcrumb
          parentTitle=""
          onBack={vi.fn()}
        />,
      );

      expect(screen.getByText("Sessão")).toBeInTheDocument();
    });
  });
});

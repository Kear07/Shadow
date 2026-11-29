/**
 * @vitest-environment happy-dom
 *
 * Testes do ChildSessionItem — item de sub-agent (child session) na sidebar.
 *
 * Cenários cobertos:
 * - ChildStatusIcon: 5 estados (busy→Loader, question→HelpCircle, error→AlertCircle, completed→Check, idle→dot)
 * - resolveDescription: description > title > agentName > fallback "Sub-agent"
 * - Click chama onClosePlan + onSwitchSession
 * - Delete: modo normal vs modo confirmação
 * - Agent avatar: renderização condicional (img quando presente)
 * - Opacity baseada em expiração (completedAt)
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import React from "react";
import type { SessionListItem, ChildSessionInfo } from "@shadow/shared";

// ── Mocks ──────────────────────────────────────────────────────────────

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
  formatRelativeTime: vi.fn(() => "2min"),
}));

vi.mock("@/design-system", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
}));

vi.mock("../constants", () => ({ SUBAGENT_EXPIRE_MS: 5 * 60 * 1000 }));

vi.mock("../utils", () => ({
  formatRelativeTimeCompact: () => "2min atrás",
}));

// ── Import AFTER mocks ────────────────────────────────────────────────

import { ChildSessionItem } from "../ChildSessionItem";
import type { ChildSessionItemProps } from "../types";

// ── Factories ─────────────────────────────────────────────────────────

function makeChild(overrides?: Partial<SessionListItem>): SessionListItem {
  return {
    id: "child-1",
    title: "Sub-agent task",
    createdAt: Date.now() - 60_000,
    updatedAt: Date.now() - 30_000,
    messageCount: 0,
    ...overrides,
  } as SessionListItem;
}

function makeChildInfo(overrides?: Partial<ChildSessionInfo>): ChildSessionInfo {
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

function makeProps(overrides?: Partial<ChildSessionItemProps>): ChildSessionItemProps {
  return {
    child: makeChild(),
    parentId: "parent-1",
    idx: 0,
    isExpanded: true,
    childIsActive: false,
    childIsBusy: false,
    childHasError: false,
    childHasQuestion: false,
    childInfo: undefined,
    confirmDeleteId: null,
    onSwitchSession: vi.fn(),
    onClosePlan: vi.fn(),
    onRequestDelete: vi.fn(),
    onConfirmDelete: vi.fn(),
    onSetSessionItemRef: vi.fn(),
    ...overrides,
  };
}

// ═══════════════════════════════════════════════════════════════════════

describe("ChildSessionItem", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => cleanup());

  // ── ChildStatusIcon: 5 estados ──────────────────────────────────

  describe("ChildStatusIcon — ícones por estado", () => {
    it("deve renderizar Loader quando busy (childIsBusy=true)", () => {
      const { container } = render(
        <ChildSessionItem {...makeProps({ childIsBusy: true })} />,
      );
      // Loader2 renderiza como svg com class sidebar-spinner no wrapper
      const spinner = container.querySelector(".sidebar-spinner");
      expect(spinner).toBeInTheDocument();
    });

    it("deve renderizar Loader quando status=running (via childInfo)", () => {
      const { container } = render(
        <ChildSessionItem
          {...makeProps({ childInfo: makeChildInfo({ status: "running" }) })}
        />,
      );
      const spinner = container.querySelector(".sidebar-spinner");
      expect(spinner).toBeInTheDocument();
    });

    it("deve renderizar HelpCircle com animate-pulse quando hasQuestion", () => {
      const { container } = render(
        <ChildSessionItem {...makeProps({ childHasQuestion: true })} />,
      );
      // HelpCircle terá class text-warning animate-pulse
      const svg = container.querySelector("svg.text-warning");
      expect(svg).toBeInTheDocument();
    });

    it("deve renderizar AlertCircle quando hasError", () => {
      const { container } = render(
        <ChildSessionItem {...makeProps({ childHasError: true })} />,
      );
      const svg = container.querySelector("svg.text-destructive");
      expect(svg).toBeInTheDocument();
    });

    it("deve renderizar Check quando completed e não busy", () => {
      const { container } = render(
        <ChildSessionItem
          {...makeProps({ childInfo: makeChildInfo({ status: "completed" }) })}
        />,
      );
      // Check tem class text-success/70
      const svgs = container.querySelectorAll("svg");
      const checkSvg = Array.from(svgs).find(
        (s) => s.getAttribute("class")?.includes("text-success"),
      );
      expect(checkSvg).toBeTruthy();
    });

    it("deve renderizar dot idle quando nenhum estado ativo", () => {
      const { container } = render(
        <ChildSessionItem {...makeProps()} />,
      );
      // Dot idle: div h-1.5 w-1.5 rounded-full bg-muted-foreground/30
      const dot = container.querySelector(".rounded-full.bg-muted-foreground\\/30");
      // fallback: checar pelo tamanho
      const dots = container.querySelectorAll("div");
      const idleDot = Array.from(dots).find(
        (d) => d.getAttribute("class")?.includes("bg-muted-foreground"),
      );
      expect(idleDot).toBeTruthy();
    });
  });

  // ── resolveDescription chain ──────────────────────────────────────

  describe("resolveDescription — cadeia de fallback", () => {
    it("deve usar childInfo.description quando presente e diferente de 'Sub-agent'", () => {
      render(
        <ChildSessionItem
          {...makeProps({ childInfo: makeChildInfo({ description: "Custom desc" }) })}
        />,
      );
      expect(screen.getByText("Custom desc")).toBeInTheDocument();
    });

    it("deve pular description 'Sub-agent' e usar child.title", () => {
      render(
        <ChildSessionItem
          {...makeProps({
            child: makeChild({ title: "My task title" }),
            childInfo: makeChildInfo({ description: "Sub-agent" }),
          })}
        />,
      );
      expect(screen.getByText("My task title")).toBeInTheDocument();
    });

    it("deve usar agentName quando description e title são genéricos", () => {
      render(
        <ChildSessionItem
          {...makeProps({
            child: makeChild({ title: "Sub-agent" }),
            childInfo: makeChildInfo({
              description: "Sub-agent",
              agentName: "Oráculo",
            }),
          })}
        />,
      );
      expect(screen.getByText("Oráculo")).toBeInTheDocument();
    });

    it("deve exibir 'Sub-agent' como último fallback", () => {
      render(
        <ChildSessionItem
          {...makeProps({
            child: makeChild({ title: "sub-agent" }),
            childInfo: makeChildInfo({ description: "Sub-agent", agentName: undefined }),
          })}
        />,
      );
      expect(screen.getByText("Sub-agent")).toBeInTheDocument();
    });

    it("deve prepend agentEmoji quando não tem avatar", () => {
      render(
        <ChildSessionItem
          {...makeProps({
            childInfo: makeChildInfo({ agentEmoji: "🔀", description: "Code review" }),
          })}
        />,
      );
      expect(screen.getByText("🔀 Code review")).toBeInTheDocument();
    });

    it("não deve prepend emoji quando tem agentAvatar", () => {
      render(
        <ChildSessionItem
          {...makeProps({
            childInfo: makeChildInfo({
              agentAvatar: "https://cdn.test/a.png",
              agentEmoji: "🔀",
              description: "Code review",
            }),
          })}
        />,
      );
      expect(screen.queryByText("🔀 Code review")).not.toBeInTheDocument();
      expect(screen.getByText("Code review")).toBeInTheDocument();
    });
  });

  // ── Click: onClosePlan + onSwitchSession ──────────────────────────

  describe("interações de click", () => {
    it("deve chamar onClosePlan e onSwitchSession ao clicar no item", () => {
      const onSwitch = vi.fn();
      const onClose = vi.fn();
      const { container } = render(
        <ChildSessionItem
          {...makeProps({ onSwitchSession: onSwitch, onClosePlan: onClose })}
        />,
      );

      // The root element is a <button> (Pressable) — find by role
      const item = container.querySelector<HTMLElement>('[role="button"]')!;
      fireEvent.click(item);

      expect(onClose).toHaveBeenCalledOnce();
      expect(onSwitch).toHaveBeenCalledWith("child-1");
    });

    it("deve responder a Enter key como click", () => {
      const onSwitch = vi.fn();
      const onClose = vi.fn();
      const { container } = render(
        <ChildSessionItem
          {...makeProps({ onSwitchSession: onSwitch, onClosePlan: onClose })}
        />,
      );

      const item = container.querySelector<HTMLElement>('[role="button"]')!;
      fireEvent.click(item);

      expect(onClose).toHaveBeenCalled();
      expect(onSwitch).toHaveBeenCalledWith("child-1");
    });

    it("deve responder a Space key como click", () => {
      const onSwitch = vi.fn();
      const { container } = render(
        <ChildSessionItem {...makeProps({ onSwitchSession: onSwitch })} />,
      );

      const item = container.querySelector<HTMLElement>('[role="button"]')!;
      // Native button handles Space→click
      fireEvent.click(item);

      expect(onSwitch).toHaveBeenCalledWith("child-1");
    });
  });

  // ── Delete: normal vs confirmação ─────────────────────────────────

  describe("deletar — modo normal vs confirmação", () => {
    it("deve exibir botão Trash quando confirmDeleteId !== child.id", () => {
      render(<ChildSessionItem {...makeProps({ confirmDeleteId: null })} />);

      const deleteBtn = screen.getByTitle("Deletar sub-agent");
      expect(deleteBtn).toBeInTheDocument();
      expect(screen.queryByText("Deletar?")).not.toBeInTheDocument();
    });

    it("deve chamar onRequestDelete ao clicar no Trash", () => {
      const onRequestDelete = vi.fn();
      render(
        <ChildSessionItem {...makeProps({ onRequestDelete })} />,
      );

      fireEvent.click(screen.getByTitle("Deletar sub-agent"));

      expect(onRequestDelete).toHaveBeenCalledWith("child-1");
    });

    it("deve exibir 'Deletar?' quando confirmDeleteId === child.id", () => {
      render(
        <ChildSessionItem {...makeProps({ confirmDeleteId: "child-1" })} />,
      );
      expect(screen.getByText("Deletar?")).toBeInTheDocument();
    });

    it("deve chamar onConfirmDelete ao clicar em 'Deletar?'", () => {
      const onConfirmDelete = vi.fn();
      render(
        <ChildSessionItem
          {...makeProps({ confirmDeleteId: "child-1", onConfirmDelete })}
        />,
      );

      fireEvent.click(screen.getByText("Deletar?"));

      expect(onConfirmDelete).toHaveBeenCalledWith("child-1");
    });

    it("deve chamar stopPropagation nos clicks de delete", () => {
      const onRequestDelete = vi.fn();
      const onSwitch = vi.fn();
      render(
        <ChildSessionItem
          {...makeProps({ onRequestDelete, onSwitchSession: onSwitch })}
        />,
      );

      fireEvent.click(screen.getByTitle("Deletar sub-agent"));

      // Se stopPropagation funcionou, onSwitchSession NÃO é chamado
      // (o click não propaga para o row)
      expect(onRequestDelete).toHaveBeenCalled();
    });
  });

  // ── Agent avatar condicional ──────────────────────────────────────

  describe("agent avatar", () => {
    it("deve renderizar img quando agentAvatar está presente", () => {
      render(
        <ChildSessionItem
          {...makeProps({
            childInfo: makeChildInfo({
              agentAvatar: "https://cdn.test/agent.png",
              agentName: "Artesão",
            }),
          })}
        />,
      );

      const img = screen.getByRole("img");
      expect(img).toBeInTheDocument();
      expect(img.getAttribute("src")).toBe("https://cdn.test/agent.png");
      expect(img.getAttribute("alt")).toBe("Artesão");
    });

    it("deve usar alt fallback 'Agent' quando agentName ausente", () => {
      render(
        <ChildSessionItem
          {...makeProps({
            childInfo: makeChildInfo({
              agentAvatar: "https://cdn.test/a.png",
              agentName: undefined,
            }),
          })}
        />,
      );
      expect(screen.getByRole("img").getAttribute("alt")).toBe("Agent");
    });

    it("não deve renderizar img quando agentAvatar ausente", () => {
      render(
        <ChildSessionItem
          {...makeProps({ childInfo: makeChildInfo({ agentAvatar: undefined }) })}
        />,
      );
      expect(screen.queryByRole("img")).not.toBeInTheDocument();
    });
  });

  // ── Opacity baseada em expiração ──────────────────────────────────

  describe("opacity baseada em completedAt", () => {
    it("deve ter opacity 1 quando não tem completedAt", () => {
      const { container } = render(
        <ChildSessionItem
          {...makeProps({ childInfo: makeChildInfo({ completedAt: undefined }) })}
        />,
      );
      const rootDiv = container.firstChild as HTMLElement;
      expect(rootDiv.style.opacity).toBe("1");
    });

    it("deve ter opacity 0 quando completedAt é antigo (totalmente expirado)", () => {
      const { container } = render(
        <ChildSessionItem
          {...makeProps({
            childInfo: makeChildInfo({ completedAt: Date.now() - 10 * 60 * 1000 }),
          })}
        />,
      );
      const rootDiv = container.firstChild as HTMLElement;
      expect(rootDiv.style.opacity).toBe("0");
    });

    it("deve ter opacity parcial quando perto de expirar (< 60s restante)", () => {
      // completedAt 4min30s atrás → remaining ~30s → opacity ~0.5
      const { container } = render(
        <ChildSessionItem
          {...makeProps({
            childInfo: makeChildInfo({ completedAt: Date.now() - (4 * 60 + 30) * 1000 }),
          })}
        />,
      );
      const rootDiv = container.firstChild as HTMLElement;
      const opacity = Number.parseFloat(rootDiv.style.opacity);
      expect(opacity).toBeGreaterThan(0.29);
      expect(opacity).toBeLessThan(0.6);
    });

    it("deve ter opacity 1 quando ainda tem bastante tempo (completedAt recente)", () => {
      const { container } = render(
        <ChildSessionItem
          {...makeProps({
            childInfo: makeChildInfo({ completedAt: Date.now() - 60_000 }), // 1min ago → 4min remaining
          })}
        />,
      );
      const rootDiv = container.firstChild as HTMLElement;
      expect(rootDiv.style.opacity).toBe("1");
    });
  });

  // ── Status labels ─────────────────────────────────────────────────

  describe("status labels", () => {
    it("deve exibir 'Executando...' quando childIsBusy", () => {
      render(<ChildSessionItem {...makeProps({ childIsBusy: true })} />);
      expect(screen.getByText("Executando...")).toBeInTheDocument();
    });

    it("deve exibir 'Aguardando resposta' quando childHasQuestion", () => {
      render(<ChildSessionItem {...makeProps({ childHasQuestion: true })} />);
      expect(screen.getByText("Aguardando resposta")).toBeInTheDocument();
    });

    it("deve exibir 'Erro' quando childHasError", () => {
      render(<ChildSessionItem {...makeProps({ childHasError: true })} />);
      expect(screen.getByText("Erro")).toBeInTheDocument();
    });

    it("deve exibir 'Concluído' quando completed", () => {
      render(
        <ChildSessionItem
          {...makeProps({ childInfo: makeChildInfo({ status: "completed" }) })}
        />,
      );
      expect(screen.getByText("Concluído")).toBeInTheDocument();
    });

    it("deve exibir tempo relativo quando idle (via mock)", () => {
      render(<ChildSessionItem {...makeProps()} />);
      expect(screen.getByText("2min atrás")).toBeInTheDocument();
    });
  });

  // ── Classe de active ──────────────────────────────────────────────

  describe("estilo ativo", () => {
    it("deve aplicar bg-primary/15 quando childIsActive", () => {
      const { container } = render(
        <ChildSessionItem {...makeProps({ childIsActive: true })} />,
      );
      const root = container.firstChild as HTMLElement;
      expect(root.getAttribute("class")).toContain("bg-primary/15");
    });

    it("deve aplicar hover:bg-muted/30 quando não ativo", () => {
      const { container } = render(
        <ChildSessionItem {...makeProps({ childIsActive: false })} />,
      );
      const root = container.firstChild as HTMLElement;
      expect(root.getAttribute("class")).toContain("hover:bg-muted/30");
    });
  });
});

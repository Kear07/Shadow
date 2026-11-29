/**
 * DelegateCard — testes complementares de cobertura.
 *
 * Cenários NÃO cobertos no teste principal:
 * - Timeout bar muda de cor (warning/destructive) conforme tempo passa
 * - Timeout dispara onDiscard quando chega a 0
 * - mouseDown em botões chama preventDefault (não propaga foco)
 */

import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, fireEvent, cleanup, act } from "@testing-library/react";

const mockGetAgentAvatar = vi.fn(() => "https://cdn.test/avatar.png");
vi.mock("@/lib/agentAvatars", () => ({
  getAgentAvatarFromAgent: (_agent: unknown) => mockGetAgentAvatar(),
}));

import { DelegateCard } from "../DelegateCard";
import type { DelegateProposal } from "@shadow/shared";

function makeProposal(overrides?: Partial<DelegateProposal>): DelegateProposal {
  return {
    id: "d-cov-1",
    sessionID: "s1",
    agent: {
      id: "agent-1",
      name: "Agent Cov",
      emoji: "🧪",
      role: "Tester",
      avatar: "https://cdn.test/avatar.png",
    },
    description: "Tarefa de cobertura",
    reason: "Razão de cobertura",
    prompt: "Prompt teste",
    receivedAt: Date.now(),
    ...overrides,
  };
}

afterEach(cleanup);

describe("DelegateCard — cobertura complementar", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("timeout bar muda pra warning quando timeLeft <= 40%", () => {
    // receivedAt há 80% do timeout (2min), restam 20% → ~24s restantes
    const twoMinMs = 2 * 60 * 1000;
    const receivedAt = Date.now() - twoMinMs * 0.7;

    const { container } = render(
      <DelegateCard proposal={makeProposal({ receivedAt })} />,
    );

    // Avança 250ms pra o interval rodar
    act(() => { vi.advanceTimersByTime(250); });

    const barContainer = container.querySelector('.h-\\[2px\\]');
    const innerBar = barContainer?.firstChild as HTMLElement;
    expect(innerBar?.className).toContain("bg-warning");
  });

  it("timeout bar muda pra destructive quando timeLeft <= 15%", () => {
    const twoMinMs = 2 * 60 * 1000;
    const receivedAt = Date.now() - twoMinMs * 0.9;

    const { container } = render(
      <DelegateCard proposal={makeProposal({ receivedAt })} />,
    );

    act(() => { vi.advanceTimersByTime(250); });

    const barContainer = container.querySelector('.h-\\[2px\\]');
    const innerBar = barContainer?.firstChild as HTMLElement;
    expect(innerBar?.className).toContain("bg-destructive");
  });

  it("timeout dispara onDiscard quando chega a 0%", () => {
    const onDiscard = vi.fn();
    const twoMinMs = 2 * 60 * 1000;
    // Começa com 1% restante
    const receivedAt = Date.now() - twoMinMs * 0.99;

    render(
      <DelegateCard proposal={makeProposal({ receivedAt })} onDiscard={onDiscard} />,
    );

    // Avança tempo suficiente pra chegar a 0
    act(() => { vi.advanceTimersByTime(3000); });

    expect(onDiscard).toHaveBeenCalledOnce();
  });

  it("mouseDown nos botões de ação chama preventDefault", () => {
    const onAccept = vi.fn();
    const onInline = vi.fn();
    const onDiscard = vi.fn();

    const { container } = render(
      <DelegateCard
        proposal={makeProposal()}
        onAccept={onAccept}
        onInline={onInline}
        onDiscard={onDiscard}
      />,
    );

    // Todos os botões do componente
    const buttons = container.querySelectorAll("button");
    for (const btn of buttons) {
      const event = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
      const preventSpy = vi.spyOn(event, "preventDefault");
      btn.dispatchEvent(event);
      expect(preventSpy).toHaveBeenCalled();
    }
  });

  it("usa receivedAt default (Date.now) quando não fornecido", () => {
    const { container } = render(
      <DelegateCard proposal={makeProposal({ receivedAt: undefined })} />,
    );

    act(() => { vi.advanceTimersByTime(250); });

    const barContainer = container.querySelector('.h-\\[2px\\]');
    const innerBar = barContainer?.firstChild as HTMLElement;
    // Deve estar quase 100%, então bg-primary
    expect(innerBar?.className).toContain("bg-primary");
  });
});

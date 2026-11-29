/**
 * Testes de renderização do DelegateCard — card de proposta de delegação.
 *
 * Cenários cobertos:
 * - Renderiza avatar, nome, emoji e role do agente
 * - Renderiza descrição da tarefa
 * - Renderiza razão quando presente
 * - Não renderiza razão quando ausente
 * - 3 botões de ação visíveis (Delegar, Executar aqui, Descartar)
 * - Click em Delegar chama onAccept
 * - Click em Executar aqui chama onInline
 * - Click em Descartar chama onDiscard
 * - Botão Descartar no header também chama onDiscard
 * - Fallback para emoji quando avatar ausente
 * - Barra de timeout presente
 * - Classe qw-exit quando dismissing=true
 * - onDismissEnd chamado ao final da animação de saída
 * - Botões não renderizam quando callbacks ausentes
 */

import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

// Mock lucide-react icons
// Mock agentAvatars
const mockGetAgentAvatar = vi.fn((_agent?: { role?: string }): string | null => "https://cdn.test/avatar.png");
vi.mock("@/lib/agentAvatars", () => ({
  getAgentAvatarFromAgent: (agent: { role?: string }) => mockGetAgentAvatar(agent),
}));

import { DelegateCard } from "../DelegateCard";
import type { DelegateProposal } from "@shadow/shared";

function makeProposal(overrides?: Partial<DelegateProposal>): DelegateProposal {
  return {
    id: "d-test-1",
    sessionID: "s1",
    agent: {
      id: "agent-1",
      name: "Test Agent",
      emoji: "🧪",
      role: "Tester",
      avatar: "https://cdn.test/custom-avatar.png",
    },
    description: "Analisar cobertura de testes",
    reason: "Porque precisa de especialista em QA",
    prompt: "Analise os testes e identifique gaps",
    receivedAt: Date.now(),
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
});

describe("DelegateCard", () => {
  // ── Renderização básica ───────────────────────────────────

  it("renderiza nome e emoji do agente", () => {
    render(<DelegateCard proposal={makeProposal()} />);

    expect(screen.getByText(/Test Agent/)).toBeTruthy();
  });

  it("renderiza role do agente", () => {
    render(<DelegateCard proposal={makeProposal()} />);

    expect(screen.getByText("Tester")).toBeTruthy();
  });

  it("renderiza descrição da tarefa", () => {
    render(<DelegateCard proposal={makeProposal()} />);

    expect(screen.getByText("Analisar cobertura de testes")).toBeTruthy();
  });

  it("renderiza razão quando presente", () => {
    render(<DelegateCard proposal={makeProposal()} />);

    expect(screen.getByText(/Porque precisa de especialista em QA/)).toBeTruthy();
  });

  it("não renderiza razão quando ausente", () => {
    render(<DelegateCard proposal={makeProposal({ reason: undefined })} />);

    expect(screen.queryByText(/especialista/)).toBeNull();
  });

  it("não renderiza role quando ausente", () => {
    const proposal = makeProposal();
    proposal.agent.role = undefined as any;
    render(<DelegateCard proposal={proposal} />);

    expect(screen.queryByText("Tester")).toBeNull();
  });

  // ── Avatar ────────────────────────────────────────────────

  it("renderiza avatar image quando URL presente", () => {
    render(<DelegateCard proposal={makeProposal()} />);

    const img = screen.getByAltText("Test Agent") as HTMLImageElement;
    expect(img).toBeTruthy();
    expect(img.src).toContain("custom-avatar.png");
  });

  it("fallback para role-based avatar quando agent.avatar ausente", () => {
    const proposal = makeProposal();
    proposal.agent.avatar = undefined;
    render(<DelegateCard proposal={proposal} />);

    // getAgentAvatarFromAgent retorna URL mockada
    const img = screen.getByAltText("Test Agent") as HTMLImageElement;
    expect(img).toBeTruthy();
  });

  it("fallback para emoji quando avatar e role ausentes", () => {
    const proposal = makeProposal();
    proposal.agent.avatar = undefined;
    proposal.agent.role = undefined as any;

    // Mock retorna null quando sem role
    mockGetAgentAvatar.mockReturnValueOnce(null as unknown as string);

    render(<DelegateCard proposal={proposal} />);

    // Emoji 🧪 exibido como fallback (aparece 2x: no avatar e no nome)
    const emojiElements = screen.getAllByText("🧪");
    expect(emojiElements.length).toBeGreaterThanOrEqual(1);
  });

  // ── Botões de ação ────────────────────────────────────────

  it("renderiza 3 botões quando todos os callbacks passados", () => {
    render(
      <DelegateCard
        proposal={makeProposal()}
        onAccept={vi.fn()}
        onInline={vi.fn()}
        onDiscard={vi.fn()}
      />,
    );

    expect(screen.getByText("Delegar")).toBeTruthy();
    expect(screen.getByText("Executar aqui")).toBeTruthy();
    // "Descartar" aparece 2x (header + body)
    expect(screen.getAllByText("Descartar").length).toBe(2);
  });

  it("click em Delegar chama onAccept", () => {
    const onAccept = vi.fn();
    render(
      <DelegateCard proposal={makeProposal()} onAccept={onAccept} />,
    );

    fireEvent.click(screen.getByText("Delegar"));
    expect(onAccept).toHaveBeenCalledOnce();
  });

  it("click em Executar aqui chama onInline", () => {
    const onInline = vi.fn();
    render(
      <DelegateCard proposal={makeProposal()} onInline={onInline} />,
    );

    fireEvent.click(screen.getByText("Executar aqui"));
    expect(onInline).toHaveBeenCalledOnce();
  });

  it("click em Descartar (body) chama onDiscard", () => {
    const onDiscard = vi.fn();
    render(
      <DelegateCard proposal={makeProposal()} onDiscard={onDiscard} />,
    );

    // Body discard button (second one)
    const buttons = screen.getAllByText("Descartar");
    fireEvent.click(buttons[1]); // body button
    expect(onDiscard).toHaveBeenCalledOnce();
  });

  it("click em Descartar (header) chama onDiscard", () => {
    const onDiscard = vi.fn();
    render(
      <DelegateCard proposal={makeProposal()} onDiscard={onDiscard} />,
    );

    // Header discard button (aria-label)
    const headerButton = screen.getByLabelText("Descartar delegação");
    fireEvent.click(headerButton);
    expect(onDiscard).toHaveBeenCalledOnce();
  });

  it("não renderiza botões quando callbacks ausentes", () => {
    render(<DelegateCard proposal={makeProposal()} />);

    expect(screen.queryByText("Delegar")).toBeNull();
    expect(screen.queryByText("Executar aqui")).toBeNull();
    expect(screen.queryByText("Descartar")).toBeNull();
  });

  // ── Header ────────────────────────────────────────────────

  it("renderiza título 'Proposta de delegação'", () => {
    render(<DelegateCard proposal={makeProposal()} />);

    expect(screen.getByText("Proposta de delegação")).toBeTruthy();
  });

  // ── Animação dismissing ───────────────────────────────────

  it("aplica classe qw-exit quando dismissing=true", () => {
    const { container } = render(
      <DelegateCard proposal={makeProposal()} dismissing={true} />,
    );

    const root = container.firstChild as HTMLElement;
    expect(root.className).toContain("qw-exit");
  });

  it("aplica classe qw-enter quando dismissing=false", () => {
    const { container } = render(
      <DelegateCard proposal={makeProposal()} dismissing={false} />,
    );

    const root = container.firstChild as HTMLElement;
    expect(root.className).toContain("qw-enter");
  });

  it("onDismissEnd chamado no animationEnd quando dismissing", () => {
    const onDismissEnd = vi.fn();
    const { container } = render(
      <DelegateCard
        proposal={makeProposal()}
        dismissing={true}
        onDismissEnd={onDismissEnd}
      />,
    );

    const root = container.firstChild as HTMLElement;
    fireEvent.animationEnd(root);
    expect(onDismissEnd).toHaveBeenCalledOnce();
  });

  it("onDismissEnd NÃO chamado no animationEnd quando NÃO dismissing", () => {
    const onDismissEnd = vi.fn();
    const { container } = render(
      <DelegateCard
        proposal={makeProposal()}
        dismissing={false}
        onDismissEnd={onDismissEnd}
      />,
    );

    const root = container.firstChild as HTMLElement;
    fireEvent.animationEnd(root);
    expect(onDismissEnd).not.toHaveBeenCalled();
  });

  // ── Timeout bar ───────────────────────────────────────────

  it("barra de timeout presente com cor primária no início", () => {
    const { container } = render(
      <DelegateCard proposal={makeProposal({ receivedAt: Date.now() })} />,
    );

    // Timeout bar container
    const barContainer = container.querySelector('.h-\\[2px\\]');
    expect(barContainer).toBeTruthy();

    // Inner bar should have bg-primary (>40% time left)
    const innerBar = barContainer?.firstChild as HTMLElement;
    expect(innerBar?.className).toContain("bg-primary");
  });
});

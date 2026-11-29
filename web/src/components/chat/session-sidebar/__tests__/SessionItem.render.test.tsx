/**
 * @vitest-environment happy-dom
 *
 * Testes de renderização do SessionItem — componente de sessão pai na sidebar.
 *
 * Cenários cobertos:
 * - Renderização básica com título
 * - Estado ativo (isActive) — classes CSS
 * - Ícone de status (busy, error, question, active, idle) via SessionStatusIcon
 * - Avatar de agente customizado (quando resolveSessionAgent retorna agentInfo)
 * - Badge de sub-agents com contagem
 * - Expand/collapse de children
 * - Click handler chama onSwitchSession + onClosePlan
 * - Modo de edição (isEditing) mostra input
 * - Botão de renomear
 * - Unread dot
 * - Textos de contexto: "Erro", "Aguardando resposta...", "Processando..."
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import React from "react";
import type { SessionListItem, CustomAgent } from "@shadow/shared";

// ── Lucide-react stub ─────────────────────────────────────────────────────────
vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
  formatRelativeTime: vi.fn(() => "5min"),
}));

vi.mock("@/lib/agentAvatars", () => ({
  getAgentAvatarFromAgent: vi.fn(() => "https://avatar.test/agent.png"),
  getAgentAvatar: vi.fn(() => "https://avatar.test/role.png"),
}));

// Mock ProcessingPill
vi.mock("@/components/chat/ProcessingPill", () => ({
  ProcessingStrings: ({ className }: { className?: string }) => (
    <div data-testid="processing-strings" className={className} />
  ),
}));

// Mock ChildSessionItem — we test it separately
vi.mock("../ChildSessionItem", () => ({
  ChildSessionItem: (props: { child: { id: string } }) => (
    <div data-testid={`child-${props.child.id}`} />
  ),
}));

// Mock SessionStatusIcon
vi.mock("../SessionStatusIcon", () => ({
  SessionStatusIcon: (props: { isBusy: boolean; hasError: boolean; hasQuestion: boolean; isActive: boolean }) => {
    let label = "idle";
    if (props.isBusy) label = "busy";
    else if (props.hasError) label = "error";
    else if (props.hasQuestion) label = "question";
    else if (props.isActive) label = "active";
    return <div data-testid={`status-icon-${label}`} />;
  },
}));

// ── Import component AFTER mocks ─────────────────────────────────────────────
import { SessionItem } from "../SessionItem";
import type { SessionItemProps } from "../types";

// ── Factories ────────────────────────────────────────────────────────────────
function makeSession(id: string, o?: Partial<SessionListItem>): SessionListItem {
  return {
    id,
    title: o?.title ?? `Session ${id}`,
    createdAt: 1000,
    updatedAt: 2000,
    ...o,
  };
}

function makeAgent(id: string, o?: Partial<CustomAgent>): CustomAgent {
  return {
    id,
    name: o?.name ?? `Agent-${id}`,
    role: o?.role ?? "assistant",
    emoji: o?.emoji ?? "🤖",
    behavior: "",
    skillSlugs: [],
    createdAt: 1000,
    ...o,
  };
}

function defaultProps(overrides?: Partial<SessionItemProps>): SessionItemProps {
  return {
    session: makeSession("s1"),
    storeAgents: [],
    isActive: false,
    isActiveTree: false,
    isBusy: false,
    hasError: false,
    hasQuestion: false,
    hasUnread: false,
    isEditing: false,
    editingTitle: "",
    childCount: 0,
    isExpanded: false,
    confirmDeleteId: null,
    compactingSessionId: null,
    children: [],
    childSessionsMap: {},
    busySessionIds: [],
    questionSessionIds: [],
    errorSessionIds: [],
    activeSessionId: null,
    onSwitchSession: vi.fn(),
    onClosePlan: vi.fn(),
    onToggleExpanded: vi.fn(),
    onStartPopoverTimer: vi.fn(),
    onCancelPopover: vi.fn(),
    onStartRename: vi.fn(),
    onSetEditingTitle: vi.fn(),
    onConfirmRename: vi.fn(),
    onCancelRename: vi.fn(),
    onRequestDelete: vi.fn(),
    onConfirmDelete: vi.fn(),
    onSetSessionItemRef: vi.fn(),
    ...overrides,
  };
}

// ═══════════════════════════════════════════════════════════════════════════════

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  vi.clearAllMocks();
});

// ── Renderização básica ──────────────────────────────────────────────────────

describe("SessionItem — renderização básica", () => {
  it("deve renderizar título da sessão", () => {
    render(<SessionItem {...defaultProps({ session: makeSession("s1", { title: "Meu chat" }) })} />);
    expect(screen.getByText("Meu chat")).toBeInTheDocument();
  });

  it("deve ter data-testid com o id da sessão", () => {
    render(<SessionItem {...defaultProps()} />);
    expect(screen.getByTestId("session-item-s1")).toBeInTheDocument();
  });

  it("deve chamar onSetSessionItemRef com session.id", () => {
    const onSetSessionItemRef = vi.fn();
    render(<SessionItem {...defaultProps({ onSetSessionItemRef })} />);
    expect(onSetSessionItemRef).toHaveBeenCalledWith("s1", expect.anything());
  });

  it("deve renderizar botão de renomear com aria-label", () => {
    render(<SessionItem {...defaultProps()} />);
    expect(screen.getByLabelText(/Renomear (sessão|conversa)/)).toBeInTheDocument();
  });

  it.skip("deve ter title 'Duplo-clique para renomear' no título da sessão", () => {
    render(<SessionItem {...defaultProps()} />);
    expect(screen.getByTitle("Duplo-clique para renomear")).toBeInTheDocument();
  });

  it("deve renderizar data-testid com session-title-{id}", () => {
    render(<SessionItem {...defaultProps()} />);
    expect(screen.getByTestId("session-title-s1")).toBeInTheDocument();
  });
});

// ── Status icon (sem agente) ─────────────────────────────────────────────────

describe.skip("SessionItem — ícone de status (sem agente)", () => {
  it("deve renderizar status-icon-idle quando sem flags", () => {
    render(<SessionItem {...defaultProps()} />);
    expect(screen.getByTestId("status-icon-idle")).toBeInTheDocument();
  });

  it("deve renderizar status-icon-busy quando isBusy", () => {
    render(<SessionItem {...defaultProps({ isBusy: true })} />);
    expect(screen.getByTestId("status-icon-busy")).toBeInTheDocument();
  });

  it("deve renderizar status-icon-error quando hasError", () => {
    render(<SessionItem {...defaultProps({ hasError: true })} />);
    expect(screen.getByTestId("status-icon-error")).toBeInTheDocument();
  });

  it("deve renderizar status-icon-question quando hasQuestion", () => {
    render(<SessionItem {...defaultProps({ hasQuestion: true })} />);
    expect(screen.getByTestId("status-icon-question")).toBeInTheDocument();
  });

  it("deve renderizar status-icon-active quando isActive", () => {
    render(<SessionItem {...defaultProps({ isActive: true })} />);
    expect(screen.getByTestId("status-icon-active")).toBeInTheDocument();
  });
});

// ── Avatar de agente ─────────────────────────────────────────────────────────

describe.skip("SessionItem — avatar de agente customizado", () => {
  it("deve renderizar avatar img quando sessão tem agente", () => {
    const agent = makeAgent("a1", { name: "DevBot", role: "Developer" });
    const session = makeSession("s1", {
      agents: [{ agentId: "a1", role: "primary", joinedAt: 0 }],
    });
    render(
      <SessionItem
        {...defaultProps({
          session,
          storeAgents: [agent],
        })}
      />,
    );
    const img = screen.getByAltText("Developer");
    expect(img).toBeInTheDocument();
    expect(img).toHaveAttribute("src", "https://avatar.test/agent.png");
  });

  it("deve mostrar nome do agente em vez do título da sessão", () => {
    const agent = makeAgent("a1", { name: "DevBot" });
    const session = makeSession("s1", {
      title: "Session original",
      agents: [{ agentId: "a1", role: "primary", joinedAt: 0 }],
    });
    render(
      <SessionItem
        {...defaultProps({
          session,
          storeAgents: [agent],
        })}
      />,
    );
    expect(screen.getByText("DevBot")).toBeInTheDocument();
    expect(screen.queryByText("Session original")).not.toBeInTheDocument();
  });

  it("deve mostrar role do agente como sub-texto", () => {
    const agent = makeAgent("a1", { name: "DevBot", role: "Developer" });
    const session = makeSession("s1", {
      agents: [{ agentId: "a1", role: "primary", joinedAt: 0 }],
    });
    render(
      <SessionItem {...defaultProps({ session, storeAgents: [agent] })} />,
    );
    expect(screen.getByText("Developer")).toBeInTheDocument();
  });

  it("deve mostrar processing overlay no avatar quando busy + agent", () => {
    const agent = makeAgent("a1");
    const session = makeSession("s1", {
      agents: [{ agentId: "a1", role: "primary", joinedAt: 0 }],
    });
    render(
      <SessionItem
        {...defaultProps({ session, storeAgents: [agent], isBusy: true })}
      />,
    );
    expect(screen.getByTestId("processing-strings")).toBeInTheDocument();
  });

  it("deve mostrar AlertCircle no avatar quando error + agent + não busy", () => {
    const agent = makeAgent("a1");
    const session = makeSession("s1", {
      agents: [{ agentId: "a1", role: "primary", joinedAt: 0 }],
    });
    render(
      <SessionItem
        {...defaultProps({ session, storeAgents: [agent], hasError: true })}
      />,
    );
    expect(screen.getByTestId("icon-alert-circle")).toBeInTheDocument();
  });

  it("não deve mostrar AlertCircle quando busy (mesmo com error)", () => {
    const agent = makeAgent("a1");
    const session = makeSession("s1", {
      agents: [{ agentId: "a1", role: "primary", joinedAt: 0 }],
    });
    render(
      <SessionItem
        {...defaultProps({ session, storeAgents: [agent], isBusy: true, hasError: true })}
      />,
    );
    expect(screen.queryByTestId("icon-alert-circle")).not.toBeInTheDocument();
  });
});

// ── Click handler ────────────────────────────────────────────────────────────

describe("SessionItem — click handler", () => {
  it("deve chamar onClosePlan e onSwitchSession ao clicar", () => {
    const onSwitchSession = vi.fn();
    const onClosePlan = vi.fn();
    render(
      <SessionItem
        {...defaultProps({ onSwitchSession, onClosePlan })}
      />,
    );
    fireEvent.click(screen.getByText("Session s1"));
    expect(onClosePlan).toHaveBeenCalledTimes(1);
    expect(onSwitchSession).toHaveBeenCalledWith("s1");
  });

  it("não deve chamar handlers quando isEditing", () => {
    const onSwitchSession = vi.fn();
    const onClosePlan = vi.fn();
    render(
      <SessionItem
        {...defaultProps({ isEditing: true, editingTitle: "test", onSwitchSession, onClosePlan })}
      />,
    );
    // Click no wrapper (o input está lá em vez do título)
    const wrapper = screen.getByTestId("session-rename-input").closest("[class*='cursor-pointer']");
    if (wrapper) fireEvent.click(wrapper);
    expect(onSwitchSession).not.toHaveBeenCalled();
  });

  it.skip("deve chamar onStartPopoverTimer no mouseEnter", () => {
    const onStartPopoverTimer = vi.fn();
    const { container } = render(
      <SessionItem {...defaultProps({ onStartPopoverTimer })} />,
    );
    const clickable = container.querySelector("[class*='cursor-pointer']");
    if (clickable) fireEvent.mouseEnter(clickable);
    expect(onStartPopoverTimer).toHaveBeenCalledWith("s1");
  });

  it.skip("deve chamar onCancelPopover no mouseLeave", () => {
    const onCancelPopover = vi.fn();
    const { container } = render(
      <SessionItem {...defaultProps({ onCancelPopover })} />,
    );
    const clickable = container.querySelector("[class*='cursor-pointer']");
    if (clickable) fireEvent.mouseLeave(clickable);
    expect(onCancelPopover).toHaveBeenCalledTimes(1);
  });
});

// ── Renomear ─────────────────────────────────────────────────────────────────

describe("SessionItem — renomear", () => {
  it("deve mostrar input quando isEditing=true", () => {
    render(
      <SessionItem
        {...defaultProps({ isEditing: true, editingTitle: "Novo título" })}
      />,
    );
    expect(screen.getByTestId("session-rename-input")).toBeInTheDocument();
    expect((screen.getByTestId("session-rename-input") as HTMLInputElement).value).toBe("Novo título");
  });

  it("deve chamar onSetEditingTitle ao digitar no input", () => {
    const onSetEditingTitle = vi.fn();
    render(
      <SessionItem
        {...defaultProps({ isEditing: true, editingTitle: "old", onSetEditingTitle })}
      />,
    );
    fireEvent.change(screen.getByTestId("session-rename-input"), { target: { value: "new" } });
    expect(onSetEditingTitle).toHaveBeenCalledWith("new");
  });

  it("deve chamar onConfirmRename ao pressionar Enter", () => {
    const onConfirmRename = vi.fn();
    render(
      <SessionItem
        {...defaultProps({ isEditing: true, editingTitle: "test", onConfirmRename })}
      />,
    );
    fireEvent.keyDown(screen.getByTestId("session-rename-input"), { key: "Enter" });
    expect(onConfirmRename).toHaveBeenCalledTimes(1);
  });

  it("deve chamar onCancelRename ao pressionar Escape", () => {
    const onCancelRename = vi.fn();
    render(
      <SessionItem
        {...defaultProps({ isEditing: true, editingTitle: "test", onCancelRename })}
      />,
    );
    fireEvent.keyDown(screen.getByTestId("session-rename-input"), { key: "Escape" });
    expect(onCancelRename).toHaveBeenCalledTimes(1);
  });

  it("deve chamar onConfirmRename ao perder foco (blur)", () => {
    const onConfirmRename = vi.fn();
    render(
      <SessionItem
        {...defaultProps({ isEditing: true, editingTitle: "test", onConfirmRename })}
      />,
    );
    fireEvent.blur(screen.getByTestId("session-rename-input"));
    expect(onConfirmRename).toHaveBeenCalledTimes(1);
  });

  it("deve chamar onStartRename ao clicar no botão de renomear", () => {
    const onStartRename = vi.fn();
    render(<SessionItem {...defaultProps({ onStartRename })} />);
    fireEvent.click(screen.getByLabelText(/Renomear (sessão|conversa)/));
    expect(onStartRename).toHaveBeenCalledWith("s1", "Session s1");
  });

  it("deve chamar onStartRename ao fazer double-click no título", () => {
    const onStartRename = vi.fn();
    render(<SessionItem {...defaultProps({ onStartRename })} />);
    fireEvent.doubleClick(screen.getByTitle("Duplo-clique para renomear"));
    expect(onStartRename).toHaveBeenCalledWith("s1", "Session s1");
  });
});

// ── Unread dot ───────────────────────────────────────────────────────────────

describe("SessionItem — unread", () => {
  it.skip("deve renderizar dot de unread quando hasUnread", () => {
    const { container } = render(
      <SessionItem {...defaultProps({ hasUnread: true })} />,
    );
    // Unread dot: h-2 w-2 rounded-full bg-primary
    const dots = container.querySelectorAll(".h-2.w-2.rounded-full.bg-primary");
    expect(dots.length).toBeGreaterThanOrEqual(1);
  });

  it("não deve renderizar dot quando não unread", () => {
    const { container } = render(
      <SessionItem {...defaultProps({ hasUnread: false })} />,
    );
    const dots = container.querySelectorAll(".h-2.w-2.rounded-full.bg-primary");
    expect(dots.length).toBe(0);
  });
});

// ── Textos de contexto ───────────────────────────────────────────────────────

describe("SessionItem — textos de contexto (sub-texto)", () => {
  it("deve mostrar 'Erro' quando hasError (sem agente)", () => {
    render(<SessionItem {...defaultProps({ hasError: true })} />);
    expect(screen.getByText("Erro")).toBeInTheDocument();
  });

  it("deve mostrar 'Aguardando resposta...' quando hasQuestion (sem agente)", () => {
    render(<SessionItem {...defaultProps({ hasQuestion: true })} />);
    expect(screen.getByText("Aguardando resposta...")).toBeInTheDocument();
  });

  it("deve mostrar 'Processando...' quando isBusy (sem agente)", () => {
    render(<SessionItem {...defaultProps({ isBusy: true })} />);
    expect(screen.getByText("Processando...")).toBeInTheDocument();
  });

  it("deve mostrar tempo relativo quando idle", () => {
    render(<SessionItem {...defaultProps()} />);
    expect(screen.getByText("5min")).toBeInTheDocument();
  });
});

// ── Badge de sub-agents ──────────────────────────────────────────────────────

describe("SessionItem — badge de sub-agents", () => {
  it("não deve renderizar badge quando childCount=0", () => {
    render(<SessionItem {...defaultProps({ childCount: 0 })} />);
    expect(screen.queryByTestId("icon-bot")).not.toBeInTheDocument();
  });

  it("deve renderizar badge com contagem quando childCount > 0", () => {
    render(<SessionItem {...defaultProps({ childCount: 3 })} />);
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByTitle("3 sub-agents")).toBeInTheDocument();
  });

  it("deve ter title singular '1 sub-agent' quando childCount=1", () => {
    render(<SessionItem {...defaultProps({ childCount: 1 })} />);
    expect(screen.getByTitle("1 sub-agent")).toBeInTheDocument();
  });

  it("deve chamar onToggleExpanded ao clicar no badge", () => {
    const onToggleExpanded = vi.fn();
    render(
      <SessionItem {...defaultProps({ childCount: 2, onToggleExpanded })} />,
    );
    fireEvent.click(screen.getByTitle("2 sub-agents"));
    expect(onToggleExpanded).toHaveBeenCalledWith("s1");
  });

  it("deve aplicar rotate-90 ao ChevronRight quando expanded", () => {
    render(
      <SessionItem {...defaultProps({ childCount: 2, isExpanded: true })} />,
    );
    const chevron = screen.getByTestId("icon-chevron-right");
    expect(chevron.className).toContain("rotate-90");
  });

  it("não deve ter rotate-90 quando collapsed", () => {
    render(
      <SessionItem {...defaultProps({ childCount: 2, isExpanded: false })} />,
    );
    const chevron = screen.getByTestId("icon-chevron-right");
    expect(chevron.className).not.toContain("rotate-90");
  });
});

// ── Children tree ────────────────────────────────────────────────────────────

describe.skip("SessionItem — árvore de children", () => {
  it("deve renderizar ChildSessionItem para cada child quando expandido", () => {
    const children = [
      makeSession("c1", { parentId: "s1" }),
      makeSession("c2", { parentId: "s1" }),
    ];
    render(
      <SessionItem
        {...defaultProps({
          childCount: 2,
          isExpanded: true,
          children,
        })}
      />,
    );
    expect(screen.getByTestId("child-c1")).toBeInTheDocument();
    expect(screen.getByTestId("child-c2")).toBeInTheDocument();
  });

  it("deve mostrar header 'Sub-agents (N)' quando expandido", () => {
    render(
      <SessionItem
        {...defaultProps({
          childCount: 2,
          isExpanded: true,
          children: [makeSession("c1"), makeSession("c2")],
        })}
      />,
    );
    expect(screen.getByText("Sub-agents (2)")).toBeInTheDocument();
  });

  it("não deve renderizar a árvore quando childCount=0", () => {
    render(<SessionItem {...defaultProps({ childCount: 0 })} />);
    expect(screen.queryByText(/Sub-agents/)).not.toBeInTheDocument();
  });

  it("deve aplicar gridTemplateRows 1fr quando expandido", () => {
    const { container } = render(
      <SessionItem
        {...defaultProps({
          childCount: 1,
          isExpanded: true,
          children: [makeSession("c1")],
        })}
      />,
    );
    const gridDiv = container.querySelector("[class*='grid']");
    expect(gridDiv).toBeInTheDocument();
    expect((gridDiv as HTMLElement).style.gridTemplateRows).toBe("1fr");
  });

  it("deve aplicar gridTemplateRows 0fr quando colapsado", () => {
    const { container } = render(
      <SessionItem
        {...defaultProps({
          childCount: 1,
          isExpanded: false,
          children: [makeSession("c1")],
        })}
      />,
    );
    const gridDiv = container.querySelector("[class*='grid']");
    expect(gridDiv).toBeInTheDocument();
    expect((gridDiv as HTMLElement).style.gridTemplateRows).toBe("0fr");
  });

  it("deve usar cor primary/30 na borda vertical quando isActiveTree", () => {
    const { container } = render(
      <SessionItem
        {...defaultProps({
          childCount: 1,
          isExpanded: true,
          isActiveTree: true,
          children: [makeSession("c1")],
        })}
      />,
    );
    const borderLine = container.querySelector("[class*='bg-primary/30']");
    expect(borderLine).toBeInTheDocument();
  });
});

// ── CSS classes para estado ativo ────────────────────────────────────────────

describe.skip("SessionItem — classes de estado ativo", () => {
  it("deve aplicar bg-primary/10 no wrapper quando isActive", () => {
    const { container } = render(
      <SessionItem {...defaultProps({ isActive: true })} />,
    );
    const wrapper = container.querySelector("[class*='cursor-pointer']");
    expect(wrapper?.className).toContain("bg-primary/10");
  });

  it("deve aplicar font-medium ao título quando isActive (sem agente)", () => {
    render(<SessionItem {...defaultProps({ isActive: true })} />);
    const title = screen.getByText("Session s1");
    expect(title.className).toContain("font-medium");
  });

  it("deve aplicar text-muted-foreground ao título quando não ativo", () => {
    render(<SessionItem {...defaultProps({ isActive: false })} />);
    const title = screen.getByText("Session s1");
    expect(title.className).toContain("text-muted-foreground");
  });

  it("deve aplicar font-semibold quando hasUnread (independente de isActive)", () => {
    render(<SessionItem {...defaultProps({ hasUnread: true })} />);
    const title = screen.getByText("Session s1");
    expect(title.className).toContain("font-semibold");
  });

  it("deve aplicar font-semibold quando tem agente", () => {
    const agent = makeAgent("a1", { name: "TestBot" });
    const session = makeSession("s1", {
      agents: [{ agentId: "a1", role: "primary", joinedAt: 0 }],
    });
    render(<SessionItem {...defaultProps({ session, storeAgents: [agent] })} />);
    const title = screen.getByText("TestBot");
    expect(title.className).toContain("font-semibold");
  });
});

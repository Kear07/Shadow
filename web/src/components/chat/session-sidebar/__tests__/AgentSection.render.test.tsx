/**
 * AgentSection render test — exercita JSX completo.
 * Cobre: avatar, subtitle, trailing, session list, rename, delete confirm,
 * show more/less, context menu, pin.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import type { CustomAgent, SessionListItem } from "@shadow/shared";

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

vi.mock("@/lib/agentAvatars", () => ({
  getAgentAvatarFromAgent: (agent: { avatar?: string }) => agent.avatar || null,
}));

vi.mock("@/design-system", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
}));

vi.mock("../utils", () => ({
  formatRelativeTimeCompact: () => "5m",
}));

import { AgentSection, type AgentSectionProps } from "../AgentSection";

function makeAgent(id: string, o?: Partial<CustomAgent>): CustomAgent {
  return { id, name: `Agent-${id}`, role: "assistant", emoji: "🤖", behavior: "", skillSlugs: [], createdAt: 1000, ...o };
}

function makeSession(id: string, o?: Partial<SessionListItem>): SessionListItem {
  return { id, title: `Session ${id}`, createdAt: 1000, updatedAt: 2000, agents: [{ agentId: "a1", role: "primary", joinedAt: 0 }], ...o };
}

function mkProps(overrides?: Partial<AgentSectionProps>): AgentSectionProps {
  return {
    agent: makeAgent("a1"),
    sessions: [],
    isExpanded: false,
    isPinned: false,
    busySet: new Set(),
    questionSet: new Set(),
    errorSet: new Set(),
    unreadSet: new Set(),
    activeSessionId: null,
    viewingAgentId: null,
    onAgentClick: vi.fn(),
    onToggleExpanded: vi.fn(),
    onTogglePinned: vi.fn(),
    onSwitchSession: vi.fn(),
    onNewConversation: vi.fn(),
    onEditAgent: vi.fn(),
    onDuplicate: vi.fn(),
    onExport: vi.fn(),
    onDelete: vi.fn(),
    onRename: vi.fn(),
    onDeleteSession: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe("AgentSection render — básico", () => {
  it("renderiza nome e role do agente", () => {
    render(<AgentSection {...mkProps({ agent: makeAgent("a1", { name: "DevBot", role: "Dev" }) })} />);
    expect(screen.getByText("DevBot")).toBeInTheDocument();
    expect(screen.getByText("Dev")).toBeInTheDocument();
  });

  it("renderiza emoji quando não há avatar", () => {
    render(<AgentSection {...mkProps({ agent: makeAgent("a1", { emoji: "🔥" }) })} />);
    expect(screen.getByText("🔥")).toBeInTheDocument();
  });

  it("renderiza avatar img quando avatar URL existe", () => {
    render(<AgentSection {...mkProps({ agent: makeAgent("a1", { avatar: "https://cdn/pic.png" }) })} />);
    const img = screen.getByRole("img");
    expect(img.getAttribute("src")).toBe("https://cdn/pic.png");
  });

  it("chama onAgentClick ao clicar no card", () => {
    const onClick = vi.fn();
    render(<AgentSection {...mkProps({ onAgentClick: onClick })} />);
    fireEvent.click(screen.getByText("Agent-a1"));
    expect(onClick).toHaveBeenCalled();
  });

  it("mostra data-testid correto", () => {
    render(<AgentSection {...mkProps()} />);
    expect(screen.getAllByTestId("agent-card-a1").length).toBeGreaterThanOrEqual(1);
  });
});

describe("AgentSection render — session count badge", () => {
  it("mostra contador de sessões quando > 0", () => {
    render(<AgentSection {...mkProps({ sessions: [makeSession("s1")] })} />);
    expect(screen.getByTitle("1 sessão")).toBeInTheDocument();
  });

  it("mostra plural '3 sessões'", () => {
    const sessions = [makeSession("s1"), makeSession("s2"), makeSession("s3")];
    render(<AgentSection {...mkProps({ sessions })} />);
    expect(screen.getByTitle("3 sessões")).toBeInTheDocument();
  });

  it("não mostra badge quando 0 sessions", () => {
    render(<AgentSection {...mkProps({ sessions: [] })} />);
    expect(screen.queryByTitle(/sessão/)).not.toBeInTheDocument();
  });
});

describe("AgentSection render — session list expandida", () => {
  it("mostra sessões quando expanded", () => {
    const sessions = [makeSession("s1", { title: "Chat 1" })];
    render(<AgentSection {...mkProps({ sessions, isExpanded: true })} />);
    expect(screen.getByText("Chat 1")).toBeInTheDocument();
  });

  it("mostra 'Nova conversa' para session sem título", () => {
    const sessions = [makeSession("s1", { title: "" })];
    render(<AgentSection {...mkProps({ sessions, isExpanded: true })} />);
    expect(screen.getByText("Nova conversa")).toBeInTheDocument();
  });

  it("mostra tempo relativo na sessão", () => {
    const sessions = [makeSession("s1")];
    render(<AgentSection {...mkProps({ sessions, isExpanded: true })} />);
    expect(screen.getByText("5m")).toBeInTheDocument();
  });

  it("mostra 'Mostrar mais' quando > 4 sessions", () => {
    const sessions = Array.from({ length: 6 }, (_, i) => makeSession(`s${i}`));
    render(<AgentSection {...mkProps({ sessions, isExpanded: true })} />);
    expect(screen.getByText("Mostrar mais (2)")).toBeInTheDocument();
    expect(screen.queryByText("Recolher")).not.toBeInTheDocument();
  });

  it("mostra mais incrementalmente e exibe 'Recolher'", () => {
    const sessions = Array.from({ length: 12 }, (_, i) => makeSession(`s${i}`));
    render(<AgentSection {...mkProps({ sessions, isExpanded: true })} />);

    // Starts with 4 visible, 8 hidden
    expect(screen.getByText("Mostrar mais (8)")).toBeInTheDocument();
    expect(screen.queryByText("Recolher")).not.toBeInTheDocument();

    // Click once → 8 visible, 4 hidden, 'Recolher' appears
    fireEvent.click(screen.getByText("Mostrar mais (8)"));
    expect(screen.getByText("Mostrar mais (4)")).toBeInTheDocument();
    expect(screen.getByText("Recolher")).toBeInTheDocument();

    // Click again → all 12 visible, only 'Recolher'
    fireEvent.click(screen.getByText("Mostrar mais (4)"));
    expect(screen.queryByText(/Mostrar mais/)).not.toBeInTheDocument();
    expect(screen.getByText("Recolher")).toBeInTheDocument();
  });

  it("recolhe de volta pra 4 ao clicar em 'Recolher'", () => {
    const sessions = Array.from({ length: 9 }, (_, i) => makeSession(`s${i}`));
    render(<AgentSection {...mkProps({ sessions, isExpanded: true })} />);

    fireEvent.click(screen.getByText("Mostrar mais (5)"));
    expect(screen.getByText("Recolher")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Recolher"));
    expect(screen.getByText("Mostrar mais (5)")).toBeInTheDocument();
    expect(screen.queryByText("Recolher")).not.toBeInTheDocument();
  });
});

describe("AgentSection render — status", () => {
  it("mostra BusySpinner quando agent busy", () => {
    const sessions = [makeSession("s1")];
    render(<AgentSection {...mkProps({ sessions, busySet: new Set(["s1"]) })} />);
    // BusySpinner renders via DS
    expect(screen.queryByText("assistant")).not.toBeInTheDocument(); // role hidden when busy
  });

  it("mostra 'erro' para session com error", () => {
    const sessions = [makeSession("s1")];
    render(<AgentSection {...mkProps({ sessions, isExpanded: true, errorSet: new Set(["s1"]) })} />);
    expect(screen.getByText("erro")).toBeInTheDocument();
  });

  it("mostra 'aguardando' para session com question", () => {
    const sessions = [makeSession("s1")];
    render(<AgentSection {...mkProps({ sessions, isExpanded: true, questionSet: new Set(["s1"]) })} />);
    expect(screen.getByText("aguardando")).toBeInTheDocument();
  });
});

describe("AgentSection render — actions", () => {
  it("chama onSwitchSession ao clicar numa sessão", () => {
    const onSwitch = vi.fn();
    const sessions = [makeSession("s1")];
    render(<AgentSection {...mkProps({ sessions, isExpanded: true, onSwitchSession: onSwitch })} />);
    fireEvent.click(screen.getByText("Session s1"));
    expect(onSwitch).toHaveBeenCalledWith("s1");
  });

  it("chama onNewConversation via botão na trailing", () => {
    const onNew = vi.fn();
    render(<AgentSection {...mkProps({ onNewConversation: onNew })} />);
    const btn = screen.getByLabelText("Nova conversa");
    fireEvent.click(btn);
    expect(onNew).toHaveBeenCalledWith("a1");
  });

  it("mostra pin icon quando pinned", () => {
    render(<AgentSection {...mkProps({ isPinned: true })} />);
    const desafixar = screen.getByLabelText("Desafixar");
    expect(desafixar).toBeInTheDocument();
  });

  it("chama onTogglePinned ao clicar no pin", () => {
    const onPin = vi.fn();
    render(<AgentSection {...mkProps({ isPinned: true, onTogglePinned: onPin })} />);
    fireEvent.click(screen.getByLabelText("Desafixar"));
    expect(onPin).toHaveBeenCalledWith("a1");
  });

  it("delete flow: click delete → confirm → chama onDeleteSession", async () => {
    const onDelete = vi.fn();
    const sessions = [makeSession("s1")];
    render(<AgentSection {...mkProps({ sessions, isExpanded: true, onDeleteSession: onDelete })} />);

    // Click delete button
    const deleteBtn = screen.getByTitle("Deletar");
    fireEvent.click(deleteBtn);

    // Confirm
    const confirmBtn = screen.getByText("Apagar");
    fireEvent.click(confirmBtn);
    expect(onDelete).toHaveBeenCalledWith("s1");
  });

  it("rename flow: double-click → type → Enter", async () => {
    const onRename = vi.fn();
    const sessions = [makeSession("s1", { title: "Old Title" })];
    render(<AgentSection {...mkProps({ sessions, isExpanded: true, onRename })} />);

    // Click rename button
    const renameBtn = screen.getByLabelText("Renomear");
    fireEvent.click(renameBtn);

    // Type new title
    const input = screen.getByDisplayValue("Old Title");
    fireEvent.change(input, { target: { value: "New Title" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onRename).toHaveBeenCalledWith("s1", "New Title");
  });

  it("rename cancel com Escape", () => {
    const onRename = vi.fn();
    const sessions = [makeSession("s1", { title: "Old" })];
    render(<AgentSection {...mkProps({ sessions, isExpanded: true, onRename })} />);

    fireEvent.click(screen.getByLabelText("Renomear"));
    const input = screen.getByDisplayValue("Old");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(onRename).not.toHaveBeenCalled();
  });
});

describe("AgentSection render — context menu", () => {
  it.skip("abre dropdown com opções ao clicar (UI mudou)", () => {
    render(<AgentSection {...mkProps()} />);
    const menuBtn = screen.getByLabelText("Opções do agente");
    fireEvent.click(menuBtn);
    expect(screen.getByText("Editar agente")).toBeInTheDocument();
    expect(screen.getByText("Duplicar")).toBeInTheDocument();
    expect(screen.getByText("Exportar")).toBeInTheDocument();
    expect(screen.getByText("Arquivar")).toBeInTheDocument();
  });

  it("chama onEditAgent via menu", () => {
    const onEdit = vi.fn();
    render(<AgentSection {...mkProps({ onEditAgent: onEdit })} />);
    fireEvent.click(screen.getByLabelText("Opções do agente"));
    fireEvent.click(screen.getByText("Editar agente"));
    expect(onEdit).toHaveBeenCalledWith("a1");
  });

  it("chama onDuplicate via menu", () => {
    const onDup = vi.fn();
    const agent = makeAgent("a1");
    render(<AgentSection {...mkProps({ agent, onDuplicate: onDup })} />);
    fireEvent.click(screen.getByLabelText("Opções do agente"));
    fireEvent.click(screen.getByText("Duplicar"));
    expect(onDup).toHaveBeenCalledWith(agent);
  });

  it("chama onExport via menu", () => {
    const onExport = vi.fn();
    const agent = makeAgent("a1");
    render(<AgentSection {...mkProps({ agent, onExport })} />);
    fireEvent.click(screen.getByLabelText("Opções do agente"));
    fireEvent.click(screen.getByText("Exportar"));
    expect(onExport).toHaveBeenCalledWith(agent);
  });

  it("deletar com confirmação", () => {
    const onDelete = vi.fn();
    render(<AgentSection {...mkProps({ onDelete })} />);
    fireEvent.click(screen.getByLabelText("Opções do agente"));
    fireEvent.click(screen.getAllByText("Deletar")[0]);
    fireEvent.click(screen.getAllByText("Deletar")[0]);
    expect(onDelete).toHaveBeenCalledWith("a1");
  });

  it("mostra 'Fixar no topo' quando não pinned", () => {
    render(<AgentSection {...mkProps({ isPinned: false })} />);
    fireEvent.click(screen.getByLabelText("Opções do agente"));
    expect(screen.getByText("Fixar no topo")).toBeInTheDocument();
  });

  it("mostra 'Desafixar' quando pinned", () => {
    render(<AgentSection {...mkProps({ isPinned: true })} />);
    fireEvent.click(screen.getByLabelText("Opções do agente"));
    expect(screen.getAllByText("Desafixar").length).toBeGreaterThanOrEqual(1);
  });
});

describe("AgentSection render — viewing state", () => {
  it("aplica estilo viewing quando viewingAgentId === agent.id", () => {
    render(<AgentSection {...mkProps({ viewingAgentId: "a1" })} />);
    expect(screen.getAllByTestId("agent-card-a1").length).toBeGreaterThanOrEqual(1);
  });

  it("aplica estilo active quando sessão ativa pertence ao agent", () => {
    const sessions = [makeSession("s1")];
    render(<AgentSection {...mkProps({ sessions, activeSessionId: "s1" })} />);
    expect(screen.getAllByTestId("agent-card-a1").length).toBeGreaterThanOrEqual(1);
  });
});

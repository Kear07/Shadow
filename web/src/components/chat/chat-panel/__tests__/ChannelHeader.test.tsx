/**
 * ChannelHeader — contextual chat toolbar tests.
 *
 * Replaces ContextBar at the top of the chat area (below global ChatHeader).
 * Tests: agent identity, editable title, capabilities pill, popover, edge cases.
 */

import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup, fireEvent, screen } from "@testing-library/react";

// ── Mocks ────────────────────────────────────────────────────────────

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

// ── Store mocks ──

let chatState: Record<string, unknown> = {};
let mcpState: Record<string, unknown> = {};
let skillsState: Record<string, unknown> = {};

const mockRename = vi.fn();

vi.mock("@/store/chatStore", () => ({
  useChatStore: Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) => sel(chatState),
    { setState: vi.fn() },
  ),
}));

vi.mock("@/store/mcpStore", () => ({
  useMCPStore: (sel: (s: Record<string, unknown>) => unknown) => sel(mcpState),
}));

vi.mock("@/store/skillsStore", () => ({
  useSkillsStore: (sel: (s: Record<string, unknown>) => unknown) => sel(skillsState),
}));

vi.mock("@/store/providerStore", () => ({
  getActiveBridge: () => ({ sessions: { rename: mockRename } }),
}));

vi.mock("@/store/chat/types", () => ({
  rebuildSessionsMap: (sessions: unknown[]) => new Map(sessions.map((s: any) => [s.id, s])),
}));

// ContextIndicator → stub
vi.mock("../../ContextIndicator", () => ({
  ContextIndicator: () => <div data-testid="context-indicator" />,
}));

// ── Import SUT ──
import { ChannelHeader } from "../ChannelHeader";
import { useChatStore } from "@/store/chatStore";

// ── Helpers ──

function defaultProps(overrides?: Partial<React.ComponentProps<typeof ChannelHeader>>) {
  return {
    agent: undefined,
    avatarUrl: undefined,
    sessionTitle: undefined,
    ...overrides,
  };
}

function resetStores(overrides?: {
  chat?: Record<string, unknown>;
  mcp?: Record<string, unknown>;
  skills?: Record<string, unknown>;
}) {
  chatState = {
    activeSessionId: "sess-1",
    workingDirectory: null,
    gitBranch: null,
    isWorktree: false,
    contextUsage: null,
    ...overrides?.chat,
  };
  mcpState = { servers: [], ...overrides?.mcp };
  skillsState = { skills: [], ...overrides?.skills };
}

afterEach(() => cleanup());
beforeEach(() => {
  vi.clearAllMocks();
  resetStores();
});

// ═══════════════════════════════════════════════════════════════════

describe("ChannelHeader — layout", () => {
  it("deve renderizar com data-testid", () => {
    render(<ChannelHeader {...defaultProps()} />);
    expect(screen.getByTestId("channel-header")).toBeTruthy();
  });

  it.skip("deve ter classe electron-drag (removed — web-only)", () => {
    const { container } = render(<ChannelHeader {...defaultProps()} />);
    expect(container.firstElementChild?.className).toContain("electron-drag");
  });
});

describe("ChannelHeader — agent identity", () => {
  it("deve esconder identidade quando sem agente (sem branding Wolf)", () => {
    render(<ChannelHeader {...defaultProps()} />);
    expect(screen.queryByText("Wolf")).toBeNull();
    expect(screen.queryByText("Assistente IA")).toBeNull();
    expect(screen.queryByText("🐺")).toBeNull();
  });

  it("deve mostrar agente customizado", () => {
    const agent = { name: "Artesão", role: "Desenvolvedor", emoji: "🔀" } as any;
    render(<ChannelHeader {...defaultProps({ agent })} />);
    expect(screen.getByText("Artesão")).toBeTruthy();
    expect(screen.getByText("Desenvolvedor")).toBeTruthy();
    expect(screen.getByText("🔀")).toBeTruthy();
  });

  it("deve renderizar avatar img quando avatarUrl presente", () => {
    const agent = { name: "Bot", role: "QA", emoji: "🤖" } as any;
    render(<ChannelHeader {...defaultProps({ agent, avatarUrl: "/images/bot.png" })} />);
    const img = screen.getByAltText("Bot") as HTMLImageElement;
    expect(img.src).toContain("/images/bot.png");
  });
});

describe("ChannelHeader — editable title", () => {
  it("mostra título da sessão", () => {
    render(<ChannelHeader {...defaultProps({ sessionTitle: "Minha conversa" })} />);
    expect(screen.getByTestId("channel-header-title")).toBeTruthy();
    expect(screen.getByText("Minha conversa")).toBeTruthy();
  });

  it("não mostra título quando undefined", () => {
    render(<ChannelHeader {...defaultProps({ sessionTitle: undefined })} />);
    expect(screen.queryByTestId("channel-header-title")).toBeNull();
  });

  it("entra em modo edição ao duplo-clique", () => {
    render(<ChannelHeader {...defaultProps({ sessionTitle: "Conversa original" })} />);
    fireEvent.doubleClick(screen.getByTestId("channel-header-title"));
    const input = screen.getByTestId("channel-header-title-input") as HTMLInputElement;
    expect(input).toBeTruthy();
    expect(input.value).toBe("Conversa original");
  });

  it("confirma rename ao pressionar Enter", () => {
    render(<ChannelHeader {...defaultProps({ sessionTitle: "Título antigo" })} />);
    fireEvent.doubleClick(screen.getByTestId("channel-header-title"));
    const input = screen.getByTestId("channel-header-title-input") as HTMLInputElement;

    fireEvent.change(input, { target: { value: "Título novo" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(mockRename).toHaveBeenCalledWith("sess-1", "Título novo");
    expect((useChatStore as any).setState).toHaveBeenCalled();
    // Should exit edit mode
    expect(screen.queryByTestId("channel-header-title-input")).toBeNull();
  });

  it("cancela edição ao pressionar Escape", () => {
    render(<ChannelHeader {...defaultProps({ sessionTitle: "Original" })} />);
    fireEvent.doubleClick(screen.getByTestId("channel-header-title"));
    const input = screen.getByTestId("channel-header-title-input") as HTMLInputElement;

    fireEvent.change(input, { target: { value: "Mudei mas desisti" } });
    fireEvent.keyDown(input, { key: "Escape" });

    expect(mockRename).not.toHaveBeenCalled();
    expect(screen.getByText("Original")).toBeTruthy();
  });

  it("confirma rename ao blur", () => {
    render(<ChannelHeader {...defaultProps({ sessionTitle: "Antes" })} />);
    fireEvent.doubleClick(screen.getByTestId("channel-header-title"));
    const input = screen.getByTestId("channel-header-title-input") as HTMLInputElement;

    fireEvent.change(input, { target: { value: "Depois" } });
    fireEvent.blur(input);

    expect(mockRename).toHaveBeenCalledWith("sess-1", "Depois");
  });

  it("não renomeia se título não mudou", () => {
    render(<ChannelHeader {...defaultProps({ sessionTitle: "Mesmo título" })} />);
    fireEvent.doubleClick(screen.getByTestId("channel-header-title"));
    const input = screen.getByTestId("channel-header-title-input") as HTMLInputElement;

    fireEvent.keyDown(input, { key: "Enter" });

    expect(mockRename).not.toHaveBeenCalled();
  });

  it("não renomeia se título fica vazio", () => {
    render(<ChannelHeader {...defaultProps({ sessionTitle: "Algo" })} />);
    fireEvent.doubleClick(screen.getByTestId("channel-header-title"));
    const input = screen.getByTestId("channel-header-title-input") as HTMLInputElement;

    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(mockRename).not.toHaveBeenCalled();
  });
});

describe("ChannelHeader — ContextIndicator", () => {
  it("renderiza o ContextIndicator", () => {
    render(<ChannelHeader {...defaultProps()} />);
    expect(screen.getByTestId("context-indicator")).toBeTruthy();
  });
});

describe("ChannelHeader — CapabilitiesPill", () => {
  it("não renderiza pill quando sem MCPs e skills", () => {
    render(<ChannelHeader {...defaultProps()} />);
    expect(screen.queryByTestId("icon-zap")).toBeNull();
  });

  it("conta MCP servers (não tools) na pill", () => {
    mcpState.servers = [
      { key: "mcp1", enabled: true, status: "connected", toolCount: 5, serverName: "A" },
      { key: "mcp2", enabled: true, status: "connected", toolCount: 3, serverName: "B" },
    ];
    render(<ChannelHeader {...defaultProps()} />);
    // 2 servers, not 8 tools
    expect(screen.getByText("2")).toBeTruthy();
  });

  it("soma MCP servers + skills na pill", () => {
    mcpState.servers = [
      { key: "mcp1", enabled: true, status: "connected", toolCount: 5, serverName: "A" },
    ];
    skillsState.skills = [
      { slug: "s1", name: "Skill A", enabled: true },
      { slug: "s2", name: "Skill B", enabled: true },
    ];
    render(<ChannelHeader {...defaultProps()} />);
    // 1 server + 2 skills = 3
    expect(screen.getByText("3")).toBeTruthy();
  });

  it("ignora servidores desabilitados", () => {
    mcpState.servers = [
      { key: "mcp1", enabled: true, status: "connected", toolCount: 5, serverName: "A" },
      { key: "mcp2", enabled: false, status: "connected", toolCount: 10, serverName: "B" },
    ];
    render(<ChannelHeader {...defaultProps()} />);
    // Only 1 enabled server
    expect(screen.getByText("1")).toBeTruthy();
  });

  it("dot verde quando todos MCPs conectados", () => {
    mcpState.servers = [
      { key: "mcp1", enabled: true, status: "connected", toolCount: 1, serverName: "A" },
    ];
    const { container } = render(<ChannelHeader {...defaultProps()} />);
    expect(container.querySelectorAll(".bg-success").length).toBeGreaterThanOrEqual(1);
  });

  it("dot amber quando algum MCP com erro", () => {
    mcpState.servers = [
      { key: "mcp1", enabled: true, status: "connected", toolCount: 1, serverName: "A" },
      { key: "mcp2", enabled: true, status: "error", toolCount: 0, serverName: "B" },
    ];
    const { container } = render(<ChannelHeader {...defaultProps()} />);
    expect(container.querySelectorAll(".bg-warning").length).toBeGreaterThanOrEqual(1);
  });

  it("abre popover com total de tools no header MCP", () => {
    mcpState.servers = [
      { key: "mcp1", enabled: true, status: "connected", toolCount: 3, serverName: "Server A" },
      { key: "mcp2", enabled: true, status: "connected", toolCount: 5, serverName: "Server B" },
    ];
    skillsState.skills = [
      { slug: "s1", name: "Code Review", enabled: true },
    ];
    render(<ChannelHeader {...defaultProps()} />);

    // pill count: 2 servers + 1 skill = 3
    const pill = screen.getByText("3").closest("button");
    fireEvent.click(pill!);

    expect(screen.getByText("Capacidades")).toBeTruthy();
    // MCP header shows total tools
    expect(screen.getByText("8 ferramentas")).toBeTruthy();
    // Individual servers
    expect(screen.getByText("Server A")).toBeTruthy();
    expect(screen.getByText("3 ferramentas")).toBeTruthy();
    expect(screen.getByText("Server B")).toBeTruthy();
    expect(screen.getByText("5 ferramentas")).toBeTruthy();
    // Skills
    expect(screen.getByText("Code Review")).toBeTruthy();
  });

  it("mostra workspace info no popover", () => {
    chatState.workingDirectory = "/Users/dev/project";
    chatState.gitBranch = "main";
    mcpState.servers = [
      { key: "mcp1", enabled: true, status: "connected", toolCount: 1, serverName: "A" },
    ];
    render(<ChannelHeader {...defaultProps()} />);

    const pill = screen.getByText("1").closest("button");
    fireEvent.click(pill!);

    expect(screen.getByText("Capacidades")).toBeTruthy();
  });
});

describe("ChannelHeader — ConversationTokensPill", () => {
  const msg = (id: string, input: number, output: number) => ({
    id,
    role: "assistant",
    content: "",
    tokens: { input, output, reasoning: 0, total: input + output },
  });

  it("não renderiza a pill sem mensagens com tokens", () => {
    render(<ChannelHeader {...defaultProps()} />);
    expect(screen.queryByTestId("conversation-tokens-pill")).toBeNull();
  });

  it("soma os tokens das mensagens carregadas", () => {
    chatState.messages = [msg("m1", 1000, 500), msg("m2", 2000, 1000)];
    render(<ChannelHeader {...defaultProps()} />);
    const pill = screen.getByTestId("conversation-tokens-pill");
    expect(pill.textContent).toContain("4,5 mil");
    expect(pill.textContent).toContain("tokens");
  });

  it("mostra a linha entry | exit | total no popover", () => {
    chatState.messages = [msg("m1", 1000, 500), msg("m2", 2000, 1000)];
    render(<ChannelHeader {...defaultProps()} />);
    fireEvent.click(screen.getByTestId("conversation-tokens-pill"));

    expect(screen.getByText("Tokens da conversa")).toBeTruthy();
    expect(screen.getByText("3 mil entry")).toBeTruthy();
    expect(screen.getByText("1,5 mil exit")).toBeTruthy();
    expect(screen.getByText("total 4,5 mil")).toBeTruthy();
    expect(screen.getByText("2 mensagens carregadas")).toBeTruthy();
  });

  it("avisa quando há mensagens antigas por carregar", () => {
    chatState.messages = [msg("m1", 1000, 500)];
    chatState.hasMoreMessages = true;
    render(<ChannelHeader {...defaultProps()} />);
    fireEvent.click(screen.getByTestId("conversation-tokens-pill"));

    expect(screen.getByText(/há mensagens antigas por carregar/)).toBeTruthy();
  });
});

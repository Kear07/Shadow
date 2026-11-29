/**
 * ChannelHeader — testes complementares de cobertura.
 *
 * Cenários NÃO cobertos no teste principal:
 * - Agent sem role (emoji fallback "🤖" no avatar)
 * - Separador entre identidade e título presente
 * - Espaçador flex-1 quando sem sessionTitle
 * - CapabilitiesPill fecha com Escape
 * - CapabilitiesPill fecha ao clicar fora
 * - WorkspaceInfo com worktree exibe "worktree" label
 * - McpServerRow status: disconnected dot destructive
 * - Pill não renderiza quando pillCount === 0 (já coberto, mas edge)
 */

import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup, fireEvent, screen } from "@testing-library/react";

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

let chatState: Record<string, unknown> = {};
let mcpState: Record<string, unknown> = {};
let skillsState: Record<string, unknown> = {};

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
  getActiveBridge: () => ({ sessions: { rename: vi.fn() } }),
}));

vi.mock("@/store/chat/types", () => ({
  rebuildSessionsMap: (sessions: unknown[]) => new Map((sessions as any[]).map((s) => [s.id, s])),
}));

vi.mock("../../ContextIndicator", () => ({
  ContextIndicator: () => <div data-testid="context-indicator" />,
}));

import { ChannelHeader } from "../ChannelHeader";

function resetStores(overrides?: Record<string, Record<string, unknown>>) {
  chatState = {
    activeSessionId: "sess-1",
    workingDirectory: null,
    gitBranch: null,
    isWorktree: false,
    ...overrides?.chat,
  };
  mcpState = { servers: [], ...overrides?.mcp };
  skillsState = { skills: [], ...overrides?.skills };
}

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  resetStores();
});

describe("ChannelHeader — cobertura complementar", () => {
  it("agente sem role nem emoji exibe '🤖' fallback", () => {
    const agent = { name: "Bot Anon", role: "" } as any;
    render(<ChannelHeader agent={agent} avatarUrl={undefined} sessionTitle="Test" />);
    expect(screen.getByText("🤖")).toBeTruthy();
  });

  it("separador visível entre identidade e título", () => {
    const agent = { name: "Agent", role: "Dev", emoji: "🤖" } as any;
    const { container } = render(
      <ChannelHeader agent={agent} avatarUrl={undefined} sessionTitle="Minha conversa" />,
    );
    // Separador é um span com classes w-px h-4 bg-border
    const separators = container.querySelectorAll("span.w-px");
    expect(separators.length).toBeGreaterThanOrEqual(1);
  });

  it("CapabilitiesPill fecha ao pressionar Escape", () => {
    mcpState.servers = [
      { key: "mcp1", enabled: true, status: "connected", toolCount: 3, serverName: "S1" },
    ];
    render(<ChannelHeader agent={undefined} avatarUrl={undefined} sessionTitle={undefined} />);

    const pill = screen.getByText("1").closest("button");
    fireEvent.click(pill!);
    expect(screen.getByText("Capacidades")).toBeTruthy();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByText("Capacidades")).toBeNull();
  });

  it("CapabilitiesPill fecha ao clicar fora", () => {
    mcpState.servers = [
      { key: "mcp1", enabled: true, status: "connected", toolCount: 1, serverName: "S1" },
    ];
    render(<ChannelHeader agent={undefined} avatarUrl={undefined} sessionTitle={undefined} />);

    const pill = screen.getByText("1").closest("button");
    fireEvent.click(pill!);
    expect(screen.getByText("Capacidades")).toBeTruthy();

    // Clicar fora (mousedown no body)
    fireEvent.mouseDown(document.body);
    expect(screen.queryByText("Capacidades")).toBeNull();
  });

  it("WorkspaceInfo exibe 'worktree' label quando isWorktree=true", () => {
    chatState.workingDirectory = "/Users/dev/proj";
    chatState.gitBranch = "feat/my-feature";
    chatState.isWorktree = true;
    mcpState.servers = [
      { key: "mcp1", enabled: true, status: "connected", toolCount: 1, serverName: "S1" },
    ];

    render(<ChannelHeader agent={undefined} avatarUrl={undefined} sessionTitle={undefined} />);

    const pill = screen.getByText("1").closest("button");
    fireEvent.click(pill!);

    expect(screen.getByText("worktree")).toBeTruthy();
    expect(screen.getByText("feat/my-feature")).toBeTruthy();
  });

  it("McpServerRow status disconnected exibe dot destructive", () => {
    mcpState.servers = [
      { key: "mcp1", enabled: true, status: "disconnected", toolCount: 0, serverName: "Broken Server" },
    ];

    const { container } = render(
      <ChannelHeader agent={undefined} avatarUrl={undefined} sessionTitle={undefined} />,
    );

    const pill = screen.getByText("1").closest("button");
    fireEvent.click(pill!);

    expect(screen.getByText("Broken Server")).toBeTruthy();
    // Dot destructive na row do server
    const popover = document.querySelector('[class*="fixed"]');
    expect(popover?.querySelector(".bg-destructive")).toBeTruthy();
  });

  it("sem sessionTitle exibe espaçador flex-1", () => {
    const { container } = render(
      <ChannelHeader agent={undefined} avatarUrl={undefined} sessionTitle={undefined} />,
    );
    const spacer = container.querySelector(".flex-1.min-w-0:not(.overflow-hidden)");
    expect(spacer).toBeTruthy();
  });
});

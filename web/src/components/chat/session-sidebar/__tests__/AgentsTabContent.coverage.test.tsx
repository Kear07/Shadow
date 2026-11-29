/**
 * AgentsTabContent coverage — exercita handlers e branches da PR.
 * Pinned agents, legacy sync banner, search bar, agent click model.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { cleanup, render, screen, fireEvent, act } from "@testing-library/react";
import React from "react";
import type { CustomAgent, SessionListItem } from "@shadow/shared";

let chatState: Record<string, unknown> = {};

vi.mock("@/store/chatStore", () => {
  const store = Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) => sel(chatState),
    { getState: () => chatState, setState: vi.fn(), subscribe: vi.fn() },
  );
  return { useChatStore: store };
});

vi.mock("@/store/agentStore", () => {
  const store = Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) => sel({
      agents: [],
      createAgent: vi.fn().mockResolvedValue({}),
      deleteAgent: vi.fn().mockResolvedValue(undefined),
    }),
    {
      getState: () => ({
        migrateLocalAgents: vi.fn().mockResolvedValue(undefined),
        fetchAgents: vi.fn().mockResolvedValue(undefined),
        setEditingAgent: vi.fn(),
      }),
      setState: vi.fn(),
      subscribe: vi.fn(),
    },
  );
  return { useAgentStore: store };
});

vi.mock("@/store/toastStore", () => ({
  useToastStore: Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) => sel({}),
    { getState: () => ({ addToast: vi.fn() }), setState: vi.fn(), subscribe: vi.fn() },
  ),
}));

vi.mock("@/store/plansStore", () => ({
  usePlansStore: Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) => sel({}),
    { getState: () => ({ closePlan: vi.fn() }), setState: vi.fn(), subscribe: vi.fn() },
  ),
}));

vi.mock("@/store/providerStore", () => ({
  getActiveBridge: vi.fn(() => ({
    sessions: { rename: vi.fn().mockResolvedValue(undefined) },
  })),
}));

vi.mock("@/lib/agentAvatars", () => ({
  getAgentAvatarFromAgent: vi.fn(() => null),
}));

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
  formatRelativeTime: vi.fn(() => "2min"),
}));

import { AgentsTabContent } from "../AgentsTabContent";

function makeAgent(id: string, o?: Partial<CustomAgent>): CustomAgent {
  return { id, name: `Agent-${id}`, role: "assistant", emoji: "🤖", behavior: "", skillSlugs: [], createdAt: 1000, ...o };
}

function makeSession(id: string, agentId: string, o?: Partial<SessionListItem>): SessionListItem {
  return { id, title: `Session-${id}`, createdAt: 1000, updatedAt: 2000, agents: [{ agentId, role: "primary", joinedAt: 0 }], ...o };
}

function mkProps(overrides?: Record<string, unknown>) {
  return {
    searchQuery: "",
    onSearchChange: vi.fn(),
    searchInputRef: { current: null } as React.RefObject<HTMLInputElement | null>,
    listHeightVh: 0.5,
    handleHeightMouseDown: vi.fn(),
    filteredAgents: [] as CustomAgent[],
    agentSessionsByAgentId: {} as Record<string, SessionListItem[]>,
    storeAgents: [] as CustomAgent[],
    scrollContainerRef: { current: null } as React.RefObject<HTMLDivElement | null>,
    isLoading: false,
    handleReload: vi.fn().mockResolvedValue(undefined),
    expandedAgents: new Set<string>(),
    onToggleAgentExpanded: vi.fn(),
    ...overrides,
  };
}

function resetChat(overrides?: Record<string, unknown>) {
  chatState = {
    activeSessionId: null,
    busySessionIds: [],
    questionSessionIds: [],
    errorSessionIds: [],
    unreadSessionIds: [],
    switchSession: vi.fn(),
    setViewingAgent: vi.fn(),
    loadSessions: vi.fn().mockResolvedValue(undefined),
    viewingAgentId: null,
    deleteSession: vi.fn(),
    setSidebarTab: vi.fn(),
    ...overrides,
  };
}

afterEach(() => cleanup());
beforeEach(() => { vi.clearAllMocks(); resetChat(); });

describe("AgentsTabContent coverage — pinned agents", () => {
  it("renderiza seção Fixados quando há agentes pinados", () => {
    localStorage.setItem("agents-pinned-list", JSON.stringify(["a1"]));
    const agents = [makeAgent("a1", { name: "Pinned" }), makeAgent("a2", { name: "Unpinned" })];
    render(<AgentsTabContent {...mkProps({ storeAgents: agents, filteredAgents: agents })} />);
    expect(screen.getByText("Fixados")).toBeInTheDocument();
    localStorage.removeItem("agents-pinned-list");
  });
});

describe("AgentsTabContent coverage — search bar", () => {
  it("renderiza campo de busca com placeholder", () => {
    const agents = [makeAgent("a1")];
    render(<AgentsTabContent {...mkProps({ storeAgents: agents, filteredAgents: agents })} />);
    expect(screen.getByPlaceholderText("Buscar agentes...")).toBeInTheDocument();
  });

  it("chama onSearchChange ao digitar", () => {
    const onSearchChange = vi.fn();
    const agents = [makeAgent("a1")];
    render(<AgentsTabContent {...mkProps({ storeAgents: agents, filteredAgents: agents, onSearchChange })} />);
    const input = screen.getByPlaceholderText("Buscar agentes...");
    fireEvent.change(input, { target: { value: "test" } });
    expect(onSearchChange).toHaveBeenCalledWith("test");
  });
});

describe("AgentsTabContent coverage — agent card click", () => {
  it("chama setViewingAgent quando agent sem sessions é clicado", async () => {
    const agent = makeAgent("a1");
    render(<AgentsTabContent {...mkProps({ storeAgents: [agent], filteredAgents: [agent] })} />);
    fireEvent.click(screen.getByText("Agent-a1"));
    await act(() => new Promise<void>(r => setTimeout(r, 0)));
    expect(chatState.setViewingAgent).toHaveBeenCalledWith("a1");
  });

  it("chama switchSession quando agent com sessions é clicado pela primeira vez", async () => {
    const agent = makeAgent("a1");
    const sessions = [makeSession("s1", "a1")];
    render(<AgentsTabContent {...mkProps({
      storeAgents: [agent],
      filteredAgents: [agent],
      agentSessionsByAgentId: { a1: sessions },
    })} />);
    fireEvent.click(screen.getByText("Agent-a1"));
    await act(() => new Promise<void>(r => setTimeout(r, 0)));
    expect(chatState.switchSession).toHaveBeenCalledWith("s1");
  });
});

describe("AgentsTabContent coverage — legacy sync", () => {
  it("mostra banner de sincronização quando há agents legados", () => {
    localStorage.setItem("shadow-agents", JSON.stringify({ state: { agents: [{ id: "legacy" }] } }));
    const agents = [makeAgent("a1")];
    render(<AgentsTabContent {...mkProps({ storeAgents: agents, filteredAgents: agents })} />);
    expect(screen.getByText("Sincronizar agentes do localStorage")).toBeInTheDocument();
    localStorage.removeItem("shadow-agents");
  });
});

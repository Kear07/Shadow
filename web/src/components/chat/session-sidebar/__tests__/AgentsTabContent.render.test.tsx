/**
 * @vitest-environment happy-dom
 *
 * Render tests for AgentsTabContent — covers the JSX code paths that
 * pure-function tests in AgentsTabContent.test.ts cannot reach:
 *   - getStatusDotClass() calls inline (status dot CSS classes)
 *   - getSessionStatusText() calls inline (session status text)
 *   - Pluralisation fix: "sessão" vs "sessões" in button title
 *   - Footer agent count text
 *   - Empty-state messages
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import React from "react";
import type { CustomAgent, SessionListItem } from "@shadow/shared";

// ── Lucide-react stub — renders <svg data-testid="icon-{Name}"> ───────────
// ── Store mocks ───────────────────────────────────────────────────────────────
let chatState: Record<string, unknown> = {};

vi.mock("@/store/chatStore", () => {
  const store = Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) => sel(chatState),
    {
      getState: () => chatState,
      setState: vi.fn(),
      subscribe: vi.fn(),
    },
  );
  return { useChatStore: store };
});

vi.mock("@/store/agentStore", () => {
  const store = Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) => sel({ agents: [] }),
    {
      getState: () => ({
        migrateLocalAgents: vi.fn().mockResolvedValue(undefined),
        fetchAgents: vi.fn().mockResolvedValue(undefined),
      }),
      setState: vi.fn(),
      subscribe: vi.fn(),
    },
  );
  return { useAgentStore: store };
});

vi.mock("@/store/toastStore", () => {
  const store = Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) => sel({}),
    {
      getState: () => ({ addToast: vi.fn() }),
      setState: vi.fn(),
      subscribe: vi.fn(),
    },
  );
  return { useToastStore: store };
});

vi.mock("@/store/plansStore", () => ({
  usePlansStore: Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) => sel({}),
    {
      getState: () => ({ closePlan: vi.fn() }),
      setState: vi.fn(),
      subscribe: vi.fn(),
    },
  ),
}));

vi.mock("@/store/providerStore", () => ({
  getActiveBridge: vi.fn(() => ({
    sessions: { rename: vi.fn().mockResolvedValue(undefined) },
  })),
}));

vi.mock("@/lib/agentAvatars", () => ({
  getAgentAvatarFromAgent: vi.fn(() => null),
  getAgentAvatar: vi.fn(() => null),
}));

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
  formatRelativeTime: vi.fn(() => "2min"),
}));

// ── Import component AFTER mocks ─────────────────────────────────────────────
import { AgentsTabContent } from "../AgentsTabContent";

// ── Factories ────────────────────────────────────────────────────────────────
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

function makeSession(
  id: string,
  agentId: string,
  o?: Partial<SessionListItem>,
): SessionListItem {
  return {
    id,
    title: o?.title ?? `Session-${id}`,
    createdAt: 1000,
    updatedAt: 2000,
    agents: [{ agentId, role: "primary", joinedAt: 0 }],
    ...o,
  };
}

function props(overrides?: Record<string, unknown>) {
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
    busySessionIds: [] as string[],
    questionSessionIds: [] as string[],
    errorSessionIds: [] as string[],
    unreadSessionIds: [] as string[],
    switchSession: vi.fn(),
    setViewingAgent: vi.fn(),
    loadSessions: vi.fn().mockResolvedValue(undefined),
    viewingAgentId: null,
    deleteSession: vi.fn(),
    setSidebarTab: vi.fn(),
    ...overrides,
  };
}

// ═══════════════════════════════════════════════════════════════════════════════

import { afterEach } from "vitest";

afterEach(() => {
  cleanup();
});

beforeEach(() => {
  vi.clearAllMocks();
  resetChat();
});

// ── Empty state ──────────────────────────────────────────────────────────────

describe("AgentsTabContent render — empty state", () => {
  it("shows 'Nenhum agente criado ainda.' with no search", () => {
    render(<AgentsTabContent {...props()} />);
    expect(screen.getByText("Nenhum agente criado ainda.")).toBeInTheDocument();
  });

  it("shows '+ Criar primeiro agente' with no search", () => {
    render(<AgentsTabContent {...props()} />);
    const buttons = screen.getAllByText("+ Criar primeiro agente");
    expect(buttons.length).toBeGreaterThanOrEqual(1);
  });

  it("shows search-empty message when search active", () => {
    render(<AgentsTabContent {...props({ searchQuery: "xyz" })} />);
    expect(
      screen.getByText("Nenhum agente encontrado para esta busca."),
    ).toBeInTheDocument();
  });

  it("hides '+ Criar primeiro agente' when search active", () => {
    render(<AgentsTabContent {...props({ searchQuery: "xyz" })} />);
    expect(screen.queryByText("+ Criar primeiro agente")).not.toBeInTheDocument();
  });
});

// ── Footer agent count ──────────────────────────────────────────────────────

describe("AgentsTabContent render — footer count", () => {
  it("singular '1 agente'", () => {
    const a = [makeAgent("a1")];
    render(<AgentsTabContent {...props({ storeAgents: a, filteredAgents: a })} />);
    const footers = screen.getAllByText("1 agente");
    expect(footers.length).toBeGreaterThanOrEqual(1);
  });

  it("plural '3 agentes'", () => {
    const a = [makeAgent("a1"), makeAgent("a2"), makeAgent("a3")];
    render(<AgentsTabContent {...props({ storeAgents: a, filteredAgents: a })} />);
    expect(screen.getByText("3 agentes")).toBeInTheDocument();
  });

  it("'N de M agentes' with search", () => {
    const all = [makeAgent("a1"), makeAgent("a2"), makeAgent("a3")];
    const filtered = [makeAgent("a1")];
    render(
      <AgentsTabContent
        {...props({ storeAgents: all, filteredAgents: filtered, searchQuery: "a1" })}
      />,
    );
    expect(screen.getByText(/1 de 3/)).toBeInTheDocument();
  });

  it("excludes archived agents", () => {
    const a = [makeAgent("a1"), makeAgent("a2", { archived: true })];
    render(
      <AgentsTabContent {...props({ storeAgents: a, filteredAgents: [a[0]] })} />
    );
    const footers = screen.getAllByText("1 agente");
    expect(footers.length).toBeGreaterThanOrEqual(1);
  });
});

// ── Session pluralisation in badge title ─────────────────────────────────────

describe("AgentsTabContent render — session badge pluralisation", () => {
  it("title '1 sessão' (singular)", () => {
    const agent = makeAgent("a1");
    render(
      <AgentsTabContent
        {...props({
          storeAgents: [agent],
          filteredAgents: [agent],
          agentSessionsByAgentId: { a1: [makeSession("s1", "a1")] },
        })}
      />,
    );
    expect(screen.getByTitle("1 sessão")).toBeInTheDocument();
  });

  it("title '3 sessões' (plural)", () => {
    const agent = makeAgent("a1");
    const ss = [
      makeSession("s1", "a1"),
      makeSession("s2", "a1"),
      makeSession("s3", "a1"),
    ];
    render(
      <AgentsTabContent
        {...props({
          storeAgents: [agent],
          filteredAgents: [agent],
          agentSessionsByAgentId: { a1: ss },
        })}
      />,
    );
    expect(screen.getByTitle("3 sessões")).toBeInTheDocument();
  });
});

// ── Status dot CSS classes ───────────────────────────────────────────────────

describe("AgentsTabContent render — status dot classes", () => {
  function renderWithStatus(chatOverrides: Record<string, unknown>) {
    const agent = makeAgent("a1");
    const sessions = [makeSession("s1", "a1")];
    resetChat(chatOverrides);
    return render(
      <AgentsTabContent
        {...props({
          storeAgents: [agent],
          filteredAgents: [agent],
          agentSessionsByAgentId: { a1: sessions },
        })}
      />,
    );
  }

  it("bg-destructive when error", () => {
    const { container } = renderWithStatus({ errorSessionIds: ["s1"] });
    expect(container.querySelector(".bg-destructive")).toBeInTheDocument();
  });

  it("bg-warning when question (no error)", () => {
    const { container } = renderWithStatus({ questionSessionIds: ["s1"] });
    expect(container.querySelector(".bg-warning")).toBeInTheDocument();
  });

  it("bg-primary when busy (no error/question)", () => {
    const { container } = renderWithStatus({ busySessionIds: ["s1"] });
    expect(container.querySelector(".bg-primary")).toBeInTheDocument();
  });

  it("bg-success when unread", () => {
    const { container } = renderWithStatus({ unreadSessionIds: ["s1"] });
    expect(container.querySelector(".bg-success")).toBeInTheDocument();
  });

  it("bg-muted-foreground/20 when idle (SessionStatusBar)", () => {
    const { container } = renderWithStatus({});
    // SessionStatusBar uses bg-muted-foreground/20 for idle variant
    const allEls = container.querySelectorAll("div");
    const idle = Array.from(allEls).find((el) =>
      el.className.includes("bg-muted-foreground/20"),
    );
    expect(idle).toBeTruthy();
  });
});

// ── Shared helper for expanded session renders ──────────────────────────────
function renderExpandedWithOverrides(chatOverrides?: Record<string, unknown>) {
  const agent = makeAgent("a1");
  const sessions = [makeSession("s1", "a1")];
  resetChat(chatOverrides);
  return render(
    <AgentsTabContent
      {...props({
        storeAgents: [agent],
        filteredAgents: [agent],
        agentSessionsByAgentId: { a1: sessions },
        expandedAgents: new Set(["a1"]),
      })}
    />,
  );
}

// ── Session status text ──────────────────────────────────────────────────────

describe("AgentsTabContent render — session status text", () => {
  function renderExpanded(chatOverrides?: Record<string, unknown>) {
    return renderExpandedWithOverrides(chatOverrides);
  }

  it("'erro' for error", () => {
    const { container } = renderExpanded({ errorSessionIds: ["s1"] });
    expect(container.textContent).toContain("erro");
  });

  it("'aguardando' for question", () => {
    const { container } = renderExpanded({ questionSessionIds: ["s1"] });
    expect(container.textContent).toContain("aguardando");
  });

  it("'trabalhando' for busy", () => {
    renderExpanded({ busySessionIds: ["s1"] });
    const items = screen.getAllByText((_content, el) =>
      el?.textContent?.includes("trabalhando") ?? false,
    );
    expect(items.length).toBeGreaterThanOrEqual(1);
  });

  it("'nova resposta' for unread", () => {
    const { container } = renderExpanded({ unreadSessionIds: ["s1"] });
    expect(container.textContent).toContain("nova resposta");
  });

  it("relative time for idle", () => {
    renderExpanded();
    const items = screen.getAllByText("2min");
    expect(items.length).toBeGreaterThanOrEqual(1);
  });
});

// ── Agent card rendering ─────────────────────────────────────────────────────

describe("AgentsTabContent render — agent cards", () => {
  it("renders agent name and role", () => {
    const agent = makeAgent("a1", { name: "DevBot", role: "Developer" });
    render(
      <AgentsTabContent
        {...props({ storeAgents: [agent], filteredAgents: [agent] })}
      />,
    );
    expect(screen.getByText("DevBot")).toBeInTheDocument();
    expect(screen.getByText("Developer")).toBeInTheDocument();
  });

  it("renders emoji fallback when no avatar", () => {
    const agent = makeAgent("a1", { emoji: "🔥" });
    render(
      <AgentsTabContent
        {...props({ storeAgents: [agent], filteredAgents: [agent] })}
      />,
    );
    expect(screen.getByText("🔥")).toBeInTheDocument();
  });

  it("renders session title when expanded", () => {
    const agent = makeAgent("a1");
    const sessions = [makeSession("s1", "a1", { title: "My Chat" })];
    render(
      <AgentsTabContent
        {...props({
          storeAgents: [agent],
          filteredAgents: [agent],
          agentSessionsByAgentId: { a1: sessions },
          expandedAgents: new Set(["a1"]),
        })}
      />,
    );
    expect(screen.getByText("My Chat")).toBeInTheDocument();
  });

  it("'Nova conversa' fallback for empty session title", () => {
    const agent = makeAgent("a1");
    const sessions = [makeSession("s1", "a1", { title: "" })];
    render(
      <AgentsTabContent
        {...props({
          storeAgents: [agent],
          filteredAgents: [agent],
          agentSessionsByAgentId: { a1: sessions },
          expandedAgents: new Set(["a1"]),
        })}
      />,
    );
    const items = screen.getAllByText("Nova conversa");
    // Title fallback when session has empty title
    expect(items.length).toBeGreaterThanOrEqual(1);
  });
});

// ── Session status bars (replaced icons with colored left bars) ──────────────

describe("AgentsTabContent render — session status bars", () => {
  it("bg-destructive bar for error session", () => {
    const { container } = renderExpandedWithOverrides({ errorSessionIds: ["s1"] });
    expect(container.querySelector(".bg-destructive")).toBeInTheDocument();
  });

  it("bg-warning bar for question session", () => {
    const { container } = renderExpandedWithOverrides({ questionSessionIds: ["s1"] });
    expect(container.querySelector(".bg-warning")).toBeInTheDocument();
  });

  it("bg-primary bar for busy session", () => {
    const { container } = renderExpandedWithOverrides({ busySessionIds: ["s1"] });
    expect(container.querySelector(".bg-primary")).toBeInTheDocument();
  });

  it("bg-success bar for unread session", () => {
    const { container } = renderExpandedWithOverrides({ unreadSessionIds: ["s1"] });
    expect(container.querySelector(".bg-success")).toBeInTheDocument();
  });

  it("idle SessionStatusBar for idle session", () => {
    const { container } = renderExpandedWithOverrides({});
    // SessionStatusBar renders div with bg-muted-foreground/20 for idle
    const bars = Array.from(container.querySelectorAll("div")).filter((el) =>
      el.className.includes("bg-muted-foreground/20"),
    );
    expect(bars.length).toBeGreaterThanOrEqual(1);
  });
});

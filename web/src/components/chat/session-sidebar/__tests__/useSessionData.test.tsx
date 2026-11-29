/**
 * @vitest-environment happy-dom
 *
 * Render tests for useSessionData hook — session data processing,
 * filtering, root/child split, agent grouping, expand/collapse.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";
import type { SessionListItem, ChildSessionInfo, CustomAgent, SessionAgent } from "@shadow/shared";

// ── Store mock ────────────────────────────────────────────────────────────
const agentState = vi.hoisted(() => ({
  agents: [] as CustomAgent[],
}));

vi.mock("@/store/agentStore", () => {
  const store = Object.assign(
    (sel?: (s: Record<string, unknown>) => unknown) =>
      sel ? sel(agentState) : agentState,
    {
      getState: () => agentState,
      setState: vi.fn(),
      subscribe: vi.fn(),
    },
  );
  return { useAgentStore: store };
});

// ── Constants mock ────────────────────────────────────────────────────────
vi.mock("../constants", () => ({
  SUBAGENT_EXPIRE_MS: 5 * 60 * 1000,
}));

// ── Utils mock ────────────────────────────────────────────────────────────
vi.mock("../utils", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
  extractAgentId: (agents: Array<{ agentId: string }> | undefined, agentConfig: Record<string, unknown> | undefined) => {
    return agents?.[0]?.agentId || (agentConfig?.agentId as string) || null;
  },
  buildAgentActivityMap: (sessions: SessionListItem[]) => {
    const map: Record<string, number> = {};
    for (const s of sessions) {
      const agentId = s.agents?.[0]?.agentId;
      if (agentId) {
        map[agentId] = Math.max(map[agentId] ?? 0, s.updatedAt);
      }
    }
    return map;
  },
  sortAgentsByActivity: (agents: CustomAgent[], _: Record<string, number>) => agents,
};
});

// Import after mocks
const { useSessionData } = await import("../useSessionData");

// ── Helpers ───────────────────────────────────────────────────────────────

function makeSession(overrides: Partial<SessionListItem> = {}): SessionListItem {
  return {
    id: overrides.id || `session-${Math.random().toString(36).slice(2)}`,
    title: overrides.title || "Test Session",
    updatedAt: overrides.updatedAt || Date.now(),
    parentId: overrides.parentId || undefined,
    agents: overrides.agents || undefined,
    agentConfig: overrides.agentConfig || undefined,
    ...overrides,
  } as SessionListItem;
}

function makeAgent(overrides: Partial<CustomAgent> = {}): CustomAgent {
  return {
    id: overrides.id || `agent-${Math.random().toString(36).slice(2)}`,
    name: overrides.name || "Test Agent",
    role: overrides.role || "tester",
    archived: overrides.archived || false,
    ...overrides,
  } as CustomAgent;
}

// ══════════════════════════════════════════════════════════════════════════
// Tests
// ══════════════════════════════════════════════════════════════════════════

describe("useSessionData", () => {
  beforeEach(() => {
    agentState.agents = [];
  });

  // ─── Basic return shape ────────────────────────────────────────

  it("returns expected shape with empty data", () => {
    const { result } = renderHook(() =>
      useSessionData([], {}, "sessions", "", null),
    );
    expect(result.current.rootSessions).toEqual([]);
    expect(result.current.childrenByParent).toEqual({});
    expect(result.current.regularSessions).toEqual([]);
    expect(result.current.sortedSessions).toEqual([]);
    expect(result.current.filteredAgents).toEqual([]);
    expect(result.current.expandedParents).toBeInstanceOf(Set);
    expect(typeof result.current.toggleExpanded).toBe("function");
    expect(typeof result.current.isSessionOrChildActive).toBe("function");
  });

  // ─── Root vs child session split ───────────────────────────────

  it("separates root sessions from child sessions", () => {
    const parent = makeSession({ id: "p1", title: "Parent" });
    const child = makeSession({ id: "c1", title: "Child", parentId: "p1" });
    const childMap: Record<string, Record<string, ChildSessionInfo>> = {
      p1: { c1: { sessionId: "c1" } as ChildSessionInfo },
    };

    const { result } = renderHook(() =>
      useSessionData([parent, child], childMap, "sessions", "", null),
    );

    expect(result.current.rootSessions).toHaveLength(1);
    expect(result.current.rootSessions[0].id).toBe("p1");
    expect(result.current.childrenByParent["p1"]).toHaveLength(1);
    expect(result.current.childrenByParent["p1"][0].id).toBe("c1");
  });

  // ─── Expired children are filtered out ─────────────────────────

  it("filters out expired child sessions", () => {
    const parent = makeSession({ id: "p1", title: "Parent" });
    const child = makeSession({ id: "c1", title: "Expired Child", parentId: "p1" });
    const childMap: Record<string, Record<string, ChildSessionInfo>> = {
      p1: {
        c1: {
          sessionId: "c1",
          completedAt: Date.now() - 10 * 60 * 1000, // 10 min ago (> 5 min expiry)
        } as ChildSessionInfo,
      },
    };

    const { result } = renderHook(() =>
      useSessionData([parent, child], childMap, "sessions", "", null),
    );

    expect(result.current.rootSessions).toHaveLength(1);
    expect(result.current.childrenByParent["p1"]).toBeUndefined();
  });

  it("keeps non-expired child sessions", () => {
    const parent = makeSession({ id: "p1", title: "Parent" });
    const child = makeSession({ id: "c1", title: "Recent Child", parentId: "p1" });
    const childMap: Record<string, Record<string, ChildSessionInfo>> = {
      p1: {
        c1: {
          sessionId: "c1",
          completedAt: Date.now() - 2 * 60 * 1000, // 2 min ago (< 5 min expiry)
        } as ChildSessionInfo,
      },
    };

    const { result } = renderHook(() =>
      useSessionData([parent, child], childMap, "sessions", "", null),
    );

    expect(result.current.childrenByParent["p1"]).toHaveLength(1);
  });

  // ─── Search filtering ──────────────────────────────────────────

  it("filters sessions by search query", () => {
    const s1 = makeSession({ id: "s1", title: "Deploy API" });
    const s2 = makeSession({ id: "s2", title: "Fix Bug" });

    const { result } = renderHook(() =>
      useSessionData([s1, s2], {}, "sessions", "deploy", null),
    );

    expect(result.current.rootSessions).toHaveLength(1);
    expect(result.current.rootSessions[0].id).toBe("s1");
  });

  it("search is case-insensitive", () => {
    const s1 = makeSession({ id: "s1", title: "Deploy API" });

    const { result } = renderHook(() =>
      useSessionData([s1], {}, "sessions", "DEPLOY", null),
    );

    expect(result.current.rootSessions).toHaveLength(1);
  });

  it("shows all sessions when search is empty", () => {
    const s1 = makeSession({ id: "s1", title: "Session 1" });
    const s2 = makeSession({ id: "s2", title: "Session 2" });

    const { result } = renderHook(() =>
      useSessionData([s1, s2], {}, "sessions", "", null),
    );

    expect(result.current.rootSessions).toHaveLength(2);
  });

  // ─── Agent vs regular session separation ───────────────────────

  it("separates agent sessions from regular sessions", () => {
    const agentSession = makeSession({
      id: "as1",
      title: "Agent Chat",
      agents: [{ agentId: "agent-1", role: "tester", joinedAt: Date.now() }],
    });
    const regularSession = makeSession({ id: "rs1", title: "Normal Chat" });

    const { result } = renderHook(() =>
      useSessionData([agentSession, regularSession], {}, "sessions", "", null),
    );

    expect(result.current.agentSessionsByAgentId["agent-1"]).toHaveLength(1);
    expect(result.current.regularSessions).toHaveLength(1);
    expect(result.current.regularSessions[0].id).toBe("rs1");
  });

  // ─── Sorted sessions ──────────────────────────────────────────

  it("sorts regular sessions by updatedAt descending", () => {
    const old = makeSession({ id: "s1", title: "Old", updatedAt: 1000 });
    const recent = makeSession({ id: "s2", title: "Recent", updatedAt: 2000 });

    const { result } = renderHook(() =>
      useSessionData([old, recent], {}, "sessions", "", null),
    );

    expect(result.current.sortedSessions[0].id).toBe("s2");
    expect(result.current.sortedSessions[1].id).toBe("s1");
  });

  // ─── Expand/collapse ──────────────────────────────────────────

  it("toggleExpanded adds and removes parent from set", () => {
    const { result } = renderHook(() =>
      useSessionData([], {}, "sessions", "", null),
    );

    expect(result.current.expandedParents.size).toBe(0);

    act(() => {
      result.current.toggleExpanded("p1");
    });
    expect(result.current.expandedParents.has("p1")).toBe(true);

    act(() => {
      result.current.toggleExpanded("p1");
    });
    expect(result.current.expandedParents.has("p1")).toBe(false);
  });

  // ─── isSessionOrChildActive ────────────────────────────────────

  it("returns true if session itself is active", () => {
    const s = makeSession({ id: "s1", title: "Active" });

    const { result } = renderHook(() =>
      useSessionData([s], {}, "sessions", "", "s1"),
    );

    expect(result.current.isSessionOrChildActive("s1")).toBe(true);
  });

  it("returns true if a child of session is active", () => {
    const parent = makeSession({ id: "p1", title: "Parent" });
    const child = makeSession({ id: "c1", title: "Child", parentId: "p1" });
    const childMap: Record<string, Record<string, ChildSessionInfo>> = {
      p1: { c1: { sessionId: "c1" } as ChildSessionInfo },
    };

    const { result } = renderHook(() =>
      useSessionData([parent, child], childMap, "sessions", "", "c1"),
    );

    expect(result.current.isSessionOrChildActive("p1")).toBe(true);
  });

  it("returns false if neither session nor children are active", () => {
    const s = makeSession({ id: "s1", title: "Inactive" });

    const { result } = renderHook(() =>
      useSessionData([s], {}, "sessions", "", "other-session"),
    );

    expect(result.current.isSessionOrChildActive("s1")).toBe(false);
  });

  // ─── Filtered agents ──────────────────────────────────────────

  it("filters out archived agents", () => {
    agentState.agents = [
      makeAgent({ id: "a1", name: "Active Agent", archived: false }),
      makeAgent({ id: "a2", name: "Archived Agent", archived: true }),
    ] as CustomAgent[];

    const { result } = renderHook(() =>
      useSessionData([], {}, "agents", "", null),
    );

    expect(result.current.filteredAgents).toHaveLength(1);
    expect(result.current.filteredAgents[0].id).toBe("a1");
  });

  it("filters agents by search query on name", () => {
    agentState.agents = [
      makeAgent({ id: "a1", name: "Code Reviewer" }),
      makeAgent({ id: "a2", name: "Designer" }),
    ] as CustomAgent[];

    const { result } = renderHook(() =>
      useSessionData([], {}, "agents", "code", null),
    );

    expect(result.current.filteredAgents).toHaveLength(1);
    expect(result.current.filteredAgents[0].id).toBe("a1");
  });

  it("filters agents by search query on role", () => {
    agentState.agents = [
      makeAgent({ id: "a1", name: "Agent A", role: "developer" }),
      makeAgent({ id: "a2", name: "Agent B", role: "designer" }),
    ] as CustomAgent[];

    const { result } = renderHook(() =>
      useSessionData([], {}, "agents", "developer", null),
    );

    expect(result.current.filteredAgents).toHaveLength(1);
  });
});

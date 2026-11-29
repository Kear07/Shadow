import { describe, it, expect, vi } from "vitest";
import type { CustomAgent, SessionAgent, SessionListItem } from "@shadow/shared";
import {
  buildAgentActivityMap,
  extractAgentId,
  formatPlanDate,
  formatRelativeTimeCompact,
  resolveSessionAgent,
  sortAgentsByActivity,
} from "../utils";

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const makeSession = (
  id: string,
  updatedAt: number,
  agentId?: string,
  extra?: Partial<SessionListItem>,
): SessionListItem => ({
  id,
  title: `Session ${id}`,
  createdAt: 1000,
  updatedAt,
  ...(agentId ? { agents: [{ agentId, role: "primary", joinedAt: 0 }] } : {}),
  ...extra,
});

const makeAgent = (
  id: string,
  opts?: { lastInteraction?: number; createdAt?: number },
): CustomAgent => ({
  id,
  name: `Agent ${id}`,
  role: "assistant",
  emoji: "🤖",
  behavior: "",
  skillSlugs: [],
  createdAt: opts?.createdAt ?? 1000,
  lastInteraction: opts?.lastInteraction,
});

// ─── resolveSessionAgent ─────────────────────────────────────────────────────

describe("resolveSessionAgent", () => {
  const agents: CustomAgent[] = [
    makeAgent("a1"),
    makeAgent("a2"),
    { ...makeAgent("a3"), avatar: "/custom-avatar.png", role: "Designer" },
  ];

  it("resolves from pivot (sessionAgents) when present", () => {
    const pivot: SessionAgent[] = [{ agentId: "a1", role: "primary", joinedAt: 0 }];
    const result = resolveSessionAgent(agents, pivot);
    expect(result.agent?.id).toBe("a1");
    expect(result.avatarUrl).toBeDefined();
  });

  it("returns undefined when pivot agent not in store", () => {
    const pivot: SessionAgent[] = [{ agentId: "missing", role: "primary", joinedAt: 0 }];
    const result = resolveSessionAgent(agents, pivot);
    expect(result.agent).toBeUndefined();
    expect(result.avatarUrl).toBeUndefined();
  });

  it("falls back to agentConfig JSON with agentId", () => {
    const config = JSON.stringify({ agentId: "a2" });
    const result = resolveSessionAgent(agents, undefined, config);
    expect(result.agent?.id).toBe("a2");
  });

  it("falls back to agentConfig JSON with id field", () => {
    const config = JSON.stringify({ id: "a2" });
    const result = resolveSessionAgent(agents, undefined, config);
    expect(result.agent?.id).toBe("a2");
  });

  it("creates ghost agent from agentConfig when agent not in store", () => {
    const config = JSON.stringify({
      agentId: "deleted",
      name: "Ghost Agent",
      role: "SRE",
      emoji: "👻",
    });
    const result = resolveSessionAgent(agents, undefined, config);
    expect(result.agent).toBeDefined();
    expect(result.agent?.id).toBe("deleted");
    expect(result.agent?.name).toBe("Ghost Agent");
    expect(result.agent?.emoji).toBe("👻");
    expect(result.agent?.behavior).toBe("");
    expect(result.agent?.skillSlugs).toEqual([]);
  });

  it("ghost uses default emoji when not provided", () => {
    const config = JSON.stringify({ name: "Minimal Ghost" });
    const result = resolveSessionAgent(agents, undefined, config);
    expect(result.agent?.emoji).toBe("🤖");
    expect(result.agent?.id).toBe("ghost");
  });

  it("ghost uses avatar field for avatarUrl if present", () => {
    const config = JSON.stringify({
      name: "Avatar Ghost",
      avatar: "/ghost-avatar.png",
    });
    const result = resolveSessionAgent(agents, undefined, config);
    expect(result.avatarUrl).toBe("/ghost-avatar.png");
  });

  it("returns undefined for invalid JSON in agentConfig", () => {
    const result = resolveSessionAgent(agents, undefined, "not-json");
    expect(result.agent).toBeUndefined();
    expect(result.avatarUrl).toBeUndefined();
  });

  it("returns undefined when no pivot and no agentConfig", () => {
    const result = resolveSessionAgent(agents);
    expect(result.agent).toBeUndefined();
  });

  it("returns undefined for empty pivot array", () => {
    const result = resolveSessionAgent(agents, []);
    expect(result.agent).toBeUndefined();
  });

  it("pivot takes priority over agentConfig", () => {
    const pivot: SessionAgent[] = [{ agentId: "a1", role: "primary", joinedAt: 0 }];
    const config = JSON.stringify({ agentId: "a2" });
    const result = resolveSessionAgent(agents, pivot, config);
    expect(result.agent?.id).toBe("a1");
  });
});

// ─── extractAgentId ──────────────────────────────────────────────────────────

describe("extractAgentId", () => {
  it("returns agentId from pivot", () => {
    const pivot: SessionAgent[] = [{ agentId: "a1", role: "primary", joinedAt: 0 }];
    expect(extractAgentId(pivot)).toBe("a1");
  });

  it("returns agentId from agentConfig JSON", () => {
    expect(extractAgentId(undefined, JSON.stringify({ agentId: "a2" }))).toBe("a2");
  });

  it("returns id from agentConfig when agentId is absent", () => {
    expect(extractAgentId(undefined, JSON.stringify({ id: "a3" }))).toBe("a3");
  });

  it("returns null for invalid JSON", () => {
    expect(extractAgentId(undefined, "bad-json")).toBeNull();
  });

  it("returns null when no pivot and no agentConfig", () => {
    expect(extractAgentId()).toBeNull();
  });

  it("returns null for empty agentConfig object", () => {
    expect(extractAgentId(undefined, JSON.stringify({}))).toBeNull();
  });

  it("returns null for empty pivot array", () => {
    expect(extractAgentId([])).toBeNull();
  });

  it("pivot takes priority over agentConfig", () => {
    const pivot: SessionAgent[] = [{ agentId: "pivot-id", role: "primary", joinedAt: 0 }];
    expect(extractAgentId(pivot, JSON.stringify({ agentId: "config-id" }))).toBe("pivot-id");
  });
});

// ─── formatPlanDate ──────────────────────────────────────────────────────────

describe("formatPlanDate", () => {
  it("returns a non-empty string for a valid date", () => {
    const result = formatPlanDate("2024-01-15T10:30:00Z");
    expect(result).toBeTruthy();
    expect(typeof result).toBe("string");
  });

  it("handles ISO date strings", () => {
    const result = formatPlanDate(new Date().toISOString());
    expect(result).toBeTruthy();
  });
});

// ─── formatRelativeTimeCompact ───────────────────────────────────────────────

describe("formatRelativeTimeCompact", () => {
  it("returns a non-empty string", () => {
    const result = formatRelativeTimeCompact(Date.now() - 60000);
    expect(result).toBeTruthy();
    expect(typeof result).toBe("string");
  });

  it("handles current timestamp", () => {
    const result = formatRelativeTimeCompact(Date.now());
    expect(result).toBeTruthy();
  });
});

// ─── buildAgentActivityMap ────────────────────────────────────────────────────

describe("buildAgentActivityMap", () => {
  it("returns empty map for no sessions", () => {
    expect(buildAgentActivityMap([])).toEqual({});
  });

  it("skips sessions without agents", () => {
    const sessions = [makeSession("s1", 5000)];
    expect(buildAgentActivityMap(sessions)).toEqual({});
  });

  it("skips child sessions (with parentId)", () => {
    const session = makeSession("s1", 9000, "a1", { parentId: "parent" });
    expect(buildAgentActivityMap([session])).toEqual({});
  });

  it("picks the latest updatedAt per agent across multiple sessions", () => {
    const sessions = [
      makeSession("s1", 3000, "a1"),
      makeSession("s2", 7000, "a1"),
      makeSession("s3", 5000, "a1"),
      makeSession("s4", 9000, "a2"),
    ];
    const map = buildAgentActivityMap(sessions);
    expect(map["a1"]).toBe(7000);
    expect(map["a2"]).toBe(9000);
  });

  it("reads agentId from legacy agentConfig JSON", () => {
    const session: SessionListItem = {
      id: "s1",
      title: "legacy",
      createdAt: 1000,
      updatedAt: 4000,
      agentConfig: JSON.stringify({ agentId: "a-legacy" }),
    };
    expect(buildAgentActivityMap([session])).toEqual({ "a-legacy": 4000 });
  });

  it("prefers pivot agents over agentConfig", () => {
    const session = makeSession("s1", 6000, "a-pivot", {
      agentConfig: JSON.stringify({ agentId: "a-config" }),
    });
    const map = buildAgentActivityMap([session]);
    // extractAgentId returns pivot first → "a-pivot"
    expect(map["a-pivot"]).toBe(6000);
    expect(map["a-config"]).toBeUndefined();
  });
});

// ─── sortAgentsByActivity ─────────────────────────────────────────────────────

describe("sortAgentsByActivity", () => {
  it("sorts agents by activity map (most recent first)", () => {
    const agents = [makeAgent("a1"), makeAgent("a2"), makeAgent("a3")];
    const activity = { a1: 1000, a2: 5000, a3: 3000 };
    const sorted = sortAgentsByActivity(agents, activity);
    expect(sorted.map((a) => a.id)).toEqual(["a2", "a3", "a1"]);
  });

  it("falls back to lastInteraction when no activity entry", () => {
    const agents = [
      makeAgent("a1", { lastInteraction: 2000 }),
      makeAgent("a2", { lastInteraction: 8000 }),
    ];
    const sorted = sortAgentsByActivity(agents, {});
    expect(sorted.map((a) => a.id)).toEqual(["a2", "a1"]);
  });

  it("falls back to createdAt when no activity or lastInteraction", () => {
    const agents = [
      makeAgent("a1", { createdAt: 1000 }),
      makeAgent("a2", { createdAt: 5000 }),
    ];
    const sorted = sortAgentsByActivity(agents, {});
    expect(sorted.map((a) => a.id)).toEqual(["a2", "a1"]);
  });

  it("activity map takes priority over lastInteraction", () => {
    const agents = [
      makeAgent("a1", { lastInteraction: 9000 }),
      makeAgent("a2", { lastInteraction: 1000 }),
    ];
    // a2 has fresh real-time activity despite lower lastInteraction
    const activity = { a2: 10000 };
    const sorted = sortAgentsByActivity(agents, activity);
    expect(sorted.map((a) => a.id)).toEqual(["a2", "a1"]);
  });

  it("does not mutate the original array", () => {
    const agents = [makeAgent("a1"), makeAgent("a2")];
    const activity = { a1: 1000, a2: 2000 };
    const originalIds = agents.map((a) => a.id);
    sortAgentsByActivity(agents, activity);
    expect(agents.map((a) => a.id)).toEqual(originalIds);
  });

  it("handles empty agents list", () => {
    expect(sortAgentsByActivity([], { a1: 1000 })).toEqual([]);
  });

  it("handles empty activity map for all agents", () => {
    const agents = [
      makeAgent("a1", { createdAt: 3000 }),
      makeAgent("a2", { createdAt: 1000 }),
    ];
    const sorted = sortAgentsByActivity(agents, {});
    // Falls through to createdAt desc
    expect(sorted.map((a) => a.id)).toEqual(["a1", "a2"]);
  });
});



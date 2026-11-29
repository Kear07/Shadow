/**
 * Testes unitários para useMentionItems — hook que provê itens de @ mention.
 *
 * Cobre: agentes (filtro por archived, avatar, role/emoji), ferramentas MCP
 * (async, flat expansion, abort cleanup, error handling), filterItems (query
 * vazia max 20, com texto max 15, accent-insensitive, match em description),
 * dataVersion, fetchAgents on mount, seção ordering.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";

// ─── Hoisted mocks ──────────────────────────────────────────────────────────

const mockAgents = vi.hoisted(() => ({
  agents: [] as any[],
  hasFetched: true,
  fetchAgents: vi.fn(),
}));

const mockMcp = vi.hoisted(() => ({
  servers: [] as any[],
  getServerTools: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/store/agentStore", () => ({
  useAgentStore: (sel: any) => sel(mockAgents),
}));

vi.mock("@/store/mcpStore", () => ({
  useMCPStore: Object.assign(
    (sel: any) => sel(mockMcp),
    { getState: () => mockMcp },
  ),
}));

vi.mock("@/lib/agentAvatars", () => ({
  getAgentAvatarFromAgent: (a: any) => a.avatar || null,
}));

vi.mock("@/components/chat/utils", () => ({
  stripDiacritics: (s: string) =>
    s.normalize("NFD").replaceAll(/[\u0300-\u036f]/g, ""),
}));

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makeAgent(
  id: string,
  name: string,
  opts: Partial<{
    archived: boolean;
    role: string;
    emoji: string;
    avatar: string;
  }> = {},
) {
  return {
    id,
    name,
    archived: opts.archived ?? false,
    role: opts.role ?? "",
    emoji: opts.emoji ?? "",
    avatar: opts.avatar ?? "",
  };
}

function makeMcpServer(
  key: string,
  opts: Partial<{
    status: string;
    enabled: boolean;
    serverName: string;
    toolCount: number;
  }> = {},
) {
  return {
    key,
    status: opts.status ?? "connected",
    enabled: opts.enabled ?? true,
    serverName: opts.serverName,
    toolCount: opts.toolCount ?? 5,
  };
}

// ─── Test suite ──────────────────────────────────────────────────────────────

describe("useMentionItems", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    mockAgents.agents = [];
    mockAgents.hasFetched = true;
    mockAgents.fetchAgents = vi.fn();
    mockMcp.servers = [];
    mockMcp.getServerTools.mockResolvedValue([]);
  });

  async function renderMentionItems() {
    const { useMentionItems } = await import("../useMentionItems");
    return renderHook(() => useMentionItems());
  }

  // ─── 1. Empty state ─────────────────────────────────────────────

  it("returns empty allItems when no agents or servers exist", async () => {
    const { result } = await renderMentionItems();
    expect(result.current.allItems).toEqual([]);
    expect(result.current.filterItems("")).toEqual([]);
  });

  // ─── 2. Agent items mapped correctly ────────────────────────────

  it("maps non-archived agents with correct fields", async () => {
    mockAgents.agents = [
      makeAgent("a1", "Nitro", { role: "Dev assistant", emoji: "🤖", avatar: "https://img/nitro.png" }),
    ];

    const { result } = await renderMentionItems();
    const agents = result.current.allItems.filter((i) => i.section === "agents");

    expect(agents).toHaveLength(1);
    expect(agents[0]).toEqual({
      id: "agent:a1",
      label: "Nitro",
      kind: "agent",
      description: "Dev assistant",
      emoji: "🤖",
      avatarUrl: "https://img/nitro.png",
      section: "agents",
    });
  });

  // ─── 3. Archived agents filtered out ────────────────────────────

  it("excludes archived agents", async () => {
    mockAgents.agents = [
      makeAgent("a1", "Active Agent", { archived: false }),
      makeAgent("a2", "Old Agent", { archived: true }),
      makeAgent("a3", "Another Active", { archived: false }),
    ];

    const { result } = await renderMentionItems();
    const agents = result.current.allItems.filter((i) => i.section === "agents");

    expect(agents).toHaveLength(2);
    expect(agents.map((a) => a.id)).toEqual(["agent:a1", "agent:a3"]);
  });

  // ─── 4. Agent with no role/emoji/avatar → undefined fields ──────

  it("sets role, emoji, avatar to undefined when empty", async () => {
    mockAgents.agents = [makeAgent("a1", "Plain")];

    const { result } = await renderMentionItems();
    const agent = result.current.allItems[0];

    expect(agent.description).toBeUndefined();
    expect(agent.emoji).toBeUndefined();
    expect(agent.avatarUrl).toBeUndefined();
  });

  // ─── 5. fetchAgents called when hasFetched is false ─────────────

  it("calls fetchAgents on mount when hasFetched is false", async () => {
    mockAgents.hasFetched = false;
    await renderMentionItems();

    expect(mockAgents.fetchAgents).toHaveBeenCalledTimes(1);
  });

  // ─── 6. fetchAgents NOT called when already fetched ─────────────

  it("does not call fetchAgents when hasFetched is true", async () => {
    mockAgents.hasFetched = true;
    await renderMentionItems();

    expect(mockAgents.fetchAgents).not.toHaveBeenCalled();
  });

  // ─── 7. MCP tools loaded async from connected servers ───────────

  it("loads tools from connected+enabled servers with toolCount>0", async () => {
    mockMcp.servers = [
      makeMcpServer("srv1", { serverName: "Server One", toolCount: 3 }),
    ];
    mockMcp.getServerTools.mockResolvedValue([
      { name: "search", description: "Search docs" },
      { name: "execute", description: "Run code" },
    ]);

    const { result } = await renderMentionItems();

    await waitFor(() => {
      const tools = result.current.allItems.filter((i) => i.section === "tools");
      expect(tools).toHaveLength(2);
    });

    const tools = result.current.allItems.filter((i) => i.section === "tools");
    expect(tools[0]).toEqual({
      id: "tool:srv1/search",
      label: "search",
      kind: "tool",
      description: "Server One · Search docs",
      section: "tools",
    });
    expect(tools[1].id).toBe("tool:srv1/execute");
  });

  // ─── 8. MCP tool description falls back to serverName ───────────

  it("uses serverName as description when tool has no description", async () => {
    mockMcp.servers = [
      makeMcpServer("srv1", { serverName: "MyServer", toolCount: 1 }),
    ];
    mockMcp.getServerTools.mockResolvedValue([
      { name: "do_stuff" },
    ]);

    const { result } = await renderMentionItems();

    await waitFor(() => {
      expect(result.current.allItems.filter((i) => i.section === "tools")).toHaveLength(1);
    });

    const tool = result.current.allItems.find((i) => i.section === "tools");
    expect(tool!.description).toBe("MyServer");
  });

  // ─── 9. MCP server without serverName falls back to key ─────────

  it("falls back to server key when serverName is undefined", async () => {
    mockMcp.servers = [
      makeMcpServer("my-key", { toolCount: 1 }),
    ];
    mockMcp.getServerTools.mockResolvedValue([
      { name: "action", description: "Do action" },
    ]);

    const { result } = await renderMentionItems();

    await waitFor(() => {
      expect(result.current.allItems.filter((i) => i.section === "tools")).toHaveLength(1);
    });

    const tool = result.current.allItems.find((i) => i.section === "tools");
    expect(tool!.description).toBe("my-key · Do action");
  });

  // ─── 10. Disconnected/disabled/zero-tool servers skipped ────────

  it("skips disconnected, disabled, or zero-toolCount servers", async () => {
    mockMcp.servers = [
      makeMcpServer("disconnected", { status: "disconnected", toolCount: 5 }),
      makeMcpServer("disabled", { enabled: false, toolCount: 5 }),
      makeMcpServer("no-tools", { toolCount: 0 }),
    ];

    const { result } = await renderMentionItems();

    // Give async effects time to settle
    await new Promise((r) => setTimeout(r, 50));

    expect(mockMcp.getServerTools).not.toHaveBeenCalled();
    expect(result.current.allItems.filter((i) => i.section === "tools")).toHaveLength(0);
  });

  // ─── 11. getServerTools error handled gracefully ────────────────

  it("returns empty tools when getServerTools rejects", async () => {
    mockMcp.servers = [
      makeMcpServer("broken", { serverName: "Broken", toolCount: 3 }),
    ];
    mockMcp.getServerTools.mockRejectedValue(new Error("connection lost"));

    const { result } = await renderMentionItems();

    // Wait for the promise to settle
    await new Promise((r) => setTimeout(r, 50));

    const tools = result.current.allItems.filter((i) => i.section === "tools");
    expect(tools).toHaveLength(0);
  });

  // ─── 12. Multiple servers loaded in parallel ────────────────────

  it("loads tools from multiple servers in parallel", async () => {
    mockMcp.servers = [
      makeMcpServer("srv-a", { serverName: "Alpha", toolCount: 2 }),
      makeMcpServer("srv-b", { serverName: "Beta", toolCount: 1 }),
    ];
    mockMcp.getServerTools.mockImplementation(async (key: string) => {
      if (key === "srv-a") return [{ name: "tool_a1" }, { name: "tool_a2" }];
      if (key === "srv-b") return [{ name: "tool_b1", description: "Beta tool" }];
      return [];
    });

    const { result } = await renderMentionItems();

    await waitFor(() => {
      expect(result.current.allItems.filter((i) => i.section === "tools")).toHaveLength(3);
    });

    const tools = result.current.allItems.filter((i) => i.section === "tools");
    expect(tools.map((t) => t.id)).toEqual([
      "tool:srv-a/tool_a1",
      "tool:srv-a/tool_a2",
      "tool:srv-b/tool_b1",
    ]);
  });

  // ─── 13. Agents appear before tools in allItems ─────────────────

  it("orders agents before tools", async () => {
    mockAgents.agents = [makeAgent("a1", "Agent")];
    mockMcp.servers = [makeMcpServer("srv", { toolCount: 1 })];
    mockMcp.getServerTools.mockResolvedValue([{ name: "tool1" }]);

    const { result } = await renderMentionItems();

    await waitFor(() => {
      expect(result.current.allItems).toHaveLength(2);
    });

    expect(result.current.allItems[0].section).toBe("agents");
    expect(result.current.allItems[1].section).toBe("tools");
  });

  // ─── 14. filterItems("") returns first 20 ──────────────────────

  it('filterItems("") returns at most 20 items', async () => {
    mockAgents.agents = Array.from({ length: 25 }, (_, i) =>
      makeAgent(`a${i}`, `Agent ${i}`),
    );

    const { result } = await renderMentionItems();
    const items = result.current.filterItems("");

    expect(items).toHaveLength(20);
    // Should be the first 20
    expect(items[0].id).toBe("agent:a0");
    expect(items[19].id).toBe("agent:a19");
  });

  // ─── 15. filterItems with query matches label ──────────────────

  it("filters items by label match", async () => {
    mockAgents.agents = [
      makeAgent("a1", "Nitro"),
      makeAgent("a2", "Reviewer"),
      makeAgent("a3", "Nitro Helper"),
    ];

    const { result } = await renderMentionItems();
    const items = result.current.filterItems("nitro");

    expect(items).toHaveLength(2);
    expect(items.map((i) => i.id)).toEqual(["agent:a1", "agent:a3"]);
  });

  // ─── 16. filterItems with query matches description ─────────────

  it("filters items by description match", async () => {
    mockAgents.agents = [
      makeAgent("a1", "Bot", { role: "Code reviewer" }),
      makeAgent("a2", "Helper", { role: "Documentation writer" }),
    ];

    const { result } = await renderMentionItems();
    const items = result.current.filterItems("reviewer");

    expect(items).toHaveLength(1);
    expect(items[0].id).toBe("agent:a1");
  });

  // ─── 17. filterItems accent-insensitive ─────────────────────────

  it("filters accent-insensitive", async () => {
    mockAgents.agents = [
      makeAgent("a1", "Refatoração", { role: "Código limpo" }),
    ];

    const { result } = await renderMentionItems();

    // Query without accents should match label with accents
    const items = result.current.filterItems("refatoracao");
    expect(items).toHaveLength(1);
    expect(items[0].id).toBe("agent:a1");
  });

  // ─── 18. filterItems query max 15 results ──────────────────────

  it("limits filtered results to 15", async () => {
    mockAgents.agents = Array.from({ length: 25 }, (_, i) =>
      makeAgent(`a${i}`, `TestAgent ${i}`),
    );

    const { result } = await renderMentionItems();
    const items = result.current.filterItems("testagent");

    expect(items).toHaveLength(15);
  });

  // ─── 19. filterItems case-insensitive ───────────────────────────

  it("filters case-insensitive", async () => {
    mockAgents.agents = [
      makeAgent("a1", "Shadow"),
    ];

    const { result } = await renderMentionItems();

    expect(result.current.filterItems("shadow")).toHaveLength(1);
    expect(result.current.filterItems("SHADOW")).toHaveLength(1);
    expect(result.current.filterItems("SHaDOW")).toHaveLength(1);
  });

  // ─── 20. filterItems no match returns empty ─────────────────────

  it("returns empty when query matches nothing", async () => {
    mockAgents.agents = [makeAgent("a1", "Nitro")];

    const { result } = await renderMentionItems();
    const items = result.current.filterItems("zzzznothing");

    expect(items).toHaveLength(0);
  });

  // ─── 21. dataVersion changes when allItems changes ──────────────

  it("produces new dataVersion ref when agents change", async () => {
    const { result, rerender } = await renderMentionItems();
    const v1 = result.current.dataVersion;

    mockAgents.agents = [makeAgent("a1", "New Agent")];
    rerender();

    const v2 = result.current.dataVersion;
    expect(v2).not.toBe(v1);
  });

  // ─── 22. dataVersion stable when allItems unchanged ─────────────

  it("keeps same dataVersion ref when agents do not change", async () => {
    mockAgents.agents = [makeAgent("a1", "Agent")];
    const { result, rerender } = await renderMentionItems();
    const v1 = result.current.dataVersion;

    rerender();

    expect(result.current.dataVersion).toBe(v1);
  });

  // ─── 23. MCP servers don't reload when set unchanged ────────────

  it("does not reload MCP tools when server set is unchanged", async () => {
    mockMcp.servers = [makeMcpServer("srv", { toolCount: 2 })];
    mockMcp.getServerTools.mockResolvedValue([{ name: "t1" }]);

    const { result, rerender } = await renderMentionItems();

    await waitFor(() => {
      expect(mockMcp.getServerTools).toHaveBeenCalledTimes(1);
    });

    rerender();

    // Should NOT have called getServerTools again
    expect(mockMcp.getServerTools).toHaveBeenCalledTimes(1);
  });

  // ─── 24. filterItems matches tools across servers ───────────────

  it("filters across both agents and tools", async () => {
    mockAgents.agents = [
      makeAgent("a1", "Search Agent"),
    ];
    mockMcp.servers = [makeMcpServer("srv", { serverName: "API", toolCount: 2 })];
    mockMcp.getServerTools.mockResolvedValue([
      { name: "search_docs", description: "Search documentation" },
      { name: "run_query", description: "Execute query" },
    ]);

    const { result } = await renderMentionItems();

    await waitFor(() => {
      expect(result.current.allItems).toHaveLength(3);
    });

    const items = result.current.filterItems("search");
    expect(items).toHaveLength(2);
    expect(items.some((i) => i.section === "agents")).toBe(true);
    expect(items.some((i) => i.section === "tools")).toBe(true);
  });

  // ─── 25. Server with toolCount undefined treated as 0 ───────────

  it("treats undefined toolCount as 0 and skips the server", async () => {
    mockMcp.servers = [
      { key: "srv", status: "connected", enabled: true } as any,
    ];

    const { result } = await renderMentionItems();

    await new Promise((r) => setTimeout(r, 50));

    expect(mockMcp.getServerTools).not.toHaveBeenCalled();
    expect(result.current.allItems).toHaveLength(0);
  });
});

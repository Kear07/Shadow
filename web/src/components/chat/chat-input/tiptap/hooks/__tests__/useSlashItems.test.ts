/**
 * Testes unitários para useSlashItems — hook que provê itens do popover "/".
 *
 * Cobre: quick prompts (defaults + user-configured), skills (enabled/disabled),
 * MCP servers + tools (async, parentMcpKey), files (/api/files fetch), directory hint,
 * filterItems (query vazia, texto, accent-insensitive), limit 50, dataVersion,
 * importFromConfig on mount, error handling.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";

// ─── Hoisted mocks ──────────────────────────────────────────────────────────

const mockSkills = vi.hoisted(() => ({
  skills: [] as Array<{
    slug: string;
    name: string;
    description: string;
    enabled: boolean;
    source: string;
    hasScripts: boolean;
    content: string;
    path: string;
  }>,
}));

const mockMcp = vi.hoisted(() => ({
  servers: [] as Array<{
    key: string;
    type: string;
    enabled: boolean;
    status?: string;
    serverName?: string;
    url?: string;
  }>,
  importFromConfig: vi.fn(),
  getServerTools: vi.fn().mockResolvedValue([]),
}));

const mockChat = vi.hoisted(() => ({
  workingDirectory: null as string | null,
}));

const mockQuickPrompts = vi.hoisted(() => ({
  loadQuickPrompts: vi.fn(() => [] as Array<{ id: string; label: string; prompt: string }>),
}));

vi.mock("@/store/skillsStore", () => ({
  useSkillsStore: (sel: any) => sel(mockSkills),
}));

vi.mock("@/store/mcpStore", () => ({
  useMCPStore: Object.assign(
    (sel: any) => sel(mockMcp),
    { getState: () => mockMcp },
  ),
}));

vi.mock("@/store/chatStore", () => ({
  useChatStore: (sel: any) => sel(mockChat),
}));

vi.mock("@/lib/quick-prompts", () => ({
  loadQuickPrompts: () => mockQuickPrompts.loadQuickPrompts(),
}));

vi.mock("@/components/chat/utils", () => ({
  stripDiacritics: (s: string) =>
    s.normalize("NFD").replaceAll(/[\u0300-\u036f]/g, ""),
}));

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makeSkill(
  slug: string,
  name: string,
  enabled: boolean,
  description = "",
) {
  return {
    slug,
    name,
    description,
    enabled,
    source: "local" as const,
    hasScripts: false,
    content: "",
    path: `/skills/${slug}`,
  };
}

function makeMcpServer(
  key: string,
  opts: Partial<{
    status: string;
    enabled: boolean;
    serverName: string;
    url: string;
  }> = {},
) {
  return {
    key,
    type: "remote" as const,
    enabled: opts.enabled ?? true,
    status: opts.status ?? "connected",
    serverName: opts.serverName,
    url: opts.url ?? `http://localhost:9000/${key}`,
  };
}

function jsonResponse(body: unknown, status = 200) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  );
}

// ─── Test suite ──────────────────────────────────────────────────────────────

describe("useSlashItems", () => {
  let fetchSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    mockSkills.skills = [];
    mockMcp.servers = [];
    mockMcp.getServerTools.mockResolvedValue([]);
    mockChat.workingDirectory = null;
    mockQuickPrompts.loadQuickPrompts.mockReturnValue([]);

    fetchSpy = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchSpy);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function renderSlashItems() {
    const { useSlashItems } = await import("../useSlashItems");
    return renderHook(() => useSlashItems());
  }

  // ─── 1. Default quick prompts ────────────────────────────────────

  it("returns 4 default quick prompts when user has none configured", async () => {
    const { result } = await renderSlashItems();
    const items = result.current.filterItems("");
    const qps = items.filter((i) => i.section === "quick-prompts");
    expect(qps).toHaveLength(4);
    expect(qps.map((p) => p.id)).toEqual([
      "qp:explain",
      "qp:review",
      "qp:test",
      "qp:refactor",
    ]);
    qps.forEach((p) => {
      expect(p.kind).toBe("quick-prompt");
      expect(p.promptText).toBeTruthy();
    });
  });

  // ─── 2. User-configured quick prompts replace defaults ──────────

  it("uses user-configured quick prompts instead of defaults", async () => {
    mockQuickPrompts.loadQuickPrompts.mockReturnValue([
      { id: "custom1", label: "Meu prompt", prompt: "faça algo" },
    ]);
    const { result } = await renderSlashItems();
    const items = result.current.filterItems("");
    const qps = items.filter((i) => i.section === "quick-prompts");
    expect(qps).toHaveLength(1);
    expect(qps[0].id).toBe("qp:custom1");
    expect(qps[0].label).toBe("Meu prompt");
    expect(qps[0].promptText).toBe("faça algo");
  });

  // ─── 3. Enabled skills appear, disabled filtered out ─────────────

  it("includes only enabled skills", async () => {
    mockSkills.skills = [
      makeSkill("git", "Git Workflow", true, "Workflow git"),
      makeSkill("review", "Code Review", false, "Review de código"),
      makeSkill("debug", "Debugging", true, "Debug skill"),
    ];
    const { result } = await renderSlashItems();
    const items = result.current.filterItems("");
    const skills = items.filter((i) => i.section === "skills");
    expect(skills).toHaveLength(2);
    expect(skills.map((s) => s.id)).toEqual(["skill:git", "skill:debug"]);
    expect(skills[0].kind).toBe("skill");
  });

  // ─── 4. MCP connected servers appear ─────────────────────────────

  it("shows connected+enabled MCP servers", async () => {
    mockMcp.servers = [
      makeMcpServer("server-a", { serverName: "Server Alpha" }),
      makeMcpServer("server-b", { status: "disconnected" }),
      makeMcpServer("server-c", { enabled: false }),
    ];
    const { result } = await renderSlashItems();

    // Wait for async MCP loading
    await waitFor(() => {
      const items = result.current.filterItems("");
      const mcp = items.filter((i) => i.section === "mcp");
      expect(mcp.length).toBeGreaterThanOrEqual(1);
    });

    const items = result.current.filterItems("");
    const mcp = items.filter((i) => i.section === "mcp");
    // Only server-a is connected + enabled
    expect(mcp.some((i) => i.id === "mcp:server-a")).toBe(true);
    expect(mcp.some((i) => i.id === "mcp:server-b")).toBe(false);
    expect(mcp.some((i) => i.id === "mcp:server-c")).toBe(false);
  });

  // ─── 5. MCP tools loaded async with parentMcpKey ─────────────────

  it("loads MCP tools async and sets parentMcpKey", async () => {
    mockMcp.servers = [
      makeMcpServer("my-server", { serverName: "MyServer" }),
    ];
    mockMcp.getServerTools.mockResolvedValue([
      { name: "search_docs", description: "Search documentation" },
      { name: "run_query", description: "Run a query" },
    ]);
    const { result } = await renderSlashItems();

    await waitFor(() => {
      const items = result.current.filterItems("");
      const tools = items.filter((i) => i.kind === "tool");
      expect(tools).toHaveLength(2);
    });

    const items = result.current.filterItems("");
    const tools = items.filter((i) => i.kind === "tool");
    expect(tools[0].id).toBe("tool:my-server/search_docs");
    expect(tools[0].label).toBe("search_docs");
    expect(tools[0].parentMcpKey).toBe("my-server");
    expect(tools[0].section).toBe("mcp");
    expect(tools[1].parentMcpKey).toBe("my-server");
  });

  // ─── 6. MCP tool fetch failure still shows server ────────────────

  it("shows server entry even when getServerTools rejects", async () => {
    mockMcp.servers = [
      makeMcpServer("broken-server", { serverName: "Broken" }),
    ];
    mockMcp.getServerTools.mockRejectedValue(new Error("connection lost"));
    const { result } = await renderSlashItems();

    await waitFor(() => {
      const items = result.current.filterItems("");
      const mcp = items.filter((i) => i.section === "mcp");
      expect(mcp).toHaveLength(1);
    });

    const items = result.current.filterItems("");
    const mcp = items.filter((i) => i.section === "mcp");
    expect(mcp[0].id).toBe("mcp:broken-server");
    expect(mcp[0].label).toBe("Broken");
  });

  // ─── 7. filterItems("") returns all items ────────────────────────

  it('filterItems("") returns prompts + skills + directory hint', async () => {
    mockSkills.skills = [makeSkill("s1", "Skill One", true)];
    const { result } = await renderSlashItems();
    const items = result.current.filterItems("");

    expect(items.filter((i) => i.section === "quick-prompts").length).toBe(4);
    expect(items.filter((i) => i.section === "skills").length).toBe(1);
    // Directory hint always present
    const hints = items.filter((i) => i.kind === "hint");
    expect(hints).toHaveLength(1);
    // Hint is last
    expect(items[items.length - 1].kind).toBe("hint");
  });

  // ─── 8. filterItems filters by name ──────────────────────────────

  it("filters items by query matching label", async () => {
    mockSkills.skills = [
      makeSkill("git", "Git Workflow", true, "Git stuff"),
      makeSkill("react", "React Best Practices", true, "React stuff"),
    ];
    const { result } = await renderSlashItems();
    const items = result.current.filterItems("git");
    const skills = items.filter((i) => i.section === "skills");
    expect(skills).toHaveLength(1);
    expect(skills[0].id).toBe("skill:git");
  });

  // ─── 9. filterItems accent-insensitive ────────────────────────────

  it("filters accent-insensitive", async () => {
    mockSkills.skills = [
      makeSkill("refatoracao", "Refatoração", true, "Refatorar código"),
    ];
    const { result } = await renderSlashItems();

    // Query without accent should match label with accent
    const items = result.current.filterItems("refatoracao");
    const skills = items.filter((i) => i.section === "skills");
    expect(skills).toHaveLength(1);
    expect(skills[0].id).toBe("skill:refatoracao");
  });

  // ─── 10. filterItems matches description and promptText ──────────

  it("matches against description and promptText fields", async () => {
    // Default quick prompts have promptText, search by that
    const { result } = await renderSlashItems();
    // "SOLID" appears in the refactor promptText
    const items = result.current.filterItems("solid");
    const qps = items.filter((i) => i.section === "quick-prompts");
    expect(qps.some((p) => p.id === "qp:refactor")).toBe(true);
  });

  // ─── 11. Directory hint when no workingDirectory ──────────────────

  it("shows 'Abrir diretório' hint when workingDirectory is null", async () => {
    mockChat.workingDirectory = null;
    const { result } = await renderSlashItems();
    const items = result.current.filterItems("");
    const hint = items.find((i) => i.id === "hint:no-directory");
    expect(hint).toBeDefined();
    expect(hint!.label).toBe("Abrir diretório de trabalho…");
    expect(hint!.kind).toBe("hint");
    expect(hint!.section).toBe("files");
  });

  // ─── 12. Directory item when workingDirectory is set ──────────────

  it("shows directory name as hint when workingDirectory is set", async () => {
    mockChat.workingDirectory = "/Users/dev/my-project";
    fetchSpy.mockResolvedValue(
      new Response(JSON.stringify({ items: [] }), { status: 200 }),
    );

    const { result } = await renderSlashItems();
    await waitFor(() => {
      const items = result.current.filterItems("");
      const hint = items.find((i) => i.id === "hint:change-directory");
      expect(hint).toBeDefined();
    });

    const items = result.current.filterItems("");
    const hint = items.find((i) => i.id === "hint:change-directory");
    expect(hint!.label).toBe("my-project");
    expect(hint!.description).toBe("/Users/dev/my-project");
    // Hint is always last
    expect(items[items.length - 1]).toBe(hint);
  });

  // ─── 13. Files fetched and included ───────────────────────────────

  it("fetches files from /api/files and includes them in results", async () => {
    mockChat.workingDirectory = "/home/dev/project";
    fetchSpy.mockResolvedValue(
      new Response(
        JSON.stringify({
          items: [
            { name: "index.ts", path: "src/index.ts", type: "file" },
            { name: "utils", path: "src/utils", type: "folder" },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const { result } = await renderSlashItems();

    await waitFor(() => {
      const items = result.current.filterItems("");
      const files = items.filter((i) => i.section === "files" && i.kind !== "hint");
      expect(files).toHaveLength(2);
    });

    const items = result.current.filterItems("");
    const files = items.filter((i) => i.section === "files" && i.kind !== "hint");

    expect(files[0].id).toBe("file:src/index.ts");
    expect(files[0].label).toBe("index.ts");
    expect(files[0].kind).toBe("file");
    expect(files[0].description).toBe("src/index.ts");

    expect(files[1].id).toBe("folder:src/utils");
    expect(files[1].label).toBe("utils");
    expect(files[1].kind).toBe("folder");

    // Fetch was called with correct URL
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/files?dir=%2Fhome%2Fdev%2Fproject&query=",
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  // ─── 14. Files — description omitted when path === name ──────────

  it("omits file description when path equals name", async () => {
    mockChat.workingDirectory = "/project";
    fetchSpy.mockResolvedValue(
      new Response(
        JSON.stringify({
          items: [{ name: "README.md", path: "README.md", type: "file" }],
        }),
        { status: 200 },
      ),
    );

    const { result } = await renderSlashItems();
    await waitFor(() => {
      const items = result.current.filterItems("");
      expect(items.some((i) => i.id === "file:README.md")).toBe(true);
    });

    const file = result.current.filterItems("").find((i) => i.id === "file:README.md");
    expect(file!.description).toBeUndefined();
  });

  // ─── 15. File fetch error clears file items ───────────────────────

  it("clears file items on fetch error (non-abort)", async () => {
    mockChat.workingDirectory = "/project";
    fetchSpy.mockResolvedValue(
      new Response("Internal Server Error", { status: 500 }),
    );

    const { result } = await renderSlashItems();

    await waitFor(() => {
      // After error, should have no file items (just the hint)
      const items = result.current.filterItems("");
      const files = items.filter((i) => i.section === "files" && i.kind !== "hint");
      expect(files).toHaveLength(0);
    });
  });

  // ─── 16. File fetch — items capped at 20 ──────────────────────────

  it("caps file items at 20", async () => {
    mockChat.workingDirectory = "/project";
    const manyFiles = Array.from({ length: 30 }, (_, i) => ({
      name: `file-${i}.ts`,
      path: `src/file-${i}.ts`,
      type: "file",
    }));
    fetchSpy.mockResolvedValue(
      new Response(JSON.stringify({ items: manyFiles }), { status: 200 }),
    );

    const { result } = await renderSlashItems();
    await waitFor(() => {
      const items = result.current.filterItems("");
      const files = items.filter((i) => i.section === "files" && i.kind !== "hint");
      expect(files).toHaveLength(20);
    });
  });

  // ─── 17. Max 50 items limit ───────────────────────────────────────

  it("limits total results to 50", async () => {
    // 4 default quick prompts + 60 enabled skills = 64 before limit
    mockSkills.skills = Array.from({ length: 60 }, (_, i) =>
      makeSkill(`s${i}`, `Skill ${i}`, true),
    );
    const { result } = await renderSlashItems();
    const items = result.current.filterItems("");
    expect(items).toHaveLength(50);
  });

  // ─── 18. dataVersion changes when skills change ───────────────────

  it("dataVersion changes when skills data changes", async () => {
    const { result, rerender } = await renderSlashItems();
    const v1 = result.current.dataVersion;

    // Change skills
    mockSkills.skills = [makeSkill("new-skill", "New Skill", true)];
    rerender();

    const v2 = result.current.dataVersion;
    // dataVersion is a new object reference each time deps change
    expect(v2).not.toBe(v1);
  });

  // ─── 19. importFromConfig called on mount ─────────────────────────

  it("calls importFromConfig on mount", async () => {
    await renderSlashItems();
    expect(mockMcp.importFromConfig).toHaveBeenCalledTimes(1);
  });

  // ─── 20. filterItems returns correct sections order ───────────────

  it("returns items in order: quick-prompts → skills → mcp → files → hint", async () => {
    mockSkills.skills = [makeSkill("s1", "SkillA", true)];
    mockMcp.servers = [makeMcpServer("srv1")];
    mockChat.workingDirectory = "/project";
    fetchSpy.mockResolvedValue(
      new Response(
        JSON.stringify({
          items: [{ name: "a.ts", path: "a.ts", type: "file" }],
        }),
        { status: 200 },
      ),
    );

    const { result } = await renderSlashItems();

    await waitFor(() => {
      const items = result.current.filterItems("");
      expect(items.some((i) => i.section === "mcp")).toBe(true);
      expect(items.some((i) => i.kind === "file")).toBe(true);
    });

    const items = result.current.filterItems("");
    const sections = items.map((i) => i.section);

    // Find first index of each section
    const firstQP = sections.indexOf("quick-prompts");
    const firstSkills = sections.indexOf("skills");
    const firstMcp = sections.indexOf("mcp");
    const firstFiles = sections.indexOf("files");

    expect(firstQP).toBeLessThan(firstSkills);
    expect(firstSkills).toBeLessThan(firstMcp);
    expect(firstMcp).toBeLessThan(firstFiles);

    // Last item is the hint
    expect(items[items.length - 1].kind).toBe("hint");
  });

  // ─── 21. filterItems query hides non-matching directory hint ──────

  it("hides directory hint when query does not match it", async () => {
    mockChat.workingDirectory = "/Users/dev/my-project";
    fetchSpy.mockResolvedValue(
      new Response(JSON.stringify({ items: [] }), { status: 200 }),
    );

    const { result } = await renderSlashItems();
    await waitFor(() => {
      const items = result.current.filterItems("");
      expect(items.some((i) => i.id === "hint:change-directory")).toBe(true);
    });

    // Query that doesn't match "my-project" or its description
    const items = result.current.filterItems("zzzznothing");
    const hint = items.find((i) => i.kind === "hint");
    expect(hint).toBeUndefined();
  });

  // ─── 22. directory hint matches query ─────────────────────────────

  it("keeps directory hint when query matches its label", async () => {
    mockChat.workingDirectory = "/Users/dev/my-project";
    fetchSpy.mockResolvedValue(
      new Response(JSON.stringify({ items: [] }), { status: 200 }),
    );

    const { result } = await renderSlashItems();
    await waitFor(() => {
      const items = result.current.filterItems("");
      expect(items.some((i) => i.id === "hint:change-directory")).toBe(true);
    });

    const items = result.current.filterItems("my-proj");
    const hint = items.find((i) => i.kind === "hint");
    expect(hint).toBeDefined();
    expect(hint!.id).toBe("hint:change-directory");
  });

  // ─── 23. MCP servers don't reload when set hasn't changed ─────────

  it("does not reload MCP tools when server set is unchanged", async () => {
    mockMcp.servers = [makeMcpServer("s1")];
    const { result, rerender } = await renderSlashItems();

    await waitFor(() => {
      expect(mockMcp.getServerTools).toHaveBeenCalledTimes(1);
    });

    // Rerender with same servers reference
    rerender();

    // Should NOT have called getServerTools again
    expect(mockMcp.getServerTools).toHaveBeenCalledTimes(1);
  });

  // ─── 24. Files empty response ({items: undefined}) handled ────────

  it("handles missing items key in files response", async () => {
    mockChat.workingDirectory = "/project";
    fetchSpy.mockResolvedValue(
      new Response(JSON.stringify({}), { status: 200 }),
    );

    const { result } = await renderSlashItems();

    await waitFor(() => {
      // Should settle without crashing; fileItems = []
      const items = result.current.filterItems("");
      const files = items.filter((i) => i.section === "files" && i.kind !== "hint");
      expect(files).toHaveLength(0);
    });
  });

  // ─── 25. filterItems with query filters across all sections ───────

  it("filters across all sections simultaneously", async () => {
    mockQuickPrompts.loadQuickPrompts.mockReturnValue([
      { id: "build", label: "Build project", prompt: "build it" },
    ]);
    mockSkills.skills = [
      makeSkill("build-tool", "Build Tool", true, "Build helper"),
    ];
    mockMcp.servers = [
      makeMcpServer("build-server", { serverName: "BuildServer" }),
    ];

    const { result } = await renderSlashItems();

    await waitFor(() => {
      const items = result.current.filterItems("build");
      expect(items.length).toBeGreaterThanOrEqual(3);
    });

    const items = result.current.filterItems("build");
    expect(items.some((i) => i.section === "quick-prompts")).toBe(true);
    expect(items.some((i) => i.section === "skills")).toBe(true);
    expect(items.some((i) => i.section === "mcp")).toBe(true);
  });
});

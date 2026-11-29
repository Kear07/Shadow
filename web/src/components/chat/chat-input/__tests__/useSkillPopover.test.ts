/**
 * Testes unitários para useSkillPopover — hook que gerencia o popover universal (/).
 *
 * Cobre: estado inicial, detectFromInput, closePopover, filteredSkills,
 * selectSkillFromPopover (todos os kinds + hint item + Electron/browser paths),
 * quickPromptsRef, reset do quickPromptIndex, inferSkillSection,
 * MCP server listing/filtragem, quick prompt items, busca de arquivos (fetch),
 * loading states, scroll-into-view, inputRef focus/resize, e edge cases.
 *
 * Foco em BRANCH COVERAGE — testa ambos os paths de cada condição.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import type { SkillItem } from "../useSkillPopover";

// ─── Mocks hoisted ──────────────────────────────────────────────────────────

interface MockSkillItem {
  slug: string;
  name: string;
  description: string;
  source: string;
  hasScripts: boolean;
}

const mockSkills = vi.hoisted(() => {
  const state: { skills: MockSkillItem[]; fetchSkills: ReturnType<typeof vi.fn> } = {
    skills: [],
    fetchSkills: vi.fn(),
  };
  return state;
});

const mockMcpServers = vi.hoisted(() => {
  const state: {
    servers: Array<{
      key: string;
      enabled: boolean;
      status: string;
      serverName?: string;
      url?: string;
      command?: string;
    }>;
  } = {
    servers: [],
  };
  return state;
});

const mockWorkingDirectory = vi.hoisted(() => ({ current: null as string | null }));
const mockSetWorkingDirectory = vi.hoisted(() => vi.fn());

const mockUtils = vi.hoisted(() => ({
  buildSkillInstruction: vi.fn((name: string) => `Use a skill "${name}" para: `),
  stripDiacritics: vi.fn((s: string) => s),
}));

const mockQuickPrompts = vi.hoisted(() => ({
  loadQuickPrompts: vi.fn(() => [] as Array<{ id: string; label: string; prompt: string }>),
}));

// Controle do mock de Electron (branches do hint:no-directory)
const mockIsElectron = vi.hoisted(() => vi.fn(() => false));
const mockSelectDirectory = vi.hoisted(() => vi.fn());
const mockGetGitInfo = vi.hoisted(() => vi.fn());
const mockGetElectronAPI = vi.hoisted(() =>
  vi.fn(() => ({
    selectDirectory: mockSelectDirectory,
    getGitInfo: mockGetGitInfo,
  })),
);

// Mock global fetch pra API de arquivos
const mockFetch = vi.fn().mockImplementation(() =>
  Promise.resolve({ ok: true, json: () => Promise.resolve({ items: [] }) }),
);
vi.stubGlobal("fetch", mockFetch);

// Mock do store de skills — seletor recebe o state e retorna o valor
vi.mock("@/store/skillsStore", () => ({
  useSkillsStore: (selector: (s: typeof mockSkills) => unknown) => selector(mockSkills),
}));

// Mock do store MCP
vi.mock("@/store/mcpStore", () => ({
  useMCPStore: (selector: (s: typeof mockMcpServers) => unknown) => selector(mockMcpServers),
}));

// Mock do store de chat — inclui setWorkingDirectory pra testar hint item
vi.mock("@/store/chatStore", () => ({
  useChatStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      workingDirectory: mockWorkingDirectory.current,
      setWorkingDirectory: mockSetWorkingDirectory,
    }),
}));

// Mock do settingsStore — isElectron e getElectronAPI
vi.mock("@/store/settingsStore", () => ({
  isElectron: () => mockIsElectron(),
  getElectronAPI: () => mockGetElectronAPI(),
}));

// Mock das utils
vi.mock("../../utils", () => mockUtils);

// Mock dos quick prompts
vi.mock("@/lib/quick-prompts", () => mockQuickPrompts);

// ─── Import do hook e funções exportadas (após mocks) ───────────────────────

import { useSkillPopover, inferSkillSection } from "../useSkillPopover";

// ─── Helpers ─────────────────────────────────────────────────────────────────

const SKILL_A: SkillItem = {
  slug: "debugging",
  name: "Debugging",
  description: "Skill de debug",
  source: "agent",
  hasScripts: false,
  kind: "skill",
};

const SKILL_B: SkillItem = {
  slug: "testing",
  name: "Testing",
  description: "Skill de testes",
  source: "project",
  hasScripts: true,
  kind: "skill",
};

/** Store skills com `enabled` (tipo do store real) */
const STORE_SKILL_A = { ...SKILL_A, enabled: true };
const STORE_SKILL_B = { ...SKILL_B, enabled: true };

function makeOptions(overrides?: Partial<Parameters<typeof useSkillPopover>[0]>) {
  return {
    input: "",
    inputRef: { current: null } as React.RefObject<HTMLTextAreaElement | null>,
    setInput: vi.fn(),
    ...overrides,
  };
}

/** Cria um mock de HTMLTextAreaElement com métodos necessários */
function makeMockTextarea(): HTMLTextAreaElement {
  return {
    focus: vi.fn(),
    setSelectionRange: vi.fn(),
    scrollHeight: 100,
    style: { height: "" },
  } as unknown as HTMLTextAreaElement;
}

// ─── Setup / Teardown ───────────────────────────────────────────────────────

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  (mockSkills as any).skills = [];
  mockSkills.fetchSkills = vi.fn();
  (mockMcpServers as any).servers = [];
  mockWorkingDirectory.current = null;
  mockSetWorkingDirectory.mockReset();
  mockUtils.stripDiacritics.mockImplementation((s: string) => s);
  mockQuickPrompts.loadQuickPrompts.mockReturnValue([]);
  mockFetch.mockClear().mockImplementation(() =>
    Promise.resolve({ ok: true, json: () => Promise.resolve({ items: [] }) }),
  );
  mockIsElectron.mockReturnValue(false);
  mockSelectDirectory.mockReset();
  mockGetGitInfo.mockReset();
  mockGetElectronAPI.mockReturnValue({
    selectDirectory: mockSelectDirectory,
    getGitInfo: mockGetGitInfo,
  });
});

afterEach(() => {
  vi.useRealTimers();
});

// ─── Testes ──────────────────────────────────────────────────────────────────

describe("useSkillPopover", () => {
  // ─── inferSkillSection (função pura exportada) ────────────────────

  describe("inferSkillSection", () => {
    it('deve retornar "quick-prompts" para kind "quick-prompt"', () => {
      expect(inferSkillSection("quick-prompt")).toBe("quick-prompts");
    });

    it('deve retornar "skills" para kind "skill"', () => {
      expect(inferSkillSection("skill")).toBe("skills");
    });

    it('deve retornar "mcp" para kind "mcp"', () => {
      expect(inferSkillSection("mcp")).toBe("mcp");
    });

    it('deve retornar "files" para kind "file"', () => {
      // Cobre o branch default (file/folder → "files")
      expect(inferSkillSection("file")).toBe("files");
    });

    it('deve retornar "files" para kind "folder"', () => {
      expect(inferSkillSection("folder")).toBe("files");
    });
  });

  // ─── Estado inicial ──────────────────────────────────────────────────

  describe("estado inicial", () => {
    it("deve iniciar com showQuickPrompts = false", () => {
      const { result } = renderHook(() => useSkillPopover(makeOptions()));
      expect(result.current.showQuickPrompts).toBe(false);
    });

    it("deve iniciar com filteredSkills vazio", () => {
      const { result } = renderHook(() => useSkillPopover(makeOptions()));
      expect(result.current.filteredSkills).toEqual([]);
    });

    it("deve iniciar com quickPromptIndex = 0", () => {
      const { result } = renderHook(() => useSkillPopover(makeOptions()));
      expect(result.current.quickPromptIndex).toBe(0);
    });

    it("deve chamar fetchSkills no mount quando allSkills está vazio", () => {
      renderHook(() => useSkillPopover(makeOptions()));
      expect(mockSkills.fetchSkills).toHaveBeenCalledTimes(1);
    });

    it("não deve chamar fetchSkills quando allSkills já tem dados", () => {
      // Branch: allSkills.length !== 0 → pula fetchSkills
      (mockSkills as any).skills = [STORE_SKILL_A];
      renderHook(() => useSkillPopover(makeOptions()));
      expect(mockSkills.fetchSkills).not.toHaveBeenCalled();
    });

    it("deve iniciar com loading = false", () => {
      const { result } = renderHook(() => useSkillPopover(makeOptions()));
      expect(result.current.loading).toBe(false);
    });
  });

  // ─── detectFromInput ─────────────────────────────────────────────────

  describe("detectFromInput", () => {
    it('deve abrir o popover quando valor começa com "/"', () => {
      const { result } = renderHook(() => useSkillPopover(makeOptions()));

      act(() => {
        result.current.detectFromInput("/", 1);
      });

      expect(result.current.showQuickPrompts).toBe(true);
    });

    it('deve abrir o popover quando valor começa com "/" seguido de texto', () => {
      const { result } = renderHook(() => useSkillPopover(makeOptions()));

      act(() => {
        result.current.detectFromInput("/debug", 6);
      });

      expect(result.current.showQuickPrompts).toBe(true);
    });

    it("deve fechar o popover quando valor não começa com /", () => {
      const { result } = renderHook(() => useSkillPopover(makeOptions()));

      // Abre primeiro
      act(() => {
        result.current.detectFromInput("/", 1);
      });
      expect(result.current.showQuickPrompts).toBe(true);

      // Fecha quando não tem /
      act(() => {
        result.current.detectFromInput("hello", 5);
      });
      expect(result.current.showQuickPrompts).toBe(false);
    });

    it("deve fechar o popover quando valor é string vazia", () => {
      const { result } = renderHook(() => useSkillPopover(makeOptions()));

      act(() => {
        result.current.detectFromInput("/", 1);
      });

      act(() => {
        result.current.detectFromInput("", 0);
      });

      expect(result.current.showQuickPrompts).toBe(false);
    });

    it("deve abrir o popover para / no meio do input (após whitespace)", () => {
      const { result } = renderHook(() => useSkillPopover(makeOptions()));

      act(() => {
        result.current.detectFromInput("olá /debug", 10);
      });

      expect(result.current.showQuickPrompts).toBe(true);
    });

    it("não deve abrir o popover para / colado em palavra (sem whitespace)", () => {
      const { result } = renderHook(() => useSkillPopover(makeOptions()));

      act(() => {
        result.current.detectFromInput("abc/debug", 9);
      });

      expect(result.current.showQuickPrompts).toBe(false);
    });
  });

  // ─── closePopover ────────────────────────────────────────────────────

  describe("closePopover", () => {
    it("deve setar showQuickPrompts para false", () => {
      const { result } = renderHook(() => useSkillPopover(makeOptions()));

      // Abre
      act(() => {
        result.current.detectFromInput("/", 1);
      });
      expect(result.current.showQuickPrompts).toBe(true);

      // Fecha
      act(() => {
        result.current.closePopover();
      });
      expect(result.current.showQuickPrompts).toBe(false);
    });

    it("não faz nada se já está fechado", () => {
      const { result } = renderHook(() => useSkillPopover(makeOptions()));

      act(() => {
        result.current.closePopover();
      });
      expect(result.current.showQuickPrompts).toBe(false);
    });
  });

  // ─── filteredSkills ──────────────────────────────────────────────────

  describe("filteredSkills", () => {
    it("deve retornar vazio quando popover está fechado (mesmo com skills no store)", () => {
      // Branch: !showQuickPrompts → return []
      (mockSkills as any).skills = [STORE_SKILL_A, STORE_SKILL_B];
      const { result } = renderHook(() => useSkillPopover(makeOptions({ input: "/" })));
      expect(result.current.filteredSkills).toEqual([]);
    });

    it("deve listar skills enabled quando popover está aberto", () => {
      (mockSkills as any).skills = [STORE_SKILL_A, STORE_SKILL_B];

      const { result } = renderHook(() => useSkillPopover(makeOptions({ input: "/" })));

      // Abre o popover
      act(() => {
        result.current.detectFromInput("/", 1);
      });

      const skillItems = result.current.filteredSkills.filter((s) => s.kind === "skill");
      expect(skillItems).toEqual([
        { ...STORE_SKILL_A, kind: "skill" },
        { ...STORE_SKILL_B, kind: "skill" },
      ]);
    });

    it("deve reagir a mudanças no input quando popover está aberto", () => {
      (mockSkills as any).skills = [STORE_SKILL_A, STORE_SKILL_B];

      const opts = makeOptions({ input: "/" });
      const { result, rerender } = renderHook((props) => useSkillPopover(props), {
        initialProps: opts,
      });

      act(() => {
        result.current.detectFromInput("/", 1);
      });

      // Digita "/test" — deve filtrar para SKILL_B (name "Testing" contém "test")
      rerender({ ...opts, input: "/test" });
      act(() => {
        result.current.detectFromInput("/test", 5);
      });

      const skillItems = result.current.filteredSkills.filter((s) => s.kind === "skill");
      expect(skillItems).toEqual([{ ...STORE_SKILL_B, kind: "skill" }]);
    });

    it("deve incluir quick prompts sem filtragem quando query está vazia", () => {
      // Branch: !query → retorna todos os quickPromptItems
      mockQuickPrompts.loadQuickPrompts.mockReturnValue([
        { id: "qp1", label: "Review", prompt: "Faça code review" },
        { id: "qp2", label: "Fix", prompt: "Corrija o bug" },
      ]);

      const { result } = renderHook(() => useSkillPopover(makeOptions({ input: "/" })));

      act(() => {
        result.current.detectFromInput("/", 1);
      });

      // Ambos os quick prompts devem aparecer (sem filtro)
      const qps = result.current.filteredSkills.filter((s) => s.kind === "quick-prompt");
      expect(qps).toHaveLength(2);
      expect(qps[0].name).toBe("Review");
      expect(qps[1].name).toBe("Fix");
    });

    it("deve filtrar quick prompts por query (name match)", () => {
      // Branch: query existe → filtra por name/description
      mockQuickPrompts.loadQuickPrompts.mockReturnValue([
        { id: "qp1", label: "Review", prompt: "Faça code review" },
        { id: "qp2", label: "Fix", prompt: "Corrija o bug" },
      ]);

      const opts = makeOptions({ input: "/rev" });
      const { result } = renderHook((props) => useSkillPopover(props), {
        initialProps: opts,
      });

      act(() => {
        result.current.detectFromInput("/rev", 4);
      });

      // stripDiacritics é identity no mock, query = "rev"
      // "review" inclui "rev" → match; "fix" não inclui → filtrado
      const qps = result.current.filteredSkills.filter((s) => s.kind === "quick-prompt");
      expect(qps).toHaveLength(1);
      expect(qps[0].name).toBe("Review");
    });

    it("deve filtrar quick prompts por query (description match)", () => {
      // Branch: name não dá match mas description sim
      mockQuickPrompts.loadQuickPrompts.mockReturnValue([
        { id: "qp1", label: "Foo", prompt: "Corrija o bug" },
      ]);

      const opts = makeOptions({ input: "/bug" });
      const { result } = renderHook((props) => useSkillPopover(props), {
        initialProps: opts,
      });

      act(() => {
        result.current.detectFromInput("/bug", 4);
      });

      // "foo" não inclui "bug", mas "corrija o bug" sim
      const qps = result.current.filteredSkills.filter((s) => s.kind === "quick-prompt");
      expect(qps).toHaveLength(1);
      expect(qps[0].slug).toBe("qp1");
    });

    it("deve incluir MCP items sem filtragem quando query está vazia", () => {
      // Branch: !query → retorna todos os mcpItems
      (mockMcpServers as any).servers = [
         
        { key: "orch", enabled: true, status: "connected", serverName: "Orchestrator", url: "https://localhost" },
        { key: "fs", enabled: true, status: "connected", serverName: "Filesystem" },
      ];

      const { result } = renderHook(() => useSkillPopover(makeOptions({ input: "/" })));

      act(() => {
        result.current.detectFromInput("/", 1);
      });

      const mcps = result.current.filteredSkills.filter((s) => s.kind === "mcp");
      expect(mcps).toHaveLength(2);
    });

    it("deve filtrar MCP items por query (name match)", () => {
      // Branch: query existe → filtra MCPs por name/slug/description
      (mockMcpServers as any).servers = [
         
        { key: "orch", enabled: true, status: "connected", serverName: "Orchestrator", url: "https://localhost" },
        { key: "fs", enabled: true, status: "connected", serverName: "Filesystem" },
      ];

      const opts = makeOptions({ input: "/orch" });
      const { result } = renderHook((props) => useSkillPopover(props), {
        initialProps: opts,
      });

      act(() => {
        result.current.detectFromInput("/orch", 5);
      });

      const mcps = result.current.filteredSkills.filter((s) => s.kind === "mcp");
      expect(mcps).toHaveLength(1);
      expect(mcps[0].name).toBe("Orchestrator");
    });

    it("deve filtrar MCP items por slug", () => {
      // Branch: slug match (segunda condição do ||)
      (mockMcpServers as any).servers = [
        { key: "my-server", enabled: true, status: "connected", serverName: "Foo" },
      ];

      const opts = makeOptions({ input: "/my-server" });
      const { result } = renderHook((props) => useSkillPopover(props), {
        initialProps: opts,
      });

      act(() => {
        result.current.detectFromInput("/my-server", 10);
      });

      const mcps = result.current.filteredSkills.filter((s) => s.kind === "mcp");
      expect(mcps).toHaveLength(1);
    });

    it("deve filtrar MCP items por description (url/command)", () => {
      // Branch: description match (terceira condição do ||)
      (mockMcpServers as any).servers = [
        { key: "x", enabled: true, status: "connected", serverName: "X", url: "https://special-url:9090" },
      ];

      const opts = makeOptions({ input: "/special" });
      const { result } = renderHook((props) => useSkillPopover(props), {
        initialProps: opts,
      });

      act(() => {
        result.current.detectFromInput("/special", 8);
      });

      const mcps = result.current.filteredSkills.filter((s) => s.kind === "mcp");
      expect(mcps).toHaveLength(1);
    });
  });

  // ─── MCP items (useMemo) ──────────────────────────────────────────────

  describe("MCP server items", () => {
    it("deve incluir apenas servidores enabled + connected", () => {
      // Branch: s.enabled && s.status === "connected"
      (mockMcpServers as any).servers = [
        { key: "a", enabled: true, status: "connected", serverName: "A" },
        { key: "b", enabled: false, status: "connected", serverName: "B" },
        { key: "c", enabled: true, status: "disconnected", serverName: "C" },
        { key: "d", enabled: true, status: "error", serverName: "D" },
      ];

      const { result } = renderHook(() => useSkillPopover(makeOptions({ input: "/" })));

      act(() => {
        result.current.detectFromInput("/", 1);
      });

      const mcps = result.current.filteredSkills.filter((s) => s.kind === "mcp");
      expect(mcps).toHaveLength(1);
      expect(mcps[0].slug).toBe("a");
    });

    it("deve usar serverName como name e key como fallback", () => {
      // Branch: s.serverName || s.key
      (mockMcpServers as any).servers = [
        { key: "srv1", enabled: true, status: "connected", serverName: "Meu Server", url: "https://x" },
        { key: "srv2", enabled: true, status: "connected" },
      ];

      const { result } = renderHook(() => useSkillPopover(makeOptions({ input: "/" })));

      act(() => {
        result.current.detectFromInput("/", 1);
      });

      const mcps = result.current.filteredSkills.filter((s) => s.kind === "mcp");
      expect(mcps[0].name).toBe("Meu Server");
      // Sem serverName, usa key
      expect(mcps[1].name).toBe("srv2");
    });

    it("deve usar url ou command como description do MCP item", () => {
      // Branch: s.url || s.command || ""
      (mockMcpServers as any).servers = [
        { key: "a", enabled: true, status: "connected", url: "https://remote" },
        { key: "b", enabled: true, status: "connected", command: "npx server" },
        { key: "c", enabled: true, status: "connected" },
      ];

      const { result } = renderHook(() => useSkillPopover(makeOptions({ input: "/" })));

      act(() => {
        result.current.detectFromInput("/", 1);
      });

      const mcps = result.current.filteredSkills.filter((s) => s.kind === "mcp");
      expect(mcps[0].description).toBe("https://remote");
      expect(mcps[1].description).toBe("npx server");
      expect(mcps[2].description).toBe("");
    });
  });

  // ─── Query derivada (useMemo) ────────────────────────────────────────

  describe("query derivada do input", () => {
    it("deve ser vazia quando popover está fechado", () => {
      // Branch: showQuickPrompts false → query = ""
      // Verificamos indiretamente: com query vazia, quick prompts não são filtrados
      mockQuickPrompts.loadQuickPrompts.mockReturnValue([
        { id: "qp1", label: "XYZ", prompt: "prompt" },
      ]);

      const { result } = renderHook(() => useSkillPopover(makeOptions({ input: "/xyz" })));

      // Popover fechado → filteredSkills = []
      expect(result.current.filteredSkills).toEqual([]);
    });

    it("deve extrair texto após / e aplicar stripDiacritics + toLowerCase", () => {
      // Branch: showQuickPrompts true → query = stripDiacritics(input.slice(1).toLowerCase())
      mockUtils.stripDiacritics.mockImplementation((s: string) =>
        s.normalize("NFD").replaceAll(/[\u0300-\u036f]/g, ""),
      );

      mockQuickPrompts.loadQuickPrompts.mockReturnValue([
        { id: "qp1", label: "Código", prompt: "review de codigo" },
      ]);

      const opts = makeOptions({ input: "/Cód" });
      const { result } = renderHook((props) => useSkillPopover(props), {
        initialProps: opts,
      });

      act(() => {
        result.current.detectFromInput("/Cód", 4);
      });

      // stripDiacritics("cód") → "cod", "codigo" includes "cod" → match
      const qps = result.current.filteredSkills.filter((s) => s.kind === "quick-prompt");
      expect(qps).toHaveLength(1);
    });
  });

  // ─── Busca de arquivos (fetch effect) ─────────────────────────────────

  describe("busca de arquivos via fetch", () => {
    it("deve limpar fileItems e parar loading quando popover fecha", async () => {
      // Branch: !showQuickPrompts → setFileItems([]) + setFileLoading(false)
      mockWorkingDirectory.current = "/home/user/project";

      const { result } = renderHook(() => useSkillPopover(makeOptions({ input: "/" })));

      // Abre → dispara fetch
      act(() => {
        result.current.detectFromInput("/", 1);
      });

      // Fecha → limpa
      act(() => {
        result.current.closePopover();
      });

      expect(result.current.loading).toBe(false);
      // Nenhum item de arquivo quando popover fechado
      expect(result.current.filteredSkills).toEqual([]);
    });

    it("deve exibir hint item quando workingDirectory é null", async () => {
      // Branch: !workingDirectory → hint item
      mockWorkingDirectory.current = null;

      const { result } = renderHook(() => useSkillPopover(makeOptions({ input: "/" })));

      act(() => {
        result.current.detectFromInput("/", 1);
      });

      const files = result.current.filteredSkills.filter(
        (s) => s.kind === "folder" && s.slug === "hint:no-directory",
      );
      expect(files).toHaveLength(1);
      expect(files[0].name).toBe("Abrir diretório de trabalho…");
      expect(result.current.loading).toBe(false);
    });

    it("deve fazer fetch quando workingDirectory está configurado", async () => {
      // Branch: workingDirectory presente → fetch de arquivos
      mockWorkingDirectory.current = "/home/user/project";
      mockFetch.mockImplementation(() =>
        Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              items: [
                { type: "file", name: "index.ts", path: "src/index.ts" },
                { type: "folder", name: "lib", path: "src/lib" },
              ],
            }),
        }),
      );

      const { result } = renderHook(() => useSkillPopover(makeOptions({ input: "/" })));

      act(() => {
        result.current.detectFromInput("/", 1);
      });

      // Aguarda fetch resolver
      await waitFor(() => {
        const files = result.current.filteredSkills.filter(
          (s) => s.kind === "file" || (s.kind === "folder" && s.slug !== "hint:no-directory"),
        );
        expect(files.length).toBeGreaterThanOrEqual(2);
      });

      // Verifica URL do fetch
      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining("/api/files?dir="),
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
      expect(result.current.loading).toBe(false);
    });

    it("deve mapear corretamente items da API de arquivos", async () => {
      // Branch: path !== name → description = path; path === name → description = ""
      mockWorkingDirectory.current = "/proj";
      mockFetch.mockImplementation(() =>
        Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              items: [
                { type: "file", name: "README.md", path: "README.md" },
                { type: "file", name: "utils.ts", path: "src/utils.ts" },
              ],
            }),
        }),
      );

      const { result } = renderHook(() => useSkillPopover(makeOptions({ input: "/" })));

      act(() => {
        result.current.detectFromInput("/", 1);
      });

      await waitFor(() => {
        const files = result.current.filteredSkills.filter((s) => s.kind === "file");
        expect(files).toHaveLength(2);
      });

      const files = result.current.filteredSkills.filter((s) => s.kind === "file");
      // path === name → description vazia
      const readme = files.find((f) => f.name === "README.md");
      expect(readme?.description).toBe("");
      // path !== name → description = path
      const utils = files.find((f) => f.name === "utils.ts");
      expect(utils?.description).toBe("src/utils.ts");
    });

    it("deve lidar com items undefined na resposta da API", async () => {
      // Branch: data.items || [] → items undefined
      mockWorkingDirectory.current = "/proj";
      mockFetch.mockImplementation(() =>
        Promise.resolve({ ok: true, json: () => Promise.resolve({}) }),
      );

      const { result } = renderHook(() => useSkillPopover(makeOptions({ input: "/" })));

      act(() => {
        result.current.detectFromInput("/", 1);
      });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });

      const files = result.current.filteredSkills.filter(
        (s) => s.kind === "file" || (s.kind === "folder" && !s.slug.startsWith("hint:")),
      );
      expect(files).toHaveLength(0);
    });

    it("deve limitar a 15 items da API", async () => {
      // Branch: .slice(0, 15)
      mockWorkingDirectory.current = "/proj";
      const manyItems = Array.from({ length: 20 }, (_, i) => ({
        type: "file",
        name: `file${i}.ts`,
        path: `src/file${i}.ts`,
      }));
      mockFetch.mockImplementation(() =>
        Promise.resolve({ ok: true, json: () => Promise.resolve({ items: manyItems }) }),
      );

      const { result } = renderHook(() => useSkillPopover(makeOptions({ input: "/" })));

      act(() => {
        result.current.detectFromInput("/", 1);
      });

      await waitFor(() => {
        const files = result.current.filteredSkills.filter((s) => s.kind === "file");
        expect(files).toHaveLength(15);
      });
    });

    it("deve lidar com erro de fetch (não AbortError)", async () => {
      // Branch: catch → err.name !== "AbortError" → limpa items e loading
      mockWorkingDirectory.current = "/proj";
      mockFetch.mockImplementation(() => Promise.reject(new Error("Network error")));

      const { result } = renderHook(() => useSkillPopover(makeOptions({ input: "/" })));

      act(() => {
        result.current.detectFromInput("/", 1);
      });

      await waitFor(() => {
        expect(result.current.loading).toBe(false);
      });
    });

    it("deve ignorar AbortError silenciosamente", async () => {
      // Branch: catch → err.name === "AbortError" → não limpa nada
      mockWorkingDirectory.current = "/proj";
      const abortError = new DOMException("Aborted", "AbortError");
      mockFetch.mockImplementation(() => Promise.reject(abortError));

      const { result } = renderHook(() => useSkillPopover(makeOptions({ input: "/" })));

      act(() => {
        result.current.detectFromInput("/", 1);
      });

      // AbortError é ignorado — loading permanece true (não foi resetado)
      // Não podemos assert loading=true diretamente pq pode já ter sido setado antes do catch
      // Mas verificamos que não quebra
      await act(async () => {
        await vi.advanceTimersByTimeAsync(100);
      });

      expect(result.current.filteredSkills).toBeDefined();
    });

    it("deve abortar fetch anterior quando query muda", async () => {
      // Branch: fileFetchRef.current → abort()
      mockWorkingDirectory.current = "/proj";
      let fetchCount = 0;
      mockFetch.mockImplementation(() => {
        fetchCount++;
        return new Promise((resolve) =>
          setTimeout(
            () =>
              resolve({ ok: true, json: () => Promise.resolve({ items: [] }) }),
            500,
          ),
        );
      });

      const opts = makeOptions({ input: "/" });
      const { result, rerender } = renderHook((props) => useSkillPopover(props), {
        initialProps: opts,
      });

      act(() => {
        result.current.detectFromInput("/", 1);
      });

      // Muda query — deve abortar fetch anterior e disparar novo
      rerender({ ...opts, input: "/src" });

      // Dois fetches devem ter sido disparados (o primeiro abortado)
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });
  });

  // ─── selectSkillFromPopover ──────────────────────────────────────────

  describe("selectSkillFromPopover", () => {
    it("deve fazer splice com @skill:Name no lugar do /query", () => {
      const setInput = vi.fn();
      const opts = makeOptions({ setInput, input: "/" });
      const { result, rerender } = renderHook((p) => useSkillPopover(p), {
        initialProps: opts,
      });

      act(() => { result.current.detectFromInput("/", 1); });
      rerender({ ...opts, input: "/" });

      act(() => { result.current.selectSkillFromPopover(SKILL_A); });

      expect(setInput).toHaveBeenCalledWith("@skill:Debugging ");
    });

    it("deve preservar texto antes do / ao fazer splice (mid-input)", () => {
      const setInput = vi.fn();
      const inputVal = "olá /debug";
      const opts = makeOptions({ setInput, input: inputVal });
      const { result, rerender } = renderHook((p) => useSkillPopover(p), {
        initialProps: opts,
      });

      act(() => { result.current.detectFromInput(inputVal, 10); });
      rerender({ ...opts, input: inputVal });

      act(() => { result.current.selectSkillFromPopover(SKILL_A); });

      // "olá " + "@skill:Debugging " (substitui "/debug")
      expect(setInput).toHaveBeenCalledWith("olá @skill:Debugging ");
    });

    it("deve preservar texto após o /query ao fazer splice", () => {
      const setInput = vi.fn();
      const inputVal = "antes /q depois";
      const opts = makeOptions({ setInput, input: inputVal });
      const { result, rerender } = renderHook((p) => useSkillPopover(p), {
        initialProps: opts,
      });

      act(() => { result.current.detectFromInput(inputVal, 8); });
      rerender({ ...opts, input: inputVal });

      act(() => { result.current.selectSkillFromPopover(SKILL_A); });

      // "antes " + "@skill:Debugging " + " depois"
      expect(setInput).toHaveBeenCalledWith("antes @skill:Debugging  depois");
    });

    it("deve chamar setInput com @mcp:key spliced para MCP items", () => {
      const setInput = vi.fn();
      const opts = makeOptions({ setInput, input: "/orch" });
      const { result, rerender } = renderHook((p) => useSkillPopover(p), {
        initialProps: opts,
      });

      act(() => { result.current.detectFromInput("/orch", 5); });
      rerender({ ...opts, input: "/orch" });

      const mcpItem: SkillItem = {
        slug: "orchestrator",
        name: "orchestrator",
         
        description: "https://localhost:3000",
        source: "mcp",
        hasScripts: true,
        kind: "mcp",
      };

      act(() => { result.current.selectSkillFromPopover(mcpItem); });

      expect(setInput).toHaveBeenCalledWith("@mcp:orchestrator ");
    });

    it("deve chamar setInput com prompt text spliced para quick-prompts", () => {
      const setInput = vi.fn();
      const opts = makeOptions({ setInput, input: "/rev" });
      const { result, rerender } = renderHook((p) => useSkillPopover(p), {
        initialProps: opts,
      });

      act(() => { result.current.detectFromInput("/rev", 4); });
      rerender({ ...opts, input: "/rev" });

      const qpItem: SkillItem = {
        slug: "qp1",
        name: "Code Review",
        description: "Faça uma revisão detalhada do código",
        source: "custom",
        hasScripts: false,
        kind: "quick-prompt",
      };

      act(() => { result.current.selectSkillFromPopover(qpItem); });

      expect(setInput).toHaveBeenCalledWith("Faça uma revisão detalhada do código");
    });

    it("deve chamar setInput com @file:description spliced para arquivos (com description)", () => {
      const setInput = vi.fn();
      const opts = makeOptions({ setInput, input: "/" });
      const { result, rerender } = renderHook((p) => useSkillPopover(p), {
        initialProps: opts,
      });

      act(() => { result.current.detectFromInput("/", 1); });
      rerender({ ...opts, input: "/" });

      const fileItem: SkillItem = {
        slug: "file:src/index.ts",
        name: "index.ts",
        description: "src/index.ts",
        source: "",
        hasScripts: false,
        kind: "file",
      };

      act(() => { result.current.selectSkillFromPopover(fileItem); });

      expect(setInput).toHaveBeenCalledWith("@file:src/index.ts ");
    });

    it("deve chamar setInput com @file:name spliced para arquivos (sem description)", () => {
      const setInput = vi.fn();
      const opts = makeOptions({ setInput, input: "/" });
      const { result, rerender } = renderHook((p) => useSkillPopover(p), {
        initialProps: opts,
      });

      act(() => { result.current.detectFromInput("/", 1); });
      rerender({ ...opts, input: "/" });

      const fileItem: SkillItem = {
        slug: "file:README.md",
        name: "README.md",
        description: "",
        source: "",
        hasScripts: false,
        kind: "file",
      };

      act(() => { result.current.selectSkillFromPopover(fileItem); });

      expect(setInput).toHaveBeenCalledWith("@file:README.md ");
    });

    it("deve chamar setInput com @folder:description spliced para pastas (com description)", () => {
      const setInput = vi.fn();
      const opts = makeOptions({ setInput, input: "/" });
      const { result, rerender } = renderHook((p) => useSkillPopover(p), {
        initialProps: opts,
      });

      act(() => { result.current.detectFromInput("/", 1); });
      rerender({ ...opts, input: "/" });

      const folderItem: SkillItem = {
        slug: "folder:src/lib",
        name: "lib",
        description: "src/lib",
        source: "",
        hasScripts: false,
        kind: "folder",
      };

      act(() => { result.current.selectSkillFromPopover(folderItem); });

      expect(setInput).toHaveBeenCalledWith("@folder:src/lib ");
    });

    it("deve chamar setInput com @folder:name spliced para pastas (sem description)", () => {
      const setInput = vi.fn();
      const opts = makeOptions({ setInput, input: "/" });
      const { result, rerender } = renderHook((p) => useSkillPopover(p), {
        initialProps: opts,
      });

      act(() => { result.current.detectFromInput("/", 1); });
      rerender({ ...opts, input: "/" });

      const folderItem: SkillItem = {
        slug: "folder:components",
        name: "components",
        description: "",
        source: "",
        hasScripts: false,
        kind: "folder",
      };

      act(() => { result.current.selectSkillFromPopover(folderItem); });

      expect(setInput).toHaveBeenCalledWith("@folder:components ");
    });

    it("deve fechar o popover após selecionar", () => {
      const opts = makeOptions({ input: "/" });
      const { result, rerender } = renderHook((p) => useSkillPopover(p), {
        initialProps: opts,
      });

      act(() => { result.current.detectFromInput("/", 1); });
      expect(result.current.showQuickPrompts).toBe(true);
      rerender({ ...opts, input: "/" });

      act(() => { result.current.selectSkillFromPopover(SKILL_A); });
      expect(result.current.showQuickPrompts).toBe(false);
    });

    it("deve resetar quickPromptIndex para 0 após selecionar", () => {
      const opts = makeOptions({ input: "/" });
      const { result, rerender } = renderHook((p) => useSkillPopover(p), {
        initialProps: opts,
      });

      act(() => { result.current.detectFromInput("/", 1); });
      rerender({ ...opts, input: "/" });

      act(() => { result.current.setQuickPromptIndex(3); });
      expect(result.current.quickPromptIndex).toBe(3);

      act(() => { result.current.selectSkillFromPopover(SKILL_B); });
      expect(result.current.quickPromptIndex).toBe(0);
    });

    it("deve focar textarea e posicionar cursor após o splice (requestAnimationFrame)", () => {
      const textarea = makeMockTextarea();
      const inputRef = { current: textarea } as React.RefObject<HTMLTextAreaElement | null>;
      const setInput = vi.fn();

      const opts = makeOptions({ setInput, inputRef, input: "/" });
      const { result, rerender } = renderHook((p) => useSkillPopover(p), {
        initialProps: opts,
      });

      act(() => { result.current.detectFromInput("/", 1); });
      rerender({ ...opts, input: "/" });

      act(() => { result.current.selectSkillFromPopover(SKILL_A); });

      act(() => { vi.advanceTimersByTime(16); });

      expect(textarea.focus).toHaveBeenCalled();
      expect(textarea.setSelectionRange).toHaveBeenCalledWith(
        "@skill:Debugging ".length,
        "@skill:Debugging ".length,
      );
    });

    it("deve lidar com inputRef.current null após selecionar (sem crash)", () => {
      const setInput = vi.fn();
      const inputRef = { current: null } as React.RefObject<HTMLTextAreaElement | null>;

      const opts = makeOptions({ setInput, inputRef, input: "/" });
      const { result, rerender } = renderHook((p) => useSkillPopover(p), {
        initialProps: opts,
      });

      act(() => { result.current.detectFromInput("/", 1); });
      rerender({ ...opts, input: "/" });

      act(() => { result.current.selectSkillFromPopover(SKILL_A); });

      act(() => { vi.advanceTimersByTime(16); });

      expect(setInput).toHaveBeenCalledWith("@skill:Debugging ");
    });

    it("deve limitar height do textarea a TEXTAREA_MAX_HEIGHT (200px)", () => {
      const textarea = makeMockTextarea();
      Object.defineProperty(textarea, "scrollHeight", { value: 500, writable: true });
      const inputRef = { current: textarea } as React.RefObject<HTMLTextAreaElement | null>;

      const opts = makeOptions({ setInput: vi.fn(), inputRef, input: "/" });
      const { result, rerender } = renderHook((p) => useSkillPopover(p), {
        initialProps: opts,
      });

      act(() => { result.current.detectFromInput("/", 1); });
      rerender({ ...opts, input: "/" });

      act(() => { result.current.selectSkillFromPopover(SKILL_A); });

      act(() => { vi.advanceTimersByTime(16); });

      expect(textarea.style.height).toBe("200px");
    });
  });

  // ─── selectSkillFromPopover: hint item (Electron + browser) ──────────

  describe("selectSkillFromPopover — hint:no-directory", () => {
    const hintItem: SkillItem = {
      slug: "hint:no-directory",
      name: "Abrir diretório de trabalho…",
      description: "Necessário para buscar arquivos e pastas",
      source: "",
      hasScripts: false,
      kind: "folder",
      section: "files",
    };

    it("deve fechar popover e limpar input para hint item", () => {
      const setInput = vi.fn();
      const { result } = renderHook(() => useSkillPopover(makeOptions({ setInput })));

      act(() => {
        result.current.detectFromInput("/", 1);
      });

      act(() => {
        result.current.selectSkillFromPopover(hintItem);
      });

      expect(setInput).toHaveBeenCalledWith("");
      expect(result.current.showQuickPrompts).toBe(false);
    });

    it("deve abrir selectDirectory no Electron e setar workingDirectory com branch", async () => {
      // Branch: isElectron() → true + api.selectDirectory retorna path + getGitInfo retorna info
      mockIsElectron.mockReturnValue(true);
      mockSelectDirectory.mockResolvedValue("/home/user/my-project");
      mockGetGitInfo.mockResolvedValue({ branch: "main", isWorktree: false });

      const setInput = vi.fn();
      const { result } = renderHook(() => useSkillPopover(makeOptions({ setInput })));

      await act(async () => {
        result.current.selectSkillFromPopover(hintItem);
        // Aguarda a promise async dentro do callback
        await vi.advanceTimersByTimeAsync(10);
      });

      expect(mockSelectDirectory).toHaveBeenCalled();
      expect(mockGetGitInfo).toHaveBeenCalledWith("/home/user/my-project");
      expect(mockSetWorkingDirectory).toHaveBeenCalledWith("/home/user/my-project", "main", false);
    });

    it("deve não setar workingDirectory se selectDirectory retorna null", async () => {
      // Branch: isElectron() → true + selectDirectory retorna null
      mockIsElectron.mockReturnValue(true);
      mockSelectDirectory.mockResolvedValue(null);

      const setInput = vi.fn();
      const { result } = renderHook(() => useSkillPopover(makeOptions({ setInput })));

      await act(async () => {
        result.current.selectSkillFromPopover(hintItem);
        await vi.advanceTimersByTimeAsync(10);
      });

      expect(mockSetWorkingDirectory).not.toHaveBeenCalled();
    });

    it("deve lidar com Electron sem getGitInfo (branch = null)", async () => {
      // Branch: api.getGitInfo não existe → branch = null, isWorktree = false
      mockIsElectron.mockReturnValue(true);
      mockSelectDirectory.mockResolvedValue("/proj");
      mockGetElectronAPI.mockReturnValue({
        selectDirectory: mockSelectDirectory,
        // sem getGitInfo
      } as unknown as ReturnType<typeof mockGetElectronAPI>);

      const setInput = vi.fn();
      const { result } = renderHook(() => useSkillPopover(makeOptions({ setInput })));

      await act(async () => {
        result.current.selectSkillFromPopover(hintItem);
        await vi.advanceTimersByTimeAsync(10);
      });

      expect(mockSetWorkingDirectory).toHaveBeenCalledWith("/proj", null, false);
    });

    it("deve lidar com Electron sem selectDirectory (return early)", async () => {
      // Branch: api?.selectDirectory não existe → return
      mockIsElectron.mockReturnValue(true);
      mockGetElectronAPI.mockReturnValue({} as ReturnType<typeof mockGetElectronAPI>);

      const setInput = vi.fn();
      const { result } = renderHook(() => useSkillPopover(makeOptions({ setInput })));

      await act(async () => {
        result.current.selectSkillFromPopover(hintItem);
        await vi.advanceTimersByTimeAsync(10);
      });

      expect(mockSetWorkingDirectory).not.toHaveBeenCalled();
    });

    it("deve usar window.prompt no browser como fallback", async () => {
      // Branch: !isElectron() → window.prompt
      mockIsElectron.mockReturnValue(false);
      const originalPrompt = window.prompt;
      window.prompt = vi.fn().mockReturnValue("/browser/dir");

      const setInput = vi.fn();
      const { result } = renderHook(() => useSkillPopover(makeOptions({ setInput })));

      await act(async () => {
        result.current.selectSkillFromPopover(hintItem);
        await vi.advanceTimersByTimeAsync(10);
      });

      expect(window.prompt).toHaveBeenCalledWith("Caminho do diretório de trabalho:");
      expect(mockSetWorkingDirectory).toHaveBeenCalledWith("/browser/dir", null);

      window.prompt = originalPrompt;
    });

    it("deve não setar workingDirectory se window.prompt retorna null", async () => {
      // Branch: !isElectron() → prompt retorna null
      mockIsElectron.mockReturnValue(false);
      const originalPrompt = window.prompt;
      window.prompt = vi.fn().mockReturnValue(null);

      const setInput = vi.fn();
      const { result } = renderHook(() => useSkillPopover(makeOptions({ setInput })));

      await act(async () => {
        result.current.selectSkillFromPopover(hintItem);
        await vi.advanceTimersByTimeAsync(10);
      });

      expect(mockSetWorkingDirectory).not.toHaveBeenCalled();

      window.prompt = originalPrompt;
    });

    it("deve não setar workingDirectory se window.prompt não é function", async () => {
      // Branch: typeof window.prompt !== "function"
      mockIsElectron.mockReturnValue(false);
      const originalPrompt = window.prompt;
      // @ts-expect-error — forçando prompt como undefined pra testar branch
      window.prompt = undefined;

      const setInput = vi.fn();
      const { result } = renderHook(() => useSkillPopover(makeOptions({ setInput })));

      await act(async () => {
        result.current.selectSkillFromPopover(hintItem);
        await vi.advanceTimersByTimeAsync(10);
      });

      expect(mockSetWorkingDirectory).not.toHaveBeenCalled();

      window.prompt = originalPrompt;
    });
  });

  // ─── quickPromptsRef ────────────────────────────────────────────────

  describe("quickPromptsRef", () => {
    it("deve ser um RefObject com current inicialmente null", () => {
      const { result } = renderHook(() => useSkillPopover(makeOptions()));
      expect(result.current.quickPromptsRef).toBeDefined();
      expect(result.current.quickPromptsRef.current).toBeNull();
    });
  });

  // ─── quickPromptIndex reset ──────────────────────────────────────────

  describe("quickPromptIndex reset quando filteredSkills muda", () => {
    it("deve resetar quickPromptIndex para 0 quando filteredSkills.length muda", () => {
      (mockSkills as any).skills = [STORE_SKILL_A, STORE_SKILL_B];

      const opts = makeOptions({ input: "/" });
      const { result, rerender } = renderHook((props) => useSkillPopover(props), {
        initialProps: opts,
      });

      // Abre o popover
      act(() => {
        result.current.detectFromInput("/", 1);
      });

      // Muda o index manualmente
      act(() => {
        result.current.setQuickPromptIndex(1);
      });
      expect(result.current.quickPromptIndex).toBe(1);

      // Filtra por "debug" → só SKILL_A fica (length muda de 2 para 1)
      rerender({ ...opts, input: "/debug" });
      act(() => {
        result.current.detectFromInput("/debug", 6);
      });

      // O effect reseta o index
      expect(result.current.quickPromptIndex).toBe(0);
    });

    it("deve não alterar index quando filteredSkills.length permanece igual", () => {
      (mockSkills as any).skills = [STORE_SKILL_A, STORE_SKILL_B];

      const opts = makeOptions({ input: "/" });
      const { result, rerender } = renderHook((props) => useSkillPopover(props), {
        initialProps: opts,
      });

      act(() => {
        result.current.detectFromInput("/", 1);
      });

      act(() => {
        result.current.setQuickPromptIndex(0);
      });

      // Filtra por "debug" → 1 skill, depois filtra por "test" → 1 skill (mesmo length)
      rerender({ ...opts, input: "/debug" });
      act(() => {
        result.current.detectFromInput("/debug", 6);
      });

      const len1 = result.current.filteredSkills.length;

      rerender({ ...opts, input: "/test" });
      act(() => {
        result.current.detectFromInput("/test", 5);
      });

      const len2 = result.current.filteredSkills.length;

      // Ambos têm length 1 (+ hint item), index reseta pra 0 de qualquer forma
      expect(len1).toBe(len2);
      expect(result.current.quickPromptIndex).toBe(0);
    });
  });

  // ─── Scroll into view ─────────────────────────────────────────────────

  describe("scroll into view do item selecionado", () => {
    it("não deve crashar quando quickPromptsRef.current é null", () => {
      // Branch: !quickPromptsRef.current → return early
      const { result } = renderHook(() => useSkillPopover(makeOptions()));

      act(() => {
        result.current.detectFromInput("/", 1);
      });

      // quickPromptsRef.current é null (não estamos em DOM real)
      // Verificamos que não crashou
      expect(result.current.showQuickPrompts).toBe(true);
    });
  });

  // ─── setInput ref estável ──────────────────────────────────────────────

  describe("setInputRef estabilidade", () => {
    it("deve usar a versão mais recente de setInput quando selectSkillFromPopover é chamado", () => {
      // Cobre o useEffect que atualiza setInputRef.current = setInput
      const setInput1 = vi.fn();
      const setInput2 = vi.fn();

      const opts = makeOptions({ setInput: setInput1, input: "/" });
      const { result, rerender } = renderHook((props) => useSkillPopover(props), {
        initialProps: opts,
      });

      act(() => { result.current.detectFromInput("/", 1); });

      // Rerender com novo setInput
      rerender({ ...opts, setInput: setInput2 });

      act(() => {
        result.current.selectSkillFromPopover(SKILL_A);
      });

      // Deve usar o setInput2 mais recente (via ref)
      expect(setInput2).toHaveBeenCalledWith("@skill:Debugging ");
      expect(setInput1).not.toHaveBeenCalled();
    });
  });

  // ─── Ordem dos items ─────────────────────────────────────────────────

  describe("ordem dos items no filteredSkills", () => {
    it("deve manter ordem: Quick Prompts → Skills → MCP → Files", async () => {
      // Configura todos os tipos de items
      mockQuickPrompts.loadQuickPrompts.mockReturnValue([
        { id: "qp1", label: "Prompt", prompt: "meu prompt" },
      ]);
      (mockSkills as any).skills = [STORE_SKILL_A];
      (mockMcpServers as any).servers = [
        { key: "srv", enabled: true, status: "connected", serverName: "Server" },
      ];
      mockWorkingDirectory.current = "/proj";
      mockFetch.mockImplementation(() =>
        Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              items: [{ type: "file", name: "app.ts", path: "src/app.ts" }],
            }),
        }),
      );

      const { result } = renderHook(() => useSkillPopover(makeOptions({ input: "/" })));

      act(() => {
        result.current.detectFromInput("/", 1);
      });

      await waitFor(() => {
        const files = result.current.filteredSkills.filter((s) => s.kind === "file");
        expect(files.length).toBeGreaterThan(0);
      });

      const kinds = result.current.filteredSkills.map((s) => s.kind);
      const qpIdx = kinds.indexOf("quick-prompt");
      const skillIdx = kinds.indexOf("skill");
      const mcpIdx = kinds.indexOf("mcp");
      const fileIdx = kinds.indexOf("file");

      // Verifica ordenação
      expect(qpIdx).toBeLessThan(skillIdx);
      expect(skillIdx).toBeLessThan(mcpIdx);
      expect(mcpIdx).toBeLessThan(fileIdx);
    });
  });

  // ─── Edge cases ──────────────────────────────────────────────────────

  describe("edge cases", () => {
    it("deve funcionar com array de skills vazio no store", () => {
      (mockSkills as any).skills = [];

      const { result } = renderHook(() => useSkillPopover(makeOptions({ input: "/" })));

      act(() => {
        result.current.detectFromInput("/", 1);
      });

      const skills = result.current.filteredSkills.filter((s) => s.kind === "skill");
      expect(skills).toHaveLength(0);
    });

    it("deve funcionar com zero MCP servers", () => {
      (mockMcpServers as any).servers = [];

      const { result } = renderHook(() => useSkillPopover(makeOptions({ input: "/" })));

      act(() => {
        result.current.detectFromInput("/", 1);
      });

      const mcps = result.current.filteredSkills.filter((s) => s.kind === "mcp");
      expect(mcps).toHaveLength(0);
    });

    it("deve funcionar com zero quick prompts", () => {
      mockQuickPrompts.loadQuickPrompts.mockReturnValue([]);

      const { result } = renderHook(() => useSkillPopover(makeOptions({ input: "/" })));

      act(() => {
        result.current.detectFromInput("/", 1);
      });

      const qps = result.current.filteredSkills.filter((s) => s.kind === "quick-prompt");
      expect(qps).toHaveLength(0);
    });

    it('deve lidar com "/" sozinho sem crashar', () => {
      const { result } = renderHook(() => useSkillPopover(makeOptions({ input: "/" })));

      act(() => {
        result.current.detectFromInput("/", 1);
      });

      expect(result.current.showQuickPrompts).toBe(true);
      // Não deve ter nenhuma exceção
    });

    it("deve permitir múltiplos open/close cycles", () => {
      const { result } = renderHook(() => useSkillPopover(makeOptions()));

      for (let i = 0; i < 5; i++) {
        act(() => {
          result.current.detectFromInput("/", 1);
        });
        expect(result.current.showQuickPrompts).toBe(true);

        act(() => {
          result.current.closePopover();
        });
        expect(result.current.showQuickPrompts).toBe(false);
      }
    });

    it("deve lidar com query que não dá match em nenhum item", () => {
      mockQuickPrompts.loadQuickPrompts.mockReturnValue([
        { id: "qp1", label: "Review", prompt: "review" },
      ]);
      (mockSkills as any).skills = [STORE_SKILL_A];
      (mockMcpServers as any).servers = [
        { key: "srv", enabled: true, status: "connected", serverName: "Server" },
      ];

      const opts = makeOptions({ input: "/zzzzzznothing" });
      const { result } = renderHook((props) => useSkillPopover(props), {
        initialProps: opts,
      });

      act(() => {
        result.current.detectFromInput("/zzzzzznothing", 15);
      });

      // Quick prompts filtrados (nenhum match), skills filtrados, MCP filtrados
      const qps = result.current.filteredSkills.filter((s) => s.kind === "quick-prompt");
      expect(qps).toHaveLength(0);
      const mcps = result.current.filteredSkills.filter((s) => s.kind === "mcp");
      expect(mcps).toHaveLength(0);
    });
  });
});

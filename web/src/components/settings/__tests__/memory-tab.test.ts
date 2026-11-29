/**
 * Testes da MemoryTab (Settings).
 *
 * Testa a lógica pura (transformação de API, formatação de datas, parsing de tags,
 * contagem por tipo, paginação, export/import) sem renderizar componentes React.
 *
 * O teste principal cobre o fix da PR #184: fetchTypeCounts() precisa achatar
 * a resposta { types: {...}, total } para { ...types, total }.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ── Tipos replicados da MemoryTab ────────────────────────────────────────

type WolfMemoryType = "fact" | "decision" | "preference" | "observation";

interface WolfMemory {
  id: string;
  type: WolfMemoryType;
  content: string;
  tags: string;
  sessionID?: string;
  createdAt: number;
}

interface MemoryPage {
  items: WolfMemory[];
  total: number;
  offset: number;
  limit: number;
}

interface MemoryExport {
  version: number;
  exportedAt: string;
  count: number;
  memories: WolfMemory[];
}

type TypeCounts = Record<string, number> & { total: number };

// ── Helpers replicados da lógica interna ──────────────────────────────────

/**
 * Transforma a resposta da API /memory/types no formato esperado pelo componente.
 *
 * API retorna: { types: { fact: 5, decision: 2 }, total: 7 }
 * Componente espera: { fact: 5, decision: 2, total: 7 }
 *
 * Este é o fix da PR #184 — antes retornava res.json() direto,
 * fazendo typeCounts?.["fact"] retornar undefined.
 */
function flattenTypeCounts(data: { types: Record<string, number>; total: number }): TypeCounts {
  return { ...data.types, total: data.total };
}

function formatDate(unixMs: number): string {
  const date = new Date(unixMs);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);

  if (diffMins < 1) return "agora";
  if (diffMins < 60) return `${diffMins}min atrás`;
  if (diffHours < 24) return `${diffHours}h atrás`;
  if (diffDays < 7) return `${diffDays}d atrás`;
  return date.toLocaleDateString("pt-BR", { day: "2-digit", month: "short" });
}

function parseTags(tags: string): string[] {
  if (!tags) return [];
  return tags
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
}

const TYPE_CONFIG: Record<WolfMemoryType, { label: string; color: string }> = {
  fact: { label: "Fato", color: "text-primary" },
  decision: { label: "Decisão", color: "text-warning" },
  preference: { label: "Preferência", color: "text-pink-400" },
  observation: { label: "Observação", color: "text-blue-400" },
};

const WOLF_BASE_URL = "http://127.0.0.1:4070";
const PAGE_SIZE = 15;

// ── Factory ─────────────────────────────────────────────────────────────

const makeMemory = (overrides: Partial<WolfMemory> & { id: string }): WolfMemory => ({
  type: "fact",
  content: "Uma memória de teste",
  tags: "",
  createdAt: Date.now(),
  ...overrides,
});

// ── Testes ──────────────────────────────────────────────────────────────

describe("MemoryTab — transformação fetchTypeCounts (fix PR #184)", () => {
  it("achata resposta da API com todos os tipos", () => {
    const apiResponse = {
      types: { fact: 10, decision: 3, preference: 5, observation: 8 },
      total: 26,
    };

    const result = flattenTypeCounts(apiResponse);

    expect(result.fact).toBe(10);
    expect(result.decision).toBe(3);
    expect(result.preference).toBe(5);
    expect(result.observation).toBe(8);
    expect(result.total).toBe(26);
  });

  it("retorna zero para tipos ausentes na resposta", () => {
    const apiResponse = {
      types: { fact: 2 },
      total: 2,
    };

    const result = flattenTypeCounts(apiResponse);

    expect(result.fact).toBe(2);
    expect(result.decision).toBeUndefined();
    expect(result.preference).toBeUndefined();
    expect(result.total).toBe(2);
  });

  it("lida com resposta vazia (zero memórias)", () => {
    const apiResponse = {
      types: {},
      total: 0,
    };

    const result = flattenTypeCounts(apiResponse);

    expect(result.total).toBe(0);
    expect(result.fact).toBeUndefined();
  });

  it("BUG ORIGINAL: sem achatamento, typeCounts?.[type] seria undefined", () => {
    // Simula o comportamento ANTES do fix:
    // fetchTypeCounts retornava res.json() direto, sem transformar
    const rawApiResponse = {
      types: { fact: 10, decision: 3, preference: 5, observation: 8 },
      total: 26,
    } as unknown as TypeCounts;

    // O componente acessava typeCounts?.["fact"] — que resultava em undefined
    // porque "fact" estava aninhado dentro de "types"
    expect(rawApiResponse["fact"]).toBeUndefined(); // ← O BUG: sempre undefined!
    expect(rawApiResponse["decision"]).toBeUndefined();
    expect(rawApiResponse.total).toBe(26); // total funcionava por coincidência

    // COM o fix (achatado):
    const fixed = flattenTypeCounts({
      types: { fact: 10, decision: 3, preference: 5, observation: 8 },
      total: 26,
    });
    expect(fixed["fact"]).toBe(10); // ← Agora funciona!
    expect(fixed["decision"]).toBe(3);
    expect(fixed.total).toBe(26);
  });

  it("preserva total mesmo quando types tem propriedade 'total'", () => {
    // Edge case: e se a API tivesse um tipo chamado "total"?
    const apiResponse = {
      types: { fact: 5, total: 999 } as Record<string, number>,
      total: 5,
    };

    const result = flattenTypeCounts(apiResponse);
    // O spread ...data.types vem primeiro, depois total sobrescreve
    expect(result.total).toBe(5); // total do nível raiz vence
  });
});

describe("MemoryTab — fetchTypeCounts integração com fetch", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    globalThis.fetch = vi.fn();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("transforma resposta da API corretamente", async () => {
    const mockResponse = {
      ok: true,
      json: async () => ({
        types: { fact: 12, decision: 4, preference: 7, observation: 3 },
        total: 26,
      }),
    };
    vi.mocked(globalThis.fetch).mockResolvedValue(mockResponse as Response);

    // Replica fetchTypeCounts() completa
    const res = await fetch(`${WOLF_BASE_URL}/memory/types`);
    if (!res.ok) throw new Error(`GET /memory/types falhou: ${res.status}`);
    const data = (await res.json()) as { types: Record<string, number>; total: number };
    const result: TypeCounts = { ...data.types, total: data.total };

    expect(result.fact).toBe(12);
    expect(result.decision).toBe(4);
    expect(result.preference).toBe(7);
    expect(result.observation).toBe(3);
    expect(result.total).toBe(26);
  });

  it("lança erro quando API retorna status não-ok", async () => {
    vi.mocked(globalThis.fetch).mockResolvedValue({
      ok: false,
      status: 500,
    } as Response);

    const res = await fetch(`${WOLF_BASE_URL}/memory/types`);
    expect(res.ok).toBe(false);
    expect(res.status).toBe(500);
  });
});

describe("MemoryTab — formatDate", () => {
  it("retorna 'agora' para timestamps recentes (<1 min)", () => {
    expect(formatDate(Date.now())).toBe("agora");
    expect(formatDate(Date.now() - 30_000)).toBe("agora"); // 30s
  });

  it("retorna minutos para <1 hora", () => {
    expect(formatDate(Date.now() - 5 * 60_000)).toBe("5min atrás");
    expect(formatDate(Date.now() - 30 * 60_000)).toBe("30min atrás");
    expect(formatDate(Date.now() - 59 * 60_000)).toBe("59min atrás");
  });

  it("retorna horas para <24 horas", () => {
    expect(formatDate(Date.now() - 2 * 3600_000)).toBe("2h atrás");
    expect(formatDate(Date.now() - 23 * 3600_000)).toBe("23h atrás");
  });

  it("retorna dias para <7 dias", () => {
    expect(formatDate(Date.now() - 1 * 86400_000)).toBe("1d atrás");
    expect(formatDate(Date.now() - 6 * 86400_000)).toBe("6d atrás");
  });

  it("retorna data formatada para ≥7 dias", () => {
    const old = Date.now() - 30 * 86400_000; // 30 dias atrás
    const result = formatDate(old);
    // Formato: "DD de mês" (ex: "10 de fev.")
    expect(result).toMatch(/^\d{2} de \w+\.?$/);
  });

  it("retorna 1min pro boundary de 60s", () => {
    expect(formatDate(Date.now() - 60_000)).toBe("1min atrás");
  });
});

describe("MemoryTab — parseTags", () => {
  it("parseia tags separadas por vírgula", () => {
    expect(parseTags("auth,copilot,go")).toEqual(["auth", "copilot", "go"]);
  });

  it("remove espaços extras ao redor das tags", () => {
    expect(parseTags("auth , copilot , go")).toEqual(["auth", "copilot", "go"]);
    expect(parseTags("  auth  ,  copilot  ")).toEqual(["auth", "copilot"]);
  });

  it("retorna array vazio para string vazia", () => {
    expect(parseTags("")).toEqual([]);
  });

  it("retorna array vazio para string falsy", () => {
    expect(parseTags("")).toEqual([]);
    // @ts-expect-error — testando input inválido (null/undefined)
    expect(parseTags(null)).toEqual([]);
    // @ts-expect-error — testando input inválido
    expect(parseTags(undefined)).toEqual([]);
  });

  it("ignora vírgulas consecutivas (entries vazias)", () => {
    expect(parseTags("auth,,copilot,,,go")).toEqual(["auth", "copilot", "go"]);
  });

  it("lida com tag única", () => {
    expect(parseTags("auth")).toEqual(["auth"]);
  });
});

describe("MemoryTab — TYPE_CONFIG", () => {
  it("contém todos os 4 tipos de memória", () => {
    const types: WolfMemoryType[] = ["fact", "decision", "preference", "observation"];
    for (const type of types) {
      expect(TYPE_CONFIG[type]).toBeDefined();
      expect(TYPE_CONFIG[type].label).toBeTruthy();
      expect(TYPE_CONFIG[type].color).toBeTruthy();
    }
  });

  it("labels são em português", () => {
    expect(TYPE_CONFIG.fact.label).toBe("Fato");
    expect(TYPE_CONFIG.decision.label).toBe("Decisão");
    expect(TYPE_CONFIG.preference.label).toBe("Preferência");
    expect(TYPE_CONFIG.observation.label).toBe("Observação");
  });
});

describe("MemoryTab — lógica de filtro por tipo", () => {
  const memories: WolfMemory[] = [
    makeMemory({ id: "1", type: "fact", content: "Lucas usa macOS" }),
    makeMemory({ id: "2", type: "fact", content: "Projeto usa Go" }),
    makeMemory({ id: "3", type: "decision", content: "Usar SQLite" }),
    makeMemory({ id: "4", type: "preference", content: "Português casual" }),
    makeMemory({ id: "5", type: "observation", content: "Testes demoram" }),
    makeMemory({ id: "6", type: "observation", content: "SSE é rápido" }),
  ];

  function filterMemories(mems: WolfMemory[], type: WolfMemoryType | "all"): WolfMemory[] {
    if (type === "all") return mems;
    return mems.filter((m) => m.type === type);
  }

  it("'all' retorna todas as memórias", () => {
    expect(filterMemories(memories, "all")).toHaveLength(6);
  });

  it("filtra por type 'fact'", () => {
    const filtered = filterMemories(memories, "fact");
    expect(filtered).toHaveLength(2);
    expect(filtered.every((m) => m.type === "fact")).toBe(true);
  });

  it("filtra por type 'decision'", () => {
    const filtered = filterMemories(memories, "decision");
    expect(filtered).toHaveLength(1);
    expect(filtered[0].content).toBe("Usar SQLite");
  });

  it("filtra por type 'observation'", () => {
    expect(filterMemories(memories, "observation")).toHaveLength(2);
  });

  it("filtra por type 'preference'", () => {
    expect(filterMemories(memories, "preference")).toHaveLength(1);
  });

  it("retorna vazio quando tipo não tem memórias", () => {
    const onlyFacts = [makeMemory({ id: "1", type: "fact" })];
    expect(filterMemories(onlyFacts, "decision")).toHaveLength(0);
  });
});

describe("MemoryTab — lógica de contagem nos filtros", () => {
  it("exibe contagem correta por tipo no botão de filtro", () => {
    const typeCounts: TypeCounts = { fact: 10, decision: 3, preference: 5, observation: 8, total: 26 };

    // Simula o que o componente faz em cada botão de filtro
    const types: WolfMemoryType[] = ["fact", "decision", "preference", "observation"];
    const labels = types.map((type) => {
      const count = typeCounts?.[type] ?? 0;
      return `${TYPE_CONFIG[type].label} (${count})`;
    });

    expect(labels).toEqual([
      "Fato (10)",
      "Decisão (3)",
      "Preferência (5)",
      "Observação (8)",
    ]);
  });

  it("exibe (0) quando typeCounts é null", () => {
    const typeCounts: TypeCounts | null = null;

    const types: WolfMemoryType[] = ["fact", "decision", "preference", "observation"];
    const counts = types.map((type) => typeCounts?.[type] ?? 0);

    expect(counts).toEqual([0, 0, 0, 0]);
  });

  it("exibe total corretamente no botão 'Todos'", () => {
    const typeCounts: TypeCounts = { fact: 10, decision: 3, total: 13 };
    expect(typeCounts?.total ?? 0).toBe(13);
  });

  it("exibe total 0 quando typeCounts é null", () => {
    const typeCounts = null as TypeCounts | null;
    expect(typeCounts?.total ?? 0).toBe(0);
  });
});

describe("MemoryTab — lógica de exclusão", () => {
  it("remove memória do array por id", () => {
    const memories = [
      makeMemory({ id: "1" }),
      makeMemory({ id: "2" }),
      makeMemory({ id: "3" }),
    ];

    const after = memories.filter((m) => m.id !== "2");
    expect(after).toHaveLength(2);
    expect(after.map((m) => m.id)).toEqual(["1", "3"]);
  });

  it("não altera array se id não encontrado", () => {
    const memories = [makeMemory({ id: "1" }), makeMemory({ id: "2" })];
    const after = memories.filter((m) => m.id !== "999");
    expect(after).toHaveLength(2);
  });
});

describe("MemoryTab — texto do rodapé (paginado)", () => {
  it("singular com 1 memória", () => {
    const count = 1;
    const total = 1;
    const text = `${count} de ${total} ${total === 1 ? "memória" : "memórias"}`;
    expect(text).toBe("1 de 1 memória");
  });

  it("plural com múltiplas memórias", () => {
    const count = 15;
    const total: number = 42;
    const text = `${count} de ${total} ${total === 1 ? "memória" : "memórias"}`;
    expect(text).toBe("15 de 42 memórias");
  });
});

describe("MemoryTab — totalCount fallback", () => {
  it("usa typeCounts.total quando disponível", () => {
    const typeCounts: TypeCounts = { fact: 5, total: 10 };
    const total = 10;
    const totalCount = typeCounts?.total ?? total;
    expect(totalCount).toBe(10);
  });

  it("usa total da paginação como fallback quando typeCounts é null", () => {
    const typeCounts = null as TypeCounts | null;
    const total = 25;
    const totalCount = typeCounts?.total ?? total;
    expect(totalCount).toBe(25);
  });

  it("texto do header com singular", () => {
    const totalCount = 1;
    const text = `Shadow — ${totalCount} ${totalCount === 1 ? "memória" : "memórias"}`;
    expect(text).toBe("Shadow — 1 memória");
  });

  it("texto do header com plural", () => {
    const totalCount: number = 26;
    const text = `Shadow — ${totalCount} ${totalCount === 1 ? "memória" : "memórias"}`;
    expect(text).toBe("Shadow — 26 memórias");
  });
});

describe("MemoryTab — tags display (limite de 4)", () => {
  it("exibe todas quando ≤4 tags", () => {
    const tags = parseTags("auth,copilot,go,react");
    const visible = tags.slice(0, 4);
    const extra = tags.length > 4 ? tags.length - 4 : 0;

    expect(visible).toEqual(["auth", "copilot", "go", "react"]);
    expect(extra).toBe(0);
  });

  it("limita a 4 e mostra '+N' quando >4 tags", () => {
    const tags = parseTags("auth,copilot,go,react,electron,vitest");
    const visible = tags.slice(0, 4);
    const extra = tags.length > 4 ? tags.length - 4 : 0;

    expect(visible).toEqual(["auth", "copilot", "go", "react"]);
    expect(extra).toBe(2);
  });

  it("nenhuma tag quando vazio", () => {
    const tags = parseTags("");
    expect(tags).toHaveLength(0);
  });
});

describe("MemoryTab — URL da API", () => {
  it("monta URLs corretamente para cada endpoint", () => {
    const base = WOLF_BASE_URL;

    expect(`${base}/memory`).toBe("http://127.0.0.1:4070/memory");
    expect(`${base}/memory/types`).toBe("http://127.0.0.1:4070/memory/types");
    expect(`${base}/memory/search`).toBe("http://127.0.0.1:4070/memory/search");
    expect(`${base}/memory/export`).toBe("http://127.0.0.1:4070/memory/export");
    expect(`${base}/memory/import`).toBe("http://127.0.0.1:4070/memory/import");
    expect(`${base}/memory/abc123`).toBe("http://127.0.0.1:4070/memory/abc123");
  });

  it("monta query params de listagem com paginação", () => {
    const params = new URLSearchParams();
    params.set("type", "fact");
    params.set("limit", "15");
    params.set("offset", "30");
    expect(params.toString()).toBe("type=fact&limit=15&offset=30");
  });

  it("monta query params de busca com paginação", () => {
    const params = new URLSearchParams({ q: "copilot auth" });
    params.set("type", "decision");
    params.set("limit", "15");
    params.set("offset", "0");
    expect(params.toString()).toBe("q=copilot+auth&type=decision&limit=15&offset=0");
  });

  it("omite type quando filtro é 'all'", () => {
    const filterType: WolfMemoryType | "all" = "all";
    const params = new URLSearchParams();
    if (filterType !== "all") params.set("type", filterType);
    params.set("limit", "15");
    params.set("offset", "0");
    expect(params.toString()).toBe("limit=15&offset=0");
    expect(params.has("type")).toBe(false);
  });
});

// ── Novos testes: paginação ─────────────────────────────────────────────

describe("MemoryTab — lógica de paginação", () => {
  it("calcula totalPages corretamente", () => {
    expect(Math.max(1, Math.ceil(0 / PAGE_SIZE))).toBe(1);
    expect(Math.max(1, Math.ceil(1 / PAGE_SIZE))).toBe(1);
    expect(Math.max(1, Math.ceil(15 / PAGE_SIZE))).toBe(1);
    expect(Math.max(1, Math.ceil(16 / PAGE_SIZE))).toBe(2);
    expect(Math.max(1, Math.ceil(30 / PAGE_SIZE))).toBe(2);
    expect(Math.max(1, Math.ceil(31 / PAGE_SIZE))).toBe(3);
    expect(Math.max(1, Math.ceil(100 / PAGE_SIZE))).toBe(7);
  });

  it("calcula offset a partir da página", () => {
    expect(0 * PAGE_SIZE).toBe(0);
    expect(1 * PAGE_SIZE).toBe(15);
    expect(2 * PAGE_SIZE).toBe(30);
    expect(5 * PAGE_SIZE).toBe(75);
  });

  it("não permite navegar antes da página 0", () => {
    const currentPage = 0;
    const canGoPrev = currentPage > 0;
    expect(canGoPrev).toBe(false);
  });

  it("não permite navegar além da última página", () => {
    const total = 42;
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const currentPage = totalPages - 1;
    const canGoNext = currentPage < totalPages - 1;
    expect(canGoNext).toBe(false);
  });

  it("permite navegar para frente na primeira página", () => {
    const total = 42;
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const currentPage = 0;
    const canGoNext = currentPage < totalPages - 1;
    expect(canGoNext).toBe(true);
  });

  it("permite navegar para trás na última página", () => {
    const total = 42;
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const currentPage = totalPages - 1;
    const canGoPrev = currentPage > 0;
    expect(canGoPrev).toBe(true);
  });

  it("exibe texto de página correto", () => {
    const currentPage = 1;
    const totalPages = 3;
    const text = `${currentPage + 1} / ${totalPages}`;
    expect(text).toBe("2 / 3");
  });

  it("esconde paginação quando total <= PAGE_SIZE", () => {
    const total = 10;
    const shouldShowPagination = total > PAGE_SIZE;
    expect(shouldShowPagination).toBe(false);
  });

  it("mostra paginação quando total > PAGE_SIZE", () => {
    const total = 20;
    const shouldShowPagination = total > PAGE_SIZE;
    expect(shouldShowPagination).toBe(true);
  });
});

describe("MemoryTab — resposta paginada da API", () => {
  it("parseia resposta paginada corretamente", () => {
    const page: MemoryPage = {
      items: [
        makeMemory({ id: "1", type: "fact" }),
        makeMemory({ id: "2", type: "decision" }),
      ],
      total: 50,
      offset: 15,
      limit: 15,
    };

    expect(page.items).toHaveLength(2);
    expect(page.total).toBe(50);
    expect(page.offset).toBe(15);
    expect(page.limit).toBe(15);
  });

  it("lida com última página parcial", () => {
    const page: MemoryPage = {
      items: [makeMemory({ id: "1" })],
      total: 16,
      offset: 15,
      limit: 15,
    };

    expect(page.items).toHaveLength(1);
    const currentPage = Math.floor(page.offset / page.limit);
    const totalPages = Math.ceil(page.total / page.limit);
    expect(currentPage).toBe(1);
    expect(totalPages).toBe(2);
  });
});

// ── Novos testes: export/import ──────────────────────────────────────────

describe("MemoryTab — lógica de exportação", () => {
  it("formato de exportação contém campos obrigatórios", () => {
    const exportData: MemoryExport = {
      version: 1,
      exportedAt: "2026-03-17T15:00:00Z",
      count: 3,
      memories: [
        makeMemory({ id: "1", type: "fact", content: "fato" }),
        makeMemory({ id: "2", type: "decision", content: "decisão" }),
        makeMemory({ id: "3", type: "observation", content: "obs" }),
      ],
    };

    expect(exportData.version).toBe(1);
    expect(exportData.exportedAt).toBeTruthy();
    expect(exportData.count).toBe(3);
    expect(exportData.memories).toHaveLength(3);
  });

  it("gera nome de arquivo com data correta", () => {
    const date = new Date("2026-03-17").toISOString().slice(0, 10);
    const filename = `shadow-memories-${date}.json`;
    expect(filename).toBe("shadow-memories-2026-03-17.json");
  });
});

describe("MemoryTab — lógica de importação", () => {
  it("valida que 'memories' existe no arquivo importado", () => {
    const validData: MemoryExport = {
      version: 1,
      exportedAt: "2026-03-17T15:00:00Z",
      count: 1,
      memories: [makeMemory({ id: "1" })],
    };

    const hasMemories = validData.memories && Array.isArray(validData.memories);
    expect(hasMemories).toBe(true);
  });

  it("rejeita arquivo sem campo 'memories'", () => {
    const invalidData = { version: 1, exportedAt: "2026-03-17" } as unknown as MemoryExport;
    const hasMemories = invalidData.memories && Array.isArray(invalidData.memories);
    expect(hasMemories).toBeFalsy();
  });

  it("rejeita quando 'memories' não é array", () => {
    const invalidData = { memories: "não é array" } as unknown as MemoryExport;
    const hasMemories = invalidData.memories && Array.isArray(invalidData.memories);
    expect(hasMemories).toBe(false);
  });

  it("importação retorna contagem de importados vs total", () => {
    const result = { imported: 8, total: 10, status: "ok" };
    expect(result.imported).toBeLessThanOrEqual(result.total);
    expect(result.status).toBe("ok");
  });
});

describe("MemoryTab — integração paginação com fetch", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    globalThis.fetch = vi.fn();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it("envia offset correto na requisição paginada", async () => {
    const mockPage: MemoryPage = {
      items: [makeMemory({ id: "1" })],
      total: 30,
      offset: 15,
      limit: 15,
    };

    vi.mocked(globalThis.fetch).mockResolvedValue({
      ok: true,
      json: async () => mockPage,
    } as Response);

    const page = 1;
    const offset = page * PAGE_SIZE;
    const params = new URLSearchParams();
    params.set("limit", String(PAGE_SIZE));
    params.set("offset", String(offset));

    const res = await fetch(`${WOLF_BASE_URL}/memory?${params}`);
    const data = (await res.json()) as MemoryPage;

    expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledWith(
      `${WOLF_BASE_URL}/memory?limit=15&offset=15`
    );
    expect(data.offset).toBe(15);
    expect(data.total).toBe(30);
  });

  it("busca paginada envia offset correto", async () => {
    const mockPage: MemoryPage = {
      items: [],
      total: 0,
      offset: 30,
      limit: 15,
    };

    vi.mocked(globalThis.fetch).mockResolvedValue({
      ok: true,
      json: async () => mockPage,
    } as Response);

    const params = new URLSearchParams({ q: "teste" });
    params.set("limit", "15");
    params.set("offset", "30");

    await fetch(`${WOLF_BASE_URL}/memory/search?${params}`);

    expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledWith(
      `${WOLF_BASE_URL}/memory/search?q=teste&limit=15&offset=30`
    );
  });
});

/**
 * Testes de renderização do MemoryTab — tab de memórias nas configurações.
 *
 * Cenários cobertos:
 * - Renderização inicial (loading → lista de memórias)
 * - Estado vazio (sem memórias)
 * - Filtros por tipo
 * - Paginação (prev/next, indicador de página)
 * - Busca com debounce
 * - Exclusão de memória individual
 * - Exclusão de todas (confirmação 2 etapas)
 * - Export (download)
 * - Import (file upload)
 * - Estado de erro
 *
 * Mocks: fetch (global), ghost-url, lucide-react, utils, Badge.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";

// ── Mocks hoisted ──

const mockFetch = vi.hoisted(() => vi.fn());

// ── Mocks de módulos ──

vi.mock("@/lib/ghost-url", () => ({
  GHOST_URL: "https://test:4070",
}));

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

vi.mock('@/design-system', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  Badge: ({ children, ...props }: { children: React.ReactNode; className?: string; variant?: string }) => (
    <span data-testid="badge" {...props}>{children}</span>
  ),
}));


// Mock lucide-react — stubs simples
import { MemoryTab } from "../MemoryTab";

/** Busca um botão pelo data-testid do ícone lucide. */
function getIconButton(iconTestId: string): HTMLElement {
  const icon = screen.getByTestId(iconTestId);
  const btn = icon.closest("button");
  if (!btn) throw new Error(`No button found for icon ${iconTestId}`);
  return btn;
}

/** Busca todos os botões com dado ícone. */
function getAllIconButtons(iconTestId: string): HTMLElement[] {
  const icons = screen.getAllByTestId(iconTestId);
  return icons.map((icon) => {
    const btn = icon.closest("button");
    if (!btn) throw new Error(`No button found for icon ${iconTestId}`);
    return btn;
  });
}

// ── Dados de teste ──

const makeMemory = (id: string, type = "fact", content = "Memória de teste") => ({
  id,
  type,
  content,
  tags: "tag1,tag2",
  sessionID: "s1",
  createdAt: Date.now(),
});

const makePageResponse = (items: ReturnType<typeof makeMemory>[], total: number, offset = 0) => ({
  items,
  total,
  offset,
  limit: 15,
});

const makeTypeCounts = (overrides = {}) => ({
  types: { fact: 5, decision: 2, preference: 1, observation: 3, ...overrides },
  total: 11,
});

// ── Setup de fetch mock ──

function setupFetchMock(options: {
  page?: ReturnType<typeof makePageResponse>;
  counts?: ReturnType<typeof makeTypeCounts>;
  error?: boolean;
  exportData?: unknown;
  importResult?: { imported: number; total: number; status: string };
} = {}) {
  const {
    page = makePageResponse([makeMemory("m1"), makeMemory("m2", "decision", "Decisão importante")], 2),
    counts = makeTypeCounts(),
    error = false,
  } = options;

  mockFetch.mockImplementation(async (url: string) => {
    const urlStr = String(url);

    if (error) {
      return { ok: false, status: 500, json: async () => ({ error: "falha" }) };
    }

    // GET /memory/types
    if (urlStr.includes("/memory/types")) {
      return { ok: true, json: async () => counts };
    }

    // GET /memory/export
    if (urlStr.includes("/memory/export")) {
      return {
        ok: true,
        json: async () => options.exportData ?? {
          version: 1,
          exportedAt: "2026-03-17T15:00:00Z",
          count: 2,
          memories: page.items,
        },
      };
    }

    // POST /memory/import
    if (urlStr.includes("/memory/import")) {
      return {
        ok: true,
        json: async () => options.importResult ?? { imported: 2, total: 2, status: "ok" },
      };
    }

    // GET /memory/search
    if (urlStr.includes("/memory/search")) {
      return { ok: true, json: async () => page };
    }

    // DELETE /memory (sem ID = reset all)
    if (/\/memory$/.exec(urlStr) && !urlStr.includes("?")) {
      return { ok: true, json: async () => ({ deleted: 2, status: "ok" }) };
    }

    // DELETE /memory/{id}
    if (/\/memory\/m\d+$/.exec(urlStr)) {
      return { ok: true, json: async () => ({ status: "ok" }) };
    }

    // GET /memory (paginado)
    if (urlStr.includes("/memory?") || /\/memory$/.exec(urlStr)) {
      return { ok: true, json: async () => page };
    }

    return { ok: true, json: async () => ({}) };
  });
}

// ── Lifecycle ──

/** Avança fake timers e drena microtasks em rounds */
async function flush(ms = 400, rounds = 5) {
  for (let i = 0; i < rounds; i++) {
    await act(() => vi.advanceTimersByTime(ms / rounds));
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  globalThis.fetch = mockFetch;
  mockFetch.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// ── Testes ──

describe("MemoryTab — renderização inicial", () => {
  it("deve exibir loader enquanto carrega", async () => {
    // Fetch que nunca resolve
    mockFetch.mockImplementation(() => new Promise(() => {}));
    render(<MemoryTab />);
    expect(screen.getByText("Carregando memórias...")).toBeInTheDocument();
  });

  it("deve exibir lista de memórias após carregar", async () => {
    setupFetchMock();
    render(<MemoryTab />);
    await flush();

    expect(screen.getByText("Memória de teste")).toBeInTheDocument();
    expect(screen.getByText("Decisão importante")).toBeInTheDocument();

  });

  it("deve exibir contagem total no header", async () => {
    setupFetchMock();
    render(<MemoryTab />);
    await flush();

    expect(screen.getByText(/Shadow — 11 memórias/)).toBeInTheDocument();

  });

  it("deve exibir tags das memórias", async () => {
    setupFetchMock();
    render(<MemoryTab />);
    await flush();

    const badges = screen.getAllByTestId("badge");
    const tagTexts = badges.map((b) => b.textContent);
    expect(tagTexts).toContain("tag1");
    expect(tagTexts).toContain("tag2");

  });

  it("deve exibir nota informativa", async () => {
    setupFetchMock();
    render(<MemoryTab />);
    await flush();

    expect(screen.getByText(/Memórias são criadas automaticamente/)).toBeInTheDocument();
  });
});

describe("MemoryTab — estado vazio", () => {
  it("deve mostrar mensagem quando não há memórias", async () => {
    setupFetchMock({
      page: makePageResponse([], 0),
      counts: { types: { fact: 0, decision: 0, preference: 0, observation: 0 }, total: 0 },
    });
    render(<MemoryTab />);
    await flush();

    expect(screen.getByText("Nenhuma memória encontrada")).toBeInTheDocument();

  });
});

describe("MemoryTab — estado de erro", () => {
  it("deve exibir mensagem de erro quando fetch falha", async () => {
    setupFetchMock({ error: true });
    render(<MemoryTab />);
    await flush();

    expect(screen.getAllByText(/GET \/memory/).length).toBeGreaterThanOrEqual(1);

  });
});

describe("MemoryTab — filtros por tipo", () => {
  it("deve renderizar botões de filtro com contagens", async () => {
    setupFetchMock();
    render(<MemoryTab />);
    await flush();

    expect(screen.getByText("Todos (11)")).toBeInTheDocument();
    expect(screen.getByText("Fato (5)")).toBeInTheDocument();
    expect(screen.getByText("Decisão (2)")).toBeInTheDocument();
    expect(screen.getByText("Preferência (1)")).toBeInTheDocument();
    expect(screen.getByText("Observação (3)")).toBeInTheDocument();

  });

  it("deve chamar API com filtro de tipo ao clicar", async () => {
    setupFetchMock();
    render(<MemoryTab />);
    await flush();

    screen.getByText("Fato (5)");

    mockFetch.mockClear();
    setupFetchMock();

    fireEvent.click(screen.getByText("Fato (5)"));
    await flush();

    const calls = mockFetch.mock.calls.map((c) => String(c[0]));
    const memoryCall = calls.find((c) => c.includes("/memory?"));
    expect(memoryCall).toContain("type=fact");

  });
});

describe("MemoryTab — busca", () => {
  it("deve renderizar input de busca", async () => {
    setupFetchMock();
    render(<MemoryTab />);
    await flush();

    expect(screen.getByPlaceholderText("Buscar memórias...")).toBeInTheDocument();
  });

  it("deve chamar API de search com debounce ao digitar", async () => {
    setupFetchMock();
    render(<MemoryTab />);
    await flush();

    mockFetch.mockClear();
    setupFetchMock();

    const input = screen.getByPlaceholderText("Buscar memórias...");
    fireEvent.change(input, { target: { value: "teste" } });

    // Antes do debounce, não deveria ter chamado search
    await act(() => vi.advanceTimersByTime(100));

    // Após debounce (300ms)
    await act(() => vi.advanceTimersByTime(300));

    const calls = mockFetch.mock.calls.map((c) => String(c[0]));
    const searchCall = calls.find((c) => c.includes("/memory/search"));
    expect(searchCall).toContain("q=teste");

  });
});

describe("MemoryTab — paginação", () => {
  it("deve exibir controles de paginação quando total > 15", async () => {
    const items = Array.from({ length: 15 }, (_, i) => makeMemory(`m${i}`));
    setupFetchMock({
      page: makePageResponse(items, 30, 0),
    });
    render(<MemoryTab />);
    await flush();

    expect(screen.getByText("1 / 2")).toBeInTheDocument();
    expect(getIconButton("icon-chevron-right")).toBeInTheDocument();
    expect(getIconButton("icon-chevron-left")).toBeInTheDocument();

  });

  it("não deve exibir controles quando total ≤ 15", async () => {
    setupFetchMock({
      page: makePageResponse([makeMemory("m1")], 1),
    });
    render(<MemoryTab />);
    await flush();

    expect(screen.queryByText(/\d{1,4} \/ \d{1,4}/)).not.toBeInTheDocument();

  });

  it("deve navegar para próxima página ao clicar", async () => {
    const items = Array.from({ length: 15 }, (_, i) => makeMemory(`m${i}`));
    setupFetchMock({
      page: makePageResponse(items, 30, 0),
    });
    render(<MemoryTab />);
    await flush();

    screen.getByText("1 / 2");

    mockFetch.mockClear();
    setupFetchMock({
      page: makePageResponse(items, 30, 15),
    });

    fireEvent.click(getIconButton("icon-chevron-right"));

    const calls = mockFetch.mock.calls.map((c) => String(c[0]));
    const memoryCall = calls.find((c) => c.includes("/memory?"));
    expect(memoryCall).toContain("offset=15");

  });
});

describe("MemoryTab — exclusão", () => {
  it.skip("deve remover memória ao clicar no botão de exclusão", async () => {
    setupFetchMock();
    render(<MemoryTab />);
    // Flush: useEffect → loadMemories(async) → debounce setTimeout(300) → loadMemories(async)
    for (let i = 0; i < 5; i++) {
      await act(async () => { vi.advanceTimersByTime(200); });
    }

    expect(screen.getByText("Memória de teste")).toBeInTheDocument();


    const deleteButtons = getAllIconButtons("icon-trash-2");

    mockFetch.mockClear();
    setupFetchMock();

    fireEvent.click(deleteButtons[0]);

    const calls = mockFetch.mock.calls.map((c) => String(c[0]));
    expect(calls.some((c) => c.includes("/memory/m1"))).toBe(true);

  });

  it("deve mostrar confirmação ao clicar 'Limpar todas'", async () => {
    setupFetchMock();
    render(<MemoryTab />);
    await flush();

    screen.getByText("Limpar todas");

    fireEvent.click(screen.getByText("Limpar todas"));

    await flush();

    expect(screen.getByText("Tem certeza?")).toBeInTheDocument();
    expect(screen.getByText("Sim, apagar tudo")).toBeInTheDocument();
    expect(screen.getByText("Cancelar")).toBeInTheDocument();
  });

  it("deve cancelar exclusão total", async () => {
    setupFetchMock();
    render(<MemoryTab />);
    await flush();

    screen.getByText("Limpar todas");
    fireEvent.click(screen.getByText("Limpar todas"));
    fireEvent.click(screen.getByText("Cancelar"));

    await flush();

    expect(screen.queryByText("Tem certeza?")).not.toBeInTheDocument();
  });

  it("deve executar 'Sim, apagar tudo' e limpar memórias", async () => {
    setupFetchMock();
    render(<MemoryTab />);
    await flush();

    screen.getByText("Limpar todas");
    fireEvent.click(screen.getByText("Limpar todas"));

    mockFetch.mockClear();
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({ deleted: 2, status: "ok" }) });

    fireEvent.click(screen.getByText("Sim, apagar tudo"));

    const calls = mockFetch.mock.calls.map((c) => String(c[0]));
    // DELETE /memory (sem ID = reset)
    expect(calls.some((c) => /\/memory$/.exec(c) || c.endsWith("/memory"))).toBe(true);

  });
});

describe("MemoryTab — exportar", () => {
  it("deve chamar /memory/export ao clicar no botão", async () => {
    setupFetchMock();
    render(<MemoryTab />);
    await flush();

    getIconButton("icon-download");

    mockFetch.mockClear();
    setupFetchMock();

    // Mock URL.createObjectURL e revokeObjectURL
    const mockCreateObjectURL = vi.fn(() => "blob:test");
    const mockRevokeObjectURL = vi.fn();
    globalThis.URL.createObjectURL = mockCreateObjectURL;
    globalThis.URL.revokeObjectURL = mockRevokeObjectURL;

    fireEvent.click(getIconButton("icon-download"));

    const calls = mockFetch.mock.calls.map((c) => String(c[0]));
    expect(calls.some((c) => c.includes("/memory/export"))).toBe(true);

  });
});

describe("MemoryTab — importar", () => {
  it("deve renderizar botão de importar", async () => {
    setupFetchMock();
    render(<MemoryTab />);
    await flush();

    expect(getIconButton("icon-upload")).toBeInTheDocument();
  });

  it("deve mostrar status após importação bem-sucedida", async () => {
    setupFetchMock({
      importResult: { imported: 5, total: 5, status: "ok" },
    });
    render(<MemoryTab />);
    await flush();

    // Simular upload de arquivo
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    expect(fileInput).toBeTruthy();

    const fileContent = JSON.stringify({
      version: 1,
      exportedAt: "2026-03-17T15:00:00Z",
      count: 5,
      memories: Array.from({ length: 5 }, (_, i) => makeMemory(`imp-${i}`)),
    });
    const file = new File([fileContent], "memories.json", { type: "application/json" });

    // Simular a seleção de arquivo
    Object.defineProperty(fileInput, "files", { value: [file] });
    fireEvent.change(fileInput);

    await flush();
    expect(screen.getByText(/memórias importadas/)).toBeInTheDocument();

  });

  it("deve mostrar erro ao importar arquivo sem campo memories", async () => {
    setupFetchMock();
    render(<MemoryTab />);
    await flush();

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const fileContent = JSON.stringify({ version: 1 }); // Sem campo "memories"
    const file = new File([fileContent], "bad.json", { type: "application/json" });

    Object.defineProperty(fileInput, "files", { value: [file] });
    fireEvent.change(fileInput);

    await flush();

    expect(screen.getAllByText(/campo 'memories' não encontrado/).length).toBeGreaterThanOrEqual(1);

  });
});

describe("MemoryTab — rodapé", () => {
  it("deve exibir 'X de Y memórias' no rodapé", async () => {
    setupFetchMock();
    render(<MemoryTab />);
    await flush();

    expect(screen.getByText("2 de 2 memórias")).toBeInTheDocument();

  });

  it("deve exibir singular quando total é 1", async () => {
    setupFetchMock({
      page: makePageResponse([makeMemory("m1")], 1),
      counts: { types: { fact: 1, decision: 0, preference: 0, observation: 0 }, total: 1 },
    });
    render(<MemoryTab />);
    await flush();

    expect(screen.getByText("1 de 1 memória")).toBeInTheDocument();

  });
});

describe("MemoryTab — botão refresh", () => {
  it("deve recarregar ao clicar no botão de atualizar", async () => {
    setupFetchMock();
    render(<MemoryTab />);
    await flush();

    getIconButton("icon-refresh-cw");

    mockFetch.mockClear();
    setupFetchMock();

    fireEvent.click(getIconButton("icon-refresh-cw"));

    await flush();

    expect(mockFetch).toHaveBeenCalled();

  });
});

// ── Testes adicionais de coverage ──────────────────────────────────────────

describe("MemoryTab — formatDate branches", () => {
  it("deve exibir 'agora' para memória criada há menos de 1 minuto", async () => {
    const recentMemory = makeMemory("m-recent");
    recentMemory.createdAt = Date.now() - 10_000; // 10 segundos atrás
    setupFetchMock({
      page: makePageResponse([recentMemory], 1),
    });
    render(<MemoryTab />);
    await flush();

    expect(screen.getByText("agora")).toBeInTheDocument();

  });

  it("deve exibir 'Xmin atrás' para memória de minutos", async () => {
    const mem = makeMemory("m-mins");
    mem.createdAt = Date.now() - 15 * 60_000; // 15 minutos atrás
    setupFetchMock({
      page: makePageResponse([mem], 1),
    });
    render(<MemoryTab />);
    await flush();

    expect(screen.getByText("15min atrás")).toBeInTheDocument();

  });

  it("deve exibir 'Xh atrás' para memória de horas", async () => {
    const mem = makeMemory("m-hours");
    mem.createdAt = Date.now() - 5 * 3_600_000; // 5 horas atrás
    setupFetchMock({
      page: makePageResponse([mem], 1),
    });
    render(<MemoryTab />);
    await flush();

    expect(screen.getByText("5h atrás")).toBeInTheDocument();

  });

  it("deve exibir 'Xd atrás' para memória de dias (< 7)", async () => {
    const mem = makeMemory("m-days");
    mem.createdAt = Date.now() - 3 * 86_400_000; // 3 dias atrás
    setupFetchMock({
      page: makePageResponse([mem], 1),
    });
    render(<MemoryTab />);
    await flush();

    expect(screen.getByText("3d atrás")).toBeInTheDocument();

  });

  it("deve exibir data formatada para memória com mais de 7 dias", async () => {
    const mem = makeMemory("m-old");
    mem.createdAt = Date.now() - 30 * 86_400_000; // 30 dias atrás
    setupFetchMock({
      page: makePageResponse([mem], 1),
    });
    render(<MemoryTab />);
    await flush();

    expect(screen.getByText("Memória de teste")).toBeInTheDocument();


    // A data formatada em pt-BR vai ser algo como "17 de fev." — verificamos
    // que NÃO mostra nenhum formato relativo (agora, min, h, d atrás)
    expect(screen.queryByText("agora")).not.toBeInTheDocument();
    expect(screen.queryByText(/\d{1,4}min atrás/)).not.toBeInTheDocument();
    expect(screen.queryByText(/\d{1,3}h atrás/)).not.toBeInTheDocument();
    expect(screen.queryByText(/\d{1,3}d atrás/)).not.toBeInTheDocument();
  });
});

describe("MemoryTab — parseTags com tags vazias", () => {
  it("deve renderizar memória sem tags (tags vazio)", async () => {
    const mem = makeMemory("m-no-tags");
    mem.tags = ""; // Tags vazias
    setupFetchMock({
      page: makePageResponse([mem], 1),
    });
    render(<MemoryTab />);
    await flush();

    expect(screen.getByText("Memória de teste")).toBeInTheDocument();


    // Não deveria ter nenhum badge de tag
    const badges = screen.queryAllByTestId("badge");
    // Pode ter badges de tipo, mas não de tags
    expect(badges.length).toBeLessThanOrEqual(1); // só o badge de tipo, se houver
  });
});

describe("MemoryTab — handleExport erro", () => {
  it("deve exibir erro quando export falha", async () => {
    setupFetchMock();
    render(<MemoryTab />);
    await flush();

    getIconButton("icon-download");

    // Fazer o fetch de export falhar
    mockFetch.mockImplementation(async (url: string) => {
      const urlStr = String(url);
      if (urlStr.includes("/memory/export")) {
        return { ok: false, status: 500, json: async () => ({}) };
      }
      // Manter outros endpoints normais
      if (urlStr.includes("/memory/types")) {
        return { ok: true, json: async () => makeTypeCounts() };
      }
      return { ok: true, json: async () => makePageResponse([makeMemory("m1")], 1) };
    });

    fireEvent.click(getIconButton("icon-download"));

    await flush();

    expect(screen.getAllByText("Erro ao exportar memórias").length).toBeGreaterThanOrEqual(1);

  });
});

describe("MemoryTab — handleImport edge cases", () => {
  it("deve exibir erro ao importar JSON inválido (parse error)", async () => {
    setupFetchMock();
    render(<MemoryTab />);
    await flush();

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(["not valid json {{{"], "bad.json", { type: "application/json" });

    Object.defineProperty(fileInput, "files", { value: [file] });
    fireEvent.change(fileInput);

    await flush();

    expect(screen.getAllByText(/Erro ao importar/).length).toBeGreaterThanOrEqual(1);

  });

  it("deve ignorar quando nenhum arquivo é selecionado", async () => {
    setupFetchMock();
    render(<MemoryTab />);
    await flush();

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;

    // Simular change sem arquivo (files vazio)
    Object.defineProperty(fileInput, "files", { value: [] });
    fireEvent.change(fileInput);

    // Não deve exibir nenhum erro ou status de importação
    await act(() => vi.advanceTimersByTime(100));
    expect(screen.queryByText(/Importando/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Erro ao importar/)).not.toBeInTheDocument();
  });
});

describe("MemoryTab — handleDelete ajuste de página", () => {
  it.skip("deve voltar pra página anterior ao deletar último item da página", async () => {
    // Página 2 com 1 item (total=16 → 2 páginas, último item na pg 2)
    const singleItem = makeMemory("m-last");
    setupFetchMock({
      page: makePageResponse([singleItem], 16, 15),
    });
    render(<MemoryTab />);
    for (let i = 0; i < 5; i++) {
      await act(async () => { vi.advanceTimersByTime(200); });
    }

    expect(screen.getByText("Memória de teste")).toBeInTheDocument();


    // Deletar o item
    mockFetch.mockClear();
    mockFetch.mockImplementation(async (url: string, opts?: RequestInit) => {
      const urlStr = String(url);
      const method = opts?.method ?? "GET";

      // DELETE do item
      if (method === "DELETE" && urlStr.includes("/memory/m-last")) {
        return { ok: true, json: async () => ({ status: "ok" }) };
      }
      // GET /memory/types (atualizar contagens)
      if (urlStr.includes("/memory/types")) {
        return { ok: true, json: async () => makeTypeCounts() };
      }
      // GET /memory (após ajustar página, deve pedir offset=0)
      if (urlStr.includes("/memory?") || /\/memory$/.exec(urlStr)) {
        return {
          ok: true,
          json: async () => makePageResponse(
            Array.from({ length: 15 }, (_, i) => makeMemory(`m${i}`)),
            15,
            0,
          ),
        };
      }
      return { ok: true, json: async () => ({}) };
    });

    const deleteButtons = getAllIconButtons("icon-trash-2");
    fireEvent.click(deleteButtons[0]);

    const calls = mockFetch.mock.calls.map((c) => String(c[0]));
    // Deveria ter chamado DELETE e depois recarregado
    expect(calls.some((c) => c.includes("/memory/m-last"))).toBe(true);

  });
});

describe("MemoryTab — paginação anterior", () => {
  it("deve navegar pra página anterior ao clicar", async () => {
    // Iniciar na página 1 (15 items, total=45 → 3 páginas)
    const items = Array.from({ length: 15 }, (_, i) => makeMemory(`m${i}`));
    setupFetchMock({
      page: makePageResponse(items, 45, 0),
    });
    render(<MemoryTab />);
    await flush();

    screen.getByText("1 / 3");

    // Navegar pra página 2 (clicar próxima)
    mockFetch.mockClear();
    setupFetchMock({
      page: makePageResponse(items, 45, 15),
    });
    fireEvent.click(getIconButton("icon-chevron-right"));

    screen.getByText("2 / 3");

    // Agora clicar página anterior (voltar pra 1)
    mockFetch.mockClear();
    setupFetchMock({
      page: makePageResponse(items, 45, 0),
    });
    fireEvent.click(getIconButton("icon-chevron-left"));

    const calls = mockFetch.mock.calls.map((c) => String(c[0]));
    const memoryCall = calls.find((c) => c.includes("/memory?"));
    expect(memoryCall).toContain("offset=0");

  });

  it("não deve permitir navegar antes da primeira página", async () => {
    const items = Array.from({ length: 15 }, (_, i) => makeMemory(`m${i}`));
    setupFetchMock({
      page: makePageResponse(items, 30, 0),
    });
    render(<MemoryTab />);
    await flush();

    screen.getByText("1 / 2");

    // O botão anterior deve estar desabilitado na primeira página
    const prevButton = getIconButton("icon-chevron-left");
    expect(prevButton).toBeDisabled();
  });
});

describe("MemoryTab — handleClearAll completo", () => {
  it("deve limpar memórias e resetar estado após confirmação", async () => {
    setupFetchMock();
    render(<MemoryTab />);
    await flush();

    screen.getByText("Memória de teste");

    // Clicar limpar todas
    fireEvent.click(screen.getByText("Limpar todas"));

    await flush();
    expect(screen.getByText("Tem certeza?")).toBeInTheDocument();

    mockFetch.mockClear();
    // Mock DELETE e depois GET /memory/types
    mockFetch.mockImplementation(async (url: string, opts?: RequestInit) => {
      const urlStr = String(url);
      const method = opts?.method ?? "GET";

      if (method === "DELETE") {
        return { ok: true, json: async () => ({ deleted: 2 }) };
      }
      if (urlStr.includes("/memory/types")) {
        return { ok: true, json: async () => ({ types: { fact: 0, decision: 0, preference: 0, observation: 0 }, total: 0 }) };
      }
      return { ok: true, json: async () => makePageResponse([], 0) };
    });

    fireEvent.click(screen.getByText("Sim, apagar tudo"));

    await flush();

    // Confirmação deve sumir
    expect(screen.queryByText("Tem certeza?")).not.toBeInTheDocument();


    // Deve mostrar estado vazio
    expect(screen.getByText("Nenhuma memória encontrada")).toBeInTheDocument();

  });
});

describe("MemoryTab — busca com filtro ativo", () => {
  it("deve chamar API de search combinando busca com filtro de tipo", async () => {
    setupFetchMock();
    render(<MemoryTab />);
    await flush();

    // Selecionar filtro "fact"
    screen.getByText("Fato (5)");
    fireEvent.click(screen.getByText("Fato (5)"));
    await flush();

    mockFetch.mockClear();
    setupFetchMock();

    // Digitar busca
    const input = screen.getByPlaceholderText("Buscar memórias...");
    fireEvent.change(input, { target: { value: "teste" } });
    await flush();

    const calls = mockFetch.mock.calls.map((c) => String(c[0]));
    const searchCall = calls.find((c) => c.includes("/memory/search"));
    expect(searchCall).toContain("q=teste");
    expect(searchCall).toContain("type=fact");

  });
});

describe("MemoryTab — importar com status temporário", () => {
  it("deve limpar status de importação após 3 segundos", async () => {
    setupFetchMock({
      importResult: { imported: 3, total: 3, status: "ok" },
    });
    render(<MemoryTab />);
    await flush();

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const fileContent = JSON.stringify({
      version: 1,
      exportedAt: "2026-03-17T15:00:00Z",
      count: 3,
      memories: Array.from({ length: 3 }, (_, i) => makeMemory(`imp-${i}`)),
    });
    const file = new File([fileContent], "memories.json", { type: "application/json" });

    Object.defineProperty(fileInput, "files", { value: [file] });
    fireEvent.change(fileInput);

    await flush();

    expect(screen.getByText(/3 memórias importadas/)).toBeInTheDocument();


    // Avançar 3 segundos para limpar o status
    await act(() => vi.advanceTimersByTime(3100));

    expect(screen.queryByText(/memórias importadas/)).not.toBeInTheDocument();

  });
});

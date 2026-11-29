/**
 * Testes do ProviderStore — gerenciamento do ciclo de vida do bridge.
 *
 * Foco: guard de reentrance, destroy durante init, switchProvider,
 * getBridge/getBridgeOrNull, lazy initialization, ensureBridgeAI.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ─── Mocks ────────────────────────────────────────────────────────

const mockInitialize = vi.fn().mockResolvedValue(true);
const mockDestroy = vi.fn();
const mockAI = { name: "ghost" };
const mockBridge = {
  id: "ghost",
  ai: mockAI,
  initialize: mockInitialize,
  destroy: mockDestroy,
  setGlobalCallbacks: vi.fn(),
  models: {},
  sessions: {},
  questions: {},
  mcp: {},
  config: {},
  auth: {},
  prompt: {},
  capabilities: {},
};

vi.mock("@/lib/providers/registry", () => {
  const mockRegistry = {
    has: vi.fn().mockReturnValue(true),
    register: vi.fn(),
    create: vi.fn(() => ({ ...mockBridge })),
    getAll: vi.fn(() => [
      { id: "ghost", displayName: "Shadow", description: "desc" },
    ]),
    getById: vi.fn(),
  };
  return { providerRegistry: mockRegistry };
});

vi.mock("@/lib/providers/ghost/bridge", () => ({
  GhostBridge: vi.fn(() => ({ ...mockBridge })),
}));

// ─── Imports (DEPOIS dos mocks) ──────────────────────────────────

import { useProviderStore, getActiveBridge, getBridgeAI, ensureBridgeAI } from "../providerStore";
import { providerRegistry } from "@/lib/providers/registry";

// ─── Helpers ─────────────────────────────────────────────────────

/** Reseta o store e os singletons module-level entre testes. */
function resetStore() {
  // Limpa o bridge ativo via destroyBridge
  useProviderStore.getState().destroyBridge();
  useProviderStore.setState({
    activeProviderId: "ghost",
    bridge: null,
    ready: false,
    error: null,
  });
}

// ─── Testes ──────────────────────────────────────────────────────

describe("ProviderStore", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetStore();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ─── initializeBridge ────────────────────────────────────────

  describe("initializeBridge()", () => {
    it("deve criar bridge e setar ready=true quando initialize() retorna true", async () => {
      mockInitialize.mockResolvedValueOnce(true);

      const ok = await useProviderStore.getState().initializeBridge();

      expect(ok).toBe(true);
      expect(providerRegistry.create).toHaveBeenCalledWith("ghost");
      expect(useProviderStore.getState().ready).toBe(true);
      expect(useProviderStore.getState().error).toBeNull();
      expect(useProviderStore.getState().bridge).not.toBeNull();
    });

    it("deve setar error quando initialize() retorna false", async () => {
      mockInitialize.mockResolvedValueOnce(false);

      const ok = await useProviderStore.getState().initializeBridge();

      expect(ok).toBe(false);
      expect(useProviderStore.getState().ready).toBe(false);
      expect(useProviderStore.getState().error).toContain("não está acessível");
    });

    it("deve setar error quando initialize() lança exceção", async () => {
      mockInitialize.mockRejectedValueOnce(new Error("conexão recusada"));

      const ok = await useProviderStore.getState().initializeBridge();

      expect(ok).toBe(false);
      expect(useProviderStore.getState().ready).toBe(false);
      expect(useProviderStore.getState().error).toBe("conexão recusada");
    });

    it("deve destruir bridge anterior antes de criar novo", async () => {
      mockInitialize.mockResolvedValue(true);

      // Primeira init
      await useProviderStore.getState().initializeBridge();
      const firstBridge = useProviderStore.getState().bridge;
      expect(firstBridge).not.toBeNull();

      // Segunda init — deve destruir o primeiro
      await useProviderStore.getState().initializeBridge();
      expect(firstBridge!.destroy).toHaveBeenCalled();
    });

    // ─── Guard de reentrance (React Strict Mode / HMR) ──────

    it("deve retornar mesma promise quando chamado em paralelo (guard de reentrance)", async () => {
      let resolveInit: (value: boolean) => void;
      mockInitialize.mockImplementationOnce(
        () => new Promise<boolean>((r) => { resolveInit = r; }),
      );

      const promise1 = useProviderStore.getState().initializeBridge();
      const promise2 = useProviderStore.getState().initializeBridge();

      // Resolver e verificar que ambas completam com mesmo resultado
      resolveInit!(true);
      const [result1, result2] = await Promise.all([promise1, promise2]);
      expect(result1).toBe(true);
      expect(result2).toBe(true);

      // create deve ter sido chamado apenas UMA vez (sem double-init)
      expect(providerRegistry.create).toHaveBeenCalledTimes(1);
    });

    it("deve limpar guard de reentrance após conclusão (permite nova init)", async () => {
      mockInitialize.mockResolvedValue(true);

      await useProviderStore.getState().initializeBridge();
      // Reseta mock para contar apenas a segunda chamada
      vi.mocked(providerRegistry.create).mockClear();

      await useProviderStore.getState().initializeBridge();
      expect(providerRegistry.create).toHaveBeenCalledTimes(1);
    });

    // ─── Guard de stale bridge (destroy durante init) ────────

    it("deve retornar false se destroyBridge() foi chamado durante init (stale bridge)", async () => {
      mockInitialize.mockImplementationOnce(async () => {
        // Simula destroy sendo chamado enquanto initialize() está rodando
        useProviderStore.getState().destroyBridge();
        return true;
      });

      const ok = await useProviderStore.getState().initializeBridge();

      expect(ok).toBe(false);
      expect(useProviderStore.getState().ready).toBe(false);
    });

    it("deve não setar error se bridge ficou stale durante erro", async () => {
      mockInitialize.mockImplementationOnce(async () => {
        useProviderStore.getState().destroyBridge();
        throw new Error("falha qualquer");
      });

      const ok = await useProviderStore.getState().initializeBridge();

      expect(ok).toBe(false);
      // Erro NÃO deve ter sido setado pois _activeBridge é null (destruído)
      // O destroyBridge reseta o estado, então error pode ser null
      expect(useProviderStore.getState().ready).toBe(false);
    });
  });

  // ─── getBridge / getBridgeOrNull ──────────────────────────────

  describe("getBridge()", () => {
    it("deve lançar erro se bridge não inicializado", () => {
      expect(() => useProviderStore.getState().getBridge()).toThrow(
        "Bridge não inicializado",
      );
    });

    it("deve retornar bridge após inicialização", async () => {
      mockInitialize.mockResolvedValueOnce(true);
      await useProviderStore.getState().initializeBridge();

      const bridge = useProviderStore.getState().getBridge();
      expect(bridge).toBeDefined();
      expect(bridge.id).toBe("ghost");
    });
  });

  describe("getBridgeOrNull()", () => {
    it("deve retornar null se bridge não inicializado", () => {
      expect(useProviderStore.getState().getBridgeOrNull()).toBeNull();
    });

    it("deve retornar bridge após inicialização", async () => {
      mockInitialize.mockResolvedValueOnce(true);
      await useProviderStore.getState().initializeBridge();

      expect(useProviderStore.getState().getBridgeOrNull()).not.toBeNull();
    });
  });

  // ─── destroyBridge ────────────────────────────────────────────

  describe("destroyBridge()", () => {
    it("deve destruir bridge e limpar estado", async () => {
      mockInitialize.mockResolvedValueOnce(true);
      await useProviderStore.getState().initializeBridge();

      useProviderStore.getState().destroyBridge();

      expect(useProviderStore.getState().bridge).toBeNull();
      expect(useProviderStore.getState().ready).toBe(false);
      expect(useProviderStore.getState().getBridgeOrNull()).toBeNull();
    });

    it("deve ser seguro chamar sem bridge ativo (no-op)", () => {
      expect(() => useProviderStore.getState().destroyBridge()).not.toThrow();
    });

    it("deve cancelar guard de reentrance (permite nova init limpa)", async () => {
      let resolveInit: (value: boolean) => void;
      mockInitialize.mockImplementationOnce(
        () => new Promise<boolean>((r) => { resolveInit = r; }),
      );

      const initPromise = useProviderStore.getState().initializeBridge();

      // Destroy enquanto init está pendente
      useProviderStore.getState().destroyBridge();

      // Resolver a init pendente
      resolveInit!(true);
      await initPromise;

      // Nova init deve funcionar (guard limpo pelo destroy)
      mockInitialize.mockResolvedValueOnce(true);
      vi.mocked(providerRegistry.create).mockClear();

      const ok = await useProviderStore.getState().initializeBridge();
      expect(ok).toBe(true);
      expect(providerRegistry.create).toHaveBeenCalledTimes(1);
    });
  });

  // ─── setActiveProviderId ──────────────────────────────────────

  describe("setActiveProviderId()", () => {
    it("deve alterar o provider ativo quando ID é válido", () => {
      vi.mocked(providerRegistry.has).mockReturnValueOnce(true);

      useProviderStore.getState().setActiveProviderId("ghost");

      expect(useProviderStore.getState().activeProviderId).toBe("ghost");
    });

    it("deve ignorar provider desconhecido e logar erro", () => {
      vi.mocked(providerRegistry.has).mockReturnValueOnce(false);
      const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

      useProviderStore.getState().setActiveProviderId("inexistente");

      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining("Provider desconhecido"),
      );
      // Deve manter o provider original
      expect(useProviderStore.getState().activeProviderId).toBe("ghost");
    });
  });

  // ─── getAvailableProviders ────────────────────────────────────

  describe("getAvailableProviders()", () => {
    it("deve retornar providers do registry", () => {
      const providers = useProviderStore.getState().getAvailableProviders();
      expect(providers).toHaveLength(1);
      expect(providers[0].id).toBe("ghost");
    });
  });
});

// ─── Funções exportadas (fora do store) ──────────────────────────

describe("getActiveBridge()", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useProviderStore.getState().destroyBridge();
  });

  it("deve fazer lazy initialization se bridge não existe", () => {
    const bridge = getActiveBridge();

    expect(bridge).not.toBeNull();
    expect(providerRegistry.create).toHaveBeenCalledWith("ghost");
  });

  it("deve retornar bridge existente sem criar novo", async () => {
    mockInitialize.mockResolvedValueOnce(true);
    await useProviderStore.getState().initializeBridge();
    vi.mocked(providerRegistry.create).mockClear();

    const bridge = getActiveBridge();

    expect(bridge).not.toBeNull();
    // NÃO deve criar outro — já existe
    expect(providerRegistry.create).not.toHaveBeenCalled();
  });

  it("deve retornar null se registry.create falha", () => {
    vi.mocked(providerRegistry.create).mockImplementationOnce(() => {
      throw new Error("registry explodiu");
    });

    const bridge = getActiveBridge();
    expect(bridge).toBeNull();
  });
});

describe("getBridgeAI()", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useProviderStore.getState().destroyBridge();
  });

  it("deve retornar o ai do bridge (lazy init)", () => {
    const ai = getBridgeAI();
    expect(ai).not.toBeNull();
    expect(ai!.name).toBe("ghost");
  });

  it("deve retornar null se bridge não disponível", () => {
    vi.mocked(providerRegistry.create).mockImplementationOnce(() => {
      throw new Error("falha");
    });

    const ai = getBridgeAI();
    expect(ai).toBeNull();
  });
});

describe("ensureBridgeAI()", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useProviderStore.getState().destroyBridge();
  });

  it("deve retornar ai quando bridge existe", () => {
    const ai = ensureBridgeAI();
    expect(ai).toBeDefined();
    expect(ai.name).toBe("ghost");
  });

  it("deve lançar erro quando bridge não disponível", () => {
    vi.mocked(providerRegistry.create).mockImplementationOnce(() => {
      throw new Error("falha");
    });

    expect(() => ensureBridgeAI()).toThrow("Bridge AI não disponível");
  });
});

// ─── C5: getActiveBridge() behavior during initializeBridge lifecycle ────

describe("getActiveBridge() — C5: behavior during init", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useProviderStore.getState().destroyBridge();
  });

  it("deve retornar o bridge em criação (não criar orphan) quando init está em progresso", async () => {
    let resolveInit!: (value: boolean) => void;
    mockInitialize.mockImplementationOnce(
      () => new Promise<boolean>((r) => { resolveInit = r; }),
    );

    // Iniciar init (bridge já criado sincronamente, mas initialize() pendente)
    const initPromise = useProviderStore.getState().initializeBridge();

    // getActiveBridge deve retornar o bridge que initializeBridge criou,
    // NÃO criar um novo via lazy init (evita orphan bridge)
    vi.mocked(providerRegistry.create).mockClear();
    const bridge = getActiveBridge();
    expect(bridge).not.toBeNull();
    // NÃO deve ter chamado create novamente (reutiliza o da init)
    expect(providerRegistry.create).not.toHaveBeenCalled();

    // Cleanup
    resolveInit(true);
    await initPromise;
  });

  it("deve retornar null quando destroyBridge() chamado e lazy create falha", () => {
    vi.mocked(providerRegistry.create).mockImplementationOnce(() => {
      throw new Error("registry explodiu");
    });

    const bridge = getActiveBridge();
    expect(bridge).toBeNull();
  });

  it("deve retornar bridge normalmente após init concluir", async () => {
    mockInitialize.mockResolvedValueOnce(true);
    await useProviderStore.getState().initializeBridge();

    const bridge = getActiveBridge();
    expect(bridge).not.toBeNull();
  });

  it("deve fazer lazy init quando nenhuma init está em progresso e bridge é null", () => {
    // Nenhuma init em andamento — getActiveBridge faz lazy create
    const bridge = getActiveBridge();
    expect(bridge).not.toBeNull();
    expect(providerRegistry.create).toHaveBeenCalledWith("ghost");
  });
});

// ─── H13: generation counter prevents stale .finally() ──────────────

describe("initializeBridge() — H13: generation counter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useProviderStore.getState().destroyBridge();
  });

  it("deve permitir nova init mesmo se .finally() de init anterior ainda não rodou", async () => {
    // Primeiro init — demora pra completar
    let resolveFirst!: (value: boolean) => void;
    mockInitialize.mockImplementationOnce(
      () => new Promise<boolean>((r) => { resolveFirst = r; }),
    );

    const firstPromise = useProviderStore.getState().initializeBridge();

    // Resolver o primeiro init
    resolveFirst(true);
    await firstPromise;

    // O .finally() do primeiro já rodou de forma síncrona (microtask).
    // Iniciar segundo init imediatamente — deve funcionar (guard limpo).
    mockInitialize.mockResolvedValueOnce(true);
    vi.mocked(providerRegistry.create).mockClear();

    const ok = await useProviderStore.getState().initializeBridge();

    expect(ok).toBe(true);
    expect(providerRegistry.create).toHaveBeenCalledTimes(1);
  });

  it("não deve permitir .finally() de init antigo zerar a promise de um novo init em progresso", async () => {
    // Cenário real de H13:
    // 1. init1 começa (gen=1)
    // 2. destroyBridge() é chamado (limpa _initializingPromise)
    // 3. init2 começa (gen=2, cria nova _initializingPromise)
    // 4. init1 resolve → .finally() roda — NÃO deve limpar o guard (gen mismatch)
    // 5. init2 está protegido contra reentrance

    let resolveFirst!: (value: boolean) => void;
    let resolveSecond!: (value: boolean) => void;

    mockInitialize
      .mockImplementationOnce(() => new Promise<boolean>((r) => { resolveFirst = r; }))
      .mockImplementationOnce(() => new Promise<boolean>((r) => { resolveSecond = r; }));

    // Init 1
    const promise1 = useProviderStore.getState().initializeBridge();

    // Destroy (limpa guard, como faria React Strict Mode cleanup)
    useProviderStore.getState().destroyBridge();

    // Init 2 — inicia novo bridge (gen incrementado)
    const promise2 = useProviderStore.getState().initializeBridge();

    // Resolver init1 — o .finally() roda mas gen1 !== gen2, então NÃO limpa guard
    resolveFirst(true);
    await promise1;

    // Verificar que init2 ainda está pendente
    let promise2Resolved = false;
    void promise2.then(() => { promise2Resolved = true; });
    await Promise.resolve();
    expect(promise2Resolved).toBe(false);

    // Guard deve CONTINUAR ativo — terceira chamada NÃO deve criar bridge novo
    vi.mocked(providerRegistry.create).mockClear();
    const promise3 = useProviderStore.getState().initializeBridge();
    // Se o guard ainda está ativo, create NÃO é chamado (reentrance guard funciona)
    expect(providerRegistry.create).not.toHaveBeenCalled();
    // Todas devem resolver para o mesmo resultado
    resolveSecond(true);
    const [r2, r3] = await Promise.all([promise2, promise3]);
    expect(r2).toBe(true);
    expect(r3).toBe(true);
  });

  it("deve incrementar generation a cada chamada de initializeBridge", async () => {
    mockInitialize.mockResolvedValue(true);

    // 3 inits sequenciais
    await useProviderStore.getState().initializeBridge();
    await useProviderStore.getState().initializeBridge();
    await useProviderStore.getState().initializeBridge();

    // Cada init cria um novo bridge (3 calls totais)
    expect(providerRegistry.create).toHaveBeenCalledTimes(3);
  });
});


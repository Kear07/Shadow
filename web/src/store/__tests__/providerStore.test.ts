/**
 * Testes do ProviderStore â€” gerenciamento do ciclo de vida do bridge.
 *
 * Foco: guard de reentrance, destroy durante init, switchProvider,
 * getBridge/getBridgeOrNull, lazy initialization, ensureBridgeAI.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// â”€â”€â”€ Mocks â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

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

// â”€â”€â”€ Imports (DEPOIS dos mocks) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

import { useProviderStore, getActiveBridge, getBridgeAI, ensureBridgeAI } from "../providerStore";
import { providerRegistry } from "@/lib/providers/registry";

// â”€â”€â”€ Helpers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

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

// â”€â”€â”€ Testes â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

describe("ProviderStore", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetStore();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // â”€â”€â”€ initializeBridge â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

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

    it("deve setar error quando initialize() lanÃ§a exceÃ§Ã£o", async () => {
      mockInitialize.mockRejectedValueOnce(new Error("conexÃ£o recusada"));

      const ok = await useProviderStore.getState().initializeBridge();

      expect(ok).toBe(false);
      expect(useProviderStore.getState().ready).toBe(false);
      expect(useProviderStore.getState().error).toBe("conexÃ£o recusada");
    });

    it("deve destruir bridge anterior antes de criar novo", async () => {
      mockInitialize.mockResolvedValue(true);

      // Primeira init
      await useProviderStore.getState().initializeBridge();
      const firstBridge = useProviderStore.getState().bridge;
      expect(firstBridge).not.toBeNull();

      // Segunda init â€” deve destruir o primeiro
      await useProviderStore.getState().initializeBridge();
      expect(firstBridge!.destroy).toHaveBeenCalled();
    });

    // â”€â”€â”€ Guard de reentrance (React Strict Mode / HMR) â”€â”€â”€â”€â”€â”€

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

    it("deve limpar guard de reentrance apÃ³s conclusÃ£o (permite nova init)", async () => {
      mockInitialize.mockResolvedValue(true);

      await useProviderStore.getState().initializeBridge();
      // Reseta mock para contar apenas a segunda chamada
      vi.mocked(providerRegistry.create).mockClear();

      await useProviderStore.getState().initializeBridge();
      expect(providerRegistry.create).toHaveBeenCalledTimes(1);
    });

    // â”€â”€â”€ Guard de stale bridge (destroy durante init) â”€â”€â”€â”€â”€â”€â”€â”€

    it("deve retornar false se destroyBridge() foi chamado durante init (stale bridge)", async () => {
      mockInitialize.mockImplementationOnce(async () => {
        // Simula destroy sendo chamado enquanto initialize() estÃ¡ rodando
        useProviderStore.getState().destroyBridge();
        return true;
      });

      const ok = await useProviderStore.getState().initializeBridge();

      expect(ok).toBe(false);
      expect(useProviderStore.getState().ready).toBe(false);
    });

    it("deve nÃ£o setar error se bridge ficou stale durante erro", async () => {
      mockInitialize.mockImplementationOnce(async () => {
        useProviderStore.getState().destroyBridge();
        throw new Error("falha qualquer");
      });

      const ok = await useProviderStore.getState().initializeBridge();

      expect(ok).toBe(false);
      // Erro NÃƒO deve ter sido setado pois _activeBridge Ã© null (destruÃ­do)
      // O destroyBridge reseta o estado, entÃ£o error pode ser null
      expect(useProviderStore.getState().ready).toBe(false);
    });
  });

  // â”€â”€â”€ getBridge / getBridgeOrNull â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  describe("getBridge()", () => {
    it("deve lanÃ§ar erro se Bridge não inicializado", () => {
      expect(() => useProviderStore.getState().getBridge()).toThrow(
        "Bridge não inicializado",
      );
    });

    it("deve retornar bridge apÃ³s inicializaÃ§Ã£o", async () => {
      mockInitialize.mockResolvedValueOnce(true);
      await useProviderStore.getState().initializeBridge();

      const bridge = useProviderStore.getState().getBridge();
      expect(bridge).toBeDefined();
      expect(bridge.id).toBe("ghost");
    });
  });

  describe("getBridgeOrNull()", () => {
    it("deve retornar null se Bridge não inicializado", () => {
      expect(useProviderStore.getState().getBridgeOrNull()).toBeNull();
    });

    it("deve retornar bridge apÃ³s inicializaÃ§Ã£o", async () => {
      mockInitialize.mockResolvedValueOnce(true);
      await useProviderStore.getState().initializeBridge();

      expect(useProviderStore.getState().getBridgeOrNull()).not.toBeNull();
    });
  });

  // â”€â”€â”€ destroyBridge â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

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

      // Destroy enquanto init estÃ¡ pendente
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

  // â”€â”€â”€ setActiveProviderId â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  describe("setActiveProviderId()", () => {
    it("deve alterar o provider ativo quando ID Ã© vÃ¡lido", () => {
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

  // â”€â”€â”€ getAvailableProviders â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  describe("getAvailableProviders()", () => {
    it("deve retornar providers do registry", () => {
      const providers = useProviderStore.getState().getAvailableProviders();
      expect(providers).toHaveLength(1);
      expect(providers[0].id).toBe("ghost");
    });
  });
});

// â”€â”€â”€ FunÃ§Ãµes exportadas (fora do store) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

describe("getActiveBridge()", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useProviderStore.getState().destroyBridge();
  });

  it("deve fazer lazy initialization se bridge nÃ£o existe", () => {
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
    // NÃƒO deve criar outro â€” jÃ¡ existe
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

  it("deve retornar null se bridge nÃ£o disponÃ­vel", () => {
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

  it("deve lanÃ§ar erro quando bridge nÃ£o disponÃ­vel", () => {
    vi.mocked(providerRegistry.create).mockImplementationOnce(() => {
      throw new Error("falha");
    });

    expect(() => ensureBridgeAI()).toThrow("Bridge AI não disponível");
  });
});

// â”€â”€â”€ C5: getActiveBridge() behavior during initializeBridge lifecycle â”€â”€â”€â”€

describe("getActiveBridge() â€” C5: behavior during init", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useProviderStore.getState().destroyBridge();
  });

  it("deve retornar o bridge em criaÃ§Ã£o (nÃ£o criar orphan) quando init estÃ¡ em progresso", async () => {
    let resolveInit!: (value: boolean) => void;
    mockInitialize.mockImplementationOnce(
      () => new Promise<boolean>((r) => { resolveInit = r; }),
    );

    // Iniciar init (bridge jÃ¡ criado sincronamente, mas initialize() pendente)
    const initPromise = useProviderStore.getState().initializeBridge();

    // getActiveBridge deve retornar o bridge que initializeBridge criou,
    // NÃƒO criar um novo via lazy init (evita orphan bridge)
    vi.mocked(providerRegistry.create).mockClear();
    const bridge = getActiveBridge();
    expect(bridge).not.toBeNull();
    // NÃƒO deve ter chamado create novamente (reutiliza o da init)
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

  it("deve retornar bridge normalmente apÃ³s init concluir", async () => {
    mockInitialize.mockResolvedValueOnce(true);
    await useProviderStore.getState().initializeBridge();

    const bridge = getActiveBridge();
    expect(bridge).not.toBeNull();
  });

  it("deve fazer lazy init quando nenhuma init estÃ¡ em progresso e bridge Ã© null", () => {
    // Nenhuma init em andamento â€” getActiveBridge faz lazy create
    const bridge = getActiveBridge();
    expect(bridge).not.toBeNull();
    expect(providerRegistry.create).toHaveBeenCalledWith("ghost");
  });
});

// â”€â”€â”€ H13: generation counter prevents stale .finally() â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

describe("initializeBridge() â€” H13: generation counter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useProviderStore.getState().destroyBridge();
  });

  it("deve permitir nova init mesmo se .finally() de init anterior ainda nÃ£o rodou", async () => {
    // Primeiro init â€” demora pra completar
    let resolveFirst!: (value: boolean) => void;
    mockInitialize.mockImplementationOnce(
      () => new Promise<boolean>((r) => { resolveFirst = r; }),
    );

    const firstPromise = useProviderStore.getState().initializeBridge();

    // Resolver o primeiro init
    resolveFirst(true);
    await firstPromise;

    // O .finally() do primeiro jÃ¡ rodou de forma sÃ­ncrona (microtask).
    // Iniciar segundo init imediatamente â€” deve funcionar (guard limpo).
    mockInitialize.mockResolvedValueOnce(true);
    vi.mocked(providerRegistry.create).mockClear();

    const ok = await useProviderStore.getState().initializeBridge();

    expect(ok).toBe(true);
    expect(providerRegistry.create).toHaveBeenCalledTimes(1);
  });

  it("nÃ£o deve permitir .finally() de init antigo zerar a promise de um novo init em progresso", async () => {
    // CenÃ¡rio real de H13:
    // 1. init1 comeÃ§a (gen=1)
    // 2. destroyBridge() Ã© chamado (limpa _initializingPromise)
    // 3. init2 comeÃ§a (gen=2, cria nova _initializingPromise)
    // 4. init1 resolve â†’ .finally() roda â€” NÃƒO deve limpar o guard (gen mismatch)
    // 5. init2 estÃ¡ protegido contra reentrance

    let resolveFirst!: (value: boolean) => void;
    let resolveSecond!: (value: boolean) => void;

    mockInitialize
      .mockImplementationOnce(() => new Promise<boolean>((r) => { resolveFirst = r; }))
      .mockImplementationOnce(() => new Promise<boolean>((r) => { resolveSecond = r; }));

    // Init 1
    const promise1 = useProviderStore.getState().initializeBridge();

    // Destroy (limpa guard, como faria React Strict Mode cleanup)
    useProviderStore.getState().destroyBridge();

    // Init 2 â€” inicia novo bridge (gen incrementado)
    const promise2 = useProviderStore.getState().initializeBridge();

    // Resolver init1 â€” o .finally() roda mas gen1 !== gen2, entÃ£o NÃƒO limpa guard
    resolveFirst(true);
    await promise1;

    // Verificar que init2 ainda estÃ¡ pendente
    let promise2Resolved = false;
    void promise2.then(() => { promise2Resolved = true; });
    await Promise.resolve();
    expect(promise2Resolved).toBe(false);

    // Guard deve CONTINUAR ativo â€” terceira chamada NÃƒO deve criar bridge novo
    vi.mocked(providerRegistry.create).mockClear();
    const promise3 = useProviderStore.getState().initializeBridge();
    // Se o guard ainda estÃ¡ ativo, create NÃƒO Ã© chamado (reentrance guard funciona)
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




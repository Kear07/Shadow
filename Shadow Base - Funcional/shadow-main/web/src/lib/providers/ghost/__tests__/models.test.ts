/**
 * Testes do WolfModelRegistry — modelos dinâmicos + filtragem por auth.
 */

import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { WolfModelRegistry, convertProvidersToModels, findDefaultModel } from '../models';

// ─── Mock backend responses ────────────────────────────────────────

/** Shape matching GET /config/providers response. */
interface MockProviderModel {
  name: string;
  status: string;
  variants: Record<string, unknown>;
  limit?: { context: number; output: number };
}
interface MockProvidersResponse {
  providers: Array<{ id: string; models: Record<string, MockProviderModel> }>;
}

/** Simulates GET /config/providers response with both providers. */
const MOCK_PROVIDERS_RESPONSE: MockProvidersResponse = {
  providers: [
    {
      id: 'github-copilot',
      models: {
        'claude-opus-4.6': {
          name: 'Claude Opus 4.6',
          status: 'active',
          variants: { low: true, medium: true, high: true },
          limit: { context: 200000, output: 16384 },
        },
        'claude-sonnet-4.6': {
          name: 'Claude Sonnet 4.6',
          status: 'active',
          variants: { low: true, medium: true, high: true },
          limit: { context: 200000, output: 16384 },
        },
        'gpt-5.2': {
          name: 'GPT-5.2',
          status: 'active',
          variants: {},
          limit: { context: 128000, output: 16384 },
        },
      },
    },
    {
      id: 'anthropic',
      models: {
        'claude-sonnet-4-5': {
          name: 'Claude Sonnet 4.5 (LLMaaS)',
          status: 'active',
          variants: { low: true, medium: true, high: true },
          limit: { context: 200000, output: 16384 },
        },
        'claude-haiku-4-5': {
          name: 'Claude Haiku 4.5 (LLMaaS)',
          status: 'active',
          variants: {},
          limit: { context: 200000, output: 8192 },
        },
      },
    },
  ],
};

const MOCK_AUTH_BOTH = {
  'github-copilot': { type: 'oauth', authenticated: true },
  'anthropic': { type: 'api-key', authenticated: true },
};

const MOCK_AUTH_COPILOT_ONLY = {
  'github-copilot': { type: 'oauth', authenticated: true },
  'anthropic': { type: 'api-key', authenticated: false },
};

const MOCK_AUTH_ANTHROPIC_ONLY = {
  'github-copilot': { type: 'oauth', authenticated: false },
  'anthropic': { type: 'api-key', authenticated: true },
};

/** Helper: creates a mock fetch that handles both /config/providers and /provider/auth */
function mockFetch(
  providersData: unknown = MOCK_PROVIDERS_RESPONSE,
  authData: unknown = MOCK_AUTH_BOTH,
) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : (input as Request).url;
    if (url.includes('/config/providers')) {
      return new Response(JSON.stringify(providersData), { status: 200 });
    }
    if (url.includes('/provider/auth')) {
      return new Response(JSON.stringify(authData), { status: 200 });
    }
    return new Response('', { status: 404 });
  });
}

// ─── convertProvidersToModels (pure function) ──────────────────────

describe('convertProvidersToModels()', () => {
  it('deve converter providers response em ModelInfo[]', () => {
    const models = convertProvidersToModels(MOCK_PROVIDERS_RESPONSE);

    expect(models.length).toBe(5);
    // Copilot first due to priority
    expect(models[0].id).toBe('github-copilot/claude-opus-4.6');
  });

  it('deve marcar anthropic opus como default quando disponível', () => {
    // Add anthropic opus to mock
    const dataWithOpus = {
      providers: [
        ...MOCK_PROVIDERS_RESPONSE.providers,
        {
          id: 'anthropic',
          models: {
            'claude-opus-4-5': {
              name: 'Claude Opus 4.5',
              status: 'active',
              variants: { low: true, medium: true, high: true },
              limit: { context: 200000, output: 16384 },
            },
          },
        },
      ].filter((p, i, arr) => arr.findIndex((x) => x.id === p.id) === i ? false : true)
        .concat([{
          id: 'anthropic',
          models: {
            'claude-opus-4-5': {
              name: 'Claude Opus 4.5',
              status: 'active',
              variants: { low: true, medium: true, high: true },
              limit: { context: 200000, output: 16384 },
            },
            'claude-sonnet-4-5': {
              name: 'Claude Sonnet 4.5',
              status: 'active',
              variants: { low: true, medium: true, high: true },
              limit: { context: 200000, output: 16384 },
            },
          },
        }]),
    };
    const models = convertProvidersToModels(dataWithOpus);
    const defaults = models.filter((m) => m.isDefault);
    expect(defaults.length).toBe(1);
    expect(defaults[0].id).toContain('opus');
  });

  it('deve priorizar opus 4.6 sobre opus 4.5 (versão > provider)', () => {
    // Opus 4.6 wins even if it's on a lower-priority provider
    const dataWithBothOpus: MockProvidersResponse = {
      providers: [
        {
          id: 'github-copilot',
          models: {
            'claude-opus-4.6': {
              name: 'Claude Opus 4.6',
              status: 'active',
              variants: { low: true, medium: true, high: true },
            },
          },
        },
        {
          id: 'anthropic',
          models: {
            'claude-opus-4-5': {
              name: 'Claude Opus 4.5',
              status: 'active',
              variants: { low: true, medium: true, high: true },
            },
          },
        },
      ],
    };
    const models = convertProvidersToModels(dataWithBothOpus);
    const defaults = models.filter((m) => m.isDefault);
    expect(defaults.length).toBe(1);
    expect(defaults[0].id).toBe('github-copilot/claude-opus-4.6');
  });

  it('deve priorizar copilot quando ambos têm opus 4.6', () => {
    const data: MockProvidersResponse = {
      providers: [
        {
          id: 'github-copilot',
          models: {
            'claude-opus-4.6': {
              name: 'Claude Opus 4.6',
              status: 'active',
              variants: { low: true, medium: true, high: true },
            },
          },
        },
        {
          id: 'anthropic',
          models: {
            'claude-opus-4-6': {
              name: 'Claude Opus 4.6 (LLMaaS)',
              status: 'active',
              variants: {},
            },
          },
        },
      ],
    };
    const models = convertProvidersToModels(data);
    const defaults = models.filter((m) => m.isDefault);
    expect(defaults.length).toBe(1);
    // copilot has higher provider priority
    expect(defaults[0].id).toBe('github-copilot/claude-opus-4.6');
  });

  it('deve detectar thinking de variants com low/medium/high', () => {
    const models = convertProvidersToModels(MOCK_PROVIDERS_RESPONSE);
    const sonnet = models.find((m) => m.id === 'anthropic/claude-sonnet-4-5');
    const gpt = models.find((m) => m.id === 'github-copilot/gpt-5.2');
    expect(sonnet?.supportsThinking).toBe(true);
    expect(gpt?.supportsThinking).toBe(false);
  });

  it('deve marcar primeiro modelo como default quando nenhum suporta thinking', () => {
    const data = {
      providers: [{
        id: 'test',
        models: {
          'model-a': { name: 'A', status: 'active', variants: {} },
          'model-b': { name: 'B', status: 'active', variants: {} },
        },
      }],
    };
    const models = convertProvidersToModels(data);
    expect(models.some((m) => m.isDefault)).toBe(true);
  });

  it('deve retornar lista vazia quando não há providers', () => {
    const models = convertProvidersToModels({ providers: [] });
    expect(models).toEqual([]);
  });
});

// ─── WolfModelRegistry ─────────────────────────────────────────────

// ─── findDefaultModel (regex matching) ─────────────────────────────

describe('findDefaultModel()', () => {
  it('deve encontrar opus com qualquer versão: opus-4, opus-4.5, opus-4-5, opus-4.6', () => {
    const versions = ['opus-4', 'opus-4.5', 'opus-4-5', 'opus-4.6', 'claude-opus-4-5'];
    for (const v of versions) {
      const models = [
        { id: `anthropic/${v}`, displayName: v, description: '', supportsThinking: true },
        { id: 'anthropic/claude-sonnet-4', displayName: 'Sonnet', description: '', supportsThinking: true },
      ];
      const result = findDefaultModel(models);
      expect(result?.id).toBe(`anthropic/${v}`);
    }
  });

  it('deve priorizar opus 4.6 sobre opus 4.5 independente do provider', () => {
    const models = [
      { id: 'github-copilot/claude-opus-4.6', displayName: 'Opus 4.6', description: '', supportsThinking: true },
      { id: 'anthropic/claude-opus-4-5', displayName: 'Opus 4.5', description: '', supportsThinking: true },
    ];
    // 4.6 pattern matches first, then anthropic wins within that pattern — but copilot has 4.6
    expect(findDefaultModel(models)?.id).toBe('github-copilot/claude-opus-4.6');
  });

  it('deve priorizar copilot quando ambos têm opus 4.6', () => {
    const models = [
      { id: 'github-copilot/claude-opus-4.6', displayName: 'Opus 4.6', description: '', supportsThinking: true },
      { id: 'anthropic/claude-opus-4-6', displayName: 'Opus 4.6', description: '', supportsThinking: true },
    ];
    expect(findDefaultModel(models)?.id).toBe('github-copilot/claude-opus-4.6');
  });

  it('deve cair em sonnet quando não há opus', () => {
    const models = [
      { id: 'anthropic/claude-sonnet-4-5', displayName: 'Sonnet', description: '', supportsThinking: true },
      { id: 'github-copilot/gpt-5.2', displayName: 'GPT', description: '', supportsThinking: false },
    ];
    expect(findDefaultModel(models)?.id).toBe('anthropic/claude-sonnet-4-5');
  });

  it('deve cair em thinking model quando não há opus nem sonnet', () => {
    const models = [
      { id: 'openai/gpt-5', displayName: 'GPT-5', description: '', supportsThinking: false },
      { id: 'openai/o3-mini', displayName: 'o3-mini', description: '', supportsThinking: true },
    ];
    expect(findDefaultModel(models)?.id).toBe('openai/o3-mini');
  });

  it('deve retornar primeiro modelo quando nenhum match', () => {
    const models = [
      { id: 'test/model-a', displayName: 'A', description: '', supportsThinking: false },
      { id: 'test/model-b', displayName: 'B', description: '', supportsThinking: false },
    ];
    expect(findDefaultModel(models)?.id).toBe('test/model-a');
  });

  it('deve retornar undefined para lista vazia', () => {
    expect(findDefaultModel([])).toBeUndefined();
  });

  it('deve priorizar sonnet 4.6 sobre sonnet 4.5', () => {
    const models = [
      { id: 'openai/gpt-5', displayName: 'GPT-5', description: '', supportsThinking: false },
      { id: 'github-copilot/claude-sonnet-4.6', displayName: 'Sonnet 4.6', description: '', supportsThinking: true },
      { id: 'anthropic/claude-sonnet-4-5', displayName: 'Sonnet 4.5', description: '', supportsThinking: true },
    ];
    // sonnet 4.6 pattern matches first
    expect(findDefaultModel(models)?.id).toBe('github-copilot/claude-sonnet-4.6');
  });

  it('deve priorizar copilot quando ambos têm sonnet 4.6', () => {
    const models = [
      { id: 'openai/gpt-5', displayName: 'GPT-5', description: '', supportsThinking: false },
      { id: 'github-copilot/claude-sonnet-4.6', displayName: 'Sonnet 4.6', description: '', supportsThinking: true },
      { id: 'anthropic/claude-sonnet-4-6', displayName: 'Sonnet 4.6', description: '', supportsThinking: true },
    ];
    // same version → copilot wins by provider priority
    expect(findDefaultModel(models)?.id).toBe('github-copilot/claude-sonnet-4.6');
  });
});

// ─── WolfModelRegistry ─────────────────────────────────────────────

describe('WolfModelRegistry', () => {
  let registry: WolfModelRegistry;

  beforeEach(() => {
    registry = new WolfModelRegistry();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ─── Sem fetch (lista vazia) ────────────────────────────────────

  describe('sem fetch (sem modelos)', () => {
    it('deve retornar lista vazia quando backend não foi contactado', () => {
      const models = registry.getAll();
      expect(models.length).toBe(0);
    });

    it('getDefault() deve retornar undefined quando não há modelos', () => {
      const def = registry.getDefault();
      expect(def).toBeUndefined();
    });

    it('getById() deve retornar undefined para qualquer ID', () => {
      expect(registry.getById('github-copilot/claude-opus-4.6')).toBeUndefined();
    });
  });

  // ─── Dynamic fetch ───────────────────────────────────────────

  describe('após refreshModels() com backend', () => {
    it('deve usar modelos dinâmicos após fetch bem-sucedido', async () => {
      mockFetch();
      await registry.refreshModels();

      const models = registry.getAll();
      expect(models.length).toBe(5);

      const ids = models.map((m) => m.id);
      expect(ids).toContain('github-copilot/claude-opus-4.6');
      expect(ids).toContain('anthropic/claude-sonnet-4-5');
    });

    it('deve manter lista vazia quando fetch do /config/providers falha', async () => {
      vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
      await registry.refreshModels();

      const models = registry.getAll();
      expect(models.length).toBe(0); // sem fallback estático
    });

    it('deve manter lista vazia quando /config/providers retorna 500', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response('error', { status: 500 }),
      );
      await registry.refreshModels();

      const models = registry.getAll();
      expect(models.length).toBe(0); // sem fallback estático
    });

    it('getById() deve encontrar modelos dinâmicos de qualquer provider', async () => {
      mockFetch();
      await registry.refreshModels();

      const anthropic = registry.getById('anthropic/claude-sonnet-4-5');
      expect(anthropic).toBeDefined();
      expect(anthropic!.displayName).toBe('Claude Sonnet 4.5 (LLMaaS)');

      const copilot = registry.getById('github-copilot/gpt-5.2');
      expect(copilot).toBeDefined();
    });
  });

  // ─── Auth filtering (com modelos dinâmicos) ──────────────────

  describe('getAll() com auth + modelos dinâmicos', () => {
    beforeEach(async () => {
      mockFetch(MOCK_PROVIDERS_RESPONSE, MOCK_AUTH_COPILOT_ONLY);
      await registry.refreshAuth();
    });

    it('deve filtrar apenas modelos do provider autenticado (copilot)', () => {
      const models = registry.getAll();
      expect(models.length).toBeGreaterThan(0);
      for (const m of models) {
        expect(m.id).toMatch(/^github-copilot\//);
      }
    });
  });

  describe('getAll() com auth anthropic only', () => {
    beforeEach(async () => {
      mockFetch(MOCK_PROVIDERS_RESPONSE, MOCK_AUTH_ANTHROPIC_ONLY);
      await registry.refreshAuth();
    });

    it('deve filtrar apenas modelos anthropic', () => {
      const models = registry.getAll();
      expect(models.length).toBeGreaterThan(0);
      for (const m of models) {
        expect(m.id).toMatch(/^anthropic\//);
      }
    });
  });

  describe('getAll() com ambos providers autenticados', () => {
    beforeEach(async () => {
      mockFetch(MOCK_PROVIDERS_RESPONSE, MOCK_AUTH_BOTH);
      await registry.refreshAuth();
    });

    it('deve retornar modelos de ambos providers', () => {
      const models = registry.getAll();
      const providerIds = new Set(models.map((m) => m.id.split('/')[0]));
      expect(providerIds.has('github-copilot')).toBe(true);
      expect(providerIds.has('anthropic')).toBe(true);
    });
  });

  describe('getAll() com provider desconhecido', () => {
    it('deve retornar lista vazia quando provider não existe nos modelos', async () => {
      mockFetch(MOCK_PROVIDERS_RESPONSE, {
        openai: { type: 'api-key', authenticated: true },
      });
      await registry.refreshAuth();

      const models = registry.getAll();
      expect(models).toEqual([]);
    });
  });

  // ─── getDefault com auth filtering ─────────────────────────────

  describe('getDefault() com auth', () => {
    it('deve retornar default do copilot quando copilot está autenticado', async () => {
      mockFetch(MOCK_PROVIDERS_RESPONSE, MOCK_AUTH_COPILOT_ONLY);
      await registry.refreshAuth();

      const def = registry.getDefault();
      expect(def).toBeDefined();
      expect(def!.id).toMatch(/^github-copilot\//);
    });

    it('deve retornar primeiro modelo anthropic quando só anthropic está autenticado', async () => {
      mockFetch(MOCK_PROVIDERS_RESPONSE, MOCK_AUTH_ANTHROPIC_ONLY);
      await registry.refreshAuth();

      const def = registry.getDefault();
      expect(def).toBeDefined();
      expect(def!.id).toMatch(/^anthropic\//);
    });

    it('deve retornar undefined quando nenhum modelo disponível', async () => {
      mockFetch(MOCK_PROVIDERS_RESPONSE, {
        openai: { type: 'api-key', authenticated: true },
      });
      await registry.refreshAuth();

      const def = registry.getDefault();
      expect(def).toBeUndefined();
    });
  });

  // ─── getById (busca em TODOS, não filtra por auth) ──────────

  describe('getById() ignora auth filter', () => {
    it('deve encontrar modelo anthropic mesmo quando só copilot autenticado', async () => {
      mockFetch(MOCK_PROVIDERS_RESPONSE, MOCK_AUTH_COPILOT_ONLY);
      await registry.refreshAuth();

      const model = registry.getById('anthropic/claude-sonnet-4-5');
      expect(model).toBeDefined();
      expect(model!.displayName).toContain('Sonnet');
    });
  });

  // ─── getModelListForPrompt ─────────────────────────────────────

  describe('getModelListForPrompt()', () => {
    it('deve listar apenas modelos do provider autenticado no prompt', async () => {
      mockFetch(MOCK_PROVIDERS_RESPONSE, MOCK_AUTH_ANTHROPIC_ONLY);
      await registry.refreshAuth();

      const prompt = registry.getModelListForPrompt();
      expect(prompt).toContain('anthropic/');
      expect(prompt).not.toContain('github-copilot/');
    });
  });

  // ─── refreshAuth (integração com fetch) ─────────────────────────

  describe('refreshAuth()', () => {
    it('deve buscar modelos e auth em paralelo', async () => {
      const fetchSpy = mockFetch();
      await registry.refreshAuth();

      // Should have called both endpoints
      const urls = fetchSpy.mock.calls.map((call) => {
        const input = call[0];
        return typeof input === 'string' ? input : (input as Request).url;
      });
      expect(urls.some((u) => u.includes('/config/providers'))).toBe(true);
      expect(urls.some((u) => u.includes('/provider/auth'))).toBe(true);
    });

    it('deve retornar IDs dos providers autenticados', async () => {
      mockFetch(MOCK_PROVIDERS_RESPONSE, MOCK_AUTH_BOTH);
      const ids = await registry.refreshAuth();
      expect(ids).toContain('github-copilot');
      expect(ids).toContain('anthropic');
    });

    it('deve retornar [] e não crashar quando fetch falha', async () => {
      vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network'));

      const ids = await registry.refreshAuth();
      expect(ids).toEqual([]);

      // Sem fallback: lista vazia quando fetch falha
      const models = registry.getAll();
      expect(models.length).toBe(0);
    });

    it('deve retornar [] quando auth response não é 200', async () => {
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
        const url = typeof input === 'string' ? input : (input as Request).url;
        if (url.includes('/config/providers')) {
          return new Response(JSON.stringify(MOCK_PROVIDERS_RESPONSE), { status: 200 });
        }
        return new Response('', { status: 500 });
      });

      const ids = await registry.refreshAuth();
      expect(ids).toEqual([]);
    });
  });
});

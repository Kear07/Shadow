/**
 * Testes do WolfModelRegistry â€” modelos dinÃ¢micos + filtragem por auth.
 */

import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { WolfModelRegistry, convertProvidersToModels, findDefaultModel } from '../models';

// â”€â”€â”€ Mock backend responses â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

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

// â”€â”€â”€ convertProvidersToModels (pure function) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

describe('convertProvidersToModels()', () => {
  it('deve converter providers response em ModelInfo[]', () => {
    const models = convertProvidersToModels(MOCK_PROVIDERS_RESPONSE);

    expect(models.length).toBe(5);
    // Copilot first due to priority
    expect(models[0].id).toBe('github-copilot/claude-opus-4.6');
  });

  it('deve marcar anthropic opus como default quando disponÃ­vel', () => {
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

  it('deve priorizar opus 4.6 sobre opus 4.5 (versÃ£o > provider)', () => {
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

  it('deve priorizar copilot quando ambos tÃªm opus 4.6', () => {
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

  it('deve retornar lista vazia quando nÃ£o hÃ¡ providers', () => {
    const models = convertProvidersToModels({ providers: [] });
    expect(models).toEqual([]);
  });
});

// â”€â”€â”€ WolfModelRegistry â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

// â”€â”€â”€ findDefaultModel (regex matching) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

describe('findDefaultModel()', () => {
  it('deve encontrar opus com qualquer versÃ£o: opus-4, opus-4.5, opus-4-5, opus-4.6', () => {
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
    // 4.6 pattern matches first, then anthropic wins within that pattern â€” but copilot has 4.6
    expect(findDefaultModel(models)?.id).toBe('github-copilot/claude-opus-4.6');
  });

  it('deve priorizar copilot quando ambos tÃªm opus 4.6', () => {
    const models = [
      { id: 'github-copilot/claude-opus-4.6', displayName: 'Opus 4.6', description: '', supportsThinking: true },
      { id: 'anthropic/claude-opus-4-6', displayName: 'Opus 4.6', description: '', supportsThinking: true },
    ];
    expect(findDefaultModel(models)?.id).toBe('github-copilot/claude-opus-4.6');
  });

  it('deve cair em sonnet quando nÃ£o hÃ¡ opus', () => {
    const models = [
      { id: 'anthropic/claude-sonnet-4-5', displayName: 'Sonnet', description: '', supportsThinking: true },
      { id: 'github-copilot/gpt-5.2', displayName: 'GPT', description: '', supportsThinking: false },
    ];
    expect(findDefaultModel(models)?.id).toBe('anthropic/claude-sonnet-4-5');
  });

  it('deve cair em thinking model quando nÃ£o hÃ¡ opus nem sonnet', () => {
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

  it('deve priorizar copilot quando ambos tÃªm sonnet 4.6', () => {
    const models = [
      { id: 'openai/gpt-5', displayName: 'GPT-5', description: '', supportsThinking: false },
      { id: 'github-copilot/claude-sonnet-4.6', displayName: 'Sonnet 4.6', description: '', supportsThinking: true },
      { id: 'anthropic/claude-sonnet-4-6', displayName: 'Sonnet 4.6', description: '', supportsThinking: true },
    ];
    // same version â†’ copilot wins by provider priority
    expect(findDefaultModel(models)?.id).toBe('github-copilot/claude-sonnet-4.6');
  });
});

// â”€â”€â”€ WolfModelRegistry â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

describe('WolfModelRegistry', () => {
  let registry: WolfModelRegistry;

  beforeEach(() => {
    registry = new WolfModelRegistry();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // â”€â”€â”€ Sem fetch (lista vazia) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  describe('sem fetch (sem modelos)', () => {
    it('deve retornar lista vazia quando backend nÃ£o foi contactado', () => {
      const models = registry.getAll();
      expect(models.length).toBe(0);
    });

    it('getDefault() deve retornar undefined quando nÃ£o hÃ¡ modelos', () => {
      const def = registry.getDefault();
      expect(def).toBeUndefined();
    });

    it('getById() deve retornar undefined para qualquer ID', () => {
      expect(registry.getById('github-copilot/claude-opus-4.6')).toBeUndefined();
    });
  });

  // â”€â”€â”€ Dynamic fetch â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  describe('apÃ³s refreshModels() com backend', () => {
    it('deve usar modelos dinÃ¢micos apÃ³s fetch bem-sucedido', async () => {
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
      expect(models.length).toBe(0); // sem fallback estÃ¡tico
    });

    it('deve manter lista vazia quando /config/providers retorna 500', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response('error', { status: 500 }),
      );
      await registry.refreshModels();

      const models = registry.getAll();
      expect(models.length).toBe(0); // sem fallback estÃ¡tico
    });

    it('getById() deve encontrar modelos dinÃ¢micos de qualquer provider', async () => {
      mockFetch();
      await registry.refreshModels();

      const anthropic = registry.getById('anthropic/claude-sonnet-4-5');
      expect(anthropic).toBeDefined();
      expect(anthropic!.displayName).toBe('Claude Sonnet 4.5 (LLMaaS)');

      const copilot = registry.getById('github-copilot/gpt-5.2');
      expect(copilot).toBeDefined();
    });
  });

  // â”€â”€â”€ Auth filtering (com modelos dinÃ¢micos) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  describe('getAll() com auth + modelos dinÃ¢micos', () => {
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
    it('deve retornar lista vazia quando provider nÃ£o existe nos modelos', async () => {
      mockFetch(MOCK_PROVIDERS_RESPONSE, {
        openai: { type: 'api-key', authenticated: true },
      });
      await registry.refreshAuth();

      const models = registry.getAll();
      expect(models).toEqual([]);
    });
  });

  // â”€â”€â”€ getDefault com auth filtering â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  describe('getDefault() com auth', () => {
    it('deve retornar default do copilot quando copilot estÃ¡ autenticado', async () => {
      mockFetch(MOCK_PROVIDERS_RESPONSE, MOCK_AUTH_COPILOT_ONLY);
      await registry.refreshAuth();

      const def = registry.getDefault();
      expect(def).toBeDefined();
      expect(def!.id).toMatch(/^github-copilot\//);
    });

    it('deve retornar primeiro modelo anthropic quando sÃ³ anthropic estÃ¡ autenticado', async () => {
      mockFetch(MOCK_PROVIDERS_RESPONSE, MOCK_AUTH_ANTHROPIC_ONLY);
      await registry.refreshAuth();

      const def = registry.getDefault();
      expect(def).toBeDefined();
      expect(def!.id).toMatch(/^anthropic\//);
    });

    it('deve retornar undefined quando nenhum modelo disponÃ­vel', async () => {
      mockFetch(MOCK_PROVIDERS_RESPONSE, {
        openai: { type: 'api-key', authenticated: true },
      });
      await registry.refreshAuth();

      const def = registry.getDefault();
      expect(def).toBeUndefined();
    });
  });

  // â”€â”€â”€ getById (busca em TODOS, nÃ£o filtra por auth) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  describe('getById() ignora auth filter', () => {
    it('deve encontrar modelo anthropic mesmo quando sÃ³ copilot autenticado', async () => {
      mockFetch(MOCK_PROVIDERS_RESPONSE, MOCK_AUTH_COPILOT_ONLY);
      await registry.refreshAuth();

      const model = registry.getById('anthropic/claude-sonnet-4-5');
      expect(model).toBeDefined();
      expect(model!.displayName).toContain('Sonnet');
    });
  });

  // â”€â”€â”€ getModelListForPrompt â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

  describe('getModelListForPrompt()', () => {
    it('deve listar apenas modelos do provider autenticado no prompt', async () => {
      mockFetch(MOCK_PROVIDERS_RESPONSE, MOCK_AUTH_ANTHROPIC_ONLY);
      await registry.refreshAuth();

      const prompt = registry.getModelListForPrompt();
      expect(prompt).toContain('Claude Sonnet');
      expect(prompt).not.toContain('GPT-5.2');
    });
  });

  // â”€â”€â”€ refreshAuth (integraÃ§Ã£o com fetch) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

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

    it('deve retornar [] e nÃ£o crashar quando fetch falha', async () => {
      vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('network'));

      const ids = await registry.refreshAuth();
      expect(ids).toEqual([]);

      // Sem fallback: lista vazia quando fetch falha
      const models = registry.getAll();
      expect(models.length).toBe(0);
    });

    it('deve retornar [] quando auth response nÃ£o Ã© 200', async () => {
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


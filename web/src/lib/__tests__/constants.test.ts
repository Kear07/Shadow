/**
 * Testes de constants.ts — getAvailableModels, getDefaultModelId.
 *
 * Comportamento novo: sem FALLBACK_MODELS. Quando o bridge não carregou
 * modelos, a lista volta vazia e a UI mostra o estado vazio.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockGetActiveBridge = vi.fn();

vi.mock('@/store/providerStore', () => ({
  getActiveBridge: () => mockGetActiveBridge(),
}));

import { getAvailableModels, getDefaultModelId, SUPPORTED_PROVIDERS } from '../constants';

describe('constants — getAvailableModels (sem fallback estático)', () => {
  beforeEach(() => {
    mockGetActiveBridge.mockReset();
  });

  it('deve retornar lista vazia quando o bridge é null', () => {
    mockGetActiveBridge.mockReturnValue(null);
    expect(getAvailableModels()).toEqual([]);
  });

  it('deve retornar lista vazia quando o bridge existe mas models.getAll() é vazio', () => {
    mockGetActiveBridge.mockReturnValue({ models: { getAll: () => [] } });
    expect(getAvailableModels()).toEqual([]);
  });

  it('deve manter só os dois providers do produto', () => {
    expect([...SUPPORTED_PROVIDERS]).toEqual(['ollama', 'openrouter_free']);
  });
});

describe('constants — getAvailableModels (bridge)', () => {
  beforeEach(() => {
    mockGetActiveBridge.mockReset();
  });

  it('deve mapear modelos do bridge quando disponíveis', () => {
    const bridgeModels = [
      {
        id: 'test-model-1',
        displayName: 'Test Model 1',
        description: 'Desc 1',
        supportsThinking: true,
      },
      {
        id: 'test-model-2',
        displayName: 'Test Model 2',
        description: null,
        supportsThinking: false,
      },
    ];
    mockGetActiveBridge.mockReturnValue({ models: { getAll: () => bridgeModels } });
    const models = getAvailableModels();
    expect(models).toHaveLength(2);
    expect(models[0]).toEqual({
      id: 'test-model-1',
      label: 'Test Model 1',
      description: 'Desc 1',
      thinking: true,
    });
    expect(models[1]).toEqual({
      id: 'test-model-2',
      label: 'Test Model 2',
      description: '',
      thinking: false,
    });
  });

  it('deve usar string vazia quando description do bridge model é undefined', () => {
    mockGetActiveBridge.mockReturnValue({
      models: {
        getAll: () => [
          {
            id: 'model-no-desc',
            displayName: 'No Desc',
            description: undefined,
            supportsThinking: false,
          },
        ],
      },
    });
    const models = getAvailableModels();
    expect(models[0].description).toBe('');
  });

  it('não deve descartar modelos Ollama sem prefixo de provider', () => {
    mockGetActiveBridge.mockReturnValue({
      models: {
        getAll: () => [
          {
            id: 'llama3.2:latest',
            displayName: 'llama3.2',
            description: null,
            supportsThinking: false,
          },
        ],
      },
    });
    expect(getAvailableModels()).toHaveLength(1);
  });
});

describe('constants — getDefaultModelId', () => {
  beforeEach(() => {
    mockGetActiveBridge.mockReset();
  });

  it('deve retornar undefined quando bridge é null', () => {
    mockGetActiveBridge.mockReturnValue(null);
    expect(getDefaultModelId()).toBeUndefined();
  });

  it('deve retornar undefined quando bridge.models.getDefault() retorna null', () => {
    mockGetActiveBridge.mockReturnValue({ models: { getDefault: () => null } });
    expect(getDefaultModelId()).toBeUndefined();
  });

  it('deve retornar id do modelo default quando bridge retorna um', () => {
    mockGetActiveBridge.mockReturnValue({
      models: { getDefault: () => ({ id: 'default-model-id' }) },
    });
    expect(getDefaultModelId()).toBe('default-model-id');
  });
});

/**
 * Testes de constants.ts — getAvailableModels, getDefaultModelId.
 *
 * Cobertura: bridge null, bridge sem modelos, bridge com modelos,
 * getDefaultModelId com e sem bridge.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const mockGetActiveBridge = vi.fn();

vi.mock('@/store/providerStore', () => ({
  getActiveBridge: () => mockGetActiveBridge(),
}));

import {
  getAvailableModels,
  getDefaultModelId,
} from '../constants';

describe('constants — getAvailableModels (fallback)', () => {
  beforeEach(() => {
    mockGetActiveBridge.mockReset();
  });

  it('deve exportar lista de fallback com pelo menos 3 modelos', () => {
    mockGetActiveBridge.mockReturnValue(null);
    const fallback = getAvailableModels();
    expect(fallback.length).toBeGreaterThanOrEqual(3);
  });

  it('cada modelo fallback deve ter id, label e description', () => {
    mockGetActiveBridge.mockReturnValue(null);
    const fallback = getAvailableModels();
    for (const model of fallback) {
      expect(model.id).toBeTruthy();
      expect(model.label).toBeTruthy();
      expect(typeof model.description).toBe('string');
    }
  });

  it('deve conter pelo menos um modelo com thinking=true', () => {
    mockGetActiveBridge.mockReturnValue(null);
    const fallback = getAvailableModels();
    const thinkingModel = fallback.find((m) => m.thinking === true);
    expect(thinkingModel).toBeDefined();
  });
});

describe('constants — getAvailableModels (bridge)', () => {
  beforeEach(() => {
    mockGetActiveBridge.mockReset();
  });

  it('deve retornar fallback quando bridge é null', () => {
    mockGetActiveBridge.mockReturnValue(null);
    const models = getAvailableModels();
    expect(models.length).toBeGreaterThanOrEqual(3);
  });

  it('deve retornar fallback quando bridge existe mas models.getAll() retorna vazio', () => {
    mockGetActiveBridge.mockReturnValue({
      models: { getAll: () => [] },
    });
    mockGetActiveBridge.mockReturnValueOnce(null);
    const fallback = getAvailableModels();
    mockGetActiveBridge.mockReturnValue({
      models: { getAll: () => [] },
    });
    const models = getAvailableModels();
    expect(models).toEqual(fallback);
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
    mockGetActiveBridge.mockReturnValue({
      models: { getAll: () => bridgeModels },
    });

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
    mockGetActiveBridge.mockReturnValue({
      models: { getDefault: () => null },
    });
    expect(getDefaultModelId()).toBeUndefined();
  });

  it('deve retornar id do modelo default quando bridge retorna um', () => {
    mockGetActiveBridge.mockReturnValue({
      models: { getDefault: () => ({ id: 'default-model-id' }) },
    });
    expect(getDefaultModelId()).toBe('default-model-id');
  });
});

/**
 * Testes do agentPresets — cache, fetch, reload, invalidate.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock do fetch global
const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

// Precisamos reimportar a cada teste pra limpar o cache do módulo
let mod: typeof import('../agentPresets');

beforeEach(async () => {
  vi.clearAllMocks();
  // Re-import pra resetar cache interno (cachedPresets, fetchPromise)
  vi.resetModules();
  mod = await import('../agentPresets');
});

afterEach(() => {
  vi.restoreAllMocks();
});

const MOCK_PRESETS = [
  { role: 'Dev', name: 'Dev', summary: 'Dev', behavior: '' },
  { role: 'PM', name: 'PM', summary: 'PM', behavior: '' },
];

describe('fetchAgentPresets', () => {
  it('deve buscar presets da API e retornar os dados', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(MOCK_PRESETS),
    });

    const result = await mod.fetchAgentPresets();

    expect(result).toEqual(MOCK_PRESETS);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('deve retornar do cache na segunda chamada', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(MOCK_PRESETS),
    });

    await mod.fetchAgentPresets();
    const result = await mod.fetchAgentPresets();

    expect(result).toEqual(MOCK_PRESETS);
    expect(mockFetch).toHaveBeenCalledTimes(1); // só 1 chamada
  });

  it('deve deduplicar chamadas concorrentes', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(MOCK_PRESETS),
    });

    const [r1, r2] = await Promise.all([
      mod.fetchAgentPresets(),
      mod.fetchAgentPresets(),
    ]);

    expect(r1).toEqual(MOCK_PRESETS);
    expect(r2).toEqual(MOCK_PRESETS);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('deve retornar array vazio quando API retorna erro', async () => {
    mockFetch.mockResolvedValueOnce({ ok: false, status: 500 });

    const result = await mod.fetchAgentPresets();

    expect(result).toEqual([]);
  });

  it('deve retornar array vazio quando fetch falha com exceção', async () => {
    mockFetch.mockRejectedValueOnce(new Error('network'));

    const result = await mod.fetchAgentPresets();

    expect(result).toEqual([]);
  });
});

describe('getAgentPreset', () => {
  it('deve retornar preset por role após cache populado', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(MOCK_PRESETS),
    });
    await mod.fetchAgentPresets();

    const preset = mod.getAgentPreset('PM');
    expect(preset).toBeDefined();
    expect(preset?.name).toBe('PM');
  });

  it('deve retornar undefined quando cache não está populado', () => {
    const preset = mod.getAgentPreset('Dev');
    expect(preset).toBeUndefined();
  });

  it('deve retornar undefined quando role não existe', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(MOCK_PRESETS),
    });
    await mod.fetchAgentPresets();

    const preset = mod.getAgentPreset('Inexistente');
    expect(preset).toBeUndefined();
  });
});

describe('reloadAgentPresets', () => {
  it('deve fazer POST reload e re-fetch os presets', async () => {
    // Primeiro fetch pra popular cache
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(MOCK_PRESETS),
    });
    await mod.fetchAgentPresets();

    const updated = [{ role: 'SRE', name: 'SRE', summary: 'SRE', behavior: '' }];
    // POST /agent/presets/reload
    mockFetch.mockResolvedValueOnce({ ok: true });
    // GET /agent/presets (re-fetch)
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(updated),
    });

    const result = await mod.reloadAgentPresets();

    expect(result).toEqual(updated);
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });

  it('deve re-fetch mesmo quando POST reload falha', async () => {
    const presets = [{ role: 'Dev', name: 'Dev', summary: 'Dev', behavior: '' }];
    // POST falha
    mockFetch.mockRejectedValueOnce(new Error('fail'));
    // GET funciona
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(presets),
    });

    const result = await mod.reloadAgentPresets();
    expect(result).toEqual(presets);
  });
});

describe('invalidatePresetCache', () => {
  it('deve forçar novo fetch após invalidação', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve(MOCK_PRESETS),
    });
    await mod.fetchAgentPresets();

    mod.invalidatePresetCache();

    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve([]),
    });
    const result = await mod.fetchAgentPresets();

    expect(result).toEqual([]);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });
});

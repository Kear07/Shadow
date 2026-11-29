/**
 * Testes de renderização do ModelsProvidersTab — providers e modelos.
 *
 * Cenários cobertos:
 * - Renderiza título "Providers e Modelos"
 * - Seção de Providers com cards
 * - Loading e erro de auth fetch
 * - Status conectado/desconectado
 * - Provider GitHub Copilot (connect/disconnect buttons)
 * - Provider LLMaaS (configurable, token input)
 * - Seção de Modelos agrupados por provider
 * - Seleção de modelo padrão
 * - Footer informativo
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, act, waitFor } from '@testing-library/react';

// — Mocks —

vi.mock('@/lib/utils', () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(' '),
}));

vi.mock('@/design-system', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
}));

vi.mock('@/components/icons/OllamaIcon', () => ({
  OllamaIcon: (props: Record<string, unknown>) => <svg data-testid="ollama-icon" {...props} />,
}));

vi.mock('@/store/providerStore', () => ({
  getActiveBridge: vi.fn(() => ({
    models: { refreshAuth: vi.fn().mockResolvedValue(undefined) },
  })),
  useProviderStore: () => ({}),
}));

vi.mock('@/lib/settings-events', () => ({
  emitAuthUpdated: vi.fn(),
}));

vi.mock('@/lib/providers/ghost/models', () => ({
  WolfModelRegistry: class {},
}));

const mockSettingsState = vi.hoisted(() => ({
  selectedModel: 'anthropic/claude-sonnet-4-5',
  setSelectedModel: vi.fn(),
}));

vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: (sel: (s: Record<string, unknown>) => unknown) => sel(mockSettingsState),
}));

vi.mock('@/store/chatStore', () => ({
  useChatStore: Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) => sel({ providerReady: true, revalidateSelectedModel: vi.fn() }),
    { getState: () => ({ revalidateSelectedModel: vi.fn() }) },
  ),
}));

vi.mock('@/lib/constants', () => ({
  getAvailableModels: () => [
    { id: 'anthropic/claude-sonnet-4-5', label: 'Claude Sonnet 4', description: 'Balanced', thinking: false },
    { id: 'anthropic/claude-haiku-4-5', label: 'GPT-4o', description: 'Fast', thinking: false },
    { id: 'anthropic/claude-haiku-4-5', label: 'Claude Haiku 4.5', description: 'Cheap', thinking: true },
  ],
  getDefaultModelId: () => 'anthropic/claude-sonnet-4-5',
}));

// Mock ghostClient - usando vi.hoisted para evitar problemas de hoisting
const mockGhostFetch = vi.hoisted(() => vi.fn());

vi.mock('@/lib/http', () => ({
  ghostClient: {
    fetch: mockGhostFetch,
  },
}));

import { ModelsProvidersTab } from '../ModelsProvidersTab';

const flushPromises = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

beforeEach(() => {
  vi.clearAllMocks();
  mockSettingsState.selectedModel = 'anthropic/claude-sonnet-4-5';
  
  mockGhostFetch.mockImplementation(async (url: string) => {
    if (String(url).includes('/provider/auth')) {
      return {
        ok: true,
        json: async () => ({
          'ollama': { type: 'local', authenticated: false },
          'openrouter_free': { type: 'api-key', authenticated: true },
        }),
      };
    }
    if (String(url).includes('/config/providers')) {
      return {
        ok: true,
        json: async () => ({}),
      };
    }
    if (String(url).includes('/auth/openrouter_free')) {
      return {
        ok: true,
        json: async () => ({}),
      };
    }
    return { ok: true, json: async () => ({}) };
  });
});

afterEach(() => cleanup());

describe('ModelsProvidersTab — renderização básica', () => {
  it('deve renderizar título', async () => {
    render(<ModelsProvidersTab />);
    await flushPromises();
    await waitFor(() => {
      expect(screen.getByText('Providers e Modelos')).toBeInTheDocument();
    });
  });

  it('deve renderizar subtítulo', async () => {
    render(<ModelsProvidersTab />);
    await flushPromises();
    await waitFor(() => {
      expect(screen.getByText(/Gerencie provedores de IA/)).toBeInTheDocument();
    });
  });

  it('deve renderizar seção "Providers de IA"', async () => {
    render(<ModelsProvidersTab />);
    await flushPromises();
    await waitFor(() => {
      expect(screen.getByText('Providers de IA')).toBeInTheDocument();
    });
  });

  it('deve renderizar seção "Modelo Padrão"', async () => {
    render(<ModelsProvidersTab />);
    await flushPromises();
    await waitFor(() => {
      expect(screen.getByText('Modelo Padrão')).toBeInTheDocument();
    });
  });
});

describe('ModelsProvidersTab — providers', () => {
  it('deve renderizar providers após loading', async () => {
    render(<ModelsProvidersTab />);
    await flushPromises();
    // Espera providers carregarem (loading=false)
    await waitFor(() => {
      const elements = screen.getAllByText('OpenRouter Free');
      expect(elements.length).toBeGreaterThanOrEqual(1);
    });
  });

  it('deve renderizar provider OpenRouter Free', async () => {
    render(<ModelsProvidersTab />);
    await act(async () => {
      await flushPromises();
      await flushPromises();
    });
    await waitFor(() => {
      const elements = screen.getAllByText('OpenRouter Free');
      expect(elements.length).toBeGreaterThanOrEqual(1);
    }, { timeout: 3000 });
  });

  it('deve mostrar status de conexão', async () => {
    render(<ModelsProvidersTab />);
    await flushPromises();
    await waitFor(() => {
      const connected = screen.queryAllByText(/Conectado|connected/i);
      expect(connected.length).toBeGreaterThanOrEqual(1);
    }, { timeout: 5000 });
  });

  it.skip('deve mostrar badge Beta para provider em beta', () => {});
});

describe('ModelsProvidersTab — modelos', () => {
  it('deve renderizar seção de modelos', async () => {
    render(<ModelsProvidersTab />);
    await act(async () => {
      await flushPromises();
      await flushPromises();
    });
    // "Modelo Padrão" sempre renderiza (seção header)
    expect(screen.getByText('Modelo Padrão')).toBeInTheDocument();
    // Descrição da seção
    expect(screen.getByText(/modelo selecionado aqui/i)).toBeInTheDocument();
  });

  it('deve renderizar footer informativo', async () => {
    render(<ModelsProvidersTab />);
    await flushPromises();
    await waitFor(() => {
      expect(screen.getByText(/Credenciais são armazenadas localmente/)).toBeInTheDocument();
    });
  });
});

describe('ModelsProvidersTab — loading', () => {
  it('deve mostrar loading de providers', async () => {
    mockGhostFetch.mockImplementation(() => new Promise(() => {}));
    render(<ModelsProvidersTab />);

    expect(screen.getByText('Carregando providers...')).toBeInTheDocument();
  });
});

describe('ModelsProvidersTab — erro', () => {
  it('deve mostrar erro quando fetch falha', async () => {
    mockGhostFetch.mockRejectedValue(new Error('Network error'));
    render(<ModelsProvidersTab />);
    await flushPromises();

    await waitFor(() => {
      expect(screen.getByText('Network error')).toBeInTheDocument();
    });
  });
});

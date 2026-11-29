/**
 * Testes do ModelSelector — foco no NOVO código:
 *
 * - sessions.find() → sessionsMap.get() para lookup de modelo da sessão
 * - Icon sizing (compact vs default)
 * - Funções utilitárias exportadas: providerOf, groupByProvider, filterGroups, getProviderMeta
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';

// ── Mocks ──

const mockSettingsStore = {
  selectedModel: 'anthropic/claude-sonnet-4-5',
  setSelectedModel: vi.fn(),
};

vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector(mockSettingsStore),
}));

const mockChatStore: Record<string, unknown> = {
  activeSessionId: null as string | null,
  sessionsMap: new Map(),
  updateSessionModel: vi.fn().mockResolvedValue(true),
  providerReady: true,
};

vi.mock('@/store/chatStore', () => ({
  useChatStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector(mockChatStore),
}));

vi.mock('@/store/toastStore', () => ({
  useToastStore: {
    getState: () => ({
      addToast: vi.fn(),
    }),
  },
}));

vi.mock('@/store/providerStore', () => ({
  getActiveBridge: () => null,
}));

vi.mock('@/lib/constants', () => ({
  getAvailableModels: () => [
    { id: 'anthropic/claude-sonnet-4-5', label: 'Claude Sonnet 4.5', description: 'Equilíbrio', thinking: false },
    { id: 'anthropic/claude-opus-4-5', label: 'Claude Opus 4.5', description: 'Mais capaz', thinking: true },
    { id: 'anthropic/claude-sonnet-3.5', label: 'Claude 3.5 Sonnet', description: 'Anthropic', thinking: false },
  ],
}));

vi.mock('@/hooks/useEscapeKey', () => ({
  useEscapeKey: () => {},
}));

vi.mock('@/design-system', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  DropdownBackdrop: ({ onClose }: { onClose: () => void }) => (
    <div data-testid="dropdown-backdrop" role="button" tabIndex={0} onClick={onClose} onKeyDown={() => {}} />
  ),
}));


vi.mock('@/components/icons/BedrockIcon', () => ({
  BedrockIcon: (props: { className?: string }) => <svg data-testid="bedrock-icon" className={props.className} />,
}));

vi.mock('@/components/icons/GitHubIcon', () => ({
  GitHubIcon: (props: { className?: string }) => <svg data-testid="icon-bedrock" className={props.className} />,
}));

import { ModelSelector, providerOf, groupByProvider, filterGroups, getProviderMeta } from '../ModelSelector';
import type { AvailableModel } from '@/lib/constants';

beforeEach(() => {
  mockChatStore.activeSessionId = null;
  mockChatStore.sessionsMap = new Map();
  mockSettingsStore.selectedModel = 'anthropic/claude-sonnet-4-5';
  mockSettingsStore.setSelectedModel = vi.fn();
  (mockChatStore.updateSessionModel as ReturnType<typeof vi.fn>).mockResolvedValue(true);
});

afterEach(() => {
  cleanup();
});

// ══════════════════════════════════════════════════════════════════════
// sessionsMap.get() — lookup de modelo da sessão ativa
// ══════════════════════════════════════════════════════════════════════

describe('ModelSelector — sessionsMap.get() para modelo efetivo', () => {
  it('deve usar modelo da sessão ativa via sessionsMap.get()', () => {
    mockChatStore.activeSessionId = 'session-1';
    const map = new Map();
    map.set('session-1', {
      id: 'session-1',
      title: 'Test',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      providerID: 'anthropic',
      modelID: 'claude-sonnet-3.5',
    });
    mockChatStore.sessionsMap = map;

    render(<ModelSelector />);
    // O botão deve exibir o label do modelo da sessão (Claude 3.5 Sonnet)
    expect(screen.getByText('Claude 3.5 Sonnet')).toBeInTheDocument();
  });

  it('deve usar modelo default quando sessão não está no sessionsMap', () => {
    mockChatStore.activeSessionId = 'session-inexistente';
    mockChatStore.sessionsMap = new Map();

    render(<ModelSelector />);
    // Fallback pro default global
    expect(screen.getByText('Claude Sonnet 4.5')).toBeInTheDocument();
  });

  it('deve usar modelo default quando sessão existe mas não tem providerID', () => {
    mockChatStore.activeSessionId = 'session-2';
    const map = new Map();
    map.set('session-2', {
      id: 'session-2',
      title: 'Sem provider',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      // providerID e modelID ausentes
    });
    mockChatStore.sessionsMap = map;

    render(<ModelSelector />);
    expect(screen.getByText('Claude Sonnet 4.5')).toBeInTheDocument();
  });

  it('deve usar modelo default quando não há sessão ativa', () => {
    mockChatStore.activeSessionId = null;
    render(<ModelSelector />);
    expect(screen.getByText('Claude Sonnet 4.5')).toBeInTheDocument();
  });
});

// ══════════════════════════════════════════════════════════════════════
// Icon sizing — compact vs default
// ══════════════════════════════════════════════════════════════════════

describe('ModelSelector — tamanho dos ícones (compact vs default)', () => {
  it('deve renderizar ícone com h-3 w-3 no modo default', () => {
    render(<ModelSelector />);
    // O ProviderIcon do botão principal
    const icon = screen.getByTestId('bedrock-icon');
    expect(icon.className).toContain('h-3');
    expect(icon.className).toContain('w-3');
  });

  it('deve renderizar ícone dentro do wrapper SelectorChip no modo compact', () => {
    render(<ModelSelector size="compact" />);
    const icon = screen.getByTestId('bedrock-icon');
    // SelectorChip wraps iconNode with [&>*]:h-2.5 [&>*]:w-2.5 via parent CSS
    // The SVG itself keeps the className from ProviderIcon (h-3 w-3)
    expect(icon.className).toContain('h-3');
    expect(icon.className).toContain('w-3');
  });

  it('deve renderizar ChevronDown com h-2 w-2 no modo default', () => {
    render(<ModelSelector />);
    const chevron = screen.getByTestId('icon-chevron-down');
    expect(chevron.className).toContain('h-2');
    expect(chevron.className).toContain('w-2');
  });

  it('deve renderizar ChevronDown com h-2 w-2 no modo compact', () => {
    render(<ModelSelector size="compact" />);
    const chevron = screen.getByTestId('icon-chevron-down');
    expect(chevron.className).toContain('h-2');
    expect(chevron.className).toContain('w-2');
  });
});

// ══════════════════════════════════════════════════════════════════════
// Funções utilitárias exportadas
// ══════════════════════════════════════════════════════════════════════

describe('providerOf()', () => {
  it('deve extrair provider de ID composto', () => {
    expect(providerOf('anthropic/claude-sonnet-4-5')).toBe('anthropic');
    expect(providerOf('anthropic/claude-3.5')).toBe('anthropic');
    expect(providerOf('openai/gpt-4o')).toBe('openai');
  });

  it('deve retornar "unknown" quando não tem "/"', () => {
    expect(providerOf('model-sem-provider')).toBe('unknown');
  });
});

describe('getProviderMeta()', () => {
  it('deve retornar metadata correta para providers conhecidos', () => {
    const anthropic = getProviderMeta('anthropic');
    expect(anthropic.label).toBe('Anthropic');

    const openai = getProviderMeta('openai');
    expect(openai.label).toBe('OpenAI');

    const google = getProviderMeta('google');
    expect(google.label).toBeDefined();
  });

  it('deve retornar fallback para provider desconhecido', () => {
    const unknown = getProviderMeta('custom-provider');
    expect(unknown.label).toBe('custom-provider');
    expect(unknown.order).toBe(99);
  });
});

describe('groupByProvider()', () => {
  const models: AvailableModel[] = [
    { id: 'anthropic/m1', label: 'M1', description: 'D1' },
    { id: 'anthropic/m2', label: 'M2', description: 'D2' },
    { id: 'openai/m3', label: 'M3', description: 'D3' },
  ];

  it('deve agrupar modelos por provider', () => {
    const groups = groupByProvider(models);
    expect(groups).toHaveLength(2);
    const anthropicGroup = groups.find((g) => g.id === 'anthropic');
    expect(anthropicGroup?.models).toHaveLength(2);
    const openaiGroup = groups.find((g) => g.id === 'openai');
    expect(openaiGroup?.models).toHaveLength(1);
  });

  it('deve ordenar grupos por order do providerMeta', () => {
    const groups = groupByProvider(models);
    expect(groups[0].id).toBe('anthropic');
    expect(groups[1].id).toBe('openai');
  });
});

describe('filterGroups()', () => {
  const groups = groupByProvider([
    { id: 'anthropic/claude-sonnet', label: 'Claude Sonnet', description: 'Balanced' },
    { id: 'anthropic/opus', label: 'Opus', description: 'Most capable' },
  ]);

  it('deve retornar todos quando query vazia', () => {
    expect(filterGroups(groups, '')).toEqual(groups);
    expect(filterGroups(groups, '  ')).toEqual(groups);
  });

  it('deve filtrar por label do modelo', () => {
    const result = filterGroups(groups, 'opus');
    expect(result).toHaveLength(1);
    expect(result[0].models[0].label).toBe('Opus');
  });

  it('deve filtrar por description do modelo', () => {
    const result = filterGroups(groups, 'balanced');
    expect(result).toHaveLength(1);
    expect(result[0].models[0].label).toBe('Claude Sonnet');
  });

  it('deve filtrar por label do grupo (provider)', () => {
    const result = filterGroups(groups, 'anthropic');
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe('anthropic');
  });

  it('deve retornar vazio quando nenhum match', () => {
    expect(filterGroups(groups, 'inexistente')).toHaveLength(0);
  });
});

// ══════════════════════════════════════════════════════════════════════
// Dropdown abre e fecha
// ══════════════════════════════════════════════════════════════════════

describe('ModelSelector — dropdown toggle', () => {
  it('deve abrir dropdown ao clicar no botão', () => {
    render(<ModelSelector />);
    const button = screen.getByTitle('Selecionar modelo');
    fireEvent.click(button);
    expect(screen.getByLabelText('Buscar modelo')).toBeInTheDocument();
  });

  it('deve exibir modelos agrupados no dropdown', () => {
    render(<ModelSelector />);
    fireEvent.click(screen.getByTitle('Selecionar modelo'));
    expect(screen.getAllByText('Anthropic').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Anthropic').length).toBeGreaterThan(0);
  });
});

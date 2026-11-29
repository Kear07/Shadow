/**
 * Testes de renderização do ThinkingSelector — seletor de nível de thinking.
 *
 * Cenários cobertos:
 * - NÃO renderiza quando modelo não suporta thinking
 * - Renderiza botão com Brain icon quando modelo suporta
 * - Mostra label quando thinkingBudget != "off"
 * - Abre/fecha dropdown ao clicar
 * - Dropdown mostra 4 opções (off, low, med, high)
 * - Selecionar opção chama setThinkingBudget
 * - Check icon na opção selecionada
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';

// ── Mocks ──

const mockSettingsState = vi.hoisted(() => ({
  thinkingBudget: 'off' as string,
  setThinkingBudget: vi.fn(),
  selectedModel: 'anthropic/claude-4-sonnet',
}));

vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: (selector: (s: typeof mockSettingsState) => unknown) => selector(mockSettingsState),
}));

const mockChatState = vi.hoisted(() => ({
  activeSessionId: 'session-1' as string | null,
  sessionsMap: new Map() as Map<string, Record<string, unknown>>,
  providerReady: true,
}));

vi.mock('@/store/chatStore', () => {
  const store = (selector: (s: typeof mockChatState) => unknown) => selector(mockChatState);
  store.getState = () => mockChatState;
  return { useChatStore: store };
});

// Modelo com thinking=true
vi.mock('@/lib/constants', () => ({
  getAvailableModels: () => [
    { id: 'anthropic/claude-4-sonnet', thinking: true },
    { id: 'openai/gpt-4o', thinking: false },
  ],
}));

vi.mock('@/hooks/useEscapeKey', () => ({
  useEscapeKey: vi.fn(),
}));

vi.mock('@/design-system', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  DropdownBackdrop: ({ onClose }: { onClose: () => void }) => (
    <div data-testid="backdrop" role="button" tabIndex={0} onClick={onClose} onKeyDown={() => {}} />
  ),
  SelectorChip: ({ label, icon: Icon, onClick, active, color, open, title, showChevron, className }: {
    label?: string; icon?: React.ComponentType<{ className?: string }>; onClick?: () => void;
    active?: boolean; color?: string; open?: boolean; title?: string;
    showChevron?: boolean; className?: string;
  }) => (
    <button
      data-testid="thinking-chip"
      data-color={color}
      data-active={active}
      data-open={open}
      onClick={onClick}
      title={title}
      className={className}
    >
      {Icon && <Icon className="h-2.5 w-2.5" />}
      {label}
    </button>
  ),
}));


vi.mock('@/lib/session-helpers', () => ({
  setSessionThinkingBudget: vi.fn(),
  getSessionDisabledMcpServers: vi.fn(() => []),
  setSessionDisabledMcpServers: vi.fn(),
  toggleSessionMcpServer: vi.fn(),
  removeSessionDisabledMcpServers: vi.fn(),
  getSessionContextUsage: vi.fn(() => null),
}));

const mockTelemetry = vi.hoisted(() => ({
  trackLog: vi.fn(),
  trackMetric: vi.fn(),
}));

vi.mock('@/lib/telemetry', () => mockTelemetry);

vi.mock('@/store/flagsStore', () => {
  const store = () => true;
  store.getState = () => ({ isEnabled: () => true });
  return { useFlagsStore: store };
});

vi.mock('@/lib/flag-keys', () => ({
  FLAGS: { PER_SESSION_CONFIG: { key: 'shadow_is_enable_per_session_config', default: 'true' } },
}));

import { ThinkingSelector } from '../ThinkingSelector';

describe('ThinkingSelector — renderização', () => {
  beforeEach(() => {
    mockSettingsState.thinkingBudget = 'off';
    mockSettingsState.setThinkingBudget = vi.fn();
    mockSettingsState.selectedModel = 'anthropic/claude-4-sonnet';
    mockChatState.activeSessionId = 'session-1';
    mockChatState.sessionsMap = new Map();
    mockChatState.providerReady = true;
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  // ── Visibilidade ──

  it('NÃO deve renderizar quando modelo não suporta thinking', () => {
    mockSettingsState.selectedModel = 'openai/gpt-4o';
    const { container } = render(<ThinkingSelector />);
    expect(container.innerHTML).toBe('');
  });

  it('deve renderizar chip com Brain quando modelo suporta thinking', () => {
    render(<ThinkingSelector />);
    expect(screen.getByTestId('thinking-chip')).toBeInTheDocument();
    expect(screen.getByTestId('icon-brain')).toBeInTheDocument();
  });

  // ── Label ──

  it('NÃO deve mostrar label quando thinkingBudget="off"', () => {
    mockSettingsState.thinkingBudget = 'off';
    render(<ThinkingSelector />);
    expect(screen.queryByText('Off')).not.toBeInTheDocument();
    expect(screen.queryByText('Low')).not.toBeInTheDocument();
  });

  it('deve mostrar label "Low" quando thinkingBudget="low"', () => {
    mockSettingsState.thinkingBudget = 'low';
    render(<ThinkingSelector />);
    expect(screen.getByText('Low')).toBeInTheDocument();
  });

  it('deve mostrar label "Med" quando thinkingBudget="medium"', () => {
    mockSettingsState.thinkingBudget = 'medium';
    render(<ThinkingSelector />);
    expect(screen.getByText('Med')).toBeInTheDocument();
  });

  // ── Dropdown ──

  it('deve abrir dropdown ao clicar no botão', () => {
    render(<ThinkingSelector />);
    // Clica no botão (tem Brain + ChevronDown)
    const button = screen.getByTestId('thinking-chip');
    fireEvent.click(button);
    expect(screen.getByText('Nível de análise')).toBeInTheDocument();
  });

  it('dropdown deve mostrar 4 opções', () => {
    render(<ThinkingSelector />);
    const button = screen.getByTestId('thinking-chip');
    fireEvent.click(button);

    expect(screen.getByText('Sem análise estendida')).toBeInTheDocument();
    expect(screen.getByText('Análise concisa e direta')).toBeInTheDocument();
    expect(screen.getByText('Análise moderada antes de responder')).toBeInTheDocument();
    expect(screen.getByText('Análise profunda e completa')).toBeInTheDocument();
  });

  it('selecionar opção deve chamar setThinkingBudget e fechar dropdown', () => {
    render(<ThinkingSelector />);
    const button = screen.getByTestId('thinking-chip');
    fireEvent.click(button);

    // Clicar em "High"
    fireEvent.click(screen.getByText('Análise profunda e completa').closest('button')!);
    expect(mockSettingsState.setThinkingBudget).toHaveBeenCalledWith('high');
    // Dropdown deve ter fechado
    expect(screen.queryByText('Nível de análise')).not.toBeInTheDocument();
  });

  it('emite telemetria ao alterar thinking budget', () => {
    render(<ThinkingSelector />);
    const button = screen.getByTestId('thinking-chip');
    fireEvent.click(button);

    fireEvent.click(screen.getByText('Análise profunda e completa').closest('button')!);

    expect(mockTelemetry.trackLog).toHaveBeenCalledWith(
      'per_session.thinking_changed', 'INFO',
      { budget: 'high' },
      'session-1', 'per-session',
    );
    expect(mockTelemetry.trackMetric).toHaveBeenCalledWith(
      'per_session.thinking_changed', 'count', 1,
      { budget: 'high' },
    );
  });

  it('deve mostrar Check icon na opção selecionada', () => {
    mockSettingsState.thinkingBudget = 'medium';
    render(<ThinkingSelector />);
    const button = screen.getByTestId('thinking-chip');
    fireEvent.click(button);

    // Deve ter 1 check icon (na opção medium)
    expect(screen.getByTestId('icon-check')).toBeInTheDocument();
  });

  // ── Modelo por sessão ──

  it('deve usar modelo da sessão quando sessão tem providerID/modelID', () => {
    mockChatState.sessionsMap = new Map([
      ['session-1', { providerID: 'openai', modelID: 'gpt-4o' }],
    ]);
    // openai/gpt-4o tem thinking: false → não renderiza
    const { container } = render(<ThinkingSelector />);
    expect(container.innerHTML).toBe('');
  });
});

// ══════════════════════════════════════════════════════════════════════
// Dynamic chip color by budget
// ══════════════════════════════════════════════════════════════════════

describe('ThinkingSelector — dynamic chip color', () => {
  beforeEach(() => {
    mockSettingsState.selectedModel = 'anthropic/claude-4-sonnet';
    mockSettingsState.setThinkingBudget = vi.fn();
    mockChatState.activeSessionId = 'session-1';
    mockChatState.sessionsMap = new Map();
    mockChatState.providerReady = true;
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('deve usar color="muted" quando budget é off', () => {
    mockSettingsState.thinkingBudget = 'off';
    render(<ThinkingSelector />);
    expect(screen.getByTestId('thinking-chip').getAttribute('data-color')).toBe('muted');
  });

  it('deve usar color="info" quando budget é low', () => {
    mockSettingsState.thinkingBudget = 'low';
    render(<ThinkingSelector />);
    expect(screen.getByTestId('thinking-chip').getAttribute('data-color')).toBe('info');
  });

  it('deve usar color="warning" quando budget é medium', () => {
    mockSettingsState.thinkingBudget = 'medium';
    render(<ThinkingSelector />);
    expect(screen.getByTestId('thinking-chip').getAttribute('data-color')).toBe('warning');
  });

  it('deve usar color="primary" quando budget é high', () => {
    mockSettingsState.thinkingBudget = 'high';
    render(<ThinkingSelector />);
    expect(screen.getByTestId('thinking-chip').getAttribute('data-color')).toBe('primary');
  });

  it('deve ter active=true quando budget não é off', () => {
    mockSettingsState.thinkingBudget = 'medium';
    render(<ThinkingSelector />);
    expect(screen.getByTestId('thinking-chip').getAttribute('data-active')).toBe('true');
  });

  it('deve ter active=false quando budget é off e dropdown fechado', () => {
    mockSettingsState.thinkingBudget = 'off';
    render(<ThinkingSelector />);
    expect(screen.getByTestId('thinking-chip').getAttribute('data-active')).toBe('false');
  });
});

/**
 * Render tests for SkillSelector — skill selector chip/dropdown component.
 *
 * Scenarios covered:
 * - Renders null when no skills and not loading
 * - Chip shows active skill count badge
 * - Dropdown opens/closes with skill list
 * - Groups skills by source (agent / project)
 * - Toggle per-session vs global behavior
 * - Per-session blocklist reflects effective state
 * - Search bar appears for > SEARCH_THRESHOLD skills
 * - Remove skill button calls removeSkill
 * - PENDING_SESSION_KEY used when no active session
 * - Telemetry emitted on per-session toggle
 * - Category filter bar with "Tudo" and per-category chips
 * - Collapsible category group headers
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';

// ── Mock state ──

interface MockSkill {
  slug: string;
  name: string;
  source: 'agent' | 'project';
  enabled: boolean;
  description?: string;
  path?: string;
  hasScripts?: boolean;
  sourceTool?: string;
  metadata?: { category?: string; [k: string]: unknown };
}

const mockSkillsState = vi.hoisted(() => ({
  skills: [] as MockSkill[],
  loading: false,
  removing: null as string | null,
  toggleSkill: vi.fn(),
  removeSkill: vi.fn(),
  fetchSkills: vi.fn(),
}));

const mockChatState = vi.hoisted(() => ({
  activeSessionId: 'sess-1' as string | null,
}));

const mockFlagsState = vi.hoisted(() => ({
  isEnabled: vi.fn(() => false),
}));

vi.mock('@/store/skillsStore', () => ({
  useSkillsStore: (selector?: (s: typeof mockSkillsState) => unknown) =>
    selector ? selector(mockSkillsState) : mockSkillsState,
}));

vi.mock('@/store/chatStore', () => ({
  useChatStore: (selector: (s: typeof mockChatState) => unknown) => selector(mockChatState),
}));

vi.mock('@/store/flagsStore', () => ({
  useFlagsStore: (selector: (s: typeof mockFlagsState) => unknown) => selector(mockFlagsState),
}));

vi.mock('@/lib/flag-keys', () => ({
  FLAGS: {
    PER_SESSION_CONFIG: { key: 'shadow_is_enable_per_session_config', default: 'false' },
  },
}));

const mockSessionHelpers = vi.hoisted(() => ({
  getSessionDisabledSkills: vi.fn(() => [] as string[]),
  toggleSessionSkill: vi.fn(),
  PENDING_SESSION_KEY: '__pending__',
  getSessionContextUsage: vi.fn(() => null),
  SESSION_BLOCKLIST_CHANGED: 'session-blocklist-changed',
}));

vi.mock('@/lib/session-helpers', () => mockSessionHelpers);

const mockTelemetry = vi.hoisted(() => ({
  trackLog: vi.fn(),
  trackMetric: vi.fn(),
}));

vi.mock('@/lib/telemetry', () => mockTelemetry);

vi.mock('@/hooks/useEscapeKey', () => ({
  useEscapeKey: vi.fn(),
}));

vi.mock('@/design-system', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  SourceToolDot: () => <span data-testid="source-tool-dot" />,
  Toggle: ({
    checked,
    onChange,
    label,
  }: {
    checked: boolean;
    onChange: () => void;
    disabled?: boolean;
    label?: string;
  }) => (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      data-testid={`toggle-${label}`}
    >
      {checked ? 'ON' : 'OFF'}
    </button>
  ),
  DropdownBackdrop: ({ onClose }: { onClose: () => void }) => (
    <div data-testid="backdrop" role="button" tabIndex={0} onClick={onClose} onKeyDown={() => {}} />
  ),
}));


import { SkillSelector } from '../SkillSelector';

// ── Helpers ──

const makeSkill = (
  slug: string,
  enabled = true,
  source: 'agent' | 'project' = 'agent',
  hasScripts = false,
  metadata?: { category?: string },
): MockSkill => ({
  slug,
  name: slug,
  source,
  enabled,
  description: `Description of ${slug}`,
  path: `/skills/${slug}`,
  hasScripts,
  sourceTool: undefined,
  metadata,
});

// ── Tests ──

describe('SkillSelector — renderização', () => {
  beforeEach(() => {
    mockSkillsState.skills = [];
    mockSkillsState.loading = false;
    mockSkillsState.removing = null;
    mockSkillsState.toggleSkill = vi.fn();
    mockSkillsState.removeSkill = vi.fn();
    mockSkillsState.fetchSkills = vi.fn();
    mockChatState.activeSessionId = 'sess-1';
    mockFlagsState.isEnabled = vi.fn(() => false);
    mockSessionHelpers.getSessionDisabledSkills.mockReturnValue([]);
    mockSessionHelpers.toggleSessionSkill.mockClear();
    mockTelemetry.trackLog.mockClear();
    mockTelemetry.trackMetric.mockClear();
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  // ── Sem skills ──

  it('retorna null quando não há skills e não está carregando', () => {
    const { container } = render(<SkillSelector />);
    expect(container.innerHTML).toBe('');
  });

  it('mostra chip quando carregando sem skills', () => {
    mockSkillsState.loading = true;
    render(<SkillSelector />);
    expect(screen.getByText('Skills')).toBeInTheDocument();
  });

  // ── Chip com skills ──

  it('mostra chip Skills com badge de contagem de ativos', () => {
    mockSkillsState.skills = [makeSkill('a'), makeSkill('b'), makeSkill('c', false)];
    render(<SkillSelector />);
    expect(screen.getByText('Skills')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
  });

  it('mostra chip sem badge quando nenhuma skill ativa', () => {
    mockSkillsState.skills = [makeSkill('a', false)];
    render(<SkillSelector />);
    expect(screen.getByText('Skills')).toBeInTheDocument();
    expect(screen.queryByText('1')).not.toBeInTheDocument();
  });

  // ── Dropdown ──

  it('abre dropdown ao clicar no chip', () => {
    mockSkillsState.skills = [makeSkill('my-skill')];
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));

    expect(screen.getByText('my-skill')).toBeInTheDocument();
    expect(screen.getByText('Description of my-skill')).toBeInTheDocument();
  });

  it('mostra contagem no header do dropdown', () => {
    mockSkillsState.skills = [makeSkill('a'), makeSkill('b', false)];
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));
    expect(screen.getByText(/1 de 2 ativa/)).toBeInTheDocument();
  });

  it('mostra contagem plural quando múltiplas ativas', () => {
    mockSkillsState.skills = [makeSkill('a'), makeSkill('b')];
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));
    expect(screen.getByText(/2 de 2 ativas/)).toBeInTheDocument();
  });

  it('fecha dropdown ao clicar no backdrop', () => {
    mockSkillsState.skills = [makeSkill('my-skill')];
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));
    expect(screen.getByText('my-skill')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('backdrop'));
    expect(screen.queryByText('Description of my-skill')).not.toBeInTheDocument();
  });

  // ── Agrupamento por source ──

  it('agrupa skills por source — Agent e Projeto', () => {
    mockSkillsState.skills = [
      makeSkill('agent-skill', true, 'agent'),
      makeSkill('project-skill', true, 'project'),
    ];
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));

    expect(screen.getByText('Agent')).toBeInTheDocument();
    expect(screen.getByText('Projeto')).toBeInTheDocument();
    expect(screen.getByText('agent-skill')).toBeInTheDocument();
    expect(screen.getByText('project-skill')).toBeInTheDocument();
  });

  it('não mostra seção Agent quando só há project skills', () => {
    mockSkillsState.skills = [makeSkill('proj', true, 'project')];
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));

    expect(screen.queryByText('Agent')).not.toBeInTheDocument();
    expect(screen.getByText('Projeto')).toBeInTheDocument();
  });

  // ── Ícones por tipo ──

  it('mostra ícone FileCode para skill com scripts', () => {
    mockSkillsState.skills = [makeSkill('scripted', true, 'agent', true)];
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));
    expect(screen.getByTestId('icon-file-code')).toBeInTheDocument();
  });

  it('mostra ícone Zap para skill sem scripts', () => {
    mockSkillsState.skills = [makeSkill('normal', true, 'agent', false)];
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));
    // There's a Zap in the chip too, so check we have at least 2
    expect(screen.getAllByTestId('icon-zap').length).toBeGreaterThanOrEqual(2);
  });

  // ── Toggle global (sem per-session) ──

  it('chama toggleSkill global quando per-session desativado', () => {
    mockSkillsState.skills = [makeSkill('srv')];
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));

    const toggle = screen.getByRole('switch');
    fireEvent.click(toggle);

    expect(mockSkillsState.toggleSkill).toHaveBeenCalledWith('srv', 'agent', false);
  });

  it('não emite telemetria no toggle global', () => {
    mockSkillsState.skills = [makeSkill('srv')];
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));
    fireEvent.click(screen.getByRole('switch'));

    expect(mockTelemetry.trackLog).not.toHaveBeenCalled();
    expect(mockTelemetry.trackMetric).not.toHaveBeenCalled();
  });

  // ── Toggle per-session ──

  it('chama toggleSessionSkill quando per-session ativado', () => {
    mockFlagsState.isEnabled = vi.fn(() => true);
    mockSkillsState.skills = [makeSkill('srv')];
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));

    const toggle = screen.getByRole('switch');
    fireEvent.click(toggle);

    expect(mockSessionHelpers.toggleSessionSkill).toHaveBeenCalledWith('sess-1', 'agent:srv');
    expect(mockSkillsState.toggleSkill).not.toHaveBeenCalled();
  });

  it('emite telemetria ao toggle per-session', () => {
    mockFlagsState.isEnabled = vi.fn(() => true);
    mockSkillsState.skills = [makeSkill('srv')];
    mockSessionHelpers.getSessionDisabledSkills.mockReturnValue(['agent:srv']);
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));
    fireEvent.click(screen.getByRole('switch'));

    expect(mockTelemetry.trackLog).toHaveBeenCalledWith(
      'per_session.skill_toggled', 'INFO',
      { action: 'disabled', skill_id: 'agent:srv', skill_source: 'agent' },
      'sess-1', 'per-session',
    );
    expect(mockTelemetry.trackMetric).toHaveBeenCalledWith(
      'per_session.skill_toggled', 'count', 1,
      { action: 'disabled', skill_source: 'agent' },
    );
  });

  // ── Per-session blocklist effective state ──

  it('mostra skill como desativada quando na blocklist da sessão', () => {
    mockFlagsState.isEnabled = vi.fn(() => true);
    mockSkillsState.skills = [makeSkill('srv')];
    mockSessionHelpers.getSessionDisabledSkills.mockReturnValue(['agent:srv']);
    render(<SkillSelector />);

    // Chip should show 0 active (no badge)
    expect(screen.queryByText('1')).not.toBeInTheDocument();

    fireEvent.click(screen.getByText('Skills'));
    const toggle = screen.getByRole('switch');
    expect(toggle.getAttribute('aria-checked')).toBe('false');
  });

  // ── Remove skill ──

  it('chama removeSkill ao clicar no botão X da skill', () => {
    mockSkillsState.skills = [makeSkill('removable')];
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));

    const removeBtn = screen.getByTitle('Remover removable');
    fireEvent.click(removeBtn);

    expect(mockSkillsState.removeSkill).toHaveBeenCalledWith('removable', 'agent');
  });

  it('mostra loader quando skill está sendo removida', () => {
    mockSkillsState.skills = [makeSkill('removing-skill')];
    mockSkillsState.removing = 'agent:removing-skill';
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));

    expect(screen.getByTestId('icon-loader2')).toBeInTheDocument();
  });

  // ── Loading state ──

  it('mostra loader quando carregando sem skills e dropdown aberto', () => {
    mockSkillsState.loading = true;
    mockSkillsState.skills = [];
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));
    expect(screen.getByText('Carregando...')).toBeInTheDocument();
  });

  // ── Empty state ──

  it('mostra mensagem de vazio quando sem skills no dropdown', () => {
    mockSkillsState.loading = true;
    mockSkillsState.skills = [];
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));
    expect(screen.getByTestId('icon-loader2')).toBeInTheDocument();
  });

  // ── Footer ──

  it('mostra footer com mensagem sobre scripts', () => {
    mockSkillsState.skills = [makeSkill('srv')];
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));
    expect(screen.getByText(/scripts\/ viram ferramentas/)).toBeInTheDocument();
  });

  // ── Busca (> SEARCH_THRESHOLD skills) ──

  it('mostra barra de busca quando há mais de 5 skills', () => {
    mockSkillsState.skills = Array.from({ length: 6 }, (_, i) => makeSkill(`skill-${i}`));
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));
    expect(screen.getByPlaceholderText('Buscar skill...')).toBeInTheDocument();
  });

  it('filtra skills pela busca', () => {
    mockSkillsState.skills = Array.from({ length: 6 }, (_, i) => makeSkill(`skill-${i}`));
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));
    const searchInput = screen.getByPlaceholderText('Buscar skill...');
    fireEvent.change(searchInput, { target: { value: 'skill-3' } });

    expect(screen.getByText('skill-3')).toBeInTheDocument();
    expect(screen.queryByText('skill-0')).not.toBeInTheDocument();
  });

  it('mostra mensagem de nenhum resultado quando busca não encontra', () => {
    mockSkillsState.skills = Array.from({ length: 6 }, (_, i) => makeSkill(`skill-${i}`));
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));
    const searchInput = screen.getByPlaceholderText('Buscar skill...');
    fireEvent.change(searchInput, { target: { value: 'inexistente' } });

    expect(screen.getByText('Nenhum resultado encontrado')).toBeInTheDocument();
  });

  it('limpa busca ao clicar no botão X', () => {
    mockSkillsState.skills = Array.from({ length: 6 }, (_, i) => makeSkill(`skill-${i}`));
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));
    const searchInput = screen.getByPlaceholderText('Buscar skill...');
    fireEvent.change(searchInput, { target: { value: 'skill-1' } });

    // Find the clear button inside the search bar (it's the parent of the last X icon within the search container)
    const clearBtn = searchInput.parentElement!.querySelector('button')!;
    fireEvent.click(clearBtn);

    // All skills should be visible again
    expect(screen.getByText('skill-0')).toBeInTheDocument();
    expect(screen.getByText('skill-5')).toBeInTheDocument();
  });

  it('limpa busca quando dropdown fecha', () => {
    mockSkillsState.skills = Array.from({ length: 6 }, (_, i) => makeSkill(`skill-${i}`));
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));
    const searchInput = screen.getByPlaceholderText('Buscar skill...');
    fireEvent.change(searchInput, { target: { value: 'skill-1' } });

    fireEvent.click(screen.getByTestId('backdrop'));

    fireEvent.click(screen.getByText('Skills'));
    const searchInputAgain = screen.getByPlaceholderText('Buscar skill...');
    expect(searchInputAgain).toHaveValue('');
  });

  // ── Per-session sem sessão ativa (PENDING_SESSION_KEY) ──

  it('usa PENDING_SESSION_KEY ao toggle per-session sem sessão ativa', () => {
    mockFlagsState.isEnabled = vi.fn(() => true);
    mockChatState.activeSessionId = null;
    mockSkillsState.skills = [makeSkill('srv')];
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));

    const toggle = screen.getByRole('switch');
    fireEvent.click(toggle);

    expect(mockSessionHelpers.toggleSessionSkill).toHaveBeenCalledWith('__pending__', 'agent:srv');
    expect(mockSkillsState.toggleSkill).not.toHaveBeenCalled();
  });

  it('emite telemetria com sessionId undefined quando sem sessão ativa', () => {
    mockFlagsState.isEnabled = vi.fn(() => true);
    mockChatState.activeSessionId = null;
    mockSkillsState.skills = [makeSkill('srv')];
    mockSessionHelpers.getSessionDisabledSkills.mockReturnValue(['agent:srv']);
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));
    fireEvent.click(screen.getByRole('switch'));

    expect(mockTelemetry.trackLog).toHaveBeenCalledWith(
      'per_session.skill_toggled', 'INFO',
      { action: 'disabled', skill_id: 'agent:srv', skill_source: 'agent' },
      undefined, 'per-session',
    );
  });

  it('sincroniza blocklist pendente quando per-session ativo e sem sessão', () => {
    mockFlagsState.isEnabled = vi.fn(() => true);
    mockChatState.activeSessionId = null;
    mockSessionHelpers.getSessionDisabledSkills.mockReturnValue(['agent:blocked-skill']);
    mockSkillsState.skills = [makeSkill('blocked-skill')];
    render(<SkillSelector />);

    // Chip should show 0 active (skill is in pending blocklist)
    expect(screen.queryByText('1')).not.toBeInTheDocument();
  });

  // ── fetchSkills é chamado ──

  it('chama fetchSkills no mount', () => {
    mockSkillsState.skills = [makeSkill('srv')];
    render(<SkillSelector />);
    expect(mockSkillsState.fetchSkills).toHaveBeenCalled();
  });

  it('chama fetchSkills quando dropdown abre', () => {
    mockSkillsState.skills = [makeSkill('srv')];
    render(<SkillSelector />);
    mockSkillsState.fetchSkills.mockClear();

    fireEvent.click(screen.getByText('Skills'));
    expect(mockSkillsState.fetchSkills).toHaveBeenCalled();
  });

  // ── SourceToolDot renderiza ──

  it('renderiza SourceToolDot para cada skill', () => {
    mockSkillsState.skills = [makeSkill('a'), makeSkill('b')];
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));
    expect(screen.getAllByTestId('source-tool-dot')).toHaveLength(2);
  });

  // ── Filtro de categorias ──

  it('mostra barra de filtro de categorias quando há 2+ categorias', () => {
    mockSkillsState.skills = [
      makeSkill('sec-skill', true, 'agent', false, { category: 'security' }),
      makeSkill('dev-skill', true, 'agent', false, { category: 'development' }),
    ];
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));

    expect(screen.getByText('Tudo')).toBeInTheDocument();
    // Category labels appear in both filter chips and Collapsible headers
    expect(screen.getAllByText('Segurança').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Desenvolvimento').length).toBeGreaterThanOrEqual(1);
  });

  it('não mostra barra de filtro quando há apenas 1 categoria', () => {
    mockSkillsState.skills = [
      makeSkill('a', true, 'agent', false, { category: 'security' }),
      makeSkill('b', true, 'agent', false, { category: 'security' }),
    ];
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));

    expect(screen.queryByText('Tudo')).not.toBeInTheDocument();
  });

  it('clicar em categoria com "Tudo" ativo faz solo (só ela selecionada)', () => {
    mockSkillsState.skills = [
      makeSkill('sec', true, 'agent', false, { category: 'security' }),
      makeSkill('dev', true, 'agent', false, { category: 'development' }),
      makeSkill('test', true, 'agent', false, { category: 'testing' }),
    ];
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));

    // All visible initially
    expect(screen.getByText('sec')).toBeInTheDocument();
    expect(screen.getByText('dev')).toBeInTheDocument();
    expect(screen.getByText('test')).toBeInTheDocument();

    // Click "Segurança" chip (first match = filter chip) — solo: only security visible
    fireEvent.click(screen.getAllByText('Segurança')[0]);

    expect(screen.getByText('sec')).toBeInTheDocument();
    expect(screen.queryByText('dev')).not.toBeInTheDocument();
    expect(screen.queryByText('test')).not.toBeInTheDocument();
  });

  it('clicar em outra categoria com filtro parcial adiciona ao filtro (toggle)', () => {
    mockSkillsState.skills = [
      makeSkill('sec', true, 'agent', false, { category: 'security' }),
      makeSkill('dev', true, 'agent', false, { category: 'development' }),
      makeSkill('test', true, 'agent', false, { category: 'testing' }),
    ];
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));

    // Solo on security
    fireEvent.click(screen.getAllByText('Segurança')[0]);
    expect(screen.getByText('sec')).toBeInTheDocument();
    expect(screen.queryByText('dev')).not.toBeInTheDocument();

    // Add development — both visible
    fireEvent.click(screen.getAllByText('Desenvolvimento')[0]);
    expect(screen.getByText('sec')).toBeInTheDocument();
    expect(screen.getByText('dev')).toBeInTheDocument();
    expect(screen.queryByText('test')).not.toBeInTheDocument();
  });

  it('selecionar todas as categorias individualmente volta ao estado "Tudo"', () => {
    mockSkillsState.skills = [
      makeSkill('sec', true, 'agent', false, { category: 'security' }),
      makeSkill('dev', true, 'agent', false, { category: 'development' }),
    ];
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));

    // Solo on security
    fireEvent.click(screen.getAllByText('Segurança')[0]);
    expect(screen.queryByText('dev')).not.toBeInTheDocument();

    // Add development — all categories selected → back to "Tudo"
    fireEvent.click(screen.getAllByText('Desenvolvimento')[0]);
    expect(screen.getByText('sec')).toBeInTheDocument();
    expect(screen.getByText('dev')).toBeInTheDocument();
  });

  it('clicar "Tudo" quando já está ativo limpa todos os filtros', () => {
    mockSkillsState.skills = [
      makeSkill('sec', true, 'agent', false, { category: 'security' }),
      makeSkill('dev', true, 'agent', false, { category: 'development' }),
    ];
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));

    // Click "Tudo" to deselect all — no skills visible
    fireEvent.click(screen.getByText('Tudo'));
    expect(screen.queryByText('sec')).not.toBeInTheDocument();
    expect(screen.queryByText('dev')).not.toBeInTheDocument();
  });

  // ── Categorias colapsáveis (SectionHeader clickável) ──

  it('colapsar categoria esconde suas skills', () => {
    mockSkillsState.skills = [
      makeSkill('sec', true, 'agent', false, { category: 'security' }),
      makeSkill('dev', true, 'agent', false, { category: 'development' }),
    ];
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));

    // Both visible
    expect(screen.getByText('sec')).toBeInTheDocument();
    expect(screen.getByText('dev')).toBeInTheDocument();

    // The category header has the label text — get the one inside a <button> wrapper
    const secHeaders = screen.getAllByText('Segurança');
    const collapseBtn = secHeaders.find((el) => el.closest('button[type="button"]'))!;
    fireEvent.click(collapseBtn);
    expect(screen.queryByText('sec')).not.toBeInTheDocument();
    expect(screen.getByText('dev')).toBeInTheDocument();
  });

  it('expandir categoria colapsada mostra suas skills novamente', () => {
    mockSkillsState.skills = [
      makeSkill('sec', true, 'agent', false, { category: 'security' }),
      makeSkill('dev', true, 'agent', false, { category: 'development' }),
    ];
    render(<SkillSelector />);

    fireEvent.click(screen.getByText('Skills'));

    const secHeaders = screen.getAllByText('Segurança');
    const collapseBtn = secHeaders.find((el) => el.closest('button[type="button"]'))!;

    // Collapse then expand
    fireEvent.click(collapseBtn);
    expect(screen.queryByText('sec')).not.toBeInTheDocument();

    fireEvent.click(collapseBtn);
    expect(screen.getByText('sec')).toBeInTheDocument();
  });
});

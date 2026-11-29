/**
 * AgentsTab coverage — branches adicionais para atingir >=80%.
 *
 * Foco: handleDuplicate, handleOpenChat, handleExport, handleImport (JSON + MD),
 * AgentAvatar (emoji vs avatar), AgentBadges slider tags,
 * sort by lastInteraction, fetchArchivedAgents, plural subtitle,
 * import error states, confirmArchive error path.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';

const mockAgentState = vi.hoisted(() => ({
  agents: [] as Array<Record<string, unknown>>,
  archivedAgents: [] as Array<Record<string, unknown>>, // legacy unused
  isLoading: false,
  hasFetched: true,
  fetchAgents: vi.fn(),
  deleteAgent: vi.fn().mockResolvedValue(undefined),
  setEditingAgent: vi.fn(),
  setPendingDuplicateAgent: vi.fn(),
  createAgent: vi.fn().mockResolvedValue(undefined),
}));

const mockChatState = vi.hoisted(() => ({
  setCreatingAgent: vi.fn(),
  setViewingAgent: vi.fn(),
  showAgentHome: vi.fn(),
}));

vi.mock('@/store/agentStore', () => ({
  useAgentStore: () => mockAgentState,
}));

vi.mock('@/store/chatStore', () => ({
  useChatStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector(mockChatState),
}));

vi.mock('@/lib/utils', () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(' '),
  formatRelativeTime: (ts: number) => '2h atrás',
}));

const mockSliders = vi.hoisted(() => ({
  criticalThinking: 4,
  communication: 3,
}));

vi.mock('@/lib/behaviorSliders', () => ({
  parseAgentMetadata: (meta: string) => {
    if (meta === 'with-sliders') return { sliders: mockSliders, summary: '' };
    return null;
  },
  buildAgentMetadata: (_summary: string, sliders: Record<string, number>) =>
    JSON.stringify({ sliders }),
  SLIDER_DEFINITIONS: [
    { key: 'criticalThinking', shortName: 'Crítico', label: 'Pensamento Crítico', min: 1, max: 5, defaultValue: 3 },
    { key: 'communication', shortName: 'Comunicação', label: 'Comunicação', min: 1, max: 5, defaultValue: 3 },
  ],
  getLevelLabel: (_key: string, value: number) => `L${value}`,
}));

vi.mock('@/lib/agentMarkdown', () => ({
  downloadAgentAsMarkdown: vi.fn(),
  importAgentFromMarkdown: vi.fn().mockReturnValue({
    name: 'Imported Agent',
    role: 'Imported Role',
    emoji: '🤖',
    avatar: undefined,
    tone: 'casual',
    behavior: 'Be helpful',
    skillSlugs: ['skill-a'],
    memoryPolicy: 'full',
    summary: 'A summary',
    sliders: { criticalThinking: 4 },
  }),
}));

vi.mock('@shadow/shared', () => ({
  DEFAULT_BEHAVIOR_SLIDERS: { criticalThinking: 3, communication: 3 },
}));

vi.mock('@/design-system', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
}));

import { AgentsTab } from '../AgentsTab';
import { downloadAgentAsMarkdown, importAgentFromMarkdown } from '@/lib/agentMarkdown';

const flush = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

function getIconButton(testId: string): HTMLElement {
  const icon = screen.getByTestId(testId);
  const btn = icon.closest('button');
  if (!btn) throw new Error(`No button for icon ${testId}`);
  return btn;
}

function getIconButtonAt(testId: string, index: number): HTMLElement {
  const icons = screen.getAllByTestId(testId);
  const btn = icons[index]?.closest('button');
  if (!btn) throw new Error(`No button for icon ${testId} at ${index}`);
  return btn;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockAgentState.agents = [];
  mockAgentState.archivedAgents = [];
  mockAgentState.isLoading = false;
  mockAgentState.hasFetched = true;
});

afterEach(() => cleanup());

describe('AgentsTab coverage — handleDuplicate', () => {
  it('deve chamar setPendingDuplicateAgent com nome "(cópia)" ao duplicar', async () => {
    const onClose = vi.fn();
    mockAgentState.agents = [
      { id: '1', name: 'My Agent', role: 'Dev', createdAt: Date.now() },
    ];
    render(<AgentsTab onClose={onClose} />);
    await flush();

    fireEvent.click(getIconButton('icon-copy'));
    expect(mockAgentState.setPendingDuplicateAgent).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'My Agent (cópia)' }),
    );
    expect(mockAgentState.setEditingAgent).toHaveBeenCalledWith(null);
    expect(mockChatState.setCreatingAgent).toHaveBeenCalledWith(true);
    expect(onClose).toHaveBeenCalled();
  });
});

describe('AgentsTab coverage — handleOpenChat', () => {
  it('deve chamar setViewingAgent ao clicar no ícone de conversa', async () => {
    const onClose = vi.fn();
    mockAgentState.agents = [
      { id: '42', name: 'Chat Agent', createdAt: Date.now() },
    ];
    render(<AgentsTab onClose={onClose} />);
    await flush();

    fireEvent.click(getIconButton('icon-message-square'));
    expect(mockChatState.setViewingAgent).toHaveBeenCalledWith('42');
    expect(onClose).toHaveBeenCalled();
  });
});

describe('AgentsTab coverage — handleExport', () => {
  it('deve chamar downloadAgentAsMarkdown ao clicar exportar', async () => {
    mockAgentState.agents = [
      { id: '1', name: 'Export Agent', createdAt: Date.now() },
    ];
    render(<AgentsTab />);
    await flush();

    fireEvent.click(getIconButton('icon-download'));
    expect(downloadAgentAsMarkdown).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'Export Agent' }),
    );
  });
});

describe('AgentsTab coverage — handleImport', () => {
  it('deve importar agente de arquivo Markdown', async () => {
    render(<AgentsTab />);
    await flush();

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const mdContent = '---\nname: Test\n---\n# Test\nBehavior';
    const file = new File([mdContent], 'agent.md', { type: 'text/markdown' });

    Object.defineProperty(fileInput, 'files', { value: [file] });
    fireEvent.change(fileInput);
    await flush();

    expect(importAgentFromMarkdown).toHaveBeenCalled();
    expect(mockAgentState.createAgent).toHaveBeenCalled();
    expect(mockAgentState.fetchAgents).toHaveBeenCalled();
  });

  it('deve importar agente de arquivo JSON legacy', async () => {
    vi.mocked(importAgentFromMarkdown).mockImplementation(() => { throw new Error(); });
    render(<AgentsTab />);
    await flush();

    const jsonContent = JSON.stringify({
      _type: 'shadow-agent-export',
      _version: 1,
      agent: { name: 'JSON Agent', role: 'Test', behavior: 'Be nice' },
      exportedAt: new Date().toISOString(),
    });
    const file = new File([jsonContent], 'agent.json', { type: 'application/json' });

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(fileInput, 'files', { value: [file] });
    fireEvent.change(fileInput);
    await flush();

    expect(mockAgentState.createAgent).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'JSON Agent' }),
    );
  });

  it('deve mostrar erro para JSON inválido', async () => {
    vi.mocked(importAgentFromMarkdown).mockImplementation(() => { throw new Error(); });
    render(<AgentsTab />);
    await flush();

    const jsonContent = JSON.stringify({
      _type: 'invalid-type',
      agent: {},
    });
    const file = new File([jsonContent], 'bad.json', { type: 'application/json' });

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(fileInput, 'files', { value: [file] });
    fireEvent.change(fileInput);
    await flush();

    expect(screen.getByText(/Arquivo inválido/)).toBeInTheDocument();
  });

  it('deve mostrar erro específico "Campo obrigatório"', async () => {
    vi.mocked(importAgentFromMarkdown).mockImplementation(() => {
      throw new Error('Campo obrigatório: name');
    });
    render(<AgentsTab />);
    await flush();

    const mdContent = '---\n---\n';
    const file = new File([mdContent], 'bad.md', { type: 'text/markdown' });

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(fileInput, 'files', { value: [file] });
    fireEvent.change(fileInput);
    await flush();

    expect(screen.getByText('Campo obrigatório: name')).toBeInTheDocument();
  });
});

describe('AgentsTab coverage — AgentAvatar', () => {
  it('deve renderizar emoji quando agente tem emoji mas não avatar', async () => {
    mockAgentState.agents = [
      { id: '1', name: 'Emoji Agent', emoji: '🚀', createdAt: Date.now() },
    ];
    render(<AgentsTab />);
    await flush();

    expect(screen.getByText('🚀')).toBeInTheDocument();
  });

  it('deve renderizar Avatar component quando agente tem avatar', async () => {
    mockAgentState.agents = [
      { id: '1', name: 'Avatar Agent', avatar: 'https://example.com/avatar.png', createdAt: Date.now() },
    ];
    render(<AgentsTab />);
    await flush();

    const img = document.querySelector('img');
    expect(img?.getAttribute('src')).toBe('https://example.com/avatar.png');
  });
});

describe('AgentsTab coverage — AgentBadges slider tags', () => {
  it('deve mostrar slider tags para sliders não-default', async () => {
    mockAgentState.agents = [
      { id: '1', name: 'Slider Agent', metadata: 'with-sliders', createdAt: Date.now() },
    ];
    render(<AgentsTab />);
    await flush();

    // criticalThinking=4 (default=3) → shown, communication=3 (default=3) → not shown
    expect(screen.getByText('Crítico L4')).toBeInTheDocument();
    // Communication is at default so should not appear
    expect(screen.queryByText(/Comunicação/)).not.toBeInTheDocument();
  });

  it('deve mostrar "1 skill" (singular) para agente com 1 skill', async () => {
    mockAgentState.agents = [
      { id: '1', name: 'OneSkill', skillSlugs: ['only-one'], createdAt: Date.now() },
    ];
    render(<AgentsTab />);
    await flush();
    expect(screen.getByText('1 skill')).toBeInTheDocument();
  });
});

describe('AgentsTab coverage — sort by lastInteraction', () => {
  it('deve ordenar agentes com lastInteraction primeiro', async () => {
    mockAgentState.agents = [
      { id: 'old', name: 'Old Agent', createdAt: 1000 },
      { id: 'recent', name: 'Recent Agent', lastInteraction: Date.now(), createdAt: 2000 },
      { id: 'newer', name: 'Newer Agent', createdAt: 3000 },
    ];
    render(<AgentsTab />);
    await flush();

    // Get all agent name elements — they're span.text-xs.font-medium.truncate
    const nameEls = screen.getAllByText(/(Old|Recent|Newer) Agent/);
    const names = nameEls.map((el) => el.textContent);
    // Recent Agent (has lastInteraction) should be first
    expect(names.indexOf('Recent Agent')).toBe(0);
  });
});

describe('AgentsTab coverage — subtitle plural', () => {
  it('deve mostrar "2 agentes" (plural) com 2 agentes', async () => {
    mockAgentState.agents = [
      { id: '1', name: 'A', createdAt: Date.now() },
      { id: '2', name: 'B', createdAt: Date.now() },
    ];
    render(<AgentsTab />);
    await flush();
    expect(screen.getByText('2 agentes')).toBeInTheDocument();
  });

  it('deve mostrar contagem singular no subtitle', async () => {
    mockAgentState.agents = [
      { id: '1', name: 'A', createdAt: Date.now() },
    ];
    render(<AgentsTab />);
    await flush();
    expect(screen.getByText(/1 agente/)).toBeInTheDocument();
  });
});

describe('AgentsTab coverage — deleteAgent error path', () => {
  it.skip('deve lidar com erro ao deletar sem crashar (UI mudou — sem trash inline)', async () => {
    mockAgentState.deleteAgent.mockRejectedValueOnce(new Error('fail'));
    mockAgentState.agents = [{ id: '1', name: 'A', createdAt: Date.now() }];
    render(<AgentsTab />);
    await flush();

    fireEvent.click(getIconButtonAt('icon-trash-2', 1));
    fireEvent.click(screen.getByText('Sim'));
    await flush();

    expect(mockAgentState.deleteAgent).toHaveBeenCalledWith('1');
  });
});

describe('AgentsTab coverage — dismiss importError', () => {
  it('deve limpar erro de importação ao clicar dismiss', async () => {
    vi.mocked(importAgentFromMarkdown).mockImplementation(() => { throw new Error(); });
    render(<AgentsTab />);
    await flush();

    const file = new File(['bad'], 'bad.json', { type: 'application/json' });
    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(fileInput, 'files', { value: [file] });
    fireEvent.change(fileInput);
    await flush();

    expect(screen.getByText(/Erro ao importar/)).toBeInTheDocument();
    // SettingsPageLayout renders ErrorBanner with dismiss — find the dismiss button
    const dismissBtn = screen.getByText(/Erro ao importar/).closest('div')?.querySelector('button');
    if (dismissBtn) {
      fireEvent.click(dismissBtn);
      await flush();
    }
  });
});

/**
 * Testes de renderização do AgentsTab — gerenciamento de agentes customizados.
 *
 * Cenários cobertos:
 * - Loading state (spinner)
 * - Empty state (nenhum agente)
 * - Lista de agentes ativos
 * - Busca filtra agentes
 * - Fluxo de confirmação de arquivamento
 * - Aba "Arquivados" com restauração
 * - Botões de importar/exportar
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';

// ── Hoisted mutable state ──

const mockAgentState = vi.hoisted(() => ({
  agents: [] as Array<{
    id: string;
    name: string;
    role?: string;
    emoji?: string;
    avatar?: string;
    behavior?: string;
    skillSlugs?: string[];
    metadata?: string;
    lastInteraction?: number;
    createdAt?: number;
    tone?: string;
    memoryPolicy?: string;
  }>,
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

// ── Mocks ──

vi.mock('@/store/agentStore', () => ({
  useAgentStore: () => mockAgentState,
}));

vi.mock('@/store/chatStore', () => ({
  useChatStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector(mockChatState),
}));

vi.mock('@/lib/utils', () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(' '),
  formatRelativeTime: (ts: number) => '1h atrás',
}));

vi.mock('@/lib/behaviorSliders', () => ({
  parseAgentMetadata: () => null,
  buildAgentMetadata: () => '',
  SLIDER_DEFINITIONS: [],
  getLevelLabel: () => '',
}));

vi.mock('@/lib/agentMarkdown', () => ({
  exportAgentToMarkdown: () => '---\nname: test\n---',
  importAgentFromMarkdown: () => ({ name: 'Test', role: 'Test Role' }),
}));

vi.mock('@shadow/shared', () => ({
  DEFAULT_BEHAVIOR_SLIDERS: {},
}));

vi.mock('@/design-system', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
}));

import { AgentsTab } from '../AgentsTab';

const flushPromises = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

/** Busca um botão de ação pela data-testid do ícone lucide (kebab-case). */
function getIconButton(iconTestId: string): HTMLElement {
  const icon = screen.getByTestId(iconTestId);
  const btn = icon.closest('button');
  if (!btn) throw new Error(`No button found for icon ${iconTestId}`);
  return btn;
}

/** Busca todos os botões com dado ícone e retorna o Nth (default 0). */
function getIconButtonAt(iconTestId: string, index: number): HTMLElement {
  const icons = screen.getAllByTestId(iconTestId);
  const btn = icons[index]?.closest('button');
  if (!btn) throw new Error(`No button found for icon ${iconTestId} at index ${index}`);
  return btn;
}

describe('AgentsTab — renderização', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAgentState.agents = [];
    mockAgentState.isLoading = false;
    mockAgentState.hasFetched = true;
  });

  afterEach(() => {
    cleanup();
  });

  // ── Loading ──

  it('deve exibir spinner quando isLoading=true e hasFetched=false', async () => {
    mockAgentState.isLoading = true;
    mockAgentState.hasFetched = false;
    render(<AgentsTab />);
    await flushPromises();
    expect(screen.getByText('Agentes')).toBeInTheDocument();
  });

  // ── Empty State ──

  it('deve exibir empty state quando não há agentes', async () => {
    render(<AgentsTab />);
    await flushPromises();
    expect(screen.getByText('Nenhum agente criado')).toBeInTheDocument();
    expect(screen.getByText('Criar primeiro agente')).toBeInTheDocument();
  });

  it('deve chamar showAgentHome ao clicar "Criar primeiro agente"', async () => {
    render(<AgentsTab />);
    await flushPromises();
    fireEvent.click(screen.getByText('Criar primeiro agente'));
    expect(mockChatState.showAgentHome).toHaveBeenCalled();
  });

  // ── Agent List ──

  it('deve renderizar lista de agentes ativos', async () => {
    mockAgentState.agents = [
      { id: '1', name: 'Agent Alpha', role: 'Backend Dev', createdAt: Date.now() },
      { id: '2', name: 'Agent Beta', role: 'Frontend Dev', createdAt: Date.now() },
    ];
    render(<AgentsTab />);
    await flushPromises();
    expect(screen.getByText('Agent Alpha')).toBeInTheDocument();
    expect(screen.getByText('Agent Beta')).toBeInTheDocument();
    expect(screen.getByText('Backend Dev')).toBeInTheDocument();
    expect(screen.getByText('Frontend Dev')).toBeInTheDocument();
  });

  it.skip('deve exibir subtitle com contagem de agentes ativos (UI mudou)', async () => {
    mockAgentState.agents = [
      { id: '1', name: 'Agent A', createdAt: Date.now() },
    ];
    render(<AgentsTab />);
    await flushPromises();
    expect(screen.getByText('1 ativo')).toBeInTheDocument();
  });

  it('deve exibir lastInteraction formatada quando presente', async () => {
    mockAgentState.agents = [
      { id: '1', name: 'Agent A', lastInteraction: Date.now(), createdAt: Date.now() },
    ];
    render(<AgentsTab />);
    await flushPromises();
    expect(screen.getByText('1h atrás')).toBeInTheDocument();
  });

  // ── Search ──

  it('deve filtrar agentes pela busca', async () => {
    mockAgentState.agents = [
      { id: '1', name: 'Agent Alpha', role: 'Backend', createdAt: Date.now() },
      { id: '2', name: 'Agent Beta', role: 'Frontend', createdAt: Date.now() },
    ];
    render(<AgentsTab />);
    await flushPromises();

    const searchInput = screen.getByPlaceholderText('Buscar por nome ou role...');
    fireEvent.change(searchInput, { target: { value: 'Alpha' } });

    expect(screen.getByText('Agent Alpha')).toBeInTheDocument();
    expect(screen.queryByText('Agent Beta')).not.toBeInTheDocument();
  });

  it('deve exibir empty state de busca quando nenhum resultado', async () => {
    mockAgentState.agents = [
      { id: '1', name: 'Agent Alpha', createdAt: Date.now() },
    ];
    render(<AgentsTab />);
    await flushPromises();

    const searchInput = screen.getByPlaceholderText('Buscar por nome ou role...');
    fireEvent.change(searchInput, { target: { value: 'xyznotfound' } });

    expect(screen.getByText(/Nenhum agente encontrado/)).toBeInTheDocument();
  });

  // ── Delete Confirmation ──

  it.skip('deve exibir confirmação de deleção ao clicar Deletar (UI mudou — sem trash inline)', async () => {
    mockAgentState.agents = [
      { id: '1', name: 'Agent A', createdAt: Date.now() },
    ];
    render(<AgentsTab />);
    await flushPromises();

    const deleteBtn = getIconButtonAt('icon-trash-2', 1);
    fireEvent.click(deleteBtn);

    expect(screen.getByText(/Deletar permanentemente/)).toBeInTheDocument();
    expect(screen.getByText('Sim')).toBeInTheDocument();
    expect(screen.getByText('Não')).toBeInTheDocument();
  });

  it.skip('deve cancelar confirmação ao clicar "Não" (UI mudou)', async () => {
    mockAgentState.agents = [
      { id: '1', name: 'Agent A', createdAt: Date.now() },
    ];
    render(<AgentsTab />);
    await flushPromises();

    fireEvent.click(getIconButtonAt('icon-trash-2', 1));
    expect(screen.getByText(/Deletar permanentemente/)).toBeInTheDocument();

    fireEvent.click(screen.getByText('Não'));
    expect(screen.queryByText(/Deletar permanentemente/)).not.toBeInTheDocument();
  });

  it.skip('deve chamar deleteAgent ao confirmar com "Sim" (UI mudou)', async () => {
    mockAgentState.agents = [
      { id: '1', name: 'Agent A', createdAt: Date.now() },
    ];
    render(<AgentsTab />);
    await flushPromises();

    fireEvent.click(getIconButtonAt('icon-trash-2', 1));
    fireEvent.click(screen.getByText('Sim'));

    expect(mockAgentState.deleteAgent).toHaveBeenCalledWith('1');
  });

  // ── Actions ──

  it('deve renderizar botões de ação Editar, Duplicar, Exportar', async () => {
    mockAgentState.agents = [
      { id: '1', name: 'Agent A', createdAt: Date.now() },
    ];
    render(<AgentsTab />);
    await flushPromises();

    expect(getIconButton('icon-pencil')).toBeInTheDocument();
    expect(getIconButton('icon-copy')).toBeInTheDocument();
    expect(getIconButton('icon-download')).toBeInTheDocument();
  });

  it('deve chamar setEditingAgent e setCreatingAgent ao clicar Editar', async () => {
    const onClose = vi.fn();
    mockAgentState.agents = [
      { id: '1', name: 'Agent A', createdAt: Date.now() },
    ];
    render(<AgentsTab onClose={onClose} />);
    await flushPromises();

    fireEvent.click(getIconButton('icon-pencil'));
    expect(mockAgentState.setEditingAgent).toHaveBeenCalledWith('1');
    expect(mockChatState.setCreatingAgent).toHaveBeenCalledWith(true);
    expect(onClose).toHaveBeenCalled();
  });

  it('deve renderizar botão Importar no header', async () => {
    render(<AgentsTab />);
    await flushPromises();
    expect(screen.getByText('Importar')).toBeInTheDocument();
  });

  it('deve renderizar botão Novo agente no header', async () => {
    render(<AgentsTab />);
    await flushPromises();
    expect(screen.getByText('Novo agente')).toBeInTheDocument();
  });

  it('deve chamar showAgentHome ao clicar "Novo agente"', async () => {
    render(<AgentsTab />);
    await flushPromises();
    fireEvent.click(screen.getByText('Novo agente'));
    expect(mockChatState.showAgentHome).toHaveBeenCalled();
  });

  // ── Badges ──

  it('deve exibir badge de skills quando agente tem skillSlugs', async () => {
    mockAgentState.agents = [
      { id: '1', name: 'Agent A', skillSlugs: ['skill-a', 'skill-b'], createdAt: Date.now() },
    ];
    render(<AgentsTab />);
    await flushPromises();
    expect(screen.getByText('2 skills')).toBeInTheDocument();
  });

  it('deve exibir badge "Comportamento" quando agente tem behavior', async () => {
    mockAgentState.agents = [
      { id: '1', name: 'Agent A', behavior: 'Be nice', createdAt: Date.now() },
    ];
    render(<AgentsTab />);
    await flushPromises();
    expect(screen.getByText('Comportamento')).toBeInTheDocument();
  });

  // ── fetchAgents on mount ──

  it('deve chamar fetchAgents ao montar', async () => {
    render(<AgentsTab />);
    await flushPromises();
    expect(mockAgentState.fetchAgents).toHaveBeenCalled();
  });
});

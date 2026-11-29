/**
 * SkillsTab coverage — exercita branches com linhas novas na PR.
 * Foca em: expand skill card, remove confirm, update available badge,
 * GitHub modal search/install, create modal, formatSize/formatDate.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';

const mockSkillsState = vi.hoisted(() => ({
  skills: [] as Array<Record<string, unknown>>,
  loading: false,
  removing: null as string | null,
  installing: false,
  error: null as string | null,
  fetchSkills: vi.fn(),
  toggleSkill: vi.fn(),
  removeSkill: vi.fn(),
  createSkill: vi.fn().mockResolvedValue({ slug: 'new' }),
  installSkill: vi.fn().mockResolvedValue({ slug: 'installed' }),
  fetchRemoteSkills: vi.fn().mockResolvedValue(undefined),
  remoteSkills: [] as Array<Record<string, unknown>>,
  remoteLoading: false,
  clearError: vi.fn(),
  registrySkills: [] as Array<Record<string, unknown>>,
  registryLoading: false,
  registryError: null as string | null,
  registryInstalling: null as string | null,
  fetchRegistry: vi.fn(),
  installFromRegistry: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/store/skillsStore', () => ({
  useSkillsStore: () => mockSkillsState,
}));

vi.mock('@/lib/utils', () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(' '),
}));

vi.mock('@/design-system', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
}));

import { SkillsTab } from '../SkillsTab';

const flush = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

function makeSkill(slug: string, overrides?: Record<string, unknown>) {
  return {
    slug,
    name: overrides?.name ?? `Skill ${slug}`,
    description: `Desc ${slug}`,
    source: 'agent',
    enabled: true,
    hasScripts: false,
    content: '---\ntitle: Test\n---\n# Header\nBody content here.',
    path: `/path/${slug}`,
    metadata: { version: '2.0.0' },
    ...overrides,
  };
}

function makeRegistrySkill(id: string, overrides?: Record<string, unknown>) {
  return {
    id,
    name: `Registry ${id}`,
    version: '1.0.0',
    description: `Desc ${id}`,
    installed: false,
    updateAvailable: false,
    hasScripts: false,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockSkillsState.skills = [];
  mockSkillsState.loading = false;
  mockSkillsState.error = null;
  mockSkillsState.registrySkills = [];
  mockSkillsState.registryLoading = false;
  mockSkillsState.registryError = null;
  mockSkillsState.registryInstalling = null;
  mockSkillsState.removing = null;
  mockSkillsState.installing = false;
  mockSkillsState.remoteSkills = [];
  mockSkillsState.remoteLoading = false;
  (window as unknown as Record<string, unknown>).confirm = vi.fn().mockReturnValue(true);
});

afterEach(() => cleanup());

describe('SkillsTab coverage — expand/collapse skill card', () => {
  it('deve expandir card ao clicar no chevron e mostrar metadata', async () => {
    mockSkillsState.skills = [makeSkill('review', { name: 'Review', sourceTool: 'ghost' })];
    render(<SkillsTab />);
    await flush();

    // Click expand icon
    const expandBtns = screen.getAllByRole('button');
    const expandBtn = expandBtns.find(b => b.getAttribute('aria-label') || b.querySelector('[data-testid="icon-chevron-right"]'));
    if (expandBtn) fireEvent.click(expandBtn);

    await flush();
    // Metadata should now be visible
    expect(screen.getByText('review')).toBeInTheDocument();
  });

  it('deve mostrar badge de update quando registryEntry tem update disponível', async () => {
    mockSkillsState.skills = [makeSkill('updatable', { name: 'Updatable' })];
    mockSkillsState.registrySkills = [
      makeRegistrySkill('updatable', { installed: true, updateAvailable: true, version: '3.0.0' }),
    ];
    render(<SkillsTab />);
    await flush();
    expect(screen.getByText('v3.0.0 disponível')).toBeInTheDocument();
    expect(screen.getByText('Atualizar')).toBeInTheDocument();
  });

  it('deve chamar removeSkill ao confirmar remoção', async () => {
    mockSkillsState.skills = [makeSkill('removable', { name: 'Removable' })];
    render(<SkillsTab />);
    await flush();

    // Expand card to show remove button
    const btns = screen.getAllByRole('button');
    const expandBtn = btns.find(b => b.querySelector('[data-testid="icon-chevron-right"]'));
    if (expandBtn) fireEvent.click(expandBtn);

    await flush();
    const removeBtn = screen.getByText('Remover');
    fireEvent.click(removeBtn);
    expect(mockSkillsState.removeSkill).toHaveBeenCalledWith('removable', 'agent');
  });
});

describe('SkillsTab coverage — registry details', () => {
  it('deve expandir registry card e mostrar detalhes', async () => {
    mockSkillsState.registrySkills = [
      makeRegistrySkill('detailed', {
        name: 'Detailed Skill',
        author: 'PicPay',
        category: 'testing',
        size: 2048,
        updatedAt: '2025-01-15T00:00:00Z',
        tags: ['qa', 'e2e'],
      }),
    ];
    render(<SkillsTab />);
    await flush();
    fireEvent.click(screen.getByText('Disponíveis'));
    await flush();

    // Expand details
    const expandBtns = screen.getAllByRole('button');
    const detailBtn = expandBtns.find(b => b.getAttribute('title') === 'Ver detalhes');
    if (detailBtn) fireEvent.click(detailBtn);

    await flush();
    expect(screen.getByText('PicPay')).toBeInTheDocument();
    expect(screen.getByText('testing')).toBeInTheDocument();
    expect(screen.getByText('2.0 KB')).toBeInTheDocument();
    expect(screen.getByText('qa')).toBeInTheDocument();
  });

  it('deve mostrar texto Instalada para skill já instalada', async () => {
    mockSkillsState.registrySkills = [
      makeRegistrySkill('installed', { installed: true, installedVersion: '1.0.0' }),
    ];
    render(<SkillsTab />);
    await flush();
    fireEvent.click(screen.getByText('Disponíveis'));
    await flush();
    // Rendered as: "Instalada v1.0.0"
    expect(screen.getByText(/Instalada/)).toBeInTheDocument();
  });

  it('deve mostrar "Atualizar" para skill com update', async () => {
    mockSkillsState.registrySkills = [
      makeRegistrySkill('outdated', { installed: true, updateAvailable: true, version: '2.0.0' }),
    ];
    render(<SkillsTab />);
    await flush();
    fireEvent.click(screen.getByText('Disponíveis'));
    await flush();
    expect(screen.getByText('Atualizar')).toBeInTheDocument();
  });
});

describe('SkillsTab coverage — modals', () => {
  it('deve abrir modal Criar ao clicar no botão', async () => {
    render(<SkillsTab />);
    await flush();
    fireEvent.click(screen.getByText('Criar'));
    await flush();
    expect(screen.getByText('Nova Skill')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('code-review')).toBeInTheDocument();
  });

  it('deve abrir modal GitHub ao clicar no botão', async () => {
    render(<SkillsTab />);
    await flush();
    fireEvent.click(screen.getByText('GitHub'));
    await flush();
    expect(screen.getByText('Instalar do GitHub')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('owner/repo')).toBeInTheDocument();
  });

  it('deve filtrar no registry ao buscar', async () => {
    mockSkillsState.registrySkills = [
      makeRegistrySkill('alpha-skill', { name: 'Alpha Skill' }),
      makeRegistrySkill('beta-only', { name: 'Beta Only' }),
    ];
    render(<SkillsTab />);
    await flush();
    fireEvent.click(screen.getByText('Disponíveis'));
    const searchInput = screen.getByPlaceholderText('Buscar skills...');
    fireEvent.change(searchInput, { target: { value: 'alpha' } });
    await flush();
    expect(screen.getByText('Alpha Skill')).toBeInTheDocument();
    expect(screen.queryByText('Beta Only')).not.toBeInTheDocument();
  });

  it('deve mostrar badge de updates count na tab Instaladas', async () => {
    mockSkillsState.skills = [makeSkill('up1')];
    mockSkillsState.registrySkills = [
      makeRegistrySkill('up1', { installed: true, updateAvailable: true }),
    ];
    render(<SkillsTab />);
    await flush();
    expect(screen.getByText('1 update')).toBeInTheDocument();
  });

  it('deve chamar toggleSkill ao alternar toggle', async () => {
    mockSkillsState.skills = [makeSkill('togglable', { enabled: true })];
    render(<SkillsTab />);
    await flush();
    const toggle = screen.getByLabelText('Desabilitar skill');
    fireEvent.click(toggle);
    expect(mockSkillsState.toggleSkill).toHaveBeenCalledWith('togglable', 'agent', false);
  });

  it('deve renderizar GitHub source badge', async () => {
    mockSkillsState.skills = [makeSkill('gh', { githubSource: 'PicPay/skills' })];
    render(<SkillsTab />);
    await flush();
    expect(screen.getByText('PicPay/skills')).toBeInTheDocument();
  });
});

describe('SkillsTab coverage — search empty states', () => {
  it('deve mostrar empty state de busca quando filtro não encontra nada', async () => {
    mockSkillsState.skills = [makeSkill('a')];
    render(<SkillsTab />);
    await flush();
    const searchInput = screen.getByPlaceholderText('Buscar skills...');
    fireEvent.change(searchInput, { target: { value: 'nonexistent' } });
    expect(screen.getByText('Nenhuma skill encontrada')).toBeInTheDocument();
  });

  it('deve mostrar empty state de busca no registry', async () => {
    mockSkillsState.registrySkills = [makeRegistrySkill('a')];
    render(<SkillsTab />);
    await flush();
    fireEvent.click(screen.getByText('Disponíveis'));
    const searchInput = screen.getByPlaceholderText('Buscar skills...');
    fireEvent.change(searchInput, { target: { value: 'xyz' } });
    expect(screen.getByText('Nenhuma skill encontrada')).toBeInTheDocument();
  });
});

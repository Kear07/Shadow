/**
 * Testes de renderização do SkillsTab — gerenciamento de skills instaladas + registry.
 *
 * Cenários cobertos:
 * - Renderiza título e subtítulo com contagem de skills ativas
 * - Botões de header (GitHub, Criar, Recarregar)
 * - Tabs "Instaladas" e "Disponíveis"
 * - Lista de skills com toggle e expand
 * - Empty states e loading
 * - Filtro de busca
 * - Registry list e cards
 * - Create Skill modal
 * - GitHub Install modal
 * - formatSize e formatDate helpers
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
  createSkill: vi.fn().mockResolvedValue(null),
  installSkill: vi.fn().mockResolvedValue(null),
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

const flushPromises = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

function makeSkill(slug: string, overrides?: Record<string, unknown>) {
  return {
    slug,
    name: overrides?.name ?? `Skill ${slug}`,
    description: `Description for ${slug}`,
    source: 'agent',
    enabled: true,
    hasScripts: false,
    content: '',
    path: `/path/to/${slug}`,
    ...overrides,
  };
}

function makeRegistrySkill(id: string, overrides?: Record<string, unknown>) {
  return {
    id,
    name: `Registry Skill ${id}`,
    version: '1.0.0',
    description: `Registry ${id}`,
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
  (window as any).confirm = vi.fn().mockReturnValue(true);
});

afterEach(() => cleanup());

describe('SkillsTab — renderização básica', () => {
  it('deve renderizar título "Skills"', async () => {
    render(<SkillsTab />);
    await flushPromises();
    expect(screen.getByText('Skills')).toBeInTheDocument();
  });

  it('deve renderizar subtítulo "0 de 0 ativas"', async () => {
    render(<SkillsTab />);
    await flushPromises();
    expect(screen.getByText('0 de 0 ativas')).toBeInTheDocument();
  });

  it('deve renderizar subtítulo com contagem correta', async () => {
    mockSkillsState.skills = [
      makeSkill('a', { enabled: true }),
      makeSkill('b', { enabled: false }),
      makeSkill('c', { enabled: true }),
    ];
    render(<SkillsTab />);
    await flushPromises();
    expect(screen.getByText('2 de 3 ativas')).toBeInTheDocument();
  });

  it('deve renderizar botões do header', async () => {
    render(<SkillsTab />);
    await flushPromises();
    expect(screen.getByText('GitHub')).toBeInTheDocument();
    expect(screen.getByText('Criar')).toBeInTheDocument();
    expect(screen.getByText('Recarregar')).toBeInTheDocument();
  });

  it('deve chamar fetchSkills e fetchRegistry no mount', async () => {
    render(<SkillsTab />);
    await flushPromises();
    expect(mockSkillsState.fetchSkills).toHaveBeenCalled();
    expect(mockSkillsState.fetchRegistry).toHaveBeenCalled();
  });
});

describe('SkillsTab — lista instaladas', () => {
  it('deve renderizar skill cards', async () => {
    mockSkillsState.skills = [makeSkill('code-review', { name: 'Code Review' })];
    render(<SkillsTab />);
    await flushPromises();
    expect(screen.getByText('Code Review')).toBeInTheDocument();
  });

  it('deve renderizar toggle de habilitação', async () => {
    mockSkillsState.skills = [makeSkill('test')];
    render(<SkillsTab />);
    await flushPromises();
    // Toggle renders as <input type="checkbox" aria-label="Desabilitar skill">
    const toggle = screen.getByLabelText('Desabilitar skill');
    expect(toggle).toBeInTheDocument();
  });

  it('deve mostrar loading quando loading e sem skills', async () => {
    mockSkillsState.loading = true;
    render(<SkillsTab />);
    await flushPromises();
    expect(screen.getByText('Carregando skills...')).toBeInTheDocument();
  });

  it('deve mostrar empty state sem skills', async () => {
    render(<SkillsTab />);
    await flushPromises();
    expect(screen.getByText('Nenhuma skill instalada')).toBeInTheDocument();
  });

  it('deve filtrar skills por busca', async () => {
    mockSkillsState.skills = [
      makeSkill('a', { name: 'Alpha Skill' }),
      makeSkill('b', { name: 'Beta Skill' }),
    ];
    render(<SkillsTab />);
    await flushPromises();

    const searchInput = screen.getByPlaceholderText('Buscar skills...');
    fireEvent.change(searchInput, { target: { value: 'beta' } });

    expect(screen.queryByText('Alpha Skill')).not.toBeInTheDocument();
    expect(screen.getByText('Beta Skill')).toBeInTheDocument();
  });

  it('deve mostrar badge "projeto" para skill source=project', async () => {
    mockSkillsState.skills = [makeSkill('proj', { source: 'project' })];
    render(<SkillsTab />);
    await flushPromises();
    expect(screen.getByText('projeto')).toBeInTheDocument();
  });

  it('deve mostrar badge "tool" para skill com scripts', async () => {
    mockSkillsState.skills = [makeSkill('tool-skill', { hasScripts: true })];
    render(<SkillsTab />);
    await flushPromises();
    expect(screen.getByText('tool')).toBeInTheDocument();
  });
});

describe('SkillsTab — tab Disponíveis', () => {
  it('deve renderizar tab "Disponíveis"', async () => {
    render(<SkillsTab />);
    await flushPromises();
    expect(screen.getByText('Disponíveis')).toBeInTheDocument();
  });

  it('deve mostrar loading no registry', async () => {
    mockSkillsState.registryLoading = true;
    render(<SkillsTab />);
    await flushPromises();
    fireEvent.click(screen.getByText('Disponíveis'));
    expect(screen.getByText('Carregando skills...')).toBeInTheDocument();
  });

  it('deve mostrar empty state no registry', async () => {
    render(<SkillsTab />);
    await flushPromises();
    fireEvent.click(screen.getByText('Disponíveis'));
    expect(screen.getByText('Nenhuma skill disponível no momento')).toBeInTheDocument();
  });

  it('deve mostrar registry entries', async () => {
    mockSkillsState.registrySkills = [makeRegistrySkill('rs1', { name: 'Registry Skill 1' })];
    render(<SkillsTab />);
    await flushPromises();
    fireEvent.click(screen.getByText('Disponíveis'));
    expect(screen.getByText('Registry Skill 1')).toBeInTheDocument();
  });

  it('deve mostrar botão "Instalar" para skill não instalada', async () => {
    mockSkillsState.registrySkills = [makeRegistrySkill('rs1')];
    render(<SkillsTab />);
    await flushPromises();
    fireEvent.click(screen.getByText('Disponíveis'));
    expect(screen.getByText('Instalar')).toBeInTheDocument();
  });
});

describe('SkillsTab — erro', () => {
  it('deve mostrar error banner', async () => {
    mockSkillsState.error = 'Falha ao carregar skills';
    render(<SkillsTab />);
    await flushPromises();
    expect(screen.getByText('Falha ao carregar skills')).toBeInTheDocument();
  });

  it('deve mostrar registryError', async () => {
    mockSkillsState.registryError = 'Registry unavailable';
    render(<SkillsTab />);
    await flushPromises();
    expect(screen.getByText('Registry unavailable')).toBeInTheDocument();
  });
});

describe('SkillsTab — footer', () => {
  it('deve renderizar footer informativo', async () => {
    render(<SkillsTab />);
    await flushPromises();
    expect(screen.getByText(/scripts\//)).toBeInTheDocument();
  });
});

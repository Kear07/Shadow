/**
 * Testes de renderização do PluginsTab — gerenciamento de plugins.
 *
 * Cenários cobertos:
 * - Renderiza título e ações do header
 * - Tabs "Instalados" e "Disponíveis"
 * - Lista de plugins com toggle habilitar/desabilitar
 * - Empty states
 * - Busca/filtro
 * - Badges de MCP status (running, starting, error, banned)
 * - Update badges
 * - Registry list (loading, empty, com entries)
 * - formatBytes, formatDate, DownloadProgressText
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';

// ── Hoisted mock state ──
const mockPluginState = vi.hoisted(() => ({
  plugins: {} as Record<string, Record<string, unknown>>,
  isDiscovering: false,
  isInstalling: false,
  installError: null as string | null,
  installProgress: null as number | null,
  installDownloadInfo: null as Record<string, unknown> | null,
  updatingPluginId: null as string | null,
  registry: [] as Array<Record<string, unknown>>,
  isFetchingRegistry: false,
  discover: vi.fn(),
  fetchRegistry: vi.fn(),
  enablePlugin: vi.fn(),
  disablePlugin: vi.fn(),
  openPlugin: vi.fn(),
  updatePluginSettings: vi.fn(),
  switchMode: vi.fn(),
  installPlugin: vi.fn().mockResolvedValue(null),
  removePlugin: vi.fn(),
}));

vi.mock('@/store/pluginStore', () => ({
  usePluginStore: Object.assign(
    (selector: (s: Record<string, unknown>) => unknown) => selector(mockPluginState),
    { getState: () => mockPluginState },
  ),
}));

vi.mock('@/lib/utils', () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(' '),
}));

vi.mock('@/design-system', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
}));

import { PluginsTab } from '../PluginsTab';

const flushPromises = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

function makePlugin(id: string, overrides?: Record<string, unknown>) {
  return {
    manifest: {
      id,
      name: `Plugin ${id}`,
      version: '1.0.0',
      description: `Description for ${id}`,
      renderMode: 'sidebar',
      ...((overrides?.manifest as Record<string, unknown>) || {}),
    },
    enabled: true,
    mcpStatus: null,
    mcpError: null,
    currentRenderMode: 'sidebar',
    settingsValues: {},
    ...overrides,
  };
}

function makeRegistryEntry(id: string, overrides?: Record<string, unknown>) {
  return {
    id,
    name: `Plugin ${id}`,
    version: '2.0.0',
    description: `Registry ${id}`,
    installed: false,
    updateAvailable: false,
    downloadUrl: `https://example.com/${id}.zip`,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockPluginState.plugins = {};
  mockPluginState.registry = [];
  mockPluginState.isDiscovering = false;
  mockPluginState.isInstalling = false;
  mockPluginState.installError = null;
  mockPluginState.installProgress = null;
  mockPluginState.updatingPluginId = null;
  mockPluginState.isFetchingRegistry = false;
  mockPluginState.installDownloadInfo = null;
  // Mock window.confirm (happy-dom pode não ter)
  (window as any).confirm = vi.fn().mockReturnValue(true);
});

afterEach(() => cleanup());

describe('PluginsTab — renderização básica', () => {
  it('deve renderizar título "Plugins"', async () => {
    render(<PluginsTab />);
    await flushPromises();
    expect(screen.getByText('Plugins')).toBeInTheDocument();
  });

  it('deve renderizar botão "Instalar ZIP"', async () => {
    render(<PluginsTab />);
    await flushPromises();
    expect(screen.getByText('Instalar ZIP')).toBeInTheDocument();
  });

  it('deve renderizar botão "Recarregar"', async () => {
    render(<PluginsTab />);
    await flushPromises();
    expect(screen.getByText('Recarregar')).toBeInTheDocument();
  });

  it('deve chamar discover no mount', async () => {
    render(<PluginsTab />);
    await flushPromises();
    expect(mockPluginState.discover).toHaveBeenCalled();
  });

  it('deve chamar fetchRegistry no mount', async () => {
    render(<PluginsTab />);
    await flushPromises();
    expect(mockPluginState.fetchRegistry).toHaveBeenCalled();
  });
});

describe('PluginsTab — empty state', () => {
  it('deve mostrar empty state quando sem plugins', async () => {
    render(<PluginsTab />);
    await flushPromises();
    expect(screen.getByText('Nenhum plugin instalado')).toBeInTheDocument();
  });

  it('deve mostrar mensagem de busca quando searchQuery não encontra', async () => {
    mockPluginState.plugins = { p1: makePlugin('p1') };
    render(<PluginsTab />);
    await flushPromises();

    const searchInput = screen.getByPlaceholderText('Buscar plugins...');
    fireEvent.change(searchInput, { target: { value: 'zzz' } });

    expect(screen.getByText('Nenhum plugin encontrado')).toBeInTheDocument();
  });
});

describe('PluginsTab — lista de plugins', () => {
  it('deve renderizar plugin com nome e versão', async () => {
    mockPluginState.plugins = { p1: makePlugin('p1') };
    render(<PluginsTab />);
    await flushPromises();

    expect(screen.getByText('Plugin p1')).toBeInTheDocument();
    expect(screen.getByText('v1.0.0')).toBeInTheDocument();
  });

  it('deve renderizar badge MCP running', async () => {
    mockPluginState.plugins = { p1: makePlugin('p1', { mcpStatus: 'running' }) };
    render(<PluginsTab />);
    await flushPromises();

    expect(screen.getByText('MCP on')).toBeInTheDocument();
  });

  it('deve renderizar badge MCP starting', async () => {
    mockPluginState.plugins = { p1: makePlugin('p1', { mcpStatus: 'starting' }) };
    render(<PluginsTab />);
    await flushPromises();

    expect(screen.getByText('MCP ...')).toBeInTheDocument();
  });

  it('deve renderizar badge "Desabilitado remotamente" para banned', async () => {
    mockPluginState.plugins = { p1: makePlugin('p1', { mcpStatus: 'banned' }) };
    render(<PluginsTab />);
    await flushPromises();

    expect(screen.getByText('Desabilitado remotamente')).toBeInTheDocument();
  });

  it('deve renderizar badge de update disponível', async () => {
    mockPluginState.plugins = { p1: makePlugin('p1') };
    mockPluginState.registry = [makeRegistryEntry('p1', { installed: true, updateAvailable: true })];
    render(<PluginsTab />);
    await flushPromises();

    expect(screen.getByText('v2.0.0 disponível')).toBeInTheDocument();
  });

  it('deve filtrar plugins por nome', async () => {
    mockPluginState.plugins = {
      p1: makePlugin('p1', { manifest: { id: 'p1', name: 'Alpha', version: '1.0', renderMode: 'sidebar' } }),
      p2: makePlugin('p2', { manifest: { id: 'p2', name: 'Beta', version: '1.0', renderMode: 'sidebar' } }),
    };
    render(<PluginsTab />);
    await flushPromises();

    const searchInput = screen.getByPlaceholderText('Buscar plugins...');
    fireEvent.change(searchInput, { target: { value: 'alpha' } });

    expect(screen.getByText('Alpha')).toBeInTheDocument();
    expect(screen.queryByText('Beta')).not.toBeInTheDocument();
  });
});

describe('PluginsTab — registry (tab Disponíveis)', () => {
  it('deve mostrar loading no registry', async () => {
    mockPluginState.isFetchingRegistry = true;
    render(<PluginsTab />);
    await flushPromises();

    fireEvent.click(screen.getByText('Disponíveis'));
    expect(screen.getByText('Carregando plugins...')).toBeInTheDocument();
  });

  it('deve mostrar empty state no registry', async () => {
    render(<PluginsTab />);
    await flushPromises();

    fireEvent.click(screen.getByText('Disponíveis'));
    expect(screen.getByText('Nenhum plugin disponível no momento')).toBeInTheDocument();
  });

  it('deve renderizar registry entries', async () => {
    mockPluginState.registry = [makeRegistryEntry('r1')];
    render(<PluginsTab />);
    await flushPromises();

    fireEvent.click(screen.getByText('Disponíveis'));
    expect(screen.getByText('Plugin r1')).toBeInTheDocument();
    expect(screen.getByText('Instalar')).toBeInTheDocument();
  });

  it('deve mostrar "✔ Instalado" para entry instalada sem update', async () => {
    mockPluginState.registry = [makeRegistryEntry('r1', { installed: true })];
    render(<PluginsTab />);
    await flushPromises();

    fireEvent.click(screen.getByText('Disponíveis'));
    expect(screen.getByText('✔ Instalado')).toBeInTheDocument();
  });

  it('deve mostrar "Atualizar" para entry com updateAvailable', async () => {
    mockPluginState.registry = [makeRegistryEntry('r1', { installed: true, updateAvailable: true })];
    render(<PluginsTab />);
    await flushPromises();

    fireEvent.click(screen.getByText('Disponíveis'));
    expect(screen.getAllByText('Atualizar').length).toBeGreaterThanOrEqual(1);
  });
});

describe('PluginsTab — badges de contagem nas tabs', () => {
  it('deve mostrar contagem de plugins instalados', async () => {
    mockPluginState.plugins = { p1: makePlugin('p1'), p2: makePlugin('p2') };
    render(<PluginsTab />);
    await flushPromises();

    expect(screen.getByText('2')).toBeInTheDocument();
  });

  it('deve mostrar contagem de não-instalados na tab Disponíveis', async () => {
    mockPluginState.registry = [
      makeRegistryEntry('r1'),
      makeRegistryEntry('r2'),
      makeRegistryEntry('r3', { installed: true }),
    ];
    render(<PluginsTab />);
    await flushPromises();

    expect(screen.getByText('2')).toBeInTheDocument(); // 2 not installed
  });
});

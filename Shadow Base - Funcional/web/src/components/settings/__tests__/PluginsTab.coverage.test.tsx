/**
 * PluginsTab coverage — exercita branches não cobertos pelos testes anteriores.
 *
 * Foco: InstallPluginModal (file + URL), PluginSettingsForm (todos os tipos),
 * PluginIcon (fallback e erro de imagem), formatBytes, DownloadProgressText,
 * handleRemove, handleInstallFromRegistry, expand/collapse, PluginCard expanded,
 * mode switch, mcpError, registry install error.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';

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

const flush = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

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
  (window as any).confirm = vi.fn().mockReturnValue(true);
});

afterEach(() => cleanup());

// ── Install Modal ──

describe('PluginsTab coverage — InstallPluginModal', () => {
  it('deve abrir modal ao clicar "Instalar ZIP"', async () => {
    render(<PluginsTab />);
    await flush();
    fireEvent.click(screen.getByText('Instalar ZIP'));
    expect(screen.getByText('Instalar plugin')).toBeInTheDocument();
    expect(screen.getByText('Arquivo ZIP')).toBeInTheDocument();
    expect(screen.getByText('URL')).toBeInTheDocument();
  });

  it('deve alternar para tab URL no modal', async () => {
    render(<PluginsTab />);
    await flush();
    fireEvent.click(screen.getByText('Instalar ZIP'));
    fireEvent.click(screen.getByText('URL'));
    expect(screen.getByPlaceholderText('https://example.com/meu-plugin.zip')).toBeInTheDocument();
  });

  it('deve submeter URL ao pressionar Enter', async () => {
    mockPluginState.installPlugin.mockResolvedValue({ id: 'test' });
    render(<PluginsTab />);
    await flush();
    fireEvent.click(screen.getByText('Instalar ZIP'));
    fireEvent.click(screen.getByText('URL'));

    const urlInput = screen.getByPlaceholderText('https://example.com/meu-plugin.zip');
    fireEvent.change(urlInput, { target: { value: 'https://test.com/plugin.zip' } });
    fireEvent.keyDown(urlInput, { key: 'Enter' });
    await flush();

    expect(mockPluginState.installPlugin).toHaveBeenCalledWith('https://test.com/plugin.zip');
  });

  it('deve fechar modal ao clicar "Cancelar"', async () => {
    render(<PluginsTab />);
    await flush();
    fireEvent.click(screen.getByText('Instalar ZIP'));
    expect(screen.getByText('Instalar plugin')).toBeInTheDocument();

    // Botão Cancelar dentro do modal
    const cancelBtns = screen.getAllByText('Cancelar');
    fireEvent.click(cancelBtns[cancelBtns.length - 1]);
    await flush();
    // Modal should close (Dialog component hides content when open=false)
    expect(screen.queryByPlaceholderText('https://example.com/meu-plugin.zip')).not.toBeInTheDocument();
  });

  it('deve mostrar progress bar durante instalação no modal', async () => {
    mockPluginState.isInstalling = true;
    mockPluginState.installProgress = 42;

    render(<PluginsTab />);
    await flush();
    fireEvent.click(screen.getByText('Instalar ZIP'));

    expect(screen.getByText(/42%/)).toBeInTheDocument();
  });

  it('deve mostrar erro de instalação no modal', async () => {
    mockPluginState.installError = 'Download failed';

    render(<PluginsTab />);
    await flush();
    fireEvent.click(screen.getByText('Instalar ZIP'));

    expect(screen.getByText('Download failed')).toBeInTheDocument();
  });

  it('deve mostrar "Instalando..." quando progress >= 100 no modal', async () => {
    mockPluginState.isInstalling = true;
    mockPluginState.installProgress = 100;

    render(<PluginsTab />);
    await flush();
    fireEvent.click(screen.getByText('Instalar ZIP'));

    expect(screen.getAllByText('Instalando...').length).toBeGreaterThanOrEqual(1);
  });

  it('deve mostrar download info detalhado no modal', async () => {
    mockPluginState.isInstalling = true;
    mockPluginState.installProgress = 50;
    mockPluginState.installDownloadInfo = {
      downloaded: 5 * 1024 * 1024,
      total: 10 * 1024 * 1024,
      speed: 1024 * 1024,
    };

    render(<PluginsTab />);
    await flush();
    fireEvent.click(screen.getByText('Instalar ZIP'));

    expect(screen.getByText(/5\.0 MB.*10\.0 MB/)).toBeInTheDocument();
  });
});

// ── Plugin Card — expand, settings, mode switch ──

describe('PluginsTab coverage — PluginCard expanded', () => {
  it('deve expandir card e mostrar metadata', async () => {
    mockPluginState.plugins = {
      p1: makePlugin('p1', {
        manifest: {
          id: 'p1',
          name: 'TestPlugin',
          version: '1.0.0',
          description: 'Test',
          renderMode: 'sidebar',
          author: 'Author X',
          mcp: { transport: 'http', entry: 'server.js' },
          permissions: ['read', 'write'],
        },
      }),
    };
    render(<PluginsTab />);
    await flush();

    // Click expand
    const expandBtns = screen.getAllByRole('button');
    const expandBtn = expandBtns.find((b) =>
      b.querySelector('[data-testid="icon-chevron-right"]'),
    );
    if (expandBtn) fireEvent.click(expandBtn);
    await flush();

    expect(screen.getByText('Author X')).toBeInTheDocument();
    expect(screen.getByText(/http.*server\.js/)).toBeInTheDocument();
    expect(screen.getByText(/read, write/)).toBeInTheDocument();
  });

  it('deve mostrar mcpError quando presente', async () => {
    mockPluginState.plugins = {
      p1: makePlugin('p1', { mcpError: 'Connection failed' }),
    };
    render(<PluginsTab />);
    await flush();

    // Expand card
    const expandBtns = screen.getAllByRole('button');
    const expandBtn = expandBtns.find((b) =>
      b.querySelector('[data-testid="icon-chevron-right"]'),
    );
    if (expandBtn) fireEvent.click(expandBtn);
    await flush();

    expect(screen.getByText('Connection failed')).toBeInTheDocument();
  });

  it('deve mostrar seletor de modo para allowModeSwitch', async () => {
    mockPluginState.plugins = {
      p1: makePlugin('p1', {
        manifest: {
          id: 'p1',
          name: 'ModePlugin',
          version: '1.0.0',
          description: 'Test',
          renderMode: 'sidebar',
          allowModeSwitch: true,
        },
      }),
    };
    render(<PluginsTab />);
    await flush();

    // Expand
    const expandBtns = screen.getAllByRole('button');
    const expandBtn = expandBtns.find((b) =>
      b.querySelector('[data-testid="icon-chevron-right"]'),
    );
    if (expandBtn) fireEvent.click(expandBtn);
    await flush();

    expect(screen.getByText('Sidebar')).toBeInTheDocument();
    expect(screen.getByText('Janela')).toBeInTheDocument();
  });

  it('deve exibir botão Desinstalar ao expandir', async () => {
    mockPluginState.plugins = { p1: makePlugin('p1') };
    render(<PluginsTab />);
    await flush();

    const expandBtns = screen.getAllByRole('button');
    const expandBtn = expandBtns.find((b) =>
      b.querySelector('[data-testid="icon-chevron-right"]'),
    );
    if (expandBtn) fireEvent.click(expandBtn);
    await flush();

    expect(screen.getByText('Desinstalar')).toBeInTheDocument();
  });

  it('deve chamar removePlugin ao confirmar desinstalação', async () => {
    mockPluginState.plugins = { p1: makePlugin('p1') };
    render(<PluginsTab />);
    await flush();

    // Expand
    const expandBtns = screen.getAllByRole('button');
    const expandBtn = expandBtns.find((b) =>
      b.querySelector('[data-testid="icon-chevron-right"]'),
    );
    if (expandBtn) fireEvent.click(expandBtn);
    await flush();

    fireEvent.click(screen.getByText('Desinstalar'));
    await flush();

    expect(mockPluginState.removePlugin).toHaveBeenCalledWith('p1');
  });

  it('deve NÃO chamar removePlugin quando confirm=false', async () => {
    (window as any).confirm = vi.fn().mockReturnValue(false);
    mockPluginState.plugins = { p1: makePlugin('p1') };
    render(<PluginsTab />);
    await flush();

    const expandBtns = screen.getAllByRole('button');
    const expandBtn = expandBtns.find((b) =>
      b.querySelector('[data-testid="icon-chevron-right"]'),
    );
    if (expandBtn) fireEvent.click(expandBtn);
    await flush();

    fireEvent.click(screen.getByText('Desinstalar'));
    await flush();

    expect(mockPluginState.removePlugin).not.toHaveBeenCalled();
  });
});

// ── PluginSettingsForm ──

describe('PluginsTab coverage — PluginSettingsForm', () => {
  it('deve renderizar form com campos boolean, string, number, password, select', async () => {
    mockPluginState.plugins = {
      p1: makePlugin('p1', {
        manifest: {
          id: 'p1',
          name: 'SettingsPlugin',
          version: '1.0.0',
          description: 'Test',
          renderMode: 'sidebar',
          settings: [
            { key: 'enabled', label: 'Ativar', type: 'boolean' },
            { key: 'name', label: 'Nome', type: 'string', description: 'Seu nome' },
            { key: 'port', label: 'Porta', type: 'number' },
            { key: 'secret', label: 'Segredo', type: 'password' },
            {
              key: 'env', label: 'Ambiente', type: 'select',
              options: [{ value: 'dev', label: 'Dev' }, { value: 'prod', label: 'Prod' }],
            },
          ],
        },
        settingsValues: { enabled: true, name: 'Test', port: 3000, secret: 'abc', env: 'dev' },
      }),
    };
    render(<PluginsTab />);
    await flush();

    // Expand
    const expandBtns = screen.getAllByRole('button');
    const expandBtn = expandBtns.find((b) =>
      b.querySelector('[data-testid="icon-chevron-right"]'),
    );
    if (expandBtn) fireEvent.click(expandBtn);
    await flush();

    expect(screen.getByText('Configurações')).toBeInTheDocument();
    expect(screen.getByText('Ativar')).toBeInTheDocument();
    expect(screen.getByText('Nome')).toBeInTheDocument();
    expect(screen.getByText('Porta')).toBeInTheDocument();
    expect(screen.getByText('Segredo')).toBeInTheDocument();
    expect(screen.getByText('Ambiente')).toBeInTheDocument();
  });

  it('deve mostrar botão "Salvar configurações" quando form dirty', async () => {
    mockPluginState.plugins = {
      p1: makePlugin('p1', {
        manifest: {
          id: 'p1',
          name: 'SP',
          version: '1.0.0',
          description: 'Test',
          renderMode: 'sidebar',
          settings: [
            { key: 'name', label: 'Nome', type: 'string' },
          ],
        },
        settingsValues: { name: 'Old' },
      }),
    };
    render(<PluginsTab />);
    await flush();

    const expandBtns = screen.getAllByRole('button');
    const expandBtn = expandBtns.find((b) =>
      b.querySelector('[data-testid="icon-chevron-right"]'),
    );
    if (expandBtn) fireEvent.click(expandBtn);
    await flush();

    // Change value to make dirty
    const input = screen.getByDisplayValue('Old');
    fireEvent.change(input, { target: { value: 'New' } });

    expect(screen.getByText('Salvar configurações')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Salvar configurações'));
    expect(mockPluginState.updatePluginSettings).toHaveBeenCalledWith('p1', { name: 'New' });
  });
});

// ── MCP Error badge ──

describe('PluginsTab coverage — MCP error status', () => {
  it('deve renderizar badge MCP erro para status error', async () => {
    mockPluginState.plugins = {
      p1: makePlugin('p1', { mcpStatus: 'error' }),
    };
    render(<PluginsTab />);
    await flush();

    expect(screen.getByText('MCP erro')).toBeInTheDocument();
  });
});

// ── PluginIcon fallback ──

describe('PluginsTab coverage — PluginIcon', () => {
  it('deve renderizar fallback Puzzle quando sem icon', async () => {
    mockPluginState.plugins = {
      p1: makePlugin('p1', { manifest: { id: 'p1', name: 'NoIcon', version: '1.0.0', description: 'x', renderMode: 'sidebar' } }),
    };
    render(<PluginsTab />);
    await flush();
    // Puzzle icon é renderizado como SVG data-testid="icon-puzzle"
    expect(screen.getAllByTestId('icon-puzzle').length).toBeGreaterThanOrEqual(1);
  });

  it('deve renderizar img quando icon presente e usar fallback ao erro', async () => {
    mockPluginState.plugins = {
      p1: makePlugin('p1', {
        manifest: { id: 'p1', name: 'WithIcon', version: '1.0.0', description: 'x', renderMode: 'sidebar', icon: 'logo.png' },
      }),
    };
    render(<PluginsTab />);
    await flush();

    const imgs = document.querySelectorAll('img');
    const pluginImg = Array.from(imgs).find((img) => img.getAttribute('src')?.includes('logo.png'));
    expect(pluginImg).toBeTruthy();

    // Simula erro de carregamento
    fireEvent.error(pluginImg!);
    // Agora deve renderizar fallback Puzzle
    expect(screen.getAllByTestId('icon-puzzle').length).toBeGreaterThanOrEqual(1);
  });
});

// ── Registry card com changelog ──

describe('PluginsTab coverage — Registry card detalhes', () => {
  it('deve mostrar changelog icon/expandable quando updateAvailable', async () => {
    mockPluginState.registry = [
      makeRegistryEntry('r1', {
        installed: true,
        updateAvailable: true,
        changelog: 'Fixed bugs and improved performance',
      }),
    ];
    render(<PluginsTab />);
    await flush();
    fireEvent.click(screen.getByText('Disponíveis'));

    // O RegistryAvailableCard recebe expandable=true quando tem changelog+updateAvailable
    // mas expanded=false por default, então o chevron aparece mas o conteúdo não
    expect(screen.getByLabelText('Ver detalhes')).toBeInTheDocument();
  });

  it('deve mostrar autor e data na registry card metadata', async () => {
    mockPluginState.registry = [
      makeRegistryEntry('r2', {
        author: 'PicPay Team',
        size: 5 * 1024 * 1024,
        updatedAt: '2025-06-15T00:00:00Z',
      }),
    ];
    render(<PluginsTab />);
    await flush();
    fireEvent.click(screen.getByText('Disponíveis'));

    expect(screen.getByText(/PicPay Team/)).toBeInTheDocument();
    expect(screen.getByText(/5\.0 MB/)).toBeInTheDocument();
  });

  it('deve mostrar installError na registry list', async () => {
    mockPluginState.registry = [makeRegistryEntry('r1')];
    mockPluginState.installError = 'Network error';
    render(<PluginsTab />);
    await flush();
    fireEvent.click(screen.getByText('Disponíveis'));

    expect(screen.getByText('Network error')).toBeInTheDocument();
  });

  it('deve mostrar installedVersion no badge quando presente', async () => {
    mockPluginState.registry = [
      makeRegistryEntry('r1', { installed: true, installedVersion: '1.5.0' }),
    ];
    render(<PluginsTab />);
    await flush();
    fireEvent.click(screen.getByText('Disponíveis'));

    expect(screen.getByText('Instalado v1.5.0')).toBeInTheDocument();
  });
});

// ── Recarregar na aba Disponíveis ──

describe('PluginsTab coverage — Recarregar', () => {
  it('deve chamar discover e fetchRegistry ao clicar Recarregar na aba Disponíveis', async () => {
    render(<PluginsTab />);
    await flush();
    fireEvent.click(screen.getByText('Disponíveis'));
    await flush();

    vi.clearAllMocks();
    fireEvent.click(screen.getByText('Recarregar'));
    expect(mockPluginState.discover).toHaveBeenCalled();
    expect(mockPluginState.fetchRegistry).toHaveBeenCalled();
  });

  it('deve desabilitar botão Recarregar durante discovering', async () => {
    mockPluginState.isDiscovering = true;
    render(<PluginsTab />);
    await flush();
    const btn = screen.getByText('Recarregar').closest('button')!;
    expect(btn).toBeDisabled();
  });
});

// ── Update de plugin instalado ──

describe('PluginsTab coverage — update de plugin instalado', () => {
  it('deve mostrar botão Atualizar e progress ao atualizar', async () => {
    mockPluginState.plugins = { p1: makePlugin('p1') };
    mockPluginState.registry = [
      makeRegistryEntry('p1', { installed: true, updateAvailable: true }),
    ];
    mockPluginState.updatingPluginId = 'p1';
    mockPluginState.installProgress = 60;

    render(<PluginsTab />);
    await flush();

    expect(screen.getByText(/60%/)).toBeInTheDocument();
  });
});

// ── Open plugin button ──

describe('PluginsTab coverage — abrir plugin', () => {
  it('deve mostrar botão de abrir para plugin habilitado não-headless', async () => {
    mockPluginState.plugins = {
      p1: makePlugin('p1', {
        manifest: { id: 'p1', name: 'Openable', version: '1.0.0', description: 'x', renderMode: 'sidebar' },
      }),
    };
    render(<PluginsTab />);
    await flush();

    const openBtn = screen.getByTitle('Abrir plugin');
    expect(openBtn).toBeInTheDocument();
    fireEvent.click(openBtn);
    expect(mockPluginState.openPlugin).toHaveBeenCalledWith('p1');
  });

  it('NÃO deve mostrar botão de abrir para plugin headless', async () => {
    mockPluginState.plugins = {
      p1: makePlugin('p1', {
        manifest: { id: 'p1', name: 'Headless', version: '1.0.0', description: 'x', renderMode: 'headless' },
      }),
    };
    render(<PluginsTab />);
    await flush();
    expect(screen.queryByTitle('Abrir plugin')).not.toBeInTheDocument();
  });
});

// ── Search empty state text variations ──

describe('PluginsTab coverage — empty state variações', () => {
  it('deve mostrar mensagem correta de empty state com busca no registry', async () => {
    mockPluginState.registry = [makeRegistryEntry('r1')];
    render(<PluginsTab />);
    await flush();
    fireEvent.click(screen.getByText('Disponíveis'));

    const searchInput = screen.getByPlaceholderText('Buscar plugins...');
    fireEvent.change(searchInput, { target: { value: 'xyznotfound' } });

    expect(screen.getByText('Nenhum plugin encontrado')).toBeInTheDocument();
  });
});

// ── DownloadProgressText branches ──

describe('PluginsTab coverage — DownloadProgressText', () => {
  it('deve mostrar apenas velocidade quando total=0 mas speed>0', async () => {
    mockPluginState.isInstalling = true;
    mockPluginState.installProgress = 30;
    mockPluginState.installDownloadInfo = {
      downloaded: 0,
      total: 0,
      speed: 512 * 1024,
    };

    render(<PluginsTab />);
    await flush();
    fireEvent.click(screen.getByText('Instalar ZIP'));

    expect(screen.getByText(/512\.0 KB\/s/)).toBeInTheDocument();
  });

  it('deve mostrar fallback percent quando sem info', async () => {
    mockPluginState.isInstalling = true;
    mockPluginState.installProgress = 75;
    mockPluginState.installDownloadInfo = null;

    render(<PluginsTab />);
    await flush();
    fireEvent.click(screen.getByText('Instalar ZIP'));

    expect(screen.getByText(/75%/)).toBeInTheDocument();
  });
});

// ── handleInstallFromRegistry ──

describe('PluginsTab coverage — handleInstallFromRegistry', () => {
  it('deve chamar installPlugin e refresh ao instalar do registry', async () => {
    mockPluginState.installPlugin.mockResolvedValue({ id: 'r1' });
    mockPluginState.registry = [makeRegistryEntry('r1')];

    render(<PluginsTab />);
    await flush();
    fireEvent.click(screen.getByText('Disponíveis'));
    fireEvent.click(screen.getByText('Instalar'));
    await flush();

    expect(mockPluginState.installPlugin).toHaveBeenCalledWith(
      'https://example.com/r1.zip',
      'r1',
    );
  });

  it('NÃO deve instalar quando isInstalling=true', async () => {
    mockPluginState.isInstalling = true;
    mockPluginState.registry = [makeRegistryEntry('r1')];

    render(<PluginsTab />);
    await flush();
    fireEvent.click(screen.getByText('Disponíveis'));
    // Botão Instalar existe mas disabled
    const installBtn = screen.getByText('Instalar').closest('button')!;
    expect(installBtn).toBeDisabled();
  });
});

// ── Directory settings field ──

describe('PluginsTab coverage — directory field', () => {
  it('deve renderizar campo directory com botão de browse', async () => {
    mockPluginState.plugins = {
      p1: makePlugin('p1', {
        manifest: {
          id: 'p1',
          name: 'DirPlugin',
          version: '1.0.0',
          description: 'Test',
          renderMode: 'sidebar',
          settings: [
            { key: 'path', label: 'Caminho', type: 'directory' },
          ],
        },
        settingsValues: { path: '/test/dir' },
      }),
    };
    render(<PluginsTab />);
    await flush();

    // Expand
    const expandBtns = screen.getAllByRole('button');
    const expandBtn = expandBtns.find((b) =>
      b.querySelector('[data-testid="icon-chevron-right"]'),
    );
    if (expandBtn) fireEvent.click(expandBtn);
    await flush();

    expect(screen.getByDisplayValue('/test/dir')).toBeInTheDocument();
    expect(screen.getByTitle('Selecionar diretório')).toBeInTheDocument();
  });
});

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { silenceConsole } from '@/__tests__/suppress-console';
import type { PluginManifest, InstalledPlugin } from '@shadow/shared';

// ─── Mock fetch globally ────────────────────────────────────────────

const mockFetch = vi.fn();
vi.stubGlobal('fetch', mockFetch);

// ─── Mock Electron API ──────────────────────────────────────────────

const mockElectronAPI = {
  pluginDiscover: vi.fn(),
  pluginOpen: vi.fn(),
  pluginClose: vi.fn(),
  pluginToggle: vi.fn(),
  pluginSwitchMode: vi.fn(),
  pluginStartMcp: vi.fn(),
  pluginStopMcp: vi.fn(),
  pluginSend: vi.fn(),
  pluginGetSettings: vi.fn(),
  pluginSaveSettings: vi.fn(),
  pluginResolveBinary: vi.fn(),
  onPluginMessage: vi.fn(),
};

function makeManifest(overrides: Partial<PluginManifest> = {}): PluginManifest {
  return {
    id: 'test-plugin',
    name: 'Test Plugin',
    version: '1.0.0',
    description: 'A test plugin',
    renderMode: 'sidebar',
    ...overrides,
  };
}

function makeInstalledPlugin(overrides: Partial<InstalledPlugin> = {}): InstalledPlugin {
  return {
    manifest: makeManifest(),
    path: '',
    enabled: true, // new plugins enabled by default
    currentRenderMode: 'sidebar',
    mcpStatus: 'stopped',
    windowStatus: 'closed',
    ...overrides,
  } as InstalledPlugin;
}

// Stub globalThis.window so pluginStore's getPluginAPI() can find electronAPI
// vitest node env doesn't have window.
// Zustand persist uses `window.localStorage` so we put it on the fake window too.
const storage = new Map<string, string>();
const fakeLocalStorage = {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => storage.set(key, value),
  removeItem: (key: string) => storage.delete(key),
  clear: () => storage.clear(),
  get length() { return storage.size; },
  key: (i: number) => [...storage.keys()][i] ?? null,
};

const fakeWindow: Record<string, unknown> = {
  localStorage: fakeLocalStorage,
};
vi.stubGlobal('window', fakeWindow);
vi.stubGlobal('localStorage', fakeLocalStorage);

// ─── Import after window stub ───────────────────────────────────────

 
const { usePluginStore } = await import('@/store/pluginStore');
const { useFlagsStore } = await import('@/store/flagsStore');
const { FLAGS } = await import('@/lib/flag-keys');

// ─── Setup & Teardown ───────────────────────────────────────────────

beforeEach(() => {
  // Silencia logs esperados em testes de paths de erro
  silenceConsole('error', 'log');

  // Inject mock electronAPI
  fakeWindow.electronAPI = mockElectronAPI;

  // Reset all mocks
  vi.clearAllMocks();
  mockFetch.mockReset();

  // Reset flagsStore (clear banned plugins flag)
  useFlagsStore.setState({ flags: {}, error: null, loading: false, lastFetchAt: 0 });

  // Reset store to initial state
  usePluginStore.setState({
    enabledPlugins: {},
    renderModeOverrides: {},
    plugins: {},
    activeSidebarPlugin: null,
    isDiscovering: false,
    isInstalling: false,
    installError: null,
    registry: [],
    isFetchingRegistry: false,
    installProgress: null,
    updatingPluginId: null,
  });
});

afterEach(() => {
  delete fakeWindow.electronAPI;
  vi.restoreAllMocks();
});

// ─── Tests ──────────────────────────────────────────────────────────

describe('pluginStore', () => {
  describe('estado inicial', () => {
    it('deve começar vazio', () => {
      const state = usePluginStore.getState();
      expect(state.plugins).toEqual({});
      expect(state.enabledPlugins).toEqual({});
      expect(state.renderModeOverrides).toEqual({});
      expect(state.activeSidebarPlugin).toBeNull();
      expect(state.isDiscovering).toBe(false);
      expect(state.isInstalling).toBe(false);
      expect(state.installError).toBeNull();
      expect(state.registry).toEqual([]);
      expect(state.isFetchingRegistry).toBe(false);
      expect(state.installProgress).toBeNull();
      expect(state.updatingPluginId).toBeNull();
    });
  });

  describe('discover', () => {
    it('deve popular plugins a partir do electronAPI', async () => {
      const manifest = makeManifest();
      mockElectronAPI.pluginDiscover.mockResolvedValue([manifest]);

      await usePluginStore.getState().discover();

      const state = usePluginStore.getState();
      expect(state.isDiscovering).toBe(false);
      expect(Object.keys(state.plugins)).toHaveLength(1);
      expect(state.plugins['test-plugin'].manifest).toEqual(manifest);
      expect(state.plugins['test-plugin'].enabled).toBe(true); // new plugins enabled by default
      expect(state.plugins['test-plugin'].mcpStatus).toBe('stopped');
    });

    it('deve preservar enabledPlugins ao redescobrir', async () => {
      usePluginStore.setState({ enabledPlugins: { 'test-plugin': true } });
      mockElectronAPI.pluginDiscover.mockResolvedValue([makeManifest()]);

      await usePluginStore.getState().discover();

      expect(usePluginStore.getState().plugins['test-plugin'].enabled).toBe(true);
    });

    it('deve usar renderModeOverrides ao redescobrir', async () => {
      usePluginStore.setState({ renderModeOverrides: { 'test-plugin': 'window' } });
      mockElectronAPI.pluginDiscover.mockResolvedValue([makeManifest({ renderMode: 'sidebar' })]);

      await usePluginStore.getState().discover();

      expect(usePluginStore.getState().plugins['test-plugin'].currentRenderMode).toBe('window');
    });

    it('deve lidar com discover sem electronAPI', async () => {
      delete fakeWindow.electronAPI;

      await usePluginStore.getState().discover();

      // Should not crash, plugins stays empty
      expect(usePluginStore.getState().plugins).toEqual({});
    });

    it('deve lidar com erro no discover', async () => {
      mockElectronAPI.pluginDiscover.mockRejectedValue(new Error('network'));

      await usePluginStore.getState().discover();

      expect(usePluginStore.getState().isDiscovering).toBe(false);
      expect(usePluginStore.getState().plugins).toEqual({});
    });

    it('deve preservar mcpStatus ao redescobrir', async () => {
      usePluginStore.setState({
        plugins: {
          'test-plugin': makeInstalledPlugin({ mcpStatus: 'running', windowStatus: 'open', enabled: true }),
        },
      });
      mockElectronAPI.pluginDiscover.mockResolvedValue([makeManifest()]);

      await usePluginStore.getState().discover();

      expect(usePluginStore.getState().plugins['test-plugin'].mcpStatus).toBe('running');
    });

    it('deve descobrir múltiplos plugins', async () => {
      mockElectronAPI.pluginDiscover.mockResolvedValue([
        makeManifest({ id: 'alpha', name: 'Alpha' }),
        makeManifest({ id: 'beta', name: 'Beta' }),
      ]);

      await usePluginStore.getState().discover();

      const plugins = usePluginStore.getState().plugins;
      expect(Object.keys(plugins)).toHaveLength(2);
      expect(plugins['alpha'].manifest.name).toBe('Alpha');
      expect(plugins['beta'].manifest.name).toBe('Beta');
    });
  });

  describe('discover — auto-start MCP', () => {
    it('deve setar mcpStatus "starting" antes de chamar pluginStartMcp', async () => {
      const manifest = makeManifest({
        id: 'mcp-plugin',
        mcp: { entry: 'server.js', transport: 'http' },
      });
      // Rastreia o mcpStatus no momento em que pluginStartMcp é chamado
      let statusAtStartCall: string | undefined;
      mockElectronAPI.pluginStartMcp.mockImplementation((id: string) => {
        statusAtStartCall = usePluginStore.getState().plugins[id]?.mcpStatus;
        return Promise.resolve({ port: 5000 });
      });
      mockElectronAPI.pluginDiscover.mockResolvedValue([manifest]);
      mockElectronAPI.pluginGetSettings.mockResolvedValue({});

      await usePluginStore.getState().discover();
      // Flush fire-and-forget promises (pluginStartMcp é async dentro do discover)
      await new Promise((r) => setTimeout(r, 0));

      expect(mockElectronAPI.pluginStartMcp).toHaveBeenCalledWith('mcp-plugin');
      expect(statusAtStartCall).toBe('starting');
      expect(usePluginStore.getState().plugins['mcp-plugin'].mcpStatus).toBe('running');
    });

    it('não deve auto-iniciar MCP se status já é "starting"', async () => {
      const manifest = makeManifest({
        id: 'mcp-plugin',
        mcp: { entry: 'server.js', transport: 'http' },
      });
      // Plugin já está com status 'starting' (de um discover anterior)
      usePluginStore.setState({
        enabledPlugins: { 'mcp-plugin': true },
        plugins: {
          'mcp-plugin': makeInstalledPlugin({
            manifest,
            mcpStatus: 'starting',
          }),
        },
      });
      mockElectronAPI.pluginDiscover.mockResolvedValue([manifest]);
      mockElectronAPI.pluginGetSettings.mockResolvedValue({});

      await usePluginStore.getState().discover();

      // NÃO deve ter chamado pluginStartMcp — já estava 'starting'
      expect(mockElectronAPI.pluginStartMcp).not.toHaveBeenCalled();
    });

    it('enablePlugin não deve double-start se discover já setou "starting"', async () => {
      const manifest = makeManifest({
        id: 'mcp-plugin',
        mcp: { entry: 'server.js', transport: 'http' },
      });
      // Simula estado pós-discover: mcpStatus = 'starting'
      usePluginStore.setState({
        plugins: {
          'mcp-plugin': makeInstalledPlugin({
            manifest,
            mcpStatus: 'starting',
          }),
        },
      });

      await usePluginStore.getState().enablePlugin('mcp-plugin');

      // enablePlugin deve ver mcpStatus='starting' e pular o pluginStartMcp
      expect(mockElectronAPI.pluginStartMcp).not.toHaveBeenCalled();
    });
  });

  describe('enablePlugin', () => {
    it('deve habilitar plugin e persistir', async () => {
      usePluginStore.setState({
        plugins: { 'test-plugin': makeInstalledPlugin() },
      });

      await usePluginStore.getState().enablePlugin('test-plugin');

      const state = usePluginStore.getState();
      expect(state.enabledPlugins['test-plugin']).toBe(true);
      expect(state.plugins['test-plugin'].enabled).toBe(true);
    });

    it('deve iniciar MCP se plugin tem mcp config', async () => {
      const manifest = makeManifest({
        mcp: { entry: 'server.js', transport: 'http' },
      });
      usePluginStore.setState({
        plugins: { 'test-plugin': makeInstalledPlugin({ manifest }) },
      });
      mockElectronAPI.pluginStartMcp.mockResolvedValue({ port: 4000 });

      await usePluginStore.getState().enablePlugin('test-plugin');

      expect(mockElectronAPI.pluginStartMcp).toHaveBeenCalledWith('test-plugin');
      expect(usePluginStore.getState().plugins['test-plugin'].mcpStatus).toBe('running');
    });

    it('deve setar mcpStatus error quando MCP falha', async () => {
      const manifest = makeManifest({
        mcp: { entry: 'server.js', transport: 'http' },
      });
      usePluginStore.setState({
        plugins: { 'test-plugin': makeInstalledPlugin({ manifest }) },
      });
      mockElectronAPI.pluginStartMcp.mockRejectedValue(new Error('port in use'));

      await usePluginStore.getState().enablePlugin('test-plugin');

      const plugin = usePluginStore.getState().plugins['test-plugin'];
      expect(plugin.mcpStatus).toBe('error');
      expect(plugin.mcpError).toContain('port in use');
    });

    it('deve ignorar plugin inexistente', async () => {
      await usePluginStore.getState().enablePlugin('nonexistent');
      expect(usePluginStore.getState().enabledPlugins).toEqual({});
    });
  });

  describe('disablePlugin', () => {
    it('deve desabilitar plugin e limpar estado', async () => {
      usePluginStore.setState({
        enabledPlugins: { 'test-plugin': true },
        activeSidebarPlugin: 'test-plugin',
        plugins: {
          'test-plugin': makeInstalledPlugin({
            enabled: true,
            mcpStatus: 'running',
            windowStatus: 'open',
          }),
        },
      });
      mockElectronAPI.pluginStopMcp.mockResolvedValue(undefined);
      mockElectronAPI.pluginClose.mockResolvedValue(undefined);

      await usePluginStore.getState().disablePlugin('test-plugin');

      const state = usePluginStore.getState();
      expect(state.enabledPlugins['test-plugin']).toBe(false);
      expect(state.plugins['test-plugin'].enabled).toBe(false);
      expect(state.plugins['test-plugin'].mcpStatus).toBe('stopped');
      expect(state.plugins['test-plugin'].windowStatus).toBe('closed');
      expect(state.activeSidebarPlugin).toBeNull();
    });

    it('deve manter activeSidebarPlugin se outro plugin está ativo', async () => {
      usePluginStore.setState({
        enabledPlugins: { 'test-plugin': true },
        activeSidebarPlugin: 'other-plugin',
        plugins: {
          'test-plugin': makeInstalledPlugin({ enabled: true }),
        },
      });

      await usePluginStore.getState().disablePlugin('test-plugin');

      expect(usePluginStore.getState().activeSidebarPlugin).toBe('other-plugin');
    });

    it('deve ignorar plugin inexistente', async () => {
      await usePluginStore.getState().disablePlugin('nonexistent');
      expect(usePluginStore.getState().plugins).toEqual({});
    });
  });

  describe('openPlugin', () => {
    it('deve abrir plugin no modo default', async () => {
      usePluginStore.setState({
        plugins: {
          'test-plugin': makeInstalledPlugin({ enabled: true }),
        },
      });
      mockElectronAPI.pluginOpen.mockResolvedValue(undefined);

      await usePluginStore.getState().openPlugin('test-plugin');

      expect(mockElectronAPI.pluginOpen).toHaveBeenCalledWith('test-plugin', 'sidebar');
      expect(usePluginStore.getState().activeSidebarPlugin).toBe('test-plugin');
      expect(usePluginStore.getState().plugins['test-plugin'].windowStatus).toBe('open');
    });

    it('deve respeitar modo explícito', async () => {
      usePluginStore.setState({
        plugins: {
          'test-plugin': makeInstalledPlugin({ enabled: true }),
        },
      });
      mockElectronAPI.pluginOpen.mockResolvedValue(undefined);

      await usePluginStore.getState().openPlugin('test-plugin', 'window');

      expect(mockElectronAPI.pluginOpen).toHaveBeenCalledWith('test-plugin', 'window');
      expect(usePluginStore.getState().activeSidebarPlugin).toBeNull();
    });

    it('deve ignorar headless plugins', async () => {
      usePluginStore.setState({
        plugins: {
          'test-plugin': makeInstalledPlugin({
            manifest: makeManifest({ renderMode: 'headless' }),
            currentRenderMode: 'headless',
          }),
        },
      });

      await usePluginStore.getState().openPlugin('test-plugin');

      expect(mockElectronAPI.pluginOpen).not.toHaveBeenCalled();
    });

    it('deve ignorar plugin inexistente', async () => {
      await usePluginStore.getState().openPlugin('nonexistent');
      expect(mockElectronAPI.pluginOpen).not.toHaveBeenCalled();
    });
  });

  describe('closePlugin', () => {
    it('deve fechar plugin e limpar sidebar se ativo', async () => {
      usePluginStore.setState({
        activeSidebarPlugin: 'test-plugin',
        plugins: {
          'test-plugin': makeInstalledPlugin({
            enabled: true,
            mcpStatus: 'running',
            windowStatus: 'open',
          }),
        },
      });
      mockElectronAPI.pluginClose.mockResolvedValue(undefined);

      await usePluginStore.getState().closePlugin('test-plugin');

      expect(mockElectronAPI.pluginClose).toHaveBeenCalledWith('test-plugin');
      expect(usePluginStore.getState().activeSidebarPlugin).toBeNull();
      expect(usePluginStore.getState().plugins['test-plugin'].windowStatus).toBe('closed');
    });
  });

  describe('switchMode', () => {
    it('deve trocar renderMode e persistir override', () => {
      usePluginStore.setState({
        activeSidebarPlugin: 'test-plugin',
        plugins: {
          'test-plugin': makeInstalledPlugin({ enabled: true }),
        },
      });

      usePluginStore.getState().switchMode('test-plugin', 'window');

      const state = usePluginStore.getState();
      expect(state.renderModeOverrides['test-plugin']).toBe('window');
      expect(state.plugins['test-plugin'].currentRenderMode).toBe('window');
      // Switching away from sidebar clears activeSidebarPlugin
      expect(state.activeSidebarPlugin).toBeNull();
    });

    it('deve setar activeSidebarPlugin quando trocar para sidebar', () => {
      usePluginStore.setState({
        plugins: {
          'test-plugin': makeInstalledPlugin({
            manifest: makeManifest({ renderMode: 'window' }),
            currentRenderMode: 'window',
            enabled: true,
          }),
        },
      });

      usePluginStore.getState().switchMode('test-plugin', 'sidebar');

      expect(usePluginStore.getState().activeSidebarPlugin).toBe('test-plugin');
    });
  });

  describe('updatePluginSettings', () => {
    it('deve atualizar settings e chamar IPC', async () => {
      usePluginStore.setState({
        plugins: { 'test-plugin': makeInstalledPlugin({ enabled: true }) },
      });
      mockElectronAPI.pluginSaveSettings.mockResolvedValue(undefined);

      await usePluginStore.getState().updatePluginSettings('test-plugin', { theme: 'dark' });

      expect(mockElectronAPI.pluginSaveSettings).toHaveBeenCalledWith('test-plugin', { theme: 'dark' });
      expect(usePluginStore.getState().plugins['test-plugin'].settingsValues).toEqual({ theme: 'dark' });
    });
  });

  describe('setMcpStatus', () => {
    it('deve atualizar mcpStatus e error', () => {
      usePluginStore.setState({
        plugins: { 'test-plugin': makeInstalledPlugin({ enabled: true }) },
      });

      usePluginStore.getState().setMcpStatus('test-plugin', 'error', 'connection refused');

      const plugin = usePluginStore.getState().plugins['test-plugin'];
      expect(plugin.mcpStatus).toBe('error');
      expect(plugin.mcpError).toBe('connection refused');
    });
  });

  describe('closeSidebar', () => {
    it('deve fechar sidebar e chamar pluginClose', () => {
      usePluginStore.setState({
        activeSidebarPlugin: 'test-plugin',
        plugins: { 'test-plugin': makeInstalledPlugin({ enabled: true, windowStatus: 'open' }) },
      });

      usePluginStore.getState().closeSidebar();

      expect(mockElectronAPI.pluginClose).toHaveBeenCalledWith('test-plugin');
      expect(usePluginStore.getState().activeSidebarPlugin).toBeNull();
    });

    it('deve ser no-op quando nenhum sidebar ativo', () => {
      usePluginStore.getState().closeSidebar();

      expect(mockElectronAPI.pluginClose).not.toHaveBeenCalled();
      expect(usePluginStore.getState().activeSidebarPlugin).toBeNull();
    });
  });

  describe('getEnabledPlugins', () => {
    it('deve retornar apenas plugins habilitados', () => {
      usePluginStore.setState({
        plugins: {
          'enabled-plugin': makeInstalledPlugin({
            manifest: makeManifest({ id: 'enabled-plugin' }),
            enabled: true,
          }),
          'disabled-plugin': makeInstalledPlugin({
            manifest: makeManifest({ id: 'disabled-plugin' }),
            enabled: false,
          }),
        },
      });

      const enabled = usePluginStore.getState().getEnabledPlugins();
      expect(enabled).toHaveLength(1);
      expect(enabled[0].manifest.id).toBe('enabled-plugin');
    });
  });

  describe('getSidebarPlugin', () => {
    it('deve retornar plugin do sidebar ativo', () => {
      usePluginStore.setState({
        activeSidebarPlugin: 'test-plugin',
        plugins: {
          'test-plugin': makeInstalledPlugin({ enabled: true, windowStatus: 'open' }),
        },
      });

      const plugin = usePluginStore.getState().getSidebarPlugin();
      expect(plugin).not.toBeNull();
      expect(plugin!.manifest.id).toBe('test-plugin');
    });

    it('deve retornar null quando nenhum sidebar ativo', () => {
      expect(usePluginStore.getState().getSidebarPlugin()).toBeNull();
    });

    it('deve retornar null quando plugin referenciado não existe', () => {
      usePluginStore.setState({ activeSidebarPlugin: 'ghost' });

      expect(usePluginStore.getState().getSidebarPlugin()).toBeNull();
    });
  });

  // ─── installPlugin (File=XHR upload, URL=fetch+NDJSON stream) ──────

  describe('installPlugin', () => {
    // ── XHR mock for File uploads ──
    interface MockXHRInstance {
      open: ReturnType<typeof vi.fn>;
      send: ReturnType<typeof vi.fn>;
      setRequestHeader: ReturnType<typeof vi.fn>;
      status: number;
      responseText: string;
      upload: { addEventListener: ReturnType<typeof vi.fn> };
      addEventListener: ReturnType<typeof vi.fn>;
      simulateLoad: (status: number, body: string) => void;
      simulateError: () => void;
      simulateUploadProgress: (loaded: number, total: number) => void;
    }

    let xhrInstances: MockXHRInstance[];
    let originalXHR: typeof globalThis.XMLHttpRequest | undefined;

    /** Create a mock ReadableStream from NDJSON lines */
    function makeNdjsonStream(lines: string[]) {
      const encoder = new TextEncoder();
      const chunks = lines.map((l) => encoder.encode(l + '\n'));
      let idx = 0;
      return {
        getReader: () => ({
          read: async () => {
            if (idx >= chunks.length) return { done: true, value: undefined };
            return { done: false, value: chunks[idx++] };
          },
        }),
      };
    }

    /** Mock fetch to return an NDJSON streaming response */
    function mockFetchNdjson(lines: string[], status = 200) {
      mockFetch.mockResolvedValueOnce({
        ok: status >= 200 && status < 300,
        status,
        body: makeNdjsonStream(lines),
        text: async () => lines.join('\n'),
      });
    }

    beforeEach(() => {
      vi.useFakeTimers();
      xhrInstances = [];
      originalXHR = globalThis.XMLHttpRequest;

      function FakeXHR(this: MockXHRInstance) {
        this.open = vi.fn();
        this.send = vi.fn();
        this.setRequestHeader = vi.fn();
        this.status = 200;
        this.responseText = '';
        this.upload = { addEventListener: vi.fn() };
        this.addEventListener = vi.fn();

        this.simulateLoad = (status: number, body: string) => {
          this.status = status;
          this.responseText = body;
          const loadHandler = this.addEventListener.mock.calls.find(
            (c: unknown[]) => c[0] === 'load',
          )?.[1] as ((evt?: unknown) => void) | undefined;
          loadHandler?.();
        };

        this.simulateError = () => {
          const errHandler = this.addEventListener.mock.calls.find(
            (c: unknown[]) => c[0] === 'error',
          )?.[1] as ((evt?: unknown) => void) | undefined;
          errHandler?.();
        };

        this.simulateUploadProgress = (loaded: number, total: number) => {
          const handler = this.upload.addEventListener.mock.calls.find(
            (c: unknown[]) => c[0] === 'progress',
          )?.[1] as ((e: { lengthComputable: boolean; loaded: number; total: number }) => void) | undefined;
          handler?.({ lengthComputable: true, loaded, total });
        };

        xhrInstances.push(this);
      }

      globalThis.XMLHttpRequest = FakeXHR as unknown as typeof XMLHttpRequest;
    });

    afterEach(() => {
      vi.useRealTimers();
      if (originalXHR) {
        globalThis.XMLHttpRequest = originalXHR;
      }
    });

    // ── URL install (fetch + NDJSON stream) ──

    it('deve instalar plugin via URL com fetch NDJSON e chamar discover', async () => {
      const manifest = makeManifest({ id: 'new-plugin', name: 'New Plugin' });
      mockElectronAPI.pluginDiscover.mockResolvedValue([manifest]);

      mockFetchNdjson([
        JSON.stringify({ progress: { downloaded: 5000, total: 10000, percent: 50 } }),
        JSON.stringify({ progress: { downloaded: 10000, total: 10000, percent: 100 } }),
        JSON.stringify({ manifest, installed: true }),
      ]);

      const promise = usePluginStore.getState().installPlugin('https://example.com/plugin.zip');
      await vi.advanceTimersByTimeAsync(1000);
      const result = await promise;

      expect(result).toEqual(manifest);
      expect(usePluginStore.getState().isInstalling).toBe(false);
      expect(usePluginStore.getState().installError).toBeNull();
      expect(usePluginStore.getState().installProgress).toBeNull();
      expect(usePluginStore.getState().installDownloadInfo).toBeNull();
      expect(mockElectronAPI.pluginDiscover).toHaveBeenCalled();

      // Verify fetch was called with correct args
      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/plugins/install'),
        expect.objectContaining({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: 'https://example.com/plugin.zip' }),
        }),
      );
    });

    it('deve setar installError quando fetch retorna status não-ok', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 400,
        text: async () => 'Invalid plugin format',
      });

      const result = await usePluginStore.getState().installPlugin('https://example.com/bad.zip');

      expect(result).toBeNull();
      expect(usePluginStore.getState().installError).toBe('Invalid plugin format');
      expect(usePluginStore.getState().isInstalling).toBe(false);
      expect(usePluginStore.getState().installProgress).toBeNull();
    });

    it('deve setar installError quando fetch falha (network error)', async () => {
      mockFetch.mockRejectedValueOnce(new Error('Failed to fetch'));

      const result = await usePluginStore.getState().installPlugin('https://example.com/plugin.zip');

      expect(result).toBeNull();
      expect(usePluginStore.getState().installError).toBe('Failed to fetch');
      expect(usePluginStore.getState().isInstalling).toBe(false);
    });

    it('deve setar installError quando NDJSON contém erro', async () => {
      mockFetchNdjson([
        JSON.stringify({ progress: { downloaded: 1000, total: 10000, percent: 10 } }),
        JSON.stringify({ error: 'download interrupted' }),
      ]);

      const result = await usePluginStore.getState().installPlugin('https://example.com/plugin.zip');

      expect(result).toBeNull();
      expect(usePluginStore.getState().installError).toBe('download interrupted');
    });

    it('deve setar installError quando stream não retorna manifest', async () => {
      mockFetchNdjson([
        JSON.stringify({ progress: { downloaded: 10000, total: 10000, percent: 100 } }),
      ]);

      const result = await usePluginStore.getState().installPlugin('https://example.com/plugin.zip');

      expect(result).toBeNull();
      expect(usePluginStore.getState().installError).toBe('Servidor não retornou manifest');
    });

    it('deve atualizar installDownloadInfo durante streaming NDJSON', async () => {
      const manifest = makeManifest();
      mockElectronAPI.pluginDiscover.mockResolvedValue([manifest]);

      mockFetchNdjson([
        JSON.stringify({ progress: { downloaded: 5000, total: 50000, percent: 10 } }),
        JSON.stringify({ progress: { downloaded: 25000, total: 50000, percent: 50 } }),
        JSON.stringify({ manifest, installed: true }),
      ]);

      const promise = usePluginStore.getState().installPlugin('https://example.com/plugin.zip');
      await vi.advanceTimersByTimeAsync(1000);
      await promise;

      // After completion, info should be cleared
      expect(usePluginStore.getState().installDownloadInfo).toBeNull();
    });

    it('deve setar updatingPluginId quando passado (URL)', async () => {
      const manifest = makeManifest();
      mockElectronAPI.pluginDiscover.mockResolvedValue([manifest]);

      mockFetchNdjson([JSON.stringify({ manifest, installed: true })]);

      const promise = usePluginStore.getState().installPlugin('https://example.com/update.zip', 'my-plugin');
      expect(usePluginStore.getState().updatingPluginId).toBe('my-plugin');

      await vi.advanceTimersByTimeAsync(1000);
      await promise;
      expect(usePluginStore.getState().updatingPluginId).toBeNull();
    });

    it('deve limpar updatingPluginId em caso de erro (URL)', async () => {
      mockFetch.mockRejectedValueOnce(new Error('Network error'));

      const promise = usePluginStore.getState().installPlugin('https://example.com/bad.zip', 'my-plugin');
      expect(usePluginStore.getState().updatingPluginId).toBe('my-plugin');

      await promise;
      expect(usePluginStore.getState().updatingPluginId).toBeNull();
    });

    // ── File upload (XHR with upload progress) ──

    it('deve instalar plugin via File upload com XHR', async () => {
      const manifest = makeManifest({ id: 'uploaded-plugin' });
      mockElectronAPI.pluginDiscover.mockResolvedValue([manifest]);

      const file = new File(['zip content'], 'plugin.zip', { type: 'application/zip' });
      const promise = usePluginStore.getState().installPlugin(file);

      const xhr = xhrInstances[0];
      expect(xhr.send).toHaveBeenCalledWith(expect.any(FormData));

      xhr.simulateLoad(200, JSON.stringify({ manifest }));

      await vi.advanceTimersByTimeAsync(1000);
      const result = await promise;
      expect(result).toEqual(manifest);
    });

    it('deve trackear upload progress (File)', async () => {
      const manifest = makeManifest();
      mockElectronAPI.pluginDiscover.mockResolvedValue([manifest]);

      const file = new File(['zip content'], 'plugin.zip', { type: 'application/zip' });
      const promise = usePluginStore.getState().installPlugin(file);

      const xhr = xhrInstances[0];

      expect(usePluginStore.getState().installProgress).toBe(0);

      xhr.simulateUploadProgress(50, 100);
      expect(usePluginStore.getState().installProgress).toBe(50);

      xhr.simulateUploadProgress(100, 100);
      expect(usePluginStore.getState().installProgress).toBe(100);

      xhr.simulateLoad(200, JSON.stringify({ manifest }));
      await vi.advanceTimersByTimeAsync(1000);
      await promise;

      expect(usePluginStore.getState().installProgress).toBeNull();
    });

    it('deve setar installError quando File upload falha', async () => {
      const file = new File(['zip content'], 'plugin.zip', { type: 'application/zip' });
      const promise = usePluginStore.getState().installPlugin(file);

      xhrInstances[0].simulateError();
      const result = await promise;

      expect(result).toBeNull();
      expect(usePluginStore.getState().installError).toBe('Falha na conexão');
    });

    it('deve setar installError quando File upload retorna erro HTTP', async () => {
      const file = new File(['zip content'], 'bad.zip', { type: 'application/zip' });
      const promise = usePluginStore.getState().installPlugin(file);

      xhrInstances[0].simulateLoad(400, 'Invalid zip');
      const result = await promise;

      expect(result).toBeNull();
      expect(usePluginStore.getState().installError).toBe('Invalid zip');
    });
  });

  // ─── removePlugin ───────────────────────────────────────────────────

  describe('removePlugin', () => {
    it('deve remover plugin e chamar discover', async () => {
      usePluginStore.setState({
        plugins: { 'test-plugin': makeInstalledPlugin({ enabled: true }) },
        enabledPlugins: { 'test-plugin': true },
      });
      mockFetch.mockResolvedValueOnce({ ok: true, status: 204 });
      mockElectronAPI.pluginDiscover.mockResolvedValue([]);

      const result = await usePluginStore.getState().removePlugin('test-plugin');

      expect(result).toBe(true);
      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/plugins/test-plugin'),
        expect.objectContaining({ method: 'DELETE' }),
      );
      expect(mockElectronAPI.pluginDiscover).toHaveBeenCalled();
    });

    it('deve limpar activeSidebarPlugin se plugin removido era ativo', async () => {
      usePluginStore.setState({
        plugins: { 'test-plugin': makeInstalledPlugin({ enabled: true }) },
        activeSidebarPlugin: 'test-plugin',
      });
      mockFetch.mockResolvedValueOnce({ ok: true, status: 204 });
      mockElectronAPI.pluginDiscover.mockResolvedValue([]);

      await usePluginStore.getState().removePlugin('test-plugin');

      expect(usePluginStore.getState().activeSidebarPlugin).toBeNull();
    });

    it('deve parar MCP se plugin estava rodando', async () => {
      usePluginStore.setState({
        plugins: { 'test-plugin': makeInstalledPlugin({ enabled: true, mcpStatus: 'running' }) },
      });
      mockFetch.mockResolvedValueOnce({ ok: true, status: 204 });
      mockElectronAPI.pluginStopMcp.mockResolvedValue(undefined);
      mockElectronAPI.pluginDiscover.mockResolvedValue([]);

      await usePluginStore.getState().removePlugin('test-plugin');

      expect(mockElectronAPI.pluginStopMcp).toHaveBeenCalledWith('test-plugin');
    });

    it('deve retornar false quando DELETE falha', async () => {
      usePluginStore.setState({
        plugins: { 'test-plugin': makeInstalledPlugin() },
      });
      mockFetch.mockResolvedValueOnce({ ok: false, status: 500 });

      const result = await usePluginStore.getState().removePlugin('test-plugin');

      expect(result).toBe(false);
    });

    it('deve retornar false quando fetch lança exceção', async () => {
      usePluginStore.setState({
        plugins: { 'test-plugin': makeInstalledPlugin() },
      });
      mockFetch.mockRejectedValueOnce(new Error('Network error'));

      const result = await usePluginStore.getState().removePlugin('test-plugin');

      expect(result).toBe(false);
    });

    it('deve manter activeSidebarPlugin de outro plugin ao remover', async () => {
      usePluginStore.setState({
        plugins: { 'test-plugin': makeInstalledPlugin() },
        activeSidebarPlugin: 'other-plugin',
      });
      mockFetch.mockResolvedValueOnce({ ok: true, status: 204 });
      mockElectronAPI.pluginDiscover.mockResolvedValue([]);

      await usePluginStore.getState().removePlugin('test-plugin');

      expect(usePluginStore.getState().activeSidebarPlugin).toBe('other-plugin');
    });
  });

  // ─── fetchRegistry ────────────────────────────────────────────────

  describe('fetchRegistry', () => {
    it('deve buscar registry e armazenar no state', async () => {
      const registryData = [
        {
          id: 'hitmaker-preview',
          name: 'Hitmaker Preview',
          version: '2.0.0',
          description: 'Preview plugin',
          downloadUrl: 'https://example.com/hitmaker.zip',
          installed: false,
          updateAvailable: false,
        },
      ];
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(registryData),
      });

      await usePluginStore.getState().fetchRegistry();

      const state = usePluginStore.getState();
      expect(state.registry).toEqual(registryData);
      expect(state.isFetchingRegistry).toBe(false);
      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/plugins/registry'),
      );
    });

    it('deve lidar com erro de rede', async () => {
      mockFetch.mockRejectedValueOnce(new Error('Network error'));

      await usePluginStore.getState().fetchRegistry();

      expect(usePluginStore.getState().registry).toEqual([]);
      expect(usePluginStore.getState().isFetchingRegistry).toBe(false);
    });

    it('deve lidar com resposta HTTP não-ok', async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 502,
      });

      await usePluginStore.getState().fetchRegistry();

      expect(usePluginStore.getState().registry).toEqual([]);
      expect(usePluginStore.getState().isFetchingRegistry).toBe(false);
    });

    it('não deve permitir chamadas concorrentes', async () => {
      // Set isFetchingRegistry to true to simulate concurrent call
      usePluginStore.setState({ isFetchingRegistry: true });

      await usePluginStore.getState().fetchRegistry();

      // fetch should NOT have been called
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('deve incluir plugins com updateAvailable e installed flags', async () => {
      const registryData = [
        {
          id: 'hitmaker-preview',
          name: 'Hitmaker Preview',
          version: '2.0.0',
          description: 'Preview',
          downloadUrl: 'https://example.com/hitmaker.zip',
          installed: true,
          installedVersion: '1.0.0',
          updateAvailable: true,
        },
        {
          id: 'linter',
          name: 'Linter',
          version: '1.0.0',
          description: 'Lint code',
          downloadUrl: 'https://example.com/linter.zip',
          installed: false,
          updateAvailable: false,
        },
      ];
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(registryData),
      });

      await usePluginStore.getState().fetchRegistry();

      const state = usePluginStore.getState();
      expect(state.registry).toHaveLength(2);
      expect(state.registry[0].installed).toBe(true);
      expect(state.registry[0].updateAvailable).toBe(true);
      expect(state.registry[0].installedVersion).toBe('1.0.0');
      expect(state.registry[1].installed).toBe(false);
      expect(state.registry[1].updateAvailable).toBe(false);
    });
  });

  // ─── startRegistrySync / stopRegistrySync ─────────────────────────

  describe('startRegistrySync / stopRegistrySync', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      // Always stop sync to clean up module-level timer
      usePluginStore.getState().stopRegistrySync();
      vi.useRealTimers();
    });

    it('deve buscar registry imediatamente ao iniciar sync', async () => {
      const registryData = [
        {
          id: 'test-plugin',
          name: 'Test',
          version: '1.0.0',
          description: 'Test',
          downloadUrl: 'https://example.com/test.zip',
          installed: false,
          updateAvailable: false,
        },
      ];
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve(registryData),
      });

      usePluginStore.getState().startRegistrySync();

      // fetchRegistry is async — flush microtasks
      await vi.advanceTimersByTimeAsync(0);

      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/plugins/registry'),
      );
      expect(usePluginStore.getState().registry).toEqual(registryData);
    });

    it('deve buscar registry periodicamente a cada 30 minutos', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve([]),
      });

      usePluginStore.getState().startRegistrySync();
      await vi.advanceTimersByTimeAsync(0);
      expect(mockFetch).toHaveBeenCalledTimes(1);

      // Advance 30 minutes
      mockFetch.mockClear();
      await vi.advanceTimersByTimeAsync(30 * 60 * 1000);
      expect(mockFetch).toHaveBeenCalledTimes(1);

      // Another 30 minutes
      mockFetch.mockClear();
      await vi.advanceTimersByTimeAsync(30 * 60 * 1000);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('não deve criar múltiplos timers se chamado várias vezes', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve([]),
      });

      usePluginStore.getState().startRegistrySync();
      usePluginStore.getState().startRegistrySync(); // duplicate call
      usePluginStore.getState().startRegistrySync(); // another duplicate

      await vi.advanceTimersByTimeAsync(0);

      // Should only have been called once (not 3 times)
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it('deve parar de buscar após stopRegistrySync', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve([]),
      });

      usePluginStore.getState().startRegistrySync();
      await vi.advanceTimersByTimeAsync(0);
      expect(mockFetch).toHaveBeenCalledTimes(1);

      // Stop sync
      usePluginStore.getState().stopRegistrySync();
      mockFetch.mockClear();

      // Advance 30 minutes — should NOT fetch
      await vi.advanceTimersByTimeAsync(30 * 60 * 1000);
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it('deve permitir reiniciar sync após parar', async () => {
      mockFetch.mockResolvedValue({
        ok: true,
        json: () => Promise.resolve([]),
      });

      usePluginStore.getState().startRegistrySync();
      await vi.advanceTimersByTimeAsync(0);
      usePluginStore.getState().stopRegistrySync();

      mockFetch.mockClear();
      usePluginStore.getState().startRegistrySync();
      await vi.advanceTimersByTimeAsync(0);

      expect(mockFetch).toHaveBeenCalledTimes(1);
    });
  });

  // ─── Remote plugin banning (Houston flag) ────────────────────────

  /**
   * Helper — sets the BANNED_PLUGINS flag in flagsStore.
   * getBannedPluginIds() inside pluginStore reads from flagsStore.stringValue().
   */
  function setBannedPlugins(ids: string[]) {
    useFlagsStore.setState({
      flags: {
        ...useFlagsStore.getState().flags,
        [FLAGS.BANNED_PLUGINS.key]: {
          value: JSON.stringify(ids),
          variant: 'REMOTE' as const,
        },
      },
    });
  }



  describe('syncBannedPlugins — unban transition', () => {
    it('deve desbanir plugin: restaurar enabled e iniciar MCP', async () => {
      const manifest = makeManifest({
        id: 'revived-plugin',
        mcp: { entry: 'server.js', transport: 'http' },
      });
      usePluginStore.setState({
        enabledPlugins: { 'revived-plugin': true },
        plugins: {
          'revived-plugin': makeInstalledPlugin({
            manifest,
            enabled: false,
            mcpStatus: 'banned',
          }),
        },
      });
      mockElectronAPI.pluginStartMcp.mockResolvedValue({ port: 5000 });

      // Empty banned list = unban
      setBannedPlugins([]);
      usePluginStore.getState().syncBannedPlugins();

      // startMcpAsync is fire-and-forget (.then/.catch), flush microtasks
      await new Promise(process.nextTick);

      const plugin = usePluginStore.getState().plugins['revived-plugin'];
      expect(plugin.enabled).toBe(true);
      expect(plugin.mcpStatus).toBe('running');
      expect(mockElectronAPI.pluginStartMcp).toHaveBeenCalledWith('revived-plugin');
    });

    it('deve desbanir sem MCP quando plugin não tem mcp config', async () => {
      usePluginStore.setState({
        enabledPlugins: { 'ui-plugin': true },
        plugins: {
          'ui-plugin': makeInstalledPlugin({
            manifest: makeManifest({ id: 'ui-plugin' }),
            enabled: false,
            mcpStatus: 'banned',
          }),
        },
      });

      setBannedPlugins([]);
      usePluginStore.getState().syncBannedPlugins();

      const plugin = usePluginStore.getState().plugins['ui-plugin'];
      expect(plugin.enabled).toBe(true);
      expect(plugin.mcpStatus).toBe('stopped');
      expect(mockElectronAPI.pluginStartMcp).not.toHaveBeenCalled();
    });

    it('deve setar mcpStatus error se MCP falha ao reiniciar após unban', async () => {
      const manifest = makeManifest({
        id: 'flaky-plugin',
        mcp: { entry: 'server.js', transport: 'http' },
      });
      usePluginStore.setState({
        enabledPlugins: { 'flaky-plugin': true },
        plugins: {
          'flaky-plugin': makeInstalledPlugin({
            manifest,
            enabled: false,
            mcpStatus: 'banned',
          }),
        },
      });
      mockElectronAPI.pluginStartMcp.mockRejectedValue(new Error('port in use'));

      setBannedPlugins([]);
      usePluginStore.getState().syncBannedPlugins();

      // pluginStartMcp rejection is handled in a fire-and-forget .then/.catch chain
      // Flush microtask queue so the catch handler runs
      await new Promise((r) => setTimeout(r, 0));

      const plugin = usePluginStore.getState().plugins['flaky-plugin'];
      expect(plugin.mcpStatus).toBe('error');
      expect(plugin.mcpError).toContain('port in use');
    });

    it('deve respeitar enabledPlugins=false ao desbanir (não habilitar)', async () => {
      const manifest = makeManifest({
        id: 'was-disabled',
        mcp: { entry: 'server.js', transport: 'http' },
      });
      usePluginStore.setState({
        enabledPlugins: { 'was-disabled': false },
        plugins: {
          'was-disabled': makeInstalledPlugin({
            manifest,
            enabled: false,
            mcpStatus: 'banned',
          }),
        },
      });

      setBannedPlugins([]);
      usePluginStore.getState().syncBannedPlugins();

      const plugin = usePluginStore.getState().plugins['was-disabled'];
      expect(plugin.enabled).toBe(false);
      expect(plugin.mcpStatus).toBe('stopped');
      expect(mockElectronAPI.pluginStartMcp).not.toHaveBeenCalled();
    });
  });

  describe('enablePlugin — banned guard', () => {
    it('não deve habilitar plugin banido', async () => {
      usePluginStore.setState({
        plugins: {
          'banned-plugin': makeInstalledPlugin({
            manifest: makeManifest({ id: 'banned-plugin', mcp: { entry: 'server.js', transport: 'http' } }),
            enabled: false,
            mcpStatus: 'banned',
          }),
        },
      });

      await usePluginStore.getState().enablePlugin('banned-plugin');

      const plugin = usePluginStore.getState().plugins['banned-plugin'];
      expect(plugin.enabled).toBe(false);
      expect(plugin.mcpStatus).toBe('banned');
      expect(mockElectronAPI.pluginStartMcp).not.toHaveBeenCalled();
      expect(usePluginStore.getState().enabledPlugins['banned-plugin']).toBeUndefined();
    });
  });
});

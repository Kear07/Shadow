/**
 * AdvancedTab — testes de cobertura para helpers e branches faltantes.
 *
 * Foco:
 * - resolveStatusColor e resolveStatusText (helper functions)
 * - handleClearFileCache com electronAPI mock
 * - Cache size display (singular, plural, zero)
 * - Limpar dados locais com confirm=true
 * - UpdateSection states: downloading, downloaded, error
 * - Alpha badge quando appVersion contém -alpha
 * - Provider sem bridge (displayName fallback)
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act, waitFor } from '@testing-library/react';

// ── Hoisted mutable state ──

const mockState = vi.hoisted(() => ({
  isElectronValue: false,
  flagsEnabled: {} as Record<string, boolean>,
  alphaChannel: false,
  electronAPI: null as Record<string, unknown> | null,
  providerReady: true,
  providerError: null as string | null,
  bridgeDisplayName: 'Wolf' as string | null,
}));

// ── Mocks ──

vi.mock('@/store/settingsStore', () => ({
  isElectron: () => mockState.isElectronValue,
  useSettingsStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      enableLogFile: false,
      toggleLogFile: vi.fn(),
      enableDebugPanel: false,
      toggleDebugPanel: vi.fn(),
      alphaChannel: mockState.alphaChannel,
      toggleAlphaChannel: vi.fn(),
    }),
}));

const mockChatStoreState = vi.hoisted(() => ({
  destroyProvider: vi.fn(),
  providerReady: true,
  providerError: null as string | null,
  initializeProvider: vi.fn(),
}));

vi.mock('@/store/chatStore', () => ({
  useChatStore: Object.assign(
    (selector: (s: Record<string, unknown>) => unknown) =>
      selector({
        ...mockChatStoreState,
        providerReady: mockState.providerReady,
        providerError: mockState.providerError,
      }),
    { getState: () => ({ ...mockChatStoreState }) },
  ),
}));

vi.mock('@/store/providerStore', () => ({
  useProviderStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      getBridge: () =>
        mockState.bridgeDisplayName
          ? { displayName: mockState.bridgeDisplayName }
          : null,
    }),
}));

vi.mock('@/store/ghostConfigStore', () => ({
  useGhostConfigStore: () => ({ config: {}, loadFromDisk: vi.fn() }),
}));

vi.mock('@/store/connectionStore', () => ({
  useConnectionStore: (sel: (s: Record<string, unknown>) => unknown) =>
    sel({ status: 'connected', lastHeartbeatAt: Date.now() }),
}));

vi.mock('@/store/flagsStore', () => ({
  useFlagsStore: Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) =>
      sel({
        isEnabled: (f: string) => !!mockState.flagsEnabled[f],
        flags: {},
      }),
    {
      getState: () => ({
        isEnabled: (f: string) => !!mockState.flagsEnabled[f],
        flags: {},
      }),
    },
  ),
}));

vi.mock('@/lib/flag-keys', () => ({
  FLAGS: {
    LOG_FILES_IN_SETTINGS: { key: 'flag_log_files', defaultValue: 'false', description: '' },
    DEBUG_PANEL_IN_SETTINGS: { key: 'flag_debug_panel', defaultValue: 'true', description: '' },
  },
}));

vi.mock('@/lib/utils', () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(' '),
  formatBytes: (b: number) => `${b}B`,
}));

vi.mock('@/design-system', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
}));

vi.mock('@/components/chat/ReleaseNotesDialog', () => ({
  ReleaseNotesDialog: ({ open }: { open: boolean }) =>
    open ? <div data-testid="release-notes-dialog">Release Notes</div> : null,
}));

vi.mock('@/components/settings/ReleasesPanel', () => ({
  ReleasesPanel: () => null,
}));


vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({}) }));

import { AdvancedTab } from '../../settings/AdvancedTab';

const flushPromises = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

beforeEach(() => {
  vi.clearAllMocks();
  mockState.isElectronValue = false;
  mockState.flagsEnabled = {};
  mockState.alphaChannel = false;
  mockState.electronAPI = null;
  mockState.providerReady = true;
  mockState.providerError = null;
  mockState.bridgeDisplayName = 'Wolf';
  mockChatStoreState.destroyProvider = vi.fn();
  mockChatStoreState.initializeProvider = vi.fn();
  // Clean up any previous electronAPI
  // @ts-expect-error — cleaning window prop
  delete (window as Record<string, unknown>).electronAPI;
});

afterEach(() => cleanup());

describe('AdvancedTab — provider sem bridge (displayName fallback)', () => {
  it('deve mostrar "Backend" quando bridge retorna null', async () => {
    mockState.bridgeDisplayName = null;
    render(<AdvancedTab />);
    await flushPromises();

    expect(screen.getByText('Backend')).toBeInTheDocument();
  });
});

describe('AdvancedTab — limpar dados locais com confirm=true', () => {
  it('deve chamar localStorage.clear e reload quando confirm retorna true', async () => {
    const clearSpy = vi.fn();
    Object.defineProperty(window, 'localStorage', {
      value: { ...localStorage, clear: clearSpy },
      writable: true,
      configurable: true,
    });

    const reloadMock = vi.fn();
    Object.defineProperty(window, 'location', {
      value: { ...window.location, reload: reloadMock },
      writable: true,
      configurable: true,
    });

    globalThis.confirm = vi.fn().mockReturnValue(true);

    render(<AdvancedTab />);
    await flushPromises();

    fireEvent.click(screen.getByText('Limpar dados locais').closest('button')!);
    expect(globalThis.confirm).toHaveBeenCalled();
    expect(clearSpy).toHaveBeenCalled();
    expect(reloadMock).toHaveBeenCalled();
  });
});

describe('AdvancedTab — Electron cache section', () => {
  it('deve mostrar cache com contagem e tamanho quando Electron retorna dados', async () => {
    mockState.isElectronValue = true;
    const getFileCacheSize = vi.fn().mockResolvedValue({ files: 5, bytes: 2048 });

    Object.defineProperty(window, 'electronAPI', {
      value: { getFileCacheSize, clearFileCache: vi.fn(), getAppVersion: vi.fn().mockResolvedValue('1.0.0') },
      writable: true,
      configurable: true,
    });

    render(<AdvancedTab />);
    await flushPromises();

    await waitFor(() => {
      expect(screen.getByText(/5 arquivos/)).toBeInTheDocument();
    });
  });

  it('deve mostrar "Nenhum arquivo em cache" quando files=0', async () => {
    mockState.isElectronValue = true;
    Object.defineProperty(window, 'electronAPI', {
      value: {
        getFileCacheSize: vi.fn().mockResolvedValue({ files: 0, bytes: 0 }),
        clearFileCache: vi.fn(),
        getAppVersion: vi.fn().mockResolvedValue('1.0.0'),
      },
      writable: true,
      configurable: true,
    });

    render(<AdvancedTab />);
    await flushPromises();

    await waitFor(() => {
      expect(screen.getByText('Nenhum arquivo em cache')).toBeInTheDocument();
    });
  });

  it('deve mostrar texto singular quando files=1', async () => {
    mockState.isElectronValue = true;
    Object.defineProperty(window, 'electronAPI', {
      value: {
        getFileCacheSize: vi.fn().mockResolvedValue({ files: 1, bytes: 512 }),
        clearFileCache: vi.fn(),
        getAppVersion: vi.fn().mockResolvedValue('1.0.0'),
      },
      writable: true,
      configurable: true,
    });

    render(<AdvancedTab />);
    await flushPromises();

    await waitFor(() => {
      expect(screen.getByText(/1 arquivo —/)).toBeInTheDocument();
    });
  });

  it('deve limpar cache e atualizar contagem ao clicar', async () => {
    mockState.isElectronValue = true;
    const clearFileCache = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window, 'electronAPI', {
      value: {
        getFileCacheSize: vi.fn().mockResolvedValue({ files: 3, bytes: 1024 }),
        clearFileCache,
        getAppVersion: vi.fn().mockResolvedValue('1.0.0'),
      },
      writable: true,
      configurable: true,
    });

    render(<AdvancedTab />);
    await flushPromises();

    await waitFor(() => {
      expect(screen.getByText(/3 arquivos/)).toBeInTheDocument();
    });

    const btn = screen.getByText('Limpar cache de arquivos').closest('button')!;
    await act(async () => {
      fireEvent.click(btn);
    });
    await flushPromises();

    expect(clearFileCache).toHaveBeenCalled();
    await waitFor(() => {
      expect(screen.getByText('Nenhum arquivo em cache')).toBeInTheDocument();
    });
  });
});

describe('AdvancedTab — UpdateSection download e install', () => {
  it('deve mostrar status de download com progresso', async () => {
    mockState.isElectronValue = true;
    let _capturedCallback: ((p: unknown) => void) | undefined;

    Object.defineProperty(window, 'electronAPI', {
      value: {
        getAppVersion: vi.fn().mockResolvedValue('1.0.0'),
        getUpdateStatus: vi.fn().mockResolvedValue({
          status: 'downloading',
          percent: 45,
          updateInfo: { version: '2.0.0' },
        }),
        onUpdateStatus: (cb: (p: unknown) => void) => {
          _capturedCallback = cb;
          return vi.fn();
        },
        checkForUpdate: vi.fn().mockResolvedValue(undefined),
      },
      writable: true,
      configurable: true,
    });

    render(<AdvancedTab />);
    await flushPromises();

    await waitFor(() => {
      expect(screen.getByText(/Baixando.*v2.0.0.*45%/)).toBeInTheDocument();
    });
  });

  it('deve mostrar botão de instalar quando status é downloaded', async () => {
    mockState.isElectronValue = true;
    Object.defineProperty(window, 'electronAPI', {
      value: {
        getAppVersion: vi.fn().mockResolvedValue('1.0.0'),
        getUpdateStatus: vi.fn().mockResolvedValue({
          status: 'downloaded',
          updateInfo: { version: '2.0.0' },
        }),
        onUpdateStatus: vi.fn().mockReturnValue(vi.fn()),
        installUpdate: vi.fn(),
      },
      writable: true,
      configurable: true,
    });

    render(<AdvancedTab />);
    await flushPromises();

    await waitFor(() => {
      expect(screen.getByText('Reiniciar e atualizar')).toBeInTheDocument();
    });
    expect(screen.getByText(/v2.0.0.*pronta para instalar/)).toBeInTheDocument();
    expect(screen.getByText('Ver novidades')).toBeInTheDocument();
  });

  it('deve mostrar erro quando status é error', async () => {
    mockState.isElectronValue = true;
    Object.defineProperty(window, 'electronAPI', {
      value: {
        getAppVersion: vi.fn().mockResolvedValue('1.0.0'),
        getUpdateStatus: vi.fn().mockResolvedValue({
          status: 'error',
          error: 'Network timeout',
        }),
        onUpdateStatus: vi.fn().mockReturnValue(vi.fn()),
      },
      writable: true,
      configurable: true,
    });

    render(<AdvancedTab />);
    await flushPromises();

    await waitFor(() => {
      expect(screen.getByText('Network timeout')).toBeInTheDocument();
    });
  });

  it('deve mostrar badge Alpha quando appVersion contém -alpha', async () => {
    mockState.isElectronValue = true;
    Object.defineProperty(window, 'electronAPI', {
      value: {
        getAppVersion: vi.fn().mockResolvedValue('1.0.0-alpha.3'),
        getUpdateStatus: vi.fn().mockResolvedValue({ status: 'idle' }),
        onUpdateStatus: vi.fn().mockReturnValue(vi.fn()),
      },
      writable: true,
      configurable: true,
    });

    render(<AdvancedTab />);
    await flushPromises();

    await waitFor(() => {
      expect(screen.getByText('Alpha')).toBeInTheDocument();
    });
  });

  it('deve abrir release notes dialog quando update available e clicar "Ver novidades"', async () => {
    mockState.isElectronValue = true;
    Object.defineProperty(window, 'electronAPI', {
      value: {
        getAppVersion: vi.fn().mockResolvedValue('1.0.0'),
        getUpdateStatus: vi.fn().mockResolvedValue({
          status: 'available',
          updateInfo: { version: '2.0.0' },
        }),
        onUpdateStatus: vi.fn().mockReturnValue(vi.fn()),
      },
      writable: true,
      configurable: true,
    });

    render(<AdvancedTab />);
    await flushPromises();

    await waitFor(() => {
      expect(screen.getByText('Ver novidades')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Ver novidades'));
    expect(screen.getByTestId('release-notes-dialog')).toBeInTheDocument();
  });

  it('deve chamar checkForUpdate ao clicar "Verificar atualizações"', async () => {
    mockState.isElectronValue = true;
    const checkForUpdate = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window, 'electronAPI', {
      value: {
        getAppVersion: vi.fn().mockResolvedValue('1.0.0'),
        getUpdateStatus: vi.fn().mockResolvedValue({ status: 'idle' }),
        onUpdateStatus: vi.fn().mockReturnValue(vi.fn()),
        checkForUpdate,
      },
      writable: true,
      configurable: true,
    });

    render(<AdvancedTab />);
    await flushPromises();

    const btn = screen.getByText('Verificar atualizações').closest('button')!;
    await act(async () => {
      fireEvent.click(btn);
    });

    expect(checkForUpdate).toHaveBeenCalled();
  });

  it('deve mostrar erro quando checkForUpdate falha', async () => {
    mockState.isElectronValue = true;
    const checkForUpdate = vi.fn().mockRejectedValue(new Error('fail'));
    Object.defineProperty(window, 'electronAPI', {
      value: {
        getAppVersion: vi.fn().mockResolvedValue('1.0.0'),
        getUpdateStatus: vi.fn().mockResolvedValue({ status: 'idle' }),
        onUpdateStatus: vi.fn().mockReturnValue(vi.fn()),
        checkForUpdate,
      },
      writable: true,
      configurable: true,
    });

    render(<AdvancedTab />);
    await flushPromises();

    await act(async () => {
      fireEvent.click(screen.getByText('Verificar atualizações').closest('button')!);
    });
    await flushPromises();

    await waitFor(() => {
      expect(screen.getByText('Falha na verificação de update')).toBeInTheDocument();
    });
  });

  it('deve chamar installUpdate ao clicar "Reiniciar e atualizar"', async () => {
    mockState.isElectronValue = true;
    const installUpdate = vi.fn();
    Object.defineProperty(window, 'electronAPI', {
      value: {
        getAppVersion: vi.fn().mockResolvedValue('1.0.0'),
        getUpdateStatus: vi.fn().mockResolvedValue({
          status: 'downloaded',
          updateInfo: { version: '2.0.0' },
        }),
        onUpdateStatus: vi.fn().mockReturnValue(vi.fn()),
        installUpdate,
      },
      writable: true,
      configurable: true,
    });

    render(<AdvancedTab />);
    await flushPromises();

    await waitFor(() => {
      expect(screen.getByText('Reiniciar e atualizar')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Reiniciar e atualizar').closest('button')!);
    expect(installUpdate).toHaveBeenCalled();
  });
});

describe('AdvancedTab — resolveStatusText branches', () => {
  it('deve mostrar "disponível" quando status é available sem downloading', async () => {
    mockState.isElectronValue = true;
    Object.defineProperty(window, 'electronAPI', {
      value: {
        getAppVersion: vi.fn().mockResolvedValue('1.0.0'),
        getUpdateStatus: vi.fn().mockResolvedValue({
          status: 'available',
          updateInfo: { version: '3.0.0' },
        }),
        onUpdateStatus: vi.fn().mockReturnValue(vi.fn()),
      },
      writable: true,
      configurable: true,
    });

    render(<AdvancedTab />);
    await flushPromises();

    await waitFor(() => {
      expect(screen.getByText(/v3.0.0.*disponível/)).toBeInTheDocument();
    });
  });

  it('deve mostrar "Atualização disponível" quando sem version info', async () => {
    mockState.isElectronValue = true;
    Object.defineProperty(window, 'electronAPI', {
      value: {
        getAppVersion: vi.fn().mockResolvedValue('1.0.0'),
        getUpdateStatus: vi.fn().mockResolvedValue({
          status: 'available',
        }),
        onUpdateStatus: vi.fn().mockReturnValue(vi.fn()),
      },
      writable: true,
      configurable: true,
    });

    render(<AdvancedTab />);
    await flushPromises();

    await waitFor(() => {
      expect(screen.getByText('Atualização disponível')).toBeInTheDocument();
    });
  });

  it('deve mostrar "Falha na verificação" quando erro sem mensagem', async () => {
    mockState.isElectronValue = true;
    Object.defineProperty(window, 'electronAPI', {
      value: {
        getAppVersion: vi.fn().mockResolvedValue('1.0.0'),
        getUpdateStatus: vi.fn().mockResolvedValue({
          status: 'error',
        }),
        onUpdateStatus: vi.fn().mockReturnValue(vi.fn()),
      },
      writable: true,
      configurable: true,
    });

    render(<AdvancedTab />);
    await flushPromises();

    await waitFor(() => {
      expect(screen.getByText('Falha na verificação')).toBeInTheDocument();
    });
  });
});

/**
 * AdvancedTab — testes complementares para branches não cobertos.
 *
 * Foco: reconectar provider com initializeProvider, flag contagem,
 * Electron Update Section, diagnóstico toggles, footer versão.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';

const mockState = vi.hoisted(() => ({
  isElectronValue: false,
  flagsEnabled: {} as Record<string, boolean>,
  alphaChannel: false,
  toggleAlphaChannel: vi.fn(),
  enableLogFile: false,
  toggleLogFile: vi.fn(),
}));

vi.mock('@/store/settingsStore', () => ({
  isElectron: () => mockState.isElectronValue,
  useSettingsStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      enableLogFile: mockState.enableLogFile,
      toggleLogFile: mockState.toggleLogFile,
      enableDebugPanel: false,
      toggleDebugPanel: vi.fn(),
      alphaChannel: mockState.alphaChannel,
      toggleAlphaChannel: mockState.toggleAlphaChannel,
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
      selector(mockChatStoreState),
    { getState: () => mockChatStoreState },
  ),
}));

vi.mock('@/store/providerStore', () => ({
  useProviderStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({ getBridge: () => ({ displayName: 'Wolf' }) }),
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
      sel({ isEnabled: (f: string) => !!mockState.flagsEnabled[f], flags: { a: 1, b: 2, c: 3 } }),
    { getState: () => ({ isEnabled: (f: string) => !!mockState.flagsEnabled[f], flags: { a: 1, b: 2, c: 3 } }) },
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
  ReleasesPanel: ({ open }: { open: boolean }) =>
    open ? <div data-testid="releases-panel">Releases Panel</div> : null,
}));


vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({}) }));

import { AdvancedTab } from '../../settings/AdvancedTab';

const flushPromises = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

beforeEach(() => {
  vi.clearAllMocks();
  mockState.isElectronValue = false;
  mockState.flagsEnabled = {};
  mockState.alphaChannel = false;
  mockState.enableLogFile = false;
  mockChatStoreState.providerReady = true;
  mockChatStoreState.providerError = null;
  mockChatStoreState.destroyProvider = vi.fn();
  mockChatStoreState.initializeProvider = vi.fn();
});

afterEach(() => cleanup());

describe('AdvancedTab — reconectar provider dispara initializeProvider', () => {
  it('deve chamar initializeProvider após timeout ao reconectar', async () => {
    vi.useFakeTimers();

    render(<AdvancedTab />);
    await vi.advanceTimersByTimeAsync(50);

    fireEvent.click(screen.getByText('Reconectar provider').closest('button')!);
    expect(mockChatStoreState.destroyProvider).toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(600);
    expect(mockChatStoreState.initializeProvider).toHaveBeenCalled();

    vi.useRealTimers();
  });
});

describe.skip('AdvancedTab — Feature Flags contagem (removed)', () => {
  it('deve mostrar contagem correta de flags', async () => {
    render(<AdvancedTab />);
    await flushPromises();

    expect(screen.getByText(/3 flags carregadas/)).toBeInTheDocument();
  });
});

describe('AdvancedTab — Electron Update Section', () => {
  it('deve renderizar badge Stable, botões e canal alpha', async () => {
    mockState.isElectronValue = true;
    render(<AdvancedTab />);
    await flushPromises();

    expect(screen.getByText('Atualizações')).toBeInTheDocument();
    expect(screen.getByText('Stable')).toBeInTheDocument();
    expect(screen.getByText('Ver versões')).toBeInTheDocument();
    expect(screen.getByText('Verificar atualizações')).toBeInTheDocument();
    expect(screen.getByText('Canal alpha')).toBeInTheDocument();
    expect(screen.getByText('Receber versões de teste antes do lançamento')).toBeInTheDocument();
  });

  it('deve renderizar badge Alpha quando alphaChannel=true', async () => {
    mockState.isElectronValue = true;
    mockState.alphaChannel = true;
    render(<AdvancedTab />);
    await flushPromises();

    expect(screen.getByText('Alpha')).toBeInTheDocument();
  });

  it('deve abrir ReleasesPanel ao clicar "Ver versões"', async () => {
    mockState.isElectronValue = true;
    render(<AdvancedTab />);
    await flushPromises();

    fireEvent.click(screen.getByText('Ver versões'));
    expect(screen.getByTestId('releases-panel')).toBeInTheDocument();
  });

  it('deve renderizar status "Você está atualizado"', async () => {
    mockState.isElectronValue = true;
    render(<AdvancedTab />);
    await flushPromises();

    expect(screen.getByText('Você está atualizado')).toBeInTheDocument();
  });
});

describe('AdvancedTab — diagnóstico com enableLogFile=true', () => {
  it('deve mostrar toggle de log file como habilitado', async () => {
    mockState.isElectronValue = true;
    mockState.flagsEnabled = { flag_log_files: true };
    mockState.enableLogFile = true;

    render(<AdvancedTab />);
    await flushPromises();

    expect(screen.getByText('Salvar logs em arquivo')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Salvar logs em arquivo' })).toBeInTheDocument();
  });
});

describe('AdvancedTab — footer com versão dev', () => {
  it('deve mostrar versão "dev" e texto informativo no footer', async () => {
    render(<AdvancedTab />);
    await flushPromises();

    const footer = screen.getByText(/Shadow v/);
    expect(footer.textContent).toContain('dev');
  });
});

describe('AdvancedTab — provider info renderização', () => {
  it('deve mostrar nome do provider e URL base', async () => {
    render(<AdvancedTab />);
    await flushPromises();

    expect(screen.getByText('Wolf')).toBeInTheDocument();
    expect(screen.getByText('URL base')).toBeInTheDocument();
  });
});

describe('AdvancedTab — limpar dados locais com confirm', () => {
  it('deve não limpar quando confirm retorna false', async () => {
    globalThis.confirm = vi.fn().mockReturnValue(false);
    const clearSpy = vi.spyOn(Storage.prototype, 'clear');

    render(<AdvancedTab />);
    await flushPromises();

    fireEvent.click(screen.getByText('Limpar dados locais').closest('button')!);
    expect(globalThis.confirm).toHaveBeenCalled();
    expect(clearSpy).not.toHaveBeenCalled();

    clearSpy.mockRestore();
  });
});

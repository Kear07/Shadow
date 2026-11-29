/**
 * Complemento de cobertura do AdvancedTab — cobre branches não testados.
 *
 * Foco: UpdateSection no Electron, Limpar cache, Feature Flags viewer.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';

const mockState = vi.hoisted(() => ({
  isElectronValue: false,
  flagsEnabled: {} as Record<string, boolean>,
}));

vi.mock('@/store/settingsStore', () => ({
  isElectron: () => mockState.isElectronValue,
  useSettingsStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      enableLogFile: false,
      toggleLogFile: vi.fn(),
      enableDebugPanel: false,
      toggleDebugPanel: vi.fn(),
      alphaChannel: false,
      toggleAlphaChannel: vi.fn(),
    }),
}));

vi.mock('@/store/chatStore', () => ({
  useChatStore: Object.assign(
    (selector: (s: Record<string, unknown>) => unknown) =>
      selector({
        destroyProvider: vi.fn(),
        providerReady: true,
        providerError: null,
        initializeProvider: vi.fn(),
      }),
    { getState: () => ({ initializeProvider: vi.fn() }) },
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
      sel({ isEnabled: (f: string) => !!mockState.flagsEnabled[f], flags: { a: true, b: false } }),
    { getState: () => ({ isEnabled: (f: string) => !!mockState.flagsEnabled[f], flags: { a: true, b: false } }) },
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

vi.mock('@/components/chat/ReleaseNotesDialog', () => ({ ReleaseNotesDialog: () => null }));
vi.mock('@/components/settings/ReleasesPanel', () => ({ ReleasesPanel: () => null }));

vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve({}) }));

import { AdvancedTab } from '../../settings/AdvancedTab';

const flushPromises = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

beforeEach(() => {
  vi.clearAllMocks();
  mockState.isElectronValue = false;
  mockState.flagsEnabled = {};
});

afterEach(() => cleanup());

describe('AdvancedTab coverage — Limpar dados locais', () => {
  it('deve renderizar botão e descrição de limpar dados locais', async () => {
    render(<AdvancedTab />);
    await flushPromises();

    expect(screen.getByText('Limpar dados locais')).toBeInTheDocument();
    expect(screen.getByText(/Remove todas as configurações salvas/)).toBeInTheDocument();
  });

  it('botão limpar dados é clicável sem crash quando confirm=false', async () => {
    globalThis.confirm = vi.fn().mockReturnValue(false);
    render(<AdvancedTab />);
    await flushPromises();

    // Deve não crashar ao clicar
    fireEvent.click(screen.getByText('Limpar dados locais').closest('button')!);
    // confirm foi chamado
    expect(globalThis.confirm).toHaveBeenCalled();
  });
});

describe('AdvancedTab coverage — Electron sections', () => {
  it('deve renderizar seção Atualizações no Electron', async () => {
    mockState.isElectronValue = true;
    render(<AdvancedTab />);
    await flushPromises();

    expect(screen.getByText('Atualizações')).toBeInTheDocument();
  });
});

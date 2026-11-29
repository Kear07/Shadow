import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { silenceConsole } from "@/__tests__/suppress-console";

// Mock window/document for applyTheme, applyFontSize, applyFontFamily, isElectron
// The settings store uses `persist` middleware which needs localStorage
let storage: Record<string, string>;

beforeEach(() => {
  // Silencia warnings do zustand persist (storage indisponível em node)
  silenceConsole('error', 'warn');

  storage = {};
  vi.stubGlobal('localStorage', {
    getItem: vi.fn((key: string) => storage[key] ?? null),
    setItem: vi.fn((key: string, value: string) => { storage[key] = value; }),
    removeItem: vi.fn((key: string) => { delete storage[key]; }),
    clear: vi.fn(() => { storage = {}; }),
    get length() { return Object.keys(storage).length; },
    key: vi.fn((i: number) => Object.keys(storage)[i] ?? null),
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

// We need to isolate the store between tests since zustand persist keeps state
// The simplest approach: import the store and reset it manually
import { useSettingsStore } from '@/store/settingsStore';
import { isElectron, getElectronAPI, getPlatform, isMacOS } from '@/store/settingsStore';

describe('settingsStore', () => {
  beforeEach(() => {
    // Reset to default values
    useSettingsStore.setState({
      showReasoning: true,
      showTimestamps: true,
      theme: 'dark',
      fontSize: 100,
      fontFamily: 'inter',
      soundEnabled: false,
      desktopNotifications: false,
      notifyOnComplete: true,
      notifyOnError: true,
      trayMode: false,
      alphaChannel: false,
      sidebarDefaultOpen: false,
      selectedModel: 'github-copilot/claude-opus-4.6',
      thinkingBudget: 'off',
      inputMode: 'build',
    });
  });

  // ─── Default values ────────────────────────────────────────────────

  describe('default values', () => {
    it('has showReasoning true by default', () => {
      expect(useSettingsStore.getState().showReasoning).toBe(true);
    });

    it('has showTimestamps true by default', () => {
      expect(useSettingsStore.getState().showTimestamps).toBe(true);
    });

    it('has dark theme by default', () => {
      expect(useSettingsStore.getState().theme).toBe('dark');
    });

    it('has fontSize 100 by default', () => {
      expect(useSettingsStore.getState().fontSize).toBe(100);
    });

    it('has fontFamily inter by default', () => {
      expect(useSettingsStore.getState().fontFamily).toBe('inter');
    });

    it('has soundEnabled false by default', () => {
      expect(useSettingsStore.getState().soundEnabled).toBe(false);
    });

    it('has desktopNotifications false by default', () => {
      expect(useSettingsStore.getState().desktopNotifications).toBe(false);
    });

    it('has notifyOnComplete true by default', () => {
      expect(useSettingsStore.getState().notifyOnComplete).toBe(true);
    });

    it('has notifyOnError true by default', () => {
      expect(useSettingsStore.getState().notifyOnError).toBe(true);
    });

    it('has trayMode false by default', () => {
      expect(useSettingsStore.getState().trayMode).toBe(false);
    });

    it('has alphaChannel false by default', () => {
      expect(useSettingsStore.getState().alphaChannel).toBe(false);
    });

    it('has sidebarDefaultOpen false by default', () => {
      expect(useSettingsStore.getState().sidebarDefaultOpen).toBe(false);
    });

    it('has default selectedModel', () => {
      expect(useSettingsStore.getState().selectedModel).toBe('github-copilot/claude-opus-4.6');
    });

    it('has thinkingBudget off by default', () => {
      expect(useSettingsStore.getState().thinkingBudget).toBe('off');
    });

    it('has inputMode build by default', () => {
      expect(useSettingsStore.getState().inputMode).toBe('build');
    });
  });

  // ─── Toggle functions ──────────────────────────────────────────────

  describe('toggleShowReasoning', () => {
    it('toggles from true to false', () => {
      useSettingsStore.getState().toggleShowReasoning();
      expect(useSettingsStore.getState().showReasoning).toBe(false);
    });

    it('toggles from false to true', () => {
      useSettingsStore.setState({ showReasoning: false });
      useSettingsStore.getState().toggleShowReasoning();
      expect(useSettingsStore.getState().showReasoning).toBe(true);
    });
  });

  describe('toggleTimestamps', () => {
    it('toggles timestamps', () => {
      useSettingsStore.getState().toggleTimestamps();
      expect(useSettingsStore.getState().showTimestamps).toBe(false);

      useSettingsStore.getState().toggleTimestamps();
      expect(useSettingsStore.getState().showTimestamps).toBe(true);
    });
  });

  describe('toggleSound', () => {
    it('toggles soundEnabled', () => {
      useSettingsStore.getState().toggleSound();
      expect(useSettingsStore.getState().soundEnabled).toBe(true);

      useSettingsStore.getState().toggleSound();
      expect(useSettingsStore.getState().soundEnabled).toBe(false);
    });
  });

  describe('toggleDesktopNotifications', () => {
    it('toggles desktopNotifications', () => {
      useSettingsStore.getState().toggleDesktopNotifications();
      expect(useSettingsStore.getState().desktopNotifications).toBe(true);
    });
  });

  describe('toggleNotifyOnComplete', () => {
    it('toggles notifyOnComplete', () => {
      useSettingsStore.getState().toggleNotifyOnComplete();
      expect(useSettingsStore.getState().notifyOnComplete).toBe(false);
    });
  });

  describe('toggleNotifyOnError', () => {
    it('toggles notifyOnError', () => {
      useSettingsStore.getState().toggleNotifyOnError();
      expect(useSettingsStore.getState().notifyOnError).toBe(false);
    });
  });

  describe('toggleSidebarDefaultOpen', () => {
    it('toggles sidebarDefaultOpen', () => {
      useSettingsStore.getState().toggleSidebarDefaultOpen();
      expect(useSettingsStore.getState().sidebarDefaultOpen).toBe(true);
    });
  });

  describe('toggleDebugPanel', () => {
    it('alterna de false para true', () => {
      useSettingsStore.setState({ enableDebugPanel: false });
      useSettingsStore.getState().toggleDebugPanel();
      expect(useSettingsStore.getState().enableDebugPanel).toBe(true);
    });

    it('alterna de true para false', () => {
      useSettingsStore.setState({ enableDebugPanel: true });
      useSettingsStore.getState().toggleDebugPanel();
      expect(useSettingsStore.getState().enableDebugPanel).toBe(false);
    });
  });

  describe('toggleAlphaChannel', () => {
    it('toggles from false to true', () => {
      useSettingsStore.getState().toggleAlphaChannel();
      expect(useSettingsStore.getState().alphaChannel).toBe(true);
    });

    it('toggles from true to false', () => {
      useSettingsStore.setState({ alphaChannel: true });
      useSettingsStore.getState().toggleAlphaChannel();
      expect(useSettingsStore.getState().alphaChannel).toBe(false);
    });
  });

  // ─── Setter functions ──────────────────────────────────────────────

  describe('setTheme', () => {
    it('sets theme to light', () => {
      useSettingsStore.getState().setTheme('light');
      expect(useSettingsStore.getState().theme).toBe('light');
    });

    it('sets theme to system', () => {
      useSettingsStore.getState().setTheme('system');
      expect(useSettingsStore.getState().theme).toBe('system');
    });

    it('sets theme to dark', () => {
      useSettingsStore.getState().setTheme('light');
      useSettingsStore.getState().setTheme('dark');
      expect(useSettingsStore.getState().theme).toBe('dark');
    });
  });

  describe('setFontSize', () => {
    it('sets font size', () => {
      useSettingsStore.getState().setFontSize(120);
      expect(useSettingsStore.getState().fontSize).toBe(120);
    });
  });

  describe('setFontFamily', () => {
    it('sets font family', () => {
      useSettingsStore.getState().setFontFamily('geist');
      expect(useSettingsStore.getState().fontFamily).toBe('geist');
    });

    it('sets monospace font family', () => {
      useSettingsStore.getState().setFontFamily('jetbrains');
      expect(useSettingsStore.getState().fontFamily).toBe('jetbrains');
    });
  });

  describe('setSelectedModel', () => {
    it('sets model', () => {
      useSettingsStore.getState().setSelectedModel('openai/gpt-4o');
      expect(useSettingsStore.getState().selectedModel).toBe('openai/gpt-4o');
    });
  });

  describe('setThinkingBudget', () => {
    it('sets thinking budget', () => {
      useSettingsStore.getState().setThinkingBudget('high');
      expect(useSettingsStore.getState().thinkingBudget).toBe('high');
    });

    it('cycles through all values', () => {
      const values = ['off', 'low', 'medium', 'high'] as const;
      for (const v of values) {
        useSettingsStore.getState().setThinkingBudget(v);
        expect(useSettingsStore.getState().thinkingBudget).toBe(v);
      }
    });
  });

  describe('setInputMode', () => {
    it('sets input mode to plan', () => {
      useSettingsStore.getState().setInputMode('plan');
      expect(useSettingsStore.getState().inputMode).toBe('plan');
    });

    it('sets input mode to build', () => {
      useSettingsStore.getState().setInputMode('plan');
      useSettingsStore.getState().setInputMode('build');
      expect(useSettingsStore.getState().inputMode).toBe('build');
    });
  });
});

// ─── Platform detection helpers ──────────────────────────────────────

// Helper: acessa window como objeto genérico (environment: node não tem Window tipado)
 
const win = () => globalThis.window as any;

describe('getPlatform / isMacOS', () => {
  beforeEach(() => {
    // Garante que window existe (environment: node não tem window por padrão)
    if (typeof globalThis.window === 'undefined') {
      vi.stubGlobal('window', {});
    }
    // Limpa electronAPI entre testes
    delete win().electronAPI;
  });

  afterEach(() => {
    delete win().electronAPI;
  });

  it('retorna platform do electronAPI quando disponível (darwin)', () => {
    win().electronAPI = { platform: 'darwin', arch: 'arm64' };
    expect(getPlatform()).toBe('darwin');
    expect(isMacOS()).toBe(true);
  });

  it('retorna platform do electronAPI quando disponível (win32)', () => {
    win().electronAPI = { platform: 'win32', arch: 'x64' };
    expect(getPlatform()).toBe('win32');
    expect(isMacOS()).toBe(false);
  });

  it('retorna platform do electronAPI quando disponível (linux)', () => {
    win().electronAPI = { platform: 'linux', arch: 'x64' };
    expect(getPlatform()).toBe('linux');
    expect(isMacOS()).toBe(false);
  });

  it('fallback para userAgent quando electronAPI ausente (Windows)', () => {
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' });
    expect(getPlatform()).toBe('win32');
    expect(isMacOS()).toBe(false);
    vi.unstubAllGlobals();
    // Restaura window e localStorage após unstub
    vi.stubGlobal('window', {});
    vi.stubGlobal('localStorage', {
      getItem: vi.fn(() => null), setItem: vi.fn(), removeItem: vi.fn(),
      clear: vi.fn(), get length() { return 0; }, key: vi.fn(() => null),
    });
  });

  it('fallback para userAgent quando electronAPI ausente (macOS)', () => {
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' });
    expect(getPlatform()).toBe('darwin');
    expect(isMacOS()).toBe(true);
    vi.unstubAllGlobals();
    vi.stubGlobal('window', {});
    vi.stubGlobal('localStorage', {
      getItem: vi.fn(() => null), setItem: vi.fn(), removeItem: vi.fn(),
      clear: vi.fn(), get length() { return 0; }, key: vi.fn(() => null),
    });
  });

  it('fallback para userAgent quando electronAPI ausente (Linux)', () => {
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' });
    expect(getPlatform()).toBe('linux');
    expect(isMacOS()).toBe(false);
    vi.unstubAllGlobals();
    vi.stubGlobal('window', {});
    vi.stubGlobal('localStorage', {
      getItem: vi.fn(() => null), setItem: vi.fn(), removeItem: vi.fn(),
      clear: vi.fn(), get length() { return 0; }, key: vi.fn(() => null),
    });
  });

  it('isElectron retorna false quando electronAPI não existe', () => {
    expect(isElectron()).toBe(false);
    expect(getElectronAPI()).toBeNull();
  });

  it('isElectron retorna true quando electronAPI existe', () => {
    win().electronAPI = { platform: 'darwin', arch: 'arm64' };
    expect(isElectron()).toBe(true);
    expect(getElectronAPI()).toBeTruthy();
  });
});

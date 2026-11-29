import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { createElement } from 'react';

// Mock settingsStore ANTES de importar ThemeProvider
// vi.mock é hoisted — não pode referenciar variáveis externas no factory
vi.mock('@/store/settingsStore', () => {
  const store = vi.fn((selector: (s: any) => any) => {
    const state = (store as any).__state ?? {
      theme: 'dark',
      colorScheme: 'default',
      fontSize: 'normal',
      fontFamily: 'default',
    };
    return selector(state);
  });
  (store as any).__state = null; // overridable per-test
  (store as any).getState = () => (store as any).__state ?? {
    theme: 'dark',
    colorScheme: 'default',
    fontSize: 'normal',
    fontFamily: 'default',
  };
  (store as any).subscribe = vi.fn(() => vi.fn());
  (store as any).setState = vi.fn();
  (store as any).destroy = vi.fn();

  return {
    useSettingsStore: store,
    applyTheme: vi.fn(),
    applyFontSize: vi.fn(),
    applyFontFamily: vi.fn(),
    applyColorScheme: vi.fn(),
    isElectron: vi.fn(() => false),
    isMacOS: vi.fn(() => false),
  };
});

import {
  useSettingsStore,
  applyTheme,
  applyFontSize,
  applyFontFamily,
  applyColorScheme,
  isElectron,
  isMacOS,
} from '@/store/settingsStore';
import { ThemeProvider } from '@/components/ThemeProvider';

/** Helper: configura o estado retornado pelo mock do store */
function setStoreState(state: Record<string, string>) {
  (useSettingsStore as any).__state = state;
}

/** Helper: renderiza ThemeProvider com um child simples */
function renderProvider() {
  return render(createElement(ThemeProvider, null, createElement('div')));
}

describe('ThemeProvider — electron-mac corner radius', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setStoreState({ theme: 'dark', colorScheme: 'default', fontSize: 'normal', fontFamily: 'default' });
  });

  afterEach(() => {
    cleanup();
    document.documentElement.classList.remove('electron-mac');
    setStoreState(null as any);
  });

  it('deve adicionar classe electron-mac quando Electron + macOS', () => {
    vi.mocked(isElectron).mockReturnValue(true);
    vi.mocked(isMacOS).mockReturnValue(true);

    renderProvider();

    expect(document.documentElement.classList.contains('electron-mac')).toBe(true);
  });

  it('NÃO deve adicionar classe quando não é Electron', () => {
    vi.mocked(isElectron).mockReturnValue(false);
    vi.mocked(isMacOS).mockReturnValue(true);

    renderProvider();

    expect(document.documentElement.classList.contains('electron-mac')).toBe(false);
  });

  it('NÃO deve adicionar classe quando Electron mas não macOS (Windows/Linux)', () => {
    vi.mocked(isElectron).mockReturnValue(true);
    vi.mocked(isMacOS).mockReturnValue(false);

    renderProvider();

    expect(document.documentElement.classList.contains('electron-mac')).toBe(false);
  });

  it('NÃO deve adicionar classe quando browser puro (sem Electron)', () => {
    vi.mocked(isElectron).mockReturnValue(false);
    vi.mocked(isMacOS).mockReturnValue(false);

    renderProvider();

    expect(document.documentElement.classList.contains('electron-mac')).toBe(false);
  });
});

describe('ThemeProvider — apply functions no mount', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setStoreState({ theme: 'dark', colorScheme: 'default', fontSize: 'normal', fontFamily: 'default' });
  });

  afterEach(() => {
    cleanup();
    setStoreState(null as any);
  });

  it('applyTheme chamado no mount com valor do store', () => {
    renderProvider();
    expect(applyTheme).toHaveBeenCalledWith('dark');
  });

  it('applyColorScheme chamado no mount com valor do store', () => {
    renderProvider();
    expect(applyColorScheme).toHaveBeenCalledWith('default', 'dark');
  });

  it('applyFontSize chamado no mount com valor do store', () => {
    renderProvider();
    expect(applyFontSize).toHaveBeenCalledWith('normal');
  });

  it('applyFontFamily chamado no mount com valor do store', () => {
    renderProvider();
    expect(applyFontFamily).toHaveBeenCalledWith('default');
  });
});

describe('ThemeProvider — system theme matchMedia listener', () => {
  let addEventListenerSpy: ReturnType<typeof vi.fn>;
  let removeEventListenerSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    addEventListenerSpy = vi.fn();
    removeEventListenerSpy = vi.fn();
    window.matchMedia = vi.fn().mockReturnValue({
      matches: false,
      addEventListener: addEventListenerSpy,
      removeEventListener: removeEventListenerSpy,
    });
  });

  afterEach(() => {
    cleanup();
    setStoreState(null as any);
  });

  it('theme "system" → matchMedia listener registrado', () => {
    setStoreState({ theme: 'system', colorScheme: 'default', fontSize: 'normal', fontFamily: 'default' });

    renderProvider();

    expect(window.matchMedia).toHaveBeenCalledWith('(prefers-color-scheme: dark)');
    expect(addEventListenerSpy).toHaveBeenCalledWith('change', expect.any(Function));
  });

  it('theme "dark" → matchMedia listener NÃO registrado', () => {
    setStoreState({ theme: 'dark', colorScheme: 'default', fontSize: 'normal', fontFamily: 'default' });

    renderProvider();

    expect(addEventListenerSpy).not.toHaveBeenCalled();
  });
});

describe('ThemeProvider — Tab key preventDefault', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setStoreState({ theme: 'dark', colorScheme: 'default', fontSize: 'normal', fontFamily: 'default' });
  });

  afterEach(() => {
    cleanup();
    setStoreState(null as any);
  });

  it('Tab keydown deve ser prevenido (preventDefault chamado)', () => {
    renderProvider();

    const event = new KeyboardEvent('keydown', {
      key: 'Tab',
      bubbles: true,
      cancelable: true,
    });
    const preventSpy = vi.spyOn(event, 'preventDefault');

    document.dispatchEvent(event);

    expect(preventSpy).toHaveBeenCalledTimes(1);
  });

  it('outras teclas NÃO devem ter preventDefault', () => {
    renderProvider();

    const event = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    const preventSpy = vi.spyOn(event, 'preventDefault');

    document.dispatchEvent(event);

    expect(preventSpy).not.toHaveBeenCalled();
  });
});

describe('ThemeProvider — renderiza children', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setStoreState({ theme: 'dark', colorScheme: 'default', fontSize: 'normal', fontFamily: 'default' });
  });

  afterEach(() => {
    cleanup();
    setStoreState(null as any);
  });

  it('deve renderizar children passados como prop', () => {
    const { getByText } = render(
      createElement(ThemeProvider, null, createElement('span', null, 'filho visível')),
    );

    expect(getByText('filho visível')).toBeInTheDocument();
  });
});

/**
 * Testes de renderização do GeneralTab — configurações gerais.
 *
 * Cenários cobertos:
 * - Renderiza seção Tema com SegmentedControl
 * - Renderiza seção Tipografia com slider e select
 * - Renderiza toggles de Exibição
 * - Renderiza seção Notificações
 * - NÃO renderiza seção Desktop fora do Electron
 * - Renderiza seção Áudio (collapsible)
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';

// ── Hoisted mutable state ──

const mockSettingsState = vi.hoisted(() => ({
  showReasoning: true,
  showTimestamps: false,
  theme: 'dark' as string,
  colorScheme: 'midnight' as string,
  fontSize: 100,
  fontFamily: 'inter' as string,
  desktopNotifications: true,
  trayMode: false,
  sidebarDefaultOpen: true,
  showStreamingAurora: true,
  toggleShowReasoning: vi.fn(),
  toggleTimestamps: vi.fn(),
  setTheme: vi.fn(),
  setColorScheme: vi.fn(),
  setFontSize: vi.fn(),
  setFontFamily: vi.fn(),
  toggleDesktopNotifications: vi.fn(),
  toggleTrayMode: vi.fn(),
  toggleSidebarDefaultOpen: vi.fn(),
  toggleStreamingAurora: vi.fn(),
}));

// ── Mocks ──

vi.mock('@/store/settingsStore', () => ({
  useSettingsStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector(mockSettingsState),
}));

vi.mock('@/lib/utils', () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(' '),
}));

vi.mock('@/lib/colorSchemes', () => ({
  COLOR_SCHEMES: [
    {
      id: 'midnight',
      name: 'Midnight',
      description: 'Escuro total',
      preview: { dark: ['#000', '#111', '#222'], light: ['#fff', '#eee', '#ddd'] },
    },
    {
      id: 'midnight',
      name: 'midnight',
      description: 'Tons de azul',
      preview: { dark: ['#001', '#012', '#023'], light: ['#eef', '#dde', '#ccd'] },
    },
  ],
}));

vi.mock('@/lib/sounds', () => ({
  sounds: [
    { id: 'iron-man', label: 'Iron Man', src: '/sounds/iron-man.mp3' },
    { id: 'pop', label: 'Pop', src: '/sounds/pop.mp3' },
  ],
  getSoundSettings: () => ({
    muted: false,
    sendSound: 'wolf',
    receiveSound: 'pop',
    sendVolume: 0.5,
    receiveVolume: 0.5,
  }),
  updateSoundSettings: vi.fn(),
  subscribeSettings: vi.fn(() => vi.fn()),
  previewSound: vi.fn(),
}));

vi.mock('@/design-system', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
}));

import { GeneralTab } from '../GeneralTab';

const flushPromises = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

describe('GeneralTab — renderização', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSettingsState.showReasoning = true;
    mockSettingsState.showTimestamps = false;
    mockSettingsState.theme = 'dark';
    mockSettingsState.fontSize = 100;
    mockSettingsState.fontFamily = 'inter';
    mockSettingsState.desktopNotifications = true;
    mockSettingsState.sidebarDefaultOpen = true;
    mockSettingsState.showStreamingAurora = true;
  });

  afterEach(() => {
    cleanup();
  });

  // ── Tema ──

  it('deve renderizar seção Tema', async () => {
    render(<GeneralTab />);
    await flushPromises();
    expect(screen.getByText('Tema')).toBeInTheDocument();
  });

  it('deve renderizar opções de tema: Claro, Escuro, Sistema', async () => {
    render(<GeneralTab />);
    await flushPromises();
    expect(screen.getByText('Claro')).toBeInTheDocument();
    expect(screen.getByText('Escuro')).toBeInTheDocument();
    expect(screen.getByText('Sistema')).toBeInTheDocument();
  });

  it('deve renderizar esquemas de cores', async () => {
    render(<GeneralTab />);
    await flushPromises();
    expect(screen.getByText('Midnight')).toBeInTheDocument();
    expect(screen.getByText('midnight')).toBeInTheDocument();
  });

  it('deve renderizar label "Esquema de cores"', async () => {
    render(<GeneralTab />);
    await flushPromises();
    expect(screen.getByText('Esquema de cores')).toBeInTheDocument();
  });

  // ── Tipografia ──

  it('deve renderizar seção Tipografia', async () => {
    render(<GeneralTab />);
    await flushPromises();
    expect(screen.getByText('Tipografia')).toBeInTheDocument();
  });

  it('deve renderizar label "Tamanho do texto"', async () => {
    render(<GeneralTab />);
    await flushPromises();
    expect(screen.getByText('Tamanho do texto')).toBeInTheDocument();
  });

  it('deve renderizar label "Fonte"', async () => {
    render(<GeneralTab />);
    await flushPromises();
    expect(screen.getByText('Fonte')).toBeInTheDocument();
  });

  it('deve renderizar preview de tipografia', async () => {
    render(<GeneralTab />);
    await flushPromises();
    expect(screen.getByText('Olá! Como posso ajudar hoje? The quick brown fox.')).toBeInTheDocument();
  });

  // ── Exibição ──

  it('deve renderizar seção Exibição', async () => {
    render(<GeneralTab />);
    await flushPromises();
    expect(screen.getByText('Exibição')).toBeInTheDocument();
  });

  it('deve renderizar toggle "Exibir raciocínio"', async () => {
    render(<GeneralTab />);
    await flushPromises();
    expect(screen.getByText('Exibir raciocínio')).toBeInTheDocument();
  });

  it('deve renderizar toggle "Exibir timestamps"', async () => {
    render(<GeneralTab />);
    await flushPromises();
    expect(screen.getByText('Exibir timestamps')).toBeInTheDocument();
  });

  it('deve renderizar toggle "Sidebar aberta por padrão"', async () => {
    render(<GeneralTab />);
    await flushPromises();
    expect(screen.getByText('Sidebar aberta por padrão')).toBeInTheDocument();
  });

  it('deve renderizar toggle "Animação de fundo"', async () => {
    render(<GeneralTab />);
    await flushPromises();
    expect(screen.getByText('Animação de fundo')).toBeInTheDocument();
  });

  // ── Notificações ──

  it('deve renderizar seção Notificações', async () => {
    render(<GeneralTab />);
    await flushPromises();
    expect(screen.getByText('Notificações')).toBeInTheDocument();
  });

  it('deve renderizar toggle "Notificações desktop"', async () => {
    render(<GeneralTab />);
    await flushPromises();
    expect(screen.getByText('Notificações desktop')).toBeInTheDocument();
  });

  // ── Desktop (Electron only) ──

  it('NÃO deve renderizar seção Desktop fora do Electron', async () => {
    render(<GeneralTab />);
    await flushPromises();
    expect(screen.queryByText('Modo status bar')).not.toBeInTheDocument();
  });

  // ── Áudio ──

  it('deve renderizar seção Áudio (collapsible)', async () => {
    render(<GeneralTab />);
    await flushPromises();
    expect(screen.getByText('Áudio')).toBeInTheDocument();
  });

  // ── Título ──

  it('deve renderizar título "Geral"', async () => {
    render(<GeneralTab />);
    await flushPromises();
    expect(screen.getByText('Geral')).toBeInTheDocument();
  });
});

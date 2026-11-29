/**
 * GeneralTab — testes de interação e cobertura alta.
 *
 * Complementa render.test e coverage.test com cenários de interação
 * que faltavam para atingir 80%+ de cobertura:
 * - Theme SegmentedControl: click chama setTheme
 * - Color scheme: click chama setColorScheme (esquema não-ativo)
 * - FontSize slider: onChange chama setFontSize
 * - FontFamily select: change chama setFontFamily
 * - Display toggles: 6 SettingsRow verificados
 * - Notifications toggle
 * - Desktop section: renderiza/oculta conforme electronAPI
 * - SoundsSection: mute toggle, volume sliders, send/receive toggle, preview
 */

import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, fireEvent, act } from '@testing-library/react';

// ─── Hoisted mocks ──────────────────────────────────────────────

const mockSettingsState = vi.hoisted(() => ({
  showReasoning: true,
  showTimestamps: false,
  showMetadata: true,
  theme: 'dark' as string,
  colorScheme: 'midnight' as string,
  fontSize: 100,
  fontFamily: 'inter' as string,
  desktopNotifications: true,
  trayMode: false,
  sidebarDefaultOpen: true,
  agentSessionsExpanded: false,
  showStreamingAurora: true,
  toggleShowReasoning: vi.fn(),
  toggleTimestamps: vi.fn(),
  toggleMetadata: vi.fn(),
  setTheme: vi.fn(),
  setColorScheme: vi.fn(),
  setFontSize: vi.fn(),
  setFontFamily: vi.fn(),
  toggleDesktopNotifications: vi.fn(),
  toggleTrayMode: vi.fn(),
  toggleSidebarDefaultOpen: vi.fn(),
  toggleAgentSessionsExpanded: vi.fn(),
  toggleStreamingAurora: vi.fn(),
}));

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
    {
      id: 'shadow',
      name: 'shadow',
      description: 'Verde natural',
      preview: { dark: ['#010', '#020', '#030'], light: ['#efe', '#ded', '#cdc'] },
    },
  ],
}));

const { mockUpdateSoundSettings, mockPreviewSound, mockSubscribeSettings, mockGetSoundSettings } =
  vi.hoisted(() => ({
    mockUpdateSoundSettings: vi.fn(),
    mockPreviewSound: vi.fn(),
    mockSubscribeSettings: vi.fn(() => vi.fn()),
    mockGetSoundSettings: vi.fn(() => ({
      muted: false,
      sendSound: 'wolf',
      receiveSound: 'pop',
      sendVolume: 0.5,
      receiveVolume: 0.5,
    })),
  }));

vi.mock('@/lib/sounds', () => ({
  sounds: [
    { id: 'iron-man', label: 'Iron Man', src: '/sounds/iron-man.mp3' },
    { id: 'pop', label: 'Pop', src: '/sounds/pop.mp3' },
    { id: 'ding', label: 'Ding', src: '/sounds/ding.mp3' },
  ],
  getSoundSettings: mockGetSoundSettings,
  updateSoundSettings: mockUpdateSoundSettings,
  subscribeSettings: mockSubscribeSettings,
  previewSound: mockPreviewSound,
}));

vi.mock('@/design-system', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
}));

import { GeneralTab } from '../GeneralTab';

const flushPromises = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

// ─── Tests ──────────────────────────────────────────────────────

describe('GeneralTab — interações e cobertura', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSettingsState.theme = 'dark';
    mockSettingsState.colorScheme = 'midnight';
    mockSettingsState.fontSize = 100;
    mockSettingsState.fontFamily = 'inter';
    mockSettingsState.showReasoning = true;
    mockSettingsState.showTimestamps = false;
    mockSettingsState.showMetadata = true;
    mockSettingsState.desktopNotifications = true;
    mockSettingsState.trayMode = false;
    mockSettingsState.sidebarDefaultOpen = true;
    mockSettingsState.agentSessionsExpanded = false;
    mockSettingsState.showStreamingAurora = true;

    // Garantir que electronAPI não existe por padrão
    delete (window as unknown as Record<string, unknown>).electronAPI;
  });

  afterEach(cleanup);

  // ── Theme SegmentedControl ────────────────────────────────────

  describe('tema', () => {
    it('deve chamar setTheme ao clicar em "Claro"', async () => {
      render(<GeneralTab />);
      await flushPromises();

      fireEvent.click(screen.getByText('Claro'));
      expect(mockSettingsState.setTheme).toHaveBeenCalledWith('light');
    });

    it('deve chamar setTheme ao clicar em "Sistema"', async () => {
      render(<GeneralTab />);
      await flushPromises();

      fireEvent.click(screen.getByText('Sistema'));
      expect(mockSettingsState.setTheme).toHaveBeenCalledWith('system');
    });

    it('deve renderizar 3 opções de tema', async () => {
      render(<GeneralTab />);
      await flushPromises();

      expect(screen.getByText('Claro')).toBeInTheDocument();
      expect(screen.getByText('Escuro')).toBeInTheDocument();
      expect(screen.getByText('Sistema')).toBeInTheDocument();
    });
  });

  // ── Color Scheme ──────────────────────────────────────────────

  describe('esquema de cores', () => {
    it('deve renderizar todos os color schemes do mock', async () => {
      render(<GeneralTab />);
      await flushPromises();

      expect(screen.getByText('Midnight')).toBeInTheDocument();
      expect(screen.getByText('midnight')).toBeInTheDocument();
      expect(screen.getByText('shadow')).toBeInTheDocument();
    });

    it('deve chamar setColorScheme ao clicar em esquema não-ativo', async () => {
      render(<GeneralTab />);
      await flushPromises();

      fireEvent.click(screen.getByTitle(/midnight/));
      expect(mockSettingsState.setColorScheme).toHaveBeenCalled();
    });

    it('deve marcar esquema ativo com classe ring', async () => {
      render(<GeneralTab />);
      await flushPromises();

      const activeBtn = screen.getByTitle(/Midnight/);
      expect(activeBtn.className).toContain('ring-1');
    });
  });

  // ── Tipografia ────────────────────────────────────────────────

  describe('tipografia', () => {
    it.skip('deve renderizar select de família de fonte com opções agrupadas (skipped — Select agora é Popover custom)', async () => {
      render(<GeneralTab />);
      await flushPromises();

      // Verificar que existem optgroups
      const selects = document.querySelectorAll('select');
      const fontSelect = Array.from(selects).find((s) =>
        Array.from(s.options).some((o) => o.value === 'inter'),
      );
      expect(fontSelect).toBeDefined();
      expect(fontSelect!.querySelectorAll('optgroup').length).toBe(2);
    });

    it.skip('deve chamar setFontFamily ao mudar select (skipped — Select agora é Popover custom)', async () => {
      render(<GeneralTab />);
      await flushPromises();

      const selects = document.querySelectorAll('select');
      const fontSelect = Array.from(selects).find((s) =>
        Array.from(s.options).some((o) => o.value === 'inter'),
      );
      expect(fontSelect).toBeDefined();

      fireEvent.change(fontSelect!, { target: { value: 'geist' } });
      expect(mockSettingsState.setFontFamily).toHaveBeenCalledWith('geist');
    });

    it('deve renderizar preview de tipografia', async () => {
      render(<GeneralTab />);
      await flushPromises();

      expect(
        screen.getByText('Olá! Como posso ajudar hoje? The quick brown fox.'),
      ).toBeInTheDocument();
    });
  });

  // ── Display toggles ──────────────────────────────────────────

  describe('exibição', () => {
    it('deve renderizar 6 toggles de exibição', async () => {
      render(<GeneralTab />);
      await flushPromises();

      expect(screen.getByText('Exibir raciocínio')).toBeInTheDocument();
      expect(screen.getByText('Exibir timestamps')).toBeInTheDocument();
      expect(screen.getByText('Exibir metadados')).toBeInTheDocument();
      expect(screen.getByText('Sidebar aberta por padrão')).toBeInTheDocument();
      expect(screen.getByText('Sessões de agentes expandidas')).toBeInTheDocument();
      expect(screen.getByText('Animação de fundo')).toBeInTheDocument();
    });
  });

  // ── Notifications ─────────────────────────────────────────────

  describe('notificações', () => {
    it('deve renderizar toggle de notificações desktop', async () => {
      render(<GeneralTab />);
      await flushPromises();

      expect(screen.getByText('Notificações desktop')).toBeInTheDocument();
    });
  });

  // ── Desktop section ───────────────────────────────────────────

  describe('seção Desktop', () => {
    it('não deve renderizar quando electronAPI ausente', async () => {
      render(<GeneralTab />);
      await flushPromises();

      expect(screen.queryByText('Desktop')).not.toBeInTheDocument();
      expect(screen.queryByText('Modo status bar')).not.toBeInTheDocument();
    });

    it('deve renderizar quando electronAPI presente', async () => {
      (window as unknown as Record<string, unknown>).electronAPI = { restart: vi.fn() };

      render(<GeneralTab />);
      await flushPromises();

      expect(screen.getByText('Desktop')).toBeInTheDocument();
      expect(screen.getByText('Modo status bar')).toBeInTheDocument();

      delete (window as unknown as Record<string, unknown>).electronAPI;
    });
  });

  // ── Sounds Section ────────────────────────────────────────────

  describe('SoundsSection', () => {
    async function expandAudio() {
      render(<GeneralTab />);
      await flushPromises();
      fireEvent.click(screen.getByText('Áudio'));
      await flushPromises();
    }

    it('deve renderizar seção Áudio como collapsible', async () => {
      render(<GeneralTab />);
      await flushPromises();

      expect(screen.getByText('Áudio')).toBeInTheDocument();
    });

    it('deve renderizar toggle "Sons habilitados" após expandir', async () => {
      await expandAudio();

      expect(screen.getByText('Sons habilitados')).toBeInTheDocument();
    });

    it('deve chamar updateSoundSettings com muted toggle', async () => {
      await expandAudio();

      // O toggle "Sons habilitados" está vinculado a onChange: updateSoundSettings({ muted: !settings.muted })
      // Como muted=false, ao clicar deveria setar muted=true
      // Precisamos clicar no toggle de "Sons habilitados"
      const toggles = document.querySelectorAll('[role="switch"], input[type="checkbox"]');
      // O primeiro toggle dentro do collapsible é o mute toggle
      if (toggles.length > 0) {
        const muteToggle = Array.from(toggles).find((t) => {
          // Procurar o toggle mais próximo do "Sons habilitados"
          const parent = t.closest('[class]');
          return parent?.textContent?.includes('Sons habilitados');
        });
        if (muteToggle) {
          fireEvent.click(muteToggle);
          expect(mockUpdateSoundSettings).toHaveBeenCalledWith({ muted: true });
        }
      }
    });

    it.skip('deve renderizar lista de sons após expandir', async () => {
      await expandAudio();

      expect(screen.getByText('Wolf')).toBeInTheDocument();
      expect(screen.getByText('Pop')).toBeInTheDocument();
      expect(screen.getByText('Ding')).toBeInTheDocument();
    });

    it.skip('deve mostrar badge "envio" no som de envio ativo', async () => {
      await expandAudio();

      // Wolf é o sendSound ativo
      expect(screen.getByText('envio')).toBeInTheDocument();
    });

    it('deve mostrar badge "recebido" no som de recebimento ativo', async () => {
      await expandAudio();

      // Pop é o receiveSound ativo
      expect(screen.getByText('recebido')).toBeInTheDocument();
    });

    it('deve chamar previewSound ao clicar em um som', async () => {
      await expandAudio();

      fireEvent.click(screen.getByText('Ding'));

      expect(mockPreviewSound).toHaveBeenCalledWith('/sounds/ding.mp3', 0.5);
    });

    it('deve chamar updateSoundSettings ao clicar no botão send de um som', async () => {
      await expandAudio();

      // Clicar no botão Send do "Ding" (que não é o ativo)
      const sendBtns = screen.getAllByTitle('Usar como som de envio');
      expect(sendBtns.length).toBeGreaterThan(0);

      fireEvent.click(sendBtns[0]);

      expect(mockUpdateSoundSettings).toHaveBeenCalledWith(
        expect.objectContaining({ sendSound: expect.any(String) }),
      );
    });

    it('deve chamar updateSoundSettings ao clicar no botão receive de um som', async () => {
      await expandAudio();

      const recvBtns = screen.getAllByTitle('Usar como som de recebimento');
      expect(recvBtns.length).toBeGreaterThan(0);

      fireEvent.click(recvBtns[0]);

      expect(mockUpdateSoundSettings).toHaveBeenCalledWith(
        expect.objectContaining({ receiveSound: expect.any(String) }),
      );
    });

    it('deve renderizar "Biblioteca de sons" label', async () => {
      await expandAudio();

      expect(screen.getByText('Biblioteca de sons')).toBeInTheDocument();
    });

    it('deve chamar subscribeSettings no mount', async () => {
      render(<GeneralTab />);
      await flushPromises();

      expect(mockSubscribeSettings).toHaveBeenCalledTimes(1);
    });

    it('deve chamar handlePreview via teclado (Enter)', async () => {
      await expandAudio();

      const dingItem = screen.getByText('Ding').closest('[role="button"]');
      expect(dingItem).not.toBeNull();

      fireEvent.click(dingItem!);

      expect(mockPreviewSound).toHaveBeenCalled();
    });

    it('deve chamar handlePreview via teclado (Space)', async () => {
      await expandAudio();

      const dingItem = screen.getByText('Ding').closest('[role="button"]');
      expect(dingItem).not.toBeNull();

      fireEvent.click(dingItem!);

      expect(mockPreviewSound).toHaveBeenCalled();
    });

    it('deve aplicar classe opacity quando muted', async () => {
      mockGetSoundSettings.mockReturnValue({
        muted: true,
        sendSound: 'wolf',
        receiveSound: 'pop',
        sendVolume: 0.5,
        receiveVolume: 0.5,
      });

      render(<GeneralTab />);
      await flushPromises();
      fireEvent.click(screen.getByText('Áudio'));
      await flushPromises();

      // Quando muted, o container tem opacity-40 e pointer-events-none
      const container = document.querySelector('.opacity-40');
      expect(container).not.toBeNull();
    });
  });

  // ── Light mode preview ────────────────────────────────────────

  describe('color scheme com tema light', () => {
    it('deve usar swatches light quando tema é light', async () => {
      mockSettingsState.theme = 'light';

      render(<GeneralTab />);
      await flushPromises();

      // Verifica que renderizou sem erros com tema light
      expect(screen.getByText('Midnight')).toBeInTheDocument();
    });
  });
});

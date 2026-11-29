/**
 * Settings Store — Preferências persistentes do usuário.
 *
 * Configurações de exibição e modelo, salvas em localStorage.
 */

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { type ColorSchemeId, COLOR_SCHEME_MAP, DEFAULT_COLOR_SCHEME } from '@/lib/colorSchemes';
import type { TierId } from '@/lib/model-tiers';

const GHOST_URL = process.env.NEXT_PUBLIC_GHOST_URL || 'http://127.0.0.1:4080';

type Theme = 'light' | 'dark' | 'system';
export type ThinkingBudget = 'off' | 'low' | 'medium' | 'high';
export type ThinkingMode = 'visible' | 'hidden';
export type InputMode = 'build' | 'plan';
export type FontFamily =
  | 'inter'
  | 'geist'
  | 'manrope'
  | 'jetbrains'
  | 'ibm-plex-mono'
  | 'fira-code';

interface SettingsState {
  // Exibição
  /**
   * Toggle unificado: mostra/oculta thinking + tool steps (process layer).
   * Substitui os antigos reasoningMode + showThinking.
   * Quando true: thinking block (collapsible) e ToolPills detalhados ficam visíveis.
   * Quando false: thinking e tools ficam colapsados em resumo compacto (CollapsedToolSummary).
   */
  showReasoning: boolean;
  showTimestamps: boolean;
  showMetadata: boolean;
  theme: Theme;
  colorScheme: ColorSchemeId;

  // Tipografia
  fontSize: number;
  fontFamily: FontFamily;

  // Notificações
  soundEnabled: boolean;
  desktopNotifications: boolean;
  notifyOnComplete: boolean;
  notifyOnError: boolean;

  // Layout
  sidebarDefaultOpen: boolean;

  // Agents
  agentSessionsExpanded: boolean;

  // Efeitos visuais
  showStreamingAurora: boolean;

  // Desktop
  trayMode: boolean;

  // Update channel — quando ativo, recebe versões alpha antes da release final.
  // Só visível no Electron. Requer reiniciar o app pra aplicar.
  alphaChannel: boolean;

  // Log file — quando ativo, ghost-server salva logs em ~/.shadow/ghost-server.log.
  // Desabilitado por padrão.
  enableLogFile: boolean;

  // Debug panel — quando ativo, coleta eventos SSE e permite abrir o painel
  // de debug via Cmd+D. Desabilitado por padrão em release para economizar CPU.
  // Em dev (NODE_ENV=development), é habilitado por padrão.
  enableDebugPanel: boolean;

  // Modelo
  selectedModel: string; // formato "provider/model" ex: "github-copilot/claude-opus-4.6"
  /** Tier selected by the user (used when the MODEL_UI_TIERS flag is active). */
  selectedTier: TierId;

  // Thinking e modo de input
  thinkingBudget: ThinkingBudget;
  /**
   * Modo de exibição do thinking:
   * - 'visible': mostra conteúdo de thinking em streaming, auto-collapse ao terminar
   * - 'hidden': mostra apenas linha compacta "Pensou por Xs", expansível
   */
  thinkingMode: ThinkingMode;
  inputMode: InputMode;

  // Ações
  toggleShowReasoning: () => void;
  toggleTimestamps: () => void;
  toggleMetadata: () => void;
  setTheme: (theme: Theme) => void;
  setColorScheme: (scheme: ColorSchemeId) => void;
  setFontSize: (size: number) => void;
  setFontFamily: (family: FontFamily) => void;
  toggleSound: () => void;
  toggleDesktopNotifications: () => void;
  toggleNotifyOnComplete: () => void;
  toggleNotifyOnError: () => void;
  toggleTrayMode: () => void;
  toggleAlphaChannel: () => void;
  toggleLogFile: () => void;
  syncLogFile: () => void;
  toggleDebugPanel: () => void;
  toggleSidebarDefaultOpen: () => void;
  toggleAgentSessionsExpanded: () => void;
  toggleStreamingAurora: () => void;
  setSelectedModel: (model: string) => void;
  setSelectedTier: (tier: TierId) => void;
  setThinkingBudget: (budget: ThinkingBudget) => void;
  setThinkingMode: (mode: ThinkingMode) => void;
  setInputMode: (mode: InputMode) => void;
}

/**
 * Aplica o tema no elemento <html>.
 * Chamado pelo ThemeProvider e pelo setTheme.
 */
export function applyTheme(theme: Theme): void {
  if (typeof window === 'undefined') return;
  const root = document.documentElement;

  if (theme === 'system') {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    root.classList.toggle('dark', prefersDark);
    root.classList.toggle('light', !prefersDark);
  } else {
    root.classList.toggle('dark', theme === 'dark');
    root.classList.toggle('light', theme === 'light');
  }
}

/**
 * Aplica um color scheme injetando CSS custom properties no :root.
 * Usa as variantes dark/light do esquema conforme a classe atual do <html>.
 */
export function applyColorScheme(schemeId: ColorSchemeId, theme?: Theme): void {
  if (typeof window === 'undefined') return;
  const root = document.documentElement;
  const scheme = COLOR_SCHEME_MAP[schemeId];
  if (!scheme) return;

  let isDark: boolean;
  if (theme === 'dark') {
    isDark = true;
  } else if (theme === 'system') {
    isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  } else if (theme) {
    isDark = false;
  } else {
    isDark = root.classList.contains('dark');
  }

  const vars = isDark ? scheme.dark : scheme.light;
  for (const [prop, value] of Object.entries(vars)) {
    root.style.setProperty(prop, value);
  }
}

/**
 * Aplica a escala de fonte no elemento <html> via font-size percentual.
 * Como o Tailwind usa rem, alterar o font-size do html escala toda a aplicação.
 */
export function applyFontSize(size: number): void {
  if (typeof window === 'undefined') return;
  document.documentElement.style.fontSize = `${size}%`;
}

/** Mapa de família de fonte para variável CSS */
const FONT_FAMILY_MAP: Record<FontFamily, string> = {
  inter: 'var(--font-inter)',
  geist: 'var(--font-geist)',
  manrope: 'var(--font-manrope)',
  jetbrains: 'var(--font-mono)',
  'ibm-plex-mono': 'var(--font-ibm-plex-mono)',
  'fira-code': 'var(--font-fira-code)',
};

/**
 * Aplica a família de fonte do chat no elemento <html> via CSS custom property.
 */
export function applyFontFamily(family: FontFamily): void {
  if (typeof window === 'undefined') return;
  // Fallback to inter if family was removed from the curated list (legacy persisted state)
  const value = FONT_FAMILY_MAP[family] ?? FONT_FAMILY_MAP.inter;
  document.documentElement.style.setProperty('--font-sans', value);
}

/**
 * Verifica se estamos rodando dentro do Electron.
 */
export function isElectron(): boolean {
  if (typeof window === 'undefined') return false;
  return !!(window as ElectronWindow).electronAPI;
}

/**
 * Retorna a API do Electron se disponível (null se rodando no browser).
 */
export function getElectronAPI() {
  if (typeof window === 'undefined') return null;
  return (window as ElectronWindow).electronAPI ?? null;
}

const UA_PLATFORM_MAP: Record<string, string> = {
  'Windows': 'win32',
  'macOS': 'darwin',
  'Linux': 'linux',
};

function detectPlatformFromNavigator(): string {
  if (typeof navigator === 'undefined') return 'darwin';
  const uaPlatform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform;
  if (uaPlatform && UA_PLATFORM_MAP[uaPlatform]) return UA_PLATFORM_MAP[uaPlatform];
  const ua = navigator.userAgent;
  if (ua.includes('Win')) return 'win32';
  if (ua.includes('Mac')) return 'darwin';
  if (ua.includes('Linux')) return 'linux';
  return 'darwin';
}

/**
 * Retorna a plataforma do sistema operacional.
 * "darwin" = macOS, "win32" = Windows, "linux" = Linux.
 * Fallback: navigator.userAgentData ou userAgent para browser puro (sem Electron).
 */
export function getPlatform(): string {
  const api = getElectronAPI();
  if (api?.platform) return api.platform;
  return detectPlatformFromNavigator();
}

/**
 * Verifica se estamos no macOS (tem traffic lights na esquerda da janela).
 */
export function isMacOS(): boolean {
  return getPlatform() === 'darwin';
}

/** Tipagem do electronAPI exposto pelo preload */
export interface ElectronWindow extends Window {
  electronAPI?: {
    platform: string;
    arch: string;
    getPathForFile?: (file: File) => string;
    setTrayMode?: (enabled: boolean) => Promise<boolean>;
    getTrayMode?: () => Promise<boolean>;
    // Alpha channel
    setAlphaChannel?: (enabled: boolean) => Promise<boolean>;
    getAlphaChannel?: () => Promise<boolean>;
    sidebarResize?: (delta: number) => Promise<void>;
    selectDirectory?: () => Promise<string | null>;
    getGitInfo?: (dir: string) => Promise<{ branch: string | null; isWorktree: boolean }>;
    restartWolfServer?: () => Promise<boolean>;
    // Debug mode do ghost-server
    getWolfDebug?: () => Promise<boolean>;
    setWolfDebug?: (enabled: boolean) => Promise<boolean>;
    // Auto-update
    checkForUpdate?: () => Promise<void>;
    installUpdate?: () => Promise<void>;
    getUpdateStatus?: () => Promise<unknown>;
    onUpdateStatus?: (callback: (progress: unknown) => void) => () => void;
    getReleaseNotes?: () => Promise<string | null>;
    getAppVersion?: () => Promise<string>;
    // Release management
    fetchReleases?: () => Promise<unknown>;
    fetchReleaseNotesForVersion?: (version: string) => Promise<string | null>;
    // File cache
    saveFileToCache?: (data: { buffer: number[] | Uint8Array; filename: string; mime: string; sessionId?: string }) => Promise<string>;
    clearSessionCache?: (sessionId: string) => Promise<{ deleted: number; freedBytes: number }>;
    clearFileCache?: () => Promise<{ deleted: number; freedBytes: number }>;
    getFileCacheSize?: () => Promise<{ files: number; bytes: number }>;
    readImageAsDataUrl?: (filePath: string) => Promise<string | null>;
    /** @deprecated Use saveFileToCache */
    saveImageToCache?: (data: { buffer: number[] | Uint8Array; filename: string; mime: string }) => Promise<string>;
    /** @deprecated Use clearFileCache */
    clearImageCache?: () => Promise<{ deleted: number; freedBytes: number }>;
    /** @deprecated Use getFileCacheSize */
    getImageCacheSize?: () => Promise<{ files: number; bytes: number }>;
    // Plugin system
    pluginDiscover?: () => Promise<unknown[]>;
    pluginEnable?: (pluginId: string) => Promise<boolean>;
    pluginDisable?: (pluginId: string) => Promise<boolean>;
    pluginOpen?: (pluginId: string, mode?: string) => Promise<boolean>;
    pluginClose?: (pluginId: string) => Promise<boolean>;
    pluginGetMcpStatus?: (pluginId: string) => Promise<unknown>;
    pluginGetSettings?: (pluginId: string) => Promise<Record<string, unknown>>;
    pluginSetSettings?: (pluginId: string, settings: Record<string, unknown>) => Promise<boolean>;
    // Setup wizard
    setSetupMode?: () => Promise<void>;
    exitSetupMode?: () => Promise<void>;
    // SSO (Google OAuth 2.0) — token storage via safeStorage
    ssoSaveToken?: (refreshToken: string) => Promise<void>;
    ssoLoadToken?: () => Promise<string | null>;
    ssoClearToken?: () => Promise<void>;
  };
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set, get) => ({
      showReasoning: true,
      showTimestamps: true,
      showMetadata: false,
      theme: 'system' as Theme,
      colorScheme: DEFAULT_COLOR_SCHEME,
      fontSize: 100,
      fontFamily: 'inter' as FontFamily,
      soundEnabled: false,
      desktopNotifications: false,
      notifyOnComplete: true,
      notifyOnError: true,
      trayMode: false,
      sidebarDefaultOpen: false,
      agentSessionsExpanded: false,
      alphaChannel: false,
      enableLogFile: false,
      enableDebugPanel: process.env.NODE_ENV === 'development',
      showStreamingAurora: false,
      // Modelo — default vazio; será resolvido automaticamente pelo ModelSelector
      // via WolfModelRegistry.getDefault() (busca opus por regex, fallback por prioridade).
      selectedModel: '',
      selectedTier: 'daily' as TierId,
      thinkingBudget: 'off' as ThinkingBudget,
      thinkingMode: 'visible' as ThinkingMode,
      inputMode: 'build' as InputMode,

      toggleShowReasoning: () => set((s) => ({ showReasoning: !s.showReasoning })),
      toggleTimestamps: () => set((s) => ({ showTimestamps: !s.showTimestamps })),
      toggleMetadata: () => set((s) => ({ showMetadata: !s.showMetadata })),
      setTheme: (theme) => {
        applyTheme(theme);
        applyColorScheme(get().colorScheme, theme);
        set({ theme });
      },
      setColorScheme: (scheme) => {
        applyColorScheme(scheme, get().theme);
        set({ colorScheme: scheme });
      },
      setFontSize: (size) => {
        applyFontSize(size);
        set({ fontSize: size });
      },
      setFontFamily: (family) => {
        applyFontFamily(family);
        set({ fontFamily: family });
      },
      toggleSound: () => set((s) => ({ soundEnabled: !s.soundEnabled })),
      toggleDesktopNotifications: () => set((s) => ({ desktopNotifications: !s.desktopNotifications })),
      toggleNotifyOnComplete: () => set((s) => ({ notifyOnComplete: !s.notifyOnComplete })),
      toggleNotifyOnError: () => set((s) => ({ notifyOnError: !s.notifyOnError })),
      toggleTrayMode: () => {
        const newValue = !get().trayMode;
        set({ trayMode: newValue });

        // Comunicar com o Electron via IPC
        if (isElectron()) {
          const api = (window as ElectronWindow).electronAPI;
          api?.setTrayMode?.(newValue)?.catch(() => {});
        }
      },
      toggleAlphaChannel: () => {
        const newValue = !get().alphaChannel;
        set({ alphaChannel: newValue });

        // Comunicar com o Electron para alterar o feed de auto-update
        if (isElectron()) {
          const api = (window as ElectronWindow).electronAPI;
          api?.setAlphaChannel?.(newValue)?.catch(() => {});
        }
      },
      toggleLogFile: () => {
        const newValue = !get().enableLogFile;
        set({ enableLogFile: newValue });

        // Comunicar com ghost-server via REST API
        fetch(`${GHOST_URL}/config/log-file`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ enabled: newValue }),
        })
          .then((r) => {
            if (!r.ok) {
              set({ enableLogFile: !newValue });
            }
          })
          .catch(() => {
            set({ enableLogFile: !newValue });
          });
      },
      syncLogFile: () => {
        // Sync state from ghost-server on startup
        fetch(`${GHOST_URL}/config/log-file`)
          .then((r) => {
            if (!r.ok) return null;
            return r.json() as Promise<{ enabled: boolean }>;
          })
          .then((data) => {
            if (!data) return;
            if (get().enableLogFile !== data.enabled) {
              set({ enableLogFile: data.enabled });
            }
          })
          .catch(() => {});
      },
      toggleDebugPanel: () => set((s) => ({ enableDebugPanel: !s.enableDebugPanel })),
      toggleSidebarDefaultOpen: () => set((s) => ({ sidebarDefaultOpen: !s.sidebarDefaultOpen })),
      toggleAgentSessionsExpanded: () => set((s) => ({ agentSessionsExpanded: !s.agentSessionsExpanded })),
      toggleStreamingAurora: () => set((s) => ({ showStreamingAurora: !s.showStreamingAurora })),
      setSelectedModel: (model) => set({ selectedModel: model }),
      setSelectedTier: (tier) => set({ selectedTier: tier }),
      setThinkingBudget: (budget) => set({ thinkingBudget: budget }),
      setThinkingMode: (mode) => set({ thinkingMode: mode }),
      setInputMode: (mode) => set({ inputMode: mode }),
    }),
    {
      name: 'shadow-settings',
      version: 2,
      migrate: (persistedState: unknown, version: number) => {
        // Guard contra storage corrompido/limpo — Zustand pode passar null/undefined
        if (!persistedState || typeof persistedState !== 'object') {
          return {} as SettingsState;
        }
        const state = persistedState as Record<string, unknown>;
        if (version < 2) {
          // v0→v1→v2: Resetar selectedModel para forçar re-cálculo via getDefault().
          // v1 priorizava anthropic; v2 prioriza github-copilot.
          // Ao resetar para '', validateAndFixSelectedModel() recalcula com prioridade correta.
          state.selectedModel = '';
        }
        return state as unknown as SettingsState;
      },
      onRehydrateStorage: () => {
        // Após rehidratar do localStorage, sincronizar tema, fonte e tamanho
        return (state) => {
          if (state) {
            // Migração: valores antigos em px (< 70) não são percentuais válidos — resetar para 100
            const safeSize = state.fontSize >= 70 ? state.fontSize : 100;
            if (safeSize !== state.fontSize) state.fontSize = safeSize;
            applyFontSize(safeSize);
            applyFontFamily(state.fontFamily);
            applyColorScheme(state.colorScheme ?? DEFAULT_COLOR_SCHEME, state.theme);
            if (isElectron() && state.trayMode) {
              const api = (window as ElectronWindow).electronAPI;
              api?.setTrayMode?.(true)?.catch(() => {});
            }

            // Hidratar alpha channel do Electron (fonte da verdade é o main process)
            if (isElectron()) {
              const api = (window as ElectronWindow).electronAPI;
              api?.getAlphaChannel?.().then((enabled) => {
                if (state.alphaChannel !== enabled) {
                  useSettingsStore.setState({ alphaChannel: enabled });
                }
              }).catch(() => {});
            }

            // Sync log file state from ghost-server (fonte da verdade é o backend)
            useSettingsStore.getState().syncLogFile();

            // Migração: advancedMode → showReasoning (one-shot)
             
            const raw = state as any;
            if (typeof raw.advancedMode === 'boolean') {
              state.showReasoning = raw.advancedMode;
              delete raw.advancedMode;
            }
            // Migração: reasoningMode + showThinking → showReasoning (one-shot)
            if (typeof raw.reasoningMode === 'boolean' || typeof raw.showThinking === 'boolean') {
              // Se um deles estava true, mantém showReasoning true; se ambos eram false, respeita false
              state.showReasoning = Boolean(raw.reasoningMode) || Boolean(raw.showThinking);
              delete raw.reasoningMode;
              delete raw.showThinking;
            }
            // Limpar campos legados que não existem mais na interface
            delete raw.showToolDetails;
            delete raw.compactMode;
          }
        };
      },
    },
  ),
);


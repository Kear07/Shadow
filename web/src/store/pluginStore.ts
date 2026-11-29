/**
 * pluginStore — manages plugin state in the frontend.
 *
 * Discovery and lifecycle operations delegate to Electron main process
 * via electronAPI IPC bridges. Local state (enabled, renderMode, settings)
 * is persisted in localStorage.
 */

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  PluginManifest,
  InstalledPlugin,
  PluginRenderMode,
} from '@shadow/shared';
import { GHOST_URL } from '@/lib/ghost-url';
import { useFlagsStore, subscribeToFlag } from '@/store/flagsStore';
import { FLAGS } from '@/lib/flag-keys';

// ─── Electron API bridge ─────────────────────────────────────────────

interface ElectronPluginAPI {
  pluginDiscover?: () => Promise<PluginManifest[]>;
  pluginOpen?: (pluginId: string, mode: string) => Promise<void>;
  pluginClose?: (pluginId: string) => Promise<void>;
  pluginToggle?: (pluginId: string) => Promise<void>;
  pluginSwitchMode?: (pluginId: string, mode: string) => Promise<void>;
  pluginStartMcp?: (pluginId: string) => Promise<{ port: number }>;
  pluginStopMcp?: (pluginId: string) => Promise<void>;
  pluginSend?: (pluginId: string, channel: string, data: unknown) => Promise<void>;
  pluginGetSettings?: (pluginId: string) => Promise<Record<string, unknown>>;
  pluginSaveSettings?: (pluginId: string, values: Record<string, unknown>) => Promise<void>;
  pluginResolveBinary?: (pluginId: string, binaryName: string) => Promise<string | null>;
  onPluginMessage?: (callback: (pluginId: string, channel: string, data: unknown) => void) => () => void;
}

function getPluginAPI(): ElectronPluginAPI | null {
  if (typeof window === 'undefined') return null;
  return (window as any).electronAPI ?? null;
}

// ─── Install helpers (extracted to reduce cognitive complexity) ──────

type SetFn = (partial: Partial<PluginState> | ((state: PluginState) => Partial<PluginState>)) => void;
type GetFn = () => PluginState;

/** Upload a zip File via XHR with progress tracking. */
function installFromFile(
  source: File,
  set: SetFn,
): Promise<{ manifest: PluginManifest }> {
  return new Promise<{ manifest: PluginManifest }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${GHOST_URL}/plugins/install`);

    xhr.upload.addEventListener('progress', (e) => {
      if (e.lengthComputable) {
        set({ installProgress: Math.round((e.loaded / e.total) * 100) });
      }
    });

    xhr.addEventListener('load', () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText));
        } catch {
          reject(new Error('Resposta inválida do servidor'));
        }
      } else {
        reject(new Error(xhr.responseText || `Erro ${xhr.status}`));
      }
    });

    xhr.addEventListener('error', () => reject(new Error('Falha na conexão')));
    xhr.addEventListener('abort', () => reject(new Error('Instalação cancelada')));

    const formData = new FormData();
    formData.append('file', source);
    xhr.send(formData);
  });
}

/** Process a single NDJSON line from the install stream. Returns manifest if found. */
function processInstallLine(
  line: string,
  set: SetFn,
  get: GetFn,
  speedState: { lastUpdate: number; prevDownloaded: number; prevTime: number },
): { manifest: PluginManifest } | null {
  const parsed = JSON.parse(line);
  if (parsed.error) throw new Error(parsed.error);

  if (parsed.progress) {
    const { downloaded, total, percent } = parsed.progress;
    set({ installProgress: percent });

    const now = Date.now();
    const elapsed = now - speedState.prevTime;
    if (elapsed >= 500 || speedState.lastUpdate === 0) {
      const bytesInInterval = downloaded - speedState.prevDownloaded;
      const speed = elapsed > 0 ? (bytesInInterval / elapsed) * 1000 : 0;
      set({
        installDownloadInfo: {
          downloaded,
          total,
          speed: speedState.lastUpdate === 0 ? 0 : speed,
        },
      });
      speedState.prevDownloaded = downloaded;
      speedState.prevTime = now;
      speedState.lastUpdate = now;
    } else {
      const prev = get().installDownloadInfo;
      set({ installDownloadInfo: { downloaded, total, speed: prev?.speed ?? 0 } });
    }
  }

  if (parsed.manifest) return { manifest: parsed.manifest };
  return null;
}

/** Parse NDJSON lines from a buffer, returning remaining unparsed data. */
function parseNdjsonBuffer(
  buffer: string,
  onResult: (result: { manifest: PluginManifest }) => void,
  set: SetFn, get: GetFn,
  speedState: { lastUpdate: number; prevDownloaded: number; prevTime: number },
): string {
  let newlineIdx: number;
  while ((newlineIdx = buffer.indexOf('\n')) !== -1) {
    const line = buffer.slice(0, newlineIdx).trim();
    buffer = buffer.slice(newlineIdx + 1);
    if (!line) continue;

    try {
      const result = processInstallLine(line, set, get, speedState);
      if (result) onResult(result);
    } catch (e) {
      if (e instanceof Error && e.message !== 'Unexpected end of JSON input') throw e;
    }
  }
  return buffer;
}

/** Install a plugin from a URL via NDJSON streaming. */
async function installFromUrl(
  url: string,
  set: SetFn,
  get: GetFn,
): Promise<{ manifest: PluginManifest }> {
  const res = await fetch(`${GHOST_URL}/plugins/install`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url }),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(text || `Erro ${res.status}`);
  }

  const reader = res.body?.getReader();
  if (!reader) throw new Error('Streaming não suportado');

  const decoder = new TextDecoder();
  let buffer = '';
  let lastResult: { manifest: PluginManifest } | null = null;
  const speedState = { lastUpdate: 0, prevDownloaded: 0, prevTime: Date.now() };

  for (;;) {
    const { done, value } = await reader.read();
    if (value) buffer += decoder.decode(value, { stream: true });

    buffer = parseNdjsonBuffer(buffer, (r) => { lastResult = r; }, set, get, speedState);

    if (done) break;
  }

  if (!lastResult) throw new Error('Servidor não retornou manifest');
  return lastResult;
}

/** Build an InstalledPlugin entry from manifest + persisted state. */

/** Resolve initial MCP status from previous state (un-banning resets to stopped) */
function resolveInitialMcpStatus(prev: InstalledPlugin | undefined): InstalledPlugin['mcpStatus'] {
  if (prev?.mcpStatus === 'banned') return 'stopped';
  return prev?.mcpStatus ?? 'stopped';
}

function buildInstalledPlugin(
  manifest: PluginManifest,
  prev: InstalledPlugin | undefined,
  isBanned: boolean,
  enabledPlugins: Record<string, boolean>,
  renderModeOverrides: Record<string, PluginRenderMode>,
): InstalledPlugin {
  return {
    manifest,
    path: '',
    enabled: isBanned ? false : (enabledPlugins[manifest.id] ?? true),
    currentRenderMode: renderModeOverrides[manifest.id] ?? manifest.renderMode,
    mcpStatus: isBanned ? 'banned' : resolveInitialMcpStatus(prev),
    mcpError: prev?.mcpError,
    windowStatus: prev?.windowStatus ?? 'closed',
    settingsValues: prev?.settingsValues,
  };
}

/** Helper: update a single plugin's state in the store. */
function setPluginField(
  set: SetFn,
  id: string,
  fields: Partial<InstalledPlugin>,
): void {
  set((s) => {
    if (!s.plugins[id]) return s as Partial<PluginState>; // plugin removed mid-flight
    return {
      plugins: { ...s.plugins, [id]: { ...s.plugins[id], ...fields } },
    };
  });
}

/** Resolve sidebar after mode switch */
function resolveSidebarAfterModeSwitch(mode: PluginRenderMode, id: string, current: string | null): string | null {
  if (mode === 'sidebar') return id;
  if (current === id) return null;
  return current;
}

/** Fire-and-forget MCP start with state updates. */
function startMcpAsync(
  api: ElectronPluginAPI,
  set: SetFn,
  id: string,
): void {
  setPluginField(set, id, { mcpStatus: 'starting' });
  api.pluginStartMcp!(id).then(() => {
    setPluginField(set, id, { mcpStatus: 'running' });
  }).catch((err: unknown) => {
    console.error(`[pluginStore] Auto-start MCP failed for "${id}":`, err);
    setPluginField(set, id, { mcpStatus: 'error', mcpError: String(err) });
  });
}

/** Load full manifests from backend (HTTP fallback when Electron API is not available). */
async function fetchManifestsFromHttp(): Promise<PluginManifest[]> {
  const res = await fetch(`${GHOST_URL}/plugins`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const manifests: PluginManifest[] = await res.json();

  await Promise.all(
    manifests.map(async (m, i) => {
      try {
        const rawRes = await fetch(
          `${GHOST_URL}/plugins/${encodeURIComponent(m.id)}/static/plugin.json`,
        );
        if (rawRes.ok) {
          const raw = await rawRes.json();
          manifests[i] = { ...m, ...raw };
        }
      } catch { /* ignore */ }
    }),
  );

  return manifests;
}

/** Load settings and auto-start MCP for discovered plugins. */
function postDiscoverSetup(
  manifests: PluginManifest[],
  bannedIds: Set<string>,
  enabledPlugins: Record<string, boolean>,
  existing: Record<string, InstalledPlugin>,
  api: ElectronPluginAPI | null,
  set: SetFn,
): void {
  // Load settings from backend for each plugin
  if (api?.pluginGetSettings) {
    for (const manifest of manifests) {
      api.pluginGetSettings(manifest.id).then((values: Record<string, unknown>) => {
        if (values && Object.keys(values).length > 0) {
          setPluginField(set, manifest.id, { settingsValues: values });
        }
      }).catch(() => { /* best-effort */ });
    }
  }

  // Auto-start MCP for previously enabled plugins (skip banned)
  if (api?.pluginStartMcp) {
    for (const manifest of manifests) {
      if (bannedIds.has(manifest.id)) continue;
      const isEnabled = enabledPlugins[manifest.id] ?? true;
      const hasMcp = !!manifest.mcp;
      const prevStatus = existing[manifest.id]?.mcpStatus;
      const alreadyActive = prevStatus === 'running' || prevStatus === 'starting';
      if (isEnabled && hasMcp && !alreadyActive) {
        console.log(`[pluginStore] Auto-starting MCP for "${manifest.id}"`);
        startMcpAsync(api, set, manifest.id);
      }
    }
  }
}

/** Ban a plugin: stop MCP, close sidebar, mark as banned. */
function banPlugin(
  id: string,
  plugin: InstalledPlugin,
  api: ElectronPluginAPI | null,
  set: SetFn,
): void {
  console.log(`[pluginStore] Plugin "${id}" banned remotely`);
  if ((plugin.mcpStatus === 'running' || plugin.mcpStatus === 'starting') && api?.pluginStopMcp) {
    api.pluginStopMcp(id).catch(() => {});
  }
  if (api?.pluginClose) api.pluginClose(id).catch(() => {});
  set((s) => ({
    activeSidebarPlugin: s.activeSidebarPlugin === id ? null : s.activeSidebarPlugin,
    plugins: {
      ...s.plugins,
      [id]: { ...s.plugins[id], enabled: false, mcpStatus: 'banned', windowStatus: 'closed' },
    },
  }));
}

/** Unban a plugin: restore to normal state, optionally restart MCP. */
function unbanPlugin(
  id: string,
  plugin: InstalledPlugin,
  api: ElectronPluginAPI | null,
  set: SetFn,
  get: GetFn,
): void {
  console.log(`[pluginStore] Plugin "${id}" unbanned`);
  const shouldEnable = get().enabledPlugins[id] ?? true;
  setPluginField(set, id, { enabled: shouldEnable, mcpStatus: 'stopped' });
  if (shouldEnable && plugin.manifest.mcp && api?.pluginStartMcp) {
    startMcpAsync(api, set, id);
  }
}

// ─── Store Types ─────────────────────────────────────────────────────

interface PluginPersistedState {
  /** Which plugins are enabled (by id) */
  enabledPlugins: Record<string, boolean>;
  /** User's preferred render mode per plugin (overrides manifest default) */
  renderModeOverrides: Record<string, PluginRenderMode>;
  /** Last visited URL per browser-plugin (fallback for app restart) */
  pluginLastUrls: Record<string, string>;
}

/** A plugin entry from the remote registry, annotated with local install info. */
export interface RegistryPluginEntry {
  id: string;
  name: string;
  version: string;
  description: string;
  author?: string;
  downloadUrl: string;
  size?: number;
  changelog?: string;
  updatedAt?: string;
  installed: boolean;
  installedVersion?: string;
  updateAvailable: boolean;
}

interface PluginState extends PluginPersistedState {
  /** Discovered plugins (runtime, not persisted) */
  plugins: Record<string, InstalledPlugin>;
  /** Currently active sidebar plugin (null if sidebar closed) */
  activeSidebarPlugin: string | null;
  /** Loading state */
  isDiscovering: boolean;
  /** Install operation loading state */
  isInstalling: boolean;
  /** Last install error message (null if no error) */
  installError: string | null;
  /** Remote registry entries (annotated with install status) */
  registry: RegistryPluginEntry[];
  /** Whether the registry is currently being fetched */
  isFetchingRegistry: boolean;
  /** Download progress (0-100) during install/update, null when idle */
  installProgress: number | null;
  /** Detailed download info for display (bytes downloaded, total, speed) */
  installDownloadInfo: {
    downloaded: number; // bytes
    total: number;      // bytes (-1 if unknown)
    speed: number;      // bytes/sec
  } | null;
  /** Plugin ID currently being updated (null when not updating) */
  updatingPluginId: string | null;

  // ── Actions ──────────────────────────────────────────────────────

  /** Discover all plugins from ~/.shadow/plugins/ */
  discover: () => Promise<void>;

  /**
   * Sync banned plugins state from Houston flag.
   * Called when flags.updated SSE event fires. Bans newly-banned plugins
   * (stop MCP, close sidebar) and unbans previously-banned ones.
   */
  syncBannedPlugins: () => void;

  /** Fetch remote plugin registry from S3 (annotated with install status) */
  fetchRegistry: () => Promise<void>;

  /**
   * Start periodic background sync of the plugin registry.
   * Fetches immediately, then every 30 minutes.
   * Safe to call multiple times — only one timer runs.
   */
  startRegistrySync: () => void;

  /** Stop the periodic registry sync. */
  stopRegistrySync: () => void;

  /** Install a plugin from a zip file or URL (with optional progress tracking) */
  installPlugin: (source: File | string, updatingId?: string) => Promise<PluginManifest | null>;

  /** Uninstall a plugin completely */
  removePlugin: (id: string) => Promise<boolean>;

  /** Enable a plugin (persist + start MCP if configured) */
  enablePlugin: (id: string) => Promise<void>;

  /** Disable a plugin (persist + stop MCP + close windows) */
  disablePlugin: (id: string) => Promise<void>;

  /** Open a plugin in the specified mode */
  openPlugin: (id: string, mode?: PluginRenderMode) => Promise<void>;

  /** Close a plugin (window or sidebar) */
  closePlugin: (id: string) => Promise<void>;

  /** Toggle plugin open/closed */
  togglePlugin: (id: string) => Promise<void>;

  /** Switch render mode for a plugin */
  switchMode: (id: string, mode: PluginRenderMode) => void;

  /** Update plugin settings */
  updatePluginSettings: (id: string, values: Record<string, unknown>) => Promise<void>;

  /** Set MCP status (called from IPC listener) */
  setMcpStatus: (id: string, status: InstalledPlugin['mcpStatus'], error?: string) => void;

  /** Set active sidebar plugin */
  setActiveSidebarPlugin: (id: string | null) => void;

  /** Close the sidebar */
  closeSidebar: () => void;

  /** Save the last URL a browser-plugin navigated to (persisted for app restart) */
  setPluginLastUrl: (id: string, url: string) => void;

  /** Get the last URL for a browser-plugin */
  getPluginLastUrl: (id: string) => string | undefined;

  // ── Derived ──────────────────────────────────────────────────────

  /** Get all enabled plugins */
  getEnabledPlugins: () => InstalledPlugin[];

  /** Get the currently active sidebar plugin */
  getSidebarPlugin: () => InstalledPlugin | null;
}

// ─── Registry sync timer (module-level, shared across store calls) ───

const REGISTRY_SYNC_INTERVAL_MS = 30 * 60 * 1000; // 30 minutes
let _registrySyncTimer: ReturnType<typeof setInterval> | null = null;

/**
 * Parse the banned plugins list from Houston flag.
 * Returns a Set of plugin IDs for O(1) lookup.
 */
function getBannedPluginIds(): Set<string> {
  const raw = useFlagsStore.getState().stringValue(FLAGS.BANNED_PLUGINS.key);
  if (!raw || raw === '[]') return new Set();
  try {
    const ids: unknown = JSON.parse(raw);
    if (Array.isArray(ids)) {
      return new Set(ids.filter((id): id is string => typeof id === 'string'));
    }
  } catch {
    // Parse error — fail-open (no plugins banned)
  }
  return new Set();
}

/** Start MCP for a plugin with state updates (awaitable version for enablePlugin). */
async function startMcpWithState(
  api: ElectronPluginAPI,
  set: SetFn,
  id: string,
): Promise<void> {
  setPluginField(set, id, { mcpStatus: 'starting' });
  try {
    await api.pluginStartMcp!(id);
    setPluginField(set, id, { mcpStatus: 'running' });
  } catch (err) {
    setPluginField(set, id, { mcpStatus: 'error', mcpError: String(err) });
  }
}

/** Perform the remove plugin operation. */
async function performRemovePlugin(
  id: string, set: SetFn, get: GetFn,
): Promise<boolean> {
  const { plugins, activeSidebarPlugin } = get();
  const plugin = plugins[id];
  const api = getPluginAPI();

  // Stop MCP BEFORE deleting files
  if (plugin?.mcpStatus === 'running' && api?.pluginStopMcp) {
    try { await api.pluginStopMcp(id); } catch { /* best effort */ }
  }

  // Close sidebar/window before delete
  if (api?.pluginClose) {
    try { await api.pluginClose(id); } catch { /* best effort */ }
  }

  const res = await fetch(`${GHOST_URL}/plugins/${encodeURIComponent(id)}`, { method: 'DELETE' });
  if (!res.ok && res.status !== 204) {
    const body = await res.text().catch(() => '');
    console.error('[pluginStore] removePlugin failed:', res.status, body);
    return false;
  }

  if (activeSidebarPlugin === id) set({ activeSidebarPlugin: null });

  const { [id]: _, ...remaining } = plugins;
  set((s) => ({
    plugins: remaining,
    enabledPlugins: { ...s.enabledPlugins, [id]: false },
  }));

  await get().discover();
  return true;
}

/** Perform the install plugin operation. */
async function performInstallPlugin(
  source: File | string, updatingId: string | undefined,
  set: SetFn, get: GetFn,
): Promise<PluginManifest | null> {
  set({ isInstalling: true, installError: null, installProgress: 0, installDownloadInfo: null, updatingPluginId: updatingId ?? null });
  try {
    const result = source instanceof File
      ? await installFromFile(source, set)
      : await installFromUrl(source, set, get);

    await new Promise((r) => setTimeout(r, 1000));
    await get().discover();

    const installedId = result.manifest.id;
    if (installedId && get().plugins[installedId]) {
      await get().enablePlugin(installedId);
    }

    set({ isInstalling: false, installProgress: null, installDownloadInfo: null, updatingPluginId: null });
    return result.manifest;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('[pluginStore] installPlugin failed:', err);
    set({ installError: msg, isInstalling: false, installProgress: null, installDownloadInfo: null, updatingPluginId: null });
    return null;
  }
}

// ─── Store ───────────────────────────────────────────────────────────

export const usePluginStore = create<PluginState>()(
  persist(
    (set, get) => ({
      // Persisted state
      enabledPlugins: {},
      renderModeOverrides: {},
      pluginLastUrls: {},

      // Runtime state
      plugins: {},
      activeSidebarPlugin: null,
      isDiscovering: false,
      isInstalling: false,
      installError: null,
      registry: [],
      isFetchingRegistry: false,
      installProgress: null,
      installDownloadInfo: null,
      updatingPluginId: null,

      // ── Actions ──────────────────────────────────────────────────

      discover: async () => {
        if (get().isDiscovering) return;
        set({ isDiscovering: true });

        await useFlagsStore.getState().refreshFlags().catch(() => {});

        try {
          const api = getPluginAPI();
          const manifests = api?.pluginDiscover
            ? await api.pluginDiscover()
            : await fetchManifestsFromHttp();

          const { enabledPlugins, renderModeOverrides, plugins: existing } = get();
          const bannedIds = getBannedPluginIds();
          const plugins: Record<string, InstalledPlugin> = {};
          for (const manifest of manifests) {
            plugins[manifest.id] = buildInstalledPlugin(
              manifest, existing[manifest.id], bannedIds.has(manifest.id),
              enabledPlugins, renderModeOverrides,
            );
          }
          set({ plugins, isDiscovering: false });

          postDiscoverSetup(manifests, bannedIds, enabledPlugins, existing, api, set);
        } catch (err) {
          console.error('[pluginStore] discover failed:', err);
          set({ isDiscovering: false });
        }
      },

      syncBannedPlugins: () => {
        const { plugins } = get();
        if (Object.keys(plugins).length === 0) return;

        const bannedIds = getBannedPluginIds();
        const api = getPluginAPI();

        for (const [id, plugin] of Object.entries(plugins)) {
          const wasBanned = plugin.mcpStatus === 'banned';
          const isBanned = bannedIds.has(id);

          if (isBanned && !wasBanned) {
            banPlugin(id, plugin, api, set);
          } else if (!isBanned && wasBanned) {
            unbanPlugin(id, plugin, api, set, get);
          }
        }
      },

      fetchRegistry: async () => {
        if (get().isFetchingRegistry) return;
        set({ isFetchingRegistry: true });
        try {
          const res = await fetch(`${GHOST_URL}/plugins/registry`);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data: RegistryPluginEntry[] = await res.json();
          set({ registry: data, isFetchingRegistry: false });
        } catch (err) {
          console.error('[pluginStore] fetchRegistry failed:', err);
          set({ isFetchingRegistry: false });
        }
      },

      startRegistrySync: () => {
        if (_registrySyncTimer) return; // already running
        // Fetch immediately
        void get().fetchRegistry();
        // Then every 30 min
        _registrySyncTimer = setInterval(() => {
          void get().fetchRegistry();
        }, REGISTRY_SYNC_INTERVAL_MS);
        console.log('[pluginStore] Registry sync started (30min interval)');
      },

      stopRegistrySync: () => {
        if (_registrySyncTimer) {
          clearInterval(_registrySyncTimer);
          _registrySyncTimer = null;
          console.log('[pluginStore] Registry sync stopped');
        }
      },

      installPlugin: async (source, updatingId) => {
        return performInstallPlugin(source, updatingId, set, get);
      },

      removePlugin: async (id) => {
        try {
          return await performRemovePlugin(id, set, get);
        } catch (err) {
          console.error('[pluginStore] removePlugin failed:', err);
          return false;
        }
      },

      enablePlugin: async (id) => {
        const api = getPluginAPI();
        // Re-read from store to get latest state (avoids stale closure after discover)
        const plugin = get().plugins[id];
        if (!plugin) return;

        // Banned plugins cannot be enabled
        if (plugin.mcpStatus === 'banned') return;

        set((s) => ({
          enabledPlugins: { ...s.enabledPlugins, [id]: true },
          plugins: {
            ...s.plugins,
            [id]: { ...s.plugins[id], enabled: true },
          },
        }));

        // Start MCP if plugin has one — idempotent guard against double-start
        const mcpAlreadyActive = plugin.mcpStatus === 'running' || plugin.mcpStatus === 'starting';
        if (plugin.manifest.mcp && api?.pluginStartMcp && !mcpAlreadyActive) {
          await startMcpWithState(api, set, id);
        }
      },

      disablePlugin: async (id) => {
        const api = getPluginAPI();
        const { plugins, activeSidebarPlugin } = get();
        const plugin = plugins[id];
        if (!plugin) return;

        // Stop MCP + close window (best effort)
        if (plugin.mcpStatus === 'running' && api?.pluginStopMcp) {
          await api.pluginStopMcp(id).catch(() => {});
        }
        if (api?.pluginClose) {
          await api.pluginClose(id).catch(() => {});
        }

        set((s) => ({
          enabledPlugins: { ...s.enabledPlugins, [id]: false },
          activeSidebarPlugin: activeSidebarPlugin === id ? null : s.activeSidebarPlugin,
          plugins: {
            ...s.plugins,
            [id]: {
              ...s.plugins[id],
              enabled: false,
              mcpStatus: 'stopped',
              windowStatus: 'closed',
            },
          },
        }));
      },

      openPlugin: async (id, mode) => {
        const api = getPluginAPI();
        const { plugins, renderModeOverrides } = get();
        const plugin = plugins[id];
        if (!plugin) return;

        const effectiveMode = mode ?? renderModeOverrides[id] ?? plugin.manifest.renderMode;
        if (effectiveMode === 'headless') return; // headless plugins don't open UI

        // IPC call is optional — sidebar state works without Electron
        if (api?.pluginOpen) {
          await api.pluginOpen(id, effectiveMode);
        }

        if (effectiveMode === 'sidebar') {
          set({ activeSidebarPlugin: id });
        }

        set((s) => ({
          plugins: {
            ...s.plugins,
            [id]: { ...s.plugins[id], windowStatus: 'open' },
          },
        }));
      },

      closePlugin: async (id) => {
        const api = getPluginAPI();
        if (api?.pluginClose) {
          await api.pluginClose(id);
        }

        set((s) => ({
          activeSidebarPlugin: s.activeSidebarPlugin === id ? null : s.activeSidebarPlugin,
          plugins: {
            ...s.plugins,
            [id]: { ...s.plugins[id], windowStatus: 'closed' },
          },
        }));
      },

      togglePlugin: async (id) => {
        const api = getPluginAPI();
        if (api?.pluginToggle) {
          await api.pluginToggle(id);
        }
      },

      switchMode: (id, mode) => {
        const api = getPluginAPI();
        if (api?.pluginSwitchMode) {
          void api.pluginSwitchMode(id, mode);
        }

        set((s) => ({
          renderModeOverrides: { ...s.renderModeOverrides, [id]: mode },
          activeSidebarPlugin: resolveSidebarAfterModeSwitch(mode, id, s.activeSidebarPlugin),
          plugins: {
            ...s.plugins,
            [id]: { ...s.plugins[id], currentRenderMode: mode },
          },
        }));
      },

      updatePluginSettings: async (id, values) => {
        const api = getPluginAPI();
        if (api?.pluginSaveSettings) {
          await api.pluginSaveSettings(id, values);
        }

        set((s) => ({
          plugins: {
            ...s.plugins,
            [id]: { ...s.plugins[id], settingsValues: values },
          },
        }));
      },

      setMcpStatus: (id, status, error) => {
        set((s) => ({
          plugins: {
            ...s.plugins,
            [id]: {
              ...s.plugins[id],
              mcpStatus: status,
              mcpError: error,
            },
          },
        }));
      },

      setActiveSidebarPlugin: (id) => {
        set({ activeSidebarPlugin: id });
      },

      closeSidebar: () => {
        const { activeSidebarPlugin } = get();
        if (activeSidebarPlugin) {
          const api = getPluginAPI();
          api?.pluginClose?.(activeSidebarPlugin)?.catch(() => {});
        }
        set({ activeSidebarPlugin: null });
      },

      setPluginLastUrl: (id, url) => {
        if (!url || url === "about:blank") return;
        set((s) => ({
          pluginLastUrls: { ...s.pluginLastUrls, [id]: url },
        }));
      },

      getPluginLastUrl: (id) => {
        return get().pluginLastUrls[id];
      },

      // ── Derived ──────────────────────────────────────────────────

      getEnabledPlugins: () => {
        const { plugins } = get();
        return Object.values(plugins).filter((p) => p.enabled);
      },

      getSidebarPlugin: () => {
        const { plugins, activeSidebarPlugin } = get();
        if (!activeSidebarPlugin) return null;
        return plugins[activeSidebarPlugin] ?? null;
      },
    }),
    {
      name: 'plugin-store',
      partialize: (state) => ({
        enabledPlugins: state.enabledPlugins,
        renderModeOverrides: state.renderModeOverrides,
        pluginLastUrls: state.pluginLastUrls,
      }),
    },
  ),
);

// ─── Flag subscriber: sync banned plugins on flag changes ───────────
// Reacts only when the BANNED_PLUGINS flag value changes (not on every flags update).
subscribeToFlag(FLAGS.BANNED_PLUGINS.key, () => {
  usePluginStore.getState().syncBannedPlugins();
});

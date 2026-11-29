"use client";

import { memo, useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { GHOST_URL } from "@/lib/ghost-url";
import { usePluginStore } from "@/store/pluginStore";
import { useMCPStore } from "@/store/mcpStore";
import { useChatStore } from "@/store/chatStore";
import { useSettingsStore, type ElectronWindow } from "@/store/settingsStore";
import { COLOR_SCHEME_MAP } from "@/lib/colorSchemes";
import { useShallow } from "zustand/react/shallow";
import { Circle } from "lucide-react";
import type { InstalledPlugin } from "@shadow/shared";

/**
 * Helper: wait for webview navigation to complete.
 * Used by executeBrowserCommand after back/forward/reload/navigate.
 */
function waitForWebviewLoad(wv: any): Promise<void> {
  return new Promise((resolve) => {
    const onStop = () => {
      wv.removeEventListener("did-stop-loading", onStop);
      resolve();
    };
    wv.addEventListener("did-stop-loading", onStop);
    setTimeout(resolve, 15000);
  });
}

/** Normalize URL: add https:// if missing, or search Google for non-URLs */
function normalizeUrl(url: string): string {
  if (!url) return url;
  if (/^(https?|file|data):\/\//i.exec(url)) return url;
  if (url.includes(".") && !url.includes(" ")) return `https://${url}`;
  return `https://www.google.com/search?q=${encodeURIComponent(url)}`;
}

/** Execute a browser navigation command on a webview element. */
function executeBrowserNavCommand(command: string, params: { url?: string } | undefined, wv: any): void {
  const hasElectronApi = typeof wv.loadURL === "function";
  switch (command) {
    case "back":
      if (hasElectronApi && wv.canGoBack?.()) wv.goBack();
      break;
    case "forward":
      if (hasElectronApi && wv.canGoForward?.()) wv.goForward();
      break;
    case "reload":
      if (hasElectronApi) wv.reload();
      break;
    case "navigate": {
      const url = normalizeUrl(params?.url || "");
      if (url) {
        if (hasElectronApi) wv.loadURL(url);
        else wv.src = url;
      }
      break;
    }
  }
}

/** Execute scroll command on webview */
async function execScroll(params: any, wv: any): Promise<any> {
  const dir = params.direction || "down";
  const amt = params.amount || 500;
  let dx = 0;
  if (dir === "left") dx = -amt;
  else if (dir === "right") dx = amt;

  let dy = 0;
  if (dir === "up") dy = -amt;
  else if (dir === "down") dy = amt;
  if (params.selector) {
    await wv.executeJavaScript(`(() => { const t = document.querySelector(${JSON.stringify(params.selector)}); if (t) t.scrollBy(${dx}, ${dy}); else window.scrollBy(${dx}, ${dy}); })()`);
  } else {
    await wv.executeJavaScript(`window.scrollBy(${dx}, ${dy})`);
  }
  return { ok: true };
}

/** Execute snapshot command on webview */
async function execSnapshot(wv: any): Promise<any> {
  const text = await wv.executeJavaScript(`
    (() => {
      const SKIP = new Set(['SCRIPT','STYLE','NOSCRIPT','SVG','IFRAME','LINK','META','HEAD']);
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
        acceptNode(node) {
          const p = node.parentElement;
          if (!p) return NodeFilter.FILTER_REJECT;
          if (SKIP.has(p.tagName)) return NodeFilter.FILTER_REJECT;
          const s = window.getComputedStyle(p);
          if (s.display === 'none' || s.visibility === 'hidden') return NodeFilter.FILTER_REJECT;
          const t = node.textContent.trim();
          return (!t || t.length < 2) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
        }
      });
      const texts = []; let total = 0;
      while (walker.nextNode() && total < 12000) { const t = walker.currentNode.textContent.trim(); texts.push(t); total += t.length; }
      return texts.join('\\n');
    })()
  `).catch(() => "(não foi possível acessar o conteúdo)");
  return { url: wv.getURL?.() || "", title: wv.getTitle?.() || "", text };
}

/** Execute screenshot command on webview */
async function execScreenshot(wv: any): Promise<any> {
  try {
    const api = (window as ElectronWindow).electronAPI;
    const wcId = wv.getWebContentsId?.();
    if (!api || !(api as any).webviewCapturePage || !wcId) return { error: "Screenshot não disponível (requer Electron)" };
    const dataUrl = await (api as any).webviewCapturePage(wcId);
    if (!dataUrl) return { error: "Screenshot vazio — página pode não ter conteúdo" };
    return { image: dataUrl.split(",")[1] || "", format: "png" };
  } catch (err: any) { return { error: `Screenshot falhou: ${err.message}` }; }
}

/** Execute a browser command on the webview */
async function execBrowserCmd(command: string, params: any, wv: any): Promise<any> {
  switch (command) {
    case "navigate": { const url = normalizeUrl(params.url || ""); wv.loadURL(url); await waitForWebviewLoad(wv); return { url: wv.getURL?.() || url, title: wv.getTitle?.() || "" }; }
    case "back": if (wv.canGoBack?.()) wv.goBack(); await waitForWebviewLoad(wv); return { url: wv.getURL?.() || "", title: wv.getTitle?.() || "" };
    case "forward": if (wv.canGoForward?.()) wv.goForward(); await waitForWebviewLoad(wv); return { url: wv.getURL?.() || "", title: wv.getTitle?.() || "" };
    case "reload": wv.reload(); await waitForWebviewLoad(wv); return { url: wv.getURL?.() || "", title: wv.getTitle?.() || "" };
    case "click": return wv.executeJavaScript(`(() => { const el = document.querySelector(${JSON.stringify(params.selector)}); if (!el) return { error: 'Elemento não encontrado: ${params.selector}' }; el.click(); return { text: (el.textContent || '').trim().slice(0, 100) }; })()`);
    case "type": { const clearSnippet = params.clear !== false ? "el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true }));" : ""; await wv.executeJavaScript(`(() => { const el = document.querySelector(${JSON.stringify(params.selector)}); if (!el) throw new Error('Elemento não encontrado: ${params.selector}'); el.focus(); ${clearSnippet} el.value = ${JSON.stringify(params.text || "")}; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); })()`); return { ok: true }; }
    case "scroll": return execScroll(params, wv);
    case "snapshot": return execSnapshot(wv);
    case "screenshot": return execScreenshot(wv);
    case "evaluate": return { value: await wv.executeJavaScript(params.script || "null") };
    case "getUrl": return { url: wv.getURL?.() || "" };
    case "getTitle": return { title: wv.getTitle?.() || "" };
    default: return { error: `Comando desconhecido: ${command}` };
  }
}

/**
 * PluginSidebar — renders the active plugin as a resizable right sidebar.
 *
 * ╔═══════════════════════════════════════════════════════════════════╗
 * ║  ARCHITECTURE: Shell + Content split for CPU optimization.       ║
 * ║                                                                   ║
 * ║  PluginSidebar (shell):                                          ║
 * ║  - Only runs: discover(), registrySync, plugin event listener    ║
 * ║  - Electron: receives events via IPC from plugin-host.ts         ║
 * ║  - Web: opens EventSource per enabled plugin (SSE direct)        ║
 * ║  - Early returns null when sidebar is closed                     ║
 * ║                                                                   ║
 * ║  PluginSidebarContent (inner):                                   ║
 * ║  - Only mounts when sidebar is actually open                     ║
 * ║  - All heavy hooks: session context, busy state, iframe sync     ║
 * ║  - Receives plugin events via "shadow:plugin-sse" CustomEvent      ║
 * ║                                                                   ║
 * ║  NITRO-177: Chromium limits 6 HTTP/1.1 connections per host.     ║
 * ║  In Electron, plugin SSE is received via main-process IPC relay  ║
 * ║  (plugin-host.ts → preload → renderer) instead of direct         ║
 * ║  EventSource, freeing connection slots for API calls.             ║
 * ╚═══════════════════════════════════════════════════════════════════╝
 */

// ─── Shared types ─────────────────────────────────────────────────

interface SidebarData {
  pluginId: string;
  entryUrl: string;
  pluginDir: string;
  manifest: any;
}

// ─── Shell: lightweight always-mounted wrapper ──────────────────────

export function PluginSidebar() {
  const activeSidebarPlugin = usePluginStore((s) => s.activeSidebarPlugin);
  const discover = usePluginStore((s) => s.discover);
  const startRegistrySync = usePluginStore((s) => s.startRegistrySync);
  const stopRegistrySync = usePluginStore((s) => s.stopRegistrySync);
  const openPlugin = usePluginStore((s) => s.openPlugin);

  const [sidebarData, setSidebarData] = useState<SidebarData | null>(null);

  // Track enabled plugin IDs for SSE subscription (stable string comparison)
  const enabledPluginIds = usePluginStore((s) =>
    Object.values(s.plugins)
      .filter((p) => p.enabled && p.manifest.renderMode !== "headless")
      .map((p) => p.manifest.id)
      .sort((a, b) => a.localeCompare(b))
      .join(","),
  );

  // ── Auto-discover plugins on mount ──
  useEffect(() => {
    void discover();
  }, [discover]);

  // ── Background registry sync (fetch immediately + every 30min) ──
  useEffect(() => {
    startRegistrySync();
    return () => stopRegistrySync();
  }, [startRegistrySync, stopRegistrySync]);

  // ── Plugin events: SSE (web) or IPC relay (Electron) ──
  //
  // NITRO-177: Chromium limits HTTP/1.1 to 6 concurrent connections per host.
  // Each EventSource for plugin SSE holds a persistent connection.
  // With 5+ plugins + the main /event SSE, all 6 slots are consumed and
  // every subsequent fetch() (API calls) hangs indefinitely.
  //
  // Fix: In Electron, the main process (plugin-host.ts) already opens SSE
  // via Node.js http.get() (no browser connection limit) and relays events
  // via IPC. We just listen to that IPC channel instead of opening
  // redundant EventSource connections from the renderer.
  //
  // In web mode (no Electron), we keep EventSource as the only option.

  const openPluginRef = useRef(openPlugin);
  openPluginRef.current = openPlugin;

  // NITRO-177: Base the Electron/web split on actual onPluginEvent availability,
  // not just electronAPI presence. If the preload bridge is outdated and doesn't
  // expose onPluginEvent, we fall back to EventSource (web path) to avoid a
  // silent regression where neither IPC nor EventSource listens for plugin events.
  const electronApi = (window as ElectronWindow).electronAPI;
  const isElectronEnv = !!(electronApi as any)?.onPluginEvent;

  // ── Electron path: receive plugin events via IPC (zero renderer connections) ──
  useEffect(() => {
    if (!isElectronEnv) return;

    const unsub = (electronApi as any).onPluginEvent(
      (pluginId: string, event: { event: string; data: unknown; timestamp: string }) => {
        // Auto-open sidebar when preview-ready arrives
        if (event.event === "preview-ready") {
          const currentActive = usePluginStore.getState().activeSidebarPlugin;
          if (currentActive !== pluginId) {
            void openPluginRef.current(pluginId, "sidebar");
          }
        }
        // Forward to PluginSidebarContent via CustomEvent (same interface as SSE path)
        window.dispatchEvent(
          new CustomEvent("shadow:plugin-sse", {
            detail: { pluginId, parsed: event },
          }),
        );
      },
    );

    return unsub;
  }, [isElectronEnv, electronApi]);

  // ── Web-only path: direct EventSource per plugin (no IPC available) ──
  useEffect(() => {
    if (isElectronEnv) return;

    const ids = enabledPluginIds ? enabledPluginIds.split(",") : [];
    if (ids.length === 0) return;

    const sources: EventSource[] = [];

    for (const pid of ids) {
      const url = `${GHOST_URL}/plugins/${encodeURIComponent(pid)}/events`;

      const es = new EventSource(url);

      es.addEventListener("plugin-event", (e) => {
        try {
          const parsed = JSON.parse(e.data);
          // Auto-open sidebar when preview-ready arrives
          if (parsed.event === "preview-ready") {
            const currentActive = usePluginStore.getState().activeSidebarPlugin;
            if (currentActive !== pid) {
              void openPluginRef.current(pid, "sidebar");
            }
          }
          // Forward events to content component via custom event (avoids prop drilling)
          window.dispatchEvent(
            new CustomEvent("shadow:plugin-sse", {
              detail: { pluginId: pid, parsed },
            }),
          );
        } catch (err) {
          console.warn("[PluginSidebar] SSE parse error:", err);
        }
      });

      es.onerror = () => {
        console.warn(`[PluginSidebar] ⚠️ SSE error/reconnecting for "${pid}"`);
      };

      sources.push(es);
    }

    return () => {
      for (const es of sources) {
        es.close();
      }
    };
  }, [isElectronEnv, enabledPluginIds]);

  // ── Electron IPC: open/close/toggle sidebar ──
  useEffect(() => {
    const api = (window as ElectronWindow).electronAPI;
    if (!api) return;

    const cleanups: (() => void)[] = [];

    if ((api as any).onPluginOpenSidebar) {
      const unsub = (api as any).onPluginOpenSidebar((data: any) => {
        setSidebarData(data);
        usePluginStore.getState().setActiveSidebarPlugin(data.pluginId);
      });
      cleanups.push(unsub);
    }

    if ((api as any).onPluginCloseSidebar) {
      const unsub = (api as any).onPluginCloseSidebar((pluginId: string) => {
        setSidebarData((prev) => (prev?.pluginId === pluginId ? null : prev));
      });
      cleanups.push(unsub);
    }

    if ((api as any).onPluginToggleSidebar) {
      const unsub = (api as any).onPluginToggleSidebar((pluginId: string) => {
        setSidebarData((prev) => (prev?.pluginId === pluginId ? null : prev));
      });
      cleanups.push(unsub);
    }

    // MCP status changes
    if ((api as any).onPluginMcpStatus) {
      const unsub = (api as any).onPluginMcpStatus((pluginId: string, status: string) => {
        usePluginStore.getState().setMcpStatus(pluginId, status as any);
        if (status === 'running' || status === 'stopped') {
          setTimeout(() => {
            void useMCPStore.getState().importFromConfig();
          }, 500);
        }
      });
      cleanups.push(unsub);
    }

    // Window closed
    if ((api as any).onPluginWindowClosed) {
      const unsub = (api as any).onPluginWindowClosed((pluginId: string) => {
        usePluginStore.getState().setMcpStatus(pluginId, "stopped");
      });
      cleanups.push(unsub);
    }

    // Plugin messages (no-op handler for now)
    if ((api as any).onPluginMessage) {
      const unsub = (api as any).onPluginMessage(
        (_pluginId: string, _channel: string, _data: unknown) => {},
      );
      cleanups.push(unsub);
    }

    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  }, []);

  // ── Resolve sidebar plugin object ──
  const sidebarPlugin = usePluginStore((s) =>
    activeSidebarPlugin ? s.plugins[activeSidebarPlugin] ?? null : null,
  );

  // ── Early return: sidebar closed → no heavy hooks run ──
  if (!sidebarPlugin && !sidebarData) return null;

  return (
    <PluginSidebarContent
      sidebarPlugin={sidebarPlugin}
      sidebarData={sidebarData}
      setSidebarData={setSidebarData}
    />
  );
}

/** Discover the MCP server port from the browser plugin's static file. Returns null if unreachable. */
async function discoverMcpPort(): Promise<string | null> {
  try {
    const portRes = await fetch(
      `${GHOST_URL}/plugins/shadow-plugin-browser/static/.mcp-port`
    );
    if (!portRes.ok) return null;
    const port = (await portRes.text()).trim();
    return port || null;
  } catch {
    return null;
  }
}

// ─── Content: heavy hooks, only mounts when sidebar is open ─────────

/** Update a single plugin setting via Electron IPC. */
async function handlePluginSettingUpdate(api: any, pluginId: string, key: string, value: unknown): Promise<void> {
  try {
    const current = (await api?.pluginGetSettings?.(pluginId)) || {};
    current[key] = value;
    await api?.pluginSaveSettings?.(pluginId, current);
  } catch { /* best-effort */ }
}

// ── Sub-components for PluginSidebarContent ────────────────────────────

function BannedPluginView() {
  return (
    <div className="flex-1 flex items-center justify-center p-6">
      <div className="text-center space-y-2 max-w-[260px]">
        <div className="text-sm font-medium text-muted-foreground">Plugin indisponível</div>
        <div className="text-xs text-muted-foreground/70">
          Este plugin foi desabilitado temporariamente pela equipe do Nitro.
        </div>
      </div>
    </div>
  );
}

function BrowserPluginView({ entryUrl, iframeRef, pluginName, pluginId, mountedBrowserPlugins, getWebviewRefCallback, isResizing }: Readonly<{
  entryUrl: string; iframeRef: React.RefObject<HTMLIFrameElement | null>;
  pluginName: string; pluginId: string;
  mountedBrowserPlugins: Set<string>;
  getWebviewRefCallback: (id: string) => (el: HTMLElement | null) => void;
  isResizing: boolean;
}>) {
  return (
    <>
      {entryUrl && (
        <iframe ref={iframeRef} src={entryUrl} className="w-full border-0 shrink-0"
          style={{ height: 44 }} sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
          title={`${pluginName} toolbar`} />
      )}
      <div className="flex-1 overflow-hidden relative">
        {Array.from(mountedBrowserPlugins).map((bpId) => (
          <webview key={bpId} ref={getWebviewRefCallback(bpId)} src="about:blank"
            className="w-full h-full border-0"
            style={{ display: bpId === pluginId ? "flex" : "none" }}
            {...({ webpreferences: "contextIsolation=yes" } as any)}
            {...({ allowpopups: "" } as any)} />
        ))}
        {isResizing && <div className="absolute inset-0 z-10" />}
      </div>
    </>
  );
}

function StandardPluginView({ entryUrl, iframeRef, pluginName, isResizing }: Readonly<{
  entryUrl: string; iframeRef: React.RefObject<HTMLIFrameElement | null>;
  pluginName: string; isResizing: boolean;
}>) {
  return (
    <div className="flex-1 overflow-hidden relative">
      {entryUrl ? (
        <iframe ref={iframeRef} src={entryUrl} className="w-full h-full border-0"
          sandbox="allow-scripts allow-same-origin allow-popups allow-forms" title={pluginName} />
      ) : (
        <div className="flex items-center justify-center h-full text-xs text-muted-foreground">
          Plugin não possui interface visual.
        </div>
      )}
      {isResizing && <div className="absolute inset-0 z-10" />}
    </div>
  );
}

function McpStatusBar({ mcpStatus }: Readonly<{ mcpStatus: string }>) {
  let label: string;
  if (mcpStatus === "running") label = "conectado";
  else if (mcpStatus === "starting") label = "iniciando...";
  else label = "erro";
  return (
    <div className="flex items-center gap-1.5 px-3 h-6 border-t border-border text-xs text-muted-foreground bg-muted/10 shrink-0">
      <Circle className={cn("h-1.5 w-1.5 fill-current shrink-0",
        mcpStatus === "running" && "text-success",
        mcpStatus === "starting" && "text-warning motion-safe:animate-pulse",
        mcpStatus === "error" && "text-destructive",
      )} />
      <span className="truncate">MCP {label}</span>
    </div>
  );
}

interface PluginSidebarContentProps {
  sidebarPlugin: InstalledPlugin | null;
  sidebarData: SidebarData | null;
  setSidebarData: React.Dispatch<React.SetStateAction<SidebarData | null>>;
}

const PluginSidebarContent = memo(function PluginSidebarContent({
  sidebarPlugin,
  sidebarData,
  setSidebarData,
}: PluginSidebarContentProps) {
  const theme = useSettingsStore((s) => s.theme);
  const colorScheme = useSettingsStore((s) => s.colorScheme);

  const iframeRef = useRef<HTMLIFrameElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(420);
  const [isResizing, setIsResizing] = useState(false);
  const [dividerHover, setDividerHover] = useState(false);

  // Event buffer: accumulates events until iframe signals ready
  const iframeReadyRef = useRef(false);
  const eventBufferRef = useRef<Array<{ type: string; [k: string]: unknown }>>([]);
  const targetOriginRef = useRef("*");

  // Browser webview state (for needsBrowserView plugins)
  const [, setBrowserUrl] = useState("");
  const [, setBrowserTitle] = useState("");
  const [, setBrowserLoading] = useState(false);
  const [, setWebviewReady] = useState(false);
  const webviewReadyRef = useRef(false);

  // ── Multi-webview refs for persistence ──────────────────────────────
  // Each browser plugin gets a persistent ref. Key = plugin id.
  const webviewRefsMap = useRef<Record<string, HTMLWebViewElement | null>>({});
  const webviewReadyMap = useRef<Record<string, boolean>>({});
  // Track which plugins have had their webview mounted at least once
  const [mountedBrowserPlugins, setMountedBrowserPlugins] = useState<Set<string>>(new Set());
  // Track which plugins have had their lastUrl restore attempted (avoid re-navigating)
  const restoredUrlsRef = useRef<Set<string>>(new Set());
  // Deduplication: track processed MCP commandIds
  const processedCommandsRef = useRef<Set<string>>(new Set());

  // Convenience: active webview ref (points into the map)
  const getActiveWebview = useCallback(() => {
    const activeId = usePluginStore.getState().activeSidebarPlugin;
    if (!activeId) return null;
    return webviewRefsMap.current[activeId] ?? null;
  }, []);

  const MIN_WIDTH = 300;
  const MAX_WIDTH = 700;

  const pluginId = sidebarPlugin?.manifest.id ?? sidebarData?.pluginId ?? "";

  // Determine if the ACTIVE plugin needs the dual browser view
  const needsBrowserView = sidebarPlugin?.manifest?.needsBrowserView === true
    || sidebarData?.manifest?.needsBrowserView === true;

  // When a browser plugin is first activated, mark it for persistent mounting
  useEffect(() => {
    if (sidebarPlugin?.manifest?.needsBrowserView && sidebarPlugin.manifest.id) {
      setMountedBrowserPlugins((prev) => {
        if (prev.has(sidebarPlugin.manifest.id)) return prev;
        const next = new Set(prev);
        next.add(sidebarPlugin.manifest.id);
        return next;
      });
    }
  }, [sidebarPlugin?.manifest?.id, sidebarPlugin?.manifest?.needsBrowserView]);

  // ── Helper: send message to iframe (with buffering) ───────────────
  const sendToIframe = useCallback((msg: { type: string; [k: string]: unknown }) => {
    if (iframeReadyRef.current && iframeRef.current?.contentWindow) {
      iframeRef.current.contentWindow.postMessage(msg, targetOriginRef.current);
    } else {
      eventBufferRef.current.push(msg);
    }
  }, []);

  /** Poll until a webview appears in the refs map. Returns the webview or null after 5s. */
  const waitForWebview = useCallback(async (resolvedId: string | null): Promise<any> => {
    const gotWv = await new Promise<boolean>((resolve) => {
      let attempts = 0;
      const poll = setInterval(() => {
        attempts++;
        const id = resolvedId || usePluginStore.getState().activeSidebarPlugin;
        if (id && webviewRefsMap.current[id]) { clearInterval(poll); resolve(true); return; }
        if (attempts > 50) { clearInterval(poll); resolve(false); }
      }, 100);
    });
    if (!gotWv) return null;
    const id = resolvedId || usePluginStore.getState().activeSidebarPlugin;
    return id ? (webviewRefsMap.current[id] as any) ?? null : null;
  }, []);

  /** Wait for a webview to report dom-ready (with 10s timeout). */
  const waitForDomReady = useCallback(async (wv: any, readyPluginId: string): Promise<boolean> => {
    if (webviewReadyMap.current[readyPluginId]) return true;
    await new Promise<void>((resolve) => {
      if (webviewReadyMap.current[readyPluginId]) return resolve();
      const onReady = () => { wv.removeEventListener("dom-ready", onReady); resolve(); };
      wv.addEventListener("dom-ready", onReady);
      setTimeout(resolve, 10000);
    });
    return !!webviewReadyMap.current[readyPluginId];
  }, []);

  // ── Execute browser command on the webview ─────────────────────────
  const executeBrowserCommand = useCallback(async (
    commandId: string,
    command: string,
    params: any,
    targetPluginId?: string,
  ): Promise<any> => {
    // Dedup: skip if already processing this command
    if (processedCommandsRef.current.has(commandId)) {
      console.log('[PluginSidebar] DEDUP — skipping duplicate command:', commandId, command);
      return null;
    }
    processedCommandsRef.current.add(commandId);
    setTimeout(() => processedCommandsRef.current.delete(commandId), 60000);

    const resolvedId = targetPluginId || usePluginStore.getState().activeSidebarPlugin;
    let wv = resolvedId ? (webviewRefsMap.current[resolvedId] as any) : null;

    if (!wv) {
      wv = await waitForWebview(resolvedId);
      if (!wv) return { error: "Webview não disponível" };
    }

    const readyPluginId = resolvedId || usePluginStore.getState().activeSidebarPlugin || "";

    if (command !== "navigate") {
      const isReady = await waitForDomReady(wv, readyPluginId);
      if (!isReady) return { error: "Webview não ficou pronto em 10s" };
    }

    try {
      return await execBrowserCmd(command, params, wv);
    } catch (err: any) {
      return { error: err.message || String(err) };
    }
  }, [waitForWebview, waitForDomReady]);

  // ── Send command response back to MCP server ──────────────────────
  const sendCommandResponse = useCallback(async (commandId: string, result: any) => {
    const port = await discoverMcpPort();
    if (!port) {
      console.warn("[PluginSidebar] Could not send command response — MCP server unreachable");
      return;
    }
    await fetch(`http://127.0.0.1:${port}/command-response`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ commandId, result }),
    });
  }, []);

  // ── Handle MCP browser commands (for needsBrowserView plugins) ─────
  const handleBrowserCommand = useCallback(async (
    commandId: string,
    command: string,
    params: any,
    targetPluginId?: string,
  ) => {
    const result = await executeBrowserCommand(commandId, command, params, targetPluginId);
    // null means deduped — don't send response
    if (result !== null) {
      await sendCommandResponse(commandId, result);
    }
  }, [executeBrowserCommand, sendCommandResponse]);

  /** Build a browser-state message from a webview */
  const buildBrowserState = useCallback((wv: any, overrides?: Record<string, unknown>) => ({
    type: "shadow:browser-state" as const,
    url: wv.getURL?.() || "",
    title: wv.getTitle?.() || "",
    canGoBack: wv.canGoBack?.() || false,
    canGoForward: wv.canGoForward?.() || false,
    loading: false,
    ...overrides,
  }), []);

  /** Check if the given pluginId is the active sidebar plugin */
  const isActivePlugin = useCallback((pid: string) => usePluginStore.getState().activeSidebarPlugin === pid, []);

  // ── Webview event handlers (per-plugin, attached on mount) ──────────
  const attachWebviewListeners = useCallback((wv: any, pluginId: string) => {
    const onDomReady = () => {
      webviewReadyMap.current[pluginId] = true;
      if (!isActivePlugin(pluginId)) return;
      setWebviewReady(true);
      webviewReadyRef.current = true;
      setBrowserLoading(false);
      try { setBrowserTitle(wv.getTitle?.() || ""); setBrowserUrl(wv.getURL?.() || ""); } catch {}
      sendToIframe(buildBrowserState(wv));
    };

    const onLoadStart = () => {
      if (!isActivePlugin(pluginId)) return;
      setBrowserLoading(true);
      try { sendToIframe(buildBrowserState(wv, { loading: true })); } catch {}
    };

    const onLoadStop = () => {
      if (!isActivePlugin(pluginId)) return;
      setBrowserLoading(false);
      try {
        setBrowserTitle(wv.getTitle?.() || "");
        setBrowserUrl(wv.getURL?.() || "");
        sendToIframe(buildBrowserState(wv));
      } catch {}
    };

    const onNavigate = (e: any) => {
      const url = e.url || "";
      if (url && url !== "about:blank") {
        usePluginStore.getState().setPluginLastUrl(pluginId, url);
      }
      if (!isActivePlugin(pluginId)) return;
      setBrowserUrl(url);
      sendToIframe(buildBrowserState(wv, { url }));
    };

    const onTitleUpdate = (e: any) => {
      if (!isActivePlugin(pluginId)) return;
      setBrowserTitle(e.title || "");
      sendToIframe({ type: "shadow:browser-state", title: e.title || "" });
    };

    // Intercept new-window requests (target="_blank", window.open) and navigate
    // inside the webview instead of opening a new Electron BrowserWindow.
    const onNewWindow = (e: any) => {
      e.preventDefault();
      const url = e.url || e.detail?.url;
      if (url) {
        console.log("[PluginSidebar] Intercepted new-window, navigating in webview:", url);
        wv.loadURL(url);
      }
    };

    // Suppress ERR_ABORTED (-3) — normal when a loadURL cancels an in-flight load
    const onFailLoad = (e: any) => {
      if (e.errorCode === -3) return; // ERR_ABORTED — expected, ignore
      if (e.errorCode === -2) return; // ERR_FAILED on cancelled sub-resources — ignore
      console.warn(`[PluginSidebar] did-fail-load: ${e.errorCode} ${e.errorDescription} — ${e.validatedURL}`);
    };

    wv.addEventListener("dom-ready", onDomReady);
    wv.addEventListener("did-start-loading", onLoadStart);
    wv.addEventListener("did-stop-loading", onLoadStop);
    wv.addEventListener("did-navigate", onNavigate);
    wv.addEventListener("did-navigate-in-page", onNavigate);
    wv.addEventListener("page-title-updated", onTitleUpdate);
    wv.addEventListener("new-window", onNewWindow);
    wv.addEventListener("did-fail-load", onFailLoad);

    return () => {
      wv.removeEventListener("dom-ready", onDomReady);
      wv.removeEventListener("did-start-loading", onLoadStart);
      wv.removeEventListener("did-stop-loading", onLoadStop);
      wv.removeEventListener("did-navigate", onNavigate);
      wv.removeEventListener("did-navigate-in-page", onNavigate);
      wv.removeEventListener("page-title-updated", onTitleUpdate);
      wv.removeEventListener("new-window", onNewWindow);
      wv.removeEventListener("did-fail-load", onFailLoad);
    };
  }, [sendToIframe, buildBrowserState, isActivePlugin]);

  // ── Ref callback for webview elements ───────────────────────────────
  // Each browser plugin webview uses this to register + attach listeners.
  // IMPORTANT: ref callbacks must be stable (same function identity) across renders
  // otherwise React calls old(null) + new(el) causing listener teardown/re-attach.
  const webviewCleanups = useRef<Record<string, (() => void) | null>>({});
  const webviewRefCallbackCache = useRef<Record<string, (el: HTMLWebViewElement | null) => void>>({});

  // Stable version of attachWebviewListeners stored in a ref to avoid dependency changes
  const attachWebviewListenersRef = useRef(attachWebviewListeners);
  attachWebviewListenersRef.current = attachWebviewListeners;

  /** Restore the last URL for a plugin's webview on first mount. */
  const tryRestoreWebviewUrl = useCallback((el: HTMLWebViewElement, restorePluginId: string) => {
    if (restoredUrlsRef.current.has(restorePluginId)) return;
    restoredUrlsRef.current.add(restorePluginId);
    const lastUrl = usePluginStore.getState().getPluginLastUrl(restorePluginId);
    if (!lastUrl || lastUrl === "about:blank") return;
    const onDomReady = () => {
      (el as any).removeEventListener("dom-ready", onDomReady);
      console.log(`[PluginSidebar] Restoring lastUrl for ${restorePluginId}:`, lastUrl);
      (el as any).loadURL(lastUrl);
    };
    (el as any).addEventListener("dom-ready", onDomReady);
  }, []);

  const getWebviewRefCallback = useCallback((pluginId: string) => {
    if (!webviewRefCallbackCache.current[pluginId]) {
      webviewRefCallbackCache.current[pluginId] = (el: HTMLWebViewElement | null) => {
        const prev = webviewRefsMap.current[pluginId];
        // Skip if same element (no-op)
        if (prev === el) return;

        // Clean up previous listeners
        webviewCleanups.current[pluginId]?.();
        webviewCleanups.current[pluginId] = null;

        webviewRefsMap.current[pluginId] = el;

        if (!el) {
          // Element removed — clear ready state
          webviewReadyMap.current[pluginId] = false;
          return;
        }

        // Attach event listeners
        webviewCleanups.current[pluginId] = attachWebviewListenersRef.current(el as any, pluginId);

        // Restore lastUrl on app restart — wait for dom-ready (triggered by src="about:blank")
        // then navigate to the persisted URL.
        tryRestoreWebviewUrl(el, pluginId);
      };
    }
    return webviewRefCallbackCache.current[pluginId];
  }, [tryRestoreWebviewUrl]);

  // ── Build current theme message (used by ready handler + theme sync) ──
  const buildThemeMessage = useCallback(() => {
    const scheme = COLOR_SCHEME_MAP[colorScheme];
    const isDark = theme === 'dark' || (theme === 'system'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches : false);
    let tokens: Record<string, string> | undefined;
    if (scheme) {
      tokens = isDark ? scheme.dark : scheme.light;
    }
    return { type: "shadow:theme" as const, theme, tokens };
  }, [theme, colorScheme]);

  // ── Listen for iframe "ready" signal ──────────────────────────────
  const buildThemeMessageRef = useRef(buildThemeMessage);
  buildThemeMessageRef.current = buildThemeMessage;

  useEffect(() => {
    const handler = (event: MessageEvent) => {
      // Verify source is our iframe (or accept null source for Electron IPC relay)
      const fromOurIframe = !event.source || (event.source as unknown) === iframeRef.current?.contentWindow;
      if (event.data?.type === "shadow:plugin-ready" && fromOurIframe) {
        iframeReadyRef.current = true;
        // Use event.origin as targetOrigin for secure postMessage (or "*" for null-origin IPC relay)
        const targetOrigin = event.origin && event.origin !== "null" ? event.origin : "*";
        targetOriginRef.current = targetOrigin;
        // Flush buffered messages
        const buffered = eventBufferRef.current.splice(0);
        for (const msg of buffered) {
          iframeRef.current?.contentWindow?.postMessage(msg, targetOrigin);
        }
        // Always (re-)send theme on ready — handles plugin redirects where
        // the second ready arrives after the buffer was already flushed
        iframeRef.current?.contentWindow?.postMessage(buildThemeMessageRef.current(), targetOrigin);
      }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, []);

  // ── Reset iframe-ready state when plugin changes ────────────────────
  const sidebarManifestId = sidebarPlugin?.manifest?.id;
  useEffect(() => {
    iframeReadyRef.current = false;
    eventBufferRef.current = [];
    // Reset active webview state tracking (not the webview itself — it stays mounted)
    if (sidebarManifestId && webviewReadyMap.current[sidebarManifestId]) {
      setWebviewReady(true);
      webviewReadyRef.current = true;
      // Sync URL/title from the already-mounted webview
      const wv = webviewRefsMap.current[sidebarManifestId] as any;
      if (wv) {
        try {
          setBrowserUrl(wv.getURL?.() || "");
          setBrowserTitle(wv.getTitle?.() || "");
        } catch {}
      }
    } else {
      setWebviewReady(false);
      webviewReadyRef.current = false;
      setBrowserUrl("");
      setBrowserTitle("");
    }
  }, [pluginId, sidebarManifestId]);

  // ── Forward SSE plugin-events to iframe ──────────────────────────────
  const sendToIframeRef = useRef(sendToIframe);
  sendToIframeRef.current = sendToIframe;

  const handleBrowserCommandRef = useRef(handleBrowserCommand);
  handleBrowserCommandRef.current = handleBrowserCommand;

  useEffect(() => {
    const handler = (e: Event) => {
      const { pluginId: eventPluginId, parsed } = (e as CustomEvent).detail;
      if (eventPluginId !== pluginId) return;

      // Handle browser commands — check manifest from store
      if (parsed.event === "browser-command" && parsed.data) {
        const pluginInfo = usePluginStore.getState().plugins[eventPluginId];
        const hasBrowserView = pluginInfo?.manifest?.needsBrowserView === true;
        if (hasBrowserView) {
          const { commandId, command, params } = parsed.data;
          console.log('[PluginSidebar] browser-command:', command, commandId);
          void handleBrowserCommandRef.current(commandId, command, params || {}, eventPluginId);
          return; // Don't forward to iframe — we handle it here
        }
      }
      // Forward other events to iframe
      sendToIframeRef.current({
        type: "shadow:plugin-event",
        event: parsed.event,
        data: parsed.data,
        timestamp: parsed.timestamp,
      });
    };
    window.addEventListener("shadow:plugin-sse", handler);
    return () => window.removeEventListener("shadow:plugin-sse", handler);
  }, [pluginId]);

  // ── Electron IPC: forward host messages to iframe ──────────────────
  useEffect(() => {
    const api = (window as ElectronWindow).electronAPI;
    if (!api) return;

    const cleanups: (() => void)[] = [];

    // Forward host messages to iframe
    if ((api as any).onPluginToSidebar) {
      const unsub = (api as any).onPluginToSidebar(
        (pid: string, channel: string, data: unknown) => {
          if (pid === pluginId) {
            sendToIframe({ type: "shadow:message", channel, data });
          }
        },
      );
      cleanups.push(unsub);
    }

    // NITRO-177: Plugin events are now forwarded by the shell (PluginSidebar)
    // via the "shadow:plugin-sse" CustomEvent for both Electron IPC and web SSE.
    // The Content component listens to that CustomEvent above (line ~317).
    // We no longer subscribe to onPluginEvent IPC here to avoid duplicate events.

    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  }, [pluginId, sendToIframe]);

  // ── Sync theme + color scheme tokens to iframe ─────────────────────
  useEffect(() => {
    sendToIframe(buildThemeMessage());
  }, [theme, colorScheme, sendToIframe, buildThemeMessage]);

  // Re-send when OS color scheme changes (relevant when theme === 'system')
  useEffect(() => {
    if (theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => sendToIframe(buildThemeMessage());
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [theme, buildThemeMessage, sendToIframe]);

  // ── Sync workingDirectory to iframe ────────────────────────────────
  const workingDirectory = useChatStore((s) => s.workingDirectory);
  useEffect(() => {
    sendToIframe({ type: "shadow:workspace-changed", directory: workingDirectory });
  }, [workingDirectory, sendToIframe]);

  // ── Sync session context to iframe ──────────────────────────────────
  const activeSessionId = useChatStore((s) => s.activeSessionId);
  // Derive activeSession directly in selector — avoids subscribing to entire sessionsMap
  const activeSessionTitle = useChatStore((s) =>
    s.activeSessionId ? s.sessionsMap.get(s.activeSessionId)?.title ?? null : null,
  );

  useEffect(() => {
    sendToIframe({
      type: "shadow:session-changed",
      sessionId: activeSessionId,
      sessionTitle: activeSessionTitle,
      workingDirectory,
    });
  }, [activeSessionId, activeSessionTitle, workingDirectory, sendToIframe]);

  // ── Sync busy status to iframe ──────────────────────────────────────
  const isStreaming = useChatStore((s) => s.isStreaming);
  const pendingCount = useChatStore((s) => s.pendingCount);
  const busySessionIds = useChatStore(useShallow((s) => s.busySessionIds));
  const isBusy = isStreaming || pendingCount > 0 || (activeSessionId ? busySessionIds.includes(activeSessionId) : false);

  useEffect(() => {
    sendToIframe({ type: "shadow:session-status", isBusy });
  }, [isBusy, sendToIframe]);

  // ── Sync session context to ghost-server (for window-mode plugins via IPC) ──
  useEffect(() => {
    // Guard: only POST when we have an active session
    if (!activeSessionId) return;

    const timer = setTimeout(() => {
      fetch(`${GHOST_URL}/plugins/session-context`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionId: activeSessionId,
          sessionTitle: activeSessionTitle ?? "",
          isBusy,
          workingDirectory,
        }),
      }).catch(() => {});
    }, 300);
    return () => clearTimeout(timer);
  }, [activeSessionId, activeSessionTitle, isBusy, workingDirectory]);

  // ── PostMessage listener (from iframe → host) ─────────────────────
  useEffect(() => {
    const handler = (event: MessageEvent) => {
      if (event.data?.type !== "shadow:plugin-message") return;
      const { channel, data } = event.data;
      const api = (window as ElectronWindow).electronAPI;

      if (channel === "update-setting" && data?.key !== undefined) {
        void handlePluginSettingUpdate(api, pluginId, data.key, data.value);
      }

      (api as any)?.pluginSend?.(pluginId, channel, data);
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, [pluginId]);

  // ── Resize handling ────────────────────────────────────────────────
  const handleResizeStart = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      setIsResizing(true);

      const startX = e.clientX;
      const startWidth = width;

      const handleMouseMove = (e: MouseEvent) => {
        const delta = startX - e.clientX;
        const newWidth = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, startWidth + delta));
        setWidth(newWidth);
      };

      const handleMouseUp = () => {
        setIsResizing(false);
        setDividerHover(false);
        document.removeEventListener("mousemove", handleMouseMove);
        document.removeEventListener("mouseup", handleMouseUp);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
      };

      document.addEventListener("mousemove", handleMouseMove);
      document.addEventListener("mouseup", handleMouseUp);
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
    },
    [width],
  );

  // ── Render ─────────────────────────────────────────────────────────

  const pluginName = sidebarPlugin?.manifest.name ?? sidebarData?.manifest?.name ?? "Plugin";
  const mcpStatus = sidebarPlugin?.mcpStatus;
  const hasMcp = mcpStatus && mcpStatus !== "stopped" && mcpStatus !== "banned";

  const shadowEnv = process.env.NODE_ENV === "development" ? "development" : "production";
  const entryFromManifest = sidebarPlugin?.manifest.entry;
  const baseEntryUrl =
    sidebarData?.entryUrl ||
    (entryFromManifest ? `${GHOST_URL}/plugins/${pluginId}/static/${entryFromManifest}` : "");
  // For needsBrowserView plugins, iframe is toolbar-only; for regular plugins, iframe is fullscreen
  let entryUrl = "";
  if (baseEntryUrl) {
    const sep = baseEntryUrl.includes("?") ? "&" : "?";
    const modeSuffix = needsBrowserView ? "&mode=toolbar" : "";
    entryUrl = `${baseEntryUrl}${sep}env=${shadowEnv}${modeSuffix}`;
  }

  // Listen for toolbar postMessages (back/forward/reload/navigate from the toolbar iframe)
  useEffect(() => {
    if (!needsBrowserView) return;
    const handler = (event: MessageEvent) => {
      if (event.data?.type !== "shadow:browser-command") return;
      const { command, params } = event.data;
      const wv = getActiveWebview() as any;
      if (!wv) return;
      executeBrowserNavCommand(command, params, wv);
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, [needsBrowserView, getActiveWebview]);

  return (
    <>
      {/* Resize divider */}
      <div className="relative shrink-0 z-20" style={{ width: 1 }}>
        <div
          className={cn(
            "absolute inset-0 transition-colors duration-150",
            isResizing ? "bg-primary/50" : "bg-border",
          )}
        />
        <div
          role="presentation"
          className="absolute top-0 bottom-0 -left-[4px] w-[9px] cursor-col-resize"
          onMouseDown={handleResizeStart}
          onMouseEnter={() => setDividerHover(true)}
          onMouseLeave={() => { if (!isResizing) setDividerHover(false); }}
        />
        {(dividerHover || isResizing) && (
          <div className={cn(
            "absolute inset-0 transition-colors duration-100 pointer-events-none",
            isResizing ? "bg-primary/50" : "bg-primary/25",
          )} />
        )}
      </div>

      {/* Plugin panel */}
      <div
        ref={panelRef}
        className="flex flex-col bg-background shrink-0 min-h-0"
        style={{ width }}
      >
        {mcpStatus === "banned" && <BannedPluginView />}
        {mcpStatus !== "banned" && needsBrowserView && (
          <BrowserPluginView
            entryUrl={entryUrl}
            iframeRef={iframeRef}
            pluginName={pluginName}
            pluginId={pluginId}
            mountedBrowserPlugins={mountedBrowserPlugins}
            getWebviewRefCallback={getWebviewRefCallback}
            isResizing={isResizing}
          />
        )}
        {mcpStatus !== "banned" && !needsBrowserView && (
          <StandardPluginView
            entryUrl={entryUrl}
            iframeRef={iframeRef}
            pluginName={pluginName}
            isResizing={isResizing}
          />
        )}

        {hasMcp && <McpStatusBar mcpStatus={mcpStatus} />}
      </div>
    </>
  );
});

PluginSidebarContent.displayName = "PluginSidebarContent";

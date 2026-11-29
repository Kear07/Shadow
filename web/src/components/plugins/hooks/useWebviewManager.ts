"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePluginStore } from "@/store/pluginStore";

interface UseWebviewManagerOptions {
  pluginId: string;
  sendToIframe: (msg: { type: string; [k: string]: unknown }) => void;
}

/** Normalize a URL for browser navigation: add protocol if missing, google-search if not URL-like. */
function normalizeNavigateUrl(raw: string): string {
  if (!raw) return "";
  if (/^(https?|file|data):\/\//i.test(raw)) return raw;
  if (raw.includes(".") && !raw.includes(" ")) return `https://${raw}`;
  return `https://www.google.com/search?q=${encodeURIComponent(raw)}`;
}

/** Execute a browser command (back/forward/reload/navigate) on a webview element. */
function executeBrowserNavigationCommand(command: string, params: { url?: string } | undefined, wv: any): void {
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
      const url = normalizeNavigateUrl(params?.url || "");
      if (url) {
        if (hasElectronApi) wv.loadURL(url);
        else wv.src = url;
      }
      break;
    }
  }
}

export function useWebviewManager({ pluginId, sendToIframe }: UseWebviewManagerOptions) {
  const setPluginLastUrl = usePluginStore((s) => s.setPluginLastUrl);

  const [browserUrl, setBrowserUrl] = useState("");
  const [browserTitle, setBrowserTitle] = useState("");
  const [browserLoading, setBrowserLoading] = useState(false);
  const [webviewReady, setWebviewReady] = useState(false);
  const webviewReadyRef = useRef(false);

  const webviewRefsMap = useRef<Record<string, HTMLWebViewElement | null>>({});
  const webviewReadyMap = useRef<Record<string, boolean>>({});
  const [mountedBrowserPlugins, setMountedBrowserPlugins] = useState<Set<string>>(new Set());
  const restoredUrlsRef = useRef<Set<string>>(new Set());

  const getActiveWebview = useCallback(() => {
    const activeId = usePluginStore.getState().activeSidebarPlugin;
    if (!activeId) return null;
    return webviewRefsMap.current[activeId] ?? null;
  }, []);

  // When a browser plugin is first activated, mark it for persistent mounting
  const sidebarPlugin = usePluginStore((s) =>
    pluginId ? s.plugins[pluginId] ?? null : null,
  );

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

  // ── Webview event handlers (per-plugin, attached on mount) ──────────
  const sendToIframeRef = useRef(sendToIframe);
  sendToIframeRef.current = sendToIframe;

  const attachWebviewListeners = useCallback((wv: any, wvPluginId: string) => {
    const onDomReady = () => {
      webviewReadyMap.current[wvPluginId] = true;
      const activeId = usePluginStore.getState().activeSidebarPlugin;
      if (activeId === wvPluginId) {
        setWebviewReady(true);
        webviewReadyRef.current = true;
        setBrowserLoading(false);
        try {
          setBrowserTitle(wv.getTitle?.() || "");
          setBrowserUrl(wv.getURL?.() || "");
        } catch {}
        sendToIframeRef.current({
          type: "shadow:browser-state",
          url: wv.getURL?.() || "",
          title: wv.getTitle?.() || "",
          canGoBack: wv.canGoBack?.() || false,
          canGoForward: wv.canGoForward?.() || false,
          loading: false,
        });
      }
    };

    const onLoadStart = () => {
      const activeId = usePluginStore.getState().activeSidebarPlugin;
      if (activeId === wvPluginId) {
        setBrowserLoading(true);
        try {
          sendToIframeRef.current({
            type: "shadow:browser-state",
            url: wv.getURL?.() || "",
            loading: true,
            canGoBack: wv.canGoBack?.() || false,
            canGoForward: wv.canGoForward?.() || false,
          });
        } catch {}
      }
    };

    const onLoadStop = () => {
      const activeId = usePluginStore.getState().activeSidebarPlugin;
      if (activeId === wvPluginId) {
        setBrowserLoading(false);
        try {
          setBrowserTitle(wv.getTitle?.() || "");
          setBrowserUrl(wv.getURL?.() || "");
          sendToIframeRef.current({
            type: "shadow:browser-state",
            url: wv.getURL?.() || "",
            title: wv.getTitle?.() || "",
            canGoBack: wv.canGoBack?.() || false,
            canGoForward: wv.canGoForward?.() || false,
            loading: false,
          });
        } catch {}
      }
    };

    const onNavigate = (e: any) => {
      const url = e.url || "";
      if (url && url !== "about:blank") {
        setPluginLastUrl(wvPluginId, url);
      }
      const activeId = usePluginStore.getState().activeSidebarPlugin;
      if (activeId === wvPluginId) {
        setBrowserUrl(url);
        sendToIframeRef.current({
          type: "shadow:browser-state",
          url,
          canGoBack: wv.canGoBack?.() || false,
          canGoForward: wv.canGoForward?.() || false,
        });
      }
    };

    const onTitleUpdate = (e: any) => {
      const activeId = usePluginStore.getState().activeSidebarPlugin;
      if (activeId === wvPluginId) {
        setBrowserTitle(e.title || "");
        sendToIframeRef.current({
          type: "shadow:browser-state",
          title: e.title || "",
        });
      }
    };

    const onNewWindow = (e: any) => {
      e.preventDefault();
      const url = e.url || e.detail?.url;
      if (url) {
        console.log("[PluginSidebar] Intercepted new-window, navigating in webview:", url);
        wv.loadURL(url);
      }
    };

    const onFailLoad = (e: any) => {
      if (e.errorCode === -3) return;
      if (e.errorCode === -2) return;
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
  }, [setPluginLastUrl]);

  // ── Ref callback for webview elements ───────────────────────────────
  const webviewCleanups = useRef<Record<string, (() => void) | null>>({});
  const webviewRefCallbackCache = useRef<Record<string, (el: HTMLWebViewElement | null) => void>>({});

  const attachWebviewListenersRef = useRef(attachWebviewListeners);
  attachWebviewListenersRef.current = attachWebviewListeners;

  const getWebviewRefCallback = useCallback((wvPluginId: string) => {
    if (!webviewRefCallbackCache.current[wvPluginId]) {
      webviewRefCallbackCache.current[wvPluginId] = (el: HTMLWebViewElement | null) => {
        const prev = webviewRefsMap.current[wvPluginId];
        if (prev === el) return;

        if (webviewCleanups.current[wvPluginId]) {
          webviewCleanups.current[wvPluginId]();
          webviewCleanups.current[wvPluginId] = null;
        }

        webviewRefsMap.current[wvPluginId] = el;

        if (el) {
          webviewCleanups.current[wvPluginId] = attachWebviewListenersRef.current(el as any, wvPluginId);

          if (!restoredUrlsRef.current.has(wvPluginId)) {
            restoredUrlsRef.current.add(wvPluginId);
            const lastUrl = usePluginStore.getState().getPluginLastUrl(wvPluginId);
            if (lastUrl && lastUrl !== "about:blank") {
              const onDomReady = () => {
                (el as any).removeEventListener("dom-ready", onDomReady);
                console.log(`[PluginSidebar] Restoring lastUrl for ${wvPluginId}:`, lastUrl);
                (el as any).loadURL(lastUrl);
              };
              (el as any).addEventListener("dom-ready", onDomReady);
            }
          }
        } else {
          webviewReadyMap.current[wvPluginId] = false;
        }
      };
    }
    return webviewRefCallbackCache.current[wvPluginId];
  }, []);

  // ── Reset webview state tracking on plugin switch ─────────────────
  useEffect(() => {
    const activeId = pluginId;
    if (activeId && webviewReadyMap.current[activeId]) {
      setWebviewReady(true);
      webviewReadyRef.current = true;
      const wv = webviewRefsMap.current[activeId] as any;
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
  }, [pluginId]);

  // ── Toolbar postMessage handler (back/forward/reload/navigate) ──
  const needsBrowserView = sidebarPlugin?.manifest?.needsBrowserView === true;

  useEffect(() => {
    if (!needsBrowserView) return;
    const handler = (event: MessageEvent) => {
      if (event.data?.type !== "shadow:browser-command") return;
      const { command, params } = event.data;
      const wv = getActiveWebview() as any;
      if (!wv) return;
      executeBrowserNavigationCommand(command, params, wv);
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, [needsBrowserView, getActiveWebview]);

  return {
    browserUrl,
    browserTitle,
    browserLoading,
    webviewReady,
    webviewReadyRef,
    webviewRefsMap,
    webviewReadyMap,
    mountedBrowserPlugins,
    getActiveWebview,
    getWebviewRefCallback,
  };
}

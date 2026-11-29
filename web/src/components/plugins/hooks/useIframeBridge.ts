"use client";

import { useCallback, useEffect, useRef } from "react";
import { useChatStore } from "@/store/chatStore";
import { useSettingsStore } from "@/store/settingsStore";
import { usePluginStore } from "@/store/pluginStore";
import { useShallow } from "zustand/react/shallow";
import { COLOR_SCHEME_MAP } from "@/lib/colorSchemes";
import { GHOST_URL } from "@/lib/ghost-url";
import type { ElectronWindow } from "@/store/settingsStore";

interface UseIframeBridgeOptions {
  pluginId: string;
}

export function useIframeBridge({ pluginId }: UseIframeBridgeOptions) {
  const theme = useSettingsStore((s) => s.theme);
  const colorScheme = useSettingsStore((s) => s.colorScheme);

  const iframeRef = useRef<HTMLIFrameElement>(null);
  const iframeReadyRef = useRef(false);
  const eventBufferRef = useRef<Array<{ type: string; [k: string]: unknown }>>([]);

  // Derive a safe target origin from GHOST_URL for postMessage.
  // Plugins are served via ghost-server (e.g. http://localhost:4080/plugins/...),
  // so the iframe origin matches GHOST_URL's origin.
  const targetOrigin = (() => {
    try { return new URL(GHOST_URL).origin } catch { return "*" }
  })();

  // ── Helper: send message to iframe (with buffering) ───────────────
  const sendToIframe = useCallback((msg: { type: string; [k: string]: unknown }) => {
    if (iframeReadyRef.current && iframeRef.current?.contentWindow) {
      iframeRef.current.contentWindow.postMessage(msg, targetOrigin);
    } else {
      eventBufferRef.current.push(msg);
    }
  }, [targetOrigin]);

  // ── Build current theme message ──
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
      const fromOurIframe = !event.source || (event.source as unknown) === iframeRef.current?.contentWindow;
      if (event.data?.type === "shadow:plugin-ready" && fromOurIframe) {
        iframeReadyRef.current = true;
        const targetOrigin = event.origin && event.origin !== "null" ? event.origin : "*";
        const buffered = eventBufferRef.current.splice(0);
        for (const msg of buffered) {
          iframeRef.current?.contentWindow?.postMessage(msg, targetOrigin);
        }
        iframeRef.current?.contentWindow?.postMessage(buildThemeMessageRef.current(), targetOrigin);
      }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, []);

  // ── Reset iframe-ready state when plugin changes ────────────────────
  useEffect(() => {
    iframeReadyRef.current = false;
    eventBufferRef.current = [];
  }, [pluginId]);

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
      if (event.data?.type === "shadow:plugin-message") {
        const { channel, data } = event.data;
        const api = (window as ElectronWindow).electronAPI;

        if (channel === "update-setting" && data?.key !== undefined) {
          void (async () => {
            try {
              const current = (await (api as any)?.pluginGetSettings?.(pluginId)) || {};
              current[data.key] = data.value;
              await (api as any)?.pluginSaveSettings?.(pluginId, current);
            } catch { /* best-effort */ }
          })();
        }

        (api as any)?.pluginSend?.(pluginId, channel, data);
      }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, [pluginId]);

  // ── Electron IPC: forward host messages to iframe ──────────────────
  useEffect(() => {
    const api = (window as ElectronWindow).electronAPI;
    if (!api) return;

    const cleanups: (() => void)[] = [];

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

    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  }, [pluginId, sendToIframe]);

  return {
    iframeRef,
    sendToIframe,
    buildThemeMessage,
  };
}

"use client";

import { useEffect, useRef } from "react";
import { usePluginStore } from "@/store/pluginStore";
import { useMCPStore } from "@/store/mcpStore";
import { GHOST_URL } from "@/lib/ghost-url";
import type { ElectronWindow } from "@/store/settingsStore";
import type { SidebarData } from "./types";

interface UsePluginEventsOptions {
  setSidebarData: React.Dispatch<React.SetStateAction<SidebarData | null>>;
}

export function usePluginEvents({ setSidebarData }: UsePluginEventsOptions) {
  const openPlugin = usePluginStore((s) => s.openPlugin);

  const enabledPluginIds = usePluginStore((s) =>
    Object.values(s.plugins)
      .filter((p) => p.enabled && p.manifest.renderMode !== "headless")
      .map((p) => p.manifest.id)
      .sort((a, b) => a.localeCompare(b))
      .join(","),
  );

  const openPluginRef = useRef(openPlugin);
  openPluginRef.current = openPlugin;

  const electronApi = (window as ElectronWindow).electronAPI;
  const isElectronEnv = !!(electronApi as any)?.onPluginEvent;

  // ── Electron path: receive plugin events via IPC ──
  useEffect(() => {
    if (!isElectronEnv) return;

    const unsub = (electronApi as any).onPluginEvent(
      (pluginId: string, event: { event: string; data: unknown; timestamp: string }) => {
        if (event.event === "preview-ready") {
          const currentActive = usePluginStore.getState().activeSidebarPlugin;
          if (currentActive !== pluginId) {
            void openPluginRef.current(pluginId, "sidebar");
          }
        }
        window.dispatchEvent(
          new CustomEvent("shadow:plugin-sse", {
            detail: { pluginId, parsed: event },
          }),
        );
      },
    );

    return unsub;
  }, [isElectronEnv, electronApi]);

  // ── Web-only path: direct EventSource per plugin ──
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
          if (parsed.event === "preview-ready") {
            const currentActive = usePluginStore.getState().activeSidebarPlugin;
            if (currentActive !== pid) {
              void openPluginRef.current(pid, "sidebar");
            }
          }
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

    if ((api as any).onPluginWindowClosed) {
      const unsub = (api as any).onPluginWindowClosed((pluginId: string) => {
        usePluginStore.getState().setMcpStatus(pluginId, "stopped");
      });
      cleanups.push(unsub);
    }

    if ((api as any).onPluginMessage) {
      const unsub = (api as any).onPluginMessage(
        (_pluginId: string, _channel: string, _data: unknown) => {},
      );
      cleanups.push(unsub);
    }

    return () => {
      for (const cleanup of cleanups) cleanup();
    };
  }, [setSidebarData]);
}

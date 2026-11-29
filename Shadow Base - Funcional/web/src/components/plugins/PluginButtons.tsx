"use client";

import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import { cn } from "@/lib/utils";
import { IconButton, Button } from "@/design-system";
import { usePluginStore } from "@/store/pluginStore";
import {
  Puzzle,
  Circle,
  MoreHorizontal,
} from "lucide-react";

const GHOST_URL =
  process.env.NEXT_PUBLIC_GHOST_URL || "http://127.0.0.1:4080";

/** Renders plugin icon from manifest.icon (served via ghost-server static), fallback to <Puzzle>. */
function PluginIcon({ pluginId, icon, className }: Readonly<{ pluginId: string; icon?: string; className?: string }>) {
  const [failed, setFailed] = useState(false);

  if (!icon || failed) {
    return <Puzzle className={className} />;
  }

  const src = `${GHOST_URL}/plugins/${encodeURIComponent(pluginId)}/static/${icon}`;

  return (
    <img
      src={src}
      alt=""
      className={cn(className, "rounded-sm")}
      onError={() => setFailed(true)}
      draggable={false}
    />
  );
}

const MAX_VISIBLE = 3;

/**
 * PluginButtons — renders up to 3 plugin buttons directly in the header.
 * If there are more than 3 enabled plugins, an overflow button shows the rest in a dropdown.
 * Clicking a button toggles the plugin open/close (sidebar or window based on currentRenderMode).
 */
export function PluginButtons() {
  const plugins = usePluginStore((s) => s.plugins);
  const activeSidebarPlugin = usePluginStore((s) => s.activeSidebarPlugin);
  const discover = usePluginStore((s) => s.discover);
  const openPlugin = usePluginStore((s) => s.openPlugin);
  const closePlugin = usePluginStore((s) => s.closePlugin);

  const [overflowOpen, setOverflowOpen] = useState(false);
  const overflowRef = useRef<HTMLDivElement>(null);
  const overflowBtnRef = useRef<HTMLButtonElement>(null);

  // Discover on mount — only if no plugins loaded yet (PluginSidebar also discovers)
  const hasDiscovered = useRef(false);
  useEffect(() => {
    if (!hasDiscovered.current && Object.keys(plugins).length === 0) {
      hasDiscovered.current = true;
      void discover();
    }
  }, [discover, plugins]);

  // Enabled non-headless plugins
  const enabledPlugins = useMemo(
    () =>
      Object.values(plugins)
        .filter((p) => p.enabled && p.manifest.renderMode !== "headless")
        .sort((a, b) => a.manifest.name.localeCompare(b.manifest.name)),
    [plugins],
  );

  const visiblePlugins = enabledPlugins.slice(0, MAX_VISIBLE);
  const overflowPlugins = enabledPlugins.slice(MAX_VISIBLE);
  const hasOverflow = overflowPlugins.length > 0;

  // Close overflow on click outside
  useEffect(() => {
    if (!overflowOpen) return;
    const handle = (e: MouseEvent) => {
      if (
        overflowRef.current &&
        !overflowRef.current.contains(e.target as Node) &&
        overflowBtnRef.current &&
        !overflowBtnRef.current.contains(e.target as Node)
      ) {
        setOverflowOpen(false);
      }
    };
    document.addEventListener("mousedown", handle);
    return () => document.removeEventListener("mousedown", handle);
  }, [overflowOpen]);

  // Close overflow on Escape
  useEffect(() => {
    if (!overflowOpen) return;
    const handle = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOverflowOpen(false);
    };
    document.addEventListener("keydown", handle);
    return () => document.removeEventListener("keydown", handle);
  }, [overflowOpen]);

  const handleClick = useCallback(
    async (id: string) => {
      const state = usePluginStore.getState();
      const plugin = state.plugins[id];
      if (!plugin) return;

      const isActive =
        state.activeSidebarPlugin === id || plugin.windowStatus === "open";

      if (isActive) {
        await closePlugin(id);
      } else {
        // Use currentRenderMode (which respects user overrides)
        await openPlugin(id, plugin.currentRenderMode);
      }
    },
    [openPlugin, closePlugin],
  );

  if (enabledPlugins.length === 0) return null;

  return (
    <>
      {/* Direct plugin buttons */}
      {visiblePlugins.map((plugin) => {
        const { manifest, mcpStatus, windowStatus } = plugin;
        const isActive =
          activeSidebarPlugin === manifest.id || windowStatus === "open";

        return (
          <IconButton
            key={manifest.id}
            variant="ghost"
            size="md"
            onClick={() => handleClick(manifest.id)}
            className={cn(
              "relative p-1.5",
              isActive && "text-primary bg-primary/10",
            )}
            title={manifest.name}
          >
            <PluginIcon pluginId={manifest.id} icon={manifest.icon} className="h-4 w-4" />
            {/* Dot de status MCP */}
            {mcpStatus === "running" && (
              <Circle className="absolute -top-0.5 -right-0.5 h-2 w-2 fill-success text-success" />
            )}
            {mcpStatus === "error" && (
              <Circle className="absolute -top-0.5 -right-0.5 h-2 w-2 fill-destructive text-destructive" />
            )}
          </IconButton>
        );
      })}

      {/* Overflow button + dropdown */}
      {hasOverflow && (
        <div className="relative">
          <IconButton
            ref={overflowBtnRef}
            variant="ghost"
            size="md"
            onClick={() => setOverflowOpen((v) => !v)}
            className={cn(
              "p-1.5",
              overflowOpen && "bg-muted text-foreground",
            )}
            title={`+${overflowPlugins.length} plugins`}
          >
            <MoreHorizontal className="h-4 w-4" />
          </IconButton>

          {overflowOpen && (
            <div
              ref={overflowRef}
              className={cn(
                "absolute right-0 top-full mt-1.5 z-30",
                "w-56 rounded-lg border border-border bg-popover shadow-lg",
                "animate-in fade-in-0 zoom-in-95 duration-100",
              )}
            >
              <div className="py-1">
                {overflowPlugins.map((plugin) => {
                  const { manifest, mcpStatus, windowStatus } = plugin;
                  const isActive =
                    activeSidebarPlugin === manifest.id ||
                    windowStatus === "open";

                  return (
                    <Button
                      key={manifest.id}
                      variant="ghost"
                      onClick={() => {
                        void handleClick(manifest.id);
                        setOverflowOpen(false);
                      }}
                      className={cn(
                        "flex items-center gap-2.5 w-full px-3 py-1.5 text-left h-auto rounded-none",
                        "hover:bg-muted/80",
                        isActive && "text-primary",
                      )}
                    >
                      <PluginIcon pluginId={manifest.id} icon={manifest.icon} className="h-3.5 w-3.5 shrink-0" />
                      <span className="text-xs font-medium truncate flex-1">
                        {manifest.name}
                      </span>
                      {mcpStatus === "running" && (
                        <Circle className="h-1.5 w-1.5 fill-success text-success shrink-0" />
                      )}
                      {mcpStatus === "error" && (
                        <Circle className="h-1.5 w-1.5 fill-destructive text-destructive shrink-0" />
                      )}
                    </Button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}

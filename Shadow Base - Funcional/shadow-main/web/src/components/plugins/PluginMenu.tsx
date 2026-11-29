"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { cn } from "@/lib/utils";
import { IconButton, Button, StatusDot } from "@/design-system";
import { usePluginStore } from "@/store/pluginStore";
import {
  Puzzle,
  PanelRight,
  X,
} from "lucide-react";

/**
 * PluginMenu — botão no header que abre dropdown com plugins instalados.
 *
 * Cada plugin tem:
 * - Toggle enable/disable (switch)
 * - Botão pra abrir/fechar sidebar
 *
 * Badge no ícone quando tem plugin ativo.
 */
export function PluginMenu() {
  const plugins = usePluginStore((s) => s.plugins);
  const activeSidebarPlugin = usePluginStore((s) => s.activeSidebarPlugin);
  const discover = usePluginStore((s) => s.discover);
  const enablePlugin = usePluginStore((s) => s.enablePlugin);
  const disablePlugin = usePluginStore((s) => s.disablePlugin);
  const openPlugin = usePluginStore((s) => s.openPlugin);
  const closePlugin = usePluginStore((s) => s.closePlugin);

  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Discover on first open
  const hasDiscovered = useRef(false);
  useEffect(() => {
    if (open && !hasDiscovered.current) {
      hasDiscovered.current = true;
      void discover();
    }
  }, [open, discover]);

  // Close on click outside
  useEffect(() => {
    if (!open) return;
    const handle = (e: MouseEvent) => {
      if (
        menuRef.current &&
        !menuRef.current.contains(e.target as Node) &&
        buttonRef.current &&
        !buttonRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handle);
    return () => document.removeEventListener("mousedown", handle);
  }, [open]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const handle = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", handle);
    return () => document.removeEventListener("keydown", handle);
  }, [open]);

  const pluginList = Object.values(plugins);
  const hasActive = !!activeSidebarPlugin;
  const enabledCount = pluginList.filter((p) => p.enabled).length;

  const handleToggle = useCallback(
    async (id: string, currentlyEnabled: boolean) => {
      const action = currentlyEnabled ? disablePlugin : enablePlugin;
      await action(id);
    },
    [enablePlugin, disablePlugin],
  );

  const handleOpenSidebar = useCallback(
    async (id: string) => {
      await openPlugin(id, "sidebar");
    },
    [openPlugin],
  );

  const handleClose = useCallback(
    async (id: string) => {
      await closePlugin(id);
    },
    [closePlugin],
  );

  return (
    <div className="relative">
      <IconButton
        ref={buttonRef}
        variant="ghost"
        size="md"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "relative p-1.5",
          open && "bg-muted text-foreground",
          hasActive && "text-primary",
        )}
        title="Plugins"
      >
        <Puzzle className="h-4 w-4" />
        {/* Badge: dot quando tem plugin ativo */}
        {hasActive && (
          <span className="absolute top-0.5 right-0.5 h-2 w-2 rounded-full bg-primary" />
        )}
      </IconButton>

      {open && (
        <div
          ref={menuRef}
          className={cn(
            "absolute right-0 top-full mt-1.5 z-30",
            "w-80 rounded-lg border border-border bg-popover shadow-lg",
            "animate-in fade-in-0 zoom-in-95 duration-100",
          )}
        >
          {/* Header */}
          <div className="flex items-center justify-between px-3 py-2 border-b border-border/50">
            <span className="text-xs font-medium text-foreground">Plugins</span>
            {enabledCount > 0 && (
              <span className="text-xs text-muted-foreground bg-muted px-1.5 py-0.5 rounded-full">
                {enabledCount} ativo{enabledCount !== 1 ? "s" : ""}
              </span>
            )}
          </div>

          {/* Plugin list */}
          <div className="max-h-80 overflow-y-auto py-1">
            {pluginList.length === 0 ? (
              <div className="flex flex-col items-center py-6 text-center px-4">
                <Puzzle className="h-5 w-5 text-muted-foreground/40 mb-2" />
                <p className="text-xs text-muted-foreground">Nenhum plugin instalado</p>
                <p className="text-xs text-muted-foreground/60 mt-0.5">
                  Instale via Configurações → Plugins
                </p>
              </div>
            ) : (
              pluginList.map((plugin) => {
                const { manifest, enabled, mcpStatus } = plugin;
                const isSidebarActive = activeSidebarPlugin === manifest.id;
                const isHeadless = manifest.renderMode === "headless";

                return (
                  <div
                    key={manifest.id}
                    className={cn(
                      "px-3 py-2 mx-1 rounded-md transition-colors",
                      "hover:bg-muted/80 group",
                      isSidebarActive && "bg-primary/5",
                    )}
                  >
                    {/* Top row: toggle + name + MCP status */}
                    <div className="flex items-center gap-2.5">
                      {/* Toggle enable */}
                      <Button
                        variant="ghost"
                        onClick={() => handleToggle(manifest.id, enabled)}
                        className={cn(
                          "relative shrink-0 inline-flex h-4 w-7 items-center rounded-full p-0",
                          enabled ? "bg-primary" : "bg-muted-foreground/20",
                        )}
                        title={enabled ? "Desativar" : "Ativar"}
                        data-testid={`toggle-${manifest.id}`}
                      >
                        <span
                          className={cn(
                            "inline-block h-3 w-3 rounded-full bg-foreground transition-transform",
                            enabled ? "translate-x-[14px]" : "translate-x-[2px]",
                          )}
                        />
                      </Button>

                      {/* Plugin info */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={cn(
                              "text-xs font-medium truncate",
                              isSidebarActive ? "text-primary" : "text-foreground",
                            )}
                          >
                            {manifest.name}
                          </span>
                          {mcpStatus === "running" && (
                            <StatusDot color="success" size="xs" />
                          )}
                          {mcpStatus === "error" && (
                            <StatusDot color="error" size="xs" />
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground truncate">
                          {manifest.description || `v${manifest.version}`}
                        </p>
                      </div>
                    </div>

                    {/* Bottom row: open/close sidebar */}
                    {enabled && !isHeadless && (
                      <div className="flex items-center gap-1.5 mt-1.5 ml-[34px]">
                        {isSidebarActive ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleClose(manifest.id)}
                            className="gap-1 px-2 py-0.5 h-auto text-xs text-destructive hover:text-destructive hover:bg-destructive/10"
                            title="Fechar sidebar"
                            data-testid={`close-${manifest.id}`}
                          >
                            <X className="h-3 w-3" />
                            <span>Fechar</span>
                          </Button>
                        ) : (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleOpenSidebar(manifest.id)}
                            className="gap-1 px-2 py-0.5 h-auto text-xs text-muted-foreground hover:text-foreground hover:bg-muted"
                            title="Abrir na sidebar"
                            data-testid={`open-sidebar-${manifest.id}`}
                          >
                            <PanelRight className="h-3 w-3" />
                            <span>Sidebar</span>
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

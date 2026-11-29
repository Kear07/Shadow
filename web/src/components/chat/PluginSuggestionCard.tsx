"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { Plug, Download, Check, AlertCircle, Sparkles } from "lucide-react";
import { usePluginStore } from "@/store/pluginStore";
import { Button, Spinner } from "@/design-system";

interface PluginSuggestionData {
  pluginId: string;
  name: string;
  description: string;
  version: string;
  author?: string;
  downloadUrl: string;
  reason: string;
}

/**
 * State machine:
 *   idle → installing → enabling → ready
 *                  ↘ error     ↗ (no MCP → skip enabling)
 *                       ↑ error
 */
type InstallState = "idle" | "installing" | "enabling" | "ready" | "error";

interface PluginSuggestionCardProps {
  data: PluginSuggestionData;
}

export function PluginSuggestionCard({ data }: Readonly<PluginSuggestionCardProps>) {
  const [installState, setInstallState] = useState<InstallState>("idle");
  const [errorMsg, setErrorMsg] = useState("");
  const installedPluginIdRef = useRef<string | null>(null);

  const installPlugin = usePluginStore((s) => s.installPlugin);
  const enablePlugin = usePluginStore((s) => s.enablePlugin);
  const storeProgress = usePluginStore((s) => s.installProgress);

  // Check if already installed (race condition guard)
  const plugin = usePluginStore((s) => s.plugins[data.pluginId]);
  const alreadyInstalled = !!plugin;
  const mcpStatus = plugin?.mcpStatus;
  const hasMcp = !!plugin?.manifest?.mcp;

  // Use store progress when installing, fallback to 0
  const progress = installState === "installing" ? (storeProgress ?? 0) : 0;

  // Watch mcpStatus transitions when in "enabling" state
  useEffect(() => {
    if (installState !== "enabling") return;
    if (!installedPluginIdRef.current) return;

    if (!hasMcp) {
      setInstallState("ready");
      return;
    }

    if (mcpStatus === "running") {
      setInstallState("ready");
    } else if (mcpStatus === "error") {
      setInstallState("error");
      setErrorMsg("Plugin instalado, mas falha ao ativar MCP.");
    }
  }, [installState, mcpStatus, hasMcp]);

  // Safety timeout: if stuck in "enabling" for 30s, resolve based on actual MCP status
  useEffect(() => {
    if (installState !== "enabling") return;

    const timeout = setTimeout(() => {
      setInstallState((prev) => {
        if (prev !== "enabling") return prev;

        // No MCP → safe to mark ready
        if (!hasMcp) return "ready";

        // With MCP, only mark ready if actually running; otherwise error
        if (mcpStatus === "running") return "ready";

        setErrorMsg("Tempo esgotado ao ativar MCP. Tente novamente.");
        return "error";
      });
    }, 30_000);

    return () => clearTimeout(timeout);
  }, [installState, hasMcp, mcpStatus]);

  // Reset to idle when plugin is uninstalled (removed from store)
  useEffect(() => {
    if (!alreadyInstalled && installState === "ready") {
      setInstallState("idle");
      setErrorMsg("");
      installedPluginIdRef.current = null;
    }
  }, [alreadyInstalled, installState]);

  const handleInstall = useCallback(async () => {
    if (installState === "installing" || installState === "enabling" || installState === "ready" || alreadyInstalled) return;

    setInstallState("installing");
    setErrorMsg("");

    try {
      const manifest = await installPlugin(data.downloadUrl);

      if (manifest) {
        installedPluginIdRef.current = data.pluginId;
        setInstallState("enabling");

        // Explicitly enable + start MCP — enablePlugin is idempotent (guards double-start)
        // Small delay lets discover() populate the store entry first
        setTimeout(() => {
          enablePlugin(data.pluginId).catch(() => {
            // best-effort — mcpStatus watcher handles final state
          });
        }, 500);
      } else {
        setInstallState("error");
        setErrorMsg("Falha na instalação");
      }
    } catch (err) {
      setInstallState("error");
      setErrorMsg(err instanceof Error ? err.message : "Erro desconhecido");
    }
  }, [data.downloadUrl, data.pluginId, installPlugin, enablePlugin, installState, alreadyInstalled]);

  const handleRetry = useCallback(() => {
    setInstallState("idle");
    setErrorMsg("");
    installedPluginIdRef.current = null;
  }, []);

  const effectiveState = alreadyInstalled && installState === "idle" ? "ready" : installState;

  return (
    <div
      className={cn(
        "rounded-xl border transition-[border-color,box-shadow] duration-150 max-w-sm",
        "bg-card/80 overflow-hidden",
        effectiveState === "ready" && "border-success/30 bg-success/5",
        effectiveState === "error" && "border-destructive/30",
        effectiveState !== "ready" && effectiveState !== "error" && "border-border/40 hover:border-border/60",
      )}
    >
      {/* Header: icon + name + version */}
      <div className="flex items-center gap-2.5 px-3.5 pt-3 pb-1.5">
        <div
          className={cn(
            "flex items-center justify-center w-8 h-8 rounded-lg shrink-0",
            effectiveState === "ready"
              ? "bg-success/15 text-success"
              : "bg-primary/10 text-primary",
          )}
        >
          {effectiveState === "ready" ? (
            <Check className="w-4 h-4" />
          ) : (
            <Plug className="w-4 h-4" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-sm text-foreground truncate">
              {data.name}
            </span>
            <span className="text-xs text-muted-foreground/50 font-mono shrink-0">
              v{data.version}
            </span>
          </div>
          {data.author && (
            <span className="text-xs text-muted-foreground/60">
              por {data.author}
            </span>
          )}
        </div>
      </div>

      {/* Description */}
      <div className="px-3.5 pb-1.5">
        <p className="text-xs text-muted-foreground leading-relaxed line-clamp-2">
          {data.description}
        </p>
      </div>

      {/* Reason — why the LLM recommends this */}
      <div className="mx-3.5 mb-3 rounded-lg bg-primary/5 px-2.5 py-2">
        <div className="flex items-start gap-1.5">
          <Sparkles className="w-3 h-3 text-primary/70 mt-0.5 shrink-0" />
          <p className="text-xs text-foreground/80 leading-relaxed line-clamp-3">
            {data.reason}
          </p>
        </div>
      </div>

      {/* Action bar */}
      <div className={cn(
        "flex items-center px-3.5 py-2.5 border-t",
        effectiveState === "ready"
          ? "border-success/20 bg-success/5"
          : "border-border/30",
      )}>
        {effectiveState === "idle" && (
          <Button
            onClick={handleInstall}
            className={cn(
              "flex items-center gap-2 px-3.5 py-1.5 rounded-lg h-auto",
              "text-xs font-medium",
              "hover:bg-primary/90 active:scale-[0.97]",
              "cursor-pointer",
            )}
          >
            <Download className="w-3.5 h-3.5" />
            Instalar plugin
          </Button>
        )}

        {effectiveState === "installing" && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Spinner size={14} />
            <span>Instalando{progress > 0 ? ` — ${progress}%` : "..."}</span>
          </div>
        )}

        {effectiveState === "enabling" && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Spinner size={14} />
            <span>Ativando serviços...</span>
          </div>
        )}

        {effectiveState === "ready" && (
          <div className="flex items-center gap-1.5 text-xs text-success font-medium">
            <Check className="w-3.5 h-3.5" />
            Plugin ativo
          </div>
        )}

        {effectiveState === "error" && (
          <Button
            variant="ghost"
            size="sm"
            onClick={handleRetry}
            className={cn(
              "flex items-center gap-1.5 px-3 py-1.5 rounded-lg h-auto",
              "text-xs text-destructive",
              "hover:bg-destructive/10 cursor-pointer",
            )}
            title={errorMsg}
          >
            <AlertCircle className="w-3.5 h-3.5" />
            {errorMsg || "Erro — tentar novamente"}
          </Button>
        )}
      </div>
    </div>
  );
}

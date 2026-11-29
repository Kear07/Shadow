"use client";

import { useState, useCallback, useEffect, useRef, useMemo } from "react";
import {
  Puzzle,
  ChevronDown,
  Check,
  AlertCircle,
  ArrowRight,
  RefreshCw,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button, Spinner } from "@/design-system";
import { usePluginStore, RegistryPluginEntry } from "@/store/pluginStore";
import { useFlagsStore } from "@/store/flagsStore";
import { FLAGS } from "@/lib/flag-keys";

// ─── Types ──────────────────────────────────────────────────────────

type BannerState = "available" | "expanded" | "updating" | "done" | "error";

interface PluginUpdateResult {
  id: string;
  name: string;
  status: "pending" | "downloading" | "done" | "error";
  error?: string;
}

// ─── Main Component ─────────────────────────────────────────────────

export function PluginUpdateBanner() {
  const enabled = useFlagsStore((s) => s.isEnabled(FLAGS.PLUGIN_UPDATE_BANNER.key));
  const registry = usePluginStore((s) => s.registry);
  const isInstalling = usePluginStore((s) => s.isInstalling);
  const installProgress = usePluginStore((s) => s.installProgress);
  const installDownloadInfo = usePluginStore((s) => s.installDownloadInfo);
  const installPlugin = usePluginStore((s) => s.installPlugin);
  const fetchRegistry = usePluginStore((s) => s.fetchRegistry);

  const [bannerState, setBannerState] = useState<BannerState>("available");
  const [dismissed, setDismissed] = useState(false);
  const [results, setResults] = useState<PluginUpdateResult[]>([]);
  const [currentPluginIdx, setCurrentPluginIdx] = useState(0);
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Plugins with available updates
  const updatablePlugins = useMemo(
    () => registry.filter((r) => r.installed && r.updateAvailable),
    [registry]
  );

  // Stable identity key for detecting actual changes in the update list
  const updatableKey = useMemo(
    () => updatablePlugins.map((p) => `${p.id}@${p.version}`).sort((a, b) => a.localeCompare(b)).join(","),
    [updatablePlugins]
  );

  // Clear auto-dismiss timer on unmount
  useEffect(() => {
    return () => {
      if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current);
    };
  }, []);

  // Reset state when updatable plugins actually change (new IDs or versions).
  // Deps: only updatableKey — we intentionally read bannerState/dismissed
  // from the current render without reacting to their changes.
  useEffect(() => {
    if (updatablePlugins.length > 0 && (bannerState === "done" || dismissed)) {
      if (dismissTimerRef.current) {
        clearTimeout(dismissTimerRef.current);
        dismissTimerRef.current = null;
      }
      setBannerState("available");
      setDismissed(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [updatableKey]);

  const updatePlugins = useCallback(async (plugins: RegistryPluginEntry[]) => {
    setBannerState("updating");
    let currentResults: PluginUpdateResult[] = plugins.map((p) => ({
      id: p.id,
      name: p.name,
      status: "pending",
    }));
    setResults(currentResults);
    setCurrentPluginIdx(0);

    for (let i = 0; i < plugins.length; i++) {
      setCurrentPluginIdx(i);
      currentResults = currentResults.map((r, idx) =>
        idx === i ? { ...r, status: "downloading" } : r
      );
      setResults(currentResults);

      const manifest = await installPlugin(plugins[i].downloadUrl, plugins[i].id);

      currentResults = currentResults.map((r, idx) => {
        if (idx !== i) return r;
        return manifest
          ? { ...r, status: "done" as const }
          : { ...r, status: "error" as const, error: "Falha no download" };
      });
      setResults(currentResults);
    }

    // Refresh registry to clear updateAvailable flags
    await fetchRegistry();

    // Determine final state
    const hasError = currentResults.some((r) => r.status === "error");
    if (hasError) {
      setBannerState("error");
    } else {
      setBannerState("done");
      if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = setTimeout(() => {
        setDismissed(true);
      }, 8000);
    }
  }, [installPlugin, fetchRegistry]);

  const handleUpdateAll = useCallback(async () => {
    await updatePlugins(updatablePlugins);
  }, [updatablePlugins, updatePlugins]);

  const handleUpdateSingle = useCallback(
    async (plugin: RegistryPluginEntry) => {
      await updatePlugins([plugin]);
    },
    [updatePlugins]
  );

  const handleDismiss = useCallback(() => {
    if (dismissTimerRef.current) {
      clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = null;
    }
    setDismissed(true);
  }, []);

  const handleRetryFailed = useCallback(async () => {
    const failedPlugins = results
      .filter((r) => r.status === "error")
      .map((r) => registry.find((p) => p.id === r.id))
      .filter(Boolean) as RegistryPluginEntry[];

    if (failedPlugins.length > 0) {
      await updatePlugins(failedPlugins);
    }
  }, [results, registry, updatePlugins]);

  // ─── Don't render ─────────────────────────────────────────────────

  if (!enabled || dismissed || (!updatablePlugins.length && bannerState === "available")) {
    return null;
  }

  // ─── Render ───────────────────────────────────────────────────────

  if (bannerState === "updating") {
    return (
      <UpdatingView
        results={results}
        currentIdx={currentPluginIdx}
        progress={installProgress}
        downloadInfo={installDownloadInfo}
        totalPlugins={results.length}
      />
    );
  }

  if (bannerState === "done") {
    const doneCount = results.filter((r) => r.status === "done").length;
    return (
      <DoneView count={doneCount} onDismiss={handleDismiss} />
    );
  }

  if (bannerState === "error") {
    const doneCount = results.filter((r) => r.status === "done").length;
    const errorCount = results.filter((r) => r.status === "error").length;
    const firstError = results.find((r) => r.status === "error");
    return (
      <ErrorView
        doneCount={doneCount}
        errorCount={errorCount}
        errorName={firstError?.name}
        errorMessage={firstError?.error}
        onRetry={handleRetryFailed}
        onDismiss={handleDismiss}
      />
    );
  }

  return (
    <AvailableView
      plugins={updatablePlugins}
      expanded={bannerState === "expanded"}
      onToggleExpand={() =>
        setBannerState((s) => (s === "expanded" ? "available" : "expanded"))
      }
      onUpdateAll={handleUpdateAll}
      onUpdateSingle={handleUpdateSingle}
      onDismiss={handleDismiss}
      isInstalling={isInstalling}
    />
  );
}

// ─── Available View ─────────────────────────────────────────────────

function AvailableView({
  plugins,
  expanded,
  onToggleExpand,
  onUpdateAll,
  onUpdateSingle,
  onDismiss,
  isInstalling,
}: Readonly<{
  plugins: RegistryPluginEntry[];
  expanded: boolean;
  onToggleExpand: () => void;
  onUpdateAll: () => void;
  onUpdateSingle: (p: RegistryPluginEntry) => void;
  onDismiss: () => void;
  isInstalling: boolean;
}>) {
  const count = plugins.length;
  const label =
    count === 1
      ? `"${plugins[0].name}" tem atualização`
      : `${count} plugins com atualização`;

  return (
    <div className="shrink-0 mx-3 mt-1.5 rounded-xl bg-gradient-to-r from-purple/12 to-purple/6 border border-purple/20 p-2.5 animate-in fade-in-0 slide-in-from-top-1 duration-300">
      <div className="flex items-center gap-3">
        {/* Icon */}
        <div className="flex items-center justify-center h-9 w-9 rounded-lg bg-purple/15 shrink-0">
          <Puzzle className="h-4 w-4 text-purple" />
        </div>

        {/* Content */}
        <div className="flex-1 min-w-0">
          <Button
            onClick={onToggleExpand}
            variant="ghost"
            size="sm"
            className="flex items-center gap-1 text-sm font-medium text-foreground hover:text-purple h-auto px-0 py-0"
          >
            {label}
            {count > 1 && (
              <ChevronDown
                className={cn(
                  "h-3.5 w-3.5 text-muted-foreground transition-transform duration-150",
                  expanded && "rotate-180"
                )}
              />
            )}
          </Button>
          <p className="text-xs text-muted-foreground mt-0.5">
            Atualize sem reiniciar o app
          </p>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-2 shrink-0">
          <Button
            onClick={onDismiss}
            variant="ghost"
            size="sm"
            className="text-xs font-medium text-muted-foreground hover:text-foreground px-3 py-1.5 rounded-lg hover:bg-muted/30"
          >
            Depois
          </Button>
          <Button
            onClick={onUpdateAll}
            disabled={isInstalling}
            size="sm"
            className="flex items-center gap-1.5 text-xs font-semibold text-primary-foreground bg-purple hover:bg-purple/90 px-3 py-1.5 rounded-lg shadow-sm"
          >
            {isInstalling ? (
              <Spinner size={14} className="text-primary-foreground" />
            ) : (
              <ArrowRight className="h-3.5 w-3.5" />
            )}
            {count === 1 ? "Atualizar" : "Atualizar tudo"}
          </Button>
        </div>
      </div>

      {/* Expanded plugin list */}
      {expanded && count > 1 && (
        <div className="mt-2 pt-2 border-t border-purple/10 space-y-0.5 animate-in fade-in-0 slide-in-from-top-1 duration-150">
          {plugins.map((p) => (
            <div
              key={p.id}
              className="flex items-center gap-2 py-1.5 px-1 rounded-md hover:bg-purple/5 transition-colors"
            >
              <span className="text-xs font-medium text-foreground flex-1 min-w-0 truncate">
                {p.name}
              </span>
              <span className="text-xs text-muted-foreground tabular-nums shrink-0">
                {p.installedVersion} → {p.version}
              </span>
              <Button
                onClick={() => onUpdateSingle(p)}
                disabled={isInstalling}
                variant="ghost"
                size="sm"
                className="text-xs font-medium text-purple hover:text-purple/80 px-2 py-0.5 rounded hover:bg-purple/10 shrink-0 h-auto"
              >
                Atualizar
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Updating View ──────────────────────────────────────────────────

function UpdatingView({
  results,
  currentIdx,
  progress,
  downloadInfo,
  totalPlugins,
}: Readonly<{
  results: PluginUpdateResult[];
  currentIdx: number;
  progress: number | null;
  downloadInfo: { downloaded: number; total: number; speed: number } | null;
  totalPlugins: number;
}>) {
  const completedCount = results.filter(
    (r) => r.status === "done" || r.status === "error"
  ).length;
  const overallPercent = Math.round(
    ((completedCount + (progress ?? 0) / 100) / totalPlugins) * 100
  );
  const kbps = downloadInfo?.speed
    ? Math.round(downloadInfo.speed / 1024)
    : null;

  // Build subtitle with done markers
  const parts: string[] = [];
  for (const r of results) {
    if (r.status === "done") parts.push(`${r.name} ✓`);
    else if (r.status === "error") parts.push(`${r.name} ✗`);
    else if (r.status === "downloading") parts.push(`${r.name}…`);
  }

  return (
    <div className="shrink-0 mx-3 mt-1.5 rounded-xl bg-gradient-to-r from-purple/12 to-purple/6 border border-purple/20 p-2.5">
      <div className="flex items-center gap-3">
        <div className="flex items-center justify-center h-9 w-9 rounded-lg bg-purple/15 shrink-0">
          <Spinner size={16} className="text-purple" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between mb-1">
            <p className="text-sm font-medium text-foreground">
              Atualizando {Math.min(completedCount + 1, totalPlugins)} de {totalPlugins}
              {totalPlugins === 1 ? " plugin" : " plugins"}…
            </p>
            <span className="text-xs text-muted-foreground tabular-nums">
              {overallPercent}%
              {kbps ? ` · ${kbps} KB/s` : ""}
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-purple/15 overflow-hidden mb-1">
            <div
              className="h-full rounded-full bg-purple transition-[width] duration-300"
              style={{ width: `${overallPercent}%` }}
            />
          </div>
          <p className="text-xs text-muted-foreground truncate">
            {parts.join(" · ")}
          </p>
        </div>
      </div>
    </div>
  );
}

// ─── Done View ──────────────────────────────────────────────────────

function DoneView({
  count,
  onDismiss,
}: Readonly<{
  count: number;
  onDismiss: () => void;
}>) {
  return (
    <div className="shrink-0 mx-3 mt-1.5 rounded-xl bg-gradient-to-r from-success/12 to-success/6 border border-success/20 p-2.5 animate-in fade-in-0 duration-300">
      <div className="flex items-center gap-3">
        <div className="flex items-center justify-center h-9 w-9 rounded-lg bg-success/15 shrink-0">
          <Check className="h-4 w-4 text-success" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-foreground">
            {count} {count === 1 ? "plugin atualizado" : "plugins atualizados"}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            Tudo pronto, nenhum restart necessário
          </p>
        </div>
        <Button
          onClick={onDismiss}
          variant="ghost"
          size="sm"
          className="shrink-0 text-xs font-medium text-muted-foreground hover:text-foreground px-3 py-1.5 rounded-lg hover:bg-muted/30"
        >
          Dispensar
        </Button>
      </div>
    </div>
  );
}

// ─── Error View ─────────────────────────────────────────────────────

function ErrorView({
  doneCount,
  errorCount,
  errorName,
  errorMessage,
  onRetry,
  onDismiss,
}: Readonly<{
  doneCount: number;
  errorCount: number;
  errorName?: string;
  errorMessage?: string;
  onRetry: () => Promise<void>;
  onDismiss: () => void;
}>) {
  const [retrying, setRetrying] = useState(false);

  const statusLabel = (() => {
    if (doneCount > 0) {
      const doneLabel = doneCount === 1 ? "atualizado" : "atualizados";
      const errorLabel = errorCount === 1 ? "falhou" : "falharam";
      return `${doneCount} ${doneLabel} · ${errorCount} ${errorLabel}`;
    }
    const errorLabel = errorCount === 1 ? "plugin falhou" : "plugins falharam";
    return `${errorCount} ${errorLabel}`;
  })();

  const handleRetry = useCallback(async () => {
    setRetrying(true);
    try {
      await onRetry();
    } finally {
      setRetrying(false);
    }
  }, [onRetry]);

  return (
    <div className="shrink-0 mx-3 mt-1.5 rounded-xl bg-gradient-to-r from-warning/12 to-warning/6 border border-warning/20 p-2.5">
      <div className="flex items-center gap-3">
        <div className="flex items-center justify-center h-9 w-9 rounded-lg bg-warning/15 shrink-0">
          <AlertCircle className="h-4 w-4 text-warning" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-foreground">
            {statusLabel}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5 truncate">
            {errorName ? `${errorName}: ` : ""}
            {errorMessage || "Erro ao baixar atualização"}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button
            onClick={handleRetry}
            disabled={retrying}
            variant="ghost"
            size="sm"
            className="flex items-center gap-1.5 text-xs font-medium text-warning hover:text-warning/80 px-3 py-1.5 rounded-lg hover:bg-warning/10"
          >
            {retrying ? (
              <Spinner size={14} className="text-warning" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            Tentar novamente
          </Button>
          <Button
            onClick={onDismiss}
            variant="ghost"
            size="sm"
            className="text-xs font-medium text-muted-foreground hover:text-foreground px-3 py-1.5 rounded-lg hover:bg-muted/30"
          >
            Dispensar
          </Button>
        </div>
      </div>
    </div>
  );
}

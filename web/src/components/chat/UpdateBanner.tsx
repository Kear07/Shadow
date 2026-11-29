"use client";

import { useEffect, useState, useCallback } from "react";
import {
  RefreshCw,
  AlertCircle,
  Sparkles,
  ArrowRight,
} from "lucide-react";
import { UpdateProgress } from "@shadow/shared";
import { ReleaseNotesDialog } from "./ReleaseNotesDialog";
import { formatBytes } from "@/lib/utils";
import { Button, Spinner } from "@/design-system";

/**
 * Banner de auto-update — redesenhado para ser mais visível e informativo.
 *
 * Estados visíveis:
 *   - available:   nova versão detectada, download em andamento
 *   - downloading: barra de progresso com %, velocidade, bytes
 *   - downloaded:  CTA forte para reiniciar + botão "Ver novidades"
 *   - error:       mensagem de erro + retry
 *
 * Estados silenciosos (sem renderização):
 *   - idle / checking / not-available
 */
export function UpdateBanner() {
  const [progress, setProgress] = useState<UpdateProgress>({ status: "idle" });
  const [showReleaseNotes, setShowReleaseNotes] = useState(false);

  // Hydration inicial + push events
  useEffect(() => {
    const api = (window as Window & { electronAPI?: Record<string, unknown> }).electronAPI as
      | {
          getUpdateStatus?: () => Promise<UpdateProgress>;
          onUpdateStatus?: (cb: (p: UpdateProgress) => void) => () => void;
        }
      | undefined;

    if (!api) return;

    api.getUpdateStatus?.().then((p) => {
      if (p) setProgress(p);
    }).catch(() => {});

    const cleanup = api.onUpdateStatus?.((p) => {
      if (p) {
        setProgress(p);
        setRetrying(false);
      }
    });

    return () => {
      cleanup?.();
    };
  }, []);

  const handleInstall = useCallback(() => {
    const api = (window as Window & { electronAPI?: Record<string, unknown> }).electronAPI as
      | { installUpdate?: () => Promise<void> }
      | undefined;
    api?.installUpdate?.()?.catch(() => {});
  }, []);

  const [retrying, setRetrying] = useState(false);

  const handleRetry = useCallback(() => {
    const api = (window as Window & { electronAPI?: Record<string, unknown> }).electronAPI as
      | { checkForUpdate?: () => Promise<void> }
      | undefined;
    api?.checkForUpdate?.()?.catch(() => {});
    setRetrying(true);
    // Fallback: se o main process ignorar o check (guard ativo) e não emitir
    // novo status, resetar o spinner após 15s para não ficar preso (#341 CR-2).
    setTimeout(() => setRetrying(false), 15_000);
  }, []);

  // Estados silenciosos
  if (
    progress.status === "idle" ||
    progress.status === "checking" ||
    progress.status === "not-available"
  ) {
    return null;
  }

  const version = progress.updateInfo?.version;

  return (
    <>
      {/* ─── Downloading ──────────────────────────────────────────── */}
      {progress.status === "downloading" && (
        <DownloadingBanner progress={progress} version={version} />
      )}

      {/* ─── Available (download iniciando) ───────────────────────── */}
      {progress.status === "available" && (
        <AvailableBanner
          version={version}
          onShowReleaseNotes={() => setShowReleaseNotes(true)}
          onRetry={handleRetry}
          retrying={retrying}
        />
      )}

      {/* ─── Downloaded (pronto para instalar) ────────────────────── */}
      {progress.status === "downloaded" && (
        <div className="shrink-0 mx-3 mt-2 rounded-xl bg-gradient-to-r from-success/12 to-success/6 border border-success/20 p-3">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center h-9 w-9 rounded-lg bg-success/15 shrink-0">
              <Sparkles className="h-4 w-4 text-success" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-foreground">
                Atualização pronta{version ? ` — v${version}` : ""}
              </p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Reinicie para aplicar as novidades
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button
                onClick={() => setShowReleaseNotes(true)}
                variant="ghost"
                size="sm"
                className="text-xs font-medium text-muted-foreground hover:text-foreground px-3 py-1.5 rounded-lg hover:bg-muted/30"
              >
                Ver novidades
              </Button>
              <Button
                onClick={handleInstall}
                size="sm"
                className="flex items-center gap-1.5 text-xs font-semibold text-success-foreground bg-success hover:bg-success/90 px-3 py-1.5 rounded-lg shadow-sm"
              >
                Reiniciar e atualizar
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ─── Error ────────────────────────────────────────────────── */}
      {progress.status === "error" && (
        <div className="shrink-0 mx-3 mt-2 rounded-xl bg-destructive/8 border border-destructive/20 p-3">
          <div className="flex items-center gap-3">
            <div className="flex items-center justify-center h-9 w-9 rounded-lg bg-destructive/15 shrink-0">
              <AlertCircle className="h-4 w-4 text-destructive" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-foreground">
                Falha na atualização
              </p>
              <p className="text-xs text-muted-foreground mt-0.5 truncate">
                {progress.error || "Erro desconhecido ao verificar atualizações"}
              </p>
            </div>
            <Button
              onClick={handleRetry}
              disabled={retrying}
              variant="ghost"
              size="sm"
              className="shrink-0 flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground px-3 py-1.5 rounded-lg hover:bg-muted/30 disabled:opacity-50"
            >
              {retrying ? <Spinner size={14} /> : <RefreshCw className="h-3.5 w-3.5" />}
              {retrying ? "Verificando..." : "Tentar novamente"}
            </Button>
          </div>
        </div>
      )}

      {/* Modal de Release Notes */}
      <ReleaseNotesDialog
        open={showReleaseNotes}
        onClose={() => setShowReleaseNotes(false)}
        version={version}
      />
    </>
  );
}

/**
 * Sub-componente para o estado "available" — download está iniciando.
 * Se ficar nesse estado por mais de 60s sem progredir para "downloading",
 * mostra botão de retry (#341 RC-4).
 */
function AvailableBanner({
  version,
  onShowReleaseNotes,
  onRetry,
  retrying,
}: Readonly<{
  version?: string;
  onShowReleaseNotes: () => void;
  onRetry: () => void;
  retrying: boolean;
}>) {
  const [stale, setStale] = useState(false);

  useEffect(() => {
    setStale(false);
    const timer = setTimeout(() => setStale(true), 60_000);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className="shrink-0 mx-3 mt-2 rounded-xl bg-gradient-to-r from-info/12 to-info/6 border border-info/20 p-3">
      <div className="flex items-center gap-3">
        <div className="flex items-center justify-center h-9 w-9 rounded-lg bg-info/15 shrink-0">
          {stale ? (
            <AlertCircle className="h-4 w-4 text-warning" />
          ) : (
            <Spinner size={16} className="text-info" />
          )}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-foreground">
            Nova versão disponível{version ? ` — v${version}` : ""}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {stale
              ? "O download pode ter travado"
              : "Iniciando download em segundo plano…"}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {stale && (
            <Button
              onClick={onRetry}
              disabled={retrying}
              variant="ghost"
              size="sm"
              className="flex items-center gap-1.5 text-xs font-medium text-warning hover:text-warning/80 px-3 py-1.5 rounded-lg hover:bg-warning/10 disabled:opacity-50"
            >
              {retrying ? (
                <Spinner size={14} className="text-warning" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              Tentar novamente
            </Button>
          )}
          <Button
            onClick={onShowReleaseNotes}
            variant="ghost"
            size="sm"
            className="text-xs font-medium text-info hover:text-info/80 px-3 py-1.5 rounded-lg hover:bg-info/10"
          >
            Ver novidades
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Sub-componente para o estado de download com progress bar */
function DownloadingBanner({
  progress,
  version,
}: Readonly<{
  progress: UpdateProgress;
  version?: string;
}>) {
  const percent = Math.round(progress.percent ?? 0);
  const kbps = progress.bytesPerSecond
    ? Math.round(progress.bytesPerSecond / 1024)
    : null;
  const transferred = progress.transferred
    ? formatBytes(progress.transferred)
    : null;
  const total = progress.total ? formatBytes(progress.total) : null;

  return (
    <div className="shrink-0 mx-3 mt-2 rounded-xl bg-gradient-to-r from-info/12 to-info/6 border border-info/20 p-3">
      <div className="flex items-center gap-3">
        <div className="flex items-center justify-center h-9 w-9 rounded-lg bg-info/15 shrink-0">
          <Spinner size={16} className="text-info" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between mb-1.5">
            <p className="text-sm font-medium text-foreground">
              Baixando{version ? ` v${version}` : " atualização"}…
            </p>
            <span className="text-xs text-muted-foreground tabular-nums">
              {percent}%
              {kbps ? ` · ${kbps} KB/s` : ""}
              {transferred && total ? ` · ${transferred} / ${total}` : ""}
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-info/15 overflow-hidden">
            <div
              className="h-full rounded-full bg-info transition-[width] duration-300"
              style={{ width: `${percent}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

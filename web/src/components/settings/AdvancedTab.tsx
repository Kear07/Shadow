"use client";

import { useState, useEffect, useCallback } from "react";
import { isElectron, useSettingsStore, type ElectronWindow } from "@/store/settingsStore";
import { useChatStore } from "@/store/chatStore";
import { useProviderStore } from "@/store/providerStore";
import { useFlagsStore } from "@/store/flagsStore";
import { FLAGS } from "@/lib/flag-keys";
import { formatBytes } from "@/lib/utils";
import {
  Badge,
  Button,
  ProgressBar,
  SectionHeader,
  SettingsPageLayout,
  SettingsRow,
  Spinner,
  StatusDot,
  Toggle,
} from "@/design-system";
import { ReleaseNotesDialog } from "@/components/chat/ReleaseNotesDialog";
import { ReleasesPanel } from "@/components/settings/ReleasesPanel";
import type { UpdateProgress } from "@shadow/shared";
import {
  AlertTriangle,
  ArrowRight,
  Bug,
  Download,
  FileText,
  FlaskConical,
  FolderOpen,
  Info,
  Package,
  RefreshCw,
  ScrollText,
  Shield,
  Sparkles,
  Trash2,
} from "lucide-react";

// ─── AdvancedTab (main) ──────────────────────────────────────────

/**
 * Tab Avançado — Provider, atualizações, manutenção.
 */
export function AdvancedTab() {
  const destroyProvider = useChatStore((s) => s.destroyProvider);
  const providerReady = useChatStore((s) => s.providerReady);
  const providerError = useChatStore((s) => s.providerError);
  const bridge = useProviderStore((s) => s.getBridge());
  const enableLogFile = useSettingsStore((s) => s.enableLogFile);
  const toggleLogFile = useSettingsStore((s) => s.toggleLogFile);
  const enableDebugPanel = useSettingsStore((s) => s.enableDebugPanel);
  const toggleDebugPanel = useSettingsStore((s) => s.toggleDebugPanel);
  const showLogFileToggle = useFlagsStore((s) => s.isEnabled(FLAGS.LOG_FILES_IN_SETTINGS.key));
  const showDebugPanelToggle = useFlagsStore((s) => s.isEnabled(FLAGS.DEBUG_PANEL_IN_SETTINGS.key));

  const baseUrl = process.env.NEXT_PUBLIC_GHOST_URL || "http://127.0.0.1:4080";
  const providerDisplayName = bridge?.displayName ?? "Backend";

  // Image cache state
  const [cacheSize, setCacheSize] = useState<{ files: number; bytes: number } | null>(null);
  const [clearing, setClearing] = useState(false);

  useEffect(() => {
    const api = typeof window !== "undefined" ? (window as ElectronWindow).electronAPI : null;
    const sizeFn = api?.getFileCacheSize;
    if (sizeFn) {
      void sizeFn().then(setCacheSize);
    }
  }, []);

  const handleClearFileCache = async () => {
    const api = typeof window !== "undefined" ? (window as ElectronWindow).electronAPI : null;
    const clearFn = api?.clearFileCache;
    if (!clearFn) return;
    setClearing(true);
    try {
      await clearFn();
      setCacheSize({ files: 0, bytes: 0 });
    } finally {
      setClearing(false);
    }
  };

  return (
    <SettingsPageLayout title="Avançado" subtitle="Provider, atualizações, diagnóstico e manutenção.">
      {/* Provider Info */}
      <div>
        <SectionHeader size="sm" className="px-3 mb-2">Provider</SectionHeader>
        <div className="mx-3 p-3 rounded-lg bg-muted/10 border border-border space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">{providerDisplayName}</span>
            <div className="flex items-center gap-1.5">
              <StatusDot color={providerReady ? "success" : "error"} size="sm" />
              <span className={providerReady ? "text-xs font-medium text-success" : "text-xs font-medium text-destructive"}>
                {providerReady ? "Conectado" : "Desconectado"}
              </span>
            </div>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">URL base</span>
            <span className="text-xs text-foreground font-mono">{baseUrl}</span>
          </div>
          {providerError && (
            <div className="flex items-start gap-1.5 text-xs text-destructive mt-1">
              <AlertTriangle className="h-3 w-3 mt-0.5 shrink-0" />
              <span>{providerError}</span>
            </div>
          )}
        </div>
      </div>

      {/* Atualizações — só no Electron */}
      {isElectron() && <UpdateSection />}

      {/* Diagnóstico — gated por feature flags do Houston */}
      {(showLogFileToggle || showDebugPanelToggle) && (
        <div>
          <SectionHeader size="sm" className="px-3 mb-2">Diagnóstico</SectionHeader>
          <div className="space-y-1.5 px-3">
            {isElectron() && showLogFileToggle && (
              <SettingsRow
                label="Salvar logs em arquivo"
                description="Salva logs do servidor em ~/.shadow/ghost-server.log. Útil para diagnosticar problemas."
                icon={ScrollText}
                checked={enableLogFile}
                onChange={toggleLogFile}
              />
            )}
            {showDebugPanelToggle && (
              <SettingsRow
                label="Painel de debug"
                description="Coleta eventos SSE e permite abrir o painel de debug via Cmd+D. Consome CPU adicional quando ativo."
                icon={Bug}
                checked={enableDebugPanel}
                onChange={toggleDebugPanel}
              />
            )}
          </div>
        </div>
      )}

      {/* Ações perigosas */}
      <div>
        <SectionHeader size="sm" className="px-3 mb-2">Manutenção</SectionHeader>
        <div className="space-y-1.5 px-3">
          {/* Limpar cache de arquivos */}
          {isElectron() && (
            <Button
              variant="ghost"
              onClick={handleClearFileCache}
              disabled={clearing || (cacheSize !== null && cacheSize.files === 0)}
              className="w-full justify-start gap-2 px-3 py-2 h-auto"
            >
              <FolderOpen className="h-4 w-4 text-muted-foreground shrink-0" />
              <div className="flex-1 text-left">
                <p className="text-xs text-foreground">
                  {clearing ? "Limpando..." : "Limpar cache de arquivos"}
                </p>
                <p className="text-xs text-muted-foreground font-normal">
                  {formatCacheSizeLabel(cacheSize)}
                </p>
              </div>
            </Button>
          )}

          <Button
            variant="ghost"
            onClick={() => {
              destroyProvider();
              setTimeout(() => {
                void useChatStore.getState().initializeProvider();
              }, 500);
            }}
            className="w-full justify-start gap-2 px-3 py-2 h-auto"
          >
            <RefreshCw className="h-4 w-4 text-warning shrink-0" />
            <div className="text-left">
              <p className="text-xs text-foreground">Reconectar provider</p>
              <p className="text-xs text-muted-foreground font-normal">Destroi e recria a conexão com o {providerDisplayName}</p>
            </div>
          </Button>

          <Button
            variant="ghost"
            onClick={() => {
              if (confirm("Tem certeza que deseja limpar todos os dados locais? Isso inclui configurações, memórias e personalidade.")) {
                localStorage.clear();
                window.location.reload();
              }
            }}
            className="w-full justify-start gap-2 px-3 py-2 h-auto hover:bg-destructive/10"
          >
            <Trash2 className="h-4 w-4 text-destructive shrink-0" />
            <div className="text-left">
              <p className="text-xs text-destructive">Limpar dados locais</p>
              <p className="text-xs text-muted-foreground font-normal">Remove todas as configurações salvas no navegador</p>
            </div>
          </Button>
        </div>
      </div>

      {/* Info — versão dinâmica */}
      <AppVersionFooter />
    </SettingsPageLayout>
  );
}

// ─── Update helpers ──────────────────────────────────────────────────────

/** Format the file cache size label */
function formatCacheSizeLabel(cacheSize: { files: number; bytes: number } | null): string {
  if (!cacheSize) return "Calculando...";
  if (cacheSize.files === 0) return "Nenhum arquivo em cache";
  return `${cacheSize.files} arquivo${cacheSize.files > 1 ? "s" : ""} — ${formatBytes(cacheSize.bytes)}`;
}

function resolveStatusColor(isDownloaded: boolean, isError: boolean, isAvailable: boolean): string {
  if (isDownloaded) return "text-success";
  if (isError) return "text-destructive";
  if (isAvailable) return "text-info";
  return "text-muted-foreground";
}

function resolveStatusText(
  checking: boolean,
  progress: UpdateProgress,
  isDownloaded: boolean,
  isAvailable: boolean,
  isError: boolean,
  version: string | undefined,
): string {
  if (progress.status === "disabled") return "Auto-update desabilitado";
  if (checking || progress.status === "checking") return "Verificando…";
  if (isDownloaded) {
    const versionLabel = version ? `v${version}` : "Atualização";
    return `${versionLabel} pronta para instalar`;
  }
  if (isAvailable) {
    if (progress.status === "downloading") {
      const versionSuffix = version ? ` v${version}` : "";
      return `Baixando${versionSuffix}… ${Math.round(progress.percent ?? 0)}%`;
    }
    const versionLabel = version ? `v${version}` : "Atualização";
    return `${versionLabel} disponível`;
  }
  if (isError) return progress.error || "Falha na verificação";
  return "Você está atualizado";
}

// ─── Seção de Atualizações ────────────────────────────────────────────────

function UpdateSection() {
  const [progress, setProgress] = useState<UpdateProgress>({ status: "idle" });
  const [checking, setChecking] = useState(false);
  const [showReleaseNotes, setShowReleaseNotes] = useState(false);
  const [showReleases, setShowReleases] = useState(false);
  const [appVersion, setAppVersion] = useState<string>("dev");
  const alphaChannel = useSettingsStore((s) => s.alphaChannel);
  const toggleAlphaChannel = useSettingsStore((s) => s.toggleAlphaChannel);

  const api = typeof window !== "undefined"
    ? (window as ElectronWindow).electronAPI
    : null;

  useEffect(() => {
    api?.getAppVersion?.().then(setAppVersion).catch(() => {});
  }, [api]);

  useEffect(() => {
    if (!api) return;

    api.getUpdateStatus?.().then((p) => {
      if (p) setProgress(p as UpdateProgress);
    }).catch(() => {});

    const cleanup = api.onUpdateStatus?.((p) => {
      if (p) {
        setProgress(p as UpdateProgress);
        setChecking(false);
      }
    });

    return () => { cleanup?.(); };
  }, [api]);

  const handleCheckForUpdate = useCallback(async () => {
    if (!api?.checkForUpdate) return;
    setChecking(true);
    setProgress({ status: "checking" });
    try {
      await api.checkForUpdate();
    } catch {
      setProgress({ status: "error", error: "Falha na verificação de update" });
      setChecking(false);
      return;
    }
    setTimeout(() => {
      setChecking(false);
      setProgress((prev) => prev.status === "checking" ? { status: "idle" } : prev);
    }, 10000);
  }, [api]);

  const handleInstall = useCallback(() => {
    api?.installUpdate?.()?.catch(() => {});
  }, [api]);

  const version = progress.updateInfo?.version;
  const isIdle = progress.status === "idle" || progress.status === "not-available";
  const isAvailable = progress.status === "available" || progress.status === "downloading";
  const isDownloaded = progress.status === "downloaded";
  const isError = progress.status === "error";
  const isAlphaVersion = appVersion.includes("-alpha");

  const statusColor = resolveStatusColor(isDownloaded, isError, isAvailable);
  const statusText = resolveStatusText(checking, progress, isDownloaded, isAvailable, isError, version);

  return (
    <>
      <div>
        <SectionHeader size="sm" className="px-3 mb-2">Atualizações</SectionHeader>
        <div className="mx-3 p-3 rounded-lg bg-muted/10 border border-border space-y-3">
          {/* Canal badge + versão instalada */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              {isAlphaVersion || alphaChannel ? (
                <Badge variant="warning" className="text-xs gap-1">
                  <FlaskConical className="h-3 w-3" />
                  Alpha
                </Badge>
              ) : (
                <Badge variant="success" className="text-xs gap-1">
                  <Shield className="h-3 w-3" />
                  Stable
                </Badge>
              )}
              <span className="text-xs text-muted-foreground font-mono">v{appVersion}</span>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShowReleases(true)}
              className="gap-1 text-xs"
            >
              <Package className="h-3 w-3" />
              Ver versões
            </Button>
          </div>

          {/* Status atual */}
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">Status</span>
            <div className="flex items-center gap-1.5">
              {(checking || progress.status === "checking") && (
                <Spinner size={12} className="text-info" />
              )}
              <span className={`text-xs font-medium ${statusColor}`}>
                {statusText}
              </span>
            </div>
          </div>

          {/* Progress bar (downloading) */}
          {progress.status === "downloading" && (
            <ProgressBar
              progress={Math.round(progress.percent ?? 0)}
              variant="info"
              size="sm"
            />
          )}

          {/* Botões de ação */}
          <div className="flex items-center gap-2">
            {(isIdle || isError) && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleCheckForUpdate}
                disabled={checking || progress.status === "disabled"}
                className="gap-1.5"
              >
                {checking ? (
                  <Spinner size={14} />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                Verificar atualizações
              </Button>
            )}

            {isDownloaded && (
              <Button
                size="sm"
                onClick={handleInstall}
                className="gap-1.5 bg-success text-success-foreground hover:bg-success/90 shadow-sm"
              >
                <Sparkles className="h-3.5 w-3.5" />
                Reiniciar e atualizar
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            )}

            {(isAvailable || isDownloaded) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setShowReleaseNotes(true)}
                className="gap-1.5"
              >
                <FileText className="h-3.5 w-3.5" />
                Ver novidades
              </Button>
            )}
          </div>

          {/* Canal alpha */}
          <SettingsRow
            label="Canal alpha"
            description="Receber versões de teste antes do lançamento"
            icon={FlaskConical}
            checked={alphaChannel}
            onChange={toggleAlphaChannel}
            className="pt-2 border-t border-border/30"
          />
        </div>
      </div>

      <ReleaseNotesDialog
        open={showReleaseNotes}
        onClose={() => setShowReleaseNotes(false)}
        version={version}
      />

      <ReleasesPanel
        open={showReleases}
        onClose={() => setShowReleases(false)}
        currentVersion={appVersion}
        isAlphaChannel={alphaChannel || isAlphaVersion}
      />
    </>
  );
}

// ─── Footer com versão dinâmica ───────────────────────────────────────────

function AppVersionFooter() {
  const version = process.env.NEXT_PUBLIC_APP_VERSION || "dev";

  return (
    <div className="px-3 pt-2 border-t border-border/50">
      <div className="flex items-start gap-2 text-xs text-muted-foreground">
        <Info className="h-3 w-3 mt-0.5 shrink-0" />
        <p>
          Shadow v{version}
        </p>
      </div>
    </div>
  );
}

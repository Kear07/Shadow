"use client";

/**
 * RequirementsTab — Seção de configurações que lista dependências do sistema.
 *
 * Reutiliza a mesma API do BootstrapWizard (GET /setup/dependencies,
 * POST /setup/dependencies/install com SSE) mas numa apresentação
 * compacta que se integra ao layout de Settings.
 *
 * - Deps instaladas: ícone verde + versão
 * - Deps faltando: botão "Instalar" individual
 * - Terminal output expansível durante instalação
 */

import { useEffect, useState, useCallback, useRef } from "react";
import { cn } from "@/lib/utils";
import {
  Check,
  X,
  AlertCircle,
  Download,
  RefreshCw,
  ChevronRight,
} from "lucide-react";
import {
  Badge,
  Button,
  ErrorBanner,
  IconButton,
  SettingsPageLayout,
  Spinner,
  StatusCircle,
} from "@/design-system";

// ─── Tipos ───────────────────────────────────────────────────────────

interface Dependency {
  id: string;
  name: string;
  description: string;
  installed: boolean;
  version?: string;
  required: boolean;
  installable: boolean;
  manualHint?: string;
}

interface DepsResponse {
  dependencies: Dependency[];
  allMet: boolean;
  platform: string;
}

type InstallStatus = "idle" | "installing" | "done" | "error";

interface InstallState {
  status: InstallStatus;
  output: string[];
  error?: string;
}

// ─── Constantes ──────────────────────────────────────────────────────

const GHOST_URL = process.env.NEXT_PUBLIC_GHOST_URL || "http://127.0.0.1:4080";

// ─── SSE install event handler ──────────────────────────────────────

function handleSSEInstallLine(
  depId: string,
  currentEvent: string,
  dataStr: string,
  setInstallStates: React.Dispatch<React.SetStateAction<Record<string, InstallState>>>,
  terminalRefs: React.RefObject<Record<string, HTMLDivElement | null>>,
): void {
  try {
    const data = JSON.parse(dataStr);
    if (currentEvent === "output") {
      setInstallStates((prev) => ({
        ...prev,
        [depId]: {
          ...prev[depId],
          output: [...(prev[depId]?.output || []), data.text],
        },
      }));
      setTimeout(() => {
        const el = terminalRefs.current[depId];
        el?.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
      }, 50);
    } else if (currentEvent === "status") {
      if (data.status === "done") {
        setInstallStates((prev) => ({
          ...prev,
          [depId]: { ...prev[depId], status: "done" },
        }));
      } else if (data.status === "error") {
        setInstallStates((prev) => ({
          ...prev,
          [depId]: { ...prev[depId], status: "error", error: data.message },
        }));
      }
    }
  } catch {
    // Ignore malformed JSON
  }
}

// ─── Componente principal ─────────────────────────────────────────────

/** Status icon for a dependency row */
function DepStatusIcon({ installed, installing, error }: Readonly<{ installed: boolean; installing: boolean; error: boolean }>) {
  if (installed) {
    return <StatusCircle variant="success"><Check className="h-3.5 w-3.5" /></StatusCircle>;
  }
  if (installing) {
    return <div className="w-6 h-6 flex items-center justify-center"><Spinner size={14} className="text-primary" /></div>;
  }
  if (error) {
    return <StatusCircle variant="destructive"><X className="h-3 w-3" /></StatusCircle>;
  }
  return <StatusCircle variant="warning"><Download className="h-3 w-3" /></StatusCircle>;
}

/** Action button for a dependency row */
function DepActionButton({ installing, error, isAnyInstalling, onInstall, installable, manualHint }: Readonly<{
  installing: boolean; error: boolean; isAnyInstalling: boolean; onInstall: () => void;
  installable: boolean; manualHint?: string;
}>) {
  if (!installable) {
    return (
      <span className="text-xs text-muted-foreground">
        {manualHint ?? "Instalação manual necessária"}
      </span>
    );
  }
  if (installing) {
    return <span className="text-xs text-primary font-medium">Instalando...</span>;
  }
  if (error) {
    return (
      <Button size="sm" variant="ghost" onClick={onInstall} className="text-destructive hover:text-destructive">
        Tentar novamente
      </Button>
    );
  }
  return (
    <Button size="sm" onClick={onInstall} disabled={isAnyInstalling}>
      Instalar
    </Button>
  );
}

/** CSS class for terminal output lines */
function terminalLineClass(line: string): string {
  if (line.startsWith("$")) return "text-terminal-command";
  if (line.startsWith("✓")) return "text-terminal-success";
  return "text-terminal-text";
}

export function RequirementsTab() {
  const [deps, setDeps] = useState<Dependency[]>([]);
  const [allMet, setAllMet] = useState(false);
  const [platform, setPlatform] = useState("");
  const [loading, setLoading] = useState(true);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [installStates, setInstallStates] = useState<Record<string, InstallState>>({});
  const [expandedDep, setExpandedDep] = useState<string | null>(null);
  const terminalRefs = useRef<Record<string, HTMLDivElement | null>>({});

  // ─── Carregar dependências ──────────────────────────────────────────

  const fetchDeps = useCallback(async () => {
    setLoading(true);
    setErrorText(null);
    try {
      const res = await fetch(`${GHOST_URL}/setup/dependencies`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: DepsResponse = await res.json();
      setDeps(data.dependencies);
      setAllMet(data.allMet);
      setPlatform(data.platform);
    } catch (e) {
      setErrorText(`Falha ao verificar dependências: ${(e as Error).message}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchDeps();
  }, [fetchDeps]);

  // ─── Instalar dependência (SSE) ────────────────────────────────────

  const installDep = useCallback(
    async (depId: string) => {
      setExpandedDep(depId);
      setInstallStates((prev) => ({
        ...prev,
        [depId]: { status: "installing", output: [] },
      }));

      try {
        const res = await fetch(`${GHOST_URL}/setup/dependencies/install`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: depId }),
        });

        if (!res.ok) {
          const err = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
          throw new Error(err.error || `HTTP ${res.status}`);
        }

        const reader = res.body?.getReader();
        if (!reader) throw new Error("No response body");

        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";

          let currentEvent = "";
          for (const line of lines) {
            if (line.startsWith("event: ")) {
              currentEvent = line.slice(7);
            } else if (line.startsWith("data: ")) {
              handleSSEInstallLine(depId, currentEvent, line.slice(6), setInstallStates, terminalRefs);
            }
          }
        }

        // Re-check deps after install
        await fetchDeps();
      } catch (e) {
        setInstallStates((prev) => ({
          ...prev,
          [depId]: {
            status: "error",
            output: prev[depId]?.output || [],
            error: (e as Error).message,
          },
        }));
      }
    },
    [fetchDeps],
  );

  // ─── Helpers ────────────────────────────────────────────────────────

  const missingCount = deps.filter((d) => !d.installed).length;
  const installableCount = deps.filter((d) => !d.installed && d.installable).length;
  const installedCount = deps.filter((d) => d.installed).length;
  const isAnyInstalling = Object.values(installStates).some((s) => s.status === "installing");

  const platformLabelMap: Record<string, string> = { darwin: "macOS", linux: "Linux", windows: "Windows" };
  const platformLabel = platformLabelMap[platform] ?? platform;

  // ─── Render ────────────────────────────────────────────────────────

  return (
    <SettingsPageLayout
      maxWidth="2xl"
      title="Requisitos do Sistema"
      subtitle={
        <>
          Ferramentas necessárias para o Shadow funcionar corretamente
          {platformLabel && <span className="ml-1">· {platformLabel}</span>}
        </>
      }
      loading={loading}
      loadingText="Verificando dependências..."
      error={errorText}
      onDismissError={() => setErrorText(null)}
    >
      {/* Status badge */}
      {!loading && !errorText && (
        <div
          className={cn(
            "flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium",
            allMet
              ? "bg-success/10 text-success border border-success/20"
              : "bg-warning/10 text-warning border border-warning/20",
          )}
        >
          {allMet ? (
            <>
              <Check className="h-3.5 w-3.5" />
              Todos os requisitos atendidos · {installedCount} de {deps.length}
            </>
          ) : (
            <>
              <AlertCircle className="h-3.5 w-3.5" />
              {missingCount} {missingCount === 1 ? "requisito pendente" : "requisitos pendentes"} · {installedCount} de{" "}
              {deps.length} instalados
            </>
          )}
        </div>
      )}

      {/* Error retry */}
      {errorText && (
        <Button
          size="sm"
          onClick={fetchDeps}
        >
          <RefreshCw className="h-3 w-3 mr-1.5" />
          Tentar novamente
        </Button>
      )}

      {/* Dependencies list */}
      {!loading && !errorText && (
        <div className="space-y-1.5">
          {deps.map((dep) => {
            const installState = installStates[dep.id];
            const isInstalling = installState?.status === "installing";
            const installError = installState?.status === "error";
            const hasOutput = (installState?.output?.length ?? 0) > 0;
            const isExpanded = expandedDep === dep.id && hasOutput;

            return (
              <div key={dep.id} className="rounded-lg border border-border overflow-hidden">
                {/* Dep row */}
                <div className="flex items-center gap-3 px-3 py-2.5">
                  {/* Status icon */}
                  <div className="shrink-0">
                    <DepStatusIcon installed={dep.installed} installing={isInstalling} error={installError} />
                  </div>

                  {/* Info */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-foreground">{dep.name}</span>
                      {dep.installed && dep.version && (
                        <Badge variant="muted" className="text-xs font-mono px-1.5 py-0">
                          v{dep.version}
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground truncate">{dep.description}</p>
                  </div>

                  {/* Action / Status */}
                  <div className="shrink-0 flex items-center gap-1.5">
                    {/* Expand toggle (if has output) */}
                    {hasOutput && !isInstalling && (
                      <IconButton
                        size="sm"
                        variant="ghost"
                        onClick={() => setExpandedDep(isExpanded ? null : dep.id)}
                        title={isExpanded ? "Recolher log" : "Expandir log"}
                      >
                        <ChevronRight
                          className={cn(
                            "h-3 w-3 transition-transform duration-fast",
                            isExpanded && "rotate-90",
                          )}
                        />
                      </IconButton>
                    )}

                    {dep.installed ? (
                      <span className="text-xs text-success font-medium">OK</span>
                    ) : (
                      <DepActionButton
                        installing={isInstalling}
                        error={installError}
                        isAnyInstalling={isAnyInstalling}
                        onInstall={() => installDep(dep.id)}
                        installable={dep.installable}
                        manualHint={dep.manualHint}
                      />
                    )}
                  </div>
                </div>

                {/* Terminal output (expanded) */}
                {isExpanded && (
                  <div
                    ref={(el) => {
                      terminalRefs.current[dep.id] = el;
                    }}
                    className="bg-terminal-bg border-t border-border max-h-[180px] overflow-y-auto p-3 font-mono text-xs leading-relaxed"
                  >
                    {installState.output.map((line, i) => (
                      <div
                        key={`terminal-line-${i}`}
                        className={terminalLineClass(line)}
                      >
                        {line}
                      </div>
                    ))}
                    {installError && installState.error && (
                      <div className="text-terminal-error mt-1">✗ {installState.error}</div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Install all button (when there are missing deps) */}
      {!loading && !errorText && installableCount > 0 && (
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            onClick={async () => {
              const missing = deps.filter((d) => !d.installed && d.installable);
              for (const dep of missing) {
                await installDep(dep.id);
              }
            }}
            disabled={isAnyInstalling}
          >
            <Download className="h-3 w-3 mr-1.5" />
            Instalar tudo ({installableCount})
          </Button>

          <Button
            size="sm"
            variant="outline"
            onClick={fetchDeps}
            disabled={isAnyInstalling}
          >
            <RefreshCw className="h-3 w-3 mr-1.5" />
            Reverificar
          </Button>
        </div>
      )}

      {/* Re-check button when all met */}
      {!loading && !errorText && allMet && installableCount === 0 && (
        <Button
          size="sm"
          variant="outline"
          onClick={fetchDeps}
        >
          <RefreshCw className="h-3 w-3 mr-1.5" />
          Reverificar
        </Button>
      )}
    </SettingsPageLayout>
  );
}

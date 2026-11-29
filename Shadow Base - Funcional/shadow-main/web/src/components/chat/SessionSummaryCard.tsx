"use client";

import { useChatStore } from "@/store/chatStore";
import { cn } from "@/lib/utils";
import { IconButton } from "@/design-system";
import { BarChart3, FileCode, Clock, Zap, X } from "lucide-react";

/**
 * SessionSummaryCard — summary card displayed at the end of an SDK session.
 *
 * Shows per-model metrics (requests, tokens, cost), code changes
 * (files modified, lines added/removed) and total API duration.
 * Appears when the SDK emits session.shutdown, dismissible via close button.
 */
export function SessionSummaryCard() {
  const sessionSummary = useChatStore((s) => s.sessionSummary);
  const setSessionSummary = useChatStore((s) => s.setSessionSummary);

  if (!sessionSummary) return null;

  const { models, codeChanges, totalAPIDurationMs, totalPremiumRequests } = sessionSummary;

  const modelEntries = Object.entries(models);

  const formatDuration = (ms: number) => {
    if (ms < 1000) return `${Math.round(ms)}ms`;
    const secs = ms / 1000;
    if (secs < 60) return `${secs.toFixed(1)}s`;
    const mins = Math.floor(secs / 60);
    const remSecs = Math.round(secs % 60);
    return `${mins}m ${remSecs}s`;
  };

  const formatTokens = (n: number) => {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
    return String(n);
  };

  const totalInput = modelEntries.reduce((sum, [, m]) => sum + m.inputTokens, 0);
  const totalOutput = modelEntries.reduce((sum, [, m]) => sum + m.outputTokens, 0);
  const totalRequests = modelEntries.reduce((sum, [, m]) => sum + m.requests, 0);
  const totalCost = modelEntries.reduce((sum, [, m]) => sum + m.cost, 0);

  return (
    <div
      className={cn(
        "mx-auto w-full max-w-[640px] my-3",
        "rounded-lg border border-border",
        "bg-surface-subtle/50",
        "p-3 space-y-3",
        "animate-in fade-in-0 slide-in-from-bottom-2 duration-300",
      )}
    >
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <BarChart3 className="h-3.5 w-3.5 text-primary" />
          <span className="text-xs font-semibold text-foreground">
            Resumo da sessão
          </span>
        </div>
        <IconButton
          size="xs"
          variant="ghost"
          onClick={() => setSessionSummary(null)}
          aria-label="Fechar resumo"
        >
          <X className="h-3 w-3" />
        </IconButton>
      </div>

      {/* Métricas gerais */}
      <div className="grid grid-cols-3 gap-2">
        <MetricBox
          icon={<Zap className="h-3 w-3" />}
          label="Requests"
          value={String(totalRequests)}
          sub={totalPremiumRequests > 0 ? `${totalPremiumRequests} premium` : undefined}
        />
        <MetricBox
          icon={<BarChart3 className="h-3 w-3" />}
          label="Tokens"
          value={formatTokens(totalInput + totalOutput)}
          sub={`${formatTokens(totalInput)} in · ${formatTokens(totalOutput)} out`}
        />
        <MetricBox
          icon={<Clock className="h-3 w-3" />}
          label="Tempo API"
          value={formatDuration(totalAPIDurationMs)}
          sub={totalCost > 0 ? `custo: ${totalCost.toFixed(3)}` : undefined}
        />
      </div>

      {/* Per-model breakdown */}
      {modelEntries.length > 1 && (
        <div className="space-y-1">
          <span className="text-xs text-muted-foreground font-medium">
            Por modelo
          </span>
          <div className="space-y-1">
            {modelEntries.map(([model, m]) => (
              <div
                key={model}
                className="flex items-center justify-between text-xs text-muted-foreground bg-background/50 rounded px-2 py-1"
              >
                <span className="truncate max-w-[200px] font-mono text-foreground/80">
                  {model}
                </span>
                <span className="tabular-nums shrink-0 ml-2">
                  {m.requests}req · {formatTokens(m.inputTokens + m.outputTokens)} tokens
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Code changes */}
      {codeChanges && (codeChanges.linesAdded > 0 || codeChanges.linesRemoved > 0) && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <FileCode className="h-3 w-3 shrink-0" />
          <span>
            {codeChanges.filesModified?.length ?? 0} arquivo{(codeChanges.filesModified?.length ?? 0) !== 1 ? "s" : ""}
          </span>
          {codeChanges.linesAdded > 0 && (
            <span className="text-success font-medium tabular-nums">
              +{codeChanges.linesAdded}
            </span>
          )}
          {codeChanges.linesRemoved > 0 && (
            <span className="text-destructive font-medium tabular-nums">
              -{codeChanges.linesRemoved}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function MetricBox({
  icon,
  label,
  value,
  sub,
}: Readonly<{
  icon: React.ReactNode;
  label: string;
  value: string;
  sub?: string;
}>) {
  return (
    <div className="flex flex-col gap-0.5 bg-background/50 rounded-md px-2 py-1.5">
      <div className="flex items-center gap-1 text-muted-foreground">
        {icon}
        <span className="text-xs uppercase tracking-wider">{label}</span>{/* ds-guardrail-ignore — stat label, not section header */}
      </div>
      <span className="text-sm font-bold tabular-nums text-foreground">{value}</span>
      {sub && (
        <span className="text-xs text-muted-foreground tabular-nums">{sub}</span>
      )}
    </div>
  );
}

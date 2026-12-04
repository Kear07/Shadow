"use client";

import React, { memo, useMemo } from "react";
import { cn } from "@/lib/utils";
import { FolderOpen, GitBranch, GitFork, Cpu, Clock, Coins, Zap, Activity } from "lucide-react";
import { useSettingsStore } from "@/store/settingsStore";
import { formatTokenCount, formatTokenCountExact } from "@/lib/format-tokens";

interface MessageMetadataProps {
  messageId?: string;
  metadata: {
    modelId?: string;
    providerId?: string;
    durationMs?: number;
    ttftMs?: number;
    interTokenLatencyMs?: number;
    workingDirectory?: string;
    tokens?: {
      input: number;
      output: number;
      reasoning: number;
      total: number;
      cache?: { read: number; write: number };
    };
    cost?: number;
  };
}

/** Nome curto do modelo: "anthropic/claude-sonnet-4-20250514" → "claude-sonnet-4" */
function shortModelName(modelId: string): string {
  const name = modelId.includes("/") ? modelId.split("/").pop()! : modelId;
  return name.replace(/-\d{8}$/, "");
}

/** Formata duração: 1234 → "1.2s", 234 → "234ms" */
function formatDuration(ms: number): string {
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
  return `${ms}ms`;
}

/** Formata custo: 0.0123 → "$0.012", 0 → null */
function formatCost(cost: number): string | null {
  if (!cost || cost <= 0) return null;
  if (cost < 0.001) return `$${cost.toFixed(4)}`;
  if (cost < 0.01) return `$${cost.toFixed(3)}`;
  return `$${cost.toFixed(2)}`;
}

/** Formata multiplicador de billing: 30 → "30x", 1.5 → "1.5x" */
function formatMultiplier(cost: number): string | null {
  if (!cost || cost <= 0) return null;
  if (cost === Math.floor(cost)) return `${cost}x`;
  return `${cost.toFixed(1)}x`;
}

/** Detecta worktree pelo path (suporta separadores Unix e Windows) */
function isWorktreePath(dir: string): boolean {
  return /-worktrees[\\/]/.test(dir) || /[\\/]worktrees[\\/]/.test(dir);
}

/** Último segmento do path */
function shortDir(dir: string): string {
  return dir.split(/[\\/]/).pop() || dir;
}

/** Extrai nome da branch do path de worktree */
function worktreeHint(dir: string): string | null {
  const match = /-worktrees[\\/]([^\\/]+)/.exec(dir);
  return match ? match[1] : null;
}

const itemClass = "flex items-center gap-0.5 shrink-0";
const separatorClass = "text-muted-foreground/20";

/** Modelo sem custo por token: ":free" no id ou provider OpenRouter Free */
function isFreeModel(modelId?: string, providerId?: string): boolean {
  if (providerId === "openrouter_free") return true;
  return !!modelId && modelId.endsWith(":free");
}

/** Build a cost/multiplier metadata item based on provider type */
function buildCostItem(cost: number, providerId?: string): React.JSX.Element | null {
  if (providerId === "copilot-sdk") {
    const formatted = formatMultiplier(cost);
    if (!formatted) return null;
    return (
      <span key="cost" className={itemClass} title={`Multiplicador de billing: ${formatted} premium requests`}>
        <Coins className="h-2.5 w-2.5" />
        {formatted}
      </span>
    );
  }

  const formatted = formatCost(cost);
  if (!formatted) return null;
  return (
    <span key="cost" className={itemClass} title={`Custo estimado: ${formatted}`}>
      <Coins className="h-2.5 w-2.5" />
      {formatted}
    </span>
  );
}

/** Item de modelo gratuito — "grátis" em vez de zero sem explicação */
function buildFreeItem(): React.JSX.Element {
  return (
    <span key="free" className={itemClass} title="Modelo gratuito: sem custo por token">
      <Coins className="h-2.5 w-2.5" />
      grátis
    </span>
  );
}

/** Build token metadata item — rótulos em português, com o total da mensagem */
function buildTokenItem(
  tokens: NonNullable<MessageMetadataProps["metadata"]["tokens"]>,
): React.JSX.Element {
  const total = tokens.total || tokens.input + tokens.output;
  const detail = [
    `Entrada: ${formatTokenCountExact(tokens.input)} tokens`,
    `Saída: ${formatTokenCountExact(tokens.output)} tokens`,
    tokens.reasoning ? `Raciocínio: ${formatTokenCountExact(tokens.reasoning)} tokens` : "",
    tokens.cache?.read ? `Leitura de cache: ${formatTokenCountExact(tokens.cache.read)} tokens` : "",
    tokens.cache?.write ? `Escrita de cache: ${formatTokenCountExact(tokens.cache.write)} tokens` : "",
    `Total: ${formatTokenCountExact(total)} tokens`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <span key="tokens" className={itemClass} title={detail}>
      <span className="tabular-nums">{formatTokenCount(tokens.input)} de entrada</span>
      <span className={separatorClass}>·</span>
      <span className="tabular-nums">{formatTokenCount(tokens.output)} de saída</span>
      <span className={separatorClass}>·</span>
      <span className="tabular-nums">total {formatTokenCount(total)}</span>
    </span>
  );
}

/** Build working directory metadata item */
function buildDirectoryItem(dir: string): React.JSX.Element {
  const isWt = isWorktreePath(dir);
  const hint = isWt ? worktreeHint(dir) : null;

  return (
    <span key="dir" className={cn(itemClass, isWt && "text-warning/60")} title={dir}>
      <FolderOpen className="h-2.5 w-2.5" />
      {shortDir(dir)}
      {isWt ? (
        <span className="flex items-center gap-0.5 text-warning/60">
          <GitFork className="h-2.5 w-2.5" />
          {hint && <span>{hint}</span>}
        </span>
      ) : (
        <GitBranch className="h-2.5 w-2.5 text-muted-foreground/40" />
      )}
    </span>
  );
}

/**
 * MessageMetadata — displays model, tokens, duration, cost, and working directory.
 * Visibility is controlled by the global `showMetadata` setting.
 * Renders inline below the assistant bubble when enabled.
 */
export const MessageMetadata = memo(function MessageMetadata({
  messageId,
  metadata,
}: MessageMetadataProps) {
  const showMetadata = useSettingsStore((s) => s.showMetadata);

  const items = useMemo(() => {
    const parts: React.ReactNode[] = [];

    // Modelo
    if (metadata.modelId) {
      parts.push(
        <span key="model" className={itemClass} title={metadata.modelId}>
          <Cpu className="h-2.5 w-2.5" />
          {shortModelName(metadata.modelId)}
        </span>,
      );
    }

    // Tokens (entrada, saída, raciocínio, cache) + total da mensagem
    if (metadata.tokens?.total) {
      parts.push(buildTokenItem(metadata.tokens));
    }

    // Duração
    if (metadata.durationMs) {
      parts.push(
        <span key="duration" className={itemClass} title={`${metadata.durationMs.toLocaleString()}ms`}>
          <Clock className="h-2.5 w-2.5" />
          {formatDuration(metadata.durationMs)}
        </span>,
      );
    }

    // TTFT (time to first token) — from SDK, excludes pipeline overhead
    if (metadata.ttftMs) {
      parts.push(
        <span key="ttft" className={itemClass} title={`TTFT: ${metadata.ttftMs.toFixed(0)}ms (tempo até primeiro token)`}>
          <Zap className="h-2.5 w-2.5 text-warning/60" />
          {formatDuration(metadata.ttftMs)}
        </span>,
      );
    }

    // Inter-token latency — streaming fluency
    if (metadata.interTokenLatencyMs) {
      parts.push(
        <span key="itl" className={itemClass} title={`Latência entre tokens: ${metadata.interTokenLatencyMs.toFixed(1)}ms/tok`}>
          <Activity className="h-2.5 w-2.5" />
          {metadata.interTokenLatencyMs.toFixed(0)}ms/tok
        </span>,
      );
    }

    // Custo / multiplicador de billing — ou "grátis" quando o modelo não cobra
    if (metadata.cost) {
      const costItem = buildCostItem(metadata.cost, metadata.providerId);
      if (costItem) parts.push(costItem);
    } else if (isFreeModel(metadata.modelId, metadata.providerId)) {
      parts.push(buildFreeItem());
    }

    // Diretório de trabalho
    if (metadata.workingDirectory) {
      parts.push(buildDirectoryItem(metadata.workingDirectory));
    }

    return parts;
  }, [metadata]);

  if (items.length === 0 || !showMetadata) return null;

  return (
    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground/40 select-none">
      {items.map((item, i) => (
        <span key={`meta-${i}`} className="flex items-center gap-1.5">
          {i > 0 && <span className={separatorClass}>·</span>}
          {item}
        </span>
      ))}
    </div>
  );
});

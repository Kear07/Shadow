"use client";

import { useMemo, memo } from "react";
import { cn } from "@/lib/utils";
import type { ToolStep } from "@shadow/shared";
import { getToolSource } from "../utils";
import type { ToolSource } from "../utils";
import { SourceChip } from "./SourceChip";
import { getShortLabel, getStepDescription } from "./helpers";
import {
  CheckCircle2,
  XCircle,
  CircleDot,
  Wrench,
  ChevronsUpDown,
  Square,
} from "lucide-react";
import { IconButton, Pressable } from "@/design-system";

/**
 * Pills compactos inline — ficam na linha do avatar.
 * Mostra um resumo com o número de ferramentas, a ferramenta ativa
 * com sua descrição, e um botão para expandir.
 */
export const ToolPills = memo(function ToolPills({
  steps,
  isExpanded,
  onToggle,
  onAbort,
}: {
  steps: ToolStep[];
  isExpanded: boolean;
  onToggle: () => void;
  /** Callback para abortar a execução — exibe botão de parar ao lado do spinner */
  onAbort?: () => void;
}) {
  const { completedCount, errorCount, runningCount, activeStep } = useMemo(() => {
    let completed = 0;
    let error = 0;
    let running = 0;
    let active: ToolStep | null = null;
    for (const s of steps) {
      if (s.status === "completed") completed++;
      else if (s.status === "error") error++;
      else if (s.status === "running") {
        running++;
        active = s; // Pega o último running
      }
    }
    return { completedCount: completed, errorCount: error, runningCount: running, activeStep: active };
  }, [steps]);

  // Descrição do step ativo para exibir no pill
  const activeDescription = useMemo(() => {
    if (!activeStep) return null;
    return getStepDescription(activeStep);
  }, [activeStep]);

  // Label do step ativo (nome da ferramenta)
  const activeLabel = activeStep ? getShortLabel(activeStep) : null;

  // Fontes únicas de ferramentas para exibir chips (ignora built-in retornados como null)
  const uniqueSources = useMemo(() => {
    const seen = new Map<string, ToolSource>();
    for (const s of steps) {
      const src = getToolSource(s.toolName, s.metadata);
      if (src && !seen.has(src.label)) seen.set(src.label, src);
    }
    return Array.from(seen.values());
  }, [steps]);

  return (
    <Pressable
      data-testid="tool-pills"
      onClick={onToggle}
      className={cn(
        "flex items-center gap-1.5 text-xs text-muted-foreground/60 min-w-0 cursor-pointer",
        "hover:text-muted-foreground transition-colors py-0.5",
      )}
    >
      {/* Ícone expandir/colapsar */}
      <ChevronsUpDown className="h-2.5 w-2.5 shrink-0 text-muted-foreground/60" />

      <Wrench className="h-2.5 w-2.5 shrink-0" />

      {/* Contagem + ferramenta ativa com descrição */}
      <span className="font-mono truncate min-w-0 transition-opacity duration-150">
        {runningCount > 0 && (activeDescription || activeLabel) ? (
          <>
            <span className="text-muted-foreground/80">{activeDescription || activeLabel}</span>
            <span className="text-muted-foreground/40">
              {" "}({completedCount + errorCount}/{steps.length})
            </span>
          </>
        ) : (
          `${steps.length} ações realizadas`
        )}
      </span>

      {/* Source chips */}
      {uniqueSources.length > 0 && uniqueSources.map((src) => (
        <SourceChip key={src.label} source={src} />
      ))}

      {completedCount > 0 && runningCount === 0 && (
        <span className="flex items-center gap-0.5 shrink-0 tool-status-enter">
          <CheckCircle2 className="h-2.5 w-2.5 text-success" />
        </span>
      )}
      {errorCount > 0 && (
        <span className="flex items-center gap-0.5 shrink-0 tool-status-enter">
          <XCircle className="h-2.5 w-2.5 text-destructive" />
        </span>
      )}
      {runningCount > 0 && (
        <CircleDot className="h-2.5 w-2.5 text-warning shrink-0" />
      )}
      {runningCount > 0 && onAbort && (
        <IconButton
          onClick={(e) => {
            e.stopPropagation();
            onAbort();
          }}
          variant="muted"
          size="xs"
          className="ml-0.5 p-0.5 rounded text-muted-foreground/60 hover:text-destructive hover:bg-destructive/10 shrink-0"
          title="Parar execução"
        >
          <Square className="h-2.5 w-2.5 fill-current" />
        </IconButton>
      )}
    </Pressable>
  );
});

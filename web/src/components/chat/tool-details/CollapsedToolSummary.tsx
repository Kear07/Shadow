"use client";

import { useMemo, memo } from "react";
import { cn } from "@/lib/utils";
import type { ToolStep } from "@shadow/shared";
import { getToolSource } from "../utils";
import type { ToolSource } from "../utils";
import { SOURCE_CATEGORY_ICONS, VARIANT_ICON_COLORS } from "./constants";
import { SourceChip } from "./SourceChip";
import { getShortLabel, getStepDescription } from "./helpers";
import {
  ChevronRight,
  CheckCircle2,
  XCircle,
  CircleDot,
  Wrench,
  Brain,
  Square,
} from "lucide-react";
import { IconButton, Pressable } from "@/design-system";

function SummaryText({ isRunning, activeDescription, activeLabel, total, completedCount, errorCount }: Readonly<{
  isRunning: boolean; activeDescription: string | null; activeLabel: string | null;
  total: number; completedCount: number; errorCount: number;
}>) {
  if (isRunning) {
    return (
      <>
        <span className="text-muted-foreground/80">
          {activeDescription || activeLabel || `${total} ferramenta${total !== 1 ? "s" : ""}`}
        </span>
        <span className="text-muted-foreground/40">
          {" "}({completedCount + errorCount}/{total})
        </span>
      </>
    );
  }
  if (total > 0) {
    return <>{total} ferramenta{total !== 1 ? "s" : ""} executada{total !== 1 ? "s" : ""}</>;
  }
  return null;
}

/**
 * Resumo colapsado de ferramentas e raciocínio — usado no modo simples.
 * Exibe uma linha compacta acima da bolha de texto com contagem de ferramentas,
 * indicador de thinking, e status. Clicável para expandir os detalhes completos.
 */
export const CollapsedToolSummary = memo(function CollapsedToolSummary({
  toolSteps,
  hasThinking,
  isExpanded,
  onToggle,
  onAbort,
}: {
  toolSteps: ToolStep[];
  hasThinking: boolean;
  isExpanded: boolean;
  onToggle: () => void;
  /** Callback para abortar — exibe botão de parar durante execução */
  onAbort?: () => void;
}) {
  const { completedCount, errorCount, runningCount, activeStep, total } = useMemo(() => {
    let completed = 0;
    let error = 0;
    let running = 0;
    let active: ToolStep | null = null;
    for (const s of toolSteps) {
      if (s.status === "completed") completed++;
      else if (s.status === "error") error++;
      else if (s.status === "running") {
        running++;
        active = s;
      }
    }
    return { completedCount: completed, errorCount: error, runningCount: running, activeStep: active, total: toolSteps.length };
  }, [toolSteps]);

  const isRunning = runningCount > 0;
  const activeLabel = activeStep ? getShortLabel(activeStep) : null;
  const activeDescription = activeStep ? getStepDescription(activeStep) : null;

  // Fontes únicas de ferramentas para exibir chips (ignora built-in retornados como null)
  const uniqueSources = useMemo(() => {
    const seen = new Map<string, ToolSource>();
    for (const s of toolSteps) {
      const src = getToolSource(s.toolName, s.metadata);
      if (src && !seen.has(src.label)) seen.set(src.label, src);
    }
    return Array.from(seen.values());
  }, [toolSteps]);

  return (
    <Pressable
      data-testid="collapsed-tool-summary"
      onClick={onToggle}
      className="flex items-center gap-1.5 text-xs text-muted-foreground/60 hover:text-muted-foreground transition-colors cursor-pointer py-0.5 min-w-0"
    >
      {/* Chevron */}
      <ChevronRight
        className={cn(
          "h-2.5 w-2.5 shrink-0 transition-transform duration-150",
          isExpanded && "rotate-90",
        )}
      />

      {/* Ícone de status */}
      {isRunning ? (
        <CircleDot className="h-2.5 w-2.5 text-primary/70 shrink-0" />
      ) : (
        <Wrench className="h-2.5 w-2.5 shrink-0 tool-status-enter" />
      )}

      {/* Texto do resumo */}
      <span className="font-mono truncate min-w-0 transition-opacity duration-150">
        <SummaryText
          isRunning={isRunning}
          activeDescription={activeDescription}
          activeLabel={activeLabel}
          total={total}
          completedCount={completedCount}
          errorCount={errorCount}
        />
      </span>

      {/* Indicador de thinking */}
      {hasThinking && (
        <>
          <span className="text-muted-foreground/30 shrink-0">·</span>
          <Brain className="h-2.5 w-2.5 shrink-0 text-muted-foreground/50" />
          <span className="shrink-0">{isRunning ? "Pensando" : "Pensou"}</span>
        </>
      )}

      {/* Source chips — fontes únicas das ferramentas */}
      {uniqueSources.length > 0 && (
        <>
          <span className="text-muted-foreground/30 shrink-0">·</span>
          {uniqueSources.map((src) => (
            <SourceChip key={src.label} source={src} />
          ))}
        </>
      )}

      {/* Status icons */}
      {completedCount > 0 && !isRunning && errorCount === 0 && (
        <CheckCircle2 className="h-2.5 w-2.5 text-success/60 shrink-0 tool-status-enter" />
      )}
      {errorCount > 0 && (
        <span className="flex items-center gap-0.5 shrink-0 tool-status-enter">
          <XCircle className="h-2.5 w-2.5 text-destructive" />
        </span>
      )}

      {/* Botão de abort */}
      {isRunning && onAbort && (
        <IconButton
          onClick={(e) => {
            e.stopPropagation();
            onAbort();
          }}
          variant="muted"
          size="xs"
          className="ml-auto p-0.5 rounded text-muted-foreground/60 hover:text-destructive hover:bg-destructive/10 shrink-0"
          title="Parar execução"
        >
          <Square className="h-2.5 w-2.5 fill-current" />
        </IconButton>
      )}
    </Pressable>
  );
});

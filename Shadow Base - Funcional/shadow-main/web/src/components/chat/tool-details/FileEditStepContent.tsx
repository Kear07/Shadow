"use client";

import { useState } from "react";
import { Badge, Button, ToolErrorBlock } from "@/design-system";
import type { ToolStep } from "@shadow/shared";
import { extractRelativePath, truncateCode } from "./helpers";
import {
  CheckCircle2,
  FilePen,
  Minus,
} from "lucide-react";

/**
 * Renderiza conteúdo de um step "edit" com visualização diff-like.
 * Mostra: caminho do arquivo, código removido (vermelho) e adicionado (verde).
 */
export function FileEditStepContent({ step }: Readonly<{ step: ToolStep }>) {
  const [showFull, setShowFull] = useState(false);
  const args = step.args;
  const filePath = (args?.filePath || args?.path) as string | undefined;
  const oldString = (args?.oldString || args?.old_string) as string | undefined;
  const newString = (args?.newString || args?.new_string) as string | undefined;
  const replaceAll = args?.replaceAll as boolean | undefined;

  const hasOld = oldString && oldString.trim().length > 0;
  const hasNew = newString && newString.trim().length > 0;

  // Truncar conteúdo longo
  const truncLimit = showFull ? 999 : 8;
  const oldTrunc = hasOld ? truncateCode(oldString, truncLimit) : null;
  const newTrunc = hasNew ? truncateCode(newString, truncLimit) : null;
  const needsExpand = (oldTrunc?.truncated || newTrunc?.truncated) && !showFull;

  return (
    <div className="space-y-1.5">
      {/* Caminho do arquivo */}
      {filePath && (
        <div className="flex items-center gap-1.5">
          <FilePen className="h-3 w-3 text-primary/60 shrink-0" />
          <code className="text-xs text-foreground/80 font-mono truncate" title={filePath}>
            {extractRelativePath(filePath)}
          </code>
          {replaceAll && (
            <Badge variant="info" className="text-xs py-0 px-1.5">
              replaceAll
            </Badge>
          )}
        </div>
      )}

      {/* Bloco diff */}
      <div className="rounded border border-border/30 overflow-hidden font-mono text-xs">
        {/* Removido (vermelho) */}
        {hasOld && (
          <div className="bg-destructive/5 border-b border-border/20">
            <div className="flex items-center gap-1 px-2 py-0.5 text-destructive/60 border-b border-border/10">
              <Minus className="h-2 w-2" />
              <span className="text-xs font-semibold uppercase">Removido</span>
            </div>
            <pre className="px-2 py-1 text-destructive/70 overflow-x-auto whitespace-pre-wrap leading-relaxed">
              {oldTrunc!.text}
            </pre>
          </div>
        )}
        {/* Adicionado (verde) */}
        {hasNew && (
          <div className="bg-success/5">
            <div className="flex items-center gap-1 px-2 py-0.5 text-success/60 border-b border-border/10">
              <span className="text-xs font-bold leading-none">+</span>
              <span className="text-xs font-semibold uppercase">Adicionado</span>
            </div>
            <pre className="px-2 py-1 text-success/70 overflow-x-auto whitespace-pre-wrap leading-relaxed">
              {newTrunc!.text}
            </pre>
          </div>
        )}
      </div>

      {/* Botão expandir */}
      {needsExpand && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setShowFull(true)}
          className="text-xs text-primary/70 hover:text-primary h-auto px-0 py-0"
        >
          ver código completo
        </Button>
      )}
      {showFull && (oldTrunc?.truncated || newTrunc?.truncated) && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setShowFull(false)}
          className="text-xs text-primary/70 hover:text-primary h-auto px-0 py-0"
        >
          ver menos
        </Button>
      )}

      {/* Resultado */}
      {step.result && (
        <div className="flex items-center gap-1.5 text-xs">
          <CheckCircle2 className="h-2.5 w-2.5 text-success shrink-0" />
          <span className="text-success/80">{step.result}</span>
        </div>
      )}

      {/* Erro */}
      {step.error && (
        <ToolErrorBlock>{step.error}</ToolErrorBlock>
      )}
    </div>
  );
}

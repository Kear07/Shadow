"use client";

import type { ToolStep } from "@shadow/shared";
import { extractRelativePath } from "./helpers";
import {
  CheckCircle2,
  FilePlus2,
} from "lucide-react";
import { ToolResultToggle, ToolErrorBlock } from "@/design-system";

/**
 * Renderiza conteúdo de um step "write" com preview do conteúdo.
 * Mostra: caminho do arquivo + preview colapsável do conteúdo escrito.
 */
export function FileWriteStepContent({ step }: Readonly<{ step: ToolStep }>) {
  const args = step.args;
  const filePath = (args?.filePath || args?.path) as string | undefined;
  const content = (args?.content) as string | undefined;

  const hasContent = content && content.trim().length > 0;
  const lineCount = hasContent ? content.replaceAll('\r\n', "\n").split("\n").length : 0;

  return (
    <div className="space-y-1.5">
      {/* Caminho do arquivo */}
      {filePath && (
        <div className="flex items-center gap-1.5">
          <FilePlus2 className="h-3 w-3 text-success/60 shrink-0" />
          <code className="text-xs text-foreground/80 font-mono truncate" title={filePath}>
            {extractRelativePath(filePath)}
          </code>
          {hasContent && (
            <span className="text-xs text-muted-foreground/50 shrink-0">
              {lineCount} {lineCount === 1 ? "linha" : "linhas"}
            </span>
          )}
        </div>
      )}

      {/* Conteúdo escrito — colapsável */}
      {hasContent && (
        <ToolResultToggle
          label="Conteúdo"
          size={content.length > 1024 ? `${(content.length / 1024).toFixed(1)}KB` : `${content.length} chars`}
        >
          <pre className="px-2 py-1.5 rounded border border-border/30 bg-surface-subtle text-muted-foreground overflow-x-auto max-h-48 font-mono text-xs whitespace-pre-wrap leading-relaxed">
            {content.length > 3000
              ? content.slice(0, 3000) + "\n\n... (truncado)"
              : content}
          </pre>
        </ToolResultToggle>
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

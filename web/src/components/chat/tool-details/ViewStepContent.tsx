"use client";

import type { ToolStep } from "@shadow/shared";
import { ToolResultToggle, ToolErrorBlock } from "@/design-system";
import { FileCode, Hash } from "lucide-react";

/** Resolve line range label from offset + limit */
function resolveLineRange(startLine: number | undefined, limit: number | undefined): string | undefined {
  if (startLine != null && limit != null) return `L${startLine + 1}–${startLine + limit}`;
  if (startLine != null) return `L${startLine + 1}+`;
  return undefined;
}

/**
 * ViewStepContent — Code viewer for file reading tools.
 * Shows file path, line numbers hint, and content with mono font.
 */
export function ViewStepContent({ step }: Readonly<{ step: ToolStep }>) {
  const args = step.args;
  const filePath = (args?.file_path || args?.filePath || args?.path || args?.file) as string | undefined;
  const startLine = args?.offset as number | undefined;
  const limit = args?.limit as number | undefined;

  const fileName = filePath ? filePath.split("/").pop() : undefined;
  const ext = fileName?.split(".").pop()?.toLowerCase() ?? "";

  const lineRange = resolveLineRange(startLine, limit);

  const resultSize = step.result
    ? step.result.length > 100
      ? `${(step.result.length / 1024).toFixed(1)}KB`
      : `${step.result.length} chars`
    : undefined;

  // Count lines in result
  const lineCount = step.result ? step.result.split("\n").length : 0;

  return (
    <div className="space-y-1.5">
      {filePath && (
        <div className="flex items-center gap-1.5">
          <FileCode className="h-3 w-3 text-info/60 shrink-0" />
          <code className="text-xs text-foreground/70 font-mono truncate">{filePath}</code>
          {lineRange && (
            <span className="flex items-center gap-0.5 text-xs text-muted-foreground/40 font-mono shrink-0">
              <Hash className="h-2 w-2" />
              {lineRange}
            </span>
          )}
          {ext && (
            <span className="text-xs text-muted-foreground/30 font-mono shrink-0 uppercase">{ext}</span>
          )}
        </div>
      )}

      {step.result && (
        <ToolResultToggle
          size={resultSize ? `${lineCount} lines · ${resultSize}` : `${lineCount} lines`}
          label={fileName || "Conteúdo"}
          defaultOpen={lineCount <= 30}
        >
          <div className="rounded-md bg-code-subtle border border-border overflow-hidden">
            <pre className="px-2.5 py-1.5 font-mono text-xs text-foreground/60 whitespace-pre-wrap leading-relaxed max-h-72 overflow-y-auto">
              {step.result.length > 5000
                ? step.result.slice(0, 5000) + "\n... (truncado)"
                : step.result}
            </pre>
          </div>
        </ToolResultToggle>
      )}

      {step.error && <ToolErrorBlock>{step.error}</ToolErrorBlock>}
    </div>
  );
}

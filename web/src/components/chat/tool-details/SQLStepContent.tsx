"use client";

import type { ToolStep } from "@shadow/shared";
import { ToolResultToggle, ToolErrorBlock } from "@/design-system";
import { Database } from "lucide-react";

/**
 * SQLStepContent — SQL query viewer with tabular results.
 * Uses semantic DS tokens so it respects the active theme.
 */
export function SQLStepContent({ step }: Readonly<{ step: ToolStep }>) {
  const args = step.args;
  const query = (args?.query || args?.sql || args?.command) as string | undefined;
  const database = (args?.database || args?.db) as string | undefined;

  const resultSize = step.result
    ? step.result.length > 100
      ? `${(step.result.length / 1024).toFixed(1)}KB`
      : `${step.result.length} chars`
    : undefined;

  const rowCount = step.result
    ? step.result.split("\n").filter((l) => l.trim()).length
    : 0;

  return (
    <div className="space-y-1.5">
      {database && (
        <div className="flex items-center gap-1.5">
          <Database className="h-2.5 w-2.5 text-info/50" />
          <span className="text-xs text-muted-foreground/40 font-mono">{database}</span>
        </div>
      )}

      {query && (
        <div className="rounded-md bg-code-block border border-border overflow-hidden">
          <div className="px-2.5 py-0.5 bg-code-subtle border-b border-border">
            <span className="text-xs text-muted-foreground/50 font-mono">SQL</span>
          </div>
          <pre className="px-2.5 py-1.5 font-mono text-xs leading-relaxed whitespace-pre-wrap overflow-x-auto">
            <span className="text-info/70">{highlightSQL(query)}</span>
          </pre>
        </div>
      )}

      {step.result && (
        <ToolResultToggle
          size={resultSize ? `${rowCount} rows · ${resultSize}` : `${rowCount} rows`}
          label="Resultado"
        >
          <div className="rounded-md bg-surface-subtle border border-border px-2.5 py-1.5 max-h-60 overflow-y-auto">
            <pre className="font-mono text-xs text-muted-foreground/60 whitespace-pre-wrap leading-relaxed">
              {step.result.length > 3000
                ? step.result.slice(0, 3000) + "\n... (truncado)"
                : step.result}
            </pre>
          </div>
        </ToolResultToggle>
      )}

      {step.error && <ToolErrorBlock>{step.error}</ToolErrorBlock>}
    </div>
  );
}

/** Truncates long SQL text for display without parsing or syntax highlighting. */
function highlightSQL(sql: string): string {
  return sql.length > 500 ? sql.slice(0, 500) + "…" : sql;
}

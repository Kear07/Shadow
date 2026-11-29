"use client";

import type { ToolStep } from "@shadow/shared";
import { ToolResultToggle, ToolErrorBlock } from "@/design-system";
import { Globe, ExternalLink } from "lucide-react";

/**
 * WebFetchStepContent — URL preview for web fetch tools.
 * Shows URL, status indication, and content preview.
 */
export function WebFetchStepContent({ step }: Readonly<{ step: ToolStep }>) {
  const args = step.args;
  const url = (args?.url || args?.URL) as string | undefined;
  const format = (args?.format || "markdown") as string;

  const isError = !!step.error || step.status === "error";
  const resultSize = step.result
    ? step.result.length > 100
      ? `${(step.result.length / 1024).toFixed(1)}KB`
      : `${step.result.length} chars`
    : undefined;

  // Try to extract domain from URL
  let domain = "";
  if (url) {
    try {
      domain = new URL(url).hostname;
    } catch {
      domain = url.slice(0, 40);
    }
  }

  return (
    <div className="space-y-1.5">
      {url && (
        <div className="flex items-center gap-1.5 min-w-0">
          <Globe className="h-3 w-3 text-info/60 shrink-0" />
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs font-mono text-info/70 hover:text-info truncate transition-colors"
            title={url}
          >
            {domain}
          </a>
          <ExternalLink className="h-2 w-2 text-muted-foreground/30 shrink-0" />
          <span className="text-xs text-muted-foreground/30 shrink-0 uppercase">{format}</span>
        </div>
      )}

      {/* Status badge */}
      {step.status === "completed" && !isError && (
        <div className="flex items-center gap-1">
          <span className="inline-flex items-center px-1.5 py-0.5 rounded text-xs font-mono bg-success/10 text-success border border-success/20">
            200 OK
          </span>
          {resultSize && (
            <span className="text-xs text-muted-foreground/40">{resultSize}</span>
          )}
        </div>
      )}

      {step.result && (
        <ToolResultToggle size={resultSize} label="Response">
          <div className="rounded-md bg-surface-subtle border border-border px-2.5 py-1.5 max-h-48 overflow-y-auto">
            <pre className="font-mono text-xs text-muted-foreground/60 whitespace-pre-wrap leading-relaxed">
              {step.result.length > 2000
                ? step.result.slice(0, 2000) + "\n... (truncado)"
                : step.result}
            </pre>
          </div>
        </ToolResultToggle>
      )}

      {step.error && <ToolErrorBlock>{step.error}</ToolErrorBlock>}
    </div>
  );
}

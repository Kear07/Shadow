"use client";

import type { ToolStep } from "@shadow/shared";
import { normalizeToolName } from "../utils";
import { ToolResultToggle, ToolErrorBlock } from "@/design-system";
import { Terminal, Square, Play, List } from "lucide-react";

const SUB_ICON_MAP: Record<string, typeof Terminal> = {
  stop_bash: Square,
  list_bash: List,
  read_bash: Terminal,
};

const SUB_LABEL_MAP: Record<string, string> = {
  write_bash: "stdin",
  read_bash: "stdout",
  stop_bash: "stop",
  list_bash: "processes",
};

/**
 * BashStepContent — Terminal-style layout for shell execution tools.
 * Handles: bash, write_bash, read_bash, stop_bash, list_bash
 *
 * Uses semantic DS tokens so the terminal block respects the active theme:
 * - bg-code-block / bg-code-subtle for layered backgrounds
 * - border-border for borders
 * - text-primary for prompt & accents ($ prefix, cursor)
 * - text-foreground / text-muted-foreground for command text & output
 */
export function BashStepContent({ step }: Readonly<{ step: ToolStep }>) {
  const args = step.args;
  const name = normalizeToolName(step.toolName);

  const command = (args?.command || args?.input) as string | undefined;
  const description = args?.description as string | undefined;

  const SubIcon = SUB_ICON_MAP[name] ?? Play;
  const subLabel = SUB_LABEL_MAP[name] ?? "command";

  const resultSize = step.result
    ? step.result.length > 100
      ? `${(step.result.length / 1024).toFixed(1)}KB`
      : `${step.result.length} chars`
    : undefined;

  return (
    <div className="space-y-1.5">
      {description && (
        <span className="text-xs text-muted-foreground/40 block">{description}</span>
      )}

      {command && (
        <div className="rounded-md bg-code-block border border-border overflow-hidden">
          {/* Terminal header */}
          <div className="flex items-center gap-1.5 px-2.5 py-1 bg-code-subtle border-b border-border">
            <SubIcon className="h-2.5 w-2.5 text-primary/70" />
            <span className="text-xs text-muted-foreground/50 font-mono">{subLabel}</span>
          </div>
          {/* Command line */}
          <div className="px-2.5 py-1.5 font-mono text-xs leading-relaxed">
            <span className="text-primary/60 select-none">$ </span>
            <span className="text-foreground/80 break-all whitespace-pre-wrap">
              {command.length > 500 ? command.slice(0, 500) + "…" : command}
            </span>
            {step.status === "running" && (
              <span className="inline-block w-1.5 h-3 bg-primary/70 ml-0.5 animate-pulse" />
            )}
          </div>
        </div>
      )}

      {!command && args && Object.keys(args).length > 0 && (
        <div className="rounded-md bg-code-block border border-border px-2.5 py-1.5">
          <pre className="font-mono text-xs text-muted-foreground whitespace-pre-wrap">
            {JSON.stringify(args, null, 2)}
          </pre>
        </div>
      )}

      {step.result && (
        <ToolResultToggle size={resultSize} label="Output">
          <div className="rounded-md bg-code-block border border-border px-2.5 py-1.5 max-h-60 overflow-y-auto">
            <pre className="font-mono text-xs text-muted-foreground whitespace-pre-wrap leading-relaxed">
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

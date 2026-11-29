"use client";

import type { ToolStep } from "@shadow/shared";
import { normalizeToolName, TERMINAL_TOOLS } from "../utils";
import { READABLE_TOOL_NAMES } from "./constants";
import { Terminal, FileText } from "lucide-react";
import {
  ToolResultToggle,
  ToolCodeBlock,
  ToolArgsBlock,
  ToolErrorBlock,
} from "@/design-system";

/**
 * Renderiza argumentos de ferramentas genéricas de forma mais legível.
 */

/** Resolve which args block to render */
function GenericStepArgs({ isBashLike, command, description, isReadable, filePath, args }: Readonly<{
  isBashLike: boolean; command: string | undefined; description: string | undefined;
  isReadable: boolean; filePath: string | undefined; args: Record<string, unknown> | undefined;
}>) {
  if (isBashLike && command) {
    return <ToolCodeBlock icon={<Terminal className="h-3 w-3" />} caption={description}>{command}</ToolCodeBlock>;
  }
  if (isReadable && filePath) {
    return <ToolCodeBlock icon={<FileText className="h-3 w-3" />}>{filePath}</ToolCodeBlock>;
  }
  if (args && Object.keys(args).length > 0) {
    return <ToolArgsBlock args={args} />;
  }
  return null;
}
export function GenericStepContent({ step }: Readonly<{ step: ToolStep }>) {
  const args = step.args;

  const toolName = normalizeToolName(step.toolName);
  const isBashLike = TERMINAL_TOOLS.has(toolName);
  const command = args?.command as string | undefined;
  const description = args?.description as string | undefined;

  const isReadable = READABLE_TOOL_NAMES.has(toolName);
  const filePath = (args?.filePath || args?.path || args?.file || args?.url) as string | undefined;

  // Formatação do tamanho do resultado pra exibir no toggle
  const resultSize = step.result
    ? step.result.length > 100
      ? `${(step.result.length / 1024).toFixed(1)}KB`
      : `${step.result.length} chars`
    : undefined;

  return (
    <div className="space-y-1.5">
      <GenericStepArgs isBashLike={isBashLike} command={command} description={description} isReadable={isReadable} filePath={filePath} args={args} />

      {step.result && (
        <ToolResultToggle size={resultSize}>
          <pre className="border-l-2 border-border pl-2.5 text-muted-foreground overflow-x-auto max-h-48 font-mono text-xs whitespace-pre-wrap">
            {step.result.length > 2000
              ? step.result.slice(0, 2000) + "\n... (truncado)"
              : step.result}
          </pre>
        </ToolResultToggle>
      )}

      {step.error && <ToolErrorBlock>{step.error}</ToolErrorBlock>}
    </div>
  );
}

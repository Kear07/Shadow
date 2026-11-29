"use client";

import type { ToolStep } from "@shadow/shared";
import { ToolResultToggle, ToolErrorBlock } from "@/design-system";
import { Bot, Users } from "lucide-react";
import { normalizeToolName } from "../utils";

/**
 * AgentStepContent — Agent info display for read_agent/list_agents.
 * Shows agent name, description, and available tools.
 */
export function AgentStepContent({ step }: Readonly<{ step: ToolStep }>) {
  const args = step.args;
  const name = normalizeToolName(step.toolName);
  const isList = name === "list_agents";

  const agentName = (args?.name || args?.agent) as string | undefined;

  let resultSize: string | undefined;
  if (step.result) {
    resultSize = step.result.length > 100
      ? `${(step.result.length / 1024).toFixed(1)}KB`
      : `${step.result.length} chars`;
  }

  const Icon = isList ? Users : Bot;
  const label = isList ? "Listar agents" : agentName || "Agent info";

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5">
        <Icon className="h-3 w-3 text-info/60 shrink-0" />
        <span className="text-xs text-foreground/70 font-medium">{label}</span>
      </div>

      {step.result && (
        <ToolResultToggle size={resultSize} label="Detalhes">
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

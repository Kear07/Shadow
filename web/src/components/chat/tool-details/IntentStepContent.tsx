"use client";

import type { ToolStep } from "@shadow/shared";
import { Crosshair } from "lucide-react";

/**
 * IntentStepContent — Compact pill showing the agent's intent.
 * CLI's report_intent tool describes what the agent plans to do next.
 */
export function IntentStepContent({ step }: Readonly<{ step: ToolStep }>) {
  const args = step.args;
  const intent = (args?.intent || args?.description || args?.message) as string | undefined;

  if (!intent) return null;

  return (
    <div className="flex items-start gap-1.5 py-0.5">
      <Crosshair className="h-3 w-3 text-purple/50 shrink-0 mt-0.5" />
      <p className="text-xs text-muted-foreground/60 italic leading-relaxed">
        {intent}
      </p>
    </div>
  );
}

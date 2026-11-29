"use client";

import type { ToolStep } from "@shadow/shared";
import { SkillSuggestionCard } from "../SkillSuggestionCard";

/**
 * Renderiza sugestão de skill com card interativo de instalação.
 */
export function SuggestSkillStepContent({ step }: Readonly<{ step: ToolStep }>) {
  const output = step.result ?? "";
  let skillData: {
    skillId: string;
    name: string;
    description: string;
    version: string;
    author?: string;
    category?: string;
    downloadUrl: string;
    reason: string;
  } | null = null;

  try {
    skillData = JSON.parse(output);
  } catch {
    // Se não conseguir parsear, mostra como texto genérico
  }

  if (!skillData || !skillData.skillId) {
    return (
      <div className="text-xs text-muted-foreground">
        {output || "Sugestão de skill processada."}
      </div>
    );
  }

  return <SkillSuggestionCard data={skillData} />;
}

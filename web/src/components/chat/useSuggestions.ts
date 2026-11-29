"use client";

import { useMemo } from "react";
import { normalizeToolName } from "./utils";
import type { ToolStep } from "@shadow/shared";

/** Dados de sugestão de plugin extraídos dos tool steps */
export interface PluginSuggestionData {
  pluginId: string;
  name: string;
  description: string;
  version: string;
  author?: string;
  downloadUrl: string;
  reason: string;
}

/** Dados de sugestão de skill extraídos dos tool steps */
export interface SkillSuggestionData {
  skillId: string;
  name: string;
  description: string;
  version: string;
  author?: string;
  category?: string;
  downloadUrl: string;
  reason: string;
}

/**
 * Extrai sugestões de plugin e skill dos tool steps.
 *
 * Compartilhado entre MessageBubble (commitado) e StreamingBubble (streaming).
 * Elimina ~30 linhas duplicadas entre os dois componentes.
 *
 * Procura por tool steps com toolName "suggest_plugin" ou "suggest_skill"
 * que estejam completados e tenham resultado parseável como JSON.
 */
export function useSuggestions(toolSteps: ToolStep[] | undefined) {
  const pluginSuggestions = useMemo<PluginSuggestionData[]>(() => {
    if (!toolSteps || toolSteps.length === 0) return [];
    return toolSteps
      .filter((s) => normalizeToolName(s.toolName) === "suggest_plugin" && s.status === "completed" && s.result)
      .map((s) => {
        try {
          const data = JSON.parse(s.result!);
          if (data && data.pluginId && data.downloadUrl) return data;
        } catch { /* ignore */ }
        return null;
      })
      .filter(Boolean) as PluginSuggestionData[];
  }, [toolSteps]);

  const skillSuggestions = useMemo<SkillSuggestionData[]>(() => {
    if (!toolSteps || toolSteps.length === 0) return [];
    return toolSteps
      .filter((s) => normalizeToolName(s.toolName) === "suggest_skill" && s.status === "completed" && s.result)
      .map((s) => {
        try {
          const data = JSON.parse(s.result!);
          if (data && data.skillId && data.downloadUrl) return data;
        } catch { /* ignore */ }
        return null;
      })
      .filter(Boolean) as SkillSuggestionData[];
  }, [toolSteps]);

  return { pluginSuggestions, skillSuggestions };
}

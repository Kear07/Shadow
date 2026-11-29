"use client";

import type { ToolStep } from "@shadow/shared";
import { PluginSuggestionCard } from "../PluginSuggestionCard";

/**
 * Renderiza sugestão de plugin com card interativo de instalação.
 */
export function SuggestPluginStepContent({ step }: Readonly<{ step: ToolStep }>) {
  // O output da tool é um JSON com os dados do plugin
  const output = step.result ?? "";
  let pluginData: {
    pluginId: string;
    name: string;
    description: string;
    version: string;
    author?: string;
    downloadUrl: string;
    reason: string;
  } | null = null;

  try {
    pluginData = JSON.parse(output);
  } catch {
    // Se não conseguir parsear, mostra como texto genérico
  }

  if (!pluginData || !pluginData.pluginId) {
    return (
      <div className="text-xs text-muted-foreground">
        {output || "Sugestão de plugin processada."}
      </div>
    );
  }

  return <PluginSuggestionCard data={pluginData} />;
}

import type { ToolStep } from "@shadow/shared";
import { normalizeToolName, getToolSummary, actionLabels, SUBAGENT_TOOLS } from "../utils";

/**
 * Tenta parsear uma string como JSON.
 * Retorna null se falhar (resultado não-JSON, vazio ou undefined).
 */
export function safeParseJSON(result: string | undefined): unknown {
  if (!result) return null;
  try {
    return JSON.parse(result);
  } catch {
    return null;
  }
}

/**
 * Extrai o nome do arquivo de um caminho completo.
 */
export function extractFileName(filePath: string): string {
  const parts = filePath.split("/");
  return parts[parts.length - 1];
}

/**
 * Extrai o caminho relativo inteligente de um path absoluto.
 * Remove prefixos comuns como /Users/xxx/Projetos/xxx/ mantendo apenas o que importa.
 */
export function extractRelativePath(filePath: string): string {
  // Tenta encontrar patterns comuns de raiz de projeto
  const markers = ['/src/', '/apps/', '/packages/', '/lib/'];
  for (const marker of markers) {
    const idx = filePath.lastIndexOf(marker);
    if (idx !== -1) {
      return filePath.slice(idx + 1);
    }
  }
  // Fallback: últimos 3 segmentos
  const parts = filePath.split("/");
  return parts.length > 3 ? ".../" + parts.slice(-3).join("/") : filePath;
}

/**
 * Trunca conteúdo de código mostrando primeiras N linhas.
 */
export function truncateCode(code: string, maxLines: number = 8): { text: string; truncated: boolean } {
  const lines = code.replaceAll('\r\n', "\n").split("\n");
  if (lines.length <= maxLines) return { text: code, truncated: false };
  return { text: lines.slice(0, maxLines).join("\n"), truncated: true };
}

/**
 * Verifica se um tool step é do tipo "task" (subagent) baseado no nome ou args.
 */
export function isTaskTool(step: ToolStep): boolean {
  if (normalizeToolName(step.toolName) === "invoke") return false; // invoke has its own renderer
  if (SUBAGENT_TOOLS.has(normalizeToolName(step.toolName))) return true;
  const args = step.args;
  return !!(args && typeof args.prompt === "string" && typeof args.subagent_type === "string");
}

/**
 * Checks if a step is an invoke tool call (agent invocation).
 */
export function isInvokeTool(step: ToolStep): boolean {
  return normalizeToolName(step.toolName) === "invoke";
}

/**
 * Retorna um label curto para exibir como pill
 */
export function getShortLabel(step: ToolStep): string {
  const name = normalizeToolName(step.toolName);
  if (isInvokeTool(step)) {
    const args = step.args;
    return (args?.description as string) || "invoke";
  }
  if (name === "delegate") {
    const args = step.args;
    return (args?.description as string) || "delegate";
  }
  if (isTaskTool(step)) {
    const args = step.args;
    return (args?.description as string) || "task";
  }
  if (name === "question") return "pergunta";
  return actionLabels[name] || actionLabels[step.toolName] || name;
}

/**
 * Extrai a descrição funcional de um step para exibir no pill.
 * Delega para getToolSummary (utils.ts) que gera labels amigáveis.
 */
export function getStepDescription(step: ToolStep): string | null {
  const args = step.args;
  return getToolSummary(step.toolName, args);
}

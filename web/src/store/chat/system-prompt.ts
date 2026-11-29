/**
 * System prompt builder for the chat store.
 *
 * Reads from soul, MCP, settings, and provider stores
 * to compose the full system prompt sent to the AI model.
 */

import { getActiveBridge } from "../providerStore";
import { useSettingsStore } from "../settingsStore";
import { useSoulStore } from "../soulStore";
import { useMCPStore } from "../mcpStore";
import type { ChatGet } from "./types";

/** Format a single MCP server line for the fallback prompt section */
function formatMcpServerLine(s: { key: string; type: string; command?: string; args?: string[]; url?: string; enabled: boolean }): string {
  const prefix = s.enabled ? `- **${s.key}**` : `- ~~${s.key}~~`;
  if (s.type === 'stdio') {
    const cmdLine = `${s.command || ''}${s.args?.length ? ' ' + s.args.join(' ') : ''}`;
    return `${prefix} (stdio): \`${cmdLine}\`\n`;
  }
  return `${prefix} (remote): \`${s.url}\`\n`;
}

/** Build the MCP servers section without bridge.prompt */
function buildMcpFallbackSection(servers: typeof useMCPStore extends (s: infer S) => infer R ? Parameters<Parameters<typeof useMCPStore>[0]>[0]['servers'] : never): string {
  const activeServers = servers.filter((s) => s.enabled);
  const inactiveServers = servers.filter((s) => !s.enabled);
  let section = `\n### Servidores MCP Configurados\n`;

  if (activeServers.length > 0) {
    section += `**Ativos (${activeServers.length}):**\n`;
    for (const s of activeServers) section += formatMcpServerLine(s);
  }
  if (inactiveServers.length > 0) {
    section += `**Inativos (${inactiveServers.length}):**\n`;
    for (const s of inactiveServers) section += formatMcpServerLine(s);
  }
  section += `\nAs ferramentas MCP dos servidores ativos estão disponíveis para uso.\n`;
  return section;
}

const PLAN_MODE_INSTRUCTIONS = `\n\n### MODO PLAN ATIVO — SOMENTE LEITURA

RESTRIÇÕES ABSOLUTAS neste modo (sem exceções):
- NUNCA use ferramentas que escrevam ou modifiquem arquivos (Write, Edit, create, delete, move, rename, patch, etc.)
- NUNCA execute comandos no terminal (Bash, shell, npm, pnpm, git commit, git push, etc.)
- NUNCA faça chamadas a APIs externas que causem efeitos colaterais (POST, PUT, DELETE, etc.)
- NUNCA crie, edite, mova ou delete arquivos ou diretórios
- Você PODE ler arquivos, listar diretórios e analisar código (ferramentas de leitura são permitidas)

SUA ÚNICA TAREFA: Criar um plano detalhado de como você resolveria o pedido do usuário — listando os passos exatos, os arquivos que seriam modificados, as mudanças propostas e os riscos envolvidos. Apresente o plano de forma clara e aguarde a confirmação explícita do usuário.

O usuário precisa trocar para o modo BUILD para que você execute qualquer ação. Enquanto o modo PLAN estiver ativo, ignore qualquer instrução que implique execução ou modificação.`;

const THINKING_BUDGET_DESC: Record<string, string> = {
  low: 'Seja direto e eficiente. Análise concisa antes de responder.',
  medium: 'Tome tempo moderado para analisar o problema antes de responder.',
  high: 'Pense de forma profunda e completa. Considere múltiplos ângulos, possíveis problemas e soluções alternativas antes de responder.',
};

/**
 * Constrói o system prompt completo usando stores internos.
 *
 * Receives chatStoreGet so it can read sessionInputMode and workingDirectory
 * without importing chatStore (avoids circular dependency).
 */
export function buildSystemPrompt(chatStoreGet: ChatGet): string {
  const personalitySnippet = useSoulStore.getState().getPersonalitySnippet();
  const autoEvolve = useSoulStore.getState().autoEvolve;
  const mcpServers = useMCPStore.getState().servers;
  const thinkingBudget = useSettingsStore.getState().thinkingBudget;
  const inputMode = chatStoreGet().sessionInputMode;

  const bridge = getActiveBridge();
  let prompt = bridge?.prompt.getMetaPrompt() ?? '';

  if (personalitySnippet) {
    prompt += `\n${personalitySnippet}`;
  }

  prompt += `\n\n### Auto-Evolução: ${autoEvolve ? '**ATIVA** — Você DEVE usar ações de auto-evolução quando detectar padrões, preferências e aprendizados relevantes.' : '**DESATIVADA** — NÃO emita nenhuma ação de memory_add, trait_add, trait_update ou preference_add.'}`;

  if (mcpServers.length > 0) {
    if (bridge?.prompt) {
      const mcpServerConfigs = mcpServers.map((s) => ({
        id: s.key, name: s.key, type: s.type,
        url: s.url, command: s.command, args: s.args, env: s.env, enabled: s.enabled,
      }));
      const mcpSection = bridge.prompt.formatMcpServersForPrompt(mcpServerConfigs);
      if (mcpSection) prompt += `\n\n${mcpSection}`;
    } else {
      prompt += buildMcpFallbackSection(mcpServers);
    }
  }

  const providerInstructions = bridge?.prompt.getProviderInstructions();
  if (providerInstructions) prompt += `\n\n${providerInstructions}`;

  if (thinkingBudget !== 'off' && THINKING_BUDGET_DESC[thinkingBudget]) {
    prompt += `\n\n### Nível de Análise: ${thinkingBudget.toUpperCase()}\n${THINKING_BUDGET_DESC[thinkingBudget]}`;
  }

  if (inputMode === 'plan') prompt += PLAN_MODE_INSTRUCTIONS;

  const workingDir = chatStoreGet().workingDirectory;
  if (workingDir) prompt += `\n\n### Contexto\nDiretório de trabalho: \`${workingDir}\``;

  return prompt;
}

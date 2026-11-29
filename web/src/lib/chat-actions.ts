/**
 * Chat Actions — Internal actions the LocalAgent can execute via chat.
 *
 * The AI emits actions as HTML comments in the format:
 *   <!--shadow-action:{"type":"mcp_add","key":"name","url":"http://..."}-->
 *
 * These comments are invisible in rendered markdown.
 * After the full text arrives (onTextDone), the chatStore calls
 * `processAndStripActions()` to extract and execute the actions,
 * returning the clean text.
 *
 * Available actions:
 *
 * MCP:
 *   - mcp_add:            Add a remote MCP server
 *   - mcp_remove:         Remove an MCP server
 *   - mcp_toggle:         Enable/disable an MCP server (global)
 *   - mcp_session_toggle: Enable/disable an MCP server per session (per-session blocklist)
 *
 * Settings:
 *   - set_model:       Change AI model
 *   - set_theme:       Change theme (dark/light/system)
 *   - toggle_setting:  Enable/disable a boolean setting
 *
 * Self-evolution (Soul):
 *   - trait_add:      Add a personality trait
 *   - trait_update:   Update confidence of an existing trait
 *   - preference_add: Add a user preference
 */

import { useMCPStore } from '@/store/mcpStore';
import { useSettingsStore } from '@/store/settingsStore';
import { useSoulStore } from '@/store/soulStore';
import { useChatStore } from '@/store/chatStore';
import { useFlagsStore } from '@/store/flagsStore';
import { FLAGS } from '@/lib/flag-keys';
import { getSessionDisabledMcpServers, setSessionDisabledMcpServers } from '@/lib/session-helpers';
import { trackLog, trackMetric } from '@/lib/telemetry';

// ─── Tipos ────────────────────────────────────────────────────────

interface MCPAddAction {
  type: 'mcp_add';
  key: string;
  url: string;
  env?: Record<string, string>;
}

interface MCPAddStdioAction {
  type: 'mcp_add_stdio';
  key: string;
  command: string;
  args?: string[];
  env?: Record<string, string>;
}

interface MCPRemoveAction {
  type: 'mcp_remove';
  key: string;
}

interface MCPToggleAction {
  type: 'mcp_toggle';
  key: string;
  enabled: boolean;
}

interface MCPSessionToggleAction {
  type: 'mcp_session_toggle';
  key: string;
  enabled: boolean; // true = enable in session (remove from blocklist), false = disable
}

interface SetModelAction {
  type: 'set_model';
  model: string; // ex: "github-copilot/claude-opus-4.6"
}

interface SetThemeAction {
  type: 'set_theme';
  theme: 'dark' | 'light' | 'system';
}

interface ToggleSettingAction {
  type: 'toggle_setting';
  setting:
  | 'showReasoning'
  | 'showTimestamps'
  | 'soundEnabled'
  | 'desktopNotifications';
  enabled: boolean;
}

// ─── Auto-evolução (Alma) ─────────────────────────────────────────

interface TraitAddAction {
  type: 'trait_add';
  category: 'personality' | 'preferences' | 'style' | 'principles' | 'context';
  label: string;
  value: string;
  confidence?: number; // 0-100, default 70
}

interface TraitUpdateAction {
  type: 'trait_update';
  /** Label do traço a ser atualizado (busca case-insensitive) */
  label: string;
  /** Novo nível de confiança (0-100) */
  confidence?: number;
  /** Novo valor/descrição (se omitido, mantém o atual) */
  value?: string;
}

interface PreferenceAddAction {
  type: 'preference_add';
  key: string;
  value: string;
  category?: 'communication' | 'code_style' | 'workflow' | 'behavior';
}

type ChatAction =
  | MCPAddAction
  | MCPAddStdioAction
  | MCPRemoveAction
  | MCPToggleAction
  | MCPSessionToggleAction
  | SetModelAction
  | SetThemeAction
  | ToggleSettingAction
  | TraitAddAction
  | TraitUpdateAction
  | PreferenceAddAction;

// ─── Regex para extrair ações ─────────────────────────────────────

/** Cria uma nova instância do regex a cada uso para evitar estado compartilhado de lastIndex */
const makeActionRegex = () => /<!--shadow-action:(.*?)-->/g;

// ─── Parser ───────────────────────────────────────────────────────

/**
 * Extrai ações do texto e retorna o texto limpo + lista de ações.
 */
function extractActions(text: string): { cleanText: string; actions: ChatAction[] } {
  const actions: ChatAction[] = [];

  const cleanText = text.replace(makeActionRegex(), (_match, json: string) => {
    try {
      const parsed = JSON.parse(json) as ChatAction;
      if (parsed && typeof parsed.type === 'string') {
        actions.push(parsed);
      }
    } catch (err) {
      console.warn('[ChatActions] Falha ao parsear ação:', json, err);
    }
    // Remover do texto exibido
    return '';
  });

  return { cleanText: cleanText.replaceAll(/\n{3,}/g, '\n\n').trim(), actions };
}

// ─── Action Handlers (extracted to reduce cognitive complexity) ───

type ActionHandler = (action: ChatAction) => string | Promise<string>;

async function handleMcpAdd(action: ChatAction): Promise<string> {
  const { key, url, env } = action as MCPAddAction;
  if (!key || !url) return `mcp_add: parâmetros inválidos (key="${key}", url="${url}")`;
  await useMCPStore.getState().addServer(key, url, env);
  const err = useMCPStore.getState().syncError;
  return err ? `mcp_add "${key}": erro — ${err}` : `mcp_add "${key}": sucesso`;
}

async function handleMcpAddStdio(action: ChatAction): Promise<string> {
  const { key, command, args, env } = action as MCPAddStdioAction;
  if (!key || !command) return `mcp_add_stdio: parâmetros inválidos (key="${key}", command="${command}")`;
  await useMCPStore.getState().addStdioServer(key, command, args, env);
  const err = useMCPStore.getState().syncError;
  return err ? `mcp_add_stdio "${key}": erro — ${err}` : `mcp_add_stdio "${key}": sucesso`;
}

async function handleMcpRemove(action: ChatAction): Promise<string> {
  const { key } = action as MCPRemoveAction;
  if (!key) return 'mcp_remove: key não informada';
  await useMCPStore.getState().removeServer(key);
  return `mcp_remove "${key}": sucesso`;
}

async function handleMcpToggle(action: ChatAction): Promise<string> {
  const { key, enabled } = action as MCPToggleAction;
  if (!key) return 'mcp_toggle: key não informada';
  const server = useMCPStore.getState().servers.find((s) => s.key === key);
  if (!server) return `mcp_toggle: servidor "${key}" não encontrado`;
  if (server.enabled !== enabled) {
    await useMCPStore.getState().toggleServer(key);
  }
  return `mcp_toggle "${key}": ${enabled ? 'ativado' : 'desativado'}`;
}

function handleMcpSessionToggle(action: ChatAction): string {
  const { key, enabled } = action as MCPSessionToggleAction;
  if (!key) return 'mcp_session_toggle: key não informada';
  if (!useFlagsStore.getState().isEnabled(FLAGS.PER_SESSION_CONFIG.key)) {
    return 'mcp_session_toggle: flag de configuração por sessão DESATIVADA — ação ignorada';
  }
  const sessionId = useChatStore.getState().activeSessionId;
  if (!sessionId) return 'mcp_session_toggle: nenhuma sessão ativa';
  const disabled = getSessionDisabledMcpServers(sessionId);
  const isDisabled = disabled.includes(key);
  if (enabled && isDisabled) {
    setSessionDisabledMcpServers(sessionId, disabled.filter((k) => k !== key));
  } else if (!enabled && !isDisabled) {
    setSessionDisabledMcpServers(sessionId, [...disabled, key]);
  }
  trackLog("per_session.mcp_toggled", "INFO", {
    action: enabled ? "enabled" : "disabled",
    server_key: key,
    flow: "chat_action",
  }, sessionId, "per-session");
  trackMetric("per_session.mcp_toggled", "count", 1, {
    action: enabled ? "enabled" : "disabled",
    flow: "chat_action",
  });
  return `mcp_session_toggle "${key}": ${enabled ? 'ativado' : 'desativado'} nesta sessão`;
}

function handleSetModel(action: ChatAction): string {
  const { model } = action as SetModelAction;
  if (!model) return 'set_model: modelo não informado';
  useSettingsStore.getState().setSelectedModel(model);
  return `set_model: alterado para "${model}"`;
}

function handleSetTheme(action: ChatAction): string {
  const { theme } = action as SetThemeAction;
  if (!theme || !['dark', 'light', 'system'].includes(theme)) {
    return `set_theme: tema inválido "${theme}"`;
  }
  useSettingsStore.getState().setTheme(theme);
  return `set_theme: alterado para "${theme}"`;
}

function handleToggleSetting(action: ChatAction): string {
  const { setting, enabled } = action as ToggleSettingAction;
  const store = useSettingsStore.getState();
  const settingMap: Record<string, () => void> = {
    showReasoning: store.toggleShowReasoning,
    showTimestamps: store.toggleTimestamps,
    soundEnabled: store.toggleSound,
    desktopNotifications: store.toggleDesktopNotifications,
  };
  const toggle = settingMap[setting];
  if (!toggle) return `toggle_setting: configuração "${setting}" não reconhecida`;
  const current = store[setting as keyof typeof store];
  if (current !== enabled) toggle();
  return `toggle_setting "${setting}": ${enabled ? 'ativado' : 'desativado'}`;
}

function handleTraitAdd(action: ChatAction): string {
  const { category, label, value, confidence } = action as TraitAddAction;
  if (!label || !value) return 'trait_add: label e value são obrigatórios';
  if (!useSoulStore.getState().autoEvolve) return 'trait_add: auto-evolução desativada pelo usuário';

  const existing = useSoulStore.getState().traits.find(
    (t) => t.label.toLowerCase() === label.toLowerCase(),
  );
  if (existing) {
    useSoulStore.getState().updateTrait(existing.id, {
      value,
      confidence: confidence ?? existing.confidence,
      source: 'auto',
    });
    return `trait_add "${label}": traço já existe, atualizado`;
  }
  useSoulStore.getState().addTrait({
    category: category || 'context',
    label,
    value,
    confidence: confidence ?? 70,
    source: 'auto',
  });
  return `trait_add "${label}": novo traço adicionado (${category || 'context'}, ${confidence ?? 70}%)`;
}

function handleTraitUpdate(action: ChatAction): string {
  const { label, confidence, value } = action as TraitUpdateAction;
  if (!label) return 'trait_update: label é obrigatório';
  if (!useSoulStore.getState().autoEvolve) return 'trait_update: auto-evolução desativada pelo usuário';
  const trait = useSoulStore.getState().traits.find(
    (t) => t.label.toLowerCase() === label.toLowerCase(),
  );
  if (!trait) return `trait_update: traço "${label}" não encontrado`;
  const updates: Record<string, unknown> = { source: 'auto' as const };
  if (confidence !== undefined) updates.confidence = Math.max(0, Math.min(100, confidence));
  if (value !== undefined) updates.value = value;
  useSoulStore.getState().updateTrait(trait.id, updates);
  const confidencePart = confidence !== undefined ? `confiança → ${confidence}%` : '';
  const valuePart = value ? `, valor → "${value.slice(0, 50)}..."` : '';
  return `trait_update "${label}": atualizado (${confidencePart}${valuePart})`;
}

function handlePreferenceAdd(action: ChatAction): string {
  const { key, value, category } = action as PreferenceAddAction;
  if (!key || !value) return 'preference_add: key e value são obrigatórios';
  if (!useSoulStore.getState().autoEvolve) return 'preference_add: auto-evolução desativada pelo usuário';

  const existing = useSoulStore.getState().preferences.find(
    (p) => p.key.toLowerCase() === key.toLowerCase(),
  );
  if (existing) {
    useSoulStore.getState().updatePreference(existing.id, { value });
    return `preference_add "${key}": preferência já existe, valor atualizado`;
  }
  useSoulStore.getState().addPreference({
    key,
    value,
    category: category || 'behavior',
  });
  return `preference_add "${key}": nova preferência adicionada`;
}

/** Registry of action type → handler function. */
const ACTION_HANDLERS: Record<string, ActionHandler> = {
  mcp_add: handleMcpAdd,
  mcp_add_stdio: handleMcpAddStdio,
  mcp_remove: handleMcpRemove,
  mcp_toggle: handleMcpToggle,
  mcp_session_toggle: handleMcpSessionToggle,
  set_model: handleSetModel,
  set_theme: handleSetTheme,
  toggle_setting: handleToggleSetting,
  trait_add: handleTraitAdd,
  trait_update: handleTraitUpdate,
  preference_add: handlePreferenceAdd,
};

// ─── Executor ─────────────────────────────────────────────────────

async function executeAction(action: ChatAction): Promise<string> {
  const handler = ACTION_HANDLERS[action.type];
  if (!handler) return `Ação desconhecida: ${action.type}`;
  return await handler(action);
}

// ─── API pública ──────────────────────────────────────────────────

/**
 * Processa o texto completo de uma mensagem do AI:
 * 1. Extrai ações embutidas (<!--shadow-action:...-->)
 * 2. Executa cada ação sequencialmente
 * 3. Retorna o texto limpo (sem os comentários de ação)
 *
 * Chamado pelo chatStore no onTextDone.
 */
export async function processAndStripActions(text: string): Promise<string> {
  const { cleanText, actions } = extractActions(text);

  if (actions.length > 0) {
    console.log(`[ChatActions] ${actions.length} ação(ões) detectada(s)`);

    for (const action of actions) {
      try {
        const result = await executeAction(action);
        console.log(`[ChatActions] ${result}`);
      } catch (err) {
        console.error(`[ChatActions] Erro ao executar ${action.type}:`, err);
      }
    }
  }

  return cleanText;
}

/**
 * Verifica se um texto contém ações embutidas (sem executá-las).
 * Útil para o sanitizeStreamContent evitar exibir ações parciais.
 */
export function hasEmbeddedActions(text: string): boolean {
  return makeActionRegex().test(text);
}

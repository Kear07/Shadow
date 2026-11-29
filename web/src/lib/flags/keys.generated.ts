/**
 * ⚠️  AUTO-GENERATED — DO NOT EDIT MANUALLY
 *
 * Generated from ghost-server/internal/flags/flags.go by scripts/gen-flag-keys.mjs
 * Run: node scripts/gen-flag-keys.mjs  (or make gen-flags)
 *
 * This file is the frontend source of truth for Houston flag definitions.
 * It mirrors the Go registeredFlags slice exactly.
 */

// ─── Definition ────────────────────────────────────────────────────────────────

export interface FlagDefinition {
  /** Key in Houston (e.g. shadow_is_enable_...) */
  readonly key: string;
  /** Default value in code ("true", "false", "dark", etc.) */
  readonly defaultValue: string;
  /** Description for logs/debug */
  readonly description: string;
}

// ─── Registered flags — auto-generated from Go ──────────────────────────────

export const FLAGS = {
  LOG_FILES_IN_SETTINGS: {
    key: "shadow_is_enable_log_files_in_settings",
    defaultValue: 'false',
    description: "Toggle 'Salvar logs em arquivo' em Settings > Avançado > Diagnóstico",
  },
  DEBUG_PANEL_IN_SETTINGS: {
    key: "shadow_is_enable_debug_panel_in_settings",
    defaultValue: 'true',
    description: "Toggle 'Painel de debug' em Settings > Avançado > Diagnóstico",
  },
  INVOKE_AGENT: {
    key: "shadow_is_enable_invoke_agent",
    defaultValue: 'true',
    description: "Invoke tool — agentes delegados com SubAgentCard dedicado",
  },
  HEARTBEAT: {
    key: "shadow_is_enable_heartbeat",
    defaultValue: 'false',
    description: "Exibe tab Heartbeat em Settings e aba Heartbeat na sidebar",
  },
  DELEGATE_AGENT: {
    key: "shadow_is_enable_delegate_agent",
    defaultValue: 'false',
    description: "Delegate tool — delegação assíncrona a agentes com confirmação do usuário",
  },
  SSO: {
    key: "shadow_is_enable_sso",
    defaultValue: 'false',
    description: "Login SSO via Google OAuth 2.0 (gate screen + badge)",
  },
  EXTENDED_CONTEXT: {
    key: "shadow_is_enable_extended_context",
    defaultValue: 'false',
    description: "Claude 4.6 — contexto 1M tokens e output 128K tokens",
  },
  CONNECTORS: {
    key: "shadow_is_enable_connectors",
    defaultValue: 'false',
    description: "Exibe painel de Conectores na sidebar com catálogo de conectores oficiais",
  },
  CONNECTORS_CATALOG: {
    key: "shadow_connectors_catalog",
    defaultValue: '[{"id":"atlassian","name":"Atlassian","description":"Acesse Jira e Confluence diretamente do Shadow.","mcpServerKey":"atlassian","category":"service","authType":"oauth2"},{"id":"playwright","name":"Navegador Web","description":"Permite ao agent navegar páginas, preencher formulários, tirar screenshots e interagir com sites.","mcpServerKey":"playwright","category":"tool","authType":"none"}]',
    description: "Catálogo de conectores oficiais (JSON array). Houston é a única fonte de verdade.",
  },
  BASH_SAFETY_CONFIG: {
    key: "shadow_bash_safety_config",
    defaultValue: '',
    description: "Remote config JSON com hard-block patterns extras via Houston",
  },
  IMAGE_COMPRESSION: {
    key: "shadow_is_enable_image_compression",
    defaultValue: 'false',
    description: "Compressão eager de imagens no attach — resize + JPEG q85 via ghost-server",
  },
  SKILL_LAZY_LOADING: {
    key: "shadow_is_enable_skill_lazy_loading",
    defaultValue: 'false',
    description: "Skills Lazy Loading — catálogo leve no system prompt + load_skill on-demand",
  },
  COMPACTION_V2: {
    key: "shadow_is_enable_compaction_v2",
    defaultValue: 'false',
    description: "Compactação v2: threshold 0.90, charsPerToken=4, anchor de intent, mensagens recentes (NITRO-198)",
  },
  AGENTS_COMPACT_SIDEBAR: {
    key: "shadow_is_enable_agents_compact_sidebar",
    defaultValue: 'false',
    description: "Sidebar de agentes compacta — auto-collapse, pin toggle, status inline",
  },
  PER_SESSION_CONFIG: {
    key: "shadow_is_enable_per_session_config",
    defaultValue: 'false',
    description: "Per-session config — thinking budget, MCP servers e skills independentes por chat",
  },
  BANNED_PLUGINS: {
    key: "shadow_banned_plugins",
    defaultValue: '[]',
    description: "Lista JSON de IDs de plugins banidos remotamente. Ex: [\"plugin-a\", \"plugin-b\"]",
  },
  PLUGIN_UPDATE_BANNER: {
    key: "shadow_is_enable_plugin_update_banner",
    defaultValue: 'true',
    description: "Banner de notificação de update de plugins no chat",
  },
  FLAGS_OVERRIDE: {
    key: "shadow_is_enable_flags_override",
    defaultValue: 'false',
    description: "Override manual de feature flags no painel de Settings > Avançado (dev/debug)",
  },
  MODEL_UI_TIERS: {
    key: "shadow_is_enable_model_ui_tiers",
    defaultValue: 'false',
    description: "Seletor de modelos por tiers (Avançado/Dia a Dia/Básico) substituindo dropdown simples",
  },
  MODEL_TIERS_CONFIG: {
    key: "shadow_model_tiers_config",
    defaultValue: '[{"id":"advanced","label":"Avançado","icon":"brain","description":"Thinking, tarefas complexas","tags":["thinking"],"models":["claude-opus-4.6","claude-opus-4","claude-sonnet-4-5","gpt-5.2","gpt-5.3","gpt-5.4","gpt-o3","gpt-o3-mini","gemini-3.1-pro"]},{"id":"daily","label":"Dia a Dia","icon":"gauge","description":"Equilíbrio velocidade/qualidade","tags":[],"models":["claude-sonnet-4.6","gpt-4.1","gpt-4o","gpt-5.1-codex","gpt-5","gemini-3-flash","grok-code-fast-1","kimi-k2-5","qwen3-32b"]},{"id":"basic","label":"Básico","icon":"rabbit","description":"Ultra-rápido, tarefas simples","tags":["fast"],"models":["claude-haiku-4.5","gpt-4.1-nano","gpt-4.1-mini","gpt-5-nano","gpt-5-mini"]}]',
    description: "Configuração dos tiers de modelo (JSON array). Houston é a única fonte de verdade.",
  },
  FORK_SESSION: {
    key: "shadow_is_enable_fork_session",
    defaultValue: 'false',
    description: "Sessão derivada — criar conversa a partir de uma mensagem do assistente",
  },
  COPILOT_SDK: {
    key: "shadow_is_enable_copilot_sdk",
    defaultValue: 'false',
    description: "Provider Copilot SDK — usa CLI do Copilot via JSON-RPC em vez de HTTP direto",
  },
  SECURITY_AUDIT: {
    key: "shadow_is_enable_security_audit",
    defaultValue: 'true',
    description: "Security audit pipeline — captura tool executions e envia pro Splunk HEC",
  },
  WORKFLOW: {
    key: "shadow_is_enable_workflow",
    defaultValue: 'false',
    description: "Exibe aba Workflows na sidebar com builder de pipelines multi-agente",
  },
  CONCURRENCY_CONFIG: {
    key: "shadow_concurrency_config",
    defaultValue: '{"sqlite_max_open_conns":12,"sqlite_busy_timeout_ms":10000,"provider_sem_total":40,"provider_sem_reserved":10}',
    description: "Configuração de concorrência — SQLite pool, busy timeout e semáforo LLM (JSON). Restart necessário.",
  },
  BACKUP: {
    key: "shadow_is_enable_backup",
    defaultValue: 'false',
    description: "Backup/restore via Google Drive (requer SSO ativo)",
  },
  CRONJOBS: {
    key: "shadow_is_enable_cronjobs",
    defaultValue: 'false',
    description: "Exibe aba Tarefas Agendadas na sidebar com cronjobs de agentes",
  },
  CONVERSATIONS_MULTI_AGENT: {
    key: "shadow_is_enable_conversations_multi_agent",
    defaultValue: 'false',
    description: "Labels multi-agente na sidebar",
  },
} as const satisfies Record<string, FlagDefinition>;

// ─── Enum type (union) ───────────────────────────────────────────────────────

/**
 * Union type of all registered flag keys.
 * Using this type instead of string ensures at compile-time that the flag exists.
 */
export type FlagKey = (typeof FLAGS)[keyof typeof FLAGS]["key"];

// ─── Derived helpers ────────────────────────────────────────────────────────

/** Map key → FlagDefinition for O(1) lookup. */
export const FLAG_DEFINITION_MAP: ReadonlyMap<string, FlagDefinition> = new Map(
  Object.values(FLAGS).map((fd) => [fd.key, fd]),
);

/**
 * Resolves the default of a flag by its Houston key.
 * Returns empty string if the flag is not registered.
 */
export function resolveDefault(key: FlagKey): string {
  return FLAG_DEFINITION_MAP.get(key)?.defaultValue ?? "";
}

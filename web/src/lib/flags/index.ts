// flags/index.ts — stub no-op para Shadow (Houston feature flags removido)
// Todas as features estão habilitadas por padrão.


type FlagDef = { key: string };

export const FLAGS: Record<string, FlagDef> = {
  BACKUP:                  { key: 'shadow_is_enable_backup' },
  BANNED_PLUGINS:          { key: 'shadow_is_enable_banned_plugins' },
  CONNECTORS:              { key: 'shadow_is_enable_connectors' },
  CONNECTORS_CATALOG:      { key: 'shadow_is_enable_connectors_catalog' },
  DEBUG_PANEL_IN_SETTINGS: { key: 'shadow_is_enable_debug_panel_in_settings' },
  FORK_SESSION:            { key: 'shadow_is_enable_fork_session' },
  HEARTBEAT:               { key: 'shadow_is_enable_heartbeat' },
  IMAGE_COMPRESSION:       { key: 'shadow_is_enable_image_compression' },
  INVOKE_AGENT:            { key: 'shadow_is_enable_invoke_agent' },
  LOG_FILES_IN_SETTINGS:   { key: 'shadow_is_enable_log_files_in_settings' },
  MODEL_TIERS_CONFIG:      { key: 'shadow_is_enable_model_tiers_config' },
  MODEL_UI_TIERS:          { key: 'shadow_is_enable_model_ui_tiers' },
  PER_SESSION_CONFIG:      { key: 'shadow_is_enable_per_session_config' },
  PLUGIN_UPDATE_BANNER:    { key: 'shadow_is_enable_plugin_update_banner' },
  SOME_LIMIT:              { key: 'shadow_some_limit' },
  WORKFLOW:                { key: 'shadow_is_enable_workflow' },
  CRONJOBS:                { key: 'shadow_is_enable_cronjobs' },
  CONVERSATIONS_MULTI_AGENT: { key: 'shadow_is_enable_conversations_multi_agent' },
};

export function useFlag(_key: string): boolean { return true; }
export function subscribeToFlag(_key: string, _cb: (v: boolean) => void): () => void { return () => {}; }
export function subscribeToBoolFlag(_key: string, _cb: (v: boolean) => void): () => void { return () => {}; }
export function getFlag(_key: string): boolean { return true; }

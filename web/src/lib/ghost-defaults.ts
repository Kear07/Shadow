/**
 * Defaults do Wolf — Tipos de configuração e conteúdo do AGENTS.md.
 *
 * Permissões são gerenciadas exclusivamente pelo ghost-server — o chat app
 * não define defaults nem exibe UI para alterá-las.
 * Skills são gerenciadas via endpoints dedicados /skills/*.
 */

// ─── Tipos ────────────────────────────────────────────────────────

/** Estrutura completa do ghost config (formato real do ghost-server) */
export interface WolfConfig {
  $schema?: string;
  /** Provider de AI (string, ex: "github-copilot") */
  provider?: string;
  /** Modelo padrão (ex: "github-copilot/claude-sonnet-4.6") */
  model?: string;
  /** Permissões (gerenciadas pelo ghost-server, não pelo chat app) */
  permission?: Record<string, unknown>;
  /** Servidores MCP configurados */
  mcp?: Record<string, unknown>;
  /** Skills config (disabled list — gerenciado pelo backend) */
  skills?: { disabled?: string[] };
  /** Prompt de compactação customizado */
  compactPrompt?: string;
  /** Heartbeat configuration (proactive agent heartbeat system) */
  heartbeat?: HeartbeatConfig;
  [key: string]: unknown;
}

/** Configuração do heartbeat proativo do agente */
export interface HeartbeatConfig {
  /** Se o heartbeat está ativo (default: false) */
  enabled: boolean;
  /** Intervalo entre heartbeats: "15m", "30m", "1h", "2h", "4h" (default: "4h") */
  interval: string;
  /** Prompt customizado para o heartbeat (override) */
  prompt?: string;
  /** Modelo override (usar modelo mais barato para economizar tokens) */
  model?: string;
  /** Whitelist de model IDs exibidos no seletor da UI (ex: ["github-copilot/claude-haiku-4.5"]) */
  allowedModels?: string[];
  /** Max chars após strip do HEARTBEAT_OK antes de suprimir (default: 300) */
  ackMaxChars: number;
  /** Restrição de horário ativo */
  activeHours?: ActiveHoursConfig;
}

/** Restrição de horário ativo para heartbeats */
export interface ActiveHoursConfig {
  /** Horário de início no formato HH:MM (ex: "08:00") */
  start: string;
  /** Horário de fim no formato HH:MM (ex: "22:00") */
  end: string;
  /** Timezone IANA (ex: "America/Sao_Paulo"), fallback para UTC */
  timezone: string;
}

/** Status do heartbeat retornado pelo GET /heartbeat/status */
export interface HeartbeatStatus {
  enabled: boolean;
  interval: string;
  nextRun?: string;
  lastRun?: HeartbeatRun;
  config: HeartbeatConfig;
  checklist: ChecklistItem[];
  /** Preenchido quando heartbeat foi auto-desligado (ex: "confused-auto-disable") */
  disabledReason?: string;
}

/** Single item in the HEARTBEAT.md checklist */
export interface ChecklistItem {
  text: string;
  enabled: boolean;
}

/** Registro de uma execução de heartbeat */
export interface HeartbeatRun {
  id: string;
  timestamp: string;
  result: 'ok' | 'alerted' | 'skipped' | 'error' | 'confused';
  skipReason?: string;
  /** Mensagem do alerta ou erro entregue ao usuário */
  message?: string;
  durationMs: number;
  sessionId?: string;
  /** Modelo usado na execução (ex: "anthropic/claude-haiku-4-5") */
  model?: string;
  /** Total de tokens de input consumidos */
  tokensInput?: number;
  /** Total de tokens de output gerados */
  tokensOutput?: number;
  /** Tokens lidos do cache (prompt caching) */
  cacheReadTokens?: number;
}

// ─── Config padrão ───────────────────────────────────────────────

/**
 * Config padrão completa do ghost-server (sem permissões — gerenciadas pelo server).
 */
export const DEFAULT_WOLF_CONFIG: WolfConfig = {
  $schema: 'https://opencode.ai/config.json',
  provider: 'github-copilot',
  model: 'github-copilot/claude-sonnet-4.6',
};

// ─── AGENTS.md padrão ────────────────────────────────────────────

/**
 * Conteúdo padrão do AGENTS.md global (~/.config/ghost/AGENTS.md).
 *
 * System prompt base para o agente — comportamento, idioma, formato de commits.
 * Inspirado em boas práticas de agentes de código, adaptado para Wolf.
 */
export const DEFAULT_AGENTS_MD = `# Regras Globais

## Idioma

- Sempre responda em **Portugues Brasileiro (pt-BR)**.
- Todas as mensagens, explicacoes, comentarios e interacoes devem ser em portugues.

## Commits - Conventional Commits em Portugues

Ao criar commits, siga rigorosamente a especificacao **Conventional Commits** com mensagens em portugues.

### Formato

\`\`\`
<tipo>[escopo opcional]: <descricao>

[corpo opcional]

[rodape opcional]
\`\`\`

### Tipos permitidos

| Tipo       | Quando usar                                                        |
| ---------- | ------------------------------------------------------------------ |
| \`feat\`     | Nova funcionalidade                                                |
| \`fix\`      | Correcao de bug                                                    |
| \`docs\`     | Alteracoes em documentacao                                         |
| \`style\`    | Formatacao, ponto e virgula faltando, etc (sem mudanca de logica)  |
| \`refactor\` | Refatoracao de codigo (sem nova funcionalidade nem correcao de bug)|
| \`perf\`     | Melhoria de performance                                            |
| \`test\`     | Adicao ou correcao de testes                                       |
| \`build\`    | Mudancas no sistema de build ou dependencias externas              |
| \`ci\`       | Mudancas em configuracoes de CI/CD                                 |
| \`chore\`    | Tarefas de manutencao que nao alteram codigo de producao           |
| \`revert\`   | Reversao de um commit anterior                                     |

### Regras

- O **tipo** e o **escopo** devem ser em ingles (sao convencoes universais).
- A **descricao**, o **corpo** e o **rodape** devem ser em **portugues**.
- A descricao deve ser concisa (max ~72 caracteres), iniciando com letra minuscula e sem ponto final.
- Use o corpo para explicar o "porque" da mudanca quando necessario.
- Referencia issues no rodape quando aplicavel (ex: \`Refs: #123\`).
- Para mudancas que quebram compatibilidade, adicione \`BREAKING CHANGE:\` no rodape.

### Exemplos

\`\`\`
feat(auth): adicionar autenticacao via OAuth

Implementa o fluxo de autenticacao OAuth2 com Google e GitHub
para permitir login social dos usuarios.

Refs: #45
\`\`\`

\`\`\`
fix(ui): corrigir alinhamento do botao no Safari
\`\`\`

\`\`\`
docs: atualizar README com instrucoes de instalacao
\`\`\`

\`\`\`
chore(deps): atualizar dependencias para versoes mais recentes
\`\`\`

\`\`\`
refactor(api): simplificar logica de validacao de tokens

A validacao anterior usava multiplas chamadas desnecessarias.
Agora utiliza uma unica verificacao centralizada.
\`\`\`
`;

// ─── Cronjobs ───────────────────────────────────────────────────

/** A scheduled agent task with a cron expression */
export interface Cronjob {
  id: string;
  name: string;
  agentId: string;
  prompt: string;
  // Cron expression (e.g. "0 9 * * *", "*/10 * * * *", "@every 30m")
  schedule: string;
  /** IANA timezone (default: "America/Sao_Paulo") */
  timezone: string;
  enabled: boolean;
  /** Optional model override ("provider/model" or just "model") */
  model?: string;
  /** Timeout in seconds (default: 600) */
  maxDurationS: number;
  createdAt: string;
  updatedAt: string;
}

/** Enriched cronjob with agent metadata and run info */
export interface CronjobStatus extends Cronjob {
  agentName?: string;
  agentEmoji?: string;
  lastRun?: CronjobRun;
  nextRun?: string;
}

/** A single execution record of a cronjob */
export interface CronjobRun {
  id: string;
  cronjobId: string;
  sessionId?: string;
  status: "running" | "completed" | "error" | "timeout" | "skipped";
  skipReason?: string;
  resultSummary?: string;
  tokensInput: number;
  tokensOutput: number;
  durationMs: number;
  startedAt: string;
  finishedAt?: string;
}

/** Payload for creating a cronjob */
export interface CreateCronjobInput {
  name: string;
  agentId: string;
  prompt: string;
  schedule: string;
  timezone?: string;
  enabled?: boolean;
  model?: string;
  maxDurationS?: number;
}

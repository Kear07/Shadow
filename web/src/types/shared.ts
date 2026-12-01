// Tipos do chat - mensagens, ações, streaming

/** Mensagem de reply — referência a uma mensagem anterior */
export interface ReplyReference {
  messageId: string;
  content: string; // preview do conteúdo (truncado)
  role: 'user' | 'assistant';
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: string;
  actions?: ChatAction[];
  quickActions?: ChatQuickAction[];
  isStreaming?: boolean;
  toolSteps?: ToolStep[];
  /** Conteúdo de thinking/reasoning do modelo (exibido em bloco colapsável) */
  thinkingContent?: string;
  /** Referência a mensagem sendo respondida (reply) */
  replyTo?: ReplyReference;
  /** Se a mensagem está marcada como favorita/bookmark */
  bookmarked?: boolean;
  /** Reações do usuário na mensagem */
  reactions?: MessageReaction[];
  /** Anexos de arquivo na mensagem */
  attachments?: FileAttachment[];
  /** Pergunta pendente associada a esta mensagem (renderizada inline) */
  pendingQuestion?: QuestionRequest;
  /** Indica que a mensagem foi compactada (não está mais no contexto do modelo) */
  compacted?: boolean;
  /** ID do agent que gerou esta mensagem (Wave 1 — attribution) */
  agentId?: string;
  /** Nome do agent para exibição (denormalizado para funcionar com agents archived) */
  agentName?: string;
  /** Emoji do agent para exibição (denormalizado) */
  agentEmoji?: string;
  /** Categoria do erro quando a mensagem contém um erro (e.g. "auth", "rate_limit", "stream") */
  errorCategory?: string;
  /** Detalhe técnico do erro (exibido colapsado na UI) */
  errorDetail?: string;
  // ── Metadados por mensagem (populados pelo servidor) ────────────────
  /** Modelo que gerou esta resposta (ex: "anthropic/claude-sonnet-4-20250514") */
  modelId?: string;
  /** Provider que gerou esta resposta (ex: "copilot", "anthropic") */
  providerId?: string;
  /** Tempo de resposta do LLM em milissegundos */
  durationMs?: number;
  /** Time to first token in ms — measured by the CLI, excludes pipeline overhead */
  ttftMs?: number;
  /** Average latency between tokens in ms — streaming smoothness indicator */
  interTokenLatencyMs?: number;
  /** Diretório de trabalho usado pelo engine ao gerar esta mensagem */
  workingDirectory?: string;
  /** Detalhamento de uso de tokens */
  tokens?: {
    input: number;
    output: number;
    reasoning: number;
    total: number;
    cache?: { read: number; write: number };
  };
  /** Custo estimado em USD */
  cost?: number;
}

export interface ChatAction {
  type: string;
  params: Record<string, unknown>;
  result?: { success: boolean; message: string };
}

export interface ChatQuickAction {
  type: string;
  label: string;
  url?: string;
  taskId?: string;
}

export interface ToolStep {
  id: string;
  toolName: string;
  status: 'running' | 'completed' | 'error';
  args?: Record<string, unknown>;
  result?: string;
  error?: string;
  startedAt: string;
  completedAt?: string;
  /** Metadata extra do SDK (ex: servidor MCP de origem, título) */
  metadata?: Record<string, unknown>;
  /** ID da sessão filha criada por este tool step (para tools tipo task/subagent) */
  childSessionId?: string;
  /** tool_call_id do LLM — usado para vincular ToolStep → ChildSession diretamente */
  toolCallId?: string;
}

// ─── Reações e Favoritos ────────────────────────────────────────────

/** Reação do usuário em uma mensagem */
export interface MessageReaction {
  type: 'thumbs_up' | 'thumbs_down' | 'heart' | 'laugh' | 'thinking' | 'fire';
  timestamp: string;
}

// ─── Anexos de Arquivo ──────────────────────────────────────────────

/** Anexo de arquivo em uma mensagem */
export interface FileAttachment {
  id: string;
  name: string;
  size: number;
  type: string; // MIME type
  /** Conteúdo do arquivo: path absoluto, data-url, ou texto inline */
  content?: string;
  /** Indica o que `content` representa: path (file/dir no disco), data-url, ou inline text */
  contentKind?: "path" | "data-url" | "inline";
  /** URL de preview (para imagens) */
  previewUrl?: string;
  /** true enquanto a imagem está sendo comprimida no backend (eager compression) */
  compressing?: boolean;
  /** Tamanho em bytes após compressão (undefined = sem compressão) */
  compressedSize?: number;
}

// ─── Question/Option (perguntas interativas do modelo) ──────────────────

/** Opção de resposta em uma pergunta interativa */
export interface QuestionOption {
  label: string;
  description: string;
}

/** Info de uma pergunta individual */
export interface QuestionInfo {
  question: string;
  header: string;
  options: QuestionOption[];
  multiple?: boolean;
  custom?: boolean;
}

/** Request completo de pergunta vindo via SSE */
export interface QuestionRequest {
  id: string;
  sessionID: string;
  questions: QuestionInfo[];
  tool?: { messageID: string; callID: string };
  /** Timestamp client-side para tracking de TTL (definido em onQuestionAsked) */
  receivedAt?: number;
}

// ─── Delegate (delegação assíncrona) ────────────────────────────────

/** Info do agente proposto para delegação */
export interface DelegateAgentInfo {
  id: string;
  name: string;
  emoji: string;
  avatar?: string;
  role: string;
}

/** Proposta de delegação vinda via SSE */
export interface DelegateProposal {
  id: string;
  sessionID: string;
  agent: DelegateAgentInfo;
  description: string;
  reason?: string;
  prompt?: string;
  /** Timestamp client-side para tracking de TTL */
  receivedAt?: number;
}

// ─── Todo/Task (lista de tarefas do modelo) ─────────────────────────────

/** Item de todo/tarefa do modelo */
export interface TodoItem {
  id: string;
  content: string;
  status: 'pending' | 'in_progress' | 'completed' | 'cancelled';
  priority: 'high' | 'medium' | 'low';
}

// ─── MCP Configuration ──────────────────────────────────────────────

/** Status de conexão de um servidor MCP */
export type MCPConnectionStatus = 'connected' | 'disconnected' | 'error' | 'connecting';

/** Configuração de um servidor MCP */
export interface MCPServerConfig {
  id: string;
  name: string;
  type: 'remote' | 'local' | 'stdio';
  url?: string; // Para type 'remote'
  command?: string; // Para type 'stdio'
  args?: string[]; // Para type 'stdio'
  env?: Record<string, string>; // Para type 'stdio'
  headers?: Record<string, string>; // Para type 'remote' (HTTP headers)
  enabled: boolean;
  description?: string;
  /** Status de conexão atual */
  status?: MCPConnectionStatus;
  /** Ferramentas disponíveis neste servidor */
  tools?: MCPToolInfo[];
}

/** Info de uma ferramenta MCP disponível */
export interface MCPToolInfo {
  name: string;
  description: string;
  category?: string;
  /** JSON Schema dos parâmetros de input da ferramenta */
  inputSchema?: Record<string, unknown>;
}

/** Health enriquecido de um servidor MCP (GET /mcp/health) */
export interface MCPServerHealth {
  key: string;
  status: 'connected' | 'connecting' | 'disconnected' | 'error' | 'auth_required';
  error?: string;
  /** OAuth authorization URL — present when status is 'auth_required' */
  authUrl?: string;
  serverName?: string;
  version?: string;
  toolCount: number;
  enabled: boolean;
}

/** Tools agrupadas por servidor MCP (GET /mcp/tools) */
export interface MCPServerTools {
  key: string;
  serverName?: string;
  version?: string;
  status: 'connected' | 'connecting' | 'disconnected' | 'error';
  tools: MCPToolInfo[];
}

// ─── Skills (habilidades do agent) ───────────────────────────────────

// ─── Soul/Personality System ─────────────────────────────────────────

/** Traço de personalidade com nível de confiança */
export interface PersonalityTrait {
  id: string;
  category: 'personality' | 'preferences' | 'style' | 'principles' | 'context';
  label: string;
  value: string;
  confidence: number; // 0-100, o quão consolidado é esse traço
  source: 'user' | 'auto' | 'inferred'; // quem definiu
  createdAt: string;
  updatedAt: string;
}

/** Preferência do usuário sobre o agent */
export interface UserPreference {
  id: string;
  key: string;
  value: string;
  category: 'communication' | 'code_style' | 'workflow' | 'behavior';
}

/** Configuração completa da personalidade */
export interface PersonalityConfig {
  traits: PersonalityTrait[];
  preferences: UserPreference[];
  /** Nome customizado para o agent */
  agentName: string;
  /** Prompt de personalidade adicional */
  customPrompt: string;
  /** Se auto-evolução está ativa */
  autoEvolve: boolean;
}

// ─── Child Sessions (sub-agents spawned pelo tool Task) ──────────────

/** Info de uma sessão filha criada por um sub-agent via tool Task */
export interface ChildSessionInfo {
  /** ID da sessão filha (ghost-server session ID) */
  sessionId: string;
  /** ID da sessão pai que spawnou esta sessão */
  parentSessionId: string;
  /** Descrição do task (extraída do args do tool) */
  description: string;
  /** Tipo/nome do agent (ex: "general", "explore") */
  agent: string;
  /** Status operacional atual */
  status: 'running' | 'completed' | 'error' | 'idle';
  /** Contagem de mensagens recebidas nesta sessão */
  messageCount: number;
  /** Contagem de tool calls executados */
  toolCount: number;
  /** Timestamp da última atividade */
  lastActivity?: string;
  /** ID do tool step pai que criou esta sessão (para linkagem no UI) */
  parentToolStepId?: string;
  /** Unix ms when the sub-agent finished (idle/completed/error). Used for auto-expire. */
  completedAt?: number;
  /** Agent ID when the sub-agent was delegated to a specific agent persona */
  agentId?: string;
  /** Agent display name (e.g. "Oráculo dos Sistemas") */
  agentName?: string;
  /** Agent emoji (e.g. "🏛️") */
  agentEmoji?: string;
  /** Agent avatar URL (e.g. "/images/agents/18-software-architect.png") */
  agentAvatar?: string;
  /** LLM's tool_call_id that originated this child session — used to directly
   *  link ToolStep → ChildSession without description-based fallback matching. */
  toolCallId?: string;
  /** Agent metadata when invoked via the `invoke` tool */
  agentInfo?: {
    id: string;
    name: string;
    emoji: string;
    role?: string;
    avatar?: string;
  };

  // ── Tool step activity (for real-time activity line in SubAgentCard) ──

  /** Name of the last/current tool (e.g. "bash", "read", "grep") */
  lastToolName?: string;
  /** Status of the last/current tool step */
  lastToolStatus?: 'running' | 'completed' | 'error';
  /** Parsed args of the last/current tool step — used by getToolSummary for descriptive labels */
  lastToolArgs?: Record<string, unknown>;

  /** Accumulated completed tool entries — shown as inline chips in SubAgentCard activity line */
  completedTools?: CompletedToolEntry[];
}

/** A completed tool step entry for the activity line history */
export interface CompletedToolEntry {
  /** Normalized tool name */
  name: string;
  /** Tool args for descriptive label */
  args?: Record<string, unknown>;
  /** "completed" or "error" */
  status: 'completed' | 'error';
}

// ─── Command Palette / Shortcuts ─────────────────────────────────────

/** Comando disponível na command palette */
export interface PaletteCommand {
  id: string;
  label: string;
  description?: string;
  shortcut?: string; // ex: "Ctrl+K"
  category: 'navigation' | 'action' | 'settings' | 'session' | 'session-action' | 'tools';
  action: () => void;
  icon?: string;
}

// ─── Chat Statistics ─────────────────────────────────────────────────


// ─── Message Search ──────────────────────────────────────────────────

// ─── Export ──────────────────────────────────────────────────────────

/** Formato de exportação de conversa */
export type ExportFormat = 'markdown' | 'json' | 'txt' | 'html';

/** Opções de exportação */
export interface ExportOptions {
  format: ExportFormat;
  includeToolSteps: boolean;
  includeTimestamps: boolean;
  includeThinking: boolean;
  sessionIds?: string[]; // se vazio, exporta a sessão atual
}

// ─── Message Templates / Quick Prompts ───────────────────────────────

/** Template de mensagem rápida */
export interface QuickPrompt {
  id: string;
  label: string;
  prompt: string;
  category: 'code' | 'debug' | 'explain' | 'refactor' | 'test' | 'review' | 'custom';
  icon?: string;
  /** Número de vezes que foi usado */
  usageCount: number;
}

// ─── Snippet Library ─────────────────────────────────────────────────


// ─── AI Provider (interface agnóstica ao CLI) ───────────────────────────

/** Configuração de modelo para o provider */
export interface AIModelConfig {
  providerID: string;
  modelID: string;
}

/** Resultado de criação/retorno de sessão */
export interface AISession {
  id: string;
  title: string;
  createdAt: number;
  /** Provider associado à sessão (ex: "github-copilot", "anthropic") */
  providerID?: string;
  /** Modelo associado à sessão (ex: "claude-opus-4.6") */
  modelID?: string;
  /** JSON string com config do agente customizado (legacy — deprecated in Wave 1) */
  agentConfig?: string;
  /** Server-side agents linked to this session via pivot table (Wave 1+) */
  agents?: SessionAgent[];
}

/** Callback de eventos do provider durante streaming */
export interface AIStreamCallbacks {
  onTextDelta: (messageId: string, delta: string) => void;
  onTextDone: (messageId: string, fullText: string) => void;
  /** Delta incremental de thinking/reasoning do modelo */
  onThinkingDelta: (messageId: string, delta: string) => void;
  onToolStart: (messageId: string, step: ToolStep) => void;
  onToolUpdate: (messageId: string, step: ToolStep) => void;
  onError: (messageId: string, error: string, errorCategory?: string) => void;
  onStatusChange: (sessionId: string, status: 'idle' | 'busy' | 'retry') => void;
  /** Engine está retentando silenciosamente após erro recuperável do modelo */
  onRetrying: (attempt: number, maxAttempts: number, reason: string) => void;
  /** Pergunta interativa recebida do modelo */
  onQuestionAsked: (question: QuestionRequest) => void;
  /** Pergunta resolvida (respondida ou rejeitada) */
  onQuestionResolved: (requestId: string) => void;
  /** Proposta de delegação recebida do modelo */
  onDelegateProposed: (proposal: DelegateProposal) => void;
  /** Lista de todos/tarefas atualizada */
  onTodoUpdated: (sessionId: string, todos: TodoItem[]) => void;
  /** Sessão mudou de status busy/idle (para tracking global) */
  onSessionBusyChange: (sessionId: string, isBusy: boolean) => void;
  /** Sessão recebeu novo conteúdo (para tracking de não-lidas) */
  onSessionNewContent: (sessionId: string) => void;
  /** Sessão filha foi criada por um sub-agent (tool Task) */
  onChildSessionCreated: (info: ChildSessionInfo) => void;
  /** Sessão filha teve atualização de estado (contadores, status, lastActivity) */
  onChildSessionUpdate: (sessionId: string, updates: Partial<ChildSessionInfo>) => void;
  /** Session context usage updated (estimated tokens / limit). */
  onContextUsage: (sessionId: string, info: { estimatedTokens: number; contextLimit: number; usage: number; messageCount: number; breakdown?: { conversation: number; system: number; toolDefs: number }; model?: string }) => void;
  /** Copilot SDK quota usage updated. */
  onQuotaUsage: (sessionId: string, info: { usedRequests: number; remainingPct: number; resetDate: string; isUnlimited: boolean }) => void;
  /** End-of-session summary (from SDK session.shutdown event). */
  onSessionSummary: (sessionId: string, summary: {
    shutdownType: string;
    totalAPIDurationMs: number;
    totalPremiumRequests: number;
    models: Record<string, {
      requests: number;
      cost: number;
      inputTokens: number;
      outputTokens: number;
      cacheReadTokens: number;
      cacheWriteTokens: number;
    }>;
    codeChanges: {
      filesModified: string[];
      linesAdded: number;
      linesRemoved: number;
    } | null;
  }) => void;
}

/** Interface agnóstica de provider AI — plugável com qualquer backend (ghost-server, Claude Code, etc.) */
export interface AIProvider {
  /** Nome identificador do provider */
  readonly name: string;

  /** Inicializa o provider (conexão, health check, etc.) */
  initialize(): Promise<boolean>;

  /** Verifica se o provider está acessível */
  isHealthy(): Promise<boolean>;

  /** Cria uma nova sessão de chat */
  createSession(title?: string, directory?: string, model?: { providerID: string; modelID: string }, agentConfig?: string): Promise<AISession>;

  /** Envia mensagem e processa resposta via streaming */
  sendMessage(
    sessionId: string,
    content: string,
    systemPrompt?: string,
    callbacks?: Partial<AIStreamCallbacks>,
    model?: AIModelConfig,
    directory?: string,
    attachments?: FileAttachment[],
    agent?: string,
  ): Promise<void>;

  /** Aborta a sessão em andamento */
  abortSession(sessionId: string): Promise<void>;

  /** Compacta/sumariza a sessão para reduzir tokens no contexto */
  compactSession?(sessionId: string, model?: AIModelConfig, directory?: string): Promise<boolean>;

  /** Lista mensagens de uma sessão (para restore/reload) */
  getSessionMessages(sessionId: string, directory?: string): Promise<ChatMessage[]>;

  /** Paginated message fetch — returns a page with cursor metadata */
  getSessionMessagesPaginated?(
    sessionId: string,
    options: { limit?: number; before?: string; directory?: string },
  ): Promise<{ messages: ChatMessage[]; hasMore: boolean; nextCursor?: string; total: number }>;

  /** Busca os todos persistidos de uma sessão */
  getSessionTodos?(sessionId: string): Promise<TodoItem[]>;

  /** Atualiza o diretório de trabalho no provider (recria client interno se necessário) */
  updateDirectory?(directory: string | null): void;

  /**
   * Registra callbacks globais para eventos em background (SSE, WebSocket, etc.)
   * que não estão vinculados a uma chamada específica de sendMessage().
   *
   * Usado para receber: questions, todos, session busy/idle, child sessions, etc.
   * Opcional — providers que não usam streaming em background podem não implementar.
   */
  setGlobalCallbacks?(callbacks: Partial<AIStreamCallbacks>): void;

  /** Atualiza o modelo de uma sessão existente (PATCH /session/:id) */
  updateSessionModel?(sessionId: string, providerID: string, modelID: string): Promise<boolean>;

  /** Destrói o provider (cleanup de listeners, streams, etc.) */
  destroy(): void;
}

// ─── Provider Bridge (abstração multi-provider) ─────────────────────────────

/** Informação de um modelo AI disponível no provider */
export interface ModelInfo {
  /** ID completo do modelo (ex: "github-copilot/claude-sonnet-4") */
  id: string;
  /** Nome legível para exibição (ex: "Claude Sonnet 4") */
  displayName: string;
  /** Descrição curta do modelo */
  description?: string;
  /** Se o modelo suporta thinking/reasoning */
  supportsThinking: boolean;
  /** Se é o modelo padrão recomendado */
  isDefault?: boolean;
}

/** Registro de modelos disponíveis no provider */
export interface ModelRegistry {
  /** Retorna todos os modelos disponíveis */
  getAll(): ModelInfo[];
  /** Retorna o modelo padrão (undefined se nenhum modelo disponível) */
  getDefault(): ModelInfo | undefined;
  /** Busca modelo por ID */
  getById(id: string): ModelInfo | undefined;
  /** Retorna lista formatada para o system prompt */
  getModelListForPrompt(): string;
}

/** Configuração de agente customizado */
/** @deprecated Use BehaviorSliders instead. Kept for backward compat with existing agents. */
export type AgentTone = "formal" | "profissional" | "equilibrado" | "casual" | "brincalhao";

// ─── Behavior Sliders (11 dimensions × 5 levels) ────────────────────

/** Slider dimension key */
export type SliderKey =
  | "critical_rigor"
  | "analysis_depth"
  | "bias_detection"
  | "frankness"
  | "response_density"
  | "base_skepticism"
  | "uncertainty_tolerance"
  | "judgment_autonomy"
  | "tech_vs_strategy"
  | "alternatives_scope"
  | "time_horizon";

/** Category grouping for slider UI */
export type SliderCategory = "thinking" | "communication" | "posture" | "scope";

/** 11 behavioral dimensions, each 1-5 (default 3 = neutral) */
export type BehaviorSliders = Record<SliderKey, number>;

/** All default — neutral agent with no behavioral bias */
export const DEFAULT_BEHAVIOR_SLIDERS: BehaviorSliders = {
  critical_rigor: 3,
  analysis_depth: 3,
  bias_detection: 3,
  frankness: 3,
  response_density: 3,
  base_skepticism: 3,
  uncertainty_tolerance: 3,
  judgment_autonomy: 3,
  tech_vs_strategy: 3,
  alternatives_scope: 3,
  time_horizon: 3,
};

/** Level description for a single slider level */
export interface SliderLevelDesc {
  level: number;
  label: string;
  description: string;
}

/** Full definition of a behavioral slider dimension */
export interface SliderDefinition {
  key: SliderKey;
  category: SliderCategory;
  name: string;
  shortName: string;
  description: string;
  levels: [SliderLevelDesc, SliderLevelDesc, SliderLevelDesc, SliderLevelDesc, SliderLevelDesc];
}

/** Política de memória de um agente */
export type AgentMemoryPolicy = 'full' | 'recent' | 'none';

export interface CustomAgent {
  id: string;
  name: string;
  role: string;
  emoji: string;
  /** Path to avatar image (e.g. "/images/agents/01-devops-engineer.png") */
  avatar?: string;
  tone?: AgentTone;
  behavior?: string;
  skillSlugs: string[];
  /** Memory policy for the agent: full (default), recent, or none */
  memoryPolicy?: AgentMemoryPolicy;
  /** Free-form JSON metadata */
  metadata?: string;
  /** Whether the agent is archived (soft-deleted) */
  archived?: boolean;
  createdAt: number;
  updatedAt?: number;
  /** Derived: timestamp (ms) of last conversation activity for this agent */
  lastInteraction?: number;
}

/** Pivot table entry linking a session to an agent (Wave 1: max 1 per session) */
export interface SessionAgent {
  agentId: string;
  role: string;
  joinedAt: number;
}

// ─── Agent API Request/Response Types ───────────────────────────────

/** Request body for POST /agent (create or upsert) */
export interface CreateAgentRequest {
  id?: string;
  name: string;
  role?: string;
  emoji?: string;
  avatar?: string;
  tone?: AgentTone;
  behavior?: string;
  skillSlugs?: string[];
  memoryPolicy?: AgentMemoryPolicy;
  metadata?: string;
}

/** Request body for PATCH /agent/{id} (partial update) */
export interface UpdateAgentRequest {
  name?: string;
  role?: string;
  emoji?: string;
  avatar?: string;
  tone?: AgentTone;
  behavior?: string;
  skillSlugs?: string[];
  memoryPolicy?: AgentMemoryPolicy;
  metadata?: string;
  /** Set to false to restore an archived agent */
  archived?: boolean;
}

/** Request body for POST /agent/{id}/session */
export interface CreateAgentSessionRequest {
  title?: string;
}

/** Response from POST /agent/{id}/session */
export interface CreateAgentSessionResponse {
  id: string;
  title: string;
  agents: SessionAgent[];
  time: { created: number; updated: number };
}

/** Response from POST /agent/migrate */
export interface MigrateAgentsResponse {
  created: number;
  updated: number;
}

/** Request body for POST /agent/generate */
export interface GenerateAgentRequest {
  description: string;
}

/** Response from POST /agent/generate — AI-generated agent configuration */
export interface GenerateAgentResponse {
  name: string;
  role: string;
  emoji: string;
  avatar: string;
  summary: string;
  behavior: string;
  /** @deprecated Use sliders instead */
  tone: AgentTone;
  /** AI-generated behavioral slider values (only non-default included) */
  sliders?: Partial<BehaviorSliders>;
  /** Set when LLM returned unparseable JSON */
  raw?: string;
  error?: string;
}

/** Item de sessão retornado pela bridge de sessões */
export interface SessionListItem {
  id: string;
  title: string;
  createdAt: number;
  /** Timestamp da última atualização (última mensagem, rename, etc.) */
  updatedAt: number;
  /** ID da sessão pai (sub-agents criados por outra sessão) */
  parentId?: string;
  /** ID of the source session when this session was forked */
  forkSourceId?: string;
  /** ID of the message up to which the fork was copied */
  forkMessageId?: string;
  /** Provider associado à sessão */
  providerID?: string;
  /** Modelo associado à sessão */
  modelID?: string;
  /** Variante de thinking (low/medium/high) da última mensagem enviada */
  variant?: string;
  /** JSON string com config do agente customizado (legacy — deprecated in Wave 1) */
  agentConfig?: string;
  /** LLM tool_call_id that spawned this child session (links child → parent invoke step) */
  toolCallId?: string;
  /** Server-side agents linked to this session via pivot table (Wave 1+) */
  agents?: SessionAgent[];
}

/** Bridge de gerenciamento de sessões (agnóstico de provider) */
export interface SessionBridge {
  /** Lista todas as sessões disponíveis */
  list(): Promise<SessionListItem[]>;
  /** Deleta uma sessão por ID */
  delete(sessionId: string): Promise<void>;
  /** Renomeia uma sessão (atualiza título no servidor) */
  rename(sessionId: string, title: string): Promise<void>;
  /** Deleta uma mensagem específica de uma sessão */
  deleteMessage(sessionId: string, messageId: string): Promise<void>;
  /** Fork a session from a message */
  fork?(sessionId: string, messageId: string): Promise<SessionListItem>;
}

/** Bridge de perguntas interativas do modelo */
export interface QuestionBridge {
  /** Responde uma pergunta do modelo (answers é array de arrays — uma por sub-pergunta) */
  answer(questionId: string, answers: string[][], directory?: string): Promise<void>;
  /** Rejeita uma pergunta (cancela) */
  reject(questionId: string, directory?: string): Promise<void>;
}

/** Bridge de propostas de delegação */
export interface DelegateBridge {
  /** Aceita a delegação (agente roda em background) */
  accept(requestId: string, directory?: string): Promise<void>;
  /** Executa inline (síncrono, como invoke) */
  inline(requestId: string, directory?: string): Promise<void>;
  /** Descarta a proposta */
  discard(requestId: string, directory?: string): Promise<void>;
}

/** Status runtime de um servidor MCP retornado pelo ghost-server */
export interface MCPServerStatus {
  status: 'connected' | 'connecting' | 'disconnected' | 'error';
  tools: number;
  error?: string;
}

/** Bridge de gerenciamento de servidores MCP */
export interface McpBridge {
  /** Sincroniza servidores MCP para a config do provider */
  syncServers(servers: MCPServerConfig[]): Promise<void>;
  /** Importa servidores MCP da config atual do provider */
  importServers(): Promise<MCPServerConfig[]>;
  /** Reinicia o backend do provider (para aplicar mudanças MCP) */
  restart(): Promise<void>;
  /** Consulta status runtime dos servidores MCP no ghost-server (fonte de verdade) */
  getStatus(): Promise<Record<string, MCPServerStatus>>;
  /** Consulta health enriquecido (nome, versão, toolCount, enabled) de todos os servidores */
  getHealth(): Promise<MCPServerHealth[]>;
  /** Lista tools de todos os servidores conectados (ou filtrado por serverKey) */
  getTools(serverKey?: string): Promise<MCPServerTools[]>;
  /** Conecta um servidor MCP específico */
  connectServer(key: string): Promise<void>;
  /** Desconecta um servidor MCP específico */
  disconnectServer(key: string): Promise<void>;
  /** Reconecta todos os servidores MCP */
  reconnectAll(): Promise<void>;
}

/** Status de autenticação do provider */
export interface AuthStatus {
  /** Se o provider está autenticado */
  authenticated: boolean;
  /** Mensagem descritiva (usuário logado, erro, etc.) */
  message?: string;
  /** Código do provider de auth (ex: "github") */
  authProvider?: string;
}

/** Um passo do wizard de setup do provider */
export interface AuthSetupStep {
  /** ID único do passo */
  id: string;
  /** Título exibido no passo */
  title: string;
  /** Descrição/instrução do passo */
  description: string;
  /** Se o passo pode ser pulado */
  optional?: boolean;
}

/** Bridge de autenticação do provider */
export interface AuthBridge {
  /** Verifica status atual de autenticação */
  checkStatus(): Promise<AuthStatus>;
  /** Inicia fluxo de login */
  login(): Promise<void>;
  /** Faz logout */
  logout?(): Promise<void>;
  /** Retorna os passos do wizard de setup */
  getSetupSteps(): AuthSetupStep[];
}

/** Contribuições ao system prompt vindas do provider */
export interface PromptContributions {
  /**
   * Retorna o meta-prompt base do provider: identidade, estilo de resposta,
   * instruções operacionais, formato de ações internas (chat actions), e
   * diretrizes de auto-evolução.
   *
   * Este é o bloco principal do system prompt — tudo que define o "comportamento"
   * do agent. Cada provider pode customizar completamente este conteúdo.
   */
  getMetaPrompt(): string;
  /** Instruções específicas do provider para o modelo (ex: como usar tools MCP) */
  getProviderInstructions(): string;
  /** Lista de modelos formatada para o system prompt */
  getModelListForPrompt(): string;
  /** Formata servidores MCP para o system prompt */
  formatMcpServersForPrompt(servers: MCPServerConfig[]): string;
}

/** Capacidades suportadas por um provider */
export interface ProviderCapabilities {
  /** Se suporta gerenciamento de MCP via bridge */
  supportsMcp: boolean;
  /** Se possui fluxo de autenticação próprio */
  supportsAuth: boolean;
  /** Se suporta thinking/reasoning no streaming */
  supportsThinking: boolean;
  /** Se suporta compactação de sessões */
  supportsSessionCompact: boolean;
}

/** Bridge de configuração do provider (gerencia config file / API routes próprias) */
export interface ProviderConfigBridge {
  /** Lê a config atual do provider */
  read(): Promise<Record<string, unknown>>;
  /** Atualiza campos da config do provider */
  update(patch: Record<string, unknown>): Promise<void>;
}

/** Aba de configurações contribuída pelo provider para o SettingsDialog */
export interface ProviderSettingsTab {
  /** ID único da aba */
  id: string;
  /** Label exibida na aba */
  label: string;
  /** Nome do ícone (lucide-react) para o sidebar de navegação */
  iconName?: string;
  /** Componente React que renderiza o conteúdo da aba (tipado como any para evitar dep em React) */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  component: unknown;
}

/**
 * ProviderBridge — contrato central da abstração multi-provider.
 * Cada implementação encapsula toda a lógica específica de um backend AI CLI.
 */
export interface ProviderBridge {
  /** ID único do provider (ex: "ghost") */
  readonly id: string;
  /** Nome legível para exibição (ex: "Ghost") */
  readonly displayName: string;
  /** Descrição do provider */
  readonly description: string;

  /** Implementação do AIProvider (streaming, sessões, mensagens) */
  readonly ai: AIProvider;
  /** Registro de modelos disponíveis */
  readonly models: ModelRegistry;
  /** Bridge de MCP (null se não suportado) */
  readonly mcp: McpBridge | null;
  /** Bridge de sessões */
  readonly sessions: SessionBridge;
  /** Bridge de perguntas interativas */
  readonly questions: QuestionBridge;
  /** Bridge de propostas de delegação */
  readonly delegates: DelegateBridge;
  /** Bridge de configuração do provider */
  readonly config: ProviderConfigBridge;
  /** Bridge de autenticação (null se não requerida) */
  readonly auth: AuthBridge | null;
  /** Contribuições ao system prompt */
  readonly prompt: PromptContributions;
  /** Capacidades suportadas pelo provider */
  readonly capabilities: ProviderCapabilities;

  /** Retorna abas extras de configurações para o SettingsDialog */
  getSettingsTabs(): ProviderSettingsTab[];
  /** Registra callbacks globais de streaming no AIProvider interno */
  setGlobalCallbacks(callbacks: Partial<AIStreamCallbacks>): void;
  /** Inicializa o provider e todos os sub-sistemas */
  initialize(): Promise<boolean>;
  /** Destrói o provider (cleanup de listeners, recursos, etc.) */
  destroy(): void;
}

/** Informações de registro de um provider disponível */
export interface ProviderInfo {
  /** ID único do provider */
  id: string;
  /** Nome legível */
  displayName: string;
  /** Descrição */
  description: string;
  /** Factory que cria uma instância do ProviderBridge */
  factory: () => ProviderBridge;
}


// ─── Auto-Update ──────────────────────────────────────────────────

/** Informações sobre uma versão disponível para update */
export interface UpdateInfo {
  /** Versão semver da nova release (ex: "1.2.0") */
  version: string;
  /** Data de publicação da release */
  releaseDate: string;
  /** Release notes em markdown (opcional) */
  releaseNotes?: string;
}

/** Status possíveis do ciclo de vida de um update */
export type UpdateStatus =
  | 'idle'           // Sem atividade
  | 'checking'       // Consultando o servidor
  | 'available'      // Nova versão encontrada, aguardando/iniciando download
  | 'not-available'  // Já está na versão mais recente
  | 'downloading'    // Download em andamento
  | 'downloaded'     // Pronto para instalar (requer reinício)
  | 'error'          // Falha no processo
  | 'disabled';      // Auto-updater desabilitado (sem URL configurada)

/** Estado completo do processo de auto-update */
export interface UpdateProgress {
  status: UpdateStatus;
  /** Informações da versão disponível (presente em available/downloading/downloaded) */
  updateInfo?: UpdateInfo;
  /** Progresso do download em percentual (0–100) */
  percent?: number;
  /** Velocidade de download em bytes/s */
  bytesPerSecond?: number;
  /** Bytes já transferidos */
  transferred?: number;
  /** Tamanho total do download em bytes */
  total?: number;
  /** Mensagem de erro (apenas quando status === 'error') */
  error?: string;
}

// ─── Release Management ──────────────────────────────────────────────

/** Arquivos de download para uma plataforma */
export interface ReleasePlatformFiles {
  dmg?: string | null;
  zip?: string | null;
  exe?: string | null;
}

/** Uma versão publicada (vem do versions.json no S3) */
export interface ReleaseVersion {
  /** Versão semver (ex: "0.0.45" ou "0.0.46-alpha.1") */
  version: string;
  /** Data de publicação (YYYY-MM-DD) */
  date: string;
  /** Path relativo para release-notes.md no S3 */
  releaseNotes?: string;
  /** Arquivos de download por plataforma */
  files: {
    'mac-arm64': ReleasePlatformFiles;
    'mac-x64': ReleasePlatformFiles;
    'win-x64': ReleasePlatformFiles;
    'win-arm64': ReleasePlatformFiles;
  };
  /** Canal derivado: true se versão contém "-alpha" */
  isAlpha?: boolean;
}

/** Resposta completa do versions.json */
export interface ReleasesData {
  /** Versão stable mais recente */
  latest: string;
  /** Última atualização do arquivo */
  updated: string;
  /** Lista de versões (mais recente primeiro) */
  versions: ReleaseVersion[];
}

// ─── Version Utilities ──────────────────────────────────────────────

/**
 * Compara duas versões semver (com suporte a pre-release "-alpha.N").
 * Retorna: negativo se a < b, positivo se a > b, 0 se iguais.
 * Ex: "0.0.45" > "0.0.45-alpha.3" (stable > pre-release)
 *     "0.0.46-alpha.2" > "0.0.46-alpha.1"
 */
export function compareVersions(a: string, b: string): number {
  const [aBase, aPre] = a.split('-');
  const [bBase, bPre] = b.split('-');

  const aParts = aBase.split('.').map(Number);
  const bParts = bBase.split('.').map(Number);
  for (let i = 0; i < Math.max(aParts.length, bParts.length); i++) {
    const diff = (aParts[i] || 0) - (bParts[i] || 0);
    if (diff !== 0) return diff;
  }

  // Mesma versão base — pre-release < stable
  if (!aPre && bPre) return 1;  // a é stable, b é pre-release → a > b
  if (aPre && !bPre) return -1; // a é pre-release, b é stable → a < b
  if (!aPre && !bPre) return 0; // ambas stable, mesma versão

  // Ambas pre-release — comparar sufixo numérico (alpha.1 vs alpha.2)
  const aNum = Number.parseInt(aPre.replace(/[^0-9]/g, '') || '0', 10);
  const bNum = Number.parseInt(bPre.replace(/[^0-9]/g, '') || '0', 10);
  return aNum - bNum;
}

// ─── Plans ─────────────────────────────────────────────────────────────

export interface PlanMeta {
  id: string;
  title: string;
  format: 'markdown' | 'html';
  status: 'draft' | 'active' | 'done' | 'archived';
  tags: string[];
  directory?: string;
  repository?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Plan extends PlanMeta {
  content: string;
}

// ─── Plugin System ──────────────────────────────────────────────────

/** Modo de renderização do plugin */
export type PluginRenderMode = 'sidebar' | 'window' | 'headless';

/** Configuração de janela/sidebar do plugin */
export interface PluginWindowConfig {
  /** Largura padrão em px */
  width?: number;
  /** Altura padrão em px */
  height?: number;
  /** Largura mínima em px */
  minWidth?: number;
  /** Largura máxima em px (sidebar) */
  maxWidth?: number;
  /** Posição da janela: right (ao lado do chat), detached (livre), center */
  position?: 'right' | 'detached' | 'center';
  /** Manter janela viva (hide/show) ao invés de destroy/create */
  persistState?: boolean;
}

/** Configuração do MCP server embutido no plugin */
export interface PluginMCPConfig {
  /** Entry point do MCP server (relativo ao plugin dir) */
  entry: string;
  /** Tipo de transporte */
  transport: 'stdio' | 'http';
  /** Porta (se http, 0 = auto-assign) */
  port?: number;
  /** Auto-registrar no ghost-server quando plugin ativa */
  autoRegister?: boolean;
}

/** Binário externo necessário para o plugin */
export interface PluginBinaryConfig {
  /** Caminhos de resolução em ordem de prioridade */
  resolve: string[];
  /** Se é obrigatório para o plugin funcionar */
  required?: boolean;
}

/** Campo de configuração declarado pelo plugin (auto-gera settings form) */
export interface PluginSettingField {
  /** ID único do campo */
  key: string;
  /** Label exibido no form */
  label: string;
  /** Descrição / help text */
  description?: string;
  /** Tipo do campo */
  type: 'boolean' | 'string' | 'number' | 'select' | 'directory' | 'password';
  /** Valor padrão */
  default?: unknown;
  /** Opções (para type: 'select') */
  options?: { label: string; value: string }[];
}

/** Fonte de atualização do plugin */
export interface PluginUpdateConfig {
  /** Tipo de fonte */
  type: 'github' | 'url' | 'local';
  /** Repositório GitHub (owner/repo) */
  repo?: string;
  /** URL direta do pacote */
  url?: string;
  /** Canal de update (stable, beta, etc.) */
  channel?: string;
}

/** Manifesto do plugin — lido de plugin.json no diretório do plugin */
export interface PluginManifest {
  /** ID único do plugin (kebab-case, ex: "hitmaker-preview") */
  id: string;
  /** Nome legível */
  name: string;
  /** Versão semver */
  version: string;
  /** Descrição curta */
  description: string;
  /** Autor */
  author?: string;
  /** Ícone (path relativo ao plugin dir, SVG ou PNG) */
  icon?: string;
  /** Modo de renderização padrão */
  renderMode: PluginRenderMode;
  /** Permitir trocar entre sidebar ↔ window em runtime */
  allowModeSwitch?: boolean;
  /** Se true, sidebar renderiza toolbar iframe + webview separado (bypassa X-Frame-Options) */
  needsBrowserView?: boolean;
  /** Config da janela/sidebar */
  window?: PluginWindowConfig;
  /** MCP server embutido */
  mcp?: PluginMCPConfig;
  /** Entry point da UI (relativo ao plugin dir, ex: "dist/index.html") */
  entry?: string;
  /** Binários externos necessários */
  binaries?: Record<string, PluginBinaryConfig>;
  /** Assets estáticos (dirs relativos ao plugin) */
  assets?: string[];
  /** Permissões requeridas pelo plugin */
  permissions?: PluginPermission[];
  /** Campos de configuração do plugin (auto-gera settings form) */
  settings?: PluginSettingField[];
  /** Configuração de auto-update */
  update?: PluginUpdateConfig;
}

/** Permissões que um plugin pode solicitar */
export type PluginPermission =
  | 'filesystem'
  | 'network'
  | 'process'
  | 'clipboard'
  | 'notifications';

/** Estado runtime de um plugin instalado */
export interface InstalledPlugin {
  /** Manifest carregado do plugin.json */
  manifest: PluginManifest;
  /** Path absoluto do diretório do plugin */
  path: string;
  /** Se o plugin está habilitado */
  enabled: boolean;
  /** Modo de renderização atual (pode diferir do manifest.renderMode se user trocou) */
  currentRenderMode: PluginRenderMode;
  /** Estado do MCP server (se plugin tem MCP) */
  mcpStatus?: 'stopped' | 'starting' | 'running' | 'error' | 'banned';
  /** Erro do MCP (se mcpStatus === 'error') */
  mcpError?: string;
  /** Estado da janela/sidebar */
  windowStatus?: 'closed' | 'open' | 'hidden';
  /** Configurações persistidas (valores salvos pelo user) */
  settingsValues?: Record<string, unknown>;
  /** Versão disponível para update (null se up-to-date) */
  updateAvailable?: string | null;
}

/** Mensagem trocada entre host e plugin via postMessage/IPC */
export interface PluginMessage {
  /** Canal da mensagem */
  channel: string;
  /** Payload */
  data: unknown;
  /** ID do plugin remetente */
  pluginId: string;
}

/** Session context exposed to plugins */
export interface PluginSessionContext {
  /** Active session ID (null if no session) */
  sessionId: string | null;
  /** Session title */
  sessionTitle: string | null;
  /** Whether the session is busy (streaming or pending) */
  isBusy: boolean;
  /** Working directory */
  workingDirectory: string;
}

/** User info exposed to plugins */
export interface PluginUserInfo {
  name: string;
  email: string;
  username: string;
  os: string;
  arch: string;
}

/** API exposta ao plugin via preload (window.shadow no contexto do plugin) */
export interface PluginBridgeAPI {
  // Messaging
  sendMessage: (channel: string, data: unknown) => Promise<void>;
  onMessage: (callback: (channel: string, data: unknown) => void) => () => void;

  // Network proxy (CORS bypass via main process)
  networkFetch: (url: string, options?: RequestInit) => Promise<unknown>;

  // Theme sync
  getTheme: () => Promise<string>;
  onThemeChange: (callback: (theme: string) => void) => () => void;

  // Plugin identity
  getPluginId: () => Promise<string>;
  getPluginDir: () => Promise<string>;

  // Filesystem (scoped ao plugin dir)
  readFile: (relativePath: string) => Promise<string>;
  writeFile: (relativePath: string, content: string) => Promise<void>;

  // Process execution (binários declarados no manifest)
  exec: (binaryName: string, args: string[]) => Promise<{ stdout: string; stderr: string; exitCode: number }>;

  // Session context
  getSessionContext: () => Promise<PluginSessionContext>;
  onSessionChange: (callback: (context: PluginSessionContext) => void) => () => void;
  onSessionStatus: (callback: (isBusy: boolean) => void) => () => void;

  // User info
  getUserInfo: () => Promise<PluginUserInfo>;
}


// ─── SSO / Google OAuth 2.0 ──────────────────────────────────────────────────

/** Status da conexão SSO */
export type SSOConnectionStatus = 'connected' | 'expired' | 'disconnected';

/** Dados do usuário SSO vindos do id_token do Google */
export interface SSOUser {
  /** Nome completo (claim "name") */
  name: string;
  /** Email corporativo (claim "email") */
  email: string;
  /** Subject identifier único (claim "sub") */
  sub: string;
  /** Hosted Domain — domínio corporativo (claim "hd", ex: "picpay.com") */
  hd: string;
  /** URL do avatar do Google (claim "picture", scope "profile"). Pode ser undefined se ausente. */
  picture?: string;
}

/** Resposta de GET /auth/sso/status */
export interface SSOStatusResponse {
  enabled: boolean;
  status: SSOConnectionStatus;
  user: SSOUser | null;
  /** Timestamp de expiração do access token (unix ms). Null se desconectado. */
  expiresAt: number | null;
  /** Client ID do Google OAuth (omitido quando flag OFF). */
  clientId?: string;
}

/** Request body de POST /auth/sso/login */
export interface SSOLoginRequest {
  /** Authorization code do PKCE flow */
  code: string;
  /** Code verifier do PKCE */
  codeVerifier: string;
  /** Redirect URI usada no authorize (deve bater) */
  redirectUri: string;
}

/** Response de POST /auth/sso/login e POST /auth/sso/restore */
export interface SSOLoginResponse {
  user: SSOUser;
  /** Access token (para API calls futuras, se necessário) */
  accessToken: string;
  /** Refresh token (para persistir via safeStorage) */
  refreshToken: string;
  /** Expiração do access token (unix ms) */
  expiresAt: number;
}

/** Request body de POST /auth/sso/restore */
export interface SSORestoreRequest {
  refreshToken: string;
}


// ─── HubAI Stubs (removed in Shadow, kept for type compatibility) ────
/** @deprecated HubAI removed in Shadow */
export interface HubAIAgent { id: string; name: string; description: string; model?: string; }
/** @deprecated HubAI removed in Shadow */
export interface HubAILLMModel { model: string; name: string; }
/** @deprecated HubAI removed in Shadow */
export interface HubAITab { tab_id: string; title: string; type: string; type_id: string; created_at: string; updated_at: string; }
/** @deprecated HubAI removed in Shadow */
export interface HubAITabMessage { message_id: string; message: string; type: string; }
/** @deprecated SSO removed in Shadow */

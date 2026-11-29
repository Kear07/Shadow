/**
 * Types and constants for the chat store.
 *
 * Extracted from chatStore.ts — all internal types, the ChatState interface,
 * and stable references used by selectors.
 */

import type {
  ChatMessage,
  ToolStep,
  FileAttachment,
  QuestionRequest,
  DelegateProposal,
  TodoItem,
  ChildSessionInfo,
  SessionListItem,
} from "@shadow/shared";

// ─── Internal Types ──────────────────────────────────────────────

export interface StreamingMessage {
  id: string;
  content: string;
  thinkingContent: string;
  toolSteps: ToolStep[];
}

export interface SystemNotification {
  id: string;
  content: string;
  createdAt: string;
}

/** Mensagem enfileirada aguardando envio (fila por sessão) */
export interface QueuedMessage {
  id: string;
  content: string;
  attachments?: FileAttachment[];
  queuedAt: number;
}

// ─── Stable References ───────────────────────────────────────────

/** Referência estável de fila vazia para uso em selectors — evita re-renders desnecessários quando getActiveSessionQueue retorna vazio */
export const EMPTY_QUEUE: ReadonlyArray<QueuedMessage> = Object.freeze([] as QueuedMessage[]);

/** Mapa vazio estável para initial state do sessionsMap */
export const EMPTY_SESSIONS_MAP: Map<string, SessionListItem> = Object.freeze(new Map()) as Map<string, SessionListItem>;

/** Reconstrói o Map de sessions a partir do array — chamada em cada ponto que muta sessions[].
 *  O(n) na reconstrução, mas elimina O(n) em cada lookup posterior (usado em ~10 pontos). */
export function rebuildSessionsMap(sessions: SessionListItem[]): Map<string, SessionListItem> {
  const map = new Map<string, SessionListItem>();
  for (const s of sessions) {
    map.set(s.id, s);
  }
  return map;
}

/**
 * Cria um novo Map clonando o anterior e atualizando uma única sessão.
 * O(1) em vez de O(n) para updates pontuais (bump updatedAt, save model, etc.).
 *
 * Retorna novo Map (referência nova → Zustand detecta mudança),
 * mas clona apenas o Map wrapper, não todos os entries.
 */
export function patchSessionInMap(
  prev: Map<string, SessionListItem>,
  id: string,
  updated: SessionListItem,
): Map<string, SessionListItem> {
  const next = new Map(prev);
  next.set(id, updated);
  return next;
}

/** Chave temporária para fila de mensagens enfileiradas antes de activeSessionId existir */
export const PENDING_QUEUE_KEY = "__pending__";

// ─── ChatState Interface ─────────────────────────────────────────

export interface ChatState {
  // Estado
  messages: ChatMessage[];
  pendingCount: number;
  isLoading: boolean;
  isStreaming: boolean;
  streamingMessage: StreamingMessage | null;
  systemNotifications: SystemNotification[];
  activeSessionId: string | null;
  providerReady: boolean;
  providerError: string | null;
  sessions: SessionListItem[];
  /** Mapa de sessões por ID — lookup O(1) em vez de sessions.find() O(n).
   *  Mantido em sincronia automaticamente pela helper rebuildSessionsMap(). */
  sessionsMap: Map<string, SessionListItem>;
  // ─── Pagination state ────────────────────────────────────────────
  /** Whether there are older messages to load */
  hasMoreMessages: boolean;
  /** Cursor for loading the next (older) page of messages */
  nextCursor: string | null;
  /** True while loading older messages (prepend) */
  isLoadingOlder: boolean;
  /** Total message count for the active session */
  totalMessages: number;
  sidebarOpen: boolean;
  sidebarTab: 'agents' | 'sessions' | 'plans' | 'workflows' | 'notifications' | 'connectors' | 'cronjobs';
  /** Se true, exibe formulário de criação de agente no painel central */
  creatingAgent: boolean;
  /** Agent ID being previewed (welcome page, no session yet) */
  viewingAgentId: string | null;
  /** Remote HubAI agent ID being previewed (welcome page, no session yet) */

  // ─── Settings dialog state (cross-component) ─────────────────────
  /** Controls SettingsDialog visibility from any component */
  settingsOpen: boolean;
  /** Which tab to activate when settings open */
  settingsTab: string;
  replyingTo: { messageId: string; content: string; role: 'user' | 'assistant' } | null;
  pendingQuestions: QuestionRequest[];
  /** Propostas de delegação pendentes aguardando decisão do usuário */
  pendingDelegates: DelegateProposal[];
  sessionTodos: TodoItem[];
  /** IDs de sessões atualmente com status "busy" (processando) */
  busySessionIds: string[];

  // ─── Per-session state maps ──────────────────────────────────────
  /** Todos por sessão — SSE onTodoUpdated escreve aqui pelo sessionId */
  todosMap: Record<string, TodoItem[]>;
  /** Perguntas pendentes por sessão — SSE onQuestionAsked escreve aqui */
  questionsMap: Record<string, QuestionRequest[]>;
  /** Sessões filhas por sessão pai — SSE onChildSessionCreated escreve aqui */
  childSessionsMap: Record<string, Record<string, ChildSessionInfo>>;
  /** IDs de sessões que receberam novo conteúdo mas não foram visualizadas */
  unreadSessionIds: string[];
  /** IDs de sessões com pergunta pendente aguardando resposta do usuário */
  questionSessionIds: string[];
  /** IDs de sessões onde ocorreu um erro (LLM, tool, rede, etc.) */
  errorSessionIds: string[];
  /** Info de retry da sessão ativa (exibida na pill de processamento) */
  retryInfo: { attempt: number; maxAttempts: number; reason: string } | null;
  /** Diretório de trabalho da sessão ativa */
  workingDirectory: string | null;
  /** Branch git do diretório de trabalho */
  gitBranch: string | null;
  /** Se o diretório é um git worktree (não o repo principal) */
  isWorktree: boolean;

  // ─── Child Sessions (sub-agents) ─────────────────────────────────
  childSessions: Record<string, ChildSessionInfo>;
  viewingChildSessionId: string | null;
  childViewMessages: ChatMessage[];
  childViewStreaming: StreamingMessage | null;
  childViewLoading: boolean;
  parentSessionTitle: string;

  // ─── Message Queue (fila por sessão) ───────────────────────────────
  messageQueues: Record<string, QueuedMessage[]>;

  // Ações básicas
  setMessages: (messages: ChatMessage[]) => void;
  addMessage: (message: ChatMessage) => void;
  updateMessage: (id: string, updates: Partial<ChatMessage>) => void;
  clearMessages: () => void;
  setPendingCount: (count: number) => void;

  // Notificações do sistema
  addSystemNotification: (notification: SystemNotification) => void;
  dismissNotification: (id: string) => void;

  // Gerenciamento de sessões
  loadSessions: () => Promise<void>;
  switchSession: (sessionId: string) => Promise<void>;
  createNewSession: () => void;
  createSessionWithModel: (modelId: string) => Promise<void>;
  updateSessionModel: (sessionId: string, modelId: string) => Promise<boolean>;
  createAgentSession: (agentId: string, title?: string) => Promise<string>;
  setCreatingAgent: (creating: boolean) => void;
  /** Open settings dialog, optionally at a specific tab */
  openSettings: (tab?: string) => void;
  closeSettings: () => void;
  deleteSession: (sessionId: string) => Promise<void>;
  deleteMessage: (sessionId: string, messageId: string) => Promise<void>;
  forkSession: (messageId: string) => Promise<void>;
  restoreLastSession: () => Promise<void>;
  toggleSidebar: () => void;
  setSidebarTab: (tab: 'agents' | 'sessions' | 'plans' | 'workflows' | 'notifications' | 'connectors' | 'cronjobs') => void;
  /** Navigate to the AgentEmptyState home screen (clear session, show preset picker). */
  showAgentHome: () => void;
  /** Show agent welcome page (no session created yet) */
  setViewingAgent: (agentId: string | null) => void;
  /** Show remote HubAI agent welcome page (no session created yet) */
  /** Create a new session linked to a remote HubAI agent */
  /** Open an existing remote Remote tab — creates ghost session, binds, loads history */
  setReplyingTo: (ref: { messageId: string; content: string; role: 'user' | 'assistant' } | null) => void;

  // Questions e Todos
  addPendingQuestion: (question: QuestionRequest) => void;
  removePendingQuestion: (requestId: string) => void;
  answerQuestion: (requestId: string, answers: string[][]) => Promise<void>;
  rejectQuestion: (requestId: string) => Promise<void>;
  cleanupStaleQuestions: () => void;
  setSessionTodos: (todos: TodoItem[]) => void;

  // Delegate
  addPendingDelegate: (proposal: DelegateProposal) => void;
  removePendingDelegate: (requestId: string) => void;
  acceptDelegate: (requestId: string) => Promise<void>;
  inlineDelegate: (requestId: string) => Promise<void>;
  discardDelegate: (requestId: string) => Promise<void>;
  cleanupStaleDelegates: () => void;

  // Session activity tracking
  markSessionRead: (sessionId: string) => void;

  // Working directory
  setWorkingDirectory: (dir: string | null, branch: string | null, isWorktree?: boolean) => void;

  // Context usage
  contextUsage: {
    estimatedTokens: number;
    contextLimit: number;
    usage: number;
    messageCount: number;
    /** SDK-provided breakdown (null when using heuristic estimates). */
    breakdown?: {
      conversation: number;
      system: number;
      toolDefs: number;
    };
    model?: string;
  } | null;
  setContextUsage: (info: ChatState['contextUsage']) => void;

  // Quota usage (from Copilot SDK)
  quotaUsage: {
    usedRequests: number;
    remainingPct: number;
    resetDate: string;
    isUnlimited: boolean;
  } | null;
  setQuotaUsage: (info: ChatState['quotaUsage']) => void;

  // Session summary (from Copilot SDK session.shutdown)
  sessionSummary: {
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
  } | null;
  setSessionSummary: (summary: ChatState['sessionSummary']) => void;
  revalidateSelectedModel: () => void;

  // Modelo da última mensagem enviada
  lastSentModel: {
    providerID: string;
    modelID: string;
    variant?: string;
  } | null;

  // Draft da mensagem atual
  currentDraft: string;
  setCurrentDraft: (draft: string) => void;

  // Input mode per-session (build/plan)
  sessionInputMode: 'build' | 'plan';
  setSessionInputMode: (mode: 'build' | 'plan') => void;

  // ─── Child session navigation ────────────────────────────────────
  registerChildSession: (info: ChildSessionInfo) => void;
  updateChildSession: (sessionId: string, updates: Partial<ChildSessionInfo>) => void;
  navigateToChild: (childSessionId: string) => Promise<void>;
  navigateBack: () => void;

  // Ações de alto nível
  initializeProvider: () => Promise<void>;
  sendMessage: (content: string, attachments?: FileAttachment[], options?: { _fromQueue?: boolean; silent?: boolean; _targetSessionId?: string }) => Promise<void>;
  loadMessages: () => Promise<void>;
  loadOlderMessages: () => Promise<void>;
  abortCurrentSession: (mode?: 'abort-all' | 'skip-current') => Promise<void>;
  compactSession: (sessionId?: string) => Promise<boolean>;
  destroyProvider: () => void;

  // ─── Message Queue actions ─────────────────────────────────────────
  enqueueMessage: (content: string, attachments?: FileAttachment[]) => void;
  clearSessionQueue: (sessionId: string) => void;
  removeFromQueue: (sessionId: string, messageId: string) => void;
  getActiveSessionQueue: () => ReadonlyArray<QueuedMessage>;
  processNextInQueue: (sessionId: string) => void;
}

// ─── Zustand helpers for action creators ─────────────────────────

export type ChatSet = (
  partial: Partial<ChatState> | ((state: ChatState) => Partial<ChatState>),
) => void;

export type ChatGet = () => ChatState;

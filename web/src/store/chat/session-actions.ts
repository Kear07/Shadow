/**
 * Ações de gerenciamento de sessão da chat store.
 *
 * Extraído de chatStore.ts — loadSessions, switchSession, createNewSession,
 * restoreLastSession, createSessionWithModel, createAgentSession, updateSessionModel,
 * deleteSession, deleteMessage, ações de sessões filhas, sidebar, diretório de trabalho.
 */

import type { ChatMessage, ChildSessionInfo, SessionListItem } from "@shadow/shared";
import { getActiveBridge, ensureBridgeAI } from "../providerStore";
import { useAgentStore } from "../agentStore";
import { isElectron, getElectronAPI, useSettingsStore } from "../settingsStore";
import { useFlagsStore } from "../flagsStore";
import { FLAGS } from "@/lib/flag-keys";
import { trackLog, trackMetric } from "@/lib/telemetry";

/** Tool names que geram child sessions (sub-agentes) */
const CHILD_SESSION_TOOL_NAMES = new Set(["task", "invoke", "delegate"]);
import {
  getLastActiveSessionId,
  setLastActiveSessionId,
  getDraft,
  saveDraft as saveDraftHelper,
  clearDraft,
  getSessionDirectory,
  setSessionDirectory,
  getSessionInputMode as readSessionInputMode,
  setSessionInputMode as persistSessionInputMode,
  getSessionThinkingBudget,
  setSessionThinkingBudget as persistSessionThinkingBudget,
  removeSessionThinkingBudget,
  cleanupSessionData,
  removeSessionDirectory,
  getSessionDisabledMcpServers,
  setSessionDisabledMcpServers,
  removeSessionDisabledMcpServers,
  getSessionDisabledSkills,
  setSessionDisabledSkills,
  removeSessionDisabledSkills,
  getSessionContextUsage,
  PENDING_SESSION_KEY,
} from "@/lib/session-helpers";
import type { ChatSet, ChatGet, ChatState } from "./types";
import { rebuildSessionsMap } from "./types";
import {
  syncProviderDirectory,
  setSuppressLoadMessages,
  mergeClientSideData,
  setClientSideCache,
  deleteClientSideCache,
  waitForProviderReady,
  isLoadingSessions,
  setIsLoadingSessions,
  isInitialTabResolved,
  setInitialTabResolved,
} from "./helpers";

// ─── helpers ────────────────────────────────────────────────────

/** Result of fetching session messages (paginated or legacy). */
interface FetchedMessages {
  messages: import("@shadow/shared").ChatMessage[];
  hasMore: boolean;
  nextCursor: string | null;
  totalMessages: number;
}

/** Fetches messages for a session using paginated or legacy endpoint. */
async function fetchSessionMessages(
  provider: ReturnType<typeof ensureBridgeAI>,
  sessionId: string,
  directory: string | undefined,
): Promise<FetchedMessages> {
  if (provider.getSessionMessagesPaginated) {
    const page = await provider.getSessionMessagesPaginated(sessionId, {
      limit: 15,
      directory,
    });
    return {
      messages: page.messages,
      hasMore: page.hasMore,
      nextCursor: page.nextCursor ?? null,
      totalMessages: page.total,
    };
  }
  const rawMessages = await provider.getSessionMessages(sessionId, directory);
  return {
    messages: rawMessages,
    hasMore: false,
    nextCursor: null,
    totalMessages: rawMessages.length,
  };
}

/** Applies fetched messages to the store, handling busy-session streaming state. */
function applyFetchedMessages(
  set: ChatSet,
  get: ChatGet,
  sessionId: string,
  fetched: FetchedMessages,
  extraState?: Record<string, unknown>,
): void {
  const { messages, hasMore, nextCursor, totalMessages } = fetched;
  const isBusy = get().busySessionIds.includes(sessionId);
  if (isBusy) {
    const lastAssistant = messages.findLast((m) => m.role === "assistant");
    setSuppressLoadMessages(sessionId, true);
    const busyMessages = markLastAssistantAsStreaming(messages);
    set({
      messages: busyMessages,
      isLoading: false,
      pendingCount: 1,
      isStreaming: true,
      hasMoreMessages: hasMore,
      nextCursor,
      totalMessages,
      streamingMessage: lastAssistant
        ? { id: lastAssistant.id, content: lastAssistant.content, thinkingContent: lastAssistant.thinkingContent || "", toolSteps: lastAssistant.toolSteps || [] }
        : null,
      ...extraState,
    });
  } else {
    set({ messages, isLoading: false, hasMoreMessages: hasMore, nextCursor, totalMessages, ...extraState });
    const pendingQueue = get().messageQueues[sessionId];
    if (pendingQueue && pendingQueue.length > 0) {
      get().processNextInQueue(sessionId);
    }
  }
}

/** Restores per-session thinking budget when flag is ON. */
function restoreThinkingBudget(sessionId: string, flow: string): void {
  if (!useFlagsStore.getState().isEnabled(FLAGS.PER_SESSION_CONFIG.key)) return;
  const restoredThinking = getSessionThinkingBudget(sessionId);
  useSettingsStore.getState().setThinkingBudget(restoredThinking ?? 'off');
  trackLog("per_session.config_restored", "INFO", {
    session_id: sessionId,
    flow,
    thinking: restoredThinking ?? "off",
  }, sessionId, "per-session");
  trackMetric("per_session.config_restored", "count", 1, { flow });
}

/**
 * Reconstrói sessões filhas a partir da lista de sessões + agent store.
 * Usado na troca/restauração de sessão quando o childSessionsMap em memória está vazio.
 * Os dados já existem no server — aqui só remontamos o modelo de UI.
 */
export function rebuildChildSessions(
  parentSessionId: string,
  sessions: SessionListItem[],
): Record<string, ChildSessionInfo> {
  const childItems = sessions.filter((s) => s.parentId === parentSessionId);
  if (childItems.length === 0) return {};

  const agentState = useAgentStore.getState();
  const rebuilt: Record<string, ChildSessionInfo> = {};
  for (const child of childItems) {
    const primaryAgent = child.agents?.find((a) => a.role === "primary");
    const agent = primaryAgent ? agentState.getAgent(primaryAgent.agentId) : undefined;
    rebuilt[child.id] = {
      sessionId: child.id,
      parentSessionId,
      description: child.title || "Sub-agent",
      agent: agent ? "invoke" : "general",
      status: "completed",
      messageCount: 0,
      toolCount: 0,
      lastActivity: new Date(child.updatedAt).toISOString(),
      // toolCallId vem do servidor — permite linkar ToolStep → ChildSession
      // sem depender de matching por descrição (fallback)
      ...(child.toolCallId ? { toolCallId: child.toolCallId } : {}),
      ...(agent ? {
        agentId: agent.id,
        agentName: agent.name,
        agentEmoji: agent.emoji,
        agentAvatar: agent.avatar,
        agentInfo: {
          id: agent.id,
          name: agent.name,
          emoji: agent.emoji,
          role: agent.role || "",
          avatar: agent.avatar,
        },
      } : {}),
    };
  }
  return rebuilt;
}

/**
 * Marks the last assistant message as `isStreaming: true` so that
 * `useDisplayItems` filters it out of `visibleMessages`, preventing
 * a visual duplicate with the `StreamingBubble` (which shows the
 * same content via `streamingMessage`).
 */
function markLastAssistantAsStreaming(messages: ChatMessage[]): ChatMessage[] {
  const lastAssistant = messages.findLast((m) => m.role === "assistant");
  if (!lastAssistant) return messages;
  return messages.map((m) => m.id === lastAssistant.id ? { ...m, isStreaming: true } : m);
}

// ─── refreshGitInfo ─────────────────────────────────────────────
// Atualiza branch git + status de worktree a partir do filesystem.
// Chamado após restauração/troca de sessão para evitar dados stale do localStorage.

async function refreshGitInfo(
  set: ChatSet,
  get: ChatGet,
  dir: string,
  sessionId: string,
): Promise<void> {
  if (!isElectron()) return;
  const api = getElectronAPI();
  if (!api?.getGitInfo) return;

  try {
    const info = await api.getGitInfo(dir);
    // Só atualiza se esta sessão ainda estiver ativa (usuário pode ter trocado)
    if (get().activeSessionId !== sessionId) return;

    set({ gitBranch: info.branch, isWorktree: info.isWorktree });
    setSessionDirectory(sessionId, dir, info.branch, info.isWorktree);
  } catch {
    // Não-crítico — mantém valores em cache em caso de falha
  }
}

/**
 * Persists all per-session state for the outgoing (previous) session
 * before switching to a new one. Must be called at the start of any
 * function that transitions away from the current session.
 */
export function saveOutgoingSessionState(get: ChatGet): void {
  const { activeSessionId: prevSessionId, currentDraft, sessionInputMode: prevInputMode } = get();
  if (!prevSessionId) return;

  // Draft
  if (currentDraft.trim()) {
    saveDraftHelper(prevSessionId, currentDraft);
  } else {
    clearDraft(prevSessionId);
  }
  // Input mode
  persistSessionInputMode(prevSessionId, prevInputMode);
  // Per-session thinking budget — only persist when flag is ON
  const perSessionEnabled = useFlagsStore.getState().isEnabled(FLAGS.PER_SESSION_CONFIG.key);
  if (perSessionEnabled) {
    const currentThinking = useSettingsStore.getState().thinkingBudget;
    persistSessionThinkingBudget(prevSessionId, currentThinking);
  }
  // Defensive: re-save directory to capture async updates (e.g. refreshGitInfo)
  const currentDir = get().workingDirectory;
  if (currentDir) {
    setSessionDirectory(prevSessionId, currentDir, get().gitBranch, get().isWorktree);
  }
}

// ─── loadSessions ────────────────────────────────────────────────

export function createLoadSessions(set: ChatSet, get: ChatGet) {
  return async (): Promise<void> => {
    if (isLoadingSessions()) return;
    setIsLoadingSessions(true);

    try {
      await waitForProviderReady();

      const bridge = getActiveBridge();
      if (!bridge) return;
      const allSessions = await bridge.sessions.list();

      const sorted = [...allSessions];
      sorted.sort((a, b) => b.updatedAt - a.updatedAt);

      const updates: Record<string, unknown> = { sessions: sorted, sessionsMap: rebuildSessionsMap(sorted) };
      if (!isInitialTabResolved()) {
        setInitialTabResolved(true);
        const hasAgents = sorted.some((s) => !s.parentId && !!s.agentConfig);
        const hasRegular = sorted.some((s) => !s.parentId && !s.agentConfig);
        if (hasRegular && !hasAgents) {
          updates.sidebarTab = 'sessions';
        } else {
          updates.sidebarTab = 'agents';
        }
      }

      set(updates as any);
    } catch (error) {
      console.warn("[chatStore] Erro ao carregar sessões:", error instanceof Error ? error.message : error);
    } finally {
      setIsLoadingSessions(false);
    }
  };
}

// ─── switchSession helpers ──────────────────────────────────────

/** Caches error metadata from current messages before switching sessions. */
function cacheClientSideErrors(
  messages: import("@shadow/shared").ChatMessage[],
  prevSessionId: string,
): void {
  const sessionCache = new Map<string, Partial<import("@shadow/shared").ChatMessage>>();
  for (const m of messages) {
    if (m.errorDetail || m.errorCategory) {
      sessionCache.set(m.id, { errorDetail: m.errorDetail, errorCategory: m.errorCategory });
    }
  }
  if (sessionCache.size > 0) {
    setClientSideCache(prevSessionId, sessionCache);
  }
}

/** Restores child sessions from state or rebuilds from session list. */
function restoreOrRebuildChildSessions(
  sessionId: string,
  state: import("./types").ChatState,
): Record<string, ChildSessionInfo> {
  const existing = state.childSessionsMap[sessionId] || {};
  if (Object.keys(existing).length > 0) return existing;
  return rebuildChildSessions(sessionId, state.sessions);
}

// ─── switchSession ───────────────────────────────────────────────

export function createSwitchSession(set: ChatSet, get: ChatGet) {
  return async (sessionId: string): Promise<void> => {
    const prevSessionId = get().activeSessionId;
    saveOutgoingSessionState(get);

    if (prevSessionId) {
      setSuppressLoadMessages(prevSessionId, false);
    }

    const dirInfo = getSessionDirectory(sessionId);
    const restoredDraft = getDraft(sessionId);
    const restoredInputMode = readSessionInputMode(sessionId) ?? useSettingsStore.getState().inputMode;

    restoreThinkingBudget(sessionId, "switch_session");

    const currentState = get();
    const restoredTodos = currentState.todosMap[sessionId] || [];
    const restoredQuestions = currentState.questionsMap[sessionId] || [];
    const restoredChildSessions = restoreOrRebuildChildSessions(sessionId, currentState);
    const shouldFetchTodos = restoredTodos.length === 0;

    // Save client-side data from previous session
    if (prevSessionId) {
      cacheClientSideErrors(currentState.messages, prevSessionId);
    }

    set({
      activeSessionId: sessionId,
      messages: [],
      isLoading: true,
      isStreaming: false,
      streamingMessage: null,
      pendingCount: 0,
      hasMoreMessages: false,
      nextCursor: null,
      isLoadingOlder: false,
      totalMessages: 0,
      pendingQuestions: restoredQuestions,
      pendingDelegates: [],
      sessionTodos: restoredTodos,
      workingDirectory: dirInfo?.workingDirectory ?? null,
      gitBranch: dirInfo?.gitBranch ?? null,
      isWorktree: dirInfo?.isWorktree ?? false,
      currentDraft: restoredDraft,
      sessionInputMode: restoredInputMode,
      // Limpa flags de agente para evitar "Pensando..." stale ou AgentWelcome fantasma
      viewingAgentId: null,
      creatingAgent: false,
      viewingChildSessionId: null,
      childViewMessages: [],
      childViewStreaming: null,
      childViewLoading: false,
      parentSessionTitle: '',
      childSessions: restoredChildSessions,
      // Persiste sessões filhas reconstruídas para sobreviver à troca de sessão.
      ...(Object.keys(restoredChildSessions).length > 0
        ? { childSessionsMap: { ...currentState.childSessionsMap, [sessionId]: restoredChildSessions } }
        : {}),
      contextUsage: getSessionContextUsage(sessionId),
      quotaUsage: null,
      sessionSummary: null,
      lastSentModel: null,
    });
    syncProviderDirectory(dirInfo?.workingDirectory ?? null);

    // Atualiza info git a partir do filesystem (async, não-bloqueante)
    if (dirInfo?.workingDirectory) {
      void refreshGitInfo(set, get, dirInfo.workingDirectory, sessionId);
    }

    get().markSessionRead(sessionId);
    set((s) => ({
      questionSessionIds: s.questionSessionIds.filter((id) => id !== sessionId),
    }));
    setLastActiveSessionId(sessionId);

    try {
      const provider = ensureBridgeAI();
      const sessionDir = get().workingDirectory ?? undefined;

      const fetched = await fetchSessionMessages(provider, sessionId, sessionDir);
      fetched.messages = mergeClientSideData(sessionId, fetched.messages);

      if (get().activeSessionId !== sessionId) return;

      if (shouldFetchTodos && provider.getSessionTodos) {
        const serverTodos = await provider.getSessionTodos(sessionId);
        if (serverTodos.length > 0 && get().activeSessionId === sessionId) {
          set((s) => ({
            sessionTodos: serverTodos,
            todosMap: { ...s.todosMap, [sessionId]: serverTodos },
          }));
        }
      }

      applyFetchedMessages(set, get, sessionId, fetched);
    } catch (error) {
      if (get().activeSessionId === sessionId) {
        set({ isLoading: false });
      }
      console.warn("[chatStore] Erro ao trocar sessão:", error instanceof Error ? error.message : error);
    }
  };
}

// ─── createNewSession ────────────────────────────────────────────

export function createCreateNewSession(set: ChatSet, get: ChatGet) {
  return (): void => {
    saveOutgoingSessionState(get);

    const defaultInputMode = useSettingsStore.getState().inputMode;

    // Clean up any pending per-session state from a previous new conversation
    // that was abandoned without sending a message
    removeSessionDirectory(PENDING_SESSION_KEY);
    removeSessionDisabledMcpServers(PENDING_SESSION_KEY);
    removeSessionDisabledSkills(PENDING_SESSION_KEY);
    removeSessionThinkingBudget(PENDING_SESSION_KEY);

    // Reset thinking budget so the previous session's value doesn't leak
    if (useFlagsStore.getState().isEnabled(FLAGS.PER_SESSION_CONFIG.key)) {
      useSettingsStore.getState().setThinkingBudget('off');
    }

    setLastActiveSessionId(null);
    set({
      activeSessionId: null,
      messages: [],
      streamingMessage: null,
      isStreaming: false,
      pendingCount: 0,
      replyingTo: null,
      pendingQuestions: [],
      pendingDelegates: [],
      sessionTodos: [],
      systemNotifications: [],
      workingDirectory: null,
      gitBranch: null,
      isWorktree: false,
      currentDraft: '',
      sessionInputMode: defaultInputMode,
      contextUsage: null,
      quotaUsage: null,
      sessionSummary: null,
      lastSentModel: null,
      creatingAgent: false,
      viewingAgentId: null,
      viewingChildSessionId: null,
      childViewMessages: [],
      childViewStreaming: null,
      childViewLoading: false,
      parentSessionTitle: '',
      childSessions: {},
    });
    syncProviderDirectory(null);
  };
}

// ─── createSessionWithModel ──────────────────────────────────────

export function createCreateSessionWithModel(set: ChatSet, get: ChatGet) {
  return async (modelId: string): Promise<void> => {
    const provider = ensureBridgeAI();

    const slashIdx = modelId.indexOf('/');
    const providerID = slashIdx >= 0 ? modelId.slice(0, slashIdx) : modelId;
    const modelID = slashIdx >= 0 ? modelId.slice(slashIdx + 1) : modelId;

    saveOutgoingSessionState(get);

    const session = await provider.createSession("Nova sessão", undefined, { providerID, modelID });
    const defaultInputMode = useSettingsStore.getState().inputMode;

    setLastActiveSessionId(session.id);
    set({
      activeSessionId: session.id,
      messages: [],
      streamingMessage: null,
      isStreaming: false,
      pendingCount: 0,
      replyingTo: null,
      pendingQuestions: [],
      pendingDelegates: [],
      sessionTodos: [],
      systemNotifications: [],
      workingDirectory: null,
      gitBranch: null,
      isWorktree: false,
      currentDraft: '',
      sessionInputMode: defaultInputMode,
      contextUsage: null,
      quotaUsage: null,
      sessionSummary: null,
      lastSentModel: null,
      viewingChildSessionId: null,
      childViewMessages: [],
      childViewStreaming: null,
      childViewLoading: false,
      parentSessionTitle: '',
      childSessions: {},
    });
    syncProviderDirectory(null);
    await get().loadSessions();
  };
}

// ─── updateSessionModel ──────────────────────────────────────────

export function createUpdateSessionModel(set: ChatSet, _get: ChatGet) {
  return async (sessionId: string, modelId: string): Promise<boolean> => {
    const provider = ensureBridgeAI();

    const slashIdx = modelId.indexOf('/');
    const providerID = slashIdx >= 0 ? modelId.slice(0, slashIdx) : modelId;
    const modelID = slashIdx >= 0 ? modelId.slice(slashIdx + 1) : modelId;

    const ok = await provider.updateSessionModel?.(sessionId, providerID, modelID);
    if (!ok) return false;

    set((s) => {
      const newSessions = s.sessions.map((sess) =>
        sess.id === sessionId ? { ...sess, providerID, modelID } : sess,
      );
      return { sessions: newSessions, sessionsMap: rebuildSessionsMap(newSessions) };
    });

    return true;
  };
}

// ─── createAgentSession ──────────────────────────────────────────

export function createCreateAgentSession(set: ChatSet, get: ChatGet) {
  return async (agentId: string, title?: string): Promise<string> => {
    // Capture pre-selected directory BEFORE saveOutgoingSessionState can
    // clear it — the user may have selected a directory on the AgentWelcome
    // screen (pre-session, activeSessionId === null).
    const pendingDir = get().workingDirectory;
    const pendingBranch = get().gitBranch;
    const pendingIsWorktree = get().isWorktree;

    saveOutgoingSessionState(get);

    const { createAgentSession: createOnServer } = useAgentStore.getState();
    const result = await createOnServer(agentId, title);

    const defaultInputMode = useSettingsStore.getState().inputMode;
    setLastActiveSessionId(result.id);

    await get().loadSessions();

    set({
      activeSessionId: result.id,
      viewingAgentId: null,
      messages: [],
      streamingMessage: null,
      isStreaming: false,
      pendingCount: 0,
      isLoading: false,
      replyingTo: null,
      pendingQuestions: [],
      pendingDelegates: [],
      sessionTodos: [],
      systemNotifications: [],
      // Preserve pre-selected directory instead of resetting to null
      workingDirectory: pendingDir,
      gitBranch: pendingBranch,
      isWorktree: pendingIsWorktree,
      currentDraft: '',
      sessionInputMode: defaultInputMode,
      contextUsage: null,
      quotaUsage: null,
      sessionSummary: null,
      lastSentModel: null,
      creatingAgent: false,
      sidebarTab: 'agents',
      viewingChildSessionId: null,
      childViewMessages: [],
      childViewStreaming: null,
      childViewLoading: false,
      parentSessionTitle: '',
      childSessions: {},
    });
    syncProviderDirectory(pendingDir);

    // Persist directory under the new session ID and clean up pending key
    if (pendingDir) {
      setSessionDirectory(result.id, pendingDir, pendingBranch, pendingIsWorktree);
    }
    removeSessionDirectory(PENDING_SESSION_KEY);

    // Migrate pending per-session blocklists (MCP + skills + thinking)
    // configured before the session existed (PENDING_SESSION_KEY)
    const pendingMcp = getSessionDisabledMcpServers(PENDING_SESSION_KEY);
    if (pendingMcp.length > 0) {
      setSessionDisabledMcpServers(result.id, pendingMcp);
    }
    removeSessionDisabledMcpServers(PENDING_SESSION_KEY);

    const pendingSkills = getSessionDisabledSkills(PENDING_SESSION_KEY);
    if (pendingSkills.length > 0) {
      setSessionDisabledSkills(result.id, pendingSkills);
    }
    removeSessionDisabledSkills(PENDING_SESSION_KEY);

    const pendingThinking = getSessionThinkingBudget(PENDING_SESSION_KEY);
    if (pendingThinking) {
      persistSessionThinkingBudget(result.id, pendingThinking);
    }
    removeSessionThinkingBudget(PENDING_SESSION_KEY);

    // Telemetry: track pending config migration to agent session
    const migratedCount = (pendingMcp.length > 0 ? 1 : 0) + (pendingSkills.length > 0 ? 1 : 0) + (pendingThinking ? 1 : 0);
    if (migratedCount > 0) {
      trackLog("per_session.pending_migrated", "INFO", {
        session_id: result.id,
        flow: "agent_session",
        mcp: String(pendingMcp.length > 0),
        skills: String(pendingSkills.length > 0),
        thinking: String(!!pendingThinking),
      }, result.id, "per-session");
      trackMetric("per_session.pending_migrated", "count", migratedCount);
    }

    return result.id;
  };
}

// ─── deleteSession ───────────────────────────────────────────────

export function createDeleteSession(set: ChatSet, get: ChatGet) {
  return async (sessionId: string): Promise<void> => {
    try {
      const bridge = getActiveBridge();
      if (bridge) {
        await bridge.sessions.delete(sessionId);
      }
      cleanupSessionData(sessionId);
      deleteClientSideCache(sessionId);
      const state = get();
      const newTodosMap = { ...state.todosMap };
      const newQuestionsMap = { ...state.questionsMap };
      const newChildSessionsMap = { ...state.childSessionsMap };
      delete newTodosMap[sessionId];
      delete newQuestionsMap[sessionId];
      delete newChildSessionsMap[sessionId];
      setSuppressLoadMessages(sessionId, false);

      const { [sessionId]: _deletedQueue, ...restQueues } = state.messageQueues;

      const newSessions = state.sessions.filter((s) => s.id !== sessionId);
      set({
        sessions: newSessions,
        sessionsMap: rebuildSessionsMap(newSessions),
        questionSessionIds: state.questionSessionIds.filter((id) => id !== sessionId),
        errorSessionIds: state.errorSessionIds.filter((id) => id !== sessionId),
        todosMap: newTodosMap,
        questionsMap: newQuestionsMap,
        childSessionsMap: newChildSessionsMap,
        messageQueues: restQueues,
      });
      if (state.activeSessionId === sessionId) {
        set({ activeSessionId: null, messages: [] });
      }
    } catch (error) {
      console.warn("[chatStore] Erro ao deletar sessão:", error instanceof Error ? error.message : error);
    }
  };
}

// ─── deleteMessage ───────────────────────────────────────────────

export function createDeleteMessage(set: ChatSet, get: ChatGet) {
  return async (sessionId: string, messageId: string): Promise<void> => {
    const bridge = getActiveBridge();
    if (!bridge?.sessions) {
      console.warn("[chatStore] deleteMessage: bridge não disponível");
      return;
    }

    try {
      await bridge.sessions.deleteMessage(sessionId, messageId);
      // H12: usar updater function pra evitar stale state (o await acima dá tempo
      // pra outro set() rodar — ex: streaming delta — tornando o `state` capturado obsoleto)
      set((s) => {
        const updates: Partial<ChatState> = {};
        if (s.activeSessionId === sessionId) {
          updates.messages = s.messages.filter((m) => m.id !== messageId);
        }
        if (s.viewingChildSessionId === sessionId) {
          updates.childViewMessages = s.childViewMessages.filter((m) => m.id !== messageId);
        }
        if (Object.keys(updates).length === 0) return s;
        return updates;
      });
    } catch (error) {
      console.warn("[chatStore] Erro ao deletar mensagem:", error instanceof Error ? error.message : error);
    }
  };
}

// ─── restoreLastSession ──────────────────────────────────────────

/** Fetches messages + todos + child sessions for a restored session. */
async function hydrateRestoredSession(
  set: ChatSet,
  get: ChatGet,
  sessionId: string,
  sessionsArray: import("@shadow/shared").SessionListItem[],
): Promise<void> {
  const provider = ensureBridgeAI();
  const restoredDir = get().workingDirectory ?? undefined;

  const fetched = await fetchSessionMessages(provider, sessionId, restoredDir);
  fetched.messages = mergeClientSideData(sessionId, fetched.messages);

  if (get().activeSessionId !== sessionId) return;

  if (provider.getSessionTodos) {
    const serverTodos = await provider.getSessionTodos(sessionId);
    if (serverTodos.length > 0 && get().activeSessionId === sessionId) {
      set((s) => ({
        sessionTodos: serverTodos,
        todosMap: { ...s.todosMap, [sessionId]: serverTodos },
      }));
    }
  }

  const restoredChildSessions = restoreOrRebuildChildSessions(sessionId, {
    ...get(),
    sessions: sessionsArray,
  } as import("./types").ChatState);

  const childMapUpdate = Object.keys(restoredChildSessions).length > 0
    ? { childSessionsMap: { ...get().childSessionsMap, [sessionId]: restoredChildSessions } }
    : {};

  applyFetchedMessages(set, get, sessionId, fetched, {
    childSessions: restoredChildSessions,
    ...childMapUpdate,
  });
}

export function createRestoreLastSession(set: ChatSet, get: ChatGet) {
  return async (): Promise<void> => {
    console.log("[chatStore] restoreLastSession: iniciando...");

    const lastActiveId = getLastActiveSessionId();
    console.log("[chatStore] restoreLastSession: lastActiveSessionId =", lastActiveId);
    if (!lastActiveId) {
      console.log("[chatStore] restoreLastSession: sem sessão anterior, abortando");
      return;
    }

    console.log("[chatStore] restoreLastSession: aguardando provider ficar pronto...");
    await waitForProviderReady();
    console.log("[chatStore] restoreLastSession: provider pronto, providerReady =", get().providerReady);

    if (!get().providerReady) {
      console.warn("[chatStore] restoreLastSession: provider não está saudável, abortando restauração");
      return;
    }

    try {
      const bridge = getActiveBridge();
      if (!bridge) {
        console.warn("[chatStore] restoreLastSession: bridge não disponível, abortando restauração");
        return;
      }
      let sessionsArray: import("@shadow/shared").SessionListItem[];
      try {
        sessionsArray = await bridge.sessions.list();
      } catch {
        console.warn("[chatStore] restoreLastSession: falha ao listar sessões via bridge");
        return;
      }
      const sessionData = sessionsArray.find((s) => s.id === lastActiveId);

      if (sessionData) {
        console.log("[chatStore] restoreLastSession: sessão encontrada no servidor, restaurando...");

        const dirInfo = getSessionDirectory(lastActiveId);
        const restoredDraft = getDraft(lastActiveId);
        const restoredInputMode = readSessionInputMode(lastActiveId) ?? 'build';

        restoreThinkingBudget(lastActiveId, "restore_last_session");

        set({
          activeSessionId: lastActiveId,
          isLoading: true,
          workingDirectory: dirInfo?.workingDirectory ?? null,
          gitBranch: dirInfo?.gitBranch ?? null,
          isWorktree: dirInfo?.isWorktree ?? false,
          currentDraft: restoredDraft,
          sessionInputMode: restoredInputMode,
          contextUsage: getSessionContextUsage(lastActiveId),
        });
        syncProviderDirectory(dirInfo?.workingDirectory ?? null);

        // Atualiza info git a partir do filesystem (async, não-bloqueante)
        if (dirInfo?.workingDirectory) {
          void refreshGitInfo(set, get, dirInfo.workingDirectory, lastActiveId);
        }

        const sessionEntry = {
          id: lastActiveId,
          title: sessionData.title || 'Sem título',
          createdAt: sessionData.createdAt || Date.now(),
          updatedAt: sessionData.updatedAt || sessionData.createdAt || Date.now(),
        };
        set((s) => {
          if (s.sessions.some((sess) => sess.id === lastActiveId)) return s;
          const newSessions = [sessionEntry, ...s.sessions];
          return { sessions: newSessions, sessionsMap: rebuildSessionsMap(newSessions) };
        });

        await hydrateRestoredSession(set, get, lastActiveId, sessionsArray);
      } else {
        console.log("[chatStore] restoreLastSession: sessão não existe mais no servidor, limpando referência");
        setLastActiveSessionId(null);
        cleanupSessionData(lastActiveId);
      }
    } catch (err) {
      console.error("[chatStore] restoreLastSession: erro ao restaurar sessão:", err);
      if (get().activeSessionId === lastActiveId) {
        set({ isLoading: false });
      }
    }
  };
}

// ─── Child Session Actions ───────────────────────────────────────

/**
 * Finds the last unlinked child-session tool step index in a list of steps.
 * Returns -1 if no eligible step is found.
 */
function findUnlinkedChildStepIndex(steps: import("@shadow/shared").ToolStep[]): number {
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i];
    const normalized = step.toolName.split("__").pop()?.toLowerCase() ?? step.toolName.toLowerCase();
    if (CHILD_SESSION_TOOL_NAMES.has(normalized) && !step.childSessionId) {
      return i;
    }
  }
  return -1;
}

/**
 * Links a child session to the appropriate tool step in streaming or committed messages.
 */
function linkChildToToolStep(s: ChatState, result: Partial<ChatState>, childSessionId: string): void {
  // Case 1: Tool step still in streamingMessage
  const sm = s.streamingMessage;
  if (sm?.toolSteps?.length) {
    const targetIdx = findUnlinkedChildStepIndex(sm.toolSteps);
    if (targetIdx >= 0) {
      result.streamingMessage = {
        ...sm,
        toolSteps: sm.toolSteps.map((step, i) =>
          i === targetIdx ? { ...step, childSessionId } : step,
        ),
      };
      return;
    }
  }

  // Case 2: Tool step already committed to messages[]
  const msgs = s.messages;
  for (let mi = msgs.length - 1; mi >= 0; mi--) {
    const msg = msgs[mi];
    if (msg.role !== "assistant" || !msg.toolSteps?.length) continue;
    const targetIdx = findUnlinkedChildStepIndex(msg.toolSteps);
    if (targetIdx >= 0) {
      result.messages = msgs.map((m, i) =>
        i === mi ? { ...m, toolSteps: m.toolSteps!.map((step, si) =>
          si === targetIdx ? { ...step, childSessionId } : step,
        ) } : m,
      );
      return;
    }
  }
}

export function createRegisterChildSession(set: ChatSet, _get: ChatGet) {
  return (info: ChildSessionInfo): void => {
    set((s) => {
      const updatedChildSessions = { ...s.childSessions, [info.sessionId]: info };
      const parentId = info.parentSessionId;
      const parentMap = s.childSessionsMap[parentId] || {};

      const result: Partial<ChatState> = {
        childSessions: updatedChildSessions,
        childSessionsMap: {
          ...s.childSessionsMap,
          [parentId]: { ...parentMap, [info.sessionId]: info },
        },
      };

      // Link childSessionId to the running tool step so the UI can display ChildSessionInfo
      if (s.activeSessionId === parentId) {
        linkChildToToolStep(s, result, info.sessionId);
      }

      return result;
    });
  };
}

export function createUpdateChildSession(set: ChatSet, _get: ChatGet) {
  return (sessionId: string, updates: Partial<ChildSessionInfo>): void => {
    set((s) => {
      const existing = s.childSessions[sessionId];
      if (!existing) return s;
      const updated = { ...existing, ...updates };
      const updatedChildSessions = { ...s.childSessions, [sessionId]: updated };
      const parentId = existing.parentSessionId;
      const parentMap = s.childSessionsMap[parentId] || {};
      return {
        childSessions: updatedChildSessions,
        childSessionsMap: {
          ...s.childSessionsMap,
          [parentId]: { ...parentMap, [sessionId]: updated },
        },
      };
    });
  };
}

export function createNavigateToChild(set: ChatSet, get: ChatGet) {
  return async (childSessionId: string): Promise<void> => {
    const state = get();
    const parentId = state.activeSessionId;
    const parentSession = parentId ? state.sessionsMap.get(parentId) : undefined;
    const parentTitle = parentSession?.title || 'Sessão principal';

    set({
      viewingChildSessionId: childSessionId,
      childViewMessages: [],
      childViewStreaming: null,
      childViewLoading: true,
      parentSessionTitle: parentTitle,
    });

    try {
      const provider = ensureBridgeAI();
      const messages = await provider.getSessionMessages(childSessionId);
      if (get().viewingChildSessionId === childSessionId) {
        set({ childViewMessages: messages, childViewLoading: false });
      }
    } catch (error) {
      console.warn('[chatStore] Erro ao carregar mensagens do sub-agent:', error instanceof Error ? error.message : error);
      if (get().viewingChildSessionId === childSessionId) {
        set({ childViewLoading: false });
      }
    }
  };
}

export function createNavigateBack(set: ChatSet, _get: ChatGet) {
  return (): void => {
    set({
      viewingChildSessionId: null,
      childViewMessages: [],
      childViewStreaming: null,
      childViewLoading: false,
      parentSessionTitle: '',
    });
  };
}

// ─── Working Directory ───────────────────────────────────────────

export function createSetWorkingDirectory(set: ChatSet, get: ChatGet) {
  return (dir: string | null, branch: string | null, isWorktree?: boolean): void => {
    set({ workingDirectory: dir, gitBranch: branch, isWorktree: isWorktree ?? false });
    syncProviderDirectory(dir);

    // Persist directory to localStorage — use PENDING_SESSION_KEY when no
    // active session so the directory survives state resets (e.g. when the
    // user selects a directory on "Nova Conversa" before sending a message).
    const sessionId = get().activeSessionId ?? PENDING_SESSION_KEY;
    if (dir) {
      setSessionDirectory(sessionId, dir, branch, isWorktree);
    } else {
      setSessionDirectory(sessionId, '', null, false);
    }
  };
}

// ─── forkSession ─────────────────────────────────────────────────

export function createForkSession(set: ChatSet, get: ChatGet) {
  return async (messageId: string): Promise<void> => {
    const { activeSessionId } = get();
    if (!activeSessionId) return;

    const bridge = getActiveBridge();
    if (!bridge?.sessions?.fork) {
      console.warn('[forkSession] fork não suportado pela bridge atual, abortando');
      return;
    }

    try {
      const newSession = await bridge.sessions.fork(activeSessionId, messageId);

      // Prepend new session to list and redirect
      const state = get();
      const newSessions = [newSession, ...state.sessions];
      set({
        sessions: newSessions,
        sessionsMap: rebuildSessionsMap(newSessions),
      });

      await get().switchSession(newSession.id);
    } catch (error) {
      console.error('[forkSession] falha ao criar fork:', error instanceof Error ? error.message : error);
    }
  };
}

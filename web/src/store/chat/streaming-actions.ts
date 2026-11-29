/**
 * Streaming actions for the chat store.
 *
 * Extracted from chatStore.ts — the sendMessage action with all streaming
 * callbacks (onTextDelta, onThinkingDelta, onTextDone, onToolStart,
 * onToolUpdate, onError, onStatusChange).
 *
 * This is the largest action in the store (~680 lines in the original).
 */

import type {
  ChatMessage,
  ToolStep,
  AIModelConfig,
  FileAttachment,
  ReplyReference,
} from "@shadow/shared";
import { ensureBridgeAI } from "../providerStore";
import { processAndStripActions } from "@/lib/chat-actions";
import { useSettingsStore } from "../settingsStore";
import { playSound } from "@/lib/sounds";
import { getAvailableModels } from "@/lib/constants";
import { trackLog, trackMetric } from "@/lib/telemetry";
import {
  setLastActiveSessionId,
  setSessionDirectory,
  removeSessionDirectory,
  setSessionInputMode as persistSessionInputMode,
  getSessionDisabledMcpServers,
  setSessionDisabledMcpServers,
  removeSessionDisabledMcpServers,
  getSessionDisabledSkills,
  setSessionDisabledSkills,
  removeSessionDisabledSkills,
  getSessionThinkingBudget,
  setSessionThinkingBudget,
  removeSessionThinkingBudget,
  getSessionDirectory,
  PENDING_SESSION_KEY,
} from "@/lib/session-helpers";
import type { ChatSet, ChatGet } from "./types";
import { PENDING_QUEUE_KEY, rebuildSessionsMap, patchSessionInMap } from "./types";
import {
  sendDesktopNotification,
  setSuppressLoadMessages,
} from "./helpers";
import { buildSystemPrompt } from "./system-prompt";

// ─── Helpers de Callbacks do Streaming ─────────────────────────────

/** Upsert de um tool step num array por ID.
 *  @internal — exportado apenas para testes */
export function upsertStep(steps: ToolStep[], step: ToolStep): ToolStep[] {
  const idx = steps.findIndex((es) => es.id === step.id);
  if (idx < 0) return [...steps, step];

  // Merge: incoming step wins, but preserve client-only fields that the
  // server doesn't know about (childSessionId is set by registerChildSession
  // and would be lost if we blindly replaced the step).
  return steps.map((es, i) => {
    if (i !== idx) return es;
    const merged = { ...es, ...step };
    // Preserve childSessionId if the incoming step doesn't carry it
    if (es.childSessionId && !step.childSessionId) {
      merged.childSessionId = es.childSessionId;
    }
    return merged;
  });
}

/**
 * Commits the current streaming message into messages[] and starts a new one.
 * Used when a new messageId arrives mid-stream (multi-turn continuation).
 */
export function commitAndStartNew(
  s: ReturnType<ChatGet>,
  assistantPlaceholderId: string,
  newMessageId: string,
  initial: { content?: string; thinkingContent?: string; toolSteps?: ToolStep[] },
): Partial<ReturnType<ChatGet>> {
  const sm = s.streamingMessage;
  if (!sm) {
    // Sem streaming message — criar nova
    const newMsg: ChatMessage = {
      id: newMessageId,
      role: "assistant",
      content: "",
      timestamp: new Date().toISOString(),
      isStreaming: true,
      ...(initial.thinkingContent ? { thinkingContent: initial.thinkingContent } : {}),
    };
    return {
      messages: [...s.messages, newMsg],
      isStreaming: true,
      streamingMessage: {
        id: newMessageId,
        content: initial.content ?? "",
        thinkingContent: initial.thinkingContent ?? "",
        toolSteps: initial.toolSteps ?? [],
      },
    };
  }

  // Commit current streaming message
  const committed = s.messages.map((m) => {
    if (m.id === assistantPlaceholderId || m.id === sm.id) {
      return {
        ...m,
        id: sm.id !== assistantPlaceholderId ? sm.id : m.id,
        content: sm.content,
        thinkingContent: sm.thinkingContent || undefined,
        toolSteps: sm.toolSteps.length > 0 ? sm.toolSteps : m.toolSteps,
        isStreaming: false,
      };
    }
    return m;
  });

  const newMsg: ChatMessage = {
    id: newMessageId,
    role: "assistant",
    content: "",
    timestamp: new Date().toISOString(),
    isStreaming: true,
    ...(initial.thinkingContent ? { thinkingContent: initial.thinkingContent } : {}),
  };

  return {
    messages: [...committed, newMsg],
    isStreaming: true,
    streamingMessage: {
      id: newMessageId,
      content: initial.content ?? "",
      thinkingContent: initial.thinkingContent ?? "",
      toolSteps: initial.toolSteps ?? [],
    },
  };
}

/** Shared handler for onToolStart and onToolUpdate — identical logic. */
function handleToolEvent(
  set: ChatSet, get: ChatGet,
  sessionId: string, assistantPlaceholderId: string,
  messageId: string, step: ToolStep,
): void {
  if (get().activeSessionId !== sessionId) return;

  set((s) => {
    const sm = s.streamingMessage;

    // Caso 1: Mesmo messageId (ou placeholder)
    if (sm && (sm.id === messageId || sm.id === assistantPlaceholderId)) {
      return {
        isStreaming: true,
        streamingMessage: {
          ...sm,
          id: messageId,
          toolSteps: upsertStep(sm.toolSteps, step),
        },
      };
    }

    // Caso 2: Novo messageId (continuação)
    return commitAndStartNew(s, assistantPlaceholderId, messageId, { toolSteps: [step] });
  });
}

// ─── C4: Module-level abort controllers for in-flight sendMessage calls ──
// Keyed by a unique sendId so abort-compact-actions can signal cancellation
// even when activeSessionId is still null (session being created).
export const inflight = new Map<string, AbortController>();

// ─── Helpers for sendMessage callbacks ──────────────────────────────

/** Migrate pending per-session configs (MCP, skills, thinking) from PENDING_SESSION_KEY to the real session. */
function migratePendingSessionConfigs(sessionId: string): void {
  const pendingMcp = getSessionDisabledMcpServers(PENDING_SESSION_KEY);
  if (pendingMcp.length > 0) {
    setSessionDisabledMcpServers(sessionId, pendingMcp);
    removeSessionDisabledMcpServers(PENDING_SESSION_KEY);
  }
  const pendingSkills = getSessionDisabledSkills(PENDING_SESSION_KEY);
  if (pendingSkills.length > 0) {
    setSessionDisabledSkills(sessionId, pendingSkills);
    removeSessionDisabledSkills(PENDING_SESSION_KEY);
  }
  const pendingThinking = getSessionThinkingBudget(PENDING_SESSION_KEY);
  if (pendingThinking) {
    setSessionThinkingBudget(sessionId, pendingThinking);
    removeSessionThinkingBudget(PENDING_SESSION_KEY);
  }

  const migratedCount = (pendingMcp.length > 0 ? 1 : 0) + (pendingSkills.length > 0 ? 1 : 0) + (pendingThinking ? 1 : 0);
  if (migratedCount > 0) {
    trackLog("per_session.pending_migrated", "INFO", {
      session_id: sessionId,
      mcp: String(pendingMcp.length > 0),
      skills: String(pendingSkills.length > 0),
      thinking: String(!!pendingThinking),
    }, sessionId, "per-session");
    trackMetric("per_session.pending_migrated", "count", migratedCount);
  }
}

/** Classify a catch-block error into user-facing message. */
function buildUserFacingError(errorMessage: string): string {
  if (errorMessage.includes("fetch") || errorMessage.includes("ECONNREFUSED") || errorMessage.includes("network")) {
    return "Não consegui me conectar ao servidor. Verifique se o ghost-server está rodando.";
  }
  if (errorMessage.includes("sessão") || errorMessage.includes("session")) {
    return `Erro na sessão: ${errorMessage}`;
  }
  return `Erro ao processar sua mensagem: ${errorMessage}`;
}

/** Finalize steps: mark running steps as completed. */
function finalizeSteps(steps: ToolStep[] | undefined): ToolStep[] | undefined {
  return steps?.map((step) =>
    step.status === "running"
      ? { ...step, status: "completed" as const, completedAt: new Date().toISOString() }
      : step,
  );
}

/** Handle onTextDone: commit streaming message and process embedded actions. */
function handleTextDone(
  set: ChatSet,
  get: ChatGet,
  sessionId: string | null | undefined,
  assistantPlaceholderId: string,
  messageId: string,
  fullText: string,
  clearBuffers: () => void,
): void {
  if (get().activeSessionId !== sessionId) return;
  clearBuffers();

  set((s) => {
    const sm = s.streamingMessage;
    const hasDirectMsg = s.messages.some(
      (m) => m.id === messageId || m.id === assistantPlaceholderId,
    );
    if (!hasDirectMsg) return s;
    return {
      messages: s.messages.map((m) => {
        if (m.id === messageId || m.id === assistantPlaceholderId) {
          return {
            ...m,
            id: messageId,
            content: fullText || sm?.content || m.content,
            thinkingContent: sm?.thinkingContent || m.thinkingContent || undefined,
            toolSteps: (sm?.toolSteps && sm.toolSteps.length > 0) ? sm.toolSteps : m.toolSteps,
            isStreaming: false,
          };
        }
        return m;
      }),
      streamingMessage: null,
      pendingCount: Math.max(0, s.pendingCount - 1),
    };
  });

  if (fullText && fullText.includes('<!--shadow-action:')) {
    processAndStripActions(fullText).then((cleanText) => {
      if (cleanText !== fullText) {
        set((s) => ({
          messages: s.messages.map((m) =>
            m.id === messageId ? { ...m, content: cleanText } : m,
          ),
        }));
      }
    }).catch((err) => {
      console.error('[chatStore] Erro ao processar chat actions:', err);
    });
  }

  if (typeof document !== 'undefined' && document.hidden) {
    const settings = useSettingsStore.getState();
    const preview = (fullText || '').replaceAll(/<!--.*?-->/g, '').trim().slice(0, 100);
    if (settings.desktopNotifications && settings.notifyOnComplete && preview) {
      sendDesktopNotification('Shadow', preview);
    }
  }
}

/** Build the error message state for onError callback. */
function buildErrorState(
  s: ReturnType<ChatGet>,
  assistantPlaceholderId: string,
  messageId: string,
  error: string,
  errorCategory: string | undefined,
): Partial<ReturnType<ChatGet>> {
  const { isAuth, isNotConfigured } = classifyAuthError(error, errorCategory);

  let friendlyError: string;
  if (isNotConfigured) {
    friendlyError = "Token do provedor não configurado. Adicione-o nas configurações.";
  } else if (isAuth) {
    friendlyError = "Token de autenticação expirado ou inválido. Atualize em Settings → Providers.";
  } else {
    friendlyError = error;
  }

  const sm = s.streamingMessage;
  const partialContent = sm?.content || "";
  let resolvedCategory: string | undefined;
  if (isAuth) {
    resolvedCategory = isNotConfigured ? "not_configured" : "auth";
  } else {
    resolvedCategory = errorCategory;
  }
  const isAuthLike = isAuth || isNotConfigured;
  let errorText: string;
  if (isAuthLike) {
    errorText = partialContent ? partialContent + `\n\nErro: ${friendlyError}` : `Erro: ${friendlyError}`;
  } else {
    errorText = partialContent;
  }

  return {
    messages: s.messages.map((m) => {
      if (m.id === messageId || m.id === assistantPlaceholderId) {
        return {
          ...m,
          id: messageId || assistantPlaceholderId,
          content: errorText,
          thinkingContent: sm?.thinkingContent || m.thinkingContent || undefined,
          toolSteps: (sm?.toolSteps && sm.toolSteps.length > 0) ? sm.toolSteps : m.toolSteps,
          isStreaming: false,
          errorCategory: resolvedCategory,
          errorDetail: isAuthLike ? undefined : friendlyError,
        };
      }
      return m;
    }),
    isStreaming: false,
    streamingMessage: null,
    pendingCount: Math.max(0, s.pendingCount - 1),
    retryInfo: null,
    pendingQuestions: [],
    questionSessionIds: [],
    questionsMap: { ...s.questionsMap, [s.activeSessionId!]: [] },
  };
}

/** Handle idle status: commit residual streaming, drain queue, play sound. */
function handleIdleStatus(
  set: ChatSet,
  get: ChatGet,
  sessionId: string | null | undefined,
  assistantPlaceholderId: string,
  clearBuffers: () => void,
  soundPlayed: boolean,
): void {
  clearBuffers();
  setSuppressLoadMessages(sessionId ?? null, false);

  // C3 fix: always drain queue
  get().processNextInQueue(sessionId!);

  if (get().activeSessionId !== sessionId) return;

  if (!soundPlayed) playSound("receive");

  set((s) => {
    const sm = s.streamingMessage;
    return {
      isStreaming: false,
      streamingMessage: null,
      pendingCount: 0,
      retryInfo: null,
      messages: s.messages.map((m) => {
        if (sm && (m.id === sm.id || m.id === assistantPlaceholderId) && m.isStreaming) {
          return {
            ...m,
            id: sm.id !== assistantPlaceholderId ? sm.id : m.id,
            content: sm.content || m.content,
            thinkingContent: sm.thinkingContent || m.thinkingContent || undefined,
            isStreaming: false,
            toolSteps: finalizeSteps(sm.toolSteps.length > 0 ? sm.toolSteps : m.toolSteps),
          };
        }
        if (!m.isStreaming) return m;
        return { ...m, isStreaming: false, toolSteps: finalizeSteps(m.toolSteps) };
      }),
    };
  });

  get()
    .loadMessages()
    .catch((err) => console.warn("[chatStore] Erro no loadMessages pós-idle:", err))
    .finally(() => get().processNextInQueue(sessionId!));
}

// ─── sendMessage ──────────────────────────────────────────────────

/**
 * Classifica um erro como auth/not_configured baseado na categoria do backend
 * ou heurística de texto (fallback para erros que não vêm classificados).
 */
export function classifyAuthError(
  error: string,
  errorCategory?: string,
): { isAuth: boolean; isNotConfigured: boolean } {
  const lower = error.toLowerCase();

  const isNotConfigured =
    errorCategory === "not_configured" ||
    lower.includes("not configured");

  const isAuth =
    isNotConfigured ||
    errorCategory === "auth" ||
    lower.includes("401") ||
    lower.includes("unauthorized") ||
    lower.includes("invalid token") ||
    (lower.includes("token") && lower.includes("expir"));

  return { isAuth, isNotConfigured };
}

/** Create a new session, migrate pending configs, and persist state. Returns the new session ID. */
async function createNewSession(
  provider: ReturnType<typeof ensureBridgeAI>,
  messageContent: string,
  abortController: AbortController,
  set: ChatSet,
  get: ChatGet,
): Promise<string> {
  const sessionTitle = messageContent.length > 50
    ? messageContent.slice(0, 50).trim() + "..."
    : messageContent.trim();
  const currentModel = useSettingsStore.getState().selectedModel;
  const modelSlashIdx = currentModel.indexOf('/');
  const sessionProviderID = modelSlashIdx >= 0 ? currentModel.slice(0, modelSlashIdx) : currentModel;
  const sessionModelID = modelSlashIdx >= 0 ? currentModel.slice(modelSlashIdx + 1) : currentModel;
  const session = await provider.createSession(sessionTitle, undefined, {
    providerID: sessionProviderID,
    modelID: sessionModelID,
  });

  if (abortController.signal.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }

  const sessionId = session.id;
  set({ activeSessionId: sessionId });

  const pendingQueue = get().messageQueues[PENDING_QUEUE_KEY];
  if (pendingQueue && pendingQueue.length > 0) {
    set((s) => {
      const { [PENDING_QUEUE_KEY]: _pending, ...rest } = s.messageQueues;
      return {
        messageQueues: {
          ...rest,
          [sessionId]: [...(rest[sessionId] || []), ...pendingQueue],
        },
      };
    });
  }

  setLastActiveSessionId(session.id);

  const currentDir = get().workingDirectory;
  if (currentDir) {
    setSessionDirectory(session.id, currentDir, get().gitBranch, get().isWorktree);
  } else {
    const pendingDir = getSessionDirectory(PENDING_SESSION_KEY);
    if (pendingDir?.workingDirectory) {
      setSessionDirectory(session.id, pendingDir.workingDirectory, pendingDir.gitBranch ?? null, pendingDir.isWorktree);
    }
  }
  removeSessionDirectory(PENDING_SESSION_KEY);
  migratePendingSessionConfigs(session.id);
  persistSessionInputMode(session.id, get().sessionInputMode);

  set((s) => {
    const newSessions = [
      {
        id: session.id,
        title: session.title,
        createdAt: session.createdAt,
        updatedAt: session.createdAt,
        providerID: session.providerID,
        modelID: session.modelID,
      },
      ...s.sessions,
    ];
    return { sessions: newSessions, sessionsMap: rebuildSessionsMap(newSessions) };
  });

  return sessionId;
}

/** Mark a session as having an error (deduped). */
function markSessionError(set: ChatSet, sessionId: string): void {
  set((s) => ({
    errorSessionIds: (s.errorSessionIds ?? []).includes(sessionId)
      ? s.errorSessionIds
      : [...(s.errorSessionIds ?? []), sessionId],
  }));
}

/** Send desktop + sound notifications on error if enabled. */
function notifyOnError(error: string): void {
  const errorSettings = useSettingsStore.getState();
  if (errorSettings.desktopNotifications && errorSettings.notifyOnError) {
    sendDesktopNotification('Shadow — Erro', error.slice(0, 100));
  }
  if (errorSettings.notifyOnError) {
    playSound("receive");
  }
}

/** Prepare optimistic state before sending: clear reply, add user message, play sound. */
function prepareSendState(
  set: ChatSet,
  get: ChatGet,
  messageContent: string,
  replyRef: ReplyReference | null,
  attachments: FileAttachment[] | undefined,
  isSilent: boolean,
): void {
  const tempId = `temp-${Date.now()}`;
  set((s) => {
    const activeId = s.activeSessionId;
    const base: Partial<ReturnType<ChatGet>> = {
      replyingTo: null,
      pendingQuestions: [],
      questionSessionIds: [],
      ...(activeId ? { questionsMap: { ...s.questionsMap, [activeId]: [] } } : {}),
      pendingCount: s.pendingCount + 1,
    };
    if (!isSilent) {
      const userMsg: ChatMessage = {
        id: tempId,
        role: "user",
        content: messageContent,
        timestamp: new Date().toISOString(),
        ...(replyRef ? { replyTo: replyRef } : {}),
        ...(attachments && attachments.length > 0 ? { attachments } : {}),
      };
      base.messages = [...s.messages, userMsg];
    }
    return base;
  });

  if (!isSilent) {
    playSound("send");
  }
}

/** Build the catch-block error state update and error message. */
function handleSendError(
  error: unknown,
  sessionId: string | undefined,
  set: ChatSet,
  get: ChatGet,
): void {
  const errorMessage = error instanceof Error ? error.message : "Erro desconhecido";
  console.error("[chatStore] Erro ao enviar mensagem:", errorMessage);
  setSuppressLoadMessages(sessionId ?? null, false);

  set((s) => ({
    messages: s.messages.filter((m) => !m.isStreaming),
    isStreaming: false,
    streamingMessage: null,
    pendingCount: Math.max(0, s.pendingCount - 1),
    retryInfo: null,
  }));

  const userFacingError = buildUserFacingError(errorMessage);
  const errorMsg: ChatMessage = {
    id: `error-${Date.now()}`,
    role: "assistant",
    content: userFacingError,
    timestamp: new Date().toISOString(),
  };
  set((s) => ({ messages: [...s.messages, errorMsg] }));

  if (sessionId) get().processNextInQueue(sessionId);
}

/** Clear streaming state after an intentional abort (user cancelled). */
function clearAbortedStreamState(set: ChatSet, get: ChatGet, sessionId: string | undefined): void {
  set((s) => ({
    messages: s.messages.filter((m) => !m.isStreaming),
    isStreaming: false,
    streamingMessage: null,
    pendingCount: Math.max(0, s.pendingCount - 1),
    retryInfo: null,
  }));
  if (sessionId) get().processNextInQueue(sessionId);
}

/** Check if the message should be enqueued rather than sent immediately. */
function shouldEnqueue(get: ChatGet, fromQueue: boolean | undefined): boolean {
  if (fromQueue) return false;
  const { isStreaming, pendingCount, activeSessionId, messageQueues } = get();
  const isBusy = isStreaming || pendingCount > 0;
  const queueKey = activeSessionId ?? PENDING_QUEUE_KEY;
  const hasQueue = (messageQueues[queueKey]?.length ?? 0) > 0;
  return isBusy || hasQueue;
}

export function createSendMessage(set: ChatSet, get: ChatGet) {
  return async (content: string, attachments?: FileAttachment[], options?: { _fromQueue?: boolean; silent?: boolean; _targetSessionId?: string }): Promise<void> => {
    // ─── Message Queue: enfileirar se a sessão está busy OU já tem fila ─
    if (shouldEnqueue(get, options?._fromQueue)) {
      get().enqueueMessage(content, attachments);
      return;
    }

    // Verificar se há reply em andamento e montar conteúdo com referência
    let messageContent = content;
    const replyRef = get().replyingTo;
    if (replyRef) {
      messageContent = `> Em resposta a: "${replyRef.content.slice(0, 100)}"\n\n${content}`;
    }

    // Detect background send — targeting a session that is not currently active
    const isBackgroundSend = !!options?._targetSessionId && options._targetSessionId !== get().activeSessionId;

    // ── Batch 1: limpar reply + perguntas + adicionar msg otimista (1 set() em vez de 3) ──
    // Skip for background sends — avoid polluting the active session state
    const isSilent = !!options?.silent;
    if (!isBackgroundSend) {
      prepareSendState(set, get, messageContent, replyRef, attachments, isSilent);
    }

    // Capture sessionId before try for use in catch without race condition
    // (se o usuário trocar de sessão durante o voo, o catch drena a fila certa)
    // _targetSessionId: queue drain pode enviar pra sessão que não está ativa —
    // o backend roteia por sessionId, então funciona corretamente.
    let sessionId = options?._targetSessionId ?? get().activeSessionId;

    // C4: local AbortController — allows cancelling createSession in flight
    const sendId = `send-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    const abortController = new AbortController();
    inflight.set(sendId, abortController);

    try {
      const provider = ensureBridgeAI();

      // Criar sessão se não existir
      if (!sessionId) {
        sessionId = await createNewSession(provider, messageContent, abortController, set, get);
      }

      // ── Batch 2: bump updatedAt + save model/variant na sessão (1 set() em vez de 2) ──
      // Resolver modelo: sessão ativa tem precedência sobre default global
      const activeSession = get().sessionsMap.get(sessionId);
      const resolvedModel = (activeSession?.providerID && activeSession?.modelID)
        ? `${activeSession.providerID}/${activeSession.modelID}`
        : useSettingsStore.getState().selectedModel;
      const [providerID, ...modelParts] = resolvedModel.split("/");
      const modelID = modelParts.join("/");
      const modelConfig: AIModelConfig = { providerID, modelID };

      // Resolver variant (thinking)
      const thinkingBudget = useSettingsStore.getState().thinkingBudget;
      const modelDef = getAvailableModels().find((m) => m.id === resolvedModel);
      const sentVariant = (thinkingBudget !== 'off' && modelDef?.thinking) ? thinkingBudget : undefined;

      set((s) => {
        const updated = { updatedAt: Date.now(), providerID, modelID, variant: sentVariant || '' };
        const newSessions = s.sessions.map((sess) =>
          sess.id === sessionId ? { ...sess, ...updated } : sess,
        );
        // patchSessionInMap: O(1) Map clone+set vs rebuildSessionsMap O(n) iteration
        const existingEntry = s.sessionsMap.get(sessionId!);
        const newMap = existingEntry
          ? patchSessionInMap(s.sessionsMap, sessionId!, { ...existingEntry, ...updated })
          : rebuildSessionsMap(newSessions);
        return {
          sessions: newSessions,
          sessionsMap: newMap,
          lastSentModel: { providerID, modelID, variant: sentVariant },
        };
      });

      // Placeholder para o messageId do assistant
      const assistantPlaceholderId = `pending-${Date.now()}`;

      // Flag para evitar som duplicado
      let soundPlayed = false;

      // ── Batching de deltas via rAF ──
      // Em vez de set() por cada token SSE (~50-200x/s), acumular deltas em buffer
      // e flush 1x por frame (~60fps). Reduz criação de objetos e notificações de subscribers.
      let textDeltaBuffer = "";
      let thinkingDeltaBuffer = "";
      let lastDeltaMessageId = "";
      let deltaRafId: number | null = null;

      /** Flush dos buffers acumulados para o store Zustand — 1x por frame */
      const flushDeltaBuffers = () => {
        deltaRafId = null;
        const textBatch = textDeltaBuffer;
        const thinkingBatch = thinkingDeltaBuffer;
        const msgId = lastDeltaMessageId;
        textDeltaBuffer = "";
        thinkingDeltaBuffer = "";

        if (!textBatch && !thinkingBatch) return;

        set((s) => {
          const sm = s.streamingMessage;
          if (sm && (sm.id === msgId || sm.id === assistantPlaceholderId)) {
            return {
              isStreaming: true,
              streamingMessage: {
                ...sm,
                id: msgId,
                content: textBatch ? sm.content + textBatch : sm.content,
                thinkingContent: thinkingBatch ? sm.thinkingContent + thinkingBatch : sm.thinkingContent,
              },
            };
          }
          // Novo messageId — commit anterior e começar novo (usa texto acumulado)
          return commitAndStartNew(s, assistantPlaceholderId, msgId, {
            content: textBatch || undefined,
            thinkingContent: thinkingBatch || undefined,
          });
        });
      };

      /** Agendar flush no próximo frame (debounce — 1 rAF por batch) */
      const scheduleDeltaFlush = () => {
        if (deltaRafId === null) {
          deltaRafId = requestAnimationFrame(flushDeltaBuffers);
        }
      };

      /**
       * Flush any pending deltas synchronously and clear the buffers.
       *
       * Use this on graceful end-of-stream paths (onTextDone, session idle).
       * If we just discarded the buffer, tokens that arrived in the same
       * frame as the terminator event would be lost — which manifested as
       * truncated assistant messages (first chunks missing).
       */
      const flushAndClearBuffers = () => {
        if (deltaRafId !== null) {
          cancelAnimationFrame(deltaRafId);
          deltaRafId = null;
        }
        if (textDeltaBuffer || thinkingDeltaBuffer) {
          flushDeltaBuffers();
        }
      };

      /**
       * Discard pending deltas without flushing.
       *
       * Use only when the in-flight content is no longer relevant
       * (errors, abort) — flushing would persist a partial token sequence
       * the user is about to be told failed.
       */
      const discardBuffers = () => {
        if (deltaRafId !== null) {
          cancelAnimationFrame(deltaRafId);
          deltaRafId = null;
        }
        textDeltaBuffer = "";
        thinkingDeltaBuffer = "";
      };

      // Suprimir loadMessages enquanto em streaming
      setSuppressLoadMessages(sessionId, true);

      // ── Batch 3: start streaming placeholder + clear error (1 set() — was separate from batch 2) ──
      const streamStartMsg: ChatMessage = {
        id: assistantPlaceholderId,
        role: "assistant",
        content: "",
        timestamp: new Date().toISOString(),
        isStreaming: true,
      };
      set((s) => ({
        messages: [...s.messages, streamStartMsg],
        isStreaming: true,
        streamingMessage: { id: assistantPlaceholderId, content: "", thinkingContent: "", toolSteps: [] },
        errorSessionIds: (s.errorSessionIds ?? []).filter((id) => id !== sessionId),
      }));

      // Construir system prompt
      const systemPrompt = buildSystemPrompt(get);

      await provider.sendMessage(sessionId, messageContent, systemPrompt, {
        onTextDelta: (messageId: string, delta: string) => {
          if (get().activeSessionId !== sessionId) return;

          // Acumular delta no buffer — flush acontece via rAF (1x/frame)
          lastDeltaMessageId = messageId;
          textDeltaBuffer += delta;
          scheduleDeltaFlush();
        },

        onThinkingDelta: (messageId: string, delta: string) => {
          if (get().activeSessionId !== sessionId) return;

          // Acumular delta no buffer — flush acontece via rAF (1x/frame)
          lastDeltaMessageId = messageId;
          thinkingDeltaBuffer += delta;
          scheduleDeltaFlush();
        },

        onTextDone: (messageId: string, fullText: string) => {
          handleTextDone(set, get, sessionId, assistantPlaceholderId, messageId, fullText, flushAndClearBuffers);
        },

        onToolStart: (messageId: string, step: ToolStep) => {
          handleToolEvent(set, get, sessionId!, assistantPlaceholderId, messageId, step);
        },

        onToolUpdate: (messageId: string, step: ToolStep) => {
          handleToolEvent(set, get, sessionId!, assistantPlaceholderId, messageId, step);
        },

        onRetrying: (attempt: number, maxAttempts: number, reason: string) => {
          if (get().activeSessionId !== sessionId) return;
          set({ retryInfo: { attempt, maxAttempts, reason } });
        },

        onError: (messageId: string, error: string, errorCategory?: string) => {
          discardBuffers();
          markSessionError(set, sessionId!);
          if (get().activeSessionId !== sessionId) return;
          notifyOnError(error);
          soundPlayed = true;
          setSuppressLoadMessages(sessionId, false);
          set((s) => buildErrorState(s, assistantPlaceholderId, messageId, error, errorCategory));
        },

        onStatusChange: (_sessionId: string, status: "idle" | "busy" | "retry") => {
          if (status === "busy" && get().retryInfo) {
            set({ retryInfo: null });
          }

          if (status === "idle") {
            handleIdleStatus(set, get, sessionId, assistantPlaceholderId, flushAndClearBuffers, soundPlayed);
            soundPlayed = false;
          }
        },
      }, modelConfig, get().workingDirectory ?? undefined, attachments, options?.silent ? "retry" : undefined);
    } catch (error) {
      // C4: silence AbortError — user cancelled intentionally
      if (error instanceof DOMException && error.name === "AbortError") {
        clearAbortedStreamState(set, get, sessionId ?? undefined);
        return;
      }

      handleSendError(error, sessionId ?? undefined, set, get);
    } finally {
      // C4: clean up controller from inflight map
      inflight.delete(sendId);
    }
  };
}


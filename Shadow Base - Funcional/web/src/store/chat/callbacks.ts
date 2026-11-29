/**
 * Global SSE callbacks registration for the chat store.
 *
 * Extracted from chatStore.ts — registerGlobalCallbacks wires up
 * all SSE event handlers (question, todolist, session activity, child sessions, context usage).
 */

import { getActiveBridge } from "../providerStore";
import { playSound } from "@/lib/sounds";
import { setSessionContextUsage } from "@/lib/session-helpers";
import type { ChatState, ChatSet, ChatGet } from "./types";
import { rebuildSessionsMap } from "./types";

/**
 * Registers global callbacks on the bridge for SSE events.
 * Receives set/get from the Zustand store to avoid circular imports.
 */
export function registerGlobalCallbacks(set: ChatSet, get: ChatGet): void {
  const bridge = getActiveBridge();
  if (!bridge) {
    console.warn('[chatStore] registerGlobalCallbacks: bridge não disponível');
    return;
  }
  bridge.setGlobalCallbacks({
    onQuestionAsked: (question) => {
      const qSessionId = question.sessionID;
      // Stampar receivedAt para TTL tracking (cleanup de ghost questions)
      const stamped = { ...question, receivedAt: question.receivedAt ?? Date.now() };
      // DEDUP: verificar se o question.id já existe no questionsMap ou pendingQuestions.
      // SSE replay do ring buffer reenvia question.asked em cada reconexão — sem
      // dedup, a mesma pergunta se acumula ("+N na fila") até travar a UI.
      if (qSessionId) {
        const existing = get().questionsMap[qSessionId];
        if (existing?.some((q) => q.id === stamped.id)) {
          return; // já processada — ignorar replay
        }
      }
      if (get().pendingQuestions.some((q) => q.id === stamped.id)) {
        return; // já na fila da sessão ativa — ignorar replay
      }

      // Gravar no map per-session
      if (qSessionId) {
        set((s) => ({
          questionsMap: {
            ...s.questionsMap,
            [qSessionId]: [...(s.questionsMap[qSessionId] || []), stamped],
          },
        }));
      }
      // Atualizar state da sessão ativa (para a UI)
      get().addPendingQuestion(stamped);

      // Tocar som quando uma pergunta chega
      playSound("receive");

      // Registrar sessão com pergunta pendente para indicador visual na sidebar
      if (question.sessionID) {
        set((s) => ({
          questionSessionIds: s.questionSessionIds.includes(question.sessionID)
            ? s.questionSessionIds
            : [...s.questionSessionIds, question.sessionID],
        }));

        // Se a sessão não está em sessions[], recarregar a lista
        const { sessions } = get();
        if (!sessions.some((s) => s.id === question.sessionID)) {
          void get().loadSessions();
        }
      }
    },
    onQuestionResolved: (requestId) => {
      const state = get();
      // Buscar primeiro no array flat (sessão ativa), depois no questionsMap (sessões inativas)
      let resolved = state.pendingQuestions.find((q) => q.id === requestId);
      if (!resolved) {
        for (const [sessionId, questions] of Object.entries(state.questionsMap)) {
          const found = questions.find((q) => q.id === requestId);
          if (found) {
            resolved = { ...found, sessionID: found.sessionID || sessionId };
            break;
          }
        }
      }
      state.removePendingQuestion(requestId);
      // Remover do map per-session
      const resolvedSessionId = resolved?.sessionID;
      if (resolvedSessionId) {
        set((s) => {
          const sessionQs = s.questionsMap[resolvedSessionId];
          if (!sessionQs) return s;
          const filtered = sessionQs.filter((q) => q.id !== requestId);
          return {
            questionsMap: {
              ...s.questionsMap,
              [resolvedSessionId]: filtered,
            },
          };
        });
      }
      // Remover sessionID de questionSessionIds quando a pergunta for resolvida
      if (resolvedSessionId) {
        const freshState = get();
        const sessionQsAfter = freshState.questionsMap[resolvedSessionId] || [];
        const stillHasQuestion = sessionQsAfter.length > 0 ||
          freshState.pendingQuestions.some((q) => q.id !== requestId && q.sessionID === resolvedSessionId);
        if (!stillHasQuestion) {
          set((s) => ({
            questionSessionIds: s.questionSessionIds.filter((id) => id !== resolvedSessionId),
          }));
        }
      }
    },
    onDelegateProposed: (proposal) => {
      get().addPendingDelegate(proposal);
      playSound("receive");
    },
    onTodoUpdated: (todoSessionId, todos) => {
      set((s) => {
        const updates: Partial<ChatState> = {
          todosMap: { ...s.todosMap, [todoSessionId]: todos },
        };
        if (s.activeSessionId === todoSessionId) {
          updates.sessionTodos = todos;
        }
        return updates;
      });
    },
    onSessionBusyChange: (sessionId, isBusy) => {
      set((s) => {
        const current = s.busySessionIds;
        if (isBusy) {
          return current.includes(sessionId) ? s : { busySessionIds: [...current, sessionId] };
        }
        // Session went idle — also reset isStreaming if this is the viewed session
        // and no sendMessage is driving it (post-refresh/reconnect scenario).
        // In the normal flow, isStreaming is cleared by onStatusChange("idle")
        // in streaming-actions.ts, so this is a safe no-op (already false).
        const updates: Partial<ChatState> = {
          busySessionIds: current.filter((id) => id !== sessionId),
        };
        if (s.activeSessionId === sessionId && s.isStreaming) {
          updates.isStreaming = false;
        }
        return updates;
      });

      if (isBusy) {
        const { sessions } = get();
        const sessionExists = sessions.some((s) => s.id === sessionId);
        if (!sessionExists) {
          void get().loadSessions();
        }
      } else {
        // Safety net: drenar fila de mensagens quando a sessão fica idle.
        // O trigger primário é onStatusChange("idle") nos callbacks per-session,
        // mas esses callbacks podem estar ausentes (reconexão SSE, page reload,
        // troca de sessão, cleanup do abortSession). Este callback global dispara
        // em TODA transição pra idle.
        // processNextInQueue tem seus próprios guards (fila vazia, isStreaming,
        // activeSession) então chamadas duplicadas são inofensivas.
        queueMicrotask(() => get().processNextInQueue(sessionId));
      }
    },
    onSessionNewContent: (sessionId) => {
      const state = get();

      // Atualizar updatedAt da sessão para movê-la ao topo da lista
      set((s) => {
        const newSessions = s.sessions.map((sess) =>
          sess.id === sessionId ? { ...sess, updatedAt: Date.now() } : sess,
        );
        return { sessions: newSessions, sessionsMap: rebuildSessionsMap(newSessions) };
      });

      // Marcar como não-lida apenas se NÃO for a sessão ativa
      if (state.activeSessionId === sessionId) return;

      if (!state.unreadSessionIds.includes(sessionId)) {
        set((s) => ({
          unreadSessionIds: [...s.unreadSessionIds, sessionId],
        }));

        playSound("receive");

        const sessionExists = state.sessions.some((s) => s.id === sessionId);
        if (!sessionExists) {
          void get().loadSessions();
        }
      }
    },
    onChildSessionCreated: (info) => {
      get().registerChildSession(info);
      void get().loadSessions();
    },
    onChildSessionUpdate: (sessionId, updates) => {
      get().updateChildSession(sessionId, updates);
    },
    onContextUsage: (sessionId, info) => {
      setSessionContextUsage(sessionId, info);
      const { activeSessionId } = get();
      if (activeSessionId === sessionId) {
        set({ contextUsage: info });
      }
    },
    onQuotaUsage: (sessionId, info) => {
      const { activeSessionId } = get();
      if (activeSessionId === sessionId) {
        set({ quotaUsage: info });
      }
    },
    onSessionSummary: (sessionId, summary) => {
      const { activeSessionId } = get();
      if (activeSessionId === sessionId) {
        set({ sessionSummary: summary });
      }
    },
  });
}

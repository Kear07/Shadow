/**
 * Ações de perguntas interativas do chat store.
 *
 * Extraído de chatStore.ts — addPendingQuestion, removePendingQuestion,
 * answerQuestion, rejectQuestion, setSessionTodos.
 *
 * NOTA: perguntas respondidas são derivadas dos tool steps persistidos
 * no backend (via deriveAnsweredQuestions). O answerQuestion NÃO acumula
 * dados client-side — apenas remove da queue e envia ao backend.
 */

import { getActiveBridge } from "../providerStore";
import type { ChatSet, ChatGet } from "./types";

/** Timeout server-side de perguntas — barra visual + auto-rejeição dispara nessa marca. */
export const QUESTION_TIMEOUT_MS = 5 * 60 * 1000; // 5 min

/** TTL de limpeza do store — rede de segurança contra ghost questions (timeout + 30s margem). */
export const QUESTION_TTL_MS = QUESTION_TIMEOUT_MS + 30_000; // 5min30s

// ─── addPendingQuestion ──────────────────────────────────────────

export function createAddPendingQuestion(set: ChatSet, _get: ChatGet) {
  return (question: import("@shadow/shared").QuestionRequest): void => {
    // Stampar receivedAt pra TTL tracking (pode já vir stampado de onQuestionAsked)
    const stamped = { ...question, receivedAt: question.receivedAt ?? Date.now() };

    set((s) => {
      const isActiveSession = !question.sessionID || question.sessionID === s.activeSessionId;
      if (!isActiveSession) return s;

      // DEDUP: se o question.id já existe na fila, ignorar (evita duplicatas
      // causadas por SSE replay do ring buffer em reconexões).
      if (s.pendingQuestions.some((q) => q.id === stamped.id)) {
        return {};
      }

      // NOTA: NÃO gravamos pendingQuestion no objeto message.
      // A queue (pendingQuestions[]) é a fonte de verdade para o wizard.
      // Perguntas respondidas são derivadas dos toolSteps persistidos no backend.
      return {
        pendingQuestions: [...s.pendingQuestions, stamped],
      };
    });
  };
}

// ─── removePendingQuestion ───────────────────────────────────────

export function createRemovePendingQuestion(set: ChatSet, _get: ChatGet) {
  return (requestId: string): void => {
    set((s) => ({
      pendingQuestions: s.pendingQuestions.filter((q) => q.id !== requestId),
    }));
  };
}

// ─── answerQuestion ──────────────────────────────────────────────

export function createAnswerQuestion(set: ChatSet, get: ChatGet) {
  return async (requestId: string, answers: string[][]): Promise<void> => {
    // Snapshot do estado antes da atualização otimista (pra rollback)
    const prevPendingQuestions = get().pendingQuestions;
    const prevQuestionsMap = get().questionsMap;
    const prevQuestionSessionIds = get().questionSessionIds;

    // Atualização otimista — remove da queue. NÃO acumula answeredQuestions:
    // o tool step será atualizado pelo backend e a UI deriva de toolSteps.
    set((s) => {
      const activeId = s.activeSessionId;
      const sessionQs = activeId ? s.questionsMap[activeId] : undefined;
      const updatedQuestionsMap = activeId && sessionQs
        ? { ...s.questionsMap, [activeId]: sessionQs.filter((q) => q.id !== requestId) }
        : s.questionsMap;

      return {
        pendingQuestions: s.pendingQuestions.filter((q) => q.id !== requestId),
        questionsMap: updatedQuestionsMap,
      };
    });

    let bridgeSucceeded = true;
    try {
      const bridge = getActiveBridge();
      if (bridge) {
        const directory = get().workingDirectory || process.env.NEXT_PUBLIC_PROJECT_DIR || '.';
        await bridge.questions.answer(requestId, answers, directory);
      }
    } catch (err) {
      // 404 = pergunta já não existe no backend (já respondida, expirada ou rejeitada).
      // NÃO fazer rollback — tratar como sucesso.
      const is404 = err instanceof Error && err.message.includes('(404)');
      if (is404) {
        console.warn('[chatStore] Question não existe mais no backend (404), descartando:', requestId);
        bridgeSucceeded = false; // não incrementar pendingCount — backend não vai processar
      } else {
        console.error('[chatStore] Erro ao responder question, rollback:', err);
        // Rollback pro estado anterior à resposta
        set({
          pendingQuestions: prevPendingQuestions,
          questionsMap: prevQuestionsMap,
          questionSessionIds: prevQuestionSessionIds,
        });
        return;
      }
    }

    const answerActiveId = get().activeSessionId;
    if (bridgeSucceeded) {
      set((s) => ({
        pendingCount: s.pendingCount + 1,
      }));
    }

    if (answerActiveId) {
      const freshState = get();
      const remainingInMap = freshState.questionsMap[answerActiveId]?.length ?? 0;
      const remainingFlat = freshState.pendingQuestions.some((q) => q.sessionID === answerActiveId);
      if (remainingInMap === 0 && !remainingFlat) {
        set((s) => ({
          questionSessionIds: s.questionSessionIds.filter((id) => id !== answerActiveId),
        }));
      }
    }
  };
}

// ─── rejectQuestion ──────────────────────────────────────────────

export function createRejectQuestion(set: ChatSet, get: ChatGet) {
  return async (requestId: string): Promise<void> => {
    // Snapshot do estado antes da atualização otimista (pra rollback)
    const prevPendingQuestions = get().pendingQuestions;
    const prevQuestionsMap = get().questionsMap;
    const prevQuestionSessionIds = get().questionSessionIds;

    // Atualização otimista
    set((s) => {
      const activeId = s.activeSessionId;
      const sessionQs = activeId ? s.questionsMap[activeId] : undefined;
      const updatedQuestionsMap = activeId && sessionQs
        ? { ...s.questionsMap, [activeId]: sessionQs.filter((q) => q.id !== requestId) }
        : s.questionsMap;

      return {
        pendingQuestions: s.pendingQuestions.filter((q) => q.id !== requestId),
        questionsMap: updatedQuestionsMap,
      };
    });

    const activeId = get().activeSessionId;
    if (activeId) {
      const freshState = get();
      const remainingInMap = freshState.questionsMap[activeId]?.length ?? 0;
      const remainingFlat = freshState.pendingQuestions.some((q) => q.id !== requestId && q.sessionID === activeId);
      if (remainingInMap === 0 && !remainingFlat) {
        set((s) => ({
          questionSessionIds: s.questionSessionIds.filter((id) => id !== activeId),
        }));
      }
    }

    try {
      const bridge = getActiveBridge();
      if (bridge) {
        const directory = get().workingDirectory || process.env.NEXT_PUBLIC_PROJECT_DIR || '.';
        await bridge.questions.reject(requestId, directory);
      }
    } catch (err) {
      // 404 = pergunta já não existe no backend (já respondida, expirada ou rejeitada).
      // NÃO fazer rollback — a pergunta sumiu do servidor, restaurá-la no store
      // causaria loop infinito (reject→404→rollback→auto-reject→404→...).
      const is404 = err instanceof Error && err.message.includes('(404)');
      if (is404) {
        console.warn('[chatStore] Question não existe mais no backend (404), descartando:', requestId);
        return;
      }
      // Outros erros (5xx, rede) → rollback para permitir retry manual
      console.error('[chatStore] Erro ao rejeitar question, rollback:', err);
      set({
        pendingQuestions: prevPendingQuestions,
        questionsMap: prevQuestionsMap,
        questionSessionIds: prevQuestionSessionIds,
      });
    }
  };
}

// ─── cleanupStaleQuestions ──────────────────────────────────────

/**
 * Remove perguntas pendentes há mais tempo que QUESTION_TTL_MS.
 * O timeout server-side é 5min; este roda em 5min30s pra evitar limpeza prematura
 * e ainda capturar órfãos de eventos SSE perdidos.
 *
 * Chamar periodicamente (ex.: a cada 60s via setInterval).
 */
export function createCleanupStaleQuestions(set: ChatSet, get: ChatGet) {
  return (): void => {
    const now = Date.now();
    const state = get();

    // Encontra IDs de perguntas expiradas em pendingQuestions
    const staleIds = new Set<string>();
    for (const q of state.pendingQuestions) {
      if (q.receivedAt && now - q.receivedAt > QUESTION_TTL_MS) {
        staleIds.add(q.id);
      }
    }

    // Encontra IDs de perguntas expiradas no questionsMap
    for (const [, questions] of Object.entries(state.questionsMap)) {
      for (const q of questions) {
        if (q.receivedAt && now - q.receivedAt > QUESTION_TTL_MS) {
          staleIds.add(q.id);
        }
      }
    }

    if (staleIds.size === 0) return;

    console.warn(`[chatStore] Limpando ${staleIds.size} pergunta(s) expirada(s)`);

    set((s) => {
      // Limpar pendingQuestions
      const pendingQuestions = s.pendingQuestions.filter((q) => !staleIds.has(q.id));

      // Limpar questionsMap
      const questionsMap = { ...s.questionsMap };
      const sessionIdsToCheck = new Set<string>();
      for (const [sessionId, questions] of Object.entries(questionsMap)) {
        const filtered = questions.filter((q) => !staleIds.has(q.id));
        if (filtered.length !== questions.length) {
          questionsMap[sessionId] = filtered;
          sessionIdsToCheck.add(sessionId);
        }
      }

      // Limpar questionSessionIds de sessões sem perguntas restantes
      let questionSessionIds = s.questionSessionIds;
      for (const sessionId of sessionIdsToCheck) {
        const remaining = questionsMap[sessionId]?.length ?? 0;
        const remainingFlat = pendingQuestions.some((q) => q.sessionID === sessionId);
        if (remaining === 0 && !remainingFlat) {
          questionSessionIds = questionSessionIds.filter((id) => id !== sessionId);
        }
      }

      return { pendingQuestions, questionsMap, questionSessionIds };
    });
  };
}

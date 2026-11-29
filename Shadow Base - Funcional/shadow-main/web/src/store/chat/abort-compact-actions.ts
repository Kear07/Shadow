/**
 * Abort and compact session actions for the chat store.
 *
 * Extracted from chatStore.ts — abortCurrentSession and compactSession.
 */

import { ensureBridgeAI } from "../providerStore";
import { useSettingsStore } from "../settingsStore";
import { getSessionDirectory } from "@/lib/session-helpers";
import type { ChatSet, ChatGet } from "./types";
import { setSuppressLoadMessages } from "./helpers";
import { inflight } from "./streaming-actions";

// ─── abortCurrentSession ──────────────────────────────────────────

export function createAbortCurrentSession(set: ChatSet, get: ChatGet) {
  return async (mode?: 'abort-all' | 'skip-current'): Promise<void> => {
    const state = get();

    // C4: when activeSessionId is null, abort in-flight sendMessage controllers
    // (session being created). Without sessionId, cannot call provider.abortSession.
    if (!state.activeSessionId) {
      if (inflight.size > 0) {
        for (const [id, controller] of inflight) {
          controller.abort();
          inflight.delete(id);
        }
        // Clean up UI — remove any streaming placeholders
        set((s) => ({
          messages: s.messages.filter((m) => !m.isStreaming),
          isStreaming: false,
          streamingMessage: null,
          pendingCount: 0,
          pendingQuestions: [],
        }));
      }
      return;
    }

    const sessionId = state.activeSessionId;

    // abort-all: limpar fila ANTES do await abort para evitar race condition
    if (mode === 'abort-all') {
      get().clearSessionQueue(sessionId);
    }

    try {
      const provider = ensureBridgeAI();
      await provider.abortSession(sessionId);
    } catch (error) {
      console.warn("[chatStore] Erro ao abortar sessão:", error);
    }

    setSuppressLoadMessages(sessionId, false);

    // Finalizar a mensagem em streaming preservando o conteúdo parcial
    set((s) => {
      const sm = s.streamingMessage;
      const activeId = s.activeSessionId;
      return {
        isStreaming: false,
        streamingMessage: null,
        pendingCount: 0,
        pendingQuestions: [],
        ...(activeId ? {
          questionsMap: { ...s.questionsMap, [activeId]: [] },
        } : {}),
        messages: s.messages.map((m) => {
          if (!m.isStreaming) return m;
          // Usar conteúdo do streamingMessage (que tem os dados reais)
          const realContent = (sm && (m.id === sm.id || m.id.startsWith("pending-"))) ? sm.content : m.content;
          const abortedContent = realContent
            ? realContent + "\n\n---\n*Resposta interrompida pelo usuário.*"
            : "*Resposta interrompida pelo usuário.*";
          // Usar toolSteps do streamingMessage se disponível
          const toolStepsSource = (sm && (m.id === sm.id || m.id.startsWith("pending-")) && sm.toolSteps.length > 0)
            ? sm.toolSteps
            : m.toolSteps;
          // Finalizar tool steps que ficaram "running"
          const finalizedSteps = toolStepsSource?.map((step) =>
            step.status === "running"
              ? { ...step, status: "completed" as const, completedAt: new Date().toISOString() }
              : step,
          );
          return {
            ...m,
            content: abortedContent,
            thinkingContent: sm?.thinkingContent || m.thinkingContent || undefined,
            isStreaming: false,
            toolSteps: finalizedSteps,
          };
        }),
      };
    });
    // skip-current: NÃO disparar processNextInQueue manualmente.
    // O abort gera session.idle no backend, que chama processNextInQueue via callback.
  };
}

// ─── compactSession ───────────────────────────────────────────────

export function createCompactSession(set: ChatSet, get: ChatGet) {
  return async (sessionId?: string): Promise<boolean> => {
    const targetSessionId = sessionId || get().activeSessionId;
    if (!targetSessionId) {
      console.warn("[chatStore] compactSession: nenhuma sessão ativa para compactar");
      return false;
    }

    try {
      const provider = ensureBridgeAI();
      if (!provider.compactSession) {
        console.warn("[chatStore] compactSession: provider não suporta compactação");
        return false;
      }

      // Obter modelo: sessão target tem precedência sobre default global
      const targetSession = get().sessionsMap.get(targetSessionId);
      const resolvedCompactModel = (targetSession?.providerID && targetSession?.modelID)
        ? `${targetSession.providerID}/${targetSession.modelID}`
        : useSettingsStore.getState().selectedModel;
      const slashIdx = resolvedCompactModel.indexOf('/');
      const providerID = slashIdx >= 0 ? resolvedCompactModel.slice(0, slashIdx) : resolvedCompactModel;
      const modelID = slashIdx >= 0 ? resolvedCompactModel.slice(slashIdx + 1) : resolvedCompactModel;
      const model = { providerID, modelID };

      // Usar o diretório da sessão alvo
      const sessionDirInfo = getSessionDirectory(targetSessionId);
      const directory = sessionDirInfo?.workingDirectory ?? get().workingDirectory ?? undefined;

      const success = await provider.compactSession(targetSessionId, model, directory);

      if (success) {
        // Marcar mensagens atuais como compactadas na UI
        if (targetSessionId === get().activeSessionId) {
          set((state) => ({
            messages: state.messages.map((msg) => ({
              ...msg,
              compacted: true,
            })),
          }));
        }
        console.log(`[chatStore] Sessão ${targetSessionId} compactada com sucesso`);
      }

      return success;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error("[chatStore] Erro ao compactar sessão:", msg);
      return false;
    }
  };
}

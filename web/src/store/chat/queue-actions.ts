/**
 * Message queue actions for the chat store.
 *
 * Extracted from chatStore.ts — enqueueMessage, clearSessionQueue,
 * removeFromQueue, getActiveSessionQueue, processNextInQueue.
 *
 * Implements a per-session FIFO queue for messages that arrive while
 * the session is busy (streaming/pending). Messages are processed
 * sequentially via processNextInQueue called from the session.idle handler.
 */

import type { FileAttachment } from "@shadow/shared";
import type { ChatSet, ChatGet, QueuedMessage } from "./types";
import { EMPTY_QUEUE, PENDING_QUEUE_KEY } from "./types";

// ─── enqueueMessage ───────────────────────────────────────────────

export function createEnqueueMessage(set: ChatSet, get: ChatGet) {
  return (content: string, attachments?: FileAttachment[]): void => {
    const sessionId = get().activeSessionId ?? PENDING_QUEUE_KEY;

    const queued: QueuedMessage = {
      id: `queued-${crypto.randomUUID()}`,
      content,
      attachments,
      queuedAt: Date.now(),
    };

    set((s) => ({
      messageQueues: {
        ...s.messageQueues,
        [sessionId]: [...(s.messageQueues[sessionId] || []), queued],
      },
    }));
  };
}

// ─── clearSessionQueue ────────────────────────────────────────────

export function createClearSessionQueue(set: ChatSet, _get: ChatGet) {
  return (sessionId: string): void => {
    set((s) => {
      const { [sessionId]: _, ...rest } = s.messageQueues;
      return { messageQueues: rest };
    });
  };
}

// ─── removeFromQueue ──────────────────────────────────────────────

export function createRemoveFromQueue(set: ChatSet, _get: ChatGet) {
  return (sessionId: string, messageId: string): void => {
    set((s) => {
      const filtered = (s.messageQueues[sessionId] || []).filter((m) => m.id !== messageId);
      if (filtered.length === 0) {
        const { [sessionId]: _, ...rest } = s.messageQueues;
        return { messageQueues: rest };
      }
      return {
        messageQueues: {
          ...s.messageQueues,
          [sessionId]: filtered,
        },
      };
    });
  };
}

// ─── getActiveSessionQueue ────────────────────────────────────────

export function createGetActiveSessionQueue(_set: ChatSet, get: ChatGet) {
  return (): ReadonlyArray<QueuedMessage> => {
    const { activeSessionId, messageQueues } = get();
    if (!activeSessionId) {
      return messageQueues[PENDING_QUEUE_KEY] ?? EMPTY_QUEUE;
    }
    return messageQueues[activeSessionId] ?? EMPTY_QUEUE;
  };
}

// ─── processNextInQueue ───────────────────────────────────────────

/** H11: Guard against concurrent processNextInQueue for the same session */
const processingQueue = new Set<string>();

export function createProcessNextInQueue(set: ChatSet, get: ChatGet) {
  return (sessionId: string): void => {
    // H11: prevent double-fire — if already processing this session's queue, bail
    if (processingQueue.has(sessionId)) return;

    const state = get();
    const queue = state.messageQueues[sessionId];
    if (!queue || queue.length === 0) return;

    // Guard: se a sessão ativa está busy com streaming, não enviar
    // (evita requests concorrentes ao backend que podem causar conflito)
    if (state.isStreaming || state.pendingCount > 0) {
      console.warn("[chatStore] processNextInQueue: sessão ainda busy, aguardando próximo idle");
      return;
    }

    // H11: mark as processing
    processingQueue.add(sessionId);

    // Shift: pegar a primeira mensagem e remover da fila atomicamente
    const [next, ...rest] = queue;
    set((s) => {
      if (rest.length === 0) {
        // Fila esvaziou — remover a key para manter referência estável no selector
        const { [sessionId]: _, ...remaining } = s.messageQueues;
        return { messageQueues: remaining };
      }
      return {
        messageQueues: {
          ...s.messageQueues,
          [sessionId]: rest,
        },
      };
    });

    // Enviar a mensagem com _targetSessionId explícito — garante que a mensagem
    // vai pro backend na sessão certa mesmo que activeSessionId tenha mudado.
    // sendMessage tem try/catch interno e não rejeita a Promise — em caso de erro
    // interno, o usuário vê a mensagem de erro no chat.
    // NÃO re-enfileiramos em caso de falha: sendMessage já adiciona a mensagem do
    // usuário otimisticamente em messages[], então re-enfileirar causaria duplicação.
    void get()
      .sendMessage(next.content, next.attachments, { _fromQueue: true, _targetSessionId: sessionId })
      .catch((error) => {
        console.error(
          "[chatStore] processNextInQueue: erro ao enviar mensagem da fila",
          error,
        );
      })
      .finally(() => {
        // H11: release lock so next idle can process
        processingQueue.delete(sessionId);
      });
  };
}

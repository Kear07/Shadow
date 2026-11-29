/**
 * Testes para store/chat/queue-actions.ts
 *
 * Cobre enqueue, dequeue, guards do processNextInQueue e
 * o fluxo completo de drain da fila.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { FileAttachment } from "@shadow/shared";
import {
  createEnqueueMessage,
  createClearSessionQueue,
  createRemoveFromQueue,
  createGetActiveSessionQueue,
  createProcessNextInQueue,
} from "../queue-actions";
import type { QueuedMessage } from "../types";
import { PENDING_QUEUE_KEY, EMPTY_QUEUE } from "../types";

// ── Helpers ───────────────────────────────────────────────────────────────

function makeSetGet(initial?: Record<string, unknown>) {
  let state: Record<string, unknown> = {
    activeSessionId: "s1",
    isStreaming: false,
    pendingCount: 0,
    messageQueues: {} as Record<string, QueuedMessage[]>,
    sendMessage: vi.fn().mockResolvedValue(undefined),
    ...initial,
  };
  const get = () => state;
  const set = (partial: unknown) => {
    const update = typeof partial === "function" ? (partial as (s: typeof state) => typeof state)(state) : partial;
    state = { ...state, ...(update as Record<string, unknown>) };
  };
  return { set: set as any, get: get as any };
}

function makeQueuedMessage(overrides?: Partial<QueuedMessage>): QueuedMessage {
  return {
    id: `queued-${Math.random().toString(36).slice(2)}`,
    content: "test message",
    queuedAt: Date.now(),
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

// ── enqueueMessage ───────────────────────────────────────────────────────

describe("createEnqueueMessage", () => {
  it("deve adicionar mensagem na fila da sessão ativa", () => {
    const { set, get } = makeSetGet({ activeSessionId: "s1" });
    const enqueue = createEnqueueMessage(set, get);

    enqueue("hello");

    const queues = get().messageQueues as Record<string, QueuedMessage[]>;
    expect(queues["s1"]).toHaveLength(1);
    expect(queues["s1"][0].content).toBe("hello");
  });

  it("deve usar PENDING_QUEUE_KEY quando não há sessão ativa", () => {
    const { set, get } = makeSetGet({ activeSessionId: null });
    const enqueue = createEnqueueMessage(set, get);

    enqueue("pending msg");

    const queues = get().messageQueues as Record<string, QueuedMessage[]>;
    expect(queues[PENDING_QUEUE_KEY]).toHaveLength(1);
    expect(queues[PENDING_QUEUE_KEY][0].content).toBe("pending msg");
  });

  it("deve manter ordem FIFO ao enfileirar múltiplas mensagens", () => {
    const { set, get } = makeSetGet();
    const enqueue = createEnqueueMessage(set, get);

    enqueue("first");
    enqueue("second");
    enqueue("third");

    const queues = get().messageQueues as Record<string, QueuedMessage[]>;
    expect(queues["s1"]).toHaveLength(3);
    expect(queues["s1"][0].content).toBe("first");
    expect(queues["s1"][1].content).toBe("second");
    expect(queues["s1"][2].content).toBe("third");
  });

  it("deve incluir attachments quando fornecidos", () => {
    const { set, get } = makeSetGet();
    const enqueue = createEnqueueMessage(set, get);
    const attachments: FileAttachment[] = [{ id: "f1", name: "test.txt", type: "text/plain", size: 10 }];

    enqueue("with file", attachments);

    const queues = get().messageQueues as Record<string, QueuedMessage[]>;
    expect(queues["s1"][0].attachments).toEqual(attachments);
  });
});

// ── clearSessionQueue ────────────────────────────────────────────────────

describe("createClearSessionQueue", () => {
  it("deve remover a fila inteira de uma sessão", () => {
    const msg = makeQueuedMessage();
    const { set, get } = makeSetGet({
      messageQueues: { s1: [msg], s2: [msg] },
    });
    const clear = createClearSessionQueue(set, get);

    clear("s1");

    const queues = get().messageQueues as Record<string, QueuedMessage[]>;
    expect(queues["s1"]).toBeUndefined();
    expect(queues["s2"]).toHaveLength(1);
  });
});

// ── removeFromQueue ──────────────────────────────────────────────────────

describe("createRemoveFromQueue", () => {
  it("deve remover mensagem específica da fila", () => {
    const msg1 = makeQueuedMessage({ id: "q1", content: "first" });
    const msg2 = makeQueuedMessage({ id: "q2", content: "second" });
    const { set, get } = makeSetGet({ messageQueues: { s1: [msg1, msg2] } });
    const remove = createRemoveFromQueue(set, get);

    remove("s1", "q1");

    const queues = get().messageQueues as Record<string, QueuedMessage[]>;
    expect(queues["s1"]).toHaveLength(1);
    expect(queues["s1"][0].id).toBe("q2");
  });

  it("deve remover a key quando a fila fica vazia", () => {
    const msg = makeQueuedMessage({ id: "q1" });
    const { set, get } = makeSetGet({ messageQueues: { s1: [msg] } });
    const remove = createRemoveFromQueue(set, get);

    remove("s1", "q1");

    const queues = get().messageQueues as Record<string, QueuedMessage[]>;
    expect(queues["s1"]).toBeUndefined();
  });
});

// ── getActiveSessionQueue ────────────────────────────────────────────────

describe("createGetActiveSessionQueue", () => {
  it("deve retornar fila da sessão ativa", () => {
    const msg = makeQueuedMessage();
    const { set, get } = makeSetGet({
      activeSessionId: "s1",
      messageQueues: { s1: [msg] },
    });
    const getQueue = createGetActiveSessionQueue(set, get);

    expect(getQueue()).toHaveLength(1);
    expect(getQueue()[0]).toBe(msg);
  });

  it("deve retornar EMPTY_QUEUE quando não há fila", () => {
    const { set, get } = makeSetGet({ activeSessionId: "s1" });
    const getQueue = createGetActiveSessionQueue(set, get);

    expect(getQueue()).toBe(EMPTY_QUEUE);
  });

  it("deve retornar fila pendente quando não há sessão ativa", () => {
    const msg = makeQueuedMessage();
    const { set, get } = makeSetGet({
      activeSessionId: null,
      messageQueues: { [PENDING_QUEUE_KEY]: [msg] },
    });
    const getQueue = createGetActiveSessionQueue(set, get);

    expect(getQueue()).toHaveLength(1);
  });
});

// ── processNextInQueue ───────────────────────────────────────────────────

describe("createProcessNextInQueue", () => {
  it("deve fazer noop quando fila está vazia", () => {
    const sendMessage = vi.fn();
    const { set, get } = makeSetGet({ sendMessage, messageQueues: {} });
    const process = createProcessNextInQueue(set, get);

    process("s1");

    expect(sendMessage).not.toHaveBeenCalled();
  });

  it("deve fazer noop quando isStreaming=true (guard)", () => {
    const sendMessage = vi.fn();
    const msg = makeQueuedMessage();
    const { set, get } = makeSetGet({
      sendMessage,
      isStreaming: true,
      messageQueues: { s1: [msg] },
    });
    const process = createProcessNextInQueue(set, get);

    process("s1");

    expect(sendMessage).not.toHaveBeenCalled();
  });

  it("deve fazer noop quando pendingCount > 0 (guard)", () => {
    const sendMessage = vi.fn();
    const msg = makeQueuedMessage();
    const { set, get } = makeSetGet({
      sendMessage,
      pendingCount: 1,
      messageQueues: { s1: [msg] },
    });
    const process = createProcessNextInQueue(set, get);

    process("s1");

    expect(sendMessage).not.toHaveBeenCalled();
  });

  it("deve enviar para sessão inativa via _targetSessionId (background queue drain)", () => {
    const sendMessage = vi.fn().mockResolvedValue(undefined);
    const msg = makeQueuedMessage();
    const { set, get } = makeSetGet({
      sendMessage,
      activeSessionId: "s2",
      messageQueues: { s1: [msg] },
    });
    const process = createProcessNextInQueue(set, get);

    process("s1");

    expect(sendMessage).toHaveBeenCalledWith(
      msg.content,
      msg.attachments,
      { _fromQueue: true, _targetSessionId: "s1" },
    );
  });

  it("deve enviar primeira mensagem da fila com _fromQueue=true", () => {
    const sendMessage = vi.fn().mockResolvedValue(undefined);
    const msg1 = makeQueuedMessage({ content: "first" });
    const msg2 = makeQueuedMessage({ content: "second" });
    const { set, get } = makeSetGet({
      sendMessage,
      messageQueues: { s1: [msg1, msg2] },
    });
    const process = createProcessNextInQueue(set, get);

    process("s1");

    expect(sendMessage).toHaveBeenCalledWith(
      "first",
      msg1.attachments,
      { _fromQueue: true, _targetSessionId: "s1" },
    );
  });

  it("deve remover item enviado da fila", () => {
    const sendMessage = vi.fn().mockResolvedValue(undefined);
    const msg1 = makeQueuedMessage({ content: "first" });
    const msg2 = makeQueuedMessage({ content: "second" });
    const { set, get } = makeSetGet({
      sendMessage,
      messageQueues: { s1: [msg1, msg2] },
    });
    const process = createProcessNextInQueue(set, get);

    process("s1");

    const queues = get().messageQueues as Record<string, QueuedMessage[]>;
    expect(queues["s1"]).toHaveLength(1);
    expect(queues["s1"][0].content).toBe("second");
  });

  it("deve remover a key quando era o último item", () => {
    const sendMessage = vi.fn().mockResolvedValue(undefined);
    const msg = makeQueuedMessage();
    const { set, get } = makeSetGet({
      sendMessage,
      messageQueues: { s1: [msg] },
    });
    const process = createProcessNextInQueue(set, get);

    process("s1");

    const queues = get().messageQueues as Record<string, QueuedMessage[]>;
    expect(queues["s1"]).toBeUndefined();
  });

  it("deve ser idempotente — segunda chamada com fila vazia é noop", () => {
    const sendMessage = vi.fn().mockResolvedValue(undefined);
    const msg = makeQueuedMessage();
    const { set, get } = makeSetGet({
      sendMessage,
      messageQueues: { s1: [msg] },
    });
    const process = createProcessNextInQueue(set, get);

    process("s1");
    process("s1");

    // sendMessage chamado só 1 vez — segunda chamada vê fila vazia
    expect(sendMessage).toHaveBeenCalledTimes(1);
  });

  it("não deve re-enfileirar em caso de erro no sendMessage", async () => {
    const sendMessage = vi.fn().mockRejectedValue(new Error("network error"));
    const msg = makeQueuedMessage({ content: "will fail" });
    const { set, get } = makeSetGet({
      sendMessage,
      messageQueues: { s1: [msg] },
    });
    const process = createProcessNextInQueue(set, get);

    process("s1");

    // Aguardar a promise rejeitada ser capturada
    await vi.waitFor(() => {
      expect(sendMessage).toHaveBeenCalled();
    });

    // Fila não deve conter o item de volta
    const queues = get().messageQueues as Record<string, QueuedMessage[]>;
    expect(queues["s1"]).toBeUndefined();
  });
});

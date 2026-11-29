/**
 * Testes de question-actions.ts:
 * - addPendingQuestion stampa receivedAt
 * - answerQuestion remove da queue e envia ao bridge (sem acumular answeredQuestions)
 * - rejectQuestion com rollback HTTP
 * - cleanupStaleQuestions remove perguntas expiradas
 * - limpeza de questionSessionIds
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import type { QuestionRequest, ChatMessage } from "@shadow/shared";

// ── Mocks ─────────────────────────────────────────────────────────────

vi.mock("../../providerStore", () => ({
  getActiveBridge: vi.fn(() => ({
    questions: {
      answer: vi.fn().mockResolvedValue(undefined),
      reject: vi.fn().mockResolvedValue(undefined),
    },
  })),
}));

import {
  createAddPendingQuestion,
  createRemovePendingQuestion,
  createAnswerQuestion,
  createRejectQuestion,
  createCleanupStaleQuestions,
  QUESTION_TIMEOUT_MS,
  QUESTION_TTL_MS,
} from "../question-actions";
import { getActiveBridge } from "../../providerStore";

// ── Helpers ───────────────────────────────────────────────────────────

function makeQuestion(overrides?: Partial<QuestionRequest>): QuestionRequest {
  return {
    id: `q-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    sessionID: "s1",
    questions: [
      {
        question: "Pick one",
        header: "",
        options: [{ label: "A", description: "" }, { label: "B", description: "" }],
      },
    ],
    ...overrides,
  };
}

function makeSetGet(initial?: Record<string, any>) {
  let state: any = {
    activeSessionId: "s1",
    messages: [] as ChatMessage[],
    pendingQuestions: [],
    questionsMap: {},
    questionSessionIds: [],
    workingDirectory: "/tmp",
    pendingCount: 0,
    ...initial,
  };
  const get = () => state;
  const set = (partial: any) => {
    const update = typeof partial === "function" ? partial(state) : partial;
    state = { ...state, ...update };
  };
  return { set, get };
}

beforeEach(() => {
  vi.clearAllMocks();
});

// ── addPendingQuestion ────────────────────────────────────────────────

describe("createAddPendingQuestion", () => {
  it("deve stampar receivedAt na pergunta", () => {
    const { set, get } = makeSetGet();
    const add = createAddPendingQuestion(set, get);
    const q = makeQuestion();
    
    const before = Date.now();
    add(q);
    const after = Date.now();

    const stored = get().pendingQuestions[0];
    expect(stored.receivedAt).toBeGreaterThanOrEqual(before);
    expect(stored.receivedAt).toBeLessThanOrEqual(after);
  });

  it("NÃO deve gravar pergunta no message (queue é fonte de verdade)", () => {
    const msg: ChatMessage = {
      id: "m1",
      role: "assistant",
      content: "hello",
      timestamp: new Date().toISOString(),
    };
    const { set, get } = makeSetGet({ messages: [msg] });
    const add = createAddPendingQuestion(set, get);
    const q = makeQuestion();

    add(q);

    expect(get().messages[0].pendingQuestion).toBeUndefined();
    expect(get().pendingQuestions).toHaveLength(1);
    expect(get().pendingQuestions[0].id).toBe(q.id);
  });

  it("deve adicionar em pendingQuestions mesmo sem mensagem assistant", () => {
    const { set, get } = makeSetGet({ messages: [] });
    const add = createAddPendingQuestion(set, get);
    const q = makeQuestion();

    add(q);

    expect(get().pendingQuestions).toHaveLength(1);
    expect(get().pendingQuestions[0].id).toBe(q.id);
  });

  it("não deve adicionar ao state da sessão ativa se sessionID divergir", () => {
    const { set, get } = makeSetGet({ activeSessionId: "s2" });
    const add = createAddPendingQuestion(set, get);
    const q = makeQuestion({ sessionID: "s1" });

    add(q);

    expect(get().pendingQuestions).toHaveLength(0);
  });
});

// ── removePendingQuestion ─────────────────────────────────────────────

describe("createRemovePendingQuestion", () => {
  it("deve remover da queue pendingQuestions", () => {
    const q = makeQuestion();
    const { set, get } = makeSetGet({
      pendingQuestions: [q],
    });
    const remove = createRemovePendingQuestion(set, get);

    remove(q.id);

    expect(get().pendingQuestions).toHaveLength(0);
  });
});

// ── answerQuestion ────────────────────────────────────────────────────

describe("createAnswerQuestion", () => {
  it("deve remover da queue e enviar ao bridge (sem acumular answeredQuestions)", async () => {
    const mockBridge = {
      questions: {
        answer: vi.fn().mockResolvedValue(undefined),
        reject: vi.fn(),
      },
    };
    (getActiveBridge as any).mockReturnValue(mockBridge);

    const q = makeQuestion({ tool: { messageID: "m1", callID: "c1" } });
    const msg: ChatMessage = {
      id: "m1",
      role: "assistant",
      content: "hello",
      timestamp: new Date().toISOString(),
    };
    const { set, get } = makeSetGet({
      messages: [msg],
      pendingQuestions: [q],
      questionsMap: { s1: [q] },
      questionSessionIds: ["s1"],
    });
    const answer = createAnswerQuestion(set, get);

    await answer(q.id, [["A"]]);

    // Pergunta deve ter saído de pendingQuestions
    expect(get().pendingQuestions).toHaveLength(0);
    // Messages NÃO devem ser mutadas — answered questions são derivadas dos toolSteps
    expect(get().messages[0]).toEqual(msg);
    // questionSessionIds deve ser limpo
    expect(get().questionSessionIds).not.toContain("s1");
    // Bridge deve ter sido chamado
    expect(mockBridge.questions.answer).toHaveBeenCalledWith(q.id, [["A"]], "/tmp");
  });

  it("não deve mutar messages mesmo com múltiplas respostas sequenciais", async () => {
    const q1 = makeQuestion({ id: "q1", tool: { messageID: "m1", callID: "c1" } });
    const q2 = makeQuestion({ id: "q2", tool: { messageID: "m1", callID: "c2" } });
    const msg: ChatMessage = {
      id: "m1",
      role: "assistant",
      content: "hello",
      timestamp: new Date().toISOString(),
    };
    const { set, get } = makeSetGet({
      messages: [msg],
      pendingQuestions: [q1, q2],
      questionsMap: { s1: [q1, q2] },
      questionSessionIds: ["s1"],
    });
    const answer = createAnswerQuestion(set, get);

    await answer(q1.id, [["A"]]);
    await answer(q2.id, [["B"]]);

    // Messages permanecem intactas — sem answeredQuestions client-side
    expect(get().messages[0]).toEqual(msg);
    expect(get().pendingQuestions).toHaveLength(0);
  });

  it("deve fazer rollback do estado em erro HTTP", async () => {
    const mockBridge = {
      questions: {
        answer: vi.fn().mockRejectedValue(new Error("Network error")),
        reject: vi.fn(),
      },
    };
    (getActiveBridge as any).mockReturnValue(mockBridge);

    const q = makeQuestion({ tool: { messageID: "m1", callID: "c1" } });
    const msg: ChatMessage = {
      id: "m1",
      role: "assistant",
      content: "hello",
      timestamp: new Date().toISOString(),
    };
    const { set, get } = makeSetGet({
      messages: [msg],
      pendingQuestions: [q],
      questionsMap: { s1: [q] },
      questionSessionIds: ["s1"],
    });
    const answer = createAnswerQuestion(set, get);

    await answer(q.id, [["A"]]);

    // Estado deve ter sido restaurado — pergunta ainda pendente
    expect(get().pendingQuestions).toHaveLength(1);
    expect(get().pendingQuestions[0].id).toBe(q.id);
    expect(get().questionSessionIds).toContain("s1");
  });
});

// ── rejectQuestion ────────────────────────────────────────────────────

describe("createRejectQuestion", () => {
  it("deve remover pergunta otimisticamente e enviar ao bridge", async () => {
    const q = makeQuestion();
    const { set, get } = makeSetGet({
      pendingQuestions: [q],
      questionsMap: { s1: [q] },
      questionSessionIds: ["s1"],
    });
    const reject = createRejectQuestion(set, get);

    await reject(q.id);

    expect(get().pendingQuestions).toHaveLength(0);
    expect(get().questionSessionIds).not.toContain("s1");
  });

  it("deve fazer rollback do estado em erro HTTP", async () => {
    const mockBridge = {
      questions: {
        answer: vi.fn(),
        reject: vi.fn().mockRejectedValue(new Error("Network error")),
      },
    };
    (getActiveBridge as any).mockReturnValue(mockBridge);

    const q = makeQuestion();
    const { set, get } = makeSetGet({
      pendingQuestions: [q],
      questionsMap: { s1: [q] },
      questionSessionIds: ["s1"],
    });
    const reject = createRejectQuestion(set, get);

    await reject(q.id);

    // State should be rolled back
    expect(get().pendingQuestions).toHaveLength(1);
    expect(get().questionSessionIds).toContain("s1");
  });
});

// ── cleanupStaleQuestions ─────────────────────────────────────────────

describe("createCleanupStaleQuestions", () => {
  it("deve remover perguntas mais velhas que TTL de pendingQuestions", () => {
    const staleQ = makeQuestion({ id: "stale" });
    (staleQ as any).receivedAt = Date.now() - QUESTION_TTL_MS - 1000;

    const freshQ = makeQuestion({ id: "fresh" });
    (freshQ as any).receivedAt = Date.now();

    const { set, get } = makeSetGet({
      pendingQuestions: [staleQ, freshQ],
      messages: [
        {
          id: "m1",
          role: "assistant" as const,
          content: "hi",
          timestamp: new Date().toISOString(),
        },
      ],
    });
    const cleanup = createCleanupStaleQuestions(set, get);

    cleanup();

    expect(get().pendingQuestions).toHaveLength(1);
    expect(get().pendingQuestions[0].id).toBe("fresh");
  });

  it("deve remover perguntas expiradas do questionsMap", () => {
    const staleQ = makeQuestion({ id: "stale", sessionID: "s1" });
    (staleQ as any).receivedAt = Date.now() - QUESTION_TTL_MS - 1000;

    const { set, get } = makeSetGet({
      questionsMap: { s1: [staleQ] },
      questionSessionIds: ["s1"],
    });
    const cleanup = createCleanupStaleQuestions(set, get);

    cleanup();

    expect(get().questionsMap.s1).toHaveLength(0);
    expect(get().questionSessionIds).not.toContain("s1");
  });

  it("não deve fazer nada se não há perguntas expiradas", () => {
    const freshQ = makeQuestion({ id: "fresh" });
    (freshQ as any).receivedAt = Date.now();

    const { set, get } = makeSetGet({
      pendingQuestions: [freshQ],
      questionsMap: { s1: [freshQ] },
      questionSessionIds: ["s1"],
    });
    const cleanup = createCleanupStaleQuestions(set, get);

    cleanup();

    expect(get().pendingQuestions).toHaveLength(1);
    expect(get().questionsMap.s1).toHaveLength(1);
    expect(get().questionSessionIds).toContain("s1");
  });

  it("não deve remover perguntas sem receivedAt", () => {
    const legacyQ = makeQuestion({ id: "legacy" });

    const { set, get } = makeSetGet({
      pendingQuestions: [legacyQ],
    });
    const cleanup = createCleanupStaleQuestions(set, get);

    cleanup();

    expect(get().pendingQuestions).toHaveLength(1);
  });

  it("deve limpar questionSessionIds quando todas as perguntas da sessão expiraram", () => {
    const staleQ1 = makeQuestion({ id: "stale1", sessionID: "s1" });
    (staleQ1 as any).receivedAt = Date.now() - QUESTION_TTL_MS - 1000;
    const staleQ2 = makeQuestion({ id: "stale2", sessionID: "s1" });
    (staleQ2 as any).receivedAt = Date.now() - QUESTION_TTL_MS - 2000;

    const freshQ = makeQuestion({ id: "fresh", sessionID: "s2" });
    (freshQ as any).receivedAt = Date.now();

    const { set, get } = makeSetGet({
      pendingQuestions: [staleQ1, staleQ2, freshQ],
      questionsMap: { s1: [staleQ1, staleQ2], s2: [freshQ] },
      questionSessionIds: ["s1", "s2"],
    });
    const cleanup = createCleanupStaleQuestions(set, get);

    cleanup();

    expect(get().questionSessionIds).not.toContain("s1");
    expect(get().questionSessionIds).toContain("s2");
    expect(get().pendingQuestions).toHaveLength(1);
  });
});

// ── QUESTION_TTL_MS / QUESTION_TIMEOUT_MS constants ──────────────────

describe("QUESTION_TIMEOUT_MS", () => {
  it("deve ser 5 minutos (match com timeout server-side)", () => {
    expect(QUESTION_TIMEOUT_MS).toBe(5 * 60 * 1000);
  });
});

describe("QUESTION_TTL_MS", () => {
  it("deve ser QUESTION_TIMEOUT_MS + 30s (margem de segurança pra cleanup)", () => {
    expect(QUESTION_TTL_MS).toBe(QUESTION_TIMEOUT_MS + 30_000);
  });
});

// ── DEDUP (Fix NITRO-225) ─────────────────────────────────────────────

describe("addPendingQuestion — dedup (NITRO-225)", () => {
  it("deve ignorar pergunta duplicada com mesmo id", () => {
    const q = makeQuestion({ id: "dup-id" });
    const { set, get } = makeSetGet({ pendingQuestions: [q] });
    const add = createAddPendingQuestion(set, get);

    add(makeQuestion({ id: "dup-id" }));

    expect(get().pendingQuestions).toHaveLength(1);
  });

  it("deve adicionar pergunta com id diferente normalmente", () => {
    const q1 = makeQuestion({ id: "q1" });
    const { set, get } = makeSetGet({ pendingQuestions: [q1] });
    const add = createAddPendingQuestion(set, get);

    add(makeQuestion({ id: "q2" }));

    expect(get().pendingQuestions).toHaveLength(2);
  });
});

// ── 404 handling (Fix NITRO-225) ──────────────────────────────────────

describe("rejectQuestion — 404 handling (NITRO-225)", () => {
  it("NÃO deve fazer rollback quando backend retorna 404", async () => {
    const mockBridge = {
      questions: {
        answer: vi.fn(),
        reject: vi.fn().mockRejectedValue(new Error("Falha ao rejeitar pergunta (404): {\"error\":\"no pending question\"}")),
      },
    };
    (getActiveBridge as any).mockReturnValue(mockBridge);

    const q = makeQuestion();
    const { set, get } = makeSetGet({
      pendingQuestions: [q],
      questionsMap: { s1: [q] },
      questionSessionIds: ["s1"],
    });
    const reject = createRejectQuestion(set, get);

    await reject(q.id);

    // 404 = pergunta não existe no backend → manter remoção otimista (sem rollback)
    expect(get().pendingQuestions).toHaveLength(0);
  });

  it("DEVE fazer rollback quando backend retorna 500", async () => {
    const mockBridge = {
      questions: {
        answer: vi.fn(),
        reject: vi.fn().mockRejectedValue(new Error("Server error (500)")),
      },
    };
    (getActiveBridge as any).mockReturnValue(mockBridge);

    const q = makeQuestion();
    const { set, get } = makeSetGet({
      pendingQuestions: [q],
      questionsMap: { s1: [q] },
      questionSessionIds: ["s1"],
    });
    const reject = createRejectQuestion(set, get);

    await reject(q.id);

    // 500 = erro temporário → rollback para retry
    expect(get().pendingQuestions).toHaveLength(1);
    expect(get().pendingQuestions[0].id).toBe(q.id);
  });
});

describe("answerQuestion — 404 handling (NITRO-225)", () => {
  it("NÃO deve fazer rollback quando backend retorna 404", async () => {
    const mockBridge = {
      questions: {
        answer: vi.fn().mockRejectedValue(new Error("Falha ao responder pergunta (404): {\"error\":\"no pending question\"}")),
        reject: vi.fn(),
      },
    };
    (getActiveBridge as any).mockReturnValue(mockBridge);

    const q = makeQuestion();
    const { set, get } = makeSetGet({
      pendingQuestions: [q],
      questionsMap: { s1: [q] },
      questionSessionIds: ["s1"],
    });
    const answer = createAnswerQuestion(set, get);

    await answer(q.id, [["A"]]);

    // 404 = pergunta já foi processada → manter remoção otimista
    expect(get().pendingQuestions).toHaveLength(0);
  });

  it("DEVE fazer rollback quando backend retorna erro não-404", async () => {
    const mockBridge = {
      questions: {
        answer: vi.fn().mockRejectedValue(new Error("Network error")),
        reject: vi.fn(),
      },
    };
    (getActiveBridge as any).mockReturnValue(mockBridge);

    const q = makeQuestion();
    const { set, get } = makeSetGet({
      pendingQuestions: [q],
      questionsMap: { s1: [q] },
      questionSessionIds: ["s1"],
    });
    const answer = createAnswerQuestion(set, get);

    await answer(q.id, [["A"]]);

    // Erro genérico → rollback
    expect(get().pendingQuestions).toHaveLength(1);
    expect(get().pendingQuestions[0].id).toBe(q.id);
  });
});

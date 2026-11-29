/**
 * Testes para store/chat/callbacks.ts — registerGlobalCallbacks
 *
 * Foco: onSessionBusyChange safety net (processNextInQueue no idle),
 * e os outros callbacks globais SSE que passam por set/get.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Mocks ──────────────────────────────────────────────────────────

let capturedCallbacks: Record<string, (...args: any[]) => void> = {};

const mockSetGlobalCallbacks = vi.fn((cbs: any) => {
  capturedCallbacks = cbs;
});

vi.mock("@/store/providerStore", () => ({
  getActiveBridge: vi.fn(() => ({
    setGlobalCallbacks: mockSetGlobalCallbacks,
  })),
}));

vi.mock("@/lib/sounds", () => ({
  playSound: vi.fn(),
}));

vi.mock("@/lib/session-helpers", () => ({
  setSessionContextUsage: vi.fn(),
}));

import { registerGlobalCallbacks } from "../callbacks";
import { getActiveBridge } from "@/store/providerStore";
import { playSound } from "@/lib/sounds";
import { setSessionContextUsage } from "@/lib/session-helpers";

// ── Helpers ────────────────────────────────────────────────────────

function makeSetGet(initial?: Record<string, any>) {
  let state: any = {
    activeSessionId: "s1",
    sessions: [{ id: "s1", title: "Test" }],
    busySessionIds: [] as string[],
    pendingQuestions: [],
    questionsMap: {},
    questionSessionIds: [] as string[],
    sessionTodos: [],
    todosMap: {},
    unreadSessionIds: [] as string[],
    contextUsage: null,
    loadSessions: vi.fn(),
    loadMessages: vi.fn().mockResolvedValue(undefined),
    addPendingQuestion: vi.fn(),
    removePendingQuestion: vi.fn(),
    processNextInQueue: vi.fn(),
    registerChildSession: vi.fn(),
    updateChildSession: vi.fn(),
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
  capturedCallbacks = {};
});

// ── Tests ──────────────────────────────────────────────────────────

describe("registerGlobalCallbacks", () => {
  it("deve registrar callbacks no bridge", () => {
    const { set, get } = makeSetGet();
    registerGlobalCallbacks(set, get);

    expect(mockSetGlobalCallbacks).toHaveBeenCalledTimes(1);
    expect(capturedCallbacks).toHaveProperty("onSessionBusyChange");
    expect(capturedCallbacks).toHaveProperty("onQuestionAsked");
    expect(capturedCallbacks).toHaveProperty("onQuestionResolved");
    expect(capturedCallbacks).toHaveProperty("onTodoUpdated");
    expect(capturedCallbacks).toHaveProperty("onSessionNewContent");
    expect(capturedCallbacks).toHaveProperty("onChildSessionCreated");
    expect(capturedCallbacks).toHaveProperty("onChildSessionUpdate");
    expect(capturedCallbacks).toHaveProperty("onContextUsage");
  });

  it("deve retornar silenciosamente se bridge não está disponível", () => {
    vi.mocked(getActiveBridge).mockReturnValueOnce(null);
    const { set, get } = makeSetGet();

    registerGlobalCallbacks(set, get);

    expect(mockSetGlobalCallbacks).not.toHaveBeenCalled();
  });
});

describe("onSessionBusyChange", () => {
  function setup(initial?: Record<string, any>) {
    const { set, get } = makeSetGet(initial);
    registerGlobalCallbacks(set, get);
    return { set, get, onSessionBusyChange: capturedCallbacks.onSessionBusyChange };
  }

  describe("isBusy=true", () => {
    it("deve adicionar sessionId a busySessionIds", () => {
      const { get, onSessionBusyChange } = setup();

      onSessionBusyChange("s1", true);

      expect(get().busySessionIds).toContain("s1");
    });

    it("não deve duplicar sessionId em busySessionIds", () => {
      const { get, onSessionBusyChange } = setup({
        busySessionIds: ["s1"],
      });

      onSessionBusyChange("s1", true);

      expect(get().busySessionIds.filter((id: string) => id === "s1")).toHaveLength(1);
    });

    it("deve chamar loadSessions se sessão não existe", () => {
      const { get, onSessionBusyChange } = setup({
        sessions: [{ id: "s1" }],
      });

      onSessionBusyChange("unknown-session", true);

      expect(get().loadSessions).toHaveBeenCalled();
    });

    it("não deve chamar loadSessions se sessão existe", () => {
      const { get, onSessionBusyChange } = setup({
        sessions: [{ id: "s1" }],
      });

      onSessionBusyChange("s1", true);

      expect(get().loadSessions).not.toHaveBeenCalled();
    });

    it("não deve chamar processNextInQueue quando busy", () => {
      const { get, onSessionBusyChange } = setup();

      onSessionBusyChange("s1", true);

      expect(get().processNextInQueue).not.toHaveBeenCalled();
    });
  });

  describe("isBusy=false (idle) — Camada 2: safety net", () => {
    it("deve remover sessionId de busySessionIds", () => {
      const { get, onSessionBusyChange } = setup({
        busySessionIds: ["s1", "s2"],
      });

      onSessionBusyChange("s1", false);

      expect(get().busySessionIds).not.toContain("s1");
      expect(get().busySessionIds).toContain("s2");
    });

    it("deve chamar processNextInQueue via queueMicrotask", async () => {
      const { get, onSessionBusyChange } = setup();

      onSessionBusyChange("s1", false);

      // processNextInQueue é chamado via queueMicrotask — precisa esperar
      await new Promise((r) => queueMicrotask(() => r(undefined)));

      expect(get().processNextInQueue).toHaveBeenCalledWith("s1");
    });

    it("não deve chamar processNextInQueue sincronamente (usa queueMicrotask)", () => {
      const { get, onSessionBusyChange } = setup();

      onSessionBusyChange("s1", false);

      // processNextInQueue usa queueMicrotask — antes de flushar, não deve ter sido chamado
      expect(get().processNextInQueue).not.toHaveBeenCalled();
    });

    it("deve chamar processNextInQueue para qualquer sessão, não só a ativa", async () => {
      const { get, onSessionBusyChange } = setup({
        activeSessionId: "s1",
      });

      onSessionBusyChange("s2", false);

      await new Promise((r) => queueMicrotask(() => r(undefined)));

      expect(get().processNextInQueue).toHaveBeenCalledWith("s2");
    });

    it("não deve chamar loadSessions quando idle", () => {
      const { get, onSessionBusyChange } = setup();

      onSessionBusyChange("s1", false);

      expect(get().loadSessions).not.toHaveBeenCalled();
    });
  });
});

describe("onQuestionAsked", () => {
  function setup(initial?: Record<string, any>) {
    const { set, get } = makeSetGet(initial);
    registerGlobalCallbacks(set, get);
    return { set, get, onQuestionAsked: capturedCallbacks.onQuestionAsked };
  }

  it("deve adicionar pergunta ao questionsMap por sessão", () => {
    const { get, onQuestionAsked } = setup();
    const question = { id: "q1", sessionID: "s1", text: "Continue?" };

    onQuestionAsked(question);

    // questionsMap recebe a pergunta com receivedAt stampado
    expect(get().questionsMap.s1).toHaveLength(1);
    expect(get().questionsMap.s1[0]).toEqual(expect.objectContaining(question));
    expect(get().questionsMap.s1[0].receivedAt).toEqual(expect.any(Number));
  });

  it("deve chamar addPendingQuestion", () => {
    const { get, onQuestionAsked } = setup();
    const question = { id: "q1", sessionID: "s1", text: "Continue?" };

    onQuestionAsked(question);

    // addPendingQuestion recebe a pergunta com receivedAt stampado
    expect(get().addPendingQuestion).toHaveBeenCalledWith(
      expect.objectContaining(question),
    );
  });

  it("deve tocar som de recebimento", () => {
    const { onQuestionAsked } = setup();
    const question = { id: "q1", sessionID: "s1", text: "Continue?" };

    onQuestionAsked(question);

    expect(playSound).toHaveBeenCalledWith("receive");
  });

  it("deve adicionar sessionId a questionSessionIds", () => {
    const { get, onQuestionAsked } = setup();
    const question = { id: "q1", sessionID: "s1", text: "Continue?" };

    onQuestionAsked(question);

    expect(get().questionSessionIds).toContain("s1");
  });

  it("não deve duplicar sessionId em questionSessionIds", () => {
    const { get, onQuestionAsked } = setup({
      questionSessionIds: ["s1"],
    });
    const question = { id: "q2", sessionID: "s1", text: "Again?" };

    onQuestionAsked(question);

    expect(get().questionSessionIds.filter((id: string) => id === "s1")).toHaveLength(1);
  });

  it("deve chamar loadSessions se sessão não existe nas sessions", () => {
    const { get, onQuestionAsked } = setup({
      sessions: [{ id: "s1" }],
    });
    const question = { id: "q1", sessionID: "s99", text: "Hello?" };

    onQuestionAsked(question);

    expect(get().loadSessions).toHaveBeenCalled();
  });

  it("deve lidar com pergunta sem sessionID", () => {
    const { get, onQuestionAsked } = setup();
    const question = { id: "q1", text: "No session" };

    onQuestionAsked(question);

    // addPendingQuestion recebe a pergunta com receivedAt stampado
    expect(get().addPendingQuestion).toHaveBeenCalledWith(
      expect.objectContaining(question),
    );
    expect(playSound).toHaveBeenCalledWith("receive");
    // Não deve adicionar undefined a questionSessionIds
    expect(get().questionSessionIds).toHaveLength(0);
  });
});

describe("onQuestionResolved", () => {
  function setup(initial?: Record<string, any>) {
    const { set, get } = makeSetGet(initial);
    registerGlobalCallbacks(set, get);
    return { set, get, onQuestionResolved: capturedCallbacks.onQuestionResolved };
  }

  it("deve chamar removePendingQuestion", () => {
    const { get, onQuestionResolved } = setup({
      pendingQuestions: [{ id: "q1", sessionID: "s1" }],
    });

    onQuestionResolved("q1");

    expect(get().removePendingQuestion).toHaveBeenCalledWith("q1");
  });

  it("deve remover pergunta do questionsMap da sessão", () => {
    const { get, onQuestionResolved } = setup({
      pendingQuestions: [{ id: "q1", sessionID: "s1" }],
      questionsMap: { s1: [{ id: "q1", sessionID: "s1" }] },
    });

    onQuestionResolved("q1");

    expect(get().questionsMap.s1).toEqual([]);
  });

  it("deve remover sessionId de questionSessionIds quando última pergunta é resolvida", () => {
    const { get, onQuestionResolved } = setup({
      pendingQuestions: [{ id: "q1", sessionID: "s1" }],
      questionsMap: { s1: [{ id: "q1", sessionID: "s1" }] },
      questionSessionIds: ["s1"],
    });

    onQuestionResolved("q1");

    expect(get().questionSessionIds).not.toContain("s1");
  });

  it("deve buscar no questionsMap se não encontrar em pendingQuestions", () => {
    const { get, onQuestionResolved } = setup({
      pendingQuestions: [],
      questionsMap: { s2: [{ id: "q1", sessionID: "s2" }] },
      questionSessionIds: ["s2"],
    });

    onQuestionResolved("q1");

    expect(get().removePendingQuestion).toHaveBeenCalledWith("q1");
    expect(get().questionsMap.s2).toEqual([]);
  });
});

describe("onTodoUpdated", () => {
  function setup(initial?: Record<string, any>) {
    const { set, get } = makeSetGet(initial);
    registerGlobalCallbacks(set, get);
    return { set, get, onTodoUpdated: capturedCallbacks.onTodoUpdated };
  }

  it("deve atualizar todosMap para a sessão", () => {
    const { get, onTodoUpdated } = setup();
    const todos = [{ id: "t1", content: "Task 1", status: "pending" }];

    onTodoUpdated("s1", todos);

    expect(get().todosMap.s1).toEqual(todos);
  });

  it("deve atualizar sessionTodos se for sessão ativa", () => {
    const { get, onTodoUpdated } = setup({ activeSessionId: "s1" });
    const todos = [{ id: "t1", content: "Task 1", status: "done" }];

    onTodoUpdated("s1", todos);

    expect(get().sessionTodos).toEqual(todos);
  });

  it("não deve atualizar sessionTodos se for outra sessão", () => {
    const { get, onTodoUpdated } = setup({ activeSessionId: "s1" });
    const todos = [{ id: "t1", content: "Task 1", status: "pending" }];

    onTodoUpdated("s2", todos);

    expect(get().sessionTodos).toEqual([]);
  });
});

describe("onSessionNewContent", () => {
  function setup(initial?: Record<string, any>) {
    const { set, get } = makeSetGet(initial);
    registerGlobalCallbacks(set, get);
    return { set, get, onSessionNewContent: capturedCallbacks.onSessionNewContent };
  }

  it("deve atualizar updatedAt da sessão", () => {
    const { get, onSessionNewContent } = setup({
      sessions: [{ id: "s1", title: "Test" }],
    });

    onSessionNewContent("s1");

    const session = get().sessions.find((s: any) => s.id === "s1");
    expect(session.updatedAt).toBeDefined();
  });

  it("não deve marcar como não-lida se for sessão ativa", () => {
    const { get, onSessionNewContent } = setup({
      activeSessionId: "s1",
    });

    onSessionNewContent("s1");

    expect(get().unreadSessionIds).not.toContain("s1");
  });

  it("deve marcar como não-lida e tocar som se não for sessão ativa", () => {
    const { get, onSessionNewContent } = setup({
      activeSessionId: "s1",
      sessions: [{ id: "s1" }, { id: "s2" }],
    });

    onSessionNewContent("s2");

    expect(get().unreadSessionIds).toContain("s2");
    expect(playSound).toHaveBeenCalledWith("receive");
  });

  it("não deve duplicar em unreadSessionIds", () => {
    const { get, onSessionNewContent } = setup({
      activeSessionId: "s1",
      unreadSessionIds: ["s2"],
      sessions: [{ id: "s1" }, { id: "s2" }],
    });

    onSessionNewContent("s2");

    expect(get().unreadSessionIds.filter((id: string) => id === "s2")).toHaveLength(1);
    // Não deve tocar som duplicado
    expect(playSound).not.toHaveBeenCalled();
  });

  it("deve chamar loadSessions se sessão não existe", () => {
    const { get, onSessionNewContent } = setup({
      activeSessionId: "s1",
      sessions: [{ id: "s1" }],
    });

    onSessionNewContent("unknown");

    expect(get().loadSessions).toHaveBeenCalled();
  });

  it("deve reconstruir sessionsMap ao atualizar updatedAt", () => {
    const { get, onSessionNewContent } = setup({
      sessions: [
        { id: "s1", title: "Test", updatedAt: 1000 },
        { id: "s2", title: "Other", updatedAt: 2000 },
      ],
      sessionsMap: new Map([
        ["s1", { id: "s1", title: "Test", updatedAt: 1000 }],
        ["s2", { id: "s2", title: "Other", updatedAt: 2000 }],
      ]),
    });

    onSessionNewContent("s1");

    const state = get();
    // sessionsMap deve existir e ser um Map
    expect(state.sessionsMap).toBeInstanceOf(Map);
    expect(state.sessionsMap.size).toBe(2);
    // A sessão s1 deve ter updatedAt atualizado no Map
    const s1InMap = state.sessionsMap.get("s1");
    expect(s1InMap).toBeDefined();
    expect(s1InMap.updatedAt).toBeGreaterThan(1000);
    // A sessão s2 não deve ter sido alterada
    const s2InMap = state.sessionsMap.get("s2");
    expect(s2InMap.updatedAt).toBe(2000);
  });

  it("deve manter sessionsMap e sessions array sincronizados", () => {
    const { get, onSessionNewContent } = setup({
      activeSessionId: "s1",
      sessions: [
        { id: "s1", title: "Active", updatedAt: 1000 },
        { id: "s2", title: "Inactive", updatedAt: 2000 },
      ],
      sessionsMap: new Map([
        ["s1", { id: "s1", title: "Active", updatedAt: 1000 }],
        ["s2", { id: "s2", title: "Inactive", updatedAt: 2000 }],
      ]),
    });

    onSessionNewContent("s2");

    const state = get();
    // Array e Map devem ter o mesmo número de entries
    expect(state.sessionsMap.size).toBe(state.sessions.length);
    // Cada sessão no array deve estar no Map
    for (const session of state.sessions) {
      const mapped = state.sessionsMap.get(session.id);
      expect(mapped).toBeDefined();
      expect(mapped.id).toBe(session.id);
      expect(mapped.updatedAt).toBe(session.updatedAt);
    }
  });
});

describe("onChildSessionCreated", () => {
  function setup(initial?: Record<string, any>) {
    const { set, get } = makeSetGet(initial);
    registerGlobalCallbacks(set, get);
    return { set, get, onChildSessionCreated: capturedCallbacks.onChildSessionCreated };
  }

  it("deve registrar child session e recarregar sessions", () => {
    const { get, onChildSessionCreated } = setup();
    const info = { parentSessionId: "s1", childSessionId: "s1-child" };

    onChildSessionCreated(info);

    expect(get().registerChildSession).toHaveBeenCalledWith(info);
    expect(get().loadSessions).toHaveBeenCalled();
  });
});

describe("onChildSessionUpdate", () => {
  function setup(initial?: Record<string, any>) {
    const { set, get } = makeSetGet(initial);
    registerGlobalCallbacks(set, get);
    return { set, get, onChildSessionUpdate: capturedCallbacks.onChildSessionUpdate };
  }

  it("deve chamar updateChildSession com os dados corretos", () => {
    const { get, onChildSessionUpdate } = setup();
    const updates = { status: "done" };

    onChildSessionUpdate("child-1", updates);

    expect(get().updateChildSession).toHaveBeenCalledWith("child-1", updates);
  });
});

describe("onContextUsage", () => {
  function setup(initial?: Record<string, any>) {
    const { set, get } = makeSetGet(initial);
    registerGlobalCallbacks(set, get);
    return { set, get, onContextUsage: capturedCallbacks.onContextUsage };
  }

  beforeEach(() => {
    vi.mocked(setSessionContextUsage).mockClear();
  });

  it("deve atualizar contextUsage quando é sessão ativa", () => {
    const { get, onContextUsage } = setup({ activeSessionId: "s1" });
    const info = { estimatedTokens: 1000, contextLimit: 128000, usage: 0.008, messageCount: 4 };

    onContextUsage("s1", info);

    expect(get().contextUsage).toEqual(info);
  });

  it("não deve atualizar contextUsage quando não é sessão ativa", () => {
    const { get, onContextUsage } = setup({ activeSessionId: "s1" });
    const info = { estimatedTokens: 1000, contextLimit: 128000, usage: 0.008, messageCount: 4 };

    onContextUsage("s2", info);

    expect(get().contextUsage).toBeNull();
  });

  it("deve persistir contextUsage no localStorage independente da sessão ativa", () => {
    const { onContextUsage } = setup({ activeSessionId: "s1" });
    const info = { estimatedTokens: 5000, contextLimit: 128000, usage: 0.039, messageCount: 12 };

    onContextUsage("s2", info);

    expect(setSessionContextUsage).toHaveBeenCalledWith("s2", info);
  });

  it("deve persistir contextUsage no localStorage para sessão ativa", () => {
    const { onContextUsage } = setup({ activeSessionId: "s1" });
    const info = { estimatedTokens: 5000, contextLimit: 128000, usage: 0.039, messageCount: 12 };

    onContextUsage("s1", info);

    expect(setSessionContextUsage).toHaveBeenCalledWith("s1", info);
  });
});

describe("onQuotaUsage", () => {
  function setup(initial?: Record<string, any>) {
    const { set, get } = makeSetGet(initial);
    registerGlobalCallbacks(set, get);
    return { set, get, onQuotaUsage: capturedCallbacks.onQuotaUsage };
  }

  it("deve atualizar quotaUsage quando é sessão ativa", () => {
    const { get, onQuotaUsage } = setup({ activeSessionId: "s1", quotaUsage: null });
    const info = { usedRequests: 150, remainingPct: 85, resetDate: "2026-02-01", isUnlimited: false };

    onQuotaUsage("s1", info);

    expect(get().quotaUsage).toEqual(info);
  });

  it("não deve atualizar quotaUsage quando não é sessão ativa", () => {
    const { get, onQuotaUsage } = setup({ activeSessionId: "s1", quotaUsage: null });
    const info = { usedRequests: 150, remainingPct: 85, resetDate: "2026-02-01", isUnlimited: false };

    onQuotaUsage("s2", info);

    expect(get().quotaUsage).toBeNull();
  });
});

describe("onSessionSummary", () => {
  function setup(initial?: Record<string, any>) {
    const { set, get } = makeSetGet(initial);
    registerGlobalCallbacks(set, get);
    return { set, get, onSessionSummary: capturedCallbacks.onSessionSummary };
  }

  it("deve atualizar sessionSummary quando é sessão ativa", () => {
    const { get, onSessionSummary } = setup({ activeSessionId: "s1", sessionSummary: null });
    const summary = {
      shutdownType: "routine",
      totalAPIDurationMs: 12345,
      totalPremiumRequests: 5,
      models: {},
      codeChanges: null,
    };

    onSessionSummary("s1", summary);

    expect(get().sessionSummary).toEqual(summary);
  });

  it("não deve atualizar sessionSummary quando não é sessão ativa", () => {
    const { get, onSessionSummary } = setup({ activeSessionId: "s1", sessionSummary: null });
    const summary = {
      shutdownType: "routine",
      totalAPIDurationMs: 12345,
      totalPremiumRequests: 5,
      models: {},
      codeChanges: null,
    };

    onSessionSummary("s2", summary);

    expect(get().sessionSummary).toBeNull();
  });
});

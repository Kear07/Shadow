/**
 * Testes para store/chat/streaming-actions.ts
 *
 * Foco nos paths mais cobríveis: enqueue guard, reply handling, sessão criação,
 * e a parte síncrona antes do streaming callback.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ChatMessage, FileAttachment, ToolStep } from "@shadow/shared";

// ── Mocks ──────────────────────────────────────────────────────────────────

// rAF/cAF não existem em ambiente node — mock simples
let rafCallbacks: Array<() => void> = [];
let rafIdCounter = 1;

vi.stubGlobal("requestAnimationFrame", (cb: () => void) => {
  rafCallbacks.push(cb);
  return rafIdCounter++;
});
vi.stubGlobal("cancelAnimationFrame", (_id: number) => {
  // Simplificado: apenas limpa callbacks pendentes
  rafCallbacks = [];
});

/** Flush todos os rAF pendentes (simula próximo frame do browser) */
function flushRAF() {
  const cbs = [...rafCallbacks];
  rafCallbacks = [];
  for (const cb of cbs) cb();
}

const mockCreateSession = vi.fn().mockResolvedValue({ id: "new-sess", title: "Test", createdAt: new Date().toISOString() });
const mockSendMessage = vi.fn().mockResolvedValue(undefined);
const mockIsHealthy = vi.fn().mockResolvedValue(true);

/**
 * Helper: configura mockSendMessage pra capturar callbacks e chamar
 * o callback especificado (onError, onRetrying, onStatusChange etc).
 *
 * Para callbacks que recebem messageId (onError), usa `"__auto__"` como
 * sentinela — na hora de invocar, lê o state pra descobrir o placeholder
 * real criado pelo createSendMessage (pending-{timestamp}).
 */
function setupCallbackMock(
  callbackName: string,
  ...args: unknown[]
) {
  mockSendMessage.mockImplementation(
    async (_sid: string, _content: string, _sys: string | undefined, callbacks: any) => {
      if (callbacks?.[callbackName]) {
        callbacks[callbackName](...args);
      }
    },
  );
}

/**
 * Helper: configura mockSendMessage pra callbacks que precisam do messageId
 * real do placeholder assistant (onError). Lê get().messages pra encontrar
 * o placeholder com isStreaming: true criado internamente pelo createSendMessage.
 */
function setupCallbackMockWithStateRead(
  getRef: { current: () => any },
  callbackName: string,
  buildArgs: (placeholderId: string) => unknown[],
) {
  mockSendMessage.mockImplementation(
    async (_sid: string, _content: string, _sys: string | undefined, callbacks: any) => {
      if (callbacks?.[callbackName]) {
        // Descobrir o id real do assistant placeholder via state
        const state = getRef.current();
        const placeholder = state.messages.find(
          (m: any) => m.role === "assistant" && m.isStreaming,
        );
        const placeholderId = placeholder?.id ?? "unknown";
        callbacks[callbackName](...buildArgs(placeholderId));
      }
    },
  );
}

vi.mock("@/store/providerStore", () => ({
  ensureBridgeAI: vi.fn(() => ({
    createSession: mockCreateSession,
    sendMessage: mockSendMessage,
    isHealthy: mockIsHealthy,
    config: { directory: "/tmp" },
  })),
}));

let mockSettingsState: Record<string, any> = {
  selectedModel: "github-copilot/claude-sonnet-4",
  thinkingBudget: "off",
  desktopNotifications: false,
  notifyOnComplete: false,
  notifyOnError: false,
};

vi.mock("@/store/settingsStore", () => ({
  useSettingsStore: {
    getState: () => mockSettingsState,
  },
}));

vi.mock("@/lib/sounds", () => ({
  playSound: vi.fn(),
}));

vi.mock("@/lib/constants", () => ({
  getAvailableModels: vi.fn(() => []),
}));

vi.mock("@/lib/session-helpers", () => ({
  setLastActiveSessionId: vi.fn(),
  setSessionDirectory: vi.fn(),
  setSessionInputMode: vi.fn(),
  getSessionDisabledMcpServers: vi.fn(() => []),
  setSessionDisabledMcpServers: vi.fn(),
  toggleSessionMcpServer: vi.fn(),
  removeSessionDisabledMcpServers: vi.fn(),
  getSessionDisabledSkills: vi.fn(() => []),
  setSessionDisabledSkills: vi.fn(),
  removeSessionDisabledSkills: vi.fn(),
  getSessionDirectory: vi.fn(() => undefined),
  removeSessionDirectory: vi.fn(),
  getSessionThinkingBudget: vi.fn(() => undefined),
  setSessionThinkingBudget: vi.fn(),
  removeSessionThinkingBudget: vi.fn(),
  PENDING_SESSION_KEY: '__pending__',
  getSessionContextUsage: vi.fn(() => null),
}));

vi.mock("@/lib/chat-actions", () => ({
  processAndStripActions: vi.fn((msg: string) => Promise.resolve(msg)),
}));

vi.mock("../helpers", () => ({
  sendDesktopNotification: vi.fn(),
  setSuppressLoadMessages: vi.fn(),
}));

vi.mock("../system-prompt", () => ({
  buildSystemPrompt: vi.fn().mockResolvedValue("SYSTEM_PROMPT"),
}));

import { createSendMessage, classifyAuthError, upsertStep, commitAndStartNew } from "../streaming-actions";
import { playSound } from "@/lib/sounds";
import { sendDesktopNotification } from "../helpers";
import { processAndStripActions } from "@/lib/chat-actions";
import {
  getSessionDisabledMcpServers,
  setSessionDisabledMcpServers,
  removeSessionDisabledMcpServers,
  getSessionDisabledSkills,
  setSessionDisabledSkills,
  removeSessionDisabledSkills,
  getSessionDirectory,
  removeSessionDirectory,
  getSessionThinkingBudget,
  setSessionThinkingBudget,
  removeSessionThinkingBudget,
} from "@/lib/session-helpers";

// ── Helpers ────────────────────────────────────────────────────────────────

function makeSetGet(initial?: Record<string, any>) {
  const defaultSessions = initial?.sessions ?? [{ id: "s1", title: "Test" }];
  // Build sessionsMap from sessions array for O(1) lookups
  const defaultSessionsMap = new Map(defaultSessions.map((s: any) => [s.id, s]));
  let state: any = {
    activeSessionId: "s1",
    messages: [] as ChatMessage[],
    isStreaming: false,
    pendingCount: 0,
    pendingQuestions: [],
    questionSessionIds: [],
    questionsMap: {},
    messageQueues: {},
    replyingTo: null,
    streamingMessage: null,
    sessionInputMode: "build",
    sessions: defaultSessions,
    sessionsMap: initial?.sessionsMap ?? defaultSessionsMap,
    busySessionIds: [],
    workingDirectory: "/tmp/test",
    gitBranch: "main",
    enqueueMessage: vi.fn(),
    loadSessions: vi.fn(),
    loadMessages: vi.fn().mockResolvedValue(undefined),
    processNextInQueue: vi.fn(),
    setMessages: vi.fn(),
    addMessage: vi.fn(),
    retryInfo: null,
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
  rafCallbacks = [];
  rafIdCounter = 1;
  mockSettingsState = {
    selectedModel: "github-copilot/claude-sonnet-4",
    thinkingBudget: "off",
    desktopNotifications: false,
    notifyOnComplete: false,
    notifyOnError: false,
  };
});

// ── Tests ──────────────────────────────────────────────────────────────────

describe("createSendMessage", () => {
  describe("message queue guard", () => {
    it("deve enfileirar quando isStreaming=true", async () => {
      const { set, get } = makeSetGet({ isStreaming: true });
      const send = createSendMessage(set, get);

      await send("hello");

      expect(get().enqueueMessage).toHaveBeenCalledWith("hello", undefined);
    });

    it("deve enfileirar quando pendingCount > 0", async () => {
      const { set, get } = makeSetGet({ pendingCount: 1 });
      const send = createSendMessage(set, get);

      await send("hello");

      expect(get().enqueueMessage).toHaveBeenCalledWith("hello", undefined);
    });

    it("deve enfileirar quando já existe fila para sessão", async () => {
      const { set, get } = makeSetGet({
        messageQueues: { s1: [{ id: "q1", content: "queued" }] },
      });
      const send = createSendMessage(set, get);

      await send("hello");

      expect(get().enqueueMessage).toHaveBeenCalledWith("hello", undefined);
    });

    it("não deve enfileirar quando _fromQueue=true mesmo se streaming", async () => {
      const { set, get } = makeSetGet({ isStreaming: true });
      const send = createSendMessage(set, get);

      await send("hello", undefined, { _fromQueue: true });

      expect(get().enqueueMessage).not.toHaveBeenCalled();
      // Deve continuar o fluxo normal
      expect(get().pendingCount).toBe(1);
    });

    it("não deve enfileirar quando sessão está livre", async () => {
      const { set, get } = makeSetGet();
      const send = createSendMessage(set, get);

      await send("hello");

      expect(get().enqueueMessage).not.toHaveBeenCalled();
    });
  });

  describe("reply handling", () => {
    it("deve incluir referência de reply no conteúdo", async () => {
      const { set, get } = makeSetGet({
        replyingTo: { id: "ref1", content: "Mensagem original" },
      });
      const send = createSendMessage(set, get);

      await send("minha resposta");

      // replyingTo deve ser limpo
      expect(get().replyingTo).toBeNull();
      // Mensagem deve conter a referência
      const userMsg = get().messages.find((m: any) => m.role === "user");
      expect(userMsg?.content).toContain("Em resposta a");
      expect(userMsg?.content).toContain("minha resposta");
    });
  });

  describe("user message creation", () => {
    it("deve adicionar mensagem do usuário otimisticamente + placeholder assistant", async () => {
      const { set, get } = makeSetGet();
      const send = createSendMessage(set, get);

      await send("test message");

      // Espera user msg + assistant placeholder (sendMessage resolveu sem callbacks)
      const msgs = get().messages;
      expect(msgs.length).toBe(2);
      const userMsg = msgs.find((m: any) => m.role === "user");
      expect(userMsg).toBeDefined();
      expect(userMsg!.content).toBe("test message");
      expect(userMsg!.id).toMatch(/^temp-/);

      const assistantMsg = msgs.find((m: any) => m.role === "assistant");
      expect(assistantMsg).toBeDefined();
      expect(assistantMsg!.isStreaming).toBe(true);
      expect(assistantMsg!.id).toMatch(/^pending-/);
    });

    it("deve incrementar pendingCount", async () => {
      const { set, get } = makeSetGet();
      const send = createSendMessage(set, get);

      await send("test");

      expect(get().pendingCount).toBe(1);
    });

    it("deve tocar som de envio", async () => {
      const { set, get } = makeSetGet();
      const send = createSendMessage(set, get);

      await send("test");

      expect(playSound).toHaveBeenCalledWith("send");
    });

    it("deve incluir attachments quando fornecidos", async () => {
      const { set, get } = makeSetGet();
      const send = createSendMessage(set, get);
      const attachments: FileAttachment[] = [
        { type: "file", name: "test.txt", path: "/tmp/test.txt" } as any,
      ];

      await send("test", attachments);

      const msg = get().messages[0];
      expect(msg.attachments).toEqual(attachments);
    });
  });

  describe("session creation", () => {
    it("deve criar sessão quando activeSessionId é null", async () => {
      const { set, get } = makeSetGet({ activeSessionId: null });
      const send = createSendMessage(set, get);

      await send("hello world");

      expect(mockCreateSession).toHaveBeenCalled();
      expect(get().activeSessionId).toBe("new-sess");
    });

    it("deve usar sessionId existente quando disponível", async () => {
      const { set, get } = makeSetGet({ activeSessionId: "existing" });
      const send = createSendMessage(set, get);

      await send("hello");

      expect(mockCreateSession).not.toHaveBeenCalled();
    });
  });

  describe("limpar perguntas", () => {
    it("deve limpar pendingQuestions ao enviar", async () => {
      const { set, get } = makeSetGet({
        pendingQuestions: [{ id: "q1" }],
        questionSessionIds: ["s1"],
        questionsMap: { s1: [{ id: "q1" }] },
      });
      const send = createSendMessage(set, get);

      await send("test");

      expect(get().pendingQuestions).toEqual([]);
      expect(get().questionSessionIds).toEqual([]);
      expect(get().questionsMap.s1).toEqual([]);
    });
  });

  describe("modo silent (retry)", () => {
    it("não deve criar mensagem do usuário quando silent=true", async () => {
      const { set, get } = makeSetGet();
      const send = createSendMessage(set, get);

      await send("continua de onde parou", undefined, { silent: true });

      // Não deve ter mensagem do usuário
      const userMsgs = get().messages.filter((m: any) => m.role === "user");
      expect(userMsgs).toHaveLength(0);
    });

    it("deve incrementar pendingCount no modo silent", async () => {
      const { set, get } = makeSetGet();
      const send = createSendMessage(set, get);

      await send("continua", undefined, { silent: true });

      expect(get().pendingCount).toBe(1);
    });

    it("não deve tocar som de envio no modo silent", async () => {
      const { set, get } = makeSetGet();
      const send = createSendMessage(set, get);

      await send("continua", undefined, { silent: true });

      expect(playSound).not.toHaveBeenCalledWith("send");
    });
  });

  describe("retryInfo state", () => {
    it("deve manter retryInfo como null inicialmente", async () => {
      const { set, get } = makeSetGet();
      const send = createSendMessage(set, get);

      await send("hello");

      // retryInfo deve permanecer null (nenhum onRetrying chamado)
      expect(get().retryInfo).toBeNull();
    });
  });

  describe("classifyAuthError (via onError path)", () => {
    // classifyAuthError é chamado internamente pelo onError — testamos
    // indiretamente verificando como createSendMessage preenche os mocks.
    // Os mocks capturam o que sendMessage recebe nos callbacks.

    it("deve enfileirar mesmo no modo silent quando sessão está busy", async () => {
      const { set, get } = makeSetGet({ isStreaming: true });
      const send = createSendMessage(set, get);

      // silent NÃO bypassa o guard de fila
      await send("retry msg", undefined, { silent: true });

      expect(get().enqueueMessage).toHaveBeenCalledWith("retry msg", undefined);
    });

    it("silent=true + _fromQueue=true deve enviar sem enfileirar", async () => {
      const { set, get } = makeSetGet({ isStreaming: true });
      const send = createSendMessage(set, get);

      await send("retry msg", undefined, { silent: true, _fromQueue: true });

      expect(get().enqueueMessage).not.toHaveBeenCalled();
      expect(get().pendingCount).toBe(1);
    });
  });

  describe("batching de deltas via rAF", () => {
    it("deve acumular múltiplos onTextDelta e flush em um único set() no rAF", async () => {
      let capturedCallbacks: any;
      mockSendMessage.mockImplementation((_sid: string, _msg: any, _sys: any, callbacks: any) => {
        capturedCallbacks = callbacks;
        return Promise.resolve();
      });

      const { set, get } = makeSetGet();
      let setCallCount = 0;
      const trackingSet = (partial: any) => {
        setCallCount++;
        set(partial);
      };
      const send = createSendMessage(trackingSet as any, get);

      await send("test");
      expect(capturedCallbacks).toBeDefined();

      // Resetar contagem após setup
      setCallCount = 0;

      // 5 tokens SSE rápidos — nenhum set() imediato
      capturedCallbacks.onTextDelta("msg-1", "Olá");
      capturedCallbacks.onTextDelta("msg-1", " mun");
      capturedCallbacks.onTextDelta("msg-1", "do");
      capturedCallbacks.onTextDelta("msg-1", "! Co");
      capturedCallbacks.onTextDelta("msg-1", "mo ");

      expect(setCallCount).toBe(0);

      // Flush rAF — deve resultar em apenas 1 set() com o texto acumulado inteiro
      flushRAF();

      expect(setCallCount).toBe(1);
      expect(get().streamingMessage?.content).toBe("Olá mundo! Como ");
    });

    it("deve acumular onThinkingDelta junto com onTextDelta no mesmo flush", async () => {
      let capturedCallbacks: any;
      mockSendMessage.mockImplementation((_sid: string, _msg: any, _sys: any, callbacks: any) => {
        capturedCallbacks = callbacks;
        return Promise.resolve();
      });

      const { set, get } = makeSetGet();
      const send = createSendMessage(set, get);

      await send("test");

      capturedCallbacks.onTextDelta("msg-1", "Hello ");
      capturedCallbacks.onThinkingDelta("msg-1", "Thinking...");
      capturedCallbacks.onTextDelta("msg-1", "World");

      flushRAF();

      expect(get().streamingMessage?.content).toBe("Hello World");
      expect(get().streamingMessage?.thinkingContent).toBe("Thinking...");
    });

    it("deve fazer flush dos buffers antes do onTextDone", async () => {
      let capturedCallbacks: any;
      mockSendMessage.mockImplementation((_sid: string, _msg: any, _sys: any, callbacks: any) => {
        capturedCallbacks = callbacks;
        return Promise.resolve();
      });

      const { set, get } = makeSetGet();
      const send = createSendMessage(set, get);

      await send("test");

      capturedCallbacks.onTextDelta("msg-1", "Hello ");
      capturedCallbacks.onTextDelta("msg-1", "World");

      // onTextDone deve limpar buffers e commitar
      capturedCallbacks.onTextDone("msg-1", "Hello World");

      expect(get().streamingMessage).toBeNull();
    });

    // Regression: deltas que chegam no mesmo frame que o onTextDone
    // não podem ser descartados — antes do fix, clearBuffers() jogava o
    // buffer fora SEM flushar. Se o fullText do servidor estivesse
    // incompleto (ou vazio), o frontend silenciosamente perdia o início
    // da resposta e mostrava só o sufixo.
    it("não perde deltas pendentes quando onTextDone chega antes do rAF", async () => {
      let capturedCallbacks: any;
      mockSendMessage.mockImplementation((_sid: string, _msg: any, _sys: any, callbacks: any) => {
        capturedCallbacks = callbacks;
        return Promise.resolve();
      });

      const { set, get } = makeSetGet();
      const send = createSendMessage(set, get);

      await send("test");

      // Deltas chegam mas NÃO chamamos flushRAF — buffer fica pendente.
      capturedCallbacks.onTextDelta("msg-1", "Reco");
      capturedCallbacks.onTextDelta("msg-1", "mendat");
      capturedCallbacks.onTextDelta("msg-1", "ório");

      // Servidor manda onTextDone com fullText vazio (degraded path).
      // Antes do fix, clearBuffers() apagava "Recomendatório" sem nunca
      // tê-lo flushed para messages[].
      capturedCallbacks.onTextDone("msg-1", "");

      const msg = get().messages.find((m: any) => m.id === "msg-1");
      expect(msg).toBeDefined();
      // Conteúdo flushed do buffer deve ter sobrevivido (via sm.content fallback).
      expect(msg!.content).toBe("Recomendatório");
    });

    // Sanity: quando o servidor manda fullText certo, o resultado é o fullText.
    it("usa fullText do servidor quando disponível, mesmo com buffer pendente", async () => {
      let capturedCallbacks: any;
      mockSendMessage.mockImplementation((_sid: string, _msg: any, _sys: any, callbacks: any) => {
        capturedCallbacks = callbacks;
        return Promise.resolve();
      });

      const { set, get } = makeSetGet();
      const send = createSendMessage(set, get);

      await send("test");

      capturedCallbacks.onTextDelta("msg-1", "Reco");
      capturedCallbacks.onTextDelta("msg-1", "mendatório");
      capturedCallbacks.onTextDone("msg-1", "Recomendatório completo");

      const msg = get().messages.find((m: any) => m.id === "msg-1");
      expect(msg!.content).toBe("Recomendatório completo");
    });

    it("deve limpar buffers no onError", async () => {
      let capturedCallbacks: any;
      mockSendMessage.mockImplementation((_sid: string, _msg: any, _sys: any, callbacks: any) => {
        capturedCallbacks = callbacks;
        return Promise.resolve();
      });

      const { set, get } = makeSetGet();
      const send = createSendMessage(set, get);

      await send("test");

      capturedCallbacks.onTextDelta("msg-1", "partial ");
      capturedCallbacks.onError("msg-1", "Connection failed");

      expect(get().streamingMessage).toBeNull();
      expect(get().isStreaming).toBe(false);
    });

    it("deve limpar buffers no onStatusChange idle", async () => {
      let capturedCallbacks: any;
      mockSendMessage.mockImplementation((_sid: string, _msg: any, _sys: any, callbacks: any) => {
        capturedCallbacks = callbacks;
        return Promise.resolve();
      });

      const { set, get } = makeSetGet();
      const send = createSendMessage(set, get);

      await send("test");

      capturedCallbacks.onTextDelta("msg-1", "partial");
      capturedCallbacks.onStatusChange("s1", "idle");

      expect(get().isStreaming).toBe(false);
    });
  });
});

// ── Testes unitários de classifyAuthError ────────────────────────────────

describe("classifyAuthError", () => {
  it("deve identificar not_configured via errorCategory", () => {
    const result = classifyAuthError("algum erro", "not_configured");
    expect(result.isNotConfigured).toBe(true);
    expect(result.isAuth).toBe(true);
  });

  it("deve identificar not_configured via texto 'not configured'", () => {
    const result = classifyAuthError("provider not configured");
    expect(result.isNotConfigured).toBe(true);
    expect(result.isAuth).toBe(true);
  });

  it("deve identificar auth via errorCategory", () => {
    const result = classifyAuthError("token expired", "auth");
    expect(result.isAuth).toBe(true);
    expect(result.isNotConfigured).toBe(false);
  });

  it("deve identificar auth via texto '401'", () => {
    const result = classifyAuthError("API returned 401 Unauthorized");
    expect(result.isAuth).toBe(true);
    expect(result.isNotConfigured).toBe(false);
  });

  it("deve identificar auth via texto 'unauthorized'", () => {
    const result = classifyAuthError("Unauthorized access");
    expect(result.isAuth).toBe(true);
  });

  it("deve identificar auth via texto 'invalid token'", () => {
    const result = classifyAuthError("Error: invalid token provided");
    expect(result.isAuth).toBe(true);
  });

  it("deve identificar auth via texto 'token' + 'expir'", () => {
    const result = classifyAuthError("Token expired. Please renew.");
    expect(result.isAuth).toBe(true);
  });

  it("não deve classificar como auth um erro genérico de servidor", () => {
    const result = classifyAuthError("Internal Server Error", "server_error");
    expect(result.isAuth).toBe(false);
    expect(result.isNotConfigured).toBe(false);
  });

  it("não deve classificar como auth um erro de rate limit", () => {
    const result = classifyAuthError("Too Many Requests", "rate_limit");
    expect(result.isAuth).toBe(false);
    expect(result.isNotConfigured).toBe(false);
  });

  it("não deve classificar como auth quando 'token' sem 'expir'", () => {
    const result = classifyAuthError("token count exceeded limit");
    expect(result.isAuth).toBe(false);
    expect(result.isNotConfigured).toBe(false);
  });
});

// ── Testes dos callbacks via mock ────────────────────────────────────────

describe("createSendMessage — callbacks", () => {
  beforeEach(() => {
    mockSendMessage.mockResolvedValue(undefined);
  });

  describe("onRetrying callback", () => {
    it("deve setar retryInfo no state quando onRetrying é chamado", async () => {
      setupCallbackMock("onRetrying", 2, 4, "server_error");
      const { set, get } = makeSetGet();
      const send = createSendMessage(set, get);

      await send("test");

      expect(get().retryInfo).toEqual({ attempt: 2, maxAttempts: 4, reason: "server_error" });
    });
  });

  describe("onError callback", () => {
    it("deve setar errorDetail para erros non-auth", async () => {
      const { set, get } = makeSetGet();
      const getRef = { current: get };
      setupCallbackMockWithStateRead(
        getRef,
        "onError",
        (id) => [id, "Internal Server Error", "server_error"],
      );
      const send = createSendMessage(set, get);

      await send("test");

      const assistantMsg = get().messages.find((m: any) => m.role === "assistant");
      expect(assistantMsg?.errorDetail).toBe("Internal Server Error");
      expect(assistantMsg?.errorCategory).toBe("server_error");
      expect(assistantMsg?.isStreaming).toBe(false);
    });

    it("deve colocar erro inline no content para erros de auth", async () => {
      const { set, get } = makeSetGet();
      const getRef = { current: get };
      setupCallbackMockWithStateRead(
        getRef,
        "onError",
        (id) => [id, "Unauthorized", "auth"],
      );
      const send = createSendMessage(set, get);

      await send("test");

      const assistantMsg = get().messages.find((m: any) => m.role === "assistant");
      expect(assistantMsg?.content).toContain("Erro:");
      expect(assistantMsg?.errorDetail).toBeUndefined();
      expect(assistantMsg?.errorCategory).toBe("auth");
    });

    it("deve setar errorCategory=not_configured para erros not_configured", async () => {
      const { set, get } = makeSetGet();
      const getRef = { current: get };
      setupCallbackMockWithStateRead(
        getRef,
        "onError",
        (id) => [id, "provider not configured", "not_configured"],
      );
      const send = createSendMessage(set, get);

      await send("test");

      const assistantMsg = get().messages.find((m: any) => m.role === "assistant");
      expect(assistantMsg?.errorCategory).toBe("not_configured");
      expect(assistantMsg?.errorDetail).toBeUndefined();
    });

    it("deve limpar retryInfo quando onError é chamado", async () => {
      const { set, get } = makeSetGet({
        retryInfo: { attempt: 3, maxAttempts: 4, reason: "server_error" },
      });
      const getRef = { current: get };
      setupCallbackMockWithStateRead(
        getRef,
        "onError",
        (id) => [id, "fail", "server_error"],
      );
      const send = createSendMessage(set, get);

      await send("test");

      expect(get().retryInfo).toBeNull();
    });

    it("deve adicionar sessionId a errorSessionIds", async () => {
      const { set, get } = makeSetGet({
        errorSessionIds: [],
      });
      const getRef = { current: get };
      setupCallbackMockWithStateRead(
        getRef,
        "onError",
        (id) => [id, "fail", "server_error"],
      );
      const send = createSendMessage(set, get);

      await send("test");

      expect(get().errorSessionIds).toContain("s1");
    });
  });

  describe("onStatusChange callback", () => {
    it("deve limpar retryInfo quando status='busy'", async () => {
      setupCallbackMock("onStatusChange", "s1", "busy");
      const { set, get } = makeSetGet({
        retryInfo: { attempt: 2, maxAttempts: 4, reason: "server_error" },
      });
      const send = createSendMessage(set, get);

      await send("test");

      expect(get().retryInfo).toBeNull();
    });

    it("deve finalizar streaming e limpar state quando status='idle'", async () => {
      setupCallbackMock("onStatusChange", "s1", "idle");
      const { set, get } = makeSetGet();
      const send = createSendMessage(set, get);

      await send("test");
      // Aguardar microtasks pendentes (loadMessages().finally() dentro do callback idle)
      await new Promise((r) => setTimeout(r, 0));

      expect(get().isStreaming).toBe(false);
      expect(get().streamingMessage).toBeNull();
      expect(get().retryInfo).toBeNull();
    });
  });

  describe("catch block — Camada 3: processNextInQueue on exception", () => {
    it("deve chamar processNextInQueue quando bridge.sendMessage lança exceção", async () => {
      mockSendMessage.mockRejectedValue(new Error("fetch failed"));
      const { set, get } = makeSetGet();
      const send = createSendMessage(set, get);

      await send("test");

      expect(get().processNextInQueue).toHaveBeenCalledWith("s1");
    });

    it("deve limpar state de streaming no catch (isStreaming, streamingMessage, pendingCount)", async () => {
      mockSendMessage.mockRejectedValue(new Error("ECONNREFUSED"));
      const { set, get } = makeSetGet();
      const send = createSendMessage(set, get);

      await send("test");

      expect(get().isStreaming).toBe(false);
      expect(get().streamingMessage).toBeNull();
      // pendingCount era 1 (incrementado antes do await), agora deve voltar a 0
      expect(get().pendingCount).toBe(0);
      expect(get().retryInfo).toBeNull();
    });

    it("deve remover placeholder de streaming das messages", async () => {
      mockSendMessage.mockRejectedValue(new Error("network error"));
      const { set, get } = makeSetGet();
      const send = createSendMessage(set, get);

      await send("test");

      const streamingMsgs = get().messages.filter((m: any) => m.isStreaming);
      expect(streamingMsgs).toHaveLength(0);
    });

    it("deve adicionar mensagem de erro amigável para erro de rede (fetch)", async () => {
      mockSendMessage.mockRejectedValue(new Error("fetch failed"));
      const { set, get } = makeSetGet();
      const send = createSendMessage(set, get);

      await send("test");

      const errorMsg = get().messages.find((m: any) => m.id.startsWith("error-"));
      expect(errorMsg).toBeDefined();
      expect(errorMsg!.content).toContain("conectar ao servidor");
    });

    it("deve adicionar mensagem de erro amigável para ECONNREFUSED", async () => {
      mockSendMessage.mockRejectedValue(new Error("ECONNREFUSED"));
      const { set, get } = makeSetGet();
      const send = createSendMessage(set, get);

      await send("test");

      const errorMsg = get().messages.find((m: any) => m.id.startsWith("error-"));
      expect(errorMsg!.content).toContain("conectar ao servidor");
    });

    it("deve adicionar mensagem de erro amigável para erro de sessão", async () => {
      mockSendMessage.mockRejectedValue(new Error("session not found"));
      const { set, get } = makeSetGet();
      const send = createSendMessage(set, get);

      await send("test");

      const errorMsg = get().messages.find((m: any) => m.id.startsWith("error-"));
      expect(errorMsg!.content).toContain("Erro na sessão");
    });

    it("deve adicionar mensagem de erro genérica para erros desconhecidos", async () => {
      mockSendMessage.mockRejectedValue(new Error("something unexpected"));
      const { set, get } = makeSetGet();
      const send = createSendMessage(set, get);

      await send("test");

      const errorMsg = get().messages.find((m: any) => m.id.startsWith("error-"));
      expect(errorMsg!.content).toContain("Erro ao processar sua mensagem");
    });

    it("deve tratar erro non-Error (string throw) graciosamente", async () => {
      mockSendMessage.mockRejectedValue("raw string error");
      const { set, get } = makeSetGet();
      const send = createSendMessage(set, get);

      await send("test");

      // Deve usar "Erro desconhecido" como fallback
      const errorMsg = get().messages.find((m: any) => m.id.startsWith("error-"));
      expect(errorMsg!.content).toContain("Erro desconhecido");
      // Mesmo assim deve drenar a fila
      expect(get().processNextInQueue).toHaveBeenCalledWith("s1");
    });

    it("não deve chamar processNextInQueue se activeSessionId for null no catch", async () => {
      // createSession fails → sendMessage never called → catch runs with activeSessionId still null
      mockCreateSession.mockRejectedValueOnce(new Error("cannot create session"));
      const { set, get } = makeSetGet({ activeSessionId: null });
      const send = createSendMessage(set, get);

      await send("test");

      expect(get().processNextInQueue).not.toHaveBeenCalled();
    });
  });
});

// ── Testes unitários de upsertStep ──────────────────────────────────────

describe("upsertStep", () => {
  const makeStep = (overrides?: Partial<ToolStep>): ToolStep => ({
    id: "step-1",
    toolName: "bash",
    status: "running",
    startedAt: new Date().toISOString(),
    ...overrides,
  });

  it("deve adicionar step quando array está vazio", () => {
    const step = makeStep();
    const result = upsertStep([], step);
    expect(result).toEqual([step]);
    expect(result).toHaveLength(1);
  });

  it("deve adicionar step quando ID não existe no array", () => {
    const existing = makeStep({ id: "step-1" });
    const newStep = makeStep({ id: "step-2", toolName: "read" });
    const result = upsertStep([existing], newStep);
    expect(result).toHaveLength(2);
    expect(result[0]).toBe(existing);
    expect(result[1]).toBe(newStep);
  });

  it("deve substituir step quando ID já existe", () => {
    const existing = makeStep({ id: "step-1", status: "running" });
    const updated = makeStep({ id: "step-1", status: "completed", result: "ok" });
    const result = upsertStep([existing], updated);
    expect(result).toHaveLength(1);
    // upsertStep faz merge (preserva campos client-only como childSessionId),
    // então o objeto retornado é novo — usar toEqual ao invés de toBe
    expect(result[0]).toEqual(updated);
    expect(result[0].status).toBe("completed");
  });

  it("deve manter outros steps intactos ao substituir", () => {
    const first = makeStep({ id: "step-1" });
    const second = makeStep({ id: "step-2", toolName: "read" });
    const third = makeStep({ id: "step-3", toolName: "write" });
    const updatedSecond = makeStep({ id: "step-2", toolName: "read", status: "completed" });

    const result = upsertStep([first, second, third], updatedSecond);
    expect(result).toHaveLength(3);
    expect(result[0]).toBe(first);       // não alterado, mesma referência
    expect(result[1]).toEqual(updatedSecond); // merged, novo objeto
    expect(result[2]).toBe(third);        // não alterado, mesma referência
  });

  it("não deve mutar o array original", () => {
    const existing = makeStep({ id: "step-1" });
    const original = [existing];
    const newStep = makeStep({ id: "step-2" });

    const result = upsertStep(original, newStep);
    expect(result).not.toBe(original);
    expect(original).toHaveLength(1);
  });

  it("não deve mutar o array original ao substituir", () => {
    const existing = makeStep({ id: "step-1", status: "running" });
    const original = [existing];
    const updated = makeStep({ id: "step-1", status: "completed" });

    const result = upsertStep(original, updated);
    expect(result).not.toBe(original);
    expect(original[0].status).toBe("running");
  });

  it("deve preservar childSessionId quando incoming step não tem", () => {
    const existing = makeStep({
      id: "step-1",
      status: "running",
      childSessionId: "child-session-abc",
    });
    const updated = makeStep({
      id: "step-1",
      status: "completed",
      result: "done",
    });
    const result = upsertStep([existing], updated);
    expect(result).toHaveLength(1);
    expect(result[0].status).toBe("completed");
    expect(result[0].childSessionId).toBe("child-session-abc");
  });

  it("deve permitir override de childSessionId quando incoming step traz novo valor", () => {
    const existing = makeStep({
      id: "step-1",
      childSessionId: "old-child",
    });
    const updated = makeStep({
      id: "step-1",
      childSessionId: "new-child",
    });
    const result = upsertStep([existing], updated);
    expect(result[0].childSessionId).toBe("new-child");
  });

  it("deve preservar childSessionId de outros steps intactos ao atualizar um", () => {
    const step1 = makeStep({ id: "step-1", childSessionId: "child-1" });
    const step2 = makeStep({ id: "step-2", childSessionId: "child-2" });
    const step3 = makeStep({ id: "step-3" });

    const updated = makeStep({ id: "step-2", status: "completed" });
    const result = upsertStep([step1, step2, step3], updated);

    expect(result).toHaveLength(3);
    expect(result[0]).toBe(step1);
    expect(result[1].status).toBe("completed");
    expect(result[1].childSessionId).toBe("child-2");
    expect(result[2]).toBe(step3);
  });
});

// ── Testes unitários de commitAndStartNew ────────────────────────────────

describe("commitAndStartNew", () => {
  const baseState = (overrides?: Record<string, any>): any => ({
    messages: [] as ChatMessage[],
    streamingMessage: null,
    isStreaming: false,
    ...overrides,
  });

  describe("quando streamingMessage é null", () => {
    it("deve criar nova mensagem e streamingMessage", () => {
      const state = baseState();
      const result = commitAndStartNew(state, "placeholder-1", "msg-new", {});

      expect(result.isStreaming).toBe(true);
      expect(result.messages).toHaveLength(1);
      expect(result.messages![0].id).toBe("msg-new");
      expect(result.messages![0].role).toBe("assistant");
      expect(result.messages![0].isStreaming).toBe(true);
      expect(result.streamingMessage).toEqual({
        id: "msg-new",
        content: "",
        thinkingContent: "",
        toolSteps: [],
      });
    });

    it("deve incluir thinkingContent no newMsg quando fornecido", () => {
      const state = baseState();
      const result = commitAndStartNew(state, "ph-1", "msg-new", {
        thinkingContent: "Let me think...",
      });

      expect(result.messages![0].thinkingContent).toBe("Let me think...");
      expect(result.streamingMessage!.thinkingContent).toBe("Let me think...");
    });

    it("deve usar initial.content e initial.toolSteps", () => {
      const step: ToolStep = {
        id: "ts-1",
        toolName: "bash",
        status: "running",
        startedAt: new Date().toISOString(),
      };
      const state = baseState();
      const result = commitAndStartNew(state, "ph-1", "msg-new", {
        content: "started",
        toolSteps: [step],
      });

      expect(result.streamingMessage!.content).toBe("started");
      expect(result.streamingMessage!.toolSteps).toEqual([step]);
    });

    it("deve preservar mensagens existentes", () => {
      const existingMsg: ChatMessage = {
        id: "user-1",
        role: "user",
        content: "hello",
        timestamp: new Date().toISOString(),
      };
      const state = baseState({ messages: [existingMsg] });
      const result = commitAndStartNew(state, "ph-1", "msg-new", {});

      expect(result.messages).toHaveLength(2);
      expect(result.messages![0]).toBe(existingMsg);
    });
  });

  describe("quando streamingMessage existe", () => {
    it("deve commitar streaming atual e criar nova mensagem", () => {
      const assistantMsg: ChatMessage = {
        id: "placeholder-1",
        role: "assistant",
        content: "",
        timestamp: new Date().toISOString(),
        isStreaming: true,
      };
      const state = baseState({
        messages: [assistantMsg],
        streamingMessage: {
          id: "placeholder-1",
          content: "partial content",
          thinkingContent: "thinking...",
          toolSteps: [],
        },
      });

      const result = commitAndStartNew(state, "placeholder-1", "msg-2", {});

      // Mensagem commitada + nova mensagem
      expect(result.messages).toHaveLength(2);
      // Primeira mensagem deve estar commitada (isStreaming: false)
      expect(result.messages![0].isStreaming).toBe(false);
      expect(result.messages![0].content).toBe("partial content");
      expect(result.messages![0].thinkingContent).toBe("thinking...");
      // Nova mensagem
      expect(result.messages![1].id).toBe("msg-2");
      expect(result.messages![1].isStreaming).toBe(true);
      expect(result.streamingMessage!.id).toBe("msg-2");
    });

    it("deve atualizar id no commit quando sm.id difere do placeholder", () => {
      const assistantMsg: ChatMessage = {
        id: "real-msg-1",
        role: "assistant",
        content: "",
        timestamp: new Date().toISOString(),
        isStreaming: true,
      };
      const state = baseState({
        messages: [assistantMsg],
        streamingMessage: {
          id: "real-msg-1",
          content: "content",
          thinkingContent: "",
          toolSteps: [],
        },
      });

      const result = commitAndStartNew(state, "placeholder-1", "msg-2", {});
      // sm.id !== assistantPlaceholderId → usa sm.id
      expect(result.messages![0].id).toBe("real-msg-1");
    });

    it("deve manter id original quando sm.id === placeholder", () => {
      const assistantMsg: ChatMessage = {
        id: "placeholder-1",
        role: "assistant",
        content: "",
        timestamp: new Date().toISOString(),
        isStreaming: true,
      };
      const state = baseState({
        messages: [assistantMsg],
        streamingMessage: {
          id: "placeholder-1",
          content: "content",
          thinkingContent: "",
          toolSteps: [],
        },
      });

      const result = commitAndStartNew(state, "placeholder-1", "msg-2", {});
      // sm.id === assistantPlaceholderId → mantém m.id
      expect(result.messages![0].id).toBe("placeholder-1");
    });

    it("deve preservar toolSteps do sm quando existem", () => {
      const step: ToolStep = {
        id: "ts-1",
        toolName: "bash",
        status: "completed",
        startedAt: new Date().toISOString(),
      };
      const assistantMsg: ChatMessage = {
        id: "placeholder-1",
        role: "assistant",
        content: "",
        timestamp: new Date().toISOString(),
        isStreaming: true,
        toolSteps: [],
      };
      const state = baseState({
        messages: [assistantMsg],
        streamingMessage: {
          id: "placeholder-1",
          content: "done",
          thinkingContent: "",
          toolSteps: [step],
        },
      });

      const result = commitAndStartNew(state, "placeholder-1", "msg-2", {});
      expect(result.messages![0].toolSteps).toEqual([step]);
    });

    it("deve usar m.toolSteps quando sm.toolSteps está vazio", () => {
      const msgStep: ToolStep = {
        id: "ts-msg",
        toolName: "read",
        status: "completed",
        startedAt: new Date().toISOString(),
      };
      const assistantMsg: ChatMessage = {
        id: "placeholder-1",
        role: "assistant",
        content: "",
        timestamp: new Date().toISOString(),
        isStreaming: true,
        toolSteps: [msgStep],
      };
      const state = baseState({
        messages: [assistantMsg],
        streamingMessage: {
          id: "placeholder-1",
          content: "content",
          thinkingContent: "",
          toolSteps: [],
        },
      });

      const result = commitAndStartNew(state, "placeholder-1", "msg-2", {});
      expect(result.messages![0].toolSteps).toEqual([msgStep]);
    });

    it("deve incluir initial values no novo streamingMessage", () => {
      const step: ToolStep = {
        id: "ts-new",
        toolName: "bash",
        status: "running",
        startedAt: new Date().toISOString(),
      };
      const assistantMsg: ChatMessage = {
        id: "placeholder-1",
        role: "assistant",
        content: "",
        timestamp: new Date().toISOString(),
        isStreaming: true,
      };
      const state = baseState({
        messages: [assistantMsg],
        streamingMessage: {
          id: "placeholder-1",
          content: "",
          thinkingContent: "",
          toolSteps: [],
        },
      });

      const result = commitAndStartNew(state, "placeholder-1", "msg-2", {
        content: "new start",
        thinkingContent: "new thinking",
        toolSteps: [step],
      });

      expect(result.streamingMessage).toEqual({
        id: "msg-2",
        content: "new start",
        thinkingContent: "new thinking",
        toolSteps: [step],
      });
    });
  });
});

// ── Testes de callbacks: onToolStart, onToolUpdate ──────────────────────

describe("createSendMessage — onToolStart / onToolUpdate callbacks", () => {
  beforeEach(() => {
    mockSendMessage.mockResolvedValue(undefined);
  });

  const makeToolStep = (overrides?: Partial<ToolStep>): ToolStep => ({
    id: "tool-1",
    toolName: "bash",
    status: "running",
    startedAt: new Date().toISOString(),
    ...overrides,
  });

  it("onToolStart deve adicionar step ao streamingMessage existente", async () => {
    const step = makeToolStep();
    let capturedCallbacks: any;
    mockSendMessage.mockImplementation((_sid: string, _msg: any, _sys: any, callbacks: any) => {
      capturedCallbacks = callbacks;
      return Promise.resolve();
    });

    const { set, get } = makeSetGet();
    const send = createSendMessage(set, get);
    await send("test");

    capturedCallbacks.onToolStart("msg-1", step);

    const sm = get().streamingMessage;
    expect(sm).not.toBeNull();
    expect(sm!.toolSteps).toHaveLength(1);
    expect(sm!.toolSteps[0]).toBe(step);
    expect(sm!.id).toBe("msg-1");
  });

  it("onToolStart deve substituir step existente (upsert)", async () => {
    const step1 = makeToolStep({ id: "tool-1", status: "running" });
    const step1Updated = makeToolStep({ id: "tool-1", status: "completed", result: "ok" });
    let capturedCallbacks: any;
    mockSendMessage.mockImplementation((_sid: string, _msg: any, _sys: any, callbacks: any) => {
      capturedCallbacks = callbacks;
      return Promise.resolve();
    });

    const { set, get } = makeSetGet();
    const send = createSendMessage(set, get);
    await send("test");

    capturedCallbacks.onToolStart("msg-1", step1);
    capturedCallbacks.onToolStart("msg-1", step1Updated);

    const sm = get().streamingMessage;
    expect(sm!.toolSteps).toHaveLength(1);
    expect(sm!.toolSteps[0].status).toBe("completed");
  });

  it("onToolStart com novo messageId deve commitar e criar novo streaming", async () => {
    let capturedCallbacks: any;
    mockSendMessage.mockImplementation((_sid: string, _msg: any, _sys: any, callbacks: any) => {
      capturedCallbacks = callbacks;
      return Promise.resolve();
    });

    const { set, get } = makeSetGet();
    const send = createSendMessage(set, get);
    await send("test");

    // Simular texto primeiro
    capturedCallbacks.onTextDelta("msg-1", "Hello");
    flushRAF();

    // onToolStart com novo messageId → deve commitar msg-1 e criar msg-2
    const step = makeToolStep();
    capturedCallbacks.onToolStart("msg-2", step);

    // Deve ter 3 mensagens: user + committed msg-1 + nova msg-2
    const msgs = get().messages;
    expect(msgs.length).toBeGreaterThanOrEqual(3);
    const sm = get().streamingMessage;
    expect(sm!.id).toBe("msg-2");
    expect(sm!.toolSteps).toEqual([step]);
  });

  it("onToolUpdate deve adicionar step ao streamingMessage existente", async () => {
    const step = makeToolStep({ id: "tool-1", status: "running" });
    const stepUpdated = makeToolStep({ id: "tool-1", status: "completed", result: "done" });
    let capturedCallbacks: any;
    mockSendMessage.mockImplementation((_sid: string, _msg: any, _sys: any, callbacks: any) => {
      capturedCallbacks = callbacks;
      return Promise.resolve();
    });

    const { set, get } = makeSetGet();
    const send = createSendMessage(set, get);
    await send("test");

    capturedCallbacks.onToolStart("msg-1", step);
    capturedCallbacks.onToolUpdate("msg-1", stepUpdated);

    const sm = get().streamingMessage;
    expect(sm!.toolSteps).toHaveLength(1);
    expect(sm!.toolSteps[0].status).toBe("completed");
    expect(sm!.toolSteps[0].result).toBe("done");
  });

  it("onToolUpdate com novo messageId deve commitar e criar novo streaming", async () => {
    let capturedCallbacks: any;
    mockSendMessage.mockImplementation((_sid: string, _msg: any, _sys: any, callbacks: any) => {
      capturedCallbacks = callbacks;
      return Promise.resolve();
    });

    const { set, get } = makeSetGet();
    const send = createSendMessage(set, get);
    await send("test");

    capturedCallbacks.onTextDelta("msg-1", "Hello");
    flushRAF();

    const step = makeToolStep();
    capturedCallbacks.onToolUpdate("msg-2", step);

    const sm = get().streamingMessage;
    expect(sm!.id).toBe("msg-2");
    expect(sm!.toolSteps).toEqual([step]);
  });

  it("onToolStart deve ser no-op quando activeSessionId mudou", async () => {
    const step = makeToolStep();
    let capturedCallbacks: any;
    mockSendMessage.mockImplementation((_sid: string, _msg: any, _sys: any, callbacks: any) => {
      capturedCallbacks = callbacks;
      return Promise.resolve();
    });

    const { set, get } = makeSetGet();
    const send = createSendMessage(set, get);
    await send("test");

    // Simular troca de sessão
    set({ activeSessionId: "other-session" });

    capturedCallbacks.onToolStart("msg-1", step);

    // streamingMessage não deve ter sido alterado (onToolStart foi no-op)
    const sm = get().streamingMessage;
    expect(sm!.toolSteps).toEqual([]);
  });

  it("onToolUpdate deve ser no-op quando activeSessionId mudou", async () => {
    const step = makeToolStep();
    let capturedCallbacks: any;
    mockSendMessage.mockImplementation((_sid: string, _msg: any, _sys: any, callbacks: any) => {
      capturedCallbacks = callbacks;
      return Promise.resolve();
    });

    const { set, get } = makeSetGet();
    const send = createSendMessage(set, get);
    await send("test");

    set({ activeSessionId: "other-session" });

    capturedCallbacks.onToolUpdate("msg-1", step);

    const sm = get().streamingMessage;
    expect(sm!.toolSteps).toEqual([]);
  });
});

// ── Testes de onTextDone: desktop notifications + processAndStripActions ─

describe("createSendMessage — onTextDone advanced paths", () => {
  beforeEach(() => {
    mockSendMessage.mockResolvedValue(undefined);
  });

  it("deve enviar notificação desktop quando document.hidden e settings habilitadas", async () => {
    // Simular document.hidden
    vi.stubGlobal("document", { hidden: true });
    mockSettingsState.desktopNotifications = true;
    mockSettingsState.notifyOnComplete = true;

    let capturedCallbacks: any;
    mockSendMessage.mockImplementation((_sid: string, _msg: any, _sys: any, callbacks: any) => {
      capturedCallbacks = callbacks;
      return Promise.resolve();
    });

    const { set, get } = makeSetGet();
    const send = createSendMessage(set, get);
    await send("test");

    capturedCallbacks.onTextDone("msg-1", "This is the response text");

    expect(sendDesktopNotification).toHaveBeenCalledWith(
      "Shadow",
      "This is the response text",
    );

    vi.unstubAllGlobals();
    // Re-stub rAF/cAF after unstubAllGlobals
    vi.stubGlobal("requestAnimationFrame", (cb: () => void) => {
      rafCallbacks.push(cb);
      return rafIdCounter++;
    });
    vi.stubGlobal("cancelAnimationFrame", (_id: number) => {
      rafCallbacks = [];
    });
  });

  it("não deve enviar notificação quando document.hidden é false", async () => {
    vi.stubGlobal("document", { hidden: false });
    mockSettingsState.desktopNotifications = true;
    mockSettingsState.notifyOnComplete = true;

    let capturedCallbacks: any;
    mockSendMessage.mockImplementation((_sid: string, _msg: any, _sys: any, callbacks: any) => {
      capturedCallbacks = callbacks;
      return Promise.resolve();
    });

    const { set, get } = makeSetGet();
    const send = createSendMessage(set, get);
    await send("test");

    capturedCallbacks.onTextDone("msg-1", "Response");

    expect(sendDesktopNotification).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
    vi.stubGlobal("requestAnimationFrame", (cb: () => void) => {
      rafCallbacks.push(cb);
      return rafIdCounter++;
    });
    vi.stubGlobal("cancelAnimationFrame", (_id: number) => {
      rafCallbacks = [];
    });
  });

  it("não deve enviar notificação quando desktopNotifications desabilitado", async () => {
    vi.stubGlobal("document", { hidden: true });
    mockSettingsState.desktopNotifications = false;
    mockSettingsState.notifyOnComplete = true;

    let capturedCallbacks: any;
    mockSendMessage.mockImplementation((_sid: string, _msg: any, _sys: any, callbacks: any) => {
      capturedCallbacks = callbacks;
      return Promise.resolve();
    });

    const { set, get } = makeSetGet();
    const send = createSendMessage(set, get);
    await send("test");

    capturedCallbacks.onTextDone("msg-1", "Response");

    expect(sendDesktopNotification).not.toHaveBeenCalled();

    vi.unstubAllGlobals();
    vi.stubGlobal("requestAnimationFrame", (cb: () => void) => {
      rafCallbacks.push(cb);
      return rafIdCounter++;
    });
    vi.stubGlobal("cancelAnimationFrame", (_id: number) => {
      rafCallbacks = [];
    });
  });

  it("deve strip HTML comments da preview na notificação", async () => {
    vi.stubGlobal("document", { hidden: true });
    mockSettingsState.desktopNotifications = true;
    mockSettingsState.notifyOnComplete = true;

    let capturedCallbacks: any;
    mockSendMessage.mockImplementation((_sid: string, _msg: any, _sys: any, callbacks: any) => {
      capturedCallbacks = callbacks;
      return Promise.resolve();
    });

    const { set, get } = makeSetGet();
    const send = createSendMessage(set, get);
    await send("test");

    capturedCallbacks.onTextDone("msg-1", "Hello <!--shadow-action:test-->World");

    expect(sendDesktopNotification).toHaveBeenCalledWith(
      "Shadow",
      "Hello World",
    );

    vi.unstubAllGlobals();
    vi.stubGlobal("requestAnimationFrame", (cb: () => void) => {
      rafCallbacks.push(cb);
      return rafIdCounter++;
    });
    vi.stubGlobal("cancelAnimationFrame", (_id: number) => {
      rafCallbacks = [];
    });
  });

  it("deve chamar processAndStripActions quando texto contém ação embutida", async () => {
    let capturedCallbacks: any;
    mockSendMessage.mockImplementation((_sid: string, _msg: any, _sys: any, callbacks: any) => {
      capturedCallbacks = callbacks;
      return Promise.resolve();
    });

    const { set, get } = makeSetGet();
    const send = createSendMessage(set, get);
    await send("test");

    capturedCallbacks.onTextDone("msg-1", "Hello <!--shadow-action:doSomething-->World");

    // processAndStripActions é chamado async, verificar que foi chamado
    await new Promise((r) => setTimeout(r, 10));
    expect(processAndStripActions).toHaveBeenCalledWith("Hello <!--shadow-action:doSomething-->World");
  });

  it("deve atualizar mensagem quando processAndStripActions retorna texto diferente", async () => {
    (processAndStripActions as any).mockResolvedValueOnce("Hello World");
    let capturedCallbacks: any;
    mockSendMessage.mockImplementation((_sid: string, _msg: any, _sys: any, callbacks: any) => {
      capturedCallbacks = callbacks;
      return Promise.resolve();
    });

    const { set, get } = makeSetGet();
    const send = createSendMessage(set, get);
    await send("test");

    capturedCallbacks.onTextDone("msg-1", "Hello <!--shadow-action:doSomething-->World");

    // Esperar processamento assíncrono
    await new Promise((r) => setTimeout(r, 10));

    const msg = get().messages.find((m: any) => m.id === "msg-1");
    expect(msg?.content).toBe("Hello World");
  });

  it("deve ser no-op no onTextDone quando não há mensagem correspondente", async () => {
    let capturedCallbacks: any;
    mockSendMessage.mockImplementation((_sid: string, _msg: any, _sys: any, callbacks: any) => {
      capturedCallbacks = callbacks;
      return Promise.resolve();
    });

    const { set, get } = makeSetGet();
    const send = createSendMessage(set, get);
    await send("test");

    // Limpar mensagens para simular cenário de race condition
    set({ messages: [] });

    // Não deve crashar
    capturedCallbacks.onTextDone("non-existent-id", "Hello");

    // State deve permanecer estável (messages ainda vazio porque hasDirectMsg = false)
    expect(get().messages).toEqual([]);
  });
});

// ── Testes de onError: desktop notifications + playSound ─────────────────

describe("createSendMessage — onError notification paths", () => {
  beforeEach(() => {
    mockSendMessage.mockResolvedValue(undefined);
  });

  it("deve enviar notificação desktop de erro quando settings habilitadas", async () => {
    mockSettingsState.desktopNotifications = true;
    mockSettingsState.notifyOnError = true;

    const { set, get } = makeSetGet({ errorSessionIds: [] });
    const getRef = { current: get };
    setupCallbackMockWithStateRead(
      getRef,
      "onError",
      (id) => [id, "Something broke", "server_error"],
    );
    const send = createSendMessage(set, get);
    await send("test");

    expect(sendDesktopNotification).toHaveBeenCalledWith("Shadow — Erro", "Something broke");
  });

  it("deve tocar som de receive quando notifyOnError habilitado", async () => {
    mockSettingsState.notifyOnError = true;

    const { set, get } = makeSetGet({ errorSessionIds: [] });
    const getRef = { current: get };
    setupCallbackMockWithStateRead(
      getRef,
      "onError",
      (id) => [id, "Error occurred", "server_error"],
    );
    const send = createSendMessage(set, get);
    await send("test");

    expect(playSound).toHaveBeenCalledWith("receive");
  });

  it("não deve enviar notificação quando desktopNotifications desabilitado", async () => {
    mockSettingsState.desktopNotifications = false;
    mockSettingsState.notifyOnError = true;

    const { set, get } = makeSetGet({ errorSessionIds: [] });
    const getRef = { current: get };
    setupCallbackMockWithStateRead(
      getRef,
      "onError",
      (id) => [id, "Error occurred", "server_error"],
    );
    const send = createSendMessage(set, get);
    await send("test");

    expect(sendDesktopNotification).not.toHaveBeenCalled();
    // Mas o som ainda deve tocar (notifyOnError = true, independente de desktopNotifications)
    expect(playSound).toHaveBeenCalledWith("receive");
  });

  it("onError deve ser parcial no-op quando activeSessionId mudou (só errorSessionIds)", async () => {
    const { set, get } = makeSetGet({ errorSessionIds: [] });

    mockSendMessage.mockImplementation(
      async (_sid: string, _content: string, _sys: string | undefined, callbacks: any) => {
        // Simular troca de sessão antes do callback
        set({ activeSessionId: "other-session" });
        if (callbacks?.onError) {
          callbacks.onError("msg-1", "fail", "server_error");
        }
      },
    );

    const send = createSendMessage(set, get);
    await send("test");

    // errorSessionIds deve ser atualizado (acontece ANTES do early return)
    expect(get().errorSessionIds).toContain("s1");
    // Mas notificação desktop não deve ser enviada (early return após errorSessionIds)
    expect(sendDesktopNotification).not.toHaveBeenCalled();
  });
});

// ── Testes de onStatusChange idle: toolSteps finalization ────────────────

describe("createSendMessage — onStatusChange idle finalization", () => {
  beforeEach(() => {
    mockSendMessage.mockResolvedValue(undefined);
  });

  it("deve finalizar toolSteps running → completed no commit final (via streamingMessage)", async () => {
    let capturedCallbacks: any;
    mockSendMessage.mockImplementation((_sid: string, _msg: any, _sys: any, callbacks: any) => {
      capturedCallbacks = callbacks;
      return Promise.resolve();
    });

    const { set, get } = makeSetGet();
    const send = createSendMessage(set, get);
    await send("test");

    const runningStep: ToolStep = {
      id: "tool-1",
      toolName: "bash",
      status: "running",
      startedAt: new Date().toISOString(),
    };

    // Adicionar toolStep via onToolStart
    capturedCallbacks.onToolStart("msg-1", runningStep);

    // Verificar que está running
    expect(get().streamingMessage!.toolSteps[0].status).toBe("running");

    // idle → deve finalizar
    capturedCallbacks.onStatusChange("s1", "idle");

    const msgs = get().messages;
    const assistantMsg = msgs.find((m: any) => m.role === "assistant");
    expect(assistantMsg).toBeDefined();
    expect(assistantMsg!.isStreaming).toBe(false);
    expect(assistantMsg!.toolSteps).toBeDefined();
    expect(assistantMsg!.toolSteps![0].status).toBe("completed");
    expect(assistantMsg!.toolSteps![0].completedAt).toBeDefined();
  });

  it("deve finalizar toolSteps em mensagens com isStreaming=true sem streamingMessage match", async () => {
    let capturedCallbacks: any;
    mockSendMessage.mockImplementation((_sid: string, _msg: any, _sys: any, callbacks: any) => {
      capturedCallbacks = callbacks;
      return Promise.resolve();
    });

    const { set, get } = makeSetGet();
    const send = createSendMessage(set, get);
    await send("test");

    // Manipular state diretamente para simular um cenário de isStreaming message
    // que não matcha o streamingMessage (sm.id !== m.id)
    const runningStep: ToolStep = {
      id: "tool-1",
      toolName: "bash",
      status: "running",
      startedAt: new Date().toISOString(),
    };
    set((s: any) => ({
      messages: [
        ...s.messages.filter((m: any) => m.role === "user"),
        {
          id: "orphaned-msg",
          role: "assistant",
          content: "partial",
          timestamp: new Date().toISOString(),
          isStreaming: true,
          toolSteps: [runningStep],
        },
      ],
    }));

    capturedCallbacks.onStatusChange("s1", "idle");
    await new Promise((r) => setTimeout(r, 0));

    const msgs = get().messages;
    const orphanedMsg = msgs.find((m: any) => m.id === "orphaned-msg");
    expect(orphanedMsg).toBeDefined();
    expect(orphanedMsg!.isStreaming).toBe(false);
    expect(orphanedMsg!.toolSteps![0].status).toBe("completed");
  });

  it("não deve modificar steps que já estão completed", async () => {
    let capturedCallbacks: any;
    mockSendMessage.mockImplementation((_sid: string, _msg: any, _sys: any, callbacks: any) => {
      capturedCallbacks = callbacks;
      return Promise.resolve();
    });

    const { set, get } = makeSetGet();
    const send = createSendMessage(set, get);
    await send("test");

    const completedStep: ToolStep = {
      id: "tool-1",
      toolName: "bash",
      status: "completed",
      startedAt: new Date().toISOString(),
      completedAt: "2025-01-01T00:00:00.000Z",
    };

    capturedCallbacks.onToolStart("msg-1", completedStep);
    capturedCallbacks.onStatusChange("s1", "idle");

    const msgs = get().messages;
    const assistantMsg = msgs.find((m: any) => m.role === "assistant");
    // completedAt deve manter o original, não sobrescrever
    expect(assistantMsg!.toolSteps![0].completedAt).toBe("2025-01-01T00:00:00.000Z");
  });

  it("deve chamar loadMessages e processNextInQueue após idle", async () => {
    let capturedCallbacks: any;
    mockSendMessage.mockImplementation((_sid: string, _msg: any, _sys: any, callbacks: any) => {
      capturedCallbacks = callbacks;
      return Promise.resolve();
    });

    const { set, get } = makeSetGet();
    const send = createSendMessage(set, get);
    await send("test");

    capturedCallbacks.onStatusChange("s1", "idle");
    // Aguardar microtasks (loadMessages().finally())
    await new Promise((r) => setTimeout(r, 10));

    expect(get().loadMessages).toHaveBeenCalled();
    expect(get().processNextInQueue).toHaveBeenCalledWith("s1");
  });

  it("deve ser no-op para idle quando activeSessionId mudou", async () => {
    let capturedCallbacks: any;
    mockSendMessage.mockImplementation((_sid: string, _msg: any, _sys: any, callbacks: any) => {
      capturedCallbacks = callbacks;
      return Promise.resolve();
    });

    const { set, get } = makeSetGet();
    const send = createSendMessage(set, get);
    await send("test");

    // Simular troca de sessão
    set({ activeSessionId: "other-session" });

    capturedCallbacks.onStatusChange("s1", "idle");

    // playSound NÃO deve ser chamado (early return)
    expect(playSound).not.toHaveBeenCalledWith("receive");
  });
});

// ── Testes: delta flush com commitAndStartNew (novo messageId mid-stream) ─

describe("createSendMessage — delta flush triggering commitAndStartNew", () => {
  beforeEach(() => {
    mockSendMessage.mockResolvedValue(undefined);
  });

  it("deve commitar e criar novo streaming quando messageId muda durante flush", async () => {
    let capturedCallbacks: any;
    mockSendMessage.mockImplementation((_sid: string, _msg: any, _sys: any, callbacks: any) => {
      capturedCallbacks = callbacks;
      return Promise.resolve();
    });

    const { set, get } = makeSetGet();
    const send = createSendMessage(set, get);
    await send("test");

    // Texto com msg-1
    capturedCallbacks.onTextDelta("msg-1", "Hello");
    flushRAF();
    expect(get().streamingMessage!.id).toBe("msg-1");

    // Agora novo messageId antes do flush
    capturedCallbacks.onTextDelta("msg-2", " World");
    flushRAF();

    // Deve ter commitado msg-1 e criado msg-2
    expect(get().streamingMessage!.id).toBe("msg-2");
    expect(get().streamingMessage!.content).toBe(" World");
    // msg-1 deve estar nas messages[] como committed
    const committed = get().messages.find((m: any) => m.id === "msg-1");
    expect(committed).toBeDefined();
    expect(committed!.isStreaming).toBe(false);
  });
});

// ── Testes: pending queue migration on session creation (L230-235) ──────

describe("createSendMessage — pending queue migration", () => {
  beforeEach(() => {
    mockSendMessage.mockResolvedValue(undefined);
  });

  it.skip("deve migrar mensagens da fila __pending__ para sessão recém-criada", async () => {
    // NITRO-377: o mock de createSession não simula o fluxo completo de set({ activeSessionId })
    // que acontece dentro de createSendMessage. Precisa refatorar o mock pra simular
    // o estado intermediário. Skipping até resolver.
    const pendingItems = [
      { id: "q1", content: "queued-1", attachments: undefined },
      { id: "q2", content: "queued-2", attachments: undefined },
    ];

    // Explicitly ensure mocks for this test
    mockCreateSession.mockResolvedValue({ id: "new-sess", title: "Test", createdAt: new Date().toISOString() });
    mockSendMessage.mockResolvedValue(undefined);

    const { set, get } = makeSetGet({
      activeSessionId: null,
      messageQueues: { __pending__: pendingItems },
    });

    const send = createSendMessage(set, get);
    await send("first message");

    // Verificar que new-sess tem os items migrados
    const queues = get().messageQueues;
    expect(queues["new-sess"]).toEqual(pendingItems);
  });

  it("não deve migrar quando __pending__ está vazia", async () => {
    const { set, get } = makeSetGet({
      activeSessionId: null,
      messageQueues: { __pending__: [] },
    });
    const send = createSendMessage(set, get);

    await send("hello");

    // Não deve ter criado entrada para new-sess se __pending__ era vazia
    const queues = get().messageQueues;
    // A fila para new-sess pode ou não existir, mas não deve conter itens migrados
    expect(queues["new-sess"] ?? []).toEqual([]);
  });
});

// ── Testes: pending per-session blocklist migration on session creation ──────

describe("createSendMessage — pending blocklist migration", () => {
  it("deve migrar MCP blocklist de __pending__ para a sessão real", async () => {
    vi.mocked(getSessionDisabledMcpServers).mockReturnValue(["server-a"]);
    const { set, get } = makeSetGet({ activeSessionId: null });
    const send = createSendMessage(set, get);

    await send("hello");

    expect(setSessionDisabledMcpServers).toHaveBeenCalledWith("new-sess", ["server-a"]);
    expect(removeSessionDisabledMcpServers).toHaveBeenCalledWith("__pending__");
  });

  it("deve migrar skills blocklist de __pending__ para a sessão real", async () => {
    vi.mocked(getSessionDisabledSkills).mockReturnValue(["agent:skill-x"]);
    const { set, get } = makeSetGet({ activeSessionId: null });
    const send = createSendMessage(set, get);

    await send("hello");

    expect(setSessionDisabledSkills).toHaveBeenCalledWith("new-sess", ["agent:skill-x"]);
    expect(removeSessionDisabledSkills).toHaveBeenCalledWith("__pending__");
  });

  it("deve migrar thinking budget de __pending__ para a sessão real", async () => {
    vi.mocked(getSessionThinkingBudget).mockReturnValue("high");
    const { set, get } = makeSetGet({ activeSessionId: null });
    const send = createSendMessage(set, get);

    await send("hello");

    expect(setSessionThinkingBudget).toHaveBeenCalledWith("new-sess", "high");
    expect(removeSessionThinkingBudget).toHaveBeenCalledWith("__pending__");
  });

  it("não deve migrar blocklists vazias", async () => {
    vi.mocked(getSessionDisabledMcpServers).mockReturnValue([]);
    vi.mocked(getSessionDisabledSkills).mockReturnValue([]);
    vi.mocked(getSessionThinkingBudget).mockReturnValue(undefined);
    const { set, get } = makeSetGet({ activeSessionId: null });
    const send = createSendMessage(set, get);

    await send("hello");

    expect(setSessionDisabledMcpServers).not.toHaveBeenCalled();
    expect(setSessionDisabledSkills).not.toHaveBeenCalled();
    expect(setSessionThinkingBudget).not.toHaveBeenCalled();
  });

  it("deve migrar directory de __pending__ quando workingDirectory é null", async () => {
    vi.mocked(getSessionDirectory).mockReturnValue({
      workingDirectory: "/tmp/pending-dir",
      gitBranch: "feat/test",
      isWorktree: true,
    });
    const { set, get } = makeSetGet({ activeSessionId: null, workingDirectory: null });
    const send = createSendMessage(set, get);

    await send("hello");

    expect(removeSessionDirectory).toHaveBeenCalledWith("__pending__");
  });
});

// ── Testes: background send path (isBackgroundSend = true) ──────────────

describe("createSendMessage — background send", () => {
  beforeEach(() => {
    mockSendMessage.mockResolvedValue(undefined);
  });

  it("deve pular batch 1 (mensagem otimista + playSound) quando _targetSessionId difere de activeSessionId", async () => {
    const { set, get } = makeSetGet({ activeSessionId: "s1" });
    const send = createSendMessage(set, get);

    await send("background msg", undefined, { _targetSessionId: "s2", _fromQueue: true });

    // NÃO deve ter adicionado mensagem do usuário (skip batch 1)
    const userMsgs = get().messages.filter((m: any) => m.role === "user");
    expect(userMsgs).toHaveLength(0);

    // NÃO deve tocar som de envio (skip batch 1)
    expect(playSound).not.toHaveBeenCalledWith("send");

    // MAS deve chamar sendMessage no provider com o sessionId correto
    expect(mockSendMessage).toHaveBeenCalled();
    expect(mockSendMessage.mock.calls[0][0]).toBe("s2");
  });

  it("não deve pular batch 1 quando _targetSessionId é igual a activeSessionId", async () => {
    const { set, get } = makeSetGet({ activeSessionId: "s1" });
    const send = createSendMessage(set, get);

    await send("normal msg", undefined, { _targetSessionId: "s1", _fromQueue: true });

    // Deve ter adicionado mensagem do usuário normalmente
    const userMsgs = get().messages.filter((m: any) => m.role === "user");
    expect(userMsgs).toHaveLength(1);
    expect(playSound).toHaveBeenCalledWith("send");
  });

  it("não deve pular batch 1 quando _targetSessionId não é fornecido", async () => {
    const { set, get } = makeSetGet({ activeSessionId: "s1" });
    const send = createSendMessage(set, get);

    await send("normal msg", undefined, { _fromQueue: true });

    const userMsgs = get().messages.filter((m: any) => m.role === "user");
    expect(userMsgs).toHaveLength(1);
  });
});

// ── Testes: C4 abort during createSession ──────────────────────────────

describe("createSendMessage — C4 abort during createSession", () => {
  beforeEach(() => {
    mockSendMessage.mockResolvedValue(undefined);
  });

  it("deve lançar AbortError e limpar state quando abortController é abortado durante createSession", async () => {
    // Simular createSession que demora — durante o await, abortar o controller
    mockCreateSession.mockImplementation(async () => {
      // Acessar o inflight map e abortar todos os controllers (simula o que
      // createAbortCurrentSession faz quando activeSessionId é null)
      const { inflight } = await import("../streaming-actions");
      for (const [id, ctrl] of inflight) {
        ctrl.abort();
      }
      return { id: "new-sess", title: "Test", createdAt: new Date().toISOString() };
    });

    const { set, get } = makeSetGet({ activeSessionId: null });
    const send = createSendMessage(set, get);

    await send("hello");

    // Deve ter caído no catch do AbortError — limpa streaming
    expect(get().isStreaming).toBe(false);
    expect(get().streamingMessage).toBeNull();

    // Deve ter filtrado mensagens streaming
    const streamingMsgs = get().messages.filter((m: any) => m.isStreaming);
    expect(streamingMsgs).toHaveLength(0);

    // sendMessage do provider NÃO deve ter sido chamado (abortou antes)
    expect(mockSendMessage).not.toHaveBeenCalled();
  });

  it("C4: inflight controller deve ser removido no finally (mesmo sem abort)", async () => {
    const { inflight } = await import("../streaming-actions");
    mockCreateSession.mockResolvedValue({
      id: "new-sess",
      title: "Test",
      createdAt: new Date().toISOString(),
    });

    const { set, get } = makeSetGet({ activeSessionId: null });
    const send = createSendMessage(set, get);

    await send("hello");

    // Após conclusão normal, inflight deve estar vazio (cleanup no finally)
    expect(inflight.size).toBe(0);
  });
});

// ── Testes: C3 queue drain for inactive session ────────────────────────

describe("createSendMessage — C3 queue drain for inactive session", () => {
  beforeEach(() => {
    mockSendMessage.mockResolvedValue(undefined);
  });

  it("deve chamar processNextInQueue mesmo quando activeSessionId mudou (C3 fix)", async () => {
    let capturedCallbacks: any;
    mockSendMessage.mockImplementation(
      (_sid: string, _msg: any, _sys: any, callbacks: any) => {
        capturedCallbacks = callbacks;
        return Promise.resolve();
      },
    );

    const { set, get } = makeSetGet({ activeSessionId: "s1" });
    const send = createSendMessage(set, get);
    await send("test");

    // Simular troca de sessão ANTES do idle callback
    set({ activeSessionId: "other-session" });

    // onStatusChange(idle) deve drenar fila ANTES do early return
    capturedCallbacks.onStatusChange("s1", "idle");

    // processNextInQueue deve ter sido chamado com o sessionId ORIGINAL (s1)
    // mesmo que activeSessionId agora seja "other-session"
    expect(get().processNextInQueue).toHaveBeenCalledWith("s1");
  });

  it("deve fazer early return após processNextInQueue quando sessão mudou (sem playSound, sem set UI)", async () => {
    let capturedCallbacks: any;
    mockSendMessage.mockImplementation(
      (_sid: string, _msg: any, _sys: any, callbacks: any) => {
        capturedCallbacks = callbacks;
        return Promise.resolve();
      },
    );

    const { set, get } = makeSetGet({ activeSessionId: "s1" });
    const send = createSendMessage(set, get);
    await send("test");

    // Limpar mocks antes do callback para isolar a asserção
    vi.mocked(playSound).mockClear();

    set({ activeSessionId: "other-session" });
    capturedCallbacks.onStatusChange("s1", "idle");

    // NÃO deve tocar som (early return após processNextInQueue)
    expect(playSound).not.toHaveBeenCalledWith("receive");

    // NÃO deve chamar loadMessages (early return)
    expect(get().loadMessages).not.toHaveBeenCalled();
  });

  it("deve chamar processNextInQueue duas vezes no idle quando sessão está ativa: direto + after loadMessages", async () => {
    let capturedCallbacks: any;
    mockSendMessage.mockImplementation(
      (_sid: string, _msg: any, _sys: any, callbacks: any) => {
        capturedCallbacks = callbacks;
        return Promise.resolve();
      },
    );

    const { set, get } = makeSetGet();
    const send = createSendMessage(set, get);
    await send("test");

    capturedCallbacks.onStatusChange("s1", "idle");
    // Aguardar microtasks (loadMessages().finally())
    await new Promise((r) => setTimeout(r, 10));

    // Chamado 2x: uma vez no início do idle, outra no finally do loadMessages
    expect(get().processNextInQueue).toHaveBeenCalledTimes(2);
    expect(get().processNextInQueue).toHaveBeenCalledWith("s1");
  });
});

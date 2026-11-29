/**
 * Testes para handleSSEEvent — foco nos handlers de retry e erro.
 *
 * Testa handleSessionRetrying, handleSessionError (com errorCategory),
 * e handleSessionBusy/Idle via a entry point pública handleSSEEvent.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Mocks de stores externos (necessários pela importação em event-handlers) ──
vi.mock("@/store/plansStore", () => ({
  usePlansStore: { getState: () => ({ setPlans: vi.fn(), upsertPlan: vi.fn() }) },
}));
vi.mock("@/store/skillsStore", () => ({
  useSkillsStore: { getState: () => ({ setSuggestion: vi.fn() }) },
}));
vi.mock("@/store/flagsStore", () => ({
  useFlagsStore: { getState: () => ({ setFlags: vi.fn() }) },
}));
vi.mock("@/store/connectionStore", () => ({
  useConnectionStore: { getState: () => ({ recordHeartbeat: vi.fn() }) },
}));
vi.mock("@/store/debugStore", () => ({
  useDebugStore: { getState: () => ({ push: vi.fn() }) },
  classifySSEEvent: vi.fn(() => ({ kind: "system", summary: "" })),
}));

import { handleSSEEvent } from "../event-handlers";
import { StreamingState } from "../streaming-state";
import type { GhostProviderConfig } from "../types";

// ── Helpers ──────────────────────────────────────────────────────────────────

function makeState() {
  return new StreamingState();
}

const dummyConfig: GhostProviderConfig = {
  baseUrl: "http://localhost:4078",
  directory: "/tmp/test",
  model: { providerID: "test", modelID: "test-model" },
};

const dummyHeaders = () => ({});

// ── Tests ────────────────────────────────────────────────────────────────────

describe("handleSSEEvent — session.retrying", () => {
  let state: StreamingState;

  beforeEach(() => {
    state = makeState();
  });

  it("deve chamar onRetrying com attempt, maxAttempts e reason", () => {
    const onRetrying = vi.fn();
    state.activeCallbacks.set("s1", { onRetrying });

    handleSSEEvent(
      { type: "session.retrying", properties: { sessionID: "s1", attempt: 2, maxAttempts: 4, reason: "server_error" } },
      state,
      dummyConfig,
      dummyHeaders,
    );

    expect(onRetrying).toHaveBeenCalledWith(2, 4, "server_error");
  });

  it("deve usar string vazia quando reason não é fornecido", () => {
    const onRetrying = vi.fn();
    state.activeCallbacks.set("s1", { onRetrying });

    handleSSEEvent(
      { type: "session.retrying", properties: { sessionID: "s1", attempt: 1, maxAttempts: 4 } },
      state,
      dummyConfig,
      dummyHeaders,
    );

    expect(onRetrying).toHaveBeenCalledWith(1, 4, "");
  });

  it("deve ignorar evento sem sessionID", () => {
    const onRetrying = vi.fn();
    state.activeCallbacks.set("s1", { onRetrying });

    handleSSEEvent(
      { type: "session.retrying", properties: { attempt: 1, maxAttempts: 4 } },
      state,
      dummyConfig,
      dummyHeaders,
    );

    expect(onRetrying).not.toHaveBeenCalled();
  });

  it("deve ignorar se não há callbacks ativos para a sessão", () => {
    // Sem callbacks registrados — não deve lançar exceção
    expect(() => {
      handleSSEEvent(
        { type: "session.retrying", properties: { sessionID: "s-unknown", attempt: 1, maxAttempts: 4 } },
        state,
        dummyConfig,
        dummyHeaders,
      );
    }).not.toThrow();
  });
});

describe("handleSSEEvent — session.error com errorCategory", () => {
  let state: StreamingState;

  beforeEach(() => {
    state = makeState();
  });

  it("deve repassar errorCategory para o callback onError", () => {
    const onError = vi.fn();
    state.activeCallbacks.set("s1", { onError });
    state.activeMessageIds.set("s1", "msg-1");

    handleSSEEvent(
      { type: "session.error", properties: { sessionID: "s1", error: "token expired", errorCategory: "auth" } },
      state,
      dummyConfig,
      dummyHeaders,
    );

    expect(onError).toHaveBeenCalledWith("msg-1", "token expired", "auth");
  });

  it("deve usar undefined quando errorCategory não é fornecido", () => {
    const onError = vi.fn();
    state.activeCallbacks.set("s1", { onError });
    state.activeMessageIds.set("s1", "msg-1");

    handleSSEEvent(
      { type: "session.error", properties: { sessionID: "s1", error: "Internal Server Error" } },
      state,
      dummyConfig,
      dummyHeaders,
    );

    expect(onError).toHaveBeenCalledWith("msg-1", "Internal Server Error", undefined);
  });

  it("deve extrair mensagem de objeto de erro complexo", () => {
    const onError = vi.fn();
    state.activeCallbacks.set("s1", { onError });
    state.activeMessageIds.set("s1", "msg-1");

    handleSSEEvent(
      {
        type: "session.error",
        properties: {
          sessionID: "s1",
          error: { data: { message: "Rate limit exceeded" } },
          errorCategory: "rate_limit",
        },
      },
      state,
      dummyConfig,
      dummyHeaders,
    );

    expect(onError).toHaveBeenCalledWith("msg-1", "Rate limit exceeded", "rate_limit");
  });

  it("deve limpar accumulators após erro mas preservar callbacks para session.idle", () => {
    const onError = vi.fn();
    state.activeCallbacks.set("s1", { onError });
    state.activeMessageIds.set("s1", "msg-1");
    state.textAccumulators.set("msg-1", "parcial...");

    handleSSEEvent(
      { type: "session.error", properties: { sessionID: "s1", error: "fail" } },
      state,
      dummyConfig,
      dummyHeaders,
    );

    // Callbacks e messageIds preservados — session.idle (que sempre vem após
    // session.error) precisa deles pra disparar processNextInQueue via onStatusChange("idle").
    // cleanupSession() no handleSessionIdle cuida da limpeza completa.
    expect(state.activeCallbacks.has("s1")).toBe(true);
    expect(state.activeMessageIds.has("s1")).toBe(true);
    expect(state.textAccumulators.has("msg-1")).toBe(false);
  });

  it("deve ignorar evento sem sessionID", () => {
    const onError = vi.fn();
    state.activeCallbacks.set("s1", { onError });

    handleSSEEvent(
      { type: "session.error", properties: { error: "fail" } },
      state,
      dummyConfig,
      dummyHeaders,
    );

    expect(onError).not.toHaveBeenCalled();
  });
});

describe("handleSSEEvent — session.busy limpa retry", () => {
  it("deve chamar onStatusChange com 'busy'", () => {
    const state = makeState();
    const onStatusChange = vi.fn();
    state.activeCallbacks.set("s1", { onStatusChange });

    handleSSEEvent(
      { type: "session.busy", properties: { sessionID: "s1" } },
      state,
      dummyConfig,
      dummyHeaders,
    );

    expect(onStatusChange).toHaveBeenCalledWith("s1", "busy");
  });
});

describe("handleSSEEvent — session.idle finaliza", () => {
  it("deve chamar onStatusChange com 'idle' e limpar state", () => {
    const state = makeState();
    const onStatusChange = vi.fn();
    state.activeCallbacks.set("s1", { onStatusChange });
    state.activeMessageIds.set("s1", "msg-1");
    state.textAccumulators.set("msg-1", "conteúdo");

    handleSSEEvent(
      { type: "session.idle", properties: { sessionID: "s1" } },
      state,
      dummyConfig,
      dummyHeaders,
    );

    expect(onStatusChange).toHaveBeenCalledWith("s1", "idle");
    // Idle limpa tudo via cleanupSession
    expect(state.activeCallbacks.has("s1")).toBe(false);
  });
});

describe("handleSSEEvent — session.error → session.idle (queue drain flow)", () => {
  it("deve permitir onStatusChange('idle') após session.error — callbacks preservados", () => {
    const state = makeState();
    const onError = vi.fn();
    const onStatusChange = vi.fn();
    state.activeCallbacks.set("s1", { onError, onStatusChange });
    state.activeMessageIds.set("s1", "msg-1");
    state.textAccumulators.set("msg-1", "partial text");

    // Passo 1: session.error chega — callbacks devem ser preservados
    handleSSEEvent(
      { type: "session.error", properties: { sessionID: "s1", error: "llm error: rate limit", errorCategory: "rate_limit" } },
      state,
      dummyConfig,
      dummyHeaders,
    );

    expect(onError).toHaveBeenCalledWith("msg-1", "llm error: rate limit", "rate_limit");
    // Callbacks DEVEM estar preservados para o session.idle que vem em seguida
    expect(state.activeCallbacks.has("s1")).toBe(true);

    // Passo 2: session.idle chega logo depois (garantido pelo backend)
    handleSSEEvent(
      { type: "session.idle", properties: { sessionID: "s1" } },
      state,
      dummyConfig,
      dummyHeaders,
    );

    // onStatusChange("idle") DEVE ter sido chamado — é isso que dispara processNextInQueue
    expect(onStatusChange).toHaveBeenCalledWith("s1", "idle");
    // Agora sim, cleanup completo via cleanupSession
    expect(state.activeCallbacks.has("s1")).toBe(false);
    expect(state.activeMessageIds.has("s1")).toBe(false);
  });

  it("deve chamar onSessionBusyChange(false) mesmo após session.error", () => {
    const state = makeState();
    const onSessionBusyChange = vi.fn();
    state.globalCallbacks = { onSessionBusyChange };
    state.activeCallbacks.set("s1", { onError: vi.fn() });
    state.activeMessageIds.set("s1", "msg-1");

    // session.idle após error — deve notificar o global callback
    handleSSEEvent(
      { type: "session.error", properties: { sessionID: "s1", error: "fail" } },
      state,
      dummyConfig,
      dummyHeaders,
    );

    handleSSEEvent(
      { type: "session.idle", properties: { sessionID: "s1" } },
      state,
      dummyConfig,
      dummyHeaders,
    );

    // onSessionBusyChange(false) é o safety net que sempre dispara
    expect(onSessionBusyChange).toHaveBeenCalledWith("s1", false);
  });

  it("deve chamar onStatusChange('idle') mesmo quando session.idle chega sem callbacks (safety net global)", () => {
    const state = makeState();
    const onSessionBusyChange = vi.fn();
    state.globalCallbacks = { onSessionBusyChange };
    // Sem activeCallbacks — simula page reload ou SSE reconnect

    handleSSEEvent(
      { type: "session.idle", properties: { sessionID: "s1" } },
      state,
      dummyConfig,
      dummyHeaders,
    );

    // Mesmo sem per-session callbacks, o global callback DEVE disparar
    expect(onSessionBusyChange).toHaveBeenCalledWith("s1", false);
  });

  it("message.updated com error deve preservar callbacks para session.idle", () => {
    const state = makeState();
    const onError = vi.fn();
    const onStatusChange = vi.fn();
    state.activeCallbacks.set("s1", { onError, onStatusChange });
    state.activeMessageIds.set("s1", "msg-1");

    // message.updated com error
    handleSSEEvent(
      {
        type: "message.updated",
        properties: {
          info: {
            id: "msg-1",
            role: "assistant",
            sessionID: "s1",
            error: { name: "LLMError", data: { message: "context_length_exceeded" } },
          },
        },
      },
      state,
      dummyConfig,
      dummyHeaders,
    );

    expect(onError).toHaveBeenCalledWith("msg-1", "context_length_exceeded");
    // Callbacks DEVEM estar preservados
    expect(state.activeCallbacks.has("s1")).toBe(true);

    // session.idle chega depois
    handleSSEEvent(
      { type: "session.idle", properties: { sessionID: "s1" } },
      state,
      dummyConfig,
      dummyHeaders,
    );

    expect(onStatusChange).toHaveBeenCalledWith("s1", "idle");
    expect(state.activeCallbacks.has("s1")).toBe(false);
  });
});

/**
 * Testes para registerReconnectCallbacks (interno) via active.sessions →
 * message.part.updated → session.idle.
 *
 * Cobre o fluxo completo de reconexão:
 * 1. active.sessions registra callbacks no state
 * 2. message.part.updated roteia text/reasoning/tool via callbacks
 * 3. session.idle / session.error limpam estado e tocam som
 *
 * Também cobre child session paths em handleSessionIdle,
 * handleSessionStatus e handleSessionError, e auto-tracking de messageId.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// ── rAF mock — reconnect callbacks use requestAnimationFrame for batching ──
const rafCallbacks: Array<() => void> = [];
let rafIdCounter = 1;

vi.stubGlobal("requestAnimationFrame", (cb: () => void) => {
  rafCallbacks.push(cb);
  return rafIdCounter++;
});
vi.stubGlobal("cancelAnimationFrame", (_id: number) => {
  // no-op for tests
});

/** Flush all pending rAF callbacks (simulates next animation frame). */
function flushRAF() {
  const cbs = rafCallbacks.splice(0);
  for (const cb of cbs) cb();
}

// ── Mocks ──

vi.mock("@/store/plansStore", () => ({
  usePlansStore: { getState: () => ({ handlePlanEvent: vi.fn() }) },
}));
vi.mock("@/store/skillsStore", () => ({
  useSkillsStore: { getState: () => ({ fetchSkills: vi.fn() }) },
}));
vi.mock("@/store/flagsStore", () => ({
  useFlagsStore: { getState: () => ({ handleFlagsEvent: vi.fn() }) },
}));
vi.mock("@/store/connectionStore", () => ({
  useConnectionStore: { getState: () => ({ onHeartbeat: vi.fn() }) },
}));
vi.mock("@/store/debugStore", () => ({
  useDebugStore: { getState: () => ({ push: vi.fn() }) },
  classifySSEEvent: vi.fn(() => ({ kind: "system", summary: "" })),
}));
vi.mock("@/store/settingsStore", () => ({
  useSettingsStore: { getState: () => ({ enableDebugPanel: false }) },
}));

vi.mock("@/store/chatStore", async () => {
   
  const { create } = await vi.importActual<typeof import('zustand')>("zustand");
  return {
    useChatStore: create(() => ({
      busySessionIds: [] as string[],
      activeSessionId: null as string | null,
      isStreaming: false,
      messages: [] as unknown[],
      streamingMessage: null as unknown,
      pendingCount: 0,
      retryInfo: null,
      errorSessionIds: [] as string[],
      loadMessages: vi.fn().mockResolvedValue(undefined),
    })),
  };
});

const mockSetSuppressLoadMessages = vi.fn();
vi.mock("@/store/chat/helpers", () => ({
  setSuppressLoadMessages: (...args: unknown[]) => mockSetSuppressLoadMessages(...args),
}));

const mockPlaySound = vi.fn();
vi.mock("@/lib/sounds", () => ({
  playSound: (...args: unknown[]) => mockPlaySound(...args),
}));

vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true }));

import { handleSSEEvent } from "../event-handlers";
import { StreamingState } from "../streaming-state";
import type { GhostProviderConfig } from "../types";
import { useChatStore } from "@/store/chatStore";

// ── Helpers ──

const config: GhostProviderConfig = {
  baseUrl: "http://localhost:4078",
  directory: "/tmp/test",
  model: { providerID: "test", modelID: "test-model" },
};
const headers = () => ({});

function fire(type: string, properties: Record<string, unknown>, state: StreamingState) {
  handleSSEEvent({ type, properties }, state, config, headers);
}

function resetStore(overrides: Record<string, unknown> = {}) {
  useChatStore.setState({
    busySessionIds: [],
    activeSessionId: null,
    isStreaming: false,
    messages: [],
    streamingMessage: null,
    pendingCount: 0,
    retryInfo: null,
    errorSessionIds: [],
    loadMessages: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  });
}

/** Triggers active.sessions → registers reconnect callbacks + sets chatStore.activeSessionId */
function setupReconnect(state: StreamingState, sessionId: string) {
  resetStore({ activeSessionId: sessionId, busySessionIds: [] });
  fire("active.sessions", { sessionIds: [sessionId] }, state);
}

/**
 * Backend sends message.part.updated with:
 *   { part: { id, messageID, sessionID, type, text }, delta }
 * handlePartUpdated computes delta from text.slice(accumulated.length)
 */
function fireTextPart(state: StreamingState, sessionId: string, messageId: string, partId: string, fullText: string) {
  fire("message.part.updated", {
    part: { id: partId, messageID: messageId, sessionID: sessionId, type: "text", text: fullText },
  }, state);
}

function fireReasoningPart(state: StreamingState, sessionId: string, messageId: string, partId: string, fullText: string) {
  fire("message.part.updated", {
    part: { id: partId, messageID: messageId, sessionID: sessionId, type: "reasoning", text: fullText },
  }, state);
}

function fireToolPart(state: StreamingState, sessionId: string, messageId: string, toolId: string, toolName: string, status: string, args?: Record<string, unknown>, result?: string) {
  fire("message.part.updated", {
    part: {
      id: toolId,
      messageID: messageId,
      sessionID: sessionId,
      type: "tool",
      toolName,
      state: { status },
      args: args || {},
      ...(result ? { result } : {}),
    },
  }, state);
}

// ─── Tests ──────────────────────────────────────────────────────────

describe("registerReconnectCallbacks — comportamento dos callbacks", () => {
  let state: StreamingState;

  beforeEach(() => {
    state = new StreamingState();
    resetStore();
    mockPlaySound.mockClear();
    mockSetSuppressLoadMessages.mockClear();
    rafCallbacks.length = 0;
  });

  // ── onTextDelta via message.part.updated ──

  describe("onTextDelta", () => {
    it("deve criar streamingMessage no chatStore ao receber primeiro delta de texto", () => {
      setupReconnect(state, "s1");

      fireTextPart(state, "s1", "m1", "p1", "olá ");
      flushRAF();

      const { isStreaming, streamingMessage } = useChatStore.getState();
      expect(isStreaming).toBe(true);
      expect(streamingMessage).toBeTruthy();
      expect((streamingMessage as { content: string }).content).toContain("olá ");
    });

    it("deve acumular deltas de texto incrementalmente", () => {
      setupReconnect(state, "s1");

      fireTextPart(state, "s1", "m1", "p1", "hello ");
      fireTextPart(state, "s1", "m1", "p1", "hello world");
      flushRAF();

      const sm = useChatStore.getState().streamingMessage as { content: string };
      expect(sm.content).toContain("hello ");
      expect(sm.content).toContain("world");
    });

    it("deve ignorar delta se activeSessionId é diferente", () => {
      setupReconnect(state, "s1");
      resetStore({ activeSessionId: "s-other", busySessionIds: ["s1"] });

      fireTextPart(state, "s1", "m1", "p1", "should be ignored");
      flushRAF();

      const { streamingMessage } = useChatStore.getState();
      expect(streamingMessage).toBeNull();
    });

    it("deve commitar sm antigo e criar novo quando messageId muda (text delta)", () => {
      setupReconnect(state, "s1");

      // First message
      fireTextPart(state, "s1", "m1", "p1", "first msg");
      flushRAF();

      // Second message (different messageId)
      fireTextPart(state, "s1", "m2", "p2", "second msg");
      flushRAF();

      const { streamingMessage, messages } = useChatStore.getState();
      const sm = streamingMessage as { id: string; content: string };
      expect(sm.id).toBe("m2");
      expect(sm.content).toContain("second msg");
      // Old message should be committed
      const oldMsg = (messages as Array<{ id: string; isStreaming: boolean }>).find(m => m.id === "m1");
      expect(oldMsg?.isStreaming).toBe(false);
    });
  });

  // ── onThinkingDelta via message.part.updated ──

  describe("onThinkingDelta", () => {
    it("deve acumular thinkingContent no streamingMessage", () => {
      setupReconnect(state, "s1");

      // Create sm via text first
      fireTextPart(state, "s1", "m1", "p1", "text");
      flushRAF();
      // Then send reasoning
      fireReasoningPart(state, "s1", "m1", "p2", "thinking...");
      flushRAF();

      const sm = useChatStore.getState().streamingMessage as { thinkingContent: string };
      expect(sm.thinkingContent).toContain("thinking...");
    });

    it("deve criar streamingMessage novo quando só recebe thinking delta", () => {
      setupReconnect(state, "s1");

      fireReasoningPart(state, "s1", "m1", "p2", "pensando...");
      flushRAF();

      const sm = useChatStore.getState().streamingMessage as { thinkingContent: string } | null;
      expect(sm).toBeTruthy();
      expect(sm!.thinkingContent).toContain("pensando...");
    });
  });

  // ── onTextDone ──

  describe("onTextDone", () => {
    it("deve comitar mensagem e decrementar pendingCount", () => {
      setupReconnect(state, "s1");

      // Setup: have a message + streamingMessage
      resetStore({
        activeSessionId: "s1",
        pendingCount: 1,
        messages: [{ id: "m1", role: "assistant", content: "", isStreaming: true, timestamp: "t" }],
        streamingMessage: { id: "m1", content: "partial", thinkingContent: "", toolSteps: [] },
      });

      const callbacks = state.activeCallbacks.get("s1");
      expect(callbacks?.onTextDone).toBeDefined();
      callbacks!.onTextDone!("m1", "final text");

      const s = useChatStore.getState();
      expect(s.streamingMessage).toBeNull();
      expect(s.pendingCount).toBe(0);
      const msg = (s.messages as Array<{ id: string; content: string; isStreaming: boolean }>).find(m => m.id === "m1");
      expect(msg?.content).toBe("final text");
      expect(msg?.isStreaming).toBe(false);
    });
  });

  // ── onToolStart / onToolUpdate via message.part.updated ──

  describe("onToolStart", () => {
    it("deve adicionar tool step ao streamingMessage via SSE event", () => {
      setupReconnect(state, "s1");

      // Create sm first
      fireTextPart(state, "s1", "m1", "p1", "text");
      flushRAF();

      // Send running tool
      fireToolPart(state, "s1", "m1", "t1", "bash", "running", { command: "ls" });

      const sm = useChatStore.getState().streamingMessage as { toolSteps: Array<{ id: string }> };
      expect(sm.toolSteps.length).toBeGreaterThanOrEqual(1);
    });

    it("deve commitar sm antigo e criar novo quando messageId muda via tool", () => {
      setupReconnect(state, "s1");

      fireTextPart(state, "s1", "m1", "p1", "content");
      flushRAF();
      // Tool for a different message
      fireToolPart(state, "s1", "m2", "t1", "read", "running");

      const sm = useChatStore.getState().streamingMessage as { id: string };
      expect(sm.id).toBe("m2");
    });
  });

  describe("onToolUpdate", () => {
    it("deve atualizar tool step existente", () => {
      setupReconnect(state, "s1");
      resetStore({
        activeSessionId: "s1",
        messages: [{ id: "m1", role: "assistant", content: "", isStreaming: true, timestamp: "t" }],
        streamingMessage: {
          id: "m1", content: "", thinkingContent: "", toolSteps: [
            { id: "t1", toolName: "bash", args: {}, status: "running", startedAt: "t" },
          ],
        },
      });

      // Send completed tool
      fireToolPart(state, "s1", "m1", "t1", "bash", "completed", { command: "ls" }, "output");

      const sm = useChatStore.getState().streamingMessage as { toolSteps: Array<{ status: string }> };
      expect(sm.toolSteps[0].status).toBe("completed");
    });
  });

  // ── onStatusChange ──

  describe("onStatusChange", () => {
    it("deve limpar retryInfo quando status=busy", () => {
      setupReconnect(state, "s1");
      resetStore({ activeSessionId: "s1", retryInfo: { attempt: 1, maxAttempts: 3, reason: "err" } });

      const callbacks = state.activeCallbacks.get("s1");
      callbacks!.onStatusChange!("s1", "busy");

      expect(useChatStore.getState().retryInfo).toBeNull();
    });

    it("deve finalizar streaming e tocar som quando status=idle", () => {
      setupReconnect(state, "s1");
      resetStore({
        activeSessionId: "s1",
        isStreaming: true,
        pendingCount: 1,
        messages: [{ id: "m1", role: "assistant", content: "text", isStreaming: true, timestamp: "t" }],
        streamingMessage: { id: "m1", content: "text", thinkingContent: "", toolSteps: [] },
      });

      const callbacks = state.activeCallbacks.get("s1");
      callbacks!.onStatusChange!("s1", "idle");

      const s = useChatStore.getState();
      expect(s.isStreaming).toBe(false);
      expect(s.streamingMessage).toBeNull();
      expect(s.pendingCount).toBe(0);
      expect(mockPlaySound).toHaveBeenCalledWith("receive");
      expect(mockSetSuppressLoadMessages).toHaveBeenCalledWith("s1", false);
    });

    it("deve limpar activeCallbacks após idle no reconnect", () => {
      setupReconnect(state, "s1");
      resetStore({ activeSessionId: "s1", messages: [] });

      expect(state.activeCallbacks.has("s1")).toBe(true);
      const callbacks = state.activeCallbacks.get("s1");
      callbacks!.onStatusChange!("s1", "idle");
      expect(state.activeCallbacks.has("s1")).toBe(false);
    });

    it("deve finalizar running tool steps como completed no idle", () => {
      setupReconnect(state, "s1");
      resetStore({
        activeSessionId: "s1",
        isStreaming: true,
        messages: [{
          id: "m1", role: "assistant", content: "", isStreaming: true, timestamp: "t",
          toolSteps: [{ id: "ts1", status: "running" }],
        }],
        streamingMessage: {
          id: "m1", content: "", thinkingContent: "",
          toolSteps: [{ id: "ts1", toolName: "bash", status: "running", startedAt: "t" }],
        },
      });

      const callbacks = state.activeCallbacks.get("s1");
      callbacks!.onStatusChange!("s1", "idle");

      const msgs = useChatStore.getState().messages as Array<{ id: string; toolSteps?: Array<{ status: string }> }>;
      const msg = msgs.find(m => m.id === "m1");
      expect(msg?.toolSteps?.[0]?.status).toBe("completed");
    });

    it("não deve commitar store se activeSessionId é diferente", () => {
      setupReconnect(state, "s1");
      resetStore({ activeSessionId: "s-other", isStreaming: false });

      const callbacks = state.activeCallbacks.get("s1");
      callbacks!.onStatusChange!("s1", "idle");

      // onStatusChange returns early when activeSessionId !== sessionId.
      // Cleanup of activeCallbacks is deferred to handleSessionIdle→cleanupSession.
      expect(state.activeCallbacks.has("s1")).toBe(true);
      // playSound + loadMessages are skipped when activeSessionId differs
      expect(mockPlaySound).not.toHaveBeenCalled();
    });
  });

  // ── onError ──

  describe("onError", () => {
    it("deve adicionar sessionId a errorSessionIds e marcar erro na mensagem", () => {
      setupReconnect(state, "s1");
      resetStore({
        activeSessionId: "s1",
        isStreaming: true,
        pendingCount: 1,
        errorSessionIds: [],
        messages: [{ id: "m1", role: "assistant", content: "", isStreaming: true, timestamp: "t" }],
        streamingMessage: { id: "m1", content: "partial", thinkingContent: "", toolSteps: [] },
      });

      const callbacks = state.activeCallbacks.get("s1");
      callbacks!.onError!("m1", "model crashed", "model_error");

      const s = useChatStore.getState();
      expect(s.errorSessionIds).toContain("s1");
      expect(s.isStreaming).toBe(false);
      expect(s.streamingMessage).toBeNull();
      const msg = (s.messages as Array<{ id: string; errorDetail?: string; errorCategory?: string }>).find(m => m.id === "m1");
      expect(msg?.errorDetail).toBe("model crashed");
      expect(msg?.errorCategory).toBe("model_error");
    });

    it("deve limpar activeCallbacks após error", () => {
      setupReconnect(state, "s1");
      resetStore({
        activeSessionId: "s1",
        messages: [{ id: "m1", role: "assistant", content: "", isStreaming: true, timestamp: "t" }],
        streamingMessage: { id: "m1", content: "", thinkingContent: "", toolSteps: [] },
      });

      const callbacks = state.activeCallbacks.get("s1");
      callbacks!.onError!("m1", "err");
      expect(state.activeCallbacks.has("s1")).toBe(false);
    });

    it("deve rastrear erro na sidebar mesmo quando activeSessionId é diferente", () => {
      setupReconnect(state, "s1");
      resetStore({ activeSessionId: "s-other", errorSessionIds: [] });

      const callbacks = state.activeCallbacks.get("s1");
      callbacks!.onError!("m1", "remote error");

      expect(useChatStore.getState().errorSessionIds).toContain("s1");
    });
  });

  // ── onRetrying ──

  describe("onRetrying", () => {
    it("deve atualizar retryInfo no chatStore", () => {
      setupReconnect(state, "s1");
      resetStore({ activeSessionId: "s1", retryInfo: null });

      const callbacks = state.activeCallbacks.get("s1");
      callbacks!.onRetrying!(2, 5, "rate limit exceeded");

      expect(useChatStore.getState().retryInfo).toEqual({ attempt: 2, maxAttempts: 5, reason: "rate limit exceeded" });
    });

    it("deve ignorar se activeSessionId é diferente", () => {
      setupReconnect(state, "s1");
      resetStore({ activeSessionId: "s-other", retryInfo: null });

      const callbacks = state.activeCallbacks.get("s1");
      callbacks!.onRetrying!(1, 3, "err");

      expect(useChatStore.getState().retryInfo).toBeNull();
    });
  });
});

// ─── handleSessionIdle — child sessions ─────────────────────────────

describe("handleSessionIdle — child sessions", () => {
  let state: StreamingState;

  beforeEach(() => {
    state = new StreamingState();
    resetStore();
    mockPlaySound.mockClear();
    mockSetSuppressLoadMessages.mockClear();
    rafCallbacks.length = 0;
  });

  it("deve chamar onChildSessionUpdate com status idle e completedAt para child session", () => {
    const onChildSessionUpdate = vi.fn();
    state.globalCallbacks.onChildSessionUpdate = onChildSessionUpdate;
    state.trackedChildSessionIds.add("child-1");

    fire("session.idle", { sessionID: "child-1" }, state);

    expect(onChildSessionUpdate).toHaveBeenCalledWith("child-1", expect.objectContaining({
      status: "idle",
      completedAt: expect.any(Number),
    }));
  });

  it("deve chamar onSessionBusyChange(false) para child session no idle", () => {
    const onSessionBusyChange = vi.fn();
    state.globalCallbacks.onSessionBusyChange = onSessionBusyChange;
    state.trackedChildSessionIds.add("child-1");

    fire("session.idle", { sessionID: "child-1" }, state);

    expect(onSessionBusyChange).toHaveBeenCalledWith("child-1", false);
  });

  it("deve chamar onSessionNewContent para qualquer sessão no idle", () => {
    const onSessionNewContent = vi.fn();
    state.globalCallbacks.onSessionNewContent = onSessionNewContent;

    fire("session.idle", { sessionID: "s1" }, state);

    expect(onSessionNewContent).toHaveBeenCalledWith("s1");
  });

  it("deve limpar busySessionIds no chatStore via idle handler (fallback sem callbacks)", () => {
    // No callbacks registered — tests the !callbacks?.onStatusChange path
    resetStore({ activeSessionId: "s1", busySessionIds: ["s1"] });

    fire("session.idle", { sessionID: "s1" }, state);

    expect(useChatStore.getState().busySessionIds).not.toContain("s1");
  });

  it("deve setSuppressLoadMessages + loadMessages no idle (fallback sem callbacks)", () => {
    // No callbacks — the fallback path in handleSessionIdle handles this
    resetStore({ activeSessionId: "s1", busySessionIds: ["s1"] });

    fire("session.idle", { sessionID: "s1" }, state);

    expect(mockSetSuppressLoadMessages).toHaveBeenCalledWith("s1", false);
    expect(useChatStore.getState().loadMessages).toHaveBeenCalled();
  });

  it("deve finalizar running tool steps como completed nas mensagens no idle (fallback sem callbacks)", () => {
    // No callbacks — the fallback path finalizes tool steps
    resetStore({
      activeSessionId: "s1",
      busySessionIds: ["s1"],
      messages: [{
        id: "m1", role: "assistant", content: "hi", isStreaming: true,
        toolSteps: [{ id: "ts1", status: "running", toolName: "bash" }],
      }],
    });

    fire("session.idle", { sessionID: "s1" }, state);

    const msgs = useChatStore.getState().messages as Array<{ toolSteps?: Array<{ status: string }> }>;
    expect(msgs[0].toolSteps?.[0].status).toBe("completed");
  });
});

// ─── handleSessionStatus — child sessions ───────────────────────────

describe("handleSessionStatus — child sessions", () => {
  let state: StreamingState;

  beforeEach(() => {
    state = new StreamingState();
    resetStore();
  });

  it("deve reportar status running para child session busy", () => {
    const onChildSessionUpdate = vi.fn();
    state.globalCallbacks.onChildSessionUpdate = onChildSessionUpdate;
    state.trackedChildSessionIds.add("child-1");

    fire("session.status", { sessionID: "child-1", status: { type: "busy" } }, state);

    expect(onChildSessionUpdate).toHaveBeenCalledWith("child-1", expect.objectContaining({
      status: "running",
    }));
  });

  it("deve reportar status idle para child session idle e limpar busy", () => {
    const onChildSessionUpdate = vi.fn();
    const onSessionBusyChange = vi.fn();
    state.globalCallbacks.onChildSessionUpdate = onChildSessionUpdate;
    state.globalCallbacks.onSessionBusyChange = onSessionBusyChange;
    state.trackedChildSessionIds.add("child-1");

    fire("session.status", { sessionID: "child-1", status: { type: "idle" } }, state);

    expect(onChildSessionUpdate).toHaveBeenCalledWith("child-1", expect.objectContaining({
      status: "idle",
      completedAt: expect.any(Number),
    }));
    expect(onSessionBusyChange).toHaveBeenCalledWith("child-1", false);
  });

  it("deve chamar onSessionBusyChange com true para sessão regular busy", () => {
    const onSessionBusyChange = vi.fn();
    state.globalCallbacks.onSessionBusyChange = onSessionBusyChange;
    state.activeCallbacks.set("s1", { onStatusChange: vi.fn() });

    fire("session.status", { sessionID: "s1", status: { type: "busy" } }, state);

    expect(onSessionBusyChange).toHaveBeenCalledWith("s1", true);
  });

  it("deve chamar cleanupSession no status idle", () => {
    state.activeCallbacks.set("s1", { onStatusChange: vi.fn() });
    state.activeMessageIds.set("s1", "m1");

    fire("session.status", { sessionID: "s1", status: { type: "idle" } }, state);

    expect(state.activeCallbacks.has("s1")).toBe(false);
    expect(state.activeMessageIds.has("s1")).toBe(false);
  });

  it("deve ignorar status sem sessionID ou status", () => {
    const onSessionBusyChange = vi.fn();
    state.globalCallbacks.onSessionBusyChange = onSessionBusyChange;

    fire("session.status", {}, state);
    fire("session.status", { sessionID: "s1" }, state);

    expect(onSessionBusyChange).not.toHaveBeenCalled();
  });
});

// ─── handleSessionError — child sessions ────────────────────────────

describe("handleSessionError — child sessions", () => {
  let state: StreamingState;

  beforeEach(() => {
    state = new StreamingState();
    resetStore();
  });

  it("deve reportar error status para child session e limpar busy", () => {
    const onChildSessionUpdate = vi.fn();
    const onSessionBusyChange = vi.fn();
    state.globalCallbacks.onChildSessionUpdate = onChildSessionUpdate;
    state.globalCallbacks.onSessionBusyChange = onSessionBusyChange;
    state.trackedChildSessionIds.add("child-1");

    fire("session.error", { sessionID: "child-1" }, state);

    expect(onChildSessionUpdate).toHaveBeenCalledWith("child-1", expect.objectContaining({
      status: "error",
      completedAt: expect.any(Number),
    }));
    expect(onSessionBusyChange).toHaveBeenCalledWith("child-1", false);
  });

  it("deve chamar onError do callback para sessão regular", () => {
    const onError = vi.fn();
    state.activeCallbacks.set("s1", { onError });

    fire("session.error", { sessionID: "s1", error: "something went wrong" }, state);

    expect(onError).toHaveBeenCalled();
  });
});

// ─── handlePartUpdated — auto-tracking de messageId ─────────────────

describe("handlePartUpdated — auto-tracking de messageId", () => {
  let state: StreamingState;

  beforeEach(() => {
    state = new StreamingState();
    resetStore();
  });

  it("deve auto-trackear messageId quando não há trackedId via text part", () => {
    const onTextDelta = vi.fn();
    state.activeCallbacks.set("s1", { onTextDelta });
    // NÃO setar activeMessageIds

    fire("message.part.updated", {
      part: { id: "p1", messageID: "m1", sessionID: "s1", type: "text", text: "hello" },
    }, state);

    expect(state.activeMessageIds.get("s1")).toBe("m1");
    expect(onTextDelta).toHaveBeenCalledWith("m1", "hello");
  });

  it("deve re-trackear quando messageId muda via text part", () => {
    const onTextDelta = vi.fn();
    state.activeCallbacks.set("s1", { onTextDelta });
    state.activeMessageIds.set("s1", "m-old");

    fire("message.part.updated", {
      part: { id: "p1", messageID: "m-new", sessionID: "s1", type: "text", text: "new msg" },
    }, state);

    expect(state.activeMessageIds.get("s1")).toBe("m-new");
    expect(onTextDelta).toHaveBeenCalledWith("m-new", "new msg");
  });

  it("deve auto-trackear messageId via tool part", () => {
    const onToolStart = vi.fn();
    state.activeCallbacks.set("s1", { onToolStart });

    fire("message.part.updated", {
      part: {
        id: "t1", messageID: "m1", sessionID: "s1", type: "tool",
        toolName: "bash", state: { status: "running" }, args: { command: "ls" },
      },
    }, state);

    expect(state.activeMessageIds.get("s1")).toBe("m1");
    expect(onToolStart).toHaveBeenCalled();
  });
});

// ─── handlePartDelta (legacy) — auto-tracking ───────────────────────

describe("handlePartDelta — auto-tracking de messageId", () => {
  let state: StreamingState;

  beforeEach(() => {
    state = new StreamingState();
    resetStore();
  });

  it("deve auto-trackear messageId quando não há trackedAssistantId", () => {
    const onTextDelta = vi.fn();
    state.activeCallbacks.set("s1", { onTextDelta });
    state.partTypes.set("p1", "text");

    fire("message.part.delta", {
      sessionID: "s1", messageID: "m1", delta: "hello", partID: "p1",
    }, state);

    expect(state.activeMessageIds.get("s1")).toBe("m1");
    expect(onTextDelta).toHaveBeenCalledWith("m1", "hello");
  });

  it("deve re-trackear quando messageId muda", () => {
    const onTextDelta = vi.fn();
    state.activeCallbacks.set("s1", { onTextDelta });
    state.activeMessageIds.set("s1", "m-old");
    state.partTypes.set("p1", "text");

    fire("message.part.delta", {
      sessionID: "s1", messageID: "m-new", delta: "new", partID: "p1",
    }, state);

    expect(state.activeMessageIds.get("s1")).toBe("m-new");
    expect(onTextDelta).toHaveBeenCalledWith("m-new", "new");
  });

  it("deve rotear reasoning delta corretamente", () => {
    const onThinkingDelta = vi.fn();
    state.activeCallbacks.set("s1", { onThinkingDelta });
    state.activeMessageIds.set("s1", "m1");
    state.partTypes.set("p1", "reasoning");

    fire("message.part.delta", {
      sessionID: "s1", messageID: "m1", delta: "thinking...", partID: "p1",
    }, state);

    expect(onThinkingDelta).toHaveBeenCalledWith("m1", "thinking...");
    expect(state.thinkingAccumulators.get("m1")).toBe("thinking...");
  });

  it("deve rotear via field=reasoning quando partType não existe", () => {
    const onThinkingDelta = vi.fn();
    state.activeCallbacks.set("s1", { onThinkingDelta });
    state.activeMessageIds.set("s1", "m1");

    fire("message.part.delta", {
      sessionID: "s1", messageID: "m1", delta: "reason", field: "reasoning",
    }, state);

    expect(onThinkingDelta).toHaveBeenCalledWith("m1", "reason");
  });

  it("deve ignorar deltas com field não-texto (ex: role, metadata)", () => {
    const onTextDelta = vi.fn();
    state.activeCallbacks.set("s1", { onTextDelta });
    state.activeMessageIds.set("s1", "m1");

    fire("message.part.delta", {
      sessionID: "s1", messageID: "m1", delta: "ignored", field: "role",
    }, state);

    expect(onTextDelta).not.toHaveBeenCalled();
  });
});

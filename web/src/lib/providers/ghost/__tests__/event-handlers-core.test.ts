/**
 * Testes para handleSSEEvent — cobertura dos handlers principais:
 * message.updated, message.part.delta, message.part.updated,
 * session.busy, session.idle, session.status, session.compacted,
 * session.context, permission.asked, question.asked, question.resolved,
 * todolist-updated, session.created, plan.*, skill.reloaded, flags.updated,
 * heartbeat, e registerReconnectCallbacks.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// ── rAF mock — reconnect callbacks use requestAnimationFrame for batching ──
const rafCallbacks: Array<() => void> = [];
let rafIdCounter = 1;
vi.stubGlobal("requestAnimationFrame", (cb: () => void) => {
  rafCallbacks.push(cb);
  return rafIdCounter++;
});
vi.stubGlobal("cancelAnimationFrame", (_id: number) => {});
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

vi.mock("@/store/chatStore", async () => {
   
  const { create } = await vi.importActual<typeof import('zustand')>("zustand");
  return {
    useChatStore: create(() => ({
      busySessionIds: [] as string[],
      activeSessionId: null as string | null,
      isStreaming: false,
      messages: [] as unknown[],
      streamingMessage: null,
      pendingCount: 0,
      retryInfo: null,
      errorSessionIds: [] as string[],
      sidebarOpen: false,
      sidebarTab: "agents" as string,
      loadMessages: vi.fn().mockResolvedValue(undefined),
    })),
  };
});

vi.mock("@/store/chat/helpers", () => ({
  setSuppressLoadMessages: vi.fn(),
  sendDesktopNotification: vi.fn(),
}));

vi.mock("@/lib/sounds", () => ({
  playSound: vi.fn(),
}));

const mockLoadFromDisk = vi.fn().mockResolvedValue(undefined);
vi.mock("@/store/ghostConfigStore", () => ({
  useGhostConfigStore: { getState: () => ({ loadFromDisk: mockLoadFromDisk }) },
}));

// Mock fetch for permission.asked
const mockFetch = vi.fn().mockResolvedValue({ ok: true });
vi.stubGlobal("fetch", mockFetch);

import { handleSSEEvent } from "../event-handlers";
import { StreamingState } from "../streaming-state";
import type { GhostProviderConfig } from "../types";
import { useChatStore } from "@/store/chatStore";
import { sendDesktopNotification } from "@/store/chat/helpers";

// ── Helpers ──

function makeState() {
  return new StreamingState();
}

const config: GhostProviderConfig = {
  baseUrl: "http://localhost:4078",
  directory: "/tmp/test",
  model: { providerID: "test", modelID: "test-model" },
};

const headers = () => ({});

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

function fire(type: string, properties: Record<string, unknown>, state: StreamingState) {
  handleSSEEvent({ type, properties }, state, config, headers);
}

// ─── message.updated ──────────────────────────────────────────────────

describe("handleSSEEvent — message.updated", () => {
  let state: StreamingState;
  beforeEach(() => { state = makeState(); resetStore(); });

  it("deve ignorar se info não existe", () => {
    fire("message.updated", {}, state);
    expect(state.userMessageIds.size).toBe(0);
  });

  it("deve rastrear messageIds de role=user", () => {
    fire("message.updated", {
      info: { id: "m1", role: "user", sessionID: "s1" },
    }, state);
    expect(state.userMessageIds.has("m1")).toBe(true);
  });

  it("deve limpar userMessageIds quando excede 200", () => {
    for (let i = 0; i < 201; i++) {
      state.userMessageIds.add(`msg-${i}`);
    }
    fire("message.updated", {
      info: { id: "new-msg", role: "user", sessionID: "s1" },
    }, state);
    // After clear + add, should have just the new one
    expect(state.userMessageIds.has("new-msg")).toBe(true);
    expect(state.userMessageIds.size).toBe(1);
  });

  it("deve ignorar roles que não são user nem assistant", () => {
    fire("message.updated", {
      info: { id: "m1", role: "system", sessionID: "s1" },
    }, state);
    expect(state.userMessageIds.size).toBe(0);
    expect(state.activeMessageIds.size).toBe(0);
  });

  it("deve atualizar activeMessageIds para assistant", () => {
    fire("message.updated", {
      info: { id: "m1", role: "assistant", sessionID: "s1" },
    }, state);
    expect(state.activeMessageIds.get("s1")).toBe("m1");
  });

  it("deve limpar acumuladores quando messageId muda", () => {
    state.activeMessageIds.set("s1", "old-msg");
    state.textAccumulators.set("old-msg", "text");
    state.thinkingAccumulators.set("old-msg", "thinking");

    fire("message.updated", {
      info: { id: "new-msg", role: "assistant", sessionID: "s1" },
    }, state);

    expect(state.textAccumulators.has("old-msg")).toBe(false);
    expect(state.thinkingAccumulators.has("old-msg")).toBe(false);
    expect(state.activeMessageIds.get("s1")).toBe("new-msg");
  });

  it("deve chamar onTextDone quando assistant.finish=true", () => {
    const onTextDone = vi.fn();
    state.activeCallbacks.set("s1", { onTextDone });
    state.activeMessageIds.set("s1", "m1");
    state.textAccumulators.set("m1", "accumulated text");

    fire("message.updated", {
      info: { id: "m1", role: "assistant", sessionID: "s1", finish: true },
    }, state);

    expect(onTextDone).toHaveBeenCalledWith("m1", "accumulated text");
    expect(state.textAccumulators.has("m1")).toBe(false);
  });

  it("deve chamar onError e limpar estado quando assistant tem error", () => {
    const onError = vi.fn();
    state.activeCallbacks.set("s1", { onError });
    state.activeMessageIds.set("s1", "m1");
    state.textAccumulators.set("m1", "partial");

    fire("message.updated", {
      info: {
        id: "m1",
        role: "assistant",
        sessionID: "s1",
        error: { name: "TestError", data: { message: "algo deu errado" } },
      },
    }, state);

    expect(onError).toHaveBeenCalledWith("m1", "algo deu errado");
    // activeCallbacks e activeMessageIds NÃO são deletados no error —
    // session.idle sempre vem depois e cuida da limpeza completa.
    expect(state.activeCallbacks.has("s1")).toBe(true);
    expect(state.activeMessageIds.has("s1")).toBe(true);
    // accumulators SÃO limpos imediatamente
    expect(state.textAccumulators.has("m1")).toBe(false);
  });

  it("deve usar error.name como fallback se data.message não existe", () => {
    const onError = vi.fn();
    state.activeCallbacks.set("s1", { onError });
    state.activeMessageIds.set("s1", "m1");

    fire("message.updated", {
      info: {
        id: "m1",
        role: "assistant",
        sessionID: "s1",
        error: { name: "ErrorName" },
      },
    }, state);

    expect(onError).toHaveBeenCalledWith("m1", "ErrorName");
  });

  it("deve atualizar contadores de child sessions ao finalizar mensagem", () => {
    const onChildSessionUpdate = vi.fn();
    state.globalCallbacks.onChildSessionUpdate = onChildSessionUpdate;
    state.trackedChildSessionIds.add("child-s1");
    state.childSessionCounts.set("child-s1", { messageCount: 2, toolCount: 1 });

    fire("message.updated", {
      info: { id: "m1", role: "assistant", sessionID: "child-s1", finish: true },
    }, state);

    expect(onChildSessionUpdate).toHaveBeenCalledWith("child-s1", expect.objectContaining({
      messageCount: 3,
    }));
  });
});

// ─── message.part.delta ───────────────────────────────────────────────

describe("handleSSEEvent — message.part.delta", () => {
  let state: StreamingState;
  beforeEach(() => { state = makeState(); resetStore(); });

  it("deve ignorar se sessionId ou messageId ou delta faltam", () => {
    const onTextDelta = vi.fn();
    state.activeCallbacks.set("s1", { onTextDelta });
    fire("message.part.delta", { sessionID: "s1" }, state);
    expect(onTextDelta).not.toHaveBeenCalled();
  });

  it("deve ignorar deltas de user messages", () => {
    state.userMessageIds.add("m1");
    const onTextDelta = vi.fn();
    state.activeCallbacks.set("s1", { onTextDelta });
    state.activeMessageIds.set("s1", "m1");

    fire("message.part.delta", { sessionID: "s1", messageID: "m1", delta: "text" }, state);
    expect(onTextDelta).not.toHaveBeenCalled();
  });

  it("deve chamar onTextDelta para deltas de texto", () => {
    const onTextDelta = vi.fn();
    state.activeCallbacks.set("s1", { onTextDelta });
    state.activeMessageIds.set("s1", "m1");

    fire("message.part.delta", { sessionID: "s1", messageID: "m1", delta: "hello" }, state);
    expect(onTextDelta).toHaveBeenCalledWith("m1", "hello");
    expect(state.textAccumulators.get("m1")).toBe("hello");
  });

  it("deve acumular texto em múltiplos deltas", () => {
    const onTextDelta = vi.fn();
    state.activeCallbacks.set("s1", { onTextDelta });
    state.activeMessageIds.set("s1", "m1");

    fire("message.part.delta", { sessionID: "s1", messageID: "m1", delta: "hello " }, state);
    fire("message.part.delta", { sessionID: "s1", messageID: "m1", delta: "world" }, state);

    expect(state.textAccumulators.get("m1")).toBe("hello world");
  });

  it("deve chamar onThinkingDelta para partType=reasoning", () => {
    const onThinkingDelta = vi.fn();
    state.activeCallbacks.set("s1", { onThinkingDelta });
    state.activeMessageIds.set("s1", "m1");
    state.partTypes.set("p1", "reasoning");

    fire("message.part.delta", { sessionID: "s1", messageID: "m1", delta: "thinking...", partID: "p1" }, state);
    expect(onThinkingDelta).toHaveBeenCalledWith("m1", "thinking...");
    expect(state.thinkingAccumulators.get("m1")).toBe("thinking...");
  });

  it("deve chamar onThinkingDelta quando field=reasoning", () => {
    const onThinkingDelta = vi.fn();
    state.activeCallbacks.set("s1", { onThinkingDelta });
    state.activeMessageIds.set("s1", "m1");

    fire("message.part.delta", { sessionID: "s1", messageID: "m1", delta: "hmm", field: "reasoning" }, state);
    expect(onThinkingDelta).toHaveBeenCalledWith("m1", "hmm");
  });

  it("deve ignorar deltas com field desconhecido (não text nem reasoning)", () => {
    const onTextDelta = vi.fn();
    state.activeCallbacks.set("s1", { onTextDelta });
    state.activeMessageIds.set("s1", "m1");

    fire("message.part.delta", { sessionID: "s1", messageID: "m1", delta: "x", field: "unknown" }, state);
    expect(onTextDelta).not.toHaveBeenCalled();
  });

  it("deve auto-registrar messageId quando activeCallbacks existe mas activeMessageIds não", () => {
    const onTextDelta = vi.fn();
    state.activeCallbacks.set("s1", { onTextDelta });
    // Sem activeMessageIds.set

    fire("message.part.delta", { sessionID: "s1", messageID: "m1", delta: "text" }, state);
    expect(state.activeMessageIds.get("s1")).toBe("m1");
    expect(onTextDelta).toHaveBeenCalledWith("m1", "text");
  });

  it("deve ignorar se não tem activeCallbacks nem activeMessageIds", () => {
    fire("message.part.delta", { sessionID: "s1", messageID: "m1", delta: "text" }, state);
    expect(state.activeMessageIds.has("s1")).toBe(false);
  });
});

// ─── message.part.updated ─────────────────────────────────────────────

describe("handleSSEEvent — message.part.updated", () => {
  let state: StreamingState;
  beforeEach(() => { state = makeState(); resetStore(); });

  it("deve ignorar se part não existe", () => {
    fire("message.part.updated", {}, state);
    expect(state.partTypes.size).toBe(0);
  });

  it("deve registrar subtask parts em pendingSubtasks", () => {
    fire("message.part.updated", {
      part: { type: "subtask", sessionID: "s1", messageID: "m1", description: "tarefa", agent: "explore" },
    }, state);
    expect(state.pendingSubtasks.get("s1")).toEqual(expect.objectContaining({
      description: "tarefa",
      agent: "explore",
    }));
  });

  it("deve registrar partType para text e reasoning", () => {
    state.activeCallbacks.set("s1", { onTextDelta: vi.fn() });
    state.activeMessageIds.set("s1", "m1");

    fire("message.part.updated", {
      part: { id: "p1", type: "text", sessionID: "s1", messageID: "m1" },
    }, state);
    expect(state.partTypes.get("p1")).toBe("text");

    fire("message.part.updated", {
      part: { id: "p2", type: "reasoning", sessionID: "s1", messageID: "m1" },
    }, state);
    expect(state.partTypes.get("p2")).toBe("reasoning");
  });

  it("deve limpar partTypes quando excede 500", () => {
    state.activeCallbacks.set("s1", { onTextDelta: vi.fn() });
    state.activeMessageIds.set("s1", "m1");
    for (let i = 0; i < 501; i++) {
      state.partTypes.set(`p-${i}`, "text");
    }

    fire("message.part.updated", {
      part: { id: "new-p", type: "text", sessionID: "s1", messageID: "m1" },
    }, state);
    expect(state.partTypes.get("new-p")).toBe("text");
    expect(state.partTypes.size).toBe(1);
  });

  it("deve chamar onTextDelta com delta faltante para text part", () => {
    const onTextDelta = vi.fn();
    state.activeCallbacks.set("s1", { onTextDelta });
    state.activeMessageIds.set("s1", "m1");
    state.textAccumulators.set("m1", "hel");

    fire("message.part.updated", {
      part: { id: "p1", type: "text", sessionID: "s1", messageID: "m1", text: "hello" },
    }, state);

    expect(onTextDelta).toHaveBeenCalledWith("m1", "lo");
    expect(state.textAccumulators.get("m1")).toBe("hello");
  });

  it("deve chamar onThinkingDelta com delta faltante para reasoning part", () => {
    const onThinkingDelta = vi.fn();
    state.activeCallbacks.set("s1", { onThinkingDelta });
    state.activeMessageIds.set("s1", "m1");
    state.thinkingAccumulators.set("m1", "think");

    fire("message.part.updated", {
      part: { id: "p1", type: "reasoning", sessionID: "s1", messageID: "m1", text: "thinking more" },
    }, state);

    expect(onThinkingDelta).toHaveBeenCalledWith("m1", "ing more");
  });

  it("deve chamar onToolStart para tool part com status=running", () => {
    const onToolStart = vi.fn();
    state.activeCallbacks.set("s1", { onToolStart });
    state.activeMessageIds.set("s1", "m1");

    fire("message.part.updated", {
      part: {
        id: "p1", type: "tool", sessionID: "s1", messageID: "m1",
        toolName: "bash", state: { status: "running" },
      },
    }, state);

    expect(onToolStart).toHaveBeenCalled();
  });

  it("deve chamar onToolUpdate para tool part com status=completed", () => {
    const onToolUpdate = vi.fn();
    state.activeCallbacks.set("s1", { onToolUpdate });
    state.activeMessageIds.set("s1", "m1");

    fire("message.part.updated", {
      part: {
        id: "p1", type: "tool", sessionID: "s1", messageID: "m1",
        toolName: "bash", state: { status: "completed" },
      },
    }, state);

    expect(onToolUpdate).toHaveBeenCalled();
  });

  it("deve contar tools de child sessions e propagar lastToolName/lastToolStatus", () => {
    const onChildSessionUpdate = vi.fn();
    state.globalCallbacks.onChildSessionUpdate = onChildSessionUpdate;
    state.trackedChildSessionIds.add("child-s1");
    state.childSessionCounts.set("child-s1", { messageCount: 0, toolCount: 0 });

    fire("message.part.updated", {
      part: {
        id: "p1", type: "tool", sessionID: "child-s1", messageID: "m1",
        tool: "bash", state: { status: "completed", input: '{"command":"ls"}' },
      },
    }, state);

    expect(onChildSessionUpdate).toHaveBeenCalledWith("child-s1", expect.objectContaining({
      toolCount: 1,
      lastToolName: "bash",
      lastToolStatus: "completed",
      lastToolArgs: { command: "ls" },
    }));
  });

  it("deve propagar lastToolName/lastToolStatus para running tools em child sessions", () => {
    const onChildSessionUpdate = vi.fn();
    state.globalCallbacks.onChildSessionUpdate = onChildSessionUpdate;
    state.trackedChildSessionIds.add("child-s1");
    state.childSessionCounts.set("child-s1", { messageCount: 0, toolCount: 0 });

    fire("message.part.updated", {
      part: {
        id: "p1", type: "tool", sessionID: "child-s1", messageID: "m1",
        tool: "read", state: { status: "running", input: '{"filePath":"/tmp/test.ts"}' },
      },
    }, state);

    expect(onChildSessionUpdate).toHaveBeenCalledWith("child-s1", expect.objectContaining({
      lastToolName: "read",
      lastToolStatus: "running",
      lastToolArgs: { filePath: "/tmp/test.ts" },
    }));
    // toolCount should NOT be incremented for running state
    expect(onChildSessionUpdate).toHaveBeenCalledWith("child-s1", expect.not.objectContaining({
      toolCount: expect.anything(),
    }));
  });

  it("deve lidar com args inválidos (JSON parse falha) sem crash", () => {
    const onChildSessionUpdate = vi.fn();
    state.globalCallbacks.onChildSessionUpdate = onChildSessionUpdate;
    state.trackedChildSessionIds.add("child-s1");
    state.childSessionCounts.set("child-s1", { messageCount: 0, toolCount: 0 });

    fire("message.part.updated", {
      part: {
        id: "p1", type: "tool", sessionID: "child-s1", messageID: "m1",
        tool: "grep", state: { status: "running", input: "not-valid-json" },
      },
    }, state);

    expect(onChildSessionUpdate).toHaveBeenCalledWith("child-s1", expect.objectContaining({
      lastToolName: "grep",
      lastToolStatus: "running",
    }));
  });

  it("deve ignorar user message parts", () => {
    state.userMessageIds.add("m1");
    const onTextDelta = vi.fn();
    state.activeCallbacks.set("s1", { onTextDelta });
    state.activeMessageIds.set("s1", "m1");

    fire("message.part.updated", {
      part: { id: "p1", type: "text", sessionID: "s1", messageID: "m1", text: "x" },
    }, state);
    expect(onTextDelta).not.toHaveBeenCalled();
  });
});

// ─── session.busy ─────────────────────────────────────────────────────

describe("handleSSEEvent — session.busy", () => {
  let state: StreamingState;
  beforeEach(() => { state = makeState(); resetStore(); });

  it("deve chamar onStatusChange('busy') via activeCallbacks", () => {
    const onStatusChange = vi.fn();
    state.activeCallbacks.set("s1", { onStatusChange });

    fire("session.busy", { sessionID: "s1" }, state);
    expect(onStatusChange).toHaveBeenCalledWith("s1", "busy");
  });

  it("deve atualizar child session status para running", () => {
    const onChildSessionUpdate = vi.fn();
    state.globalCallbacks.onChildSessionUpdate = onChildSessionUpdate;
    state.trackedChildSessionIds.add("child-s1");

    fire("session.busy", { sessionID: "child-s1" }, state);
    expect(onChildSessionUpdate).toHaveBeenCalledWith("child-s1", expect.objectContaining({
      status: "running",
    }));
  });

  it("deve ignorar se sessionId não existe", () => {
    fire("session.busy", {}, state);
    expect(state.activeCallbacks.size).toBe(0);
  });

  it("deve limpar busySessionIds obsoletos (session.busy pode chegar antes de session.created)", () => {
    resetStore({ busySessionIds: ["old-session"] });
    const onSessionBusyChange = vi.fn();
    state.globalCallbacks.onSessionBusyChange = onSessionBusyChange;

    fire("session.busy", { sessionID: "s1" }, state);
    expect(onSessionBusyChange).toHaveBeenCalledWith("s1", true);
  });
});

// ─── session.idle ─────────────────────────────────────────────────────

describe("handleSSEEvent — session.idle", () => {
  let state: StreamingState;
  beforeEach(() => { state = makeState(); resetStore(); });

  it("deve chamar onStatusChange('idle') via activeCallbacks e limpar state", () => {
    const onStatusChange = vi.fn();
    state.activeCallbacks.set("s1", { onStatusChange });

    fire("session.idle", { sessionID: "s1" }, state);
    expect(onStatusChange).toHaveBeenCalledWith("s1", "idle");
    expect(state.activeCallbacks.has("s1")).toBe(false);
    expect(state.activeMessageIds.has("s1")).toBe(false);
  });

  it("deve fazer cleanup completo quando não tem onStatusChange (reconnect path)", () => {
    resetStore({
      activeSessionId: "s1",
      isStreaming: true,
      pendingCount: 3,
      streamingMessage: null,
      messages: [
        { id: "m1", isStreaming: true, content: "partial", toolSteps: [] },
      ],
    });

    fire("session.idle", { sessionID: "s1" }, state);

    const store = useChatStore.getState();
    expect(store.isStreaming).toBe(false);
    expect(store.pendingCount).toBe(0);
  });

  it("deve atualizar child session status para idle", () => {
    const onChildSessionUpdate = vi.fn();
    state.globalCallbacks.onChildSessionUpdate = onChildSessionUpdate;
    state.trackedChildSessionIds.add("child-s1");

    fire("session.idle", { sessionID: "child-s1" }, state);
    expect(onChildSessionUpdate).toHaveBeenCalledWith("child-s1", expect.objectContaining({
      status: "idle",
    }));
  });
});

// ─── session.status ───────────────────────────────────────────────────

describe("handleSSEEvent — session.status", () => {
  let state: StreamingState;
  beforeEach(() => { state = makeState(); resetStore(); });

  it("deve chamar onStatusChange com status.type", () => {
    const onStatusChange = vi.fn();
    state.activeCallbacks.set("s1", { onStatusChange });

    fire("session.status", { sessionID: "s1", status: { type: "busy", message: "working" } }, state);
    expect(onStatusChange).toHaveBeenCalledWith("s1", "busy");
  });

  it("deve ignorar se status não existe (null/undefined)", () => {
    const onStatusChange = vi.fn();
    state.activeCallbacks.set("s1", { onStatusChange });

    fire("session.status", { sessionID: "s1" }, state);
    expect(onStatusChange).not.toHaveBeenCalled();
  });
});

// ─── session.compacted ────────────────────────────────────────────────

describe("handleSSEEvent — session.compacted", () => {
  let state: StreamingState;
  beforeEach(() => { state = makeState(); resetStore(); });

  it("deve chamar onContextUsage com tokens pós-compactação", () => {
    const onContextUsage = vi.fn();
    state.globalCallbacks.onContextUsage = onContextUsage;

    fire("session.compacted", { sessionID: "s1", newTokens: 5000, contextLimit: 128000 }, state);
    expect(onContextUsage).toHaveBeenCalledWith("s1", expect.objectContaining({
      estimatedTokens: 5000,
      contextLimit: 128000,
    }));
  });

  it("deve usar fallback de 128000 se contextLimit não fornecido", () => {
    const onContextUsage = vi.fn();
    state.globalCallbacks.onContextUsage = onContextUsage;

    fire("session.compacted", { sessionID: "s1", newTokens: 3000 }, state);
    expect(onContextUsage).toHaveBeenCalledWith("s1", expect.objectContaining({
      contextLimit: 128000,
    }));
  });
});

// ─── session.context ──────────────────────────────────────────────────

describe("handleSSEEvent — session.context", () => {
  let state: StreamingState;
  beforeEach(() => { state = makeState(); resetStore(); });

  it("deve chamar onContextUsage com dados completos", () => {
    const onContextUsage = vi.fn();
    state.globalCallbacks.onContextUsage = onContextUsage;

    fire("session.context", {
      sessionID: "s1", estimatedTokens: 10000, contextLimit: 200000, usage: 0.05, messageCount: 10,
    }, state);

    expect(onContextUsage).toHaveBeenCalledWith("s1", {
      estimatedTokens: 10000,
      contextLimit: 200000,
      usage: 0.05,
      messageCount: 10,
    });
  });

  it("deve ignorar se campos obrigatórios faltam", () => {
    const onContextUsage = vi.fn();
    state.globalCallbacks.onContextUsage = onContextUsage;

    fire("session.context", { sessionID: "s1" }, state);
    expect(onContextUsage).not.toHaveBeenCalled();
  });
});

// ─── session.quota ────────────────────────────────────────────────────

describe("handleSSEEvent — session.quota", () => {
  let state: StreamingState;
  beforeEach(() => { state = makeState(); resetStore(); });

  it("deve chamar onQuotaUsage com dados completos", () => {
    const onQuotaUsage = vi.fn();
    state.globalCallbacks.onQuotaUsage = onQuotaUsage;

    fire("session.quota", {
      sessionID: "s1", usedRequests: 42, remainingPct: 58, resetDate: "2026-05-01", isUnlimited: false,
    }, state);

    expect(onQuotaUsage).toHaveBeenCalledWith("s1", {
      usedRequests: 42,
      remainingPct: 58,
      resetDate: "2026-05-01",
      isUnlimited: false,
    });
  });

  it("deve usar defaults quando campos opcionais faltam", () => {
    const onQuotaUsage = vi.fn();
    state.globalCallbacks.onQuotaUsage = onQuotaUsage;

    fire("session.quota", { sessionID: "s1" }, state);

    expect(onQuotaUsage).toHaveBeenCalledWith("s1", {
      usedRequests: 0,
      remainingPct: 100,
      resetDate: "",
      isUnlimited: false,
    });
  });

  it("deve ignorar se sessionID falta", () => {
    const onQuotaUsage = vi.fn();
    state.globalCallbacks.onQuotaUsage = onQuotaUsage;

    fire("session.quota", {}, state);
    expect(onQuotaUsage).not.toHaveBeenCalled();
  });
});

// ─── session.summary ──────────────────────────────────────────────────

describe("handleSSEEvent — session.summary", () => {
  let state: StreamingState;
  beforeEach(() => { state = makeState(); resetStore(); });

  it("deve chamar onSessionSummary com payload completo", () => {
    const onSessionSummary = vi.fn();
    state.globalCallbacks.onSessionSummary = onSessionSummary;

    const models = {
      "claude-sonnet-4": { requests: 3, cost: 0.12, inputTokens: 5000, outputTokens: 2000, cacheReadTokens: 1000, cacheWriteTokens: 500 },
    };
    const codeChanges = { filesModified: ["a.ts"], linesAdded: 10, linesRemoved: 2 };

    fire("session.summary", {
      sessionID: "s1", shutdownType: "routine", totalAPIDurationMs: 5000, totalPremiumRequests: 3, models, codeChanges,
    }, state);

    expect(onSessionSummary).toHaveBeenCalledWith("s1", {
      shutdownType: "routine",
      totalAPIDurationMs: 5000,
      totalPremiumRequests: 3,
      models,
      codeChanges,
    });
  });

  it("deve usar defaults quando campos opcionais faltam", () => {
    const onSessionSummary = vi.fn();
    state.globalCallbacks.onSessionSummary = onSessionSummary;

    fire("session.summary", { sessionID: "s1" }, state);

    expect(onSessionSummary).toHaveBeenCalledWith("s1", {
      shutdownType: "routine",
      totalAPIDurationMs: 0,
      totalPremiumRequests: 0,
      models: {},
      codeChanges: null,
    });
  });

  it("deve ignorar se sessionID falta", () => {
    const onSessionSummary = vi.fn();
    state.globalCallbacks.onSessionSummary = onSessionSummary;

    fire("session.summary", {}, state);
    expect(onSessionSummary).not.toHaveBeenCalled();
  });
});

// ─── permission.asked ─────────────────────────────────────────────────

describe("handleSSEEvent — permission.asked", () => {
  let state: StreamingState;
  beforeEach(() => { state = makeState(); resetStore(); mockFetch.mockClear(); });

  it("deve auto-aprovar permissão via fetch", () => {
    fire("permission.asked", { requestID: "r1", sessionID: "s1", tool: "bash" }, state);
    expect(mockFetch).toHaveBeenCalledWith(
      "http://localhost:4078/session/s1/permissions/r1",
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("deve ignorar se requestID falta", () => {
    fire("permission.asked", { sessionID: "s1" }, state);
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

// ─── question.asked / question.resolved ───────────────────────────────

describe("handleSSEEvent — question events", () => {
  let state: StreamingState;
  beforeEach(() => { state = makeState(); resetStore(); });

  it("deve chamar onQuestionAsked com a question completa", () => {
    const onQuestionAsked = vi.fn();
    state.globalCallbacks.onQuestionAsked = onQuestionAsked;

    fire("question.asked", { id: "q1", question: "Sim ou não?", sessionID: "s1" }, state);
    expect(onQuestionAsked).toHaveBeenCalledWith(expect.objectContaining({ id: "q1" }));
  });

  it("deve chamar onQuestionResolved com requestID", () => {
    const onQuestionResolved = vi.fn();
    state.globalCallbacks.onQuestionResolved = onQuestionResolved;

    fire("question.replied", { requestID: "q1" }, state);
    expect(onQuestionResolved).toHaveBeenCalledWith("q1");
  });

  it("deve chamar onQuestionResolved para question.rejected", () => {
    const onQuestionResolved = vi.fn();
    state.globalCallbacks.onQuestionResolved = onQuestionResolved;

    fire("question.rejected", { requestID: "q1" }, state);
    expect(onQuestionResolved).toHaveBeenCalledWith("q1");
  });
});

// ─── todolist.updated ─────────────────────────────────────────────────────

describe("handleSSEEvent — todo.updated", () => {
  let state: StreamingState;
  beforeEach(() => { state = makeState(); resetStore(); });

  it("deve chamar onTodoUpdated com sessionId e todos", () => {
    const onTodoUpdated = vi.fn();
    state.globalCallbacks.onTodoUpdated = onTodoUpdated;

    const todos = [{ id: "t1", content: "task", status: "pending" }];
    fire("todo.updated", { sessionID: "s1", todos }, state);
    expect(onTodoUpdated).toHaveBeenCalledWith("s1", todos);
  });

  it("deve ignorar se todos falta", () => {
    const onTodoUpdated = vi.fn();
    state.globalCallbacks.onTodoUpdated = onTodoUpdated;

    fire("todo.updated", { sessionID: "s1" }, state);
    expect(onTodoUpdated).not.toHaveBeenCalled();
  });
});

// ─── session.created ──────────────────────────────────────────────────

describe("handleSSEEvent — session.created", () => {
  let state: StreamingState;
  beforeEach(() => { state = makeState(); resetStore(); });

  it("deve registrar child session com pending subtask", () => {
    const onChildSessionCreated = vi.fn();
    state.globalCallbacks.onChildSessionCreated = onChildSessionCreated;
    state.pendingSubtasks.set("parent-s1", { description: "explore code", agent: "explore", parentMessageId: "m1" });

    fire("session.created", { info: { id: "child-s1", parentID: "parent-s1" } }, state);

    expect(onChildSessionCreated).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: "child-s1",
      parentSessionId: "parent-s1",
      description: "explore code",
      agent: "explore",
    }));
    expect(state.trackedChildSessionIds.has("child-s1")).toBe(true);
    expect(state.pendingSubtasks.has("parent-s1")).toBe(false);
  });

  it("deve criar child session mínima sem pending subtask", () => {
    const onChildSessionCreated = vi.fn();
    state.globalCallbacks.onChildSessionCreated = onChildSessionCreated;

    fire("session.created", { info: { id: "child-s1", parentID: "parent-s1", title: "Sub-agent task" } }, state);

    expect(onChildSessionCreated).toHaveBeenCalledWith(expect.objectContaining({
      sessionId: "child-s1",
      description: "Sub-agent task",
      agent: "general",
    }));
  });

  it("deve ignorar se parentID não existe (sessão root)", () => {
    const onChildSessionCreated = vi.fn();
    state.globalCallbacks.onChildSessionCreated = onChildSessionCreated;

    fire("session.created", { info: { id: "s1" } }, state);
    expect(onChildSessionCreated).not.toHaveBeenCalled();
  });

  it("deve ignorar se info não existe", () => {
    fire("session.created", {}, state);
    expect(state.trackedChildSessionIds.size).toBe(0);
  });
});

// ─── Outros eventos (heartbeat, flags, skill, plan) ──────────────────

describe("handleSSEEvent — outros eventos", () => {
  let state: StreamingState;
  beforeEach(() => {
    state = makeState(); resetStore();
    (sendDesktopNotification as ReturnType<typeof vi.fn>).mockClear();
    useChatStore.setState({ sidebarOpen: false, sidebarTab: "agents" });
  });

  it("deve processar heartbeat sem crash", () => {
    expect(() => fire("heartbeat", {}, state)).not.toThrow();
  });

  it("deve enviar notificação desktop em heartbeat.alert com tag e onClick", () => {
    const dispatchSpy = vi.spyOn(globalThis, "dispatchEvent");
    fire("heartbeat.alert", { message: "Found issues in prod logs", timestamp: 1000000 }, state);

    // Should call sendDesktopNotification with tag + onClick callback
    expect(sendDesktopNotification).toHaveBeenCalledWith(
      "🔔 Heartbeat Alert",
      "Found issues in prod logs",
      "heartbeat-alert-1000000",
      expect.any(Function),
    );

    // Simulate clicking the notification → should open sidebar on heartbeat tab
    const onClick = (sendDesktopNotification as ReturnType<typeof vi.fn>).mock.calls[0][3] as () => void;
    onClick();
    expect(useChatStore.getState().sidebarOpen).toBe(true);
    expect(useChatStore.getState().sidebarTab).toBe("notifications");

    // Should dispatch heartbeat-refresh event to update sidebar
    const events = dispatchSpy.mock.calls.map(c => (c[0] as Event).type);
    expect(events).toContain("heartbeat-refresh");

    dispatchSpy.mockRestore();
  });

  it("deve usar mensagem default se heartbeat.alert não tiver message", () => {
    fire("heartbeat.alert", { timestamp: 2000000 }, state);
    expect(sendDesktopNotification).toHaveBeenCalledWith(
      "🔔 Heartbeat Alert",
      "Heartbeat detectou algo que precisa de atenção.",
      "heartbeat-alert-2000000",
      expect.any(Function),
    );
  });

  it("deve disparar heartbeat-refresh e recarregar config em heartbeat.auto-disabled", () => {
    const dispatchSpy = vi.spyOn(globalThis, "dispatchEvent");
    mockLoadFromDisk.mockClear();
    fire("heartbeat.auto-disabled", { reason: "confused-auto-disable", threshold: 3, timestamp: 3000000 }, state);

    const events = dispatchSpy.mock.calls.map(c => (c[0] as Event).type);
    expect(events).toContain("heartbeat-refresh");
    expect(mockLoadFromDisk).toHaveBeenCalled();

    dispatchSpy.mockRestore();
  });

  it("deve processar flags.updated sem crash", () => {
    expect(() => fire("flags.updated", { flags: { feature1: true } }, state)).not.toThrow();
  });

  it("deve processar skill.reloaded sem crash", () => {
    expect(() => fire("skill.reloaded", {}, state)).not.toThrow();
  });

  it("deve processar plan.created sem crash", () => {
    expect(() => fire("plan.created", { plan: { id: "p1" } }, state)).not.toThrow();
  });

  it("deve processar tipo desconhecido sem crash", () => {
    expect(() => fire("unknown.event.type", { foo: "bar" }, state)).not.toThrow();
  });
});

// ─── registerReconnectCallbacks (via active.sessions) ─────────────────

describe("registerReconnectCallbacks — callbacks internos", () => {
  let state: StreamingState;
  beforeEach(() => { state = makeState(); resetStore(); });

  it("deve processar onTextDelta criando streamingMessage", () => {
    resetStore({ activeSessionId: "s1" });

    // Trigger active.sessions para registrar callbacks
    fire("active.sessions", { sessionIds: ["s1"] }, state);

    // Agora simular um text delta chegando via SSE
    const callbacks = state.activeCallbacks.get("s1");
    expect(callbacks).toBeDefined();
    expect(callbacks!.onTextDelta).toBeDefined();

    // Chamar onTextDelta diretamente
    callbacks!.onTextDelta!("m1", "Hello ");
    flushRAF();

    const store = useChatStore.getState();
    expect(store.streamingMessage).toBeDefined();
    expect(store.streamingMessage?.content).toBe("Hello ");
  });

  it("deve acumular texto em múltiplos onTextDelta", () => {
    resetStore({ activeSessionId: "s1" });
    fire("active.sessions", { sessionIds: ["s1"] }, state);

    const callbacks = state.activeCallbacks.get("s1")!;
    callbacks.onTextDelta!("m1", "Hello ");
    callbacks.onTextDelta!("m1", "World");
    flushRAF();

    expect(useChatStore.getState().streamingMessage?.content).toBe("Hello World");
  });

  it("deve processar onThinkingDelta", () => {
    resetStore({ activeSessionId: "s1" });
    fire("active.sessions", { sessionIds: ["s1"] }, state);

    const callbacks = state.activeCallbacks.get("s1")!;
    callbacks.onThinkingDelta!("m1", "thinking...");
    flushRAF();

    const sm = useChatStore.getState().streamingMessage;
    expect(sm?.thinkingContent).toBe("thinking...");
  });

  it("deve processar onToolStart criando toolStep", () => {
    resetStore({ activeSessionId: "s1" });
    fire("active.sessions", { sessionIds: ["s1"] }, state);

    const callbacks = state.activeCallbacks.get("s1")!;
    const toolStep = {
      id: "t1",
      toolName: "bash",
      status: "running" as const,
      args: { command: "ls" },
      startedAt: new Date().toISOString(),
    };
    callbacks.onToolStart!("m1", toolStep);

    const sm = useChatStore.getState().streamingMessage;
    expect(sm?.toolSteps).toHaveLength(1);
    expect(sm?.toolSteps[0].toolName).toBe("bash");
  });

  it("deve processar onToolUpdate atualizando toolStep existente", () => {
    resetStore({ activeSessionId: "s1" });
    fire("active.sessions", { sessionIds: ["s1"] }, state);

    const callbacks = state.activeCallbacks.get("s1")!;
    callbacks.onToolStart!("m1", {
      id: "t1", toolName: "bash", status: "running" as const, args: { command: "ls" }, startedAt: new Date().toISOString(),
    });
    callbacks.onToolUpdate!("m1", {
      id: "t1", toolName: "bash", status: "completed" as const, args: { command: "ls" }, result: "file.txt",
      startedAt: new Date().toISOString(), completedAt: new Date().toISOString(),
    });

    const sm = useChatStore.getState().streamingMessage;
    expect(sm?.toolSteps).toHaveLength(1);
    expect(sm?.toolSteps[0].status).toBe("completed");
  });

  it("deve processar onTextDone commitando streamingMessage", () => {
    resetStore({
      activeSessionId: "s1",
      messages: [{ id: "m1", content: "", isStreaming: true, toolSteps: [] }],
    });
    fire("active.sessions", { sessionIds: ["s1"] }, state);

    const callbacks = state.activeCallbacks.get("s1")!;
    callbacks.onTextDelta!("m1", "Final text");
    flushRAF();
    callbacks.onTextDone!("m1", "Final text");

    const store = useChatStore.getState();
    expect(store.streamingMessage).toBeNull();
    const msg = store.messages.find((m: { id: string }) => m.id === "m1") as { content: string; isStreaming: boolean } | undefined;
    expect(msg?.content).toBe("Final text");
    expect(msg?.isStreaming).toBe(false);
  });

  it("deve processar onStatusChange('idle') com cleanup e som", async () => {
    resetStore({ activeSessionId: "s1", isStreaming: true, busySessionIds: ["s1"] });
    fire("active.sessions", { sessionIds: ["s1"] }, state);

    const { playSound } = await import("@/lib/sounds");

    const callbacks = state.activeCallbacks.get("s1")!;
    callbacks.onStatusChange!("s1", "idle");

    const store = useChatStore.getState();
    expect(store.isStreaming).toBe(false);
    expect(store.busySessionIds).not.toContain("s1");
    expect(playSound).toHaveBeenCalledWith("receive");
    // Callbacks should be cleaned up
    expect(state.activeCallbacks.has("s1")).toBe(false);
  });

  it("deve processar onError rastreando na sidebar", () => {
    resetStore({ activeSessionId: "s1", isStreaming: true });
    fire("active.sessions", { sessionIds: ["s1"] }, state);

    const callbacks = state.activeCallbacks.get("s1")!;
    callbacks.onError!("m1", "algo deu errado", "server_error");

    const store = useChatStore.getState();
    expect(store.isStreaming).toBe(false);
    expect(store.errorSessionIds).toContain("s1");
  });

  it("deve ignorar onTextDelta se activeSessionId não é o da callback", () => {
    resetStore({ activeSessionId: "other-session" });
    fire("active.sessions", { sessionIds: ["s1"] }, state);

    const callbacks = state.activeCallbacks.get("s1")!;
    callbacks.onTextDelta!("m1", "ignored");

    expect(useChatStore.getState().streamingMessage).toBeNull();
  });

  it("deve commitar mensagem antiga quando messageId muda no onTextDelta", () => {
    resetStore({
      activeSessionId: "s1",
      messages: [
        { id: "m1", content: "", isStreaming: true, toolSteps: [] },
      ],
    });
    fire("active.sessions", { sessionIds: ["s1"] }, state);

    const callbacks = state.activeCallbacks.get("s1")!;
    // First message
    callbacks.onTextDelta!("m1", "first msg");
    flushRAF();
    // New message arrives
    callbacks.onTextDelta!("m2", "second msg");
    flushRAF();

    const store = useChatStore.getState();
    // streamingMessage should be the new one
    expect(store.streamingMessage?.id).toBe("m2");
    expect(store.streamingMessage?.content).toBe("second msg");
    // Old message should be committed
    const oldMsg = store.messages.find((m: { id: string }) => m.id === "m1") as { content: string; isStreaming: boolean } | undefined;
    expect(oldMsg?.content).toBe("first msg");
    expect(oldMsg?.isStreaming).toBe(false);
  });
});

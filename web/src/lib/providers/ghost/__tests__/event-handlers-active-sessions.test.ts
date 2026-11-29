/**
 * Testes para handleSSEEvent — foco no handler de "active.sessions".
 *
 * Valida que:
 * - onSessionBusyChange é chamado para as sessões recebidas
 * - busySessionIds é reconciliado (sessões stale são limpas)
 * - Callbacks de reconexão são registrados para sessões ativas
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { create } from "zustand";

// ── Mocks de stores externos (necessários pela importação em event-handlers) ──
vi.mock("@/store/plansStore", () => ({
  usePlansStore: { getState: () => ({ handlePlanEvent: vi.fn() }) },
}));
vi.mock("@/store/skillsStore", () => ({
  useSkillsStore: { getState: () => ({ setSuggestion: vi.fn() }) },
}));
vi.mock("@/store/flagsStore", () => ({
  useFlagsStore: { getState: () => ({ setFlags: vi.fn() }) },
}));
vi.mock("@/store/connectionStore", () => ({
  useConnectionStore: { getState: () => ({ onHeartbeat: vi.fn() }) },
}));
vi.mock("@/store/debugStore", () => ({
  useDebugStore: { getState: () => ({ push: vi.fn() }) },
  classifySSEEvent: vi.fn(() => ({ kind: "system", summary: "" })),
}));

// ── Mock do chatStore com zustand real (mínimo) ──
// A factory do vi.mock é hoisted, então usamos create() inline dentro dela.

vi.mock("@/store/chatStore", async () => {
   
  const { create: createStore } = await vi.importActual<typeof import('zustand')>("zustand");
  return {
    useChatStore: createStore(() => ({
      busySessionIds: [] as string[],
      activeSessionId: null as string | null,
      isStreaming: false,
      messages: [] as unknown[],
      streamingMessage: null,
      pendingCount: 0,
      retryInfo: null,
      loadMessages: vi.fn().mockResolvedValue(undefined),
    })),
  };
});

vi.mock("@/store/chat/helpers", () => ({
  setSuppressLoadMessages: vi.fn(),
}));

vi.mock("@/lib/sounds", () => ({
  playSound: vi.fn(),
}));

import { handleSSEEvent } from "../event-handlers";
import { StreamingState } from "../streaming-state";
import type { GhostProviderConfig } from "../types";
// Importar o mock para acessar getState/setState
import { useChatStore } from "@/store/chatStore";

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

function resetChatStore(overrides: Record<string, unknown> = {}) {
  useChatStore.setState({
    busySessionIds: [],
    activeSessionId: null,
    isStreaming: false,
    messages: [],
    streamingMessage: null,
    pendingCount: 0,
    retryInfo: null,
    loadMessages: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  });
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe("handleSSEEvent — active.sessions", () => {
  let state: StreamingState;

  beforeEach(() => {
    state = makeState();
    resetChatStore();
  });

  it("deve chamar onSessionBusyChange(true) para cada sessão recebida", () => {
    const onSessionBusyChange = vi.fn();
    state.globalCallbacks.onSessionBusyChange = onSessionBusyChange;

    handleSSEEvent(
      { type: "active.sessions", properties: { sessionIds: ["s1", "s2"] } },
      state,
      dummyConfig,
      dummyHeaders,
    );

    expect(onSessionBusyChange).toHaveBeenCalledWith("s1", true);
    expect(onSessionBusyChange).toHaveBeenCalledWith("s2", true);
    expect(onSessionBusyChange).toHaveBeenCalledTimes(2);
  });

  it("deve adicionar sessões ativas a busySessionIds no chatStore", () => {
    handleSSEEvent(
      { type: "active.sessions", properties: { sessionIds: ["s1", "s2"] } },
      state,
      dummyConfig,
      dummyHeaders,
    );

    const { busySessionIds } = useChatStore.getState();
    expect(busySessionIds).toContain("s1");
    expect(busySessionIds).toContain("s2");
  });

  it("deve reconciliar busySessionIds — remover sessões stale que não estão na lista do servidor", () => {
    // Situação: s-old estava marcada como busy no frontend, mas o servidor
    // só reporta s1 como ativa → s-old deve ser removida
    resetChatStore({ busySessionIds: ["s-old", "s-stale"] });

    handleSSEEvent(
      { type: "active.sessions", properties: { sessionIds: ["s1"] } },
      state,
      dummyConfig,
      dummyHeaders,
    );

    const { busySessionIds } = useChatStore.getState();
    expect(busySessionIds).toContain("s1");
    expect(busySessionIds).not.toContain("s-old");
    expect(busySessionIds).not.toContain("s-stale");
  });

  it("deve chamar onSessionBusyChange(false) para sessões stale removidas", () => {
    const onSessionBusyChange = vi.fn();
    state.globalCallbacks.onSessionBusyChange = onSessionBusyChange;
    resetChatStore({ busySessionIds: ["s-old"] });

    handleSSEEvent(
      { type: "active.sessions", properties: { sessionIds: ["s1"] } },
      state,
      dummyConfig,
      dummyHeaders,
    );

    // s1 marcada como busy
    expect(onSessionBusyChange).toHaveBeenCalledWith("s1", true);
    // s-old desmarcada como busy
    expect(onSessionBusyChange).toHaveBeenCalledWith("s-old", false);
  });

  it("deve registrar callbacks de reconexão para sessões ativas", () => {
    handleSSEEvent(
      { type: "active.sessions", properties: { sessionIds: ["s1"] } },
      state,
      dummyConfig,
      dummyHeaders,
    );

    expect(state.activeCallbacks.has("s1")).toBe(true);
  });

  it("não deve sobrescrever callbacks existentes ao registrar reconexão", () => {
    const existingCallback = { onTextDelta: vi.fn() };
    state.activeCallbacks.set("s1", existingCallback);

    handleSSEEvent(
      { type: "active.sessions", properties: { sessionIds: ["s1"] } },
      state,
      dummyConfig,
      dummyHeaders,
    );

    // Deve manter o callback original
    expect(state.activeCallbacks.get("s1")).toBe(existingCallback);
  });

  it("deve ignorar evento sem sessionIds", () => {
    const onSessionBusyChange = vi.fn();
    state.globalCallbacks.onSessionBusyChange = onSessionBusyChange;

    handleSSEEvent(
      { type: "active.sessions", properties: {} },
      state,
      dummyConfig,
      dummyHeaders,
    );

    expect(onSessionBusyChange).not.toHaveBeenCalled();
  });

  it("deve manter sessão que está tanto no frontend quanto no servidor", () => {
    resetChatStore({ busySessionIds: ["s1", "s-old"] });

    handleSSEEvent(
      { type: "active.sessions", properties: { sessionIds: ["s1", "s2"] } },
      state,
      dummyConfig,
      dummyHeaders,
    );

    const { busySessionIds } = useChatStore.getState();
    expect(busySessionIds).toContain("s1");
    expect(busySessionIds).toContain("s2");
    expect(busySessionIds).not.toContain("s-old");
    expect(busySessionIds).toHaveLength(2);
  });

  it("deve lidar com lista vazia do servidor — remover todos os busy", () => {
    resetChatStore({ busySessionIds: ["s1", "s2"] });

    handleSSEEvent(
      { type: "active.sessions", properties: { sessionIds: [] } },
      state,
      dummyConfig,
      dummyHeaders,
    );

    const { busySessionIds } = useChatStore.getState();
    expect(busySessionIds).toHaveLength(0);
  });
});

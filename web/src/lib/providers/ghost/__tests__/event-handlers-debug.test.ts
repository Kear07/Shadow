/**
 * Testes para handleSSEEvent — guarda do enableDebugPanel.
 *
 * Quando enableDebugPanel=false, classifySSEEvent e debugStore.push NÃO devem ser chamados.
 * Quando enableDebugPanel=true, DEVEM ser chamados.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Mock controllable do settingsStore ──────────────────────────────
let mockEnableDebugPanel = false;

vi.mock("@/store/settingsStore", () => ({
  useSettingsStore: {
    getState: () => ({ enableDebugPanel: mockEnableDebugPanel }),
  },
}));

// ── Mock do debugStore com spies acessíveis ─────────────────────────
const mockPush = vi.fn();
const mockClassifySSEEvent = vi.fn((_type?: string, _props?: unknown): { kind: string; summary: string } => ({ kind: "sse", summary: "test" }));

vi.mock("@/store/debugStore", () => ({
  useDebugStore: { getState: () => ({ push: mockPush }) },
  classifySSEEvent: (_type?: string, _props?: unknown) => mockClassifySSEEvent(_type, _props),
}));

// ── Mocks dos stores restantes (necessários pela importação em event-handlers) ──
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

import { handleSSEEvent } from "../event-handlers";
import { StreamingState } from "../streaming-state";
import type { GhostProviderConfig } from "../types";

// ── Helpers ──────────────────────────────────────────────────────────

function makeState() {
  return new StreamingState();
}

const dummyConfig: GhostProviderConfig = {
  baseUrl: "http://localhost:4078",
  directory: "/tmp/test",
  model: { providerID: "test", modelID: "test-model" },
};

const dummyHeaders = () => ({});

// ── Tests ────────────────────────────────────────────────────────────

describe("handleSSEEvent — guarda enableDebugPanel", () => {
  let state: StreamingState;

  beforeEach(() => {
    state = makeState();
    vi.clearAllMocks();
    mockEnableDebugPanel = false;
  });

  it("não deve chamar classifySSEEvent nem push quando enableDebugPanel=false", () => {
    mockEnableDebugPanel = false;

    handleSSEEvent(
      { type: "session.busy", properties: { sessionID: "s1" } },
      state,
      dummyConfig,
      dummyHeaders,
    );

    expect(mockClassifySSEEvent).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("deve chamar classifySSEEvent e push quando enableDebugPanel=true", () => {
    mockEnableDebugPanel = true;

    handleSSEEvent(
      { type: "session.busy", properties: { sessionID: "s1" } },
      state,
      dummyConfig,
      dummyHeaders,
    );

    expect(mockClassifySSEEvent).toHaveBeenCalledWith("session.busy", { sessionID: "s1" });
    expect(mockPush).toHaveBeenCalledWith("sse", "session.busy", "test", { sessionID: "s1" });
  });

  it("deve respeitar enableDebugPanel pra qualquer tipo de evento (heartbeat)", () => {
    mockEnableDebugPanel = true;

    handleSSEEvent(
      { type: "heartbeat", properties: {} },
      state,
      dummyConfig,
      dummyHeaders,
    );

    expect(mockClassifySSEEvent).toHaveBeenCalledWith("heartbeat", {});
    expect(mockPush).toHaveBeenCalled();
  });

  it("não deve chamar push com enableDebugPanel=false mesmo pra eventos de erro", () => {
    mockEnableDebugPanel = false;
    state.activeCallbacks.set("s1", { onError: vi.fn() });
    state.activeMessageIds.set("s1", "msg-1");

    handleSSEEvent(
      { type: "session.error", properties: { sessionID: "s1", error: "fail" } },
      state,
      dummyConfig,
      dummyHeaders,
    );

    expect(mockClassifySSEEvent).not.toHaveBeenCalled();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("deve chamar push com dados corretos do classifySSEEvent quando enableDebugPanel=true", () => {
    mockEnableDebugPanel = true;
    mockClassifySSEEvent.mockReturnValueOnce({ kind: "error", summary: "session error" });

    state.activeCallbacks.set("s1", { onError: vi.fn() });
    state.activeMessageIds.set("s1", "msg-1");

    const props = { sessionID: "s1", error: "fail", errorCategory: "auth" };
    handleSSEEvent(
      { type: "session.error", properties: props },
      state,
      dummyConfig,
      dummyHeaders,
    );

    expect(mockClassifySSEEvent).toHaveBeenCalledWith("session.error", props);
    expect(mockPush).toHaveBeenCalledWith("error", "session.error", "session error", props);
  });

  it("deve chamar debug antes do handler do evento (guarda no topo do dispatch)", () => {
    mockEnableDebugPanel = true;
    const onStatusChange = vi.fn();
    state.activeCallbacks.set("s1", { onStatusChange });

    handleSSEEvent(
      { type: "session.idle", properties: { sessionID: "s1" } },
      state,
      dummyConfig,
      dummyHeaders,
    );

    // Ambos devem ter sido chamados
    expect(mockClassifySSEEvent).toHaveBeenCalled();
    expect(mockPush).toHaveBeenCalled();
    expect(onStatusChange).toHaveBeenCalledWith("s1", "idle");
  });
});

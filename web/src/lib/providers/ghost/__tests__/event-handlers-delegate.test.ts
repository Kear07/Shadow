/**
 * Testes de handleSSEEvent — eventos de delegate (delegate.proposed e delegate.accepted).
 */

import { describe, it, expect, beforeEach, vi } from "vitest";

// ─── Mocks dos stores ──────────────────────────────────────────────

const mockLoadSessions = vi.fn();

vi.mock("@/store/mcpStore", () => ({
  useMCPStore: { getState: () => ({ handleStatusEvent: vi.fn() }) },
}));

vi.mock("@/store/plansStore", () => ({
  usePlansStore: { getState: () => ({ fetchPlans: vi.fn() }) },
}));

vi.mock("@/store/skillsStore", () => ({
  useSkillsStore: { getState: () => ({ fetchSkills: vi.fn() }) },
}));

vi.mock("@/store/connectionStore", () => ({
  useConnectionStore: { getState: () => ({ onHeartbeat: vi.fn() }) },
}));

vi.mock("@/store/debugStore", () => ({
  useDebugStore: { getState: () => ({ push: vi.fn() }) },
  classifySSEEvent: () => ({ kind: "info" as const, summary: "test" }),
}));

vi.mock("@/store/chatStore", () => ({
  useChatStore: {
    getState: () => ({ loadSessions: mockLoadSessions }),
    setState: vi.fn(),
  },
}));

import { handleSSEEvent } from "../event-handlers";
import { StreamingState } from "../streaming-state";
import type { GhostProviderConfig, SSEEvent } from "../types";

// ─── Setup ─────────────────────────────────────────────────────────

const config: GhostProviderConfig = {
  baseUrl: "http://127.0.0.1:4070",
  directory: ".",
  model: { providerID: "github-copilot", modelID: "claude-sonnet-4.6" },
};

const getHeaders = () => ({ "x-test": "true" });

let state: StreamingState;

beforeEach(() => {
  vi.clearAllMocks();
  state = new StreamingState();
});

// ─── delegate.proposed ─────────────────────────────────────────────

describe("handleSSEEvent — delegate.proposed", () => {
  it("chama onDelegateProposed quando callback registrado e proposal tem id", () => {
    const onDelegateProposed = vi.fn();
    state.globalCallbacks.onDelegateProposed = onDelegateProposed;

    const event: SSEEvent = {
      type: "delegate.proposed",
      properties: {
        id: "d-123",
        sessionID: "s1",
        agent: { id: "a1", name: "Agent", emoji: "🧪", role: "QA" },
        description: "test task",
        reason: "because",
        prompt: "do something",
      },
    };

    handleSSEEvent(event, state, config, getHeaders);

    expect(onDelegateProposed).toHaveBeenCalledOnce();
    expect(onDelegateProposed).toHaveBeenCalledWith(
      expect.objectContaining({ id: "d-123", description: "test task" }),
    );
  });

  it("não chama callback quando onDelegateProposed não registrado", () => {
    // globalCallbacks.onDelegateProposed is undefined

    const event: SSEEvent = {
      type: "delegate.proposed",
      properties: {
        id: "d-456",
        agent: { id: "a1", name: "Agent", emoji: "🧪" },
        description: "task",
      },
    };

    // Should not throw
    expect(() => handleSSEEvent(event, state, config, getHeaders)).not.toThrow();
  });

  it("não chama callback quando proposal não tem id", () => {
    const onDelegateProposed = vi.fn();
    state.globalCallbacks.onDelegateProposed = onDelegateProposed;

    const event: SSEEvent = {
      type: "delegate.proposed",
      properties: {
        // no id
        agent: { id: "a1", name: "Agent", emoji: "🧪" },
        description: "task",
      },
    };

    handleSSEEvent(event, state, config, getHeaders);

    expect(onDelegateProposed).not.toHaveBeenCalled();
  });
});

// ─── delegate.accepted ─────────────────────────────────────────────

describe("handleSSEEvent — delegate.accepted", () => {
  it("chama loadSessions quando sessionID presente", () => {
    const event: SSEEvent = {
      type: "delegate.accepted",
      properties: {
        sessionID: "new-session-42",
        agent: { id: "a1", name: "Agent", emoji: "🧪" },
        description: "task delegated",
      },
    };

    handleSSEEvent(event, state, config, getHeaders);

    expect(mockLoadSessions).toHaveBeenCalledOnce();
  });

  it("não chama loadSessions quando sessionID ausente", () => {
    const event: SSEEvent = {
      type: "delegate.accepted",
      properties: {
        // no sessionID
        agent: { id: "a1", name: "Agent", emoji: "🧪" },
      },
    };

    handleSSEEvent(event, state, config, getHeaders);

    expect(mockLoadSessions).not.toHaveBeenCalled();
  });
});

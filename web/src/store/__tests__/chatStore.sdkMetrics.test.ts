/**
 * Testes para os campos de SDK metrics no chatStore:
 * - quotaUsage: state + setter
 * - sessionSummary: state + setter
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

// ── Mocks ──────────────────────────────────────────────────────────────────

vi.mock("@/store/providerStore", () => {
  const fakeProvider = {
    getSessionMessages: vi.fn().mockResolvedValue([]),
    getSessionMessagesPaginated: vi.fn().mockResolvedValue({ messages: [], hasMore: false, total: 0 }),
    destroy: vi.fn(),
    id: "ghost",
    name: "Ghost",
    sendMessage: vi.fn(),
    abort: vi.fn(),
    createSession: vi.fn().mockResolvedValue({ id: "new", title: "" }),
    deleteSession: vi.fn(),
    setGlobalCallbacks: vi.fn(),
    updateDirectory: vi.fn(),
  };
  const fakeBridge = {
    ...fakeProvider,
    ai: fakeProvider,
    sessions: { list: vi.fn().mockResolvedValue([]), delete: vi.fn(), rename: vi.fn() },
    config: { get: vi.fn().mockResolvedValue({}), set: vi.fn(), onChanged: vi.fn() },
    env: { getAll: vi.fn().mockResolvedValue({}), get: vi.fn() },
  };
  return {
    getProvider: () => fakeProvider,
    getBridge: () => fakeBridge,
  };
});

vi.mock("@/store/settingsStore", () => ({
  useSettingsStore: {
    getState: () => ({
      selectedModel: "copilot-sdk/claude-sonnet-4",
      agentId: null,
      customPrompt: "",
    }),
  },
}));

vi.mock("@/lib/ghost-url", () => ({ GHOST_URL: "http://localhost:4077" }));

import { useChatStore } from "@/store/chatStore";

beforeEach(() => {
  useChatStore.setState({
    quotaUsage: null,
    sessionSummary: null,
  });
});

// ── Testes ──────────────────────────────────────────────────────────────

describe("chatStore — SDK metrics fields", () => {
  it("deve inicializar quotaUsage como null", () => {
    expect(useChatStore.getState().quotaUsage).toBeNull();
  });

  it("deve inicializar sessionSummary como null", () => {
    expect(useChatStore.getState().sessionSummary).toBeNull();
  });

  it("deve setar quotaUsage via setQuotaUsage", () => {
    const info = { usedRequests: 42, remainingPct: 58, resetDate: "2026-02-01", isUnlimited: false };
    useChatStore.getState().setQuotaUsage(info);
    expect(useChatStore.getState().quotaUsage).toEqual(info);
  });

  it("deve limpar quotaUsage setando null", () => {
    useChatStore.getState().setQuotaUsage({ usedRequests: 1, remainingPct: 99, resetDate: "", isUnlimited: false });
    useChatStore.getState().setQuotaUsage(null);
    expect(useChatStore.getState().quotaUsage).toBeNull();
  });

  it("deve setar sessionSummary via setSessionSummary", () => {
    const summary = {
      shutdownType: "routine",
      totalAPIDurationMs: 12345,
      totalPremiumRequests: 5,
      models: {},
      codeChanges: null,
    };
    useChatStore.getState().setSessionSummary(summary);
    expect(useChatStore.getState().sessionSummary).toEqual(summary);
  });

  it("deve limpar sessionSummary setando null", () => {
    useChatStore.getState().setSessionSummary({ shutdownType: "routine", totalAPIDurationMs: 0, totalPremiumRequests: 0, models: {}, codeChanges: null });
    useChatStore.getState().setSessionSummary(null);
    expect(useChatStore.getState().sessionSummary).toBeNull();
  });
});

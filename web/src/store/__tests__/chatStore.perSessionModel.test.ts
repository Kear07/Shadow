/**
 * Testes do comportamento per-session de modelo:
 *
 * Conceitos chave:
 * - settingsStore.selectedModel = "default global" para novas sessões
 * - Cada sessão guarda seu próprio providerID/modelID
 * - O ModelSelector no header resolve o modelo da sessão ativa diretamente
 * - createSessionWithModel e switchSession NÃO alteram o default global
 *
 * 1. createSessionWithModel cria sessão com provider/model (NÃO altera default global)
 * 2. switchSession NÃO sincroniza selectedModel (header lê direto da sessão)
 * 3. sendMessage usa modelo da sessão ativa ao criar sessão no backend
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import type { SessionListItem } from "@shadow/shared";

// ── Mocks ──────────────────────────────────────────────────────────────────

const mockCreateSession = vi.fn();
const mockSessionsList = vi.fn<() => Promise<SessionListItem[]>>();
const mockSetSelectedModel = vi.fn();

vi.mock("@/store/providerStore", () => {
  const fakeProvider = {
    getSessionMessages: vi.fn().mockResolvedValue([]),
    getSessionMessagesPaginated: vi.fn().mockResolvedValue({
      messages: [],
      hasMore: false,
      total: 0,
    }),
    destroy: vi.fn(),
    id: "ghost",
    name: "Ghost",
    sendMessage: vi.fn(),
    abort: vi.fn(),
    createSession: (...args: unknown[]) => mockCreateSession(...args),
    deleteSession: vi.fn(),
    setGlobalCallbacks: vi.fn(),
    updateDirectory: vi.fn(),
  };
  const fakeBridge = {
    ...fakeProvider,
    ai: fakeProvider,
    sessions: {
      list: (...args: unknown[]) => mockSessionsList(),
      delete: vi.fn(),
      rename: vi.fn(),
    },
    questions: { answer: vi.fn(), reject: vi.fn() },
    config: { read: vi.fn(), update: vi.fn() },
    prompt: {
      getMetaPrompt: () => "",
      getProviderInstructions: () => "",
      getModelListForPrompt: () => "",
      formatMcpServersForPrompt: () => "",
    },
    models: {
      getAll: () => [],
      getDefault: () => ({ id: "test", displayName: "Test", supportsThinking: false }),
      getById: () => undefined,
      getModelListForPrompt: () => "",
    },
    capabilities: { supportsMcp: false, supportsAuth: false, supportsThinking: false, supportsSessionCompact: false },
    mcp: null,
    auth: null,
    getSettingsTabs: () => [],
    setGlobalCallbacks: vi.fn(),
    initialize: vi.fn().mockResolvedValue(true),
  };
  return {
    getActiveBridge: vi.fn(() => fakeBridge),
    ensureBridgeAI: vi.fn(() => fakeProvider),
    useProviderStore: Object.assign(vi.fn(() => ({})), {
      getState: vi.fn(() => ({
        activeProviderId: "ghost",
        providers: { ghost: fakeBridge },
        initialized: true,
      })),
      setState: vi.fn(),
      subscribe: vi.fn(() => vi.fn()),
    }),
  };
});

vi.mock("@/lib/chat-actions", () => ({
  processAndStripActions: vi.fn((msg: string) => ({ text: msg, actions: [] })),
}));

vi.mock("@/lib/session-helpers", () => ({
  getLastActiveSessionId: vi.fn(() => null),
  setLastActiveSessionId: vi.fn(),
  getDraft: vi.fn(() => ""),
  saveDraft: vi.fn(),
  clearDraft: vi.fn(),
  getSessionDirectory: vi.fn(() => null),
  setSessionDirectory: vi.fn(),
  removeSessionDirectory: vi.fn(),
  getSessionInputMode: vi.fn(() => null),
  setSessionInputMode: vi.fn(),
  getSessionThinkingBudget: vi.fn(() => undefined),
  setSessionThinkingBudget: vi.fn(),
  removeSessionThinkingBudget: vi.fn(),
  getSessionDisabledMcpServers: vi.fn(() => []),
  setSessionDisabledMcpServers: vi.fn(),
  removeSessionDisabledMcpServers: vi.fn(),
  getSessionDisabledSkills: vi.fn(() => []),
  setSessionDisabledSkills: vi.fn(),
  removeSessionDisabledSkills: vi.fn(),
  cleanupSessionData: vi.fn(),
  PENDING_SESSION_KEY: '__pending__',
  getSessionContextUsage: vi.fn(() => null),
}));

vi.mock("@/store/settingsStore", () => ({
  useSettingsStore: Object.assign(vi.fn(() => ({})), {
    getState: vi.fn(() => ({
      selectedModel: "github-copilot/claude-opus-4.6",
      setSelectedModel: mockSetSelectedModel,
      setThinkingBudget: vi.fn(),
      thinkingBudget: "off" as const,
      inputMode: "build" as const,
    })),
    subscribe: vi.fn(() => vi.fn()),
  }),
}));

// ── Import after mocks ─────────────────────────────────────────────────────
import { useChatStore } from "../chatStore";

function makeSession(
  id: string,
  opts?: { providerID?: string; modelID?: string; updatedAt?: number },
): SessionListItem {
  const now = Date.now();
  return {
    id,
    title: `Session ${id}`,
    createdAt: now,
    updatedAt: opts?.updatedAt ?? now,
    providerID: opts?.providerID,
    modelID: opts?.modelID,
  };
}

describe("chatStore — modelo per-session", () => {
  beforeEach(() => {
    useChatStore.setState({
      sessions: [],
      activeSessionId: null,
      messages: [],
      unreadSessionIds: [],
      busySessionIds: [],
      questionSessionIds: [],
      isStreaming: false,
      pendingCount: 0,
      streamingMessage: null,
      todosMap: {},
      questionsMap: {},
      childSessionsMap: {},
      messageQueues: {},
    });
    vi.clearAllMocks();
  });

  // ─── createSessionWithModel ──────────────────────────────────────────

  describe("createSessionWithModel", () => {
    it("deve criar sessão no backend com providerID/modelID", async () => {
      mockCreateSession.mockResolvedValueOnce({
        id: "new-sess-1",
        title: "Nova sessão",
        createdAt: Date.now(),
        providerID: "anthropic",
        modelID: "claude-sonnet-4-5",
      });
      mockSessionsList.mockResolvedValueOnce([]);

      await useChatStore.getState().createSessionWithModel("anthropic/claude-sonnet-4-5");

      expect(mockCreateSession).toHaveBeenCalledWith(
        "Nova sessão",
        undefined,
        { providerID: "anthropic", modelID: "claude-sonnet-4-5" },
      );
    });

    it("deve atualizar activeSessionId para a nova sessão", async () => {
      mockCreateSession.mockResolvedValueOnce({
        id: "new-sess-2",
        title: "Nova sessão",
        createdAt: Date.now(),
      });
      mockSessionsList.mockResolvedValueOnce([]);

      await useChatStore.getState().createSessionWithModel("github-copilot/claude-sonnet-4.6");

      expect(useChatStore.getState().activeSessionId).toBe("new-sess-2");
    });

    it("NÃO deve alterar selectedModel (default global) ao criar sessão", async () => {
      mockCreateSession.mockResolvedValueOnce({
        id: "new-sess-3",
        title: "Nova sessão",
        createdAt: Date.now(),
      });
      mockSessionsList.mockResolvedValueOnce([]);

      await useChatStore.getState().createSessionWithModel("anthropic/claude-opus-4-5");

      // O default global NÃO deve ser alterado — só a sessão guarda o modelo
      expect(mockSetSelectedModel).not.toHaveBeenCalled();
    });

    it("deve limpar mensagens ao criar nova sessão", async () => {
      useChatStore.setState({
        activeSessionId: "old-sess",
        messages: [{ id: "msg-1", role: "user", content: "test", timestamp: new Date().toISOString() }],
      });

      mockCreateSession.mockResolvedValueOnce({
        id: "new-sess-4",
        title: "Nova sessão",
        createdAt: Date.now(),
      });
      mockSessionsList.mockResolvedValueOnce([]);

      await useChatStore.getState().createSessionWithModel("github-copilot/gpt-5.2");

      expect(useChatStore.getState().messages).toEqual([]);
    });
  });

  // ─── switchSession NÃO sincroniza default global ─────────────────────

  describe("switchSession NÃO altera default global", () => {
    it("NÃO deve chamar setSelectedModel ao trocar para sessão com modelo definido", async () => {
      useChatStore.setState({
        activeSessionId: "sess-a",
        sessions: [
          makeSession("sess-a", { providerID: "github-copilot", modelID: "claude-opus-4.6" }),
          makeSession("sess-b", { providerID: "anthropic", modelID: "claude-sonnet-4-5" }),
        ],
        messages: [],
      });

      await useChatStore.getState().switchSession("sess-b");

      // O default global NÃO deve ser alterado — o ModelSelector lê direto da sessão
      expect(mockSetSelectedModel).not.toHaveBeenCalled();
    });

    it("NÃO deve chamar setSelectedModel se sessão não tem modelo", async () => {
      useChatStore.setState({
        activeSessionId: "sess-a",
        sessions: [
          makeSession("sess-a"),
          makeSession("sess-b"), // sem providerID/modelID
        ],
        messages: [],
      });

      await useChatStore.getState().switchSession("sess-b");

      expect(mockSetSelectedModel).not.toHaveBeenCalled();
    });

    it("deve trocar activeSessionId corretamente", async () => {
      useChatStore.setState({
        activeSessionId: "sess-a",
        sessions: [
          makeSession("sess-a", { providerID: "github-copilot", modelID: "claude-opus-4.6" }),
          makeSession("sess-b", { providerID: "anthropic", modelID: "claude-sonnet-4-5" }),
        ],
        messages: [],
      });

      await useChatStore.getState().switchSession("sess-b");

      expect(useChatStore.getState().activeSessionId).toBe("sess-b");
    });
  });
});

/**
 * Testes de paginação do chatStore.
 *
 * Foca em: loadMessages (paginado), loadOlderMessages, switchSession (reset pagination).
 */
import { describe, it, expect, beforeEach, afterEach, vi, type Mock } from "vitest";
import { silenceConsole } from "@/__tests__/suppress-console";
import type { ChatMessage } from "@shadow/shared";

// ── Mocks de dependências do chatStore ──────────────────────────────────────

// providerStore — precisa ser mockado ANTES do import do chatStore
const mockGetSessionMessagesPaginated = vi.fn();
const mockGetSessionMessages = vi.fn();

vi.mock("@/store/providerStore", () => {
  const fakeProvider = {
    getSessionMessages: (...args: unknown[]) => mockGetSessionMessages(...args),
    getSessionMessagesPaginated: (...args: unknown[]) => mockGetSessionMessagesPaginated(...args),
    destroy: vi.fn(),
    id: "ghost",
    name: "Ghost",
    sendMessage: vi.fn(),
    abort: vi.fn(),
    listSessions: vi.fn().mockResolvedValue([]),
    createSession: vi.fn().mockResolvedValue({ id: "new", title: "" }),
    deleteSession: vi.fn(),
    setGlobalCallbacks: vi.fn(),
    updateDirectory: vi.fn(),
  };
  return {
    getActiveBridge: vi.fn(() => fakeProvider),
    ensureBridgeAI: vi.fn(() => fakeProvider),
    useProviderStore: Object.assign(vi.fn(() => ({})), {
      getState: vi.fn(() => ({
        activeProviderId: "ghost",
        providers: { ghost: fakeProvider },
      })),
      setState: vi.fn(),
      subscribe: vi.fn(() => vi.fn()),
    }),
  };
});

vi.mock("@/lib/chat-actions", () => ({
  processAndStripActions: vi.fn((msg: string) => ({ text: msg, actions: [] })),
}));

vi.mock("@/store/settingsStore", () => ({
  useSettingsStore: Object.assign(vi.fn(() => ({})), {
    getState: vi.fn(() => ({
      soundEnabled: false,
      desktopNotifications: false,
      notifyOnComplete: false,
      notifyOnError: false,
      inputMode: "build",
      thinkingBudget: "off",
      setThinkingBudget: vi.fn(),
      selectedModel: "github-copilot/claude-opus-4.6",
    })),
    setState: vi.fn(),
    subscribe: vi.fn(() => vi.fn()),
  }),
}));

vi.mock("@/store/soulStore", () => ({
  useSoulStore: Object.assign(vi.fn(() => ({})), {
    getState: vi.fn(() => ({
      config: { traits: [], preferences: [], agentName: "", customPrompt: "" },
      getPersonalitySnippet: () => "",
    })),
    setState: vi.fn(),
    subscribe: vi.fn(() => vi.fn()),
  }),
}));

vi.mock("@/store/mcpStore", () => ({
  useMCPStore: Object.assign(vi.fn(() => ({})), {
    getState: vi.fn(() => ({
      servers: [],
      getEnabledServerNames: () => [],
    })),
    setState: vi.fn(),
    subscribe: vi.fn(() => vi.fn()),
  }),
}));

vi.mock("@/lib/session-helpers", () => ({
  getLastActiveSessionId: vi.fn(() => null),
  setLastActiveSessionId: vi.fn(),
  getDraft: vi.fn(() => ""),
  saveDraft: vi.fn(),
  clearDraft: vi.fn(),
  getSessionDirectory: vi.fn(() => null),
  setSessionDirectory: vi.fn(),
  getSessionInputMode: vi.fn(() => null),
  setSessionInputMode: vi.fn(),
  getSessionThinkingBudget: vi.fn(() => undefined),
  setSessionThinkingBudget: vi.fn(),
  cleanupSessionData: vi.fn(),
  getSessionDisabledMcpServers: vi.fn(() => []),
  setSessionDisabledMcpServers: vi.fn(),
  toggleSessionMcpServer: vi.fn(),
  removeSessionDisabledMcpServers: vi.fn(),
  removeSessionDisabledSkills: vi.fn(),
  removeSessionThinkingBudget: vi.fn(),
  PENDING_SESSION_KEY: '__pending__',
  getSessionContextUsage: vi.fn(() => null),
}));

vi.mock("@/lib/sounds", () => ({
  playSound: vi.fn(),
}));

// ── Import do chatStore DEPOIS dos mocks ────────────────────────────────────
import { useChatStore } from "@/store/chatStore";

// ── Helpers ────────────────────────────────────────────────────────────────

function makeMockMessage(id: string, role: string = "user"): ChatMessage {
  return {
    id,
    role: role as ChatMessage["role"],
    content: `Content of ${id}`,
    thinkingContent: "",
    toolSteps: [],
    timestamp: new Date().toISOString(),
  };
}

function makePaginatedResponse(
  messages: ChatMessage[],
  hasMore: boolean,
  total: number,
  nextCursor?: string,
) {
  return { messages, hasMore, nextCursor, total };
}

function resetStore() {
  useChatStore.setState({
    activeSessionId: null,
    messages: [],
    isLoading: false,
    isStreaming: false,
    streamingMessage: null,
    pendingCount: 0,
    hasMoreMessages: false,
    nextCursor: null,
    isLoadingOlder: false,
    totalMessages: 0,
    busySessionIds: [],
    messageQueues: {},
    todosMap: {},
    questionsMap: {},
    childSessionsMap: {},
    workingDirectory: null,
    currentDraft: "",
    sessionInputMode: "build",
  });
}

// ── Tests ───────────────────────────────────────────────────────────────────

describe("chatStore — paginação", () => {
  beforeEach(() => {
    // Silencia logs esperados em testes de paths de erro
    silenceConsole('error', 'warn', 'log');

    vi.clearAllMocks();
    resetStore();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ─── loadMessages ────────────────────────────────────────────────────

  describe("loadMessages", () => {
    it("deve usar getSessionMessagesPaginated quando disponível", async () => {
      const msgs = [makeMockMessage("m1"), makeMockMessage("m2")];
      mockGetSessionMessagesPaginated.mockResolvedValue(
        makePaginatedResponse(msgs, true, 10, "cursor-1"),
      );

      useChatStore.setState({ activeSessionId: "s1" });
      await useChatStore.getState().loadMessages();

      expect(mockGetSessionMessagesPaginated).toHaveBeenCalledWith("s1", {
        limit: 50,
        directory: undefined,
      });
      expect(mockGetSessionMessages).not.toHaveBeenCalled();

      const state = useChatStore.getState();
      expect(state.messages).toHaveLength(2);
      expect(state.hasMoreMessages).toBe(true);
      expect(state.nextCursor).toBe("cursor-1");
      expect(state.totalMessages).toBe(10);
    });

    it("deve setar hasMoreMessages=false quando não há mais páginas", async () => {
      const msgs = [makeMockMessage("m1")];
      mockGetSessionMessagesPaginated.mockResolvedValue(
        makePaginatedResponse(msgs, false, 1),
      );

      useChatStore.setState({ activeSessionId: "s1" });
      await useChatStore.getState().loadMessages();

      const state = useChatStore.getState();
      expect(state.hasMoreMessages).toBe(false);
      expect(state.nextCursor).toBeNull();
      expect(state.totalMessages).toBe(1);
    });

    it("não deve sobrescrever mensagens durante streaming", async () => {
      const existing = [makeMockMessage("existing")];
      useChatStore.setState({
        activeSessionId: "s1",
        messages: existing,
        isStreaming: true,
      });

      await useChatStore.getState().loadMessages();

      // Não deve ter chamado o provider
      expect(mockGetSessionMessagesPaginated).not.toHaveBeenCalled();
      // Mensagens devem permanecer inalteradas
      expect(useChatStore.getState().messages).toEqual(existing);
    });

    it("não deve fazer nada sem sessão ativa", async () => {
      useChatStore.setState({ activeSessionId: null });
      await useChatStore.getState().loadMessages();

      expect(mockGetSessionMessagesPaginated).not.toHaveBeenCalled();
      expect(mockGetSessionMessages).not.toHaveBeenCalled();
    });

    // ─── Regressão: cancelar mensagem duplicava ela ─────────────
    // Quando o usuário aborta, a mensagem otimista `temp-{ts}` permanecia
    // no array enquanto o backend já tinha gravado uma versão real.
    // O loadMessages então fazia merge ingênuo e duplicava visualmente.

    it("deve descartar placeholder temp- ao receber a versão real do servidor (regressão: cancelar duplica msg)", async () => {
      const realMsg = makeMockMessage("msg_real", "user");
      realMsg.content = "abri um site";

      const tempMsg = makeMockMessage("temp-1234", "user");
      tempMsg.content = "abri um site";

      mockGetSessionMessagesPaginated.mockResolvedValue(
        makePaginatedResponse([realMsg], false, 1),
      );

      useChatStore.setState({
        activeSessionId: "s1",
        messages: [tempMsg], // resíduo otimista deixado pelo abort
        isStreaming: false,
      });

      await useChatStore.getState().loadMessages();

      const state = useChatStore.getState();
      // Deve ter exatamente 1 mensagem: a real do servidor
      expect(state.messages).toHaveLength(1);
      expect(state.messages[0].id).toBe("msg_real");
    });

    it("deve descartar placeholder pending- ao receber a versão real do servidor", async () => {
      const realAssistant = makeMockMessage("asst_real", "assistant");
      const pending = makeMockMessage("pending-5678", "assistant");

      mockGetSessionMessagesPaginated.mockResolvedValue(
        makePaginatedResponse([realAssistant], false, 1),
      );

      useChatStore.setState({
        activeSessionId: "s1",
        messages: [pending],
        isStreaming: false,
      });

      await useChatStore.getState().loadMessages();

      const state = useChatStore.getState();
      expect(state.messages).toHaveLength(1);
      expect(state.messages[0].id).toBe("asst_real");
    });
  });

  // ─── loadOlderMessages ──────────────────────────────────────────────

  describe("loadOlderMessages", () => {
    it("deve carregar mensagens mais antigas e prepend na lista", async () => {
      const existing = [makeMockMessage("m3"), makeMockMessage("m4")];
      const older = [makeMockMessage("m1"), makeMockMessage("m2")];

      mockGetSessionMessagesPaginated.mockResolvedValue(
        makePaginatedResponse(older, false, 4),
      );

      useChatStore.setState({
        activeSessionId: "s1",
        messages: existing,
        hasMoreMessages: true,
        nextCursor: "cursor-1",
        isLoadingOlder: false,
      });

      await useChatStore.getState().loadOlderMessages();

      const state = useChatStore.getState();
      expect(state.messages).toHaveLength(4);
      // Older messages should be prepended
      expect(state.messages[0].id).toBe("m1");
      expect(state.messages[1].id).toBe("m2");
      expect(state.messages[2].id).toBe("m3");
      expect(state.messages[3].id).toBe("m4");
      expect(state.hasMoreMessages).toBe(false);
      expect(state.isLoadingOlder).toBe(false);
    });

    it("deve enviar cursor correto ao provider", async () => {
      mockGetSessionMessagesPaginated.mockResolvedValue(
        makePaginatedResponse([], false, 0),
      );

      useChatStore.setState({
        activeSessionId: "s1",
        messages: [],
        hasMoreMessages: true,
        nextCursor: "2026-01-01T00:00:00Z|msg-id",
        isLoadingOlder: false,
      });

      await useChatStore.getState().loadOlderMessages();

      expect(mockGetSessionMessagesPaginated).toHaveBeenCalledWith("s1", {
        limit: 50,
        before: "2026-01-01T00:00:00Z|msg-id",
        directory: undefined,
      });
    });

    it("não deve carregar se não há mais mensagens", async () => {
      useChatStore.setState({
        activeSessionId: "s1",
        hasMoreMessages: false,
        nextCursor: null,
      });

      await useChatStore.getState().loadOlderMessages();

      expect(mockGetSessionMessagesPaginated).not.toHaveBeenCalled();
    });

    it("não deve carregar se já está carregando", async () => {
      useChatStore.setState({
        activeSessionId: "s1",
        hasMoreMessages: true,
        nextCursor: "cursor-1",
        isLoadingOlder: true,
      });

      await useChatStore.getState().loadOlderMessages();

      expect(mockGetSessionMessagesPaginated).not.toHaveBeenCalled();
    });

    it("não deve carregar sem sessão ativa", async () => {
      useChatStore.setState({
        activeSessionId: null,
        hasMoreMessages: true,
        nextCursor: "cursor-1",
      });

      await useChatStore.getState().loadOlderMessages();

      expect(mockGetSessionMessagesPaginated).not.toHaveBeenCalled();
    });

    it("deve deduplicar mensagens na borda da paginação", async () => {
      const existing = [makeMockMessage("m2"), makeMockMessage("m3")];
      // Simula overlap: m2 vem de novo na página anterior
      const older = [makeMockMessage("m1"), makeMockMessage("m2")];

      mockGetSessionMessagesPaginated.mockResolvedValue(
        makePaginatedResponse(older, false, 3),
      );

      useChatStore.setState({
        activeSessionId: "s1",
        messages: existing,
        hasMoreMessages: true,
        nextCursor: "cursor-1",
        isLoadingOlder: false,
      });

      await useChatStore.getState().loadOlderMessages();

      const state = useChatStore.getState();
      // m2 não deve estar duplicado
      expect(state.messages).toHaveLength(3);
      const ids = state.messages.map((m) => m.id);
      expect(ids).toEqual(["m1", "m2", "m3"]);
    });

    it("deve setar isLoadingOlder durante carregamento", async () => {
      let resolvePromise: (value: unknown) => void;
      const pendingPromise = new Promise((resolve) => {
        resolvePromise = resolve;
      });

      mockGetSessionMessagesPaginated.mockReturnValue(pendingPromise);

      useChatStore.setState({
        activeSessionId: "s1",
        hasMoreMessages: true,
        nextCursor: "cursor-1",
        isLoadingOlder: false,
      });

      const loadPromise = useChatStore.getState().loadOlderMessages();

      // isLoadingOlder deve estar true enquanto carrega
      expect(useChatStore.getState().isLoadingOlder).toBe(true);

      resolvePromise!(makePaginatedResponse([], false, 0));
      await loadPromise;

      expect(useChatStore.getState().isLoadingOlder).toBe(false);
    });

    it("deve resetar isLoadingOlder em caso de erro", async () => {
      mockGetSessionMessagesPaginated.mockRejectedValue(new Error("network"));

      useChatStore.setState({
        activeSessionId: "s1",
        hasMoreMessages: true,
        nextCursor: "cursor-1",
        isLoadingOlder: false,
      });

      await useChatStore.getState().loadOlderMessages();

      expect(useChatStore.getState().isLoadingOlder).toBe(false);
    });

    it("deve ignorar resultado se sessão mudou durante fetch", async () => {
      const older = [makeMockMessage("m-old")];

      mockGetSessionMessagesPaginated.mockImplementation(async () => {
        // Simula troca de sessão durante o fetch
        useChatStore.setState({ activeSessionId: "s2" });
        return makePaginatedResponse(older, false, 1);
      });

      useChatStore.setState({
        activeSessionId: "s1",
        messages: [],
        hasMoreMessages: true,
        nextCursor: "cursor-1",
        isLoadingOlder: false,
      });

      await useChatStore.getState().loadOlderMessages();

      // Mensagens não devem ter sido adicionadas (sessão mudou)
      expect(useChatStore.getState().messages).toHaveLength(0);
    });
  });

  // ─── switchSession (pagination reset) ───────────────────────────────

  describe("switchSession — pagination reset", () => {
    it("deve resetar pagination state ao trocar sessão", async () => {
      const msgs = [makeMockMessage("m1")];
      mockGetSessionMessagesPaginated.mockResolvedValue(
        makePaginatedResponse(msgs, true, 5, "cursor-new"),
      );

      // Estado prévio com paginação parcial
      useChatStore.setState({
        activeSessionId: "old-session",
        messages: [makeMockMessage("old")],
        hasMoreMessages: true,
        nextCursor: "old-cursor",
        totalMessages: 100,
      });

      await useChatStore.getState().switchSession("new-session");

      const state = useChatStore.getState();
      expect(state.activeSessionId).toBe("new-session");
      expect(state.messages).toHaveLength(1);
      expect(state.messages[0].id).toBe("m1");
      expect(state.hasMoreMessages).toBe(true);
      expect(state.nextCursor).toBe("cursor-new");
      expect(state.totalMessages).toBe(5);
    });

    it("deve funcionar com provider sem getSessionMessagesPaginated", async () => {
      // Remove getSessionMessagesPaginated temporariamente
      mockGetSessionMessagesPaginated.mockImplementation(() => {
        throw new Error("should not be called");
      });

      // Recria mock do provider SEM o método paginado
      const { ensureBridgeAI } = await import("@/store/providerStore");
      const originalImpl = (ensureBridgeAI as Mock).getMockImplementation();

      (ensureBridgeAI as Mock).mockImplementation(() => ({
        getSessionMessages: mockGetSessionMessages,
        getSessionMessagesPaginated: undefined,
        destroy: vi.fn(),
        id: "ghost",
        name: "Ghost",
        sendMessage: vi.fn(),
        abort: vi.fn(),
        listSessions: vi.fn().mockResolvedValue([]),
        createSession: vi.fn().mockResolvedValue({ id: "new", title: "" }),
        deleteSession: vi.fn(),
        setGlobalCallbacks: vi.fn(),
        updateDirectory: vi.fn(),
      }));

      const msgs = [makeMockMessage("legacy-m1")];
      mockGetSessionMessages.mockResolvedValue(msgs);

      await useChatStore.getState().switchSession("legacy-session");

      const state = useChatStore.getState();
      expect(state.messages).toHaveLength(1);
      expect(state.hasMoreMessages).toBe(false);
      expect(state.nextCursor).toBeNull();
      expect(state.totalMessages).toBe(1);

      // Restaurar mock original
      if (originalImpl) {
        (ensureBridgeAI as Mock).mockImplementation(originalImpl);
      }
    });
  });

  // ─── Pruning (movido para dentro do loadMessages) ──────────────────

  describe("pruning — remoção de mensagens antigas", () => {
    it("deve podar mensagens quando loadMessages retorna array excedendo MAX", async () => {
      // Gerar 210 mensagens (MAX_MESSAGES_IN_MEMORY = 200)
      const msgs = Array.from({ length: 210 }, (_, i) => makeMockMessage(`m-${i}`));

      mockGetSessionMessagesPaginated.mockResolvedValue(
        makePaginatedResponse(msgs, true, 500, "cursor-orig"),
      );

      useChatStore.setState({
        activeSessionId: "s1",
        messages: [],
      });

      await useChatStore.getState().loadMessages();

      const state = useChatStore.getState();
      expect(state.messages.length).toBeLessThanOrEqual(200);
      expect(state.hasMoreMessages).toBe(true);
      // Deve manter as 200 mais recentes
      expect(state.messages[state.messages.length - 1].id).toBe("m-209");
      expect(state.messages[0].id).toBe("m-10");
      // nextCursor deve ser recalculado para a msg mais antiga remanescente
      expect(state.nextCursor).toContain("m-10");
    });

    it("não deve podar quando array está dentro do limite", async () => {
      const msgs = Array.from({ length: 50 }, (_, i) => makeMockMessage(`m-${i}`));

      mockGetSessionMessagesPaginated.mockResolvedValue(
        makePaginatedResponse(msgs, false, 50),
      );

      useChatStore.setState({ activeSessionId: "s1", messages: [] });

      await useChatStore.getState().loadMessages();

      const state = useChatStore.getState();
      expect(state.messages).toHaveLength(50);
      // hasMoreMessages não deve ter sido alterado
      expect(state.hasMoreMessages).toBe(false);
    });

    it("não deve podar quando streaming continua (loadMessages retorna early)", async () => {
      const msgs = Array.from({ length: 210 }, (_, i) => makeMockMessage(`m-${i}`));

      useChatStore.setState({
        activeSessionId: "s1",
        messages: msgs,
        isStreaming: true,
        hasMoreMessages: true,
        nextCursor: "some|cursor",
      });

      // Chamar loadMessages de fato — deve retornar early por causa do isStreaming guard
      await useChatStore.getState().loadMessages();

      // Provider nunca foi chamado (early return)
      expect(mockGetSessionMessagesPaginated).not.toHaveBeenCalled();
      // Mensagens ficam intactas — nenhum pruning
      expect(useChatStore.getState().messages).toHaveLength(210);
      // Estado de paginação preservado
      expect(useChatStore.getState().nextCursor).toBe("some|cursor");
      expect(useChatStore.getState().hasMoreMessages).toBe(true);
    });

    it("não deve podar sem paginação ativa (legacy) no loadMessages", async () => {
      const msgs = Array.from({ length: 210 }, (_, i) => makeMockMessage(`m-${i}`));

      // Simula provider sem getSessionMessagesPaginated (legacy)
      mockGetSessionMessagesPaginated.mockImplementation(() => undefined);
      const { ensureBridgeAI } = await import("@/store/providerStore");
      const originalImpl = (ensureBridgeAI as Mock).getMockImplementation();
      (ensureBridgeAI as Mock).mockImplementation(() => ({
        getSessionMessages: mockGetSessionMessages,
        getSessionMessagesPaginated: undefined,
      }));

      mockGetSessionMessages.mockResolvedValue(msgs);

      useChatStore.setState({
        activeSessionId: "s1",
        messages: [],
        hasMoreMessages: false,
        nextCursor: null,
      });

      await useChatStore.getState().loadMessages();

      // Legacy path: sem pruning, todas as 210 mensagens mantidas
      expect(useChatStore.getState().messages).toHaveLength(210);
      expect(useChatStore.getState().hasMoreMessages).toBe(false);

      if (originalImpl) {
        (ensureBridgeAI as Mock).mockImplementation(originalImpl);
      }
    });
  });
});

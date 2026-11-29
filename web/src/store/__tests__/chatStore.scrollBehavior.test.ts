/**
 * Testes do comportamento de scroll do chatStore.
 *
 * Foca em: pruning pós-loadMessages (não mais subscriber), transição streaming→idle
 * sem scroll jumps, e garantia de single atomic state update.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { silenceConsole } from "@/__tests__/suppress-console";
import type { ChatMessage } from "@shadow/shared";

// ── Mocks de dependências do chatStore ──────────────────────────────────────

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
      selectedModel: "github-copilot/claude-opus-4.6",
      setThinkingBudget: vi.fn(),
      thinkingBudget: "off",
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

function makeMockMessage(id: string, role: string = "assistant", overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id,
    role: role as ChatMessage["role"],
    content: `Content of ${id}`,
    thinkingContent: "",
    toolSteps: [],
    timestamp: new Date().toISOString(),
    ...overrides,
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

/** Gera N mensagens com IDs sequenciais: msg-001, msg-002, ... */
function generateMessages(count: number, role: string = "assistant"): ChatMessage[] {
  return Array.from({ length: count }, (_, i) =>
    makeMockMessage(`msg-${String(i + 1).padStart(3, "0")}`, role),
  );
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

describe("chatStore — scroll behavior / pruning", () => {
  beforeEach(() => {
    // Silencia logs esperados em testes de paths de erro
    silenceConsole('error', 'warn', 'log');

    vi.clearAllMocks();
    resetStore();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // ─── Pruning no loadMessages ──────────────────────────────────────

  describe("loadMessages com pruning atômico", () => {
    it("deve fazer pruning quando loadMessages retorna mais de 200 mensagens e hasMore", async () => {
      // Simula um servidor retornando 250 mensagens (acima do MAX_MESSAGES_IN_MEMORY=200)
      const serverMsgs = generateMessages(250);
      mockGetSessionMessagesPaginated.mockResolvedValue(
        makePaginatedResponse(serverMsgs, true, 500, "cursor-next"),
      );

      useChatStore.setState({ activeSessionId: "s1" });
      await useChatStore.getState().loadMessages();

      const state = useChatStore.getState();
      // Deve ter no máximo 200 mensagens (pruned)
      expect(state.messages.length).toBeLessThanOrEqual(200);
      // Deve ter removido as mais antigas (começo do array)
      expect(state.messages[0].id).toBe("msg-051"); // 250 - 200 = 50, so starts at 51
      expect(state.messages[state.messages.length - 1].id).toBe("msg-250");
      // hasMoreMessages deve ser true (pruned)
      expect(state.hasMoreMessages).toBe(true);
      // nextCursor deve apontar para a msg mais antiga remanescente
      expect(state.nextCursor).toContain("msg-051");
    });

    it("não deve fazer pruning quando loadMessages retorna 200 ou menos mensagens", async () => {
      const serverMsgs = generateMessages(50);
      mockGetSessionMessagesPaginated.mockResolvedValue(
        makePaginatedResponse(serverMsgs, false, 50),
      );

      useChatStore.setState({ activeSessionId: "s1" });
      await useChatStore.getState().loadMessages();

      const state = useChatStore.getState();
      expect(state.messages).toHaveLength(50);
      expect(state.hasMoreMessages).toBe(false);
    });

    it("deve fazer pruning e loadMessages em uma única atualização atômica de estado", async () => {
      // Este teste verifica que NÃO há estados intermediários —
      // o pruning acontece na mesma chamada setState do loadMessages
      const stateChanges: Array<{ messageCount: number; isStreaming: boolean }> = [];

      const unsubscribe = useChatStore.subscribe((state) => {
        stateChanges.push({
          messageCount: state.messages.length,
          isStreaming: state.isStreaming,
        });
      });

      const serverMsgs = generateMessages(250);
      mockGetSessionMessagesPaginated.mockResolvedValue(
        makePaginatedResponse(serverMsgs, true, 500, "cursor-next"),
      );

      useChatStore.setState({ activeSessionId: "s1" });
      // Limpar as mudanças do setState acima
      stateChanges.length = 0;

      await useChatStore.getState().loadMessages();

      unsubscribe();

      // Deve haver exatamente 1 mudança de estado (o set() do loadMessages)
      // NÃO 2 (loadMessages + pruning separado)
      const messageChanges = stateChanges.filter((s) => s.messageCount > 0);
      expect(messageChanges).toHaveLength(1);
      expect(messageChanges[0].messageCount).toBeLessThanOrEqual(200);
    });
  });

  // ─── Sem pruning subscriber ──────────────────────────────────────

  describe("transição isStreaming sem pruning subscriber", () => {
    it("não deve alterar mensagens quando isStreaming muda de true para false", async () => {
      // Setup: sessão com 250 mensagens e isStreaming true
      const msgs = generateMessages(250);
      useChatStore.setState({
        activeSessionId: "s1",
        messages: msgs,
        isStreaming: true,
        hasMoreMessages: true,
        nextCursor: "cursor-1",
      });

      // Capturar mudanças
      let stateChangeCount = 0;
      const unsubscribe = useChatStore.subscribe(() => {
        stateChangeCount++;
      });

      // Transição: isStreaming true → false (como o idle handler faz)
      useChatStore.setState({ isStreaming: false, streamingMessage: null });

      unsubscribe();

      // Subscriber foi notificado
      expect(stateChangeCount).toBeGreaterThan(0);

      // Mensagens NÃO devem ter sido pruned pelo subscriber
      // (o antigo subscriber faria pruning aqui, causando scroll jump)
      const state = useChatStore.getState();
      expect(state.messages).toHaveLength(250);
    });

    it("não deve haver subscriber reagindo a isStreaming transitions para pruning", () => {
      // Setup com muitas mensagens e hasMoreMessages
      const msgs = generateMessages(300);
      useChatStore.setState({
        activeSessionId: "s1",
        messages: msgs,
        isStreaming: true,
        hasMoreMessages: true,
        nextCursor: "cursor-old",
      });

      // Transição streaming → idle
      useChatStore.setState({ isStreaming: false });

      // Verificar que as 300 mensagens continuam lá (sem pruning automático)
      expect(useChatStore.getState().messages).toHaveLength(300);
    });
  });

  // ─── Sequência idle: commit + loadMessages ──────────────────────

  describe("sequência idle (commit + loadMessages)", () => {
    it("deve produzir no máximo 2 atualizações de estado: commit e loadMessages", async () => {
      // Simula o estado durante streaming
      const streamingMsgs = generateMessages(10).map((m, i) =>
        i === 9 ? { ...m, isStreaming: true } : m,
      );

      useChatStore.setState({
        activeSessionId: "s1",
        messages: streamingMsgs,
        isStreaming: true,
        streamingMessage: { id: "msg-010", content: "streaming...", thinkingContent: "", toolSteps: [] },
        hasMoreMessages: true,
        nextCursor: "cursor-1",
      });

      // Setup do loadMessages
      const serverMsgs = generateMessages(15);
      mockGetSessionMessagesPaginated.mockResolvedValue(
        makePaginatedResponse(serverMsgs, true, 100, "cursor-next"),
      );

      // Track state changes
      const messageCountChanges: number[] = [];
      const unsubscribe = useChatStore.subscribe((state) => {
        messageCountChanges.push(state.messages.length);
      });

      // Commit (como o idle handler faz)
      useChatStore.setState((s) => ({
        isStreaming: false,
        streamingMessage: null,
        messages: s.messages.map((m) =>
          m.isStreaming ? { ...m, isStreaming: false } : m,
        ),
      }));

      // loadMessages
      await useChatStore.getState().loadMessages();

      unsubscribe();

      // Deve ter no máximo 2 mudanças: commit e loadMessages
      // Antes do fix, eram 3: commit, pruning subscriber, loadMessages
      expect(messageCountChanges.length).toBeLessThanOrEqual(2);
    });

    it("loadMessages pós-idle deve funcionar mesmo com sessão grande", async () => {
      useChatStore.setState({
        activeSessionId: "s1",
        messages: generateMessages(300),
        isStreaming: false,
        hasMoreMessages: true,
        nextCursor: "cursor-old",
      });

      // Servidor retorna 50 mensagens (que coincidem com msg-001..msg-050)
      const serverMsgs = generateMessages(50);
      mockGetSessionMessagesPaginated.mockResolvedValue(
        makePaginatedResponse(serverMsgs, true, 300, "cursor-new"),
      );

      await useChatStore.getState().loadMessages();

      const state = useChatStore.getState();
      // Smart merge: preserva mensagens mais antigas que o user já carregou,
      // combina 250 (older prefix) + 50 (fresh) = 300, pruna para 200
      expect(state.messages).toHaveLength(200);
      expect(state.hasMoreMessages).toBe(true);
      // Cursor sintético gerado do pruning (não o cursor do server)
      expect(state.nextCursor).not.toBeNull();
    });
  });

  // ─── loadMessages não roda durante streaming ────────────────────

  describe("proteção contra loadMessages durante streaming", () => {
    it("não deve executar loadMessages quando isStreaming é true", async () => {
      useChatStore.setState({
        activeSessionId: "s1",
        isStreaming: true,
        messages: [makeMockMessage("m1")],
      });

      await useChatStore.getState().loadMessages();

      expect(mockGetSessionMessagesPaginated).not.toHaveBeenCalled();
      // Mensagens inalteradas
      expect(useChatStore.getState().messages).toHaveLength(1);
    });

    it("não deve aplicar resultado se streaming iniciou durante fetch", async () => {
      const serverMsgs = generateMessages(5);
      mockGetSessionMessagesPaginated.mockImplementation(async () => {
        // Simula streaming iniciando durante o fetch
        useChatStore.setState({ isStreaming: true });
        return makePaginatedResponse(serverMsgs, false, 5);
      });

      useChatStore.setState({
        activeSessionId: "s1",
        messages: [makeMockMessage("existing")],
        isStreaming: false,
      });

      await useChatStore.getState().loadMessages();

      // Resultado descartado porque isStreaming ficou true
      expect(useChatStore.getState().messages).toHaveLength(1);
      expect(useChatStore.getState().messages[0].id).toBe("existing");
    });
  });

  // ─── Pruning preserva cursor correto ──────────────────────────

  describe("pruning dentro de loadMessages preserva cursor correto", () => {
    it("não deve fazer pruning com exatamente 200 mensagens (boundary)", async () => {
      const serverMsgs = generateMessages(200);
      mockGetSessionMessagesPaginated.mockResolvedValue(
        makePaginatedResponse(serverMsgs, true, 400, "cursor-x"),
      );

      useChatStore.setState({ activeSessionId: "s1" });
      await useChatStore.getState().loadMessages();

      const state = useChatStore.getState();
      expect(state.messages).toHaveLength(200);
      // Nenhuma removida — msg-001 continua sendo a primeira
      expect(state.messages[0].id).toBe("msg-001");
      // Cursor original preservado (sem prune, sem recalcular)
      expect(state.nextCursor).toBe("cursor-x");
    });

    it("deve fazer pruning com 201 mensagens, removendo exatamente 1", async () => {
      const serverMsgs = generateMessages(201);
      mockGetSessionMessagesPaginated.mockResolvedValue(
        makePaginatedResponse(serverMsgs, true, 500, "cursor-y"),
      );

      useChatStore.setState({ activeSessionId: "s1" });
      await useChatStore.getState().loadMessages();

      const state = useChatStore.getState();
      expect(state.messages).toHaveLength(200);
      // Removeu exatamente msg-001
      expect(state.messages[0].id).toBe("msg-002");
      expect(state.nextCursor).toContain("msg-002");
    });

    it("deve recalcular nextCursor baseado na mensagem mais antiga após pruning", async () => {
      const serverMsgs = generateMessages(210);
      // Dar timestamps controlados para verificar o cursor
      const baseTime = new Date("2026-03-01T12:00:00Z");
      serverMsgs.forEach((m, i) => {
        m.timestamp = new Date(baseTime.getTime() + i * 1000).toISOString();
      });

      mockGetSessionMessagesPaginated.mockResolvedValue(
        makePaginatedResponse(serverMsgs, true, 500, "original-cursor"),
      );

      useChatStore.setState({ activeSessionId: "s1" });
      await useChatStore.getState().loadMessages();

      const state = useChatStore.getState();
      // 210 msgs → pruned para 200, removendo as 10 primeiras
      expect(state.messages).toHaveLength(200);
      expect(state.messages[0].id).toBe("msg-011");
      // Cursor deve conter o ID da mensagem mais antiga remanescente
      expect(state.nextCursor).toContain("msg-011");
      expect(state.hasMoreMessages).toBe(true);
    });
  });

  // ─── Streaming scroll: tool steps e thinking ──────────────────

  describe("streaming scroll — fingerprint detecta tool steps e thinking", () => {
    it("deve notificar subscribers quando toolSteps mudam no streamingMessage", () => {
      // Setup: streaming ativo com content vazio
      useChatStore.setState({
        activeSessionId: "s1",
        messages: [makeMockMessage("m1")],
        isStreaming: true,
        streamingMessage: { id: "sm-1", content: "", thinkingContent: "", toolSteps: [] },
      });

      const changes: Array<{ content: string; toolStepsLen: number }> = [];
      const unsubscribe = useChatStore.subscribe((state) => {
        if (state.streamingMessage) {
          changes.push({
            content: state.streamingMessage.content,
            toolStepsLen: state.streamingMessage.toolSteps.length,
          });
        }
      });

      // Simula onToolStart: adiciona um tool step sem mudar content
      useChatStore.setState((s) => ({
        streamingMessage: s.streamingMessage
          ? { ...s.streamingMessage, toolSteps: [{ id: "ts-1", toolName: "read", status: "running" as const, startedAt: new Date().toISOString() }] }
          : s.streamingMessage,
      }));

      unsubscribe();

      expect(changes).toHaveLength(1);
      expect(changes[0].content).toBe("");
      expect(changes[0].toolStepsLen).toBe(1);
    });

    it("deve notificar subscribers quando thinkingContent muda no streamingMessage", () => {
      useChatStore.setState({
        activeSessionId: "s1",
        messages: [makeMockMessage("m1")],
        isStreaming: true,
        streamingMessage: { id: "sm-1", content: "", thinkingContent: "", toolSteps: [] },
      });

      const changes: Array<{ thinkingLen: number }> = [];
      const unsubscribe = useChatStore.subscribe((state) => {
        if (state.streamingMessage) {
          changes.push({ thinkingLen: state.streamingMessage.thinkingContent.length });
        }
      });

      // Simula onThinkingDelta: adiciona thinking content
      useChatStore.setState((s) => ({
        streamingMessage: s.streamingMessage
          ? { ...s.streamingMessage, thinkingContent: "Let me think about this..." }
          : s.streamingMessage,
      }));

      unsubscribe();

      expect(changes).toHaveLength(1);
      expect(changes[0].thinkingLen).toBeGreaterThan(0);
    });

    it("fingerprint deve mudar para qualquer tipo de crescimento no streamingMessage", () => {
      // Helper que calcula o mesmo fingerprint do ChatPanel
      const getFingerprint = (sm: { content: string; thinkingContent: string; toolSteps: unknown[] } | null) => {
        if (!sm) return 0;
        return sm.content.length + (sm.toolSteps.length * 100_000) + (sm.thinkingContent.length * 10_000_000);
      };

      const base = { content: "", thinkingContent: "", toolSteps: [] as unknown[] };
      const fp0 = getFingerprint(base);

      // Content cresceu → fingerprint muda
      const fp1 = getFingerprint({ ...base, content: "Hello" });
      expect(fp1).not.toBe(fp0);

      // ToolStep adicionada → fingerprint muda
      const fp2 = getFingerprint({ ...base, toolSteps: [{ id: "t1" }] });
      expect(fp2).not.toBe(fp0);
      expect(fp2).not.toBe(fp1); // diferente do caso content

      // ThinkingContent cresceu → fingerprint muda
      const fp3 = getFingerprint({ ...base, thinkingContent: "thinking..." });
      expect(fp3).not.toBe(fp0);
      expect(fp3).not.toBe(fp1);
      expect(fp3).not.toBe(fp2);

      // null → 0
      expect(getFingerprint(null)).toBe(0);
    });

    it("deve detectar transição de tool steps mesmo quando content não muda", () => {
      // Este cenário reproduz o bug: 3 tool calls em sequência sem text delta
      const getFingerprint = (sm: { content: string; thinkingContent: string; toolSteps: unknown[] } | null) => {
        if (!sm) return 0;
        return sm.content.length + (sm.toolSteps.length * 100_000) + (sm.thinkingContent.length * 10_000_000);
      };

      const step1 = { content: "Result: ", thinkingContent: "", toolSteps: [{ id: "t1" }] };
      const step2 = { content: "Result: ", thinkingContent: "", toolSteps: [{ id: "t1" }, { id: "t2" }] };
      const step3 = { content: "Result: ", thinkingContent: "", toolSteps: [{ id: "t1" }, { id: "t2" }, { id: "t3" }] };

      const fp1 = getFingerprint(step1);
      const fp2 = getFingerprint(step2);
      const fp3 = getFingerprint(step3);

      // Cada tool step nova gera fingerprint diferente mesmo sem mudança no content
      expect(fp2).not.toBe(fp1);
      expect(fp3).not.toBe(fp2);
      expect(fp3 - fp2).toBe(fp2 - fp1); // incremento constante (100_000)
    });

    it("onToolStart Caso 2 — commit deve mover streaming para messages e criar novo", () => {
      // Simula streaming ativo com conteúdo
      const initialMsgs = [
        makeMockMessage("placeholder", "assistant", { isStreaming: true }),
      ];

      useChatStore.setState({
        activeSessionId: "s1",
        messages: initialMsgs,
        isStreaming: true,
        streamingMessage: { id: "placeholder", content: "Some text", thinkingContent: "", toolSteps: [] },
      });

      // Simula "Caso 2" do onToolStart: novo messageId → commit + nova streaming
      useChatStore.setState((s) => {
        const sm = s.streamingMessage;
        if (!sm) return {};

        // Commit: atualizar mensagem existente
        const committed = s.messages.map((m) =>
          m.id === sm.id
            ? { ...m, id: sm.id, content: sm.content, isStreaming: false }
            : m,
        );

        // Nova mensagem placeholder
        const newMsg = makeMockMessage("new-msg-id", "assistant", {
          content: "",
          isStreaming: true,
        });

        return {
          messages: [...committed, newMsg],
          isStreaming: true,
          streamingMessage: { id: "new-msg-id", content: "", thinkingContent: "", toolSteps: [{ id: "ts-1", toolName: "bash", status: "running" as const, startedAt: new Date().toISOString() }] },
        };
      });

      const state = useChatStore.getState();
      // Old message committed
      expect(state.messages).toHaveLength(2);
      expect(state.messages[0].content).toBe("Some text");
      expect(state.messages[0].isStreaming).toBe(false);
      // New streaming message
      expect(state.streamingMessage?.id).toBe("new-msg-id");
      expect(state.streamingMessage?.toolSteps).toHaveLength(1);
      // isStreaming continues
      expect(state.isStreaming).toBe(true);
    });
  });

  // ─── Edge cases e resiliência ──────────────────────────────────

  describe("edge cases e resiliência", () => {
    it("não deve executar loadMessages sem activeSessionId", async () => {
      useChatStore.setState({ activeSessionId: null });
      await useChatStore.getState().loadMessages();

      expect(mockGetSessionMessagesPaginated).not.toHaveBeenCalled();
    });

    it("deve manter estado intacto quando fetch falha", async () => {
      const existingMsgs = generateMessages(5);
      useChatStore.setState({
        activeSessionId: "s1",
        messages: existingMsgs,
        hasMoreMessages: true,
        nextCursor: "cursor-old",
      });

      mockGetSessionMessagesPaginated.mockRejectedValue(new Error("Network error"));
      await useChatStore.getState().loadMessages();

      const state = useChatStore.getState();
      // Estado inalterado — não corrompido pelo erro
      expect(state.messages).toHaveLength(5);
      expect(state.hasMoreMessages).toBe(true);
      expect(state.nextCursor).toBe("cursor-old");
    });

    it("deve lidar com resposta vazia do servidor", async () => {
      mockGetSessionMessagesPaginated.mockResolvedValue(
        makePaginatedResponse([], false, 0),
      );

      useChatStore.setState({ activeSessionId: "s1" });
      await useChatStore.getState().loadMessages();

      const state = useChatStore.getState();
      expect(state.messages).toHaveLength(0);
      expect(state.hasMoreMessages).toBe(false);
      expect(state.totalMessages).toBe(0);
    });

    it("deve chamar loadMessages ativamente durante streaming (guard real)", async () => {
      // Esse teste verifica o guard real: chamar loadMessages() com isStreaming=true
      // resulta em early return (nenhuma chamada ao provider)
      const msgs = generateMessages(210);
      useChatStore.setState({
        activeSessionId: "s1",
        messages: msgs,
        isStreaming: true,
        hasMoreMessages: true,
      });

      await useChatStore.getState().loadMessages();

      // Provider nunca foi chamado
      expect(mockGetSessionMessagesPaginated).not.toHaveBeenCalled();
      // Mensagens inalteradas
      expect(useChatStore.getState().messages).toHaveLength(210);
    });
  });

  // ─── Smart merge: preserva mensagens antigas no reload pós-idle ─

  describe("loadMessages smart merge — preserva mensagens mais antigas", () => {
    it("deve preservar mensagens carregadas via scroll-up no reload pós-idle", async () => {
      // User carregou 150 msgs (50 recentes + 2 pages de scroll-up)
      const localMsgs = generateMessages(150);
      useChatStore.setState({
        activeSessionId: "s1",
        messages: localMsgs,
        isStreaming: false,
        hasMoreMessages: true,
        nextCursor: "cursor-old",
      });

      // Server retorna as últimas 50 (msg-101..msg-150 seriam novas, mas nosso
      // generateMessages produz msg-001..msg-050 — IDs distintos dos msg-051..msg-150)
      // Usamos msgs com IDs que NÃO sobrepõem as locais para testar merge puro
      const serverMsgs = Array.from({ length: 50 }, (_, i) =>
        makeMockMessage(`server-${String(i + 1).padStart(3, "0")}`),
      );
      mockGetSessionMessagesPaginated.mockResolvedValue(
        makePaginatedResponse(serverMsgs, true, 200, "cursor-new"),
      );

      await useChatStore.getState().loadMessages();

      const state = useChatStore.getState();
      // 150 (all local, none overlap with server) + 50 (fresh) = 200, exactly at limit
      expect(state.messages).toHaveLength(200);
      // Local mais antigas devem estar no início
      expect(state.messages[0].id).toBe("msg-001");
      // Server messages devem estar no final
      expect(state.messages[state.messages.length - 1].id).toBe("server-050");
      // Cursor preservado do estado anterior (older messages continuam disponíveis)
      expect(state.hasMoreMessages).toBe(true);
    });

    it("deve fazer pruning quando merge excede MAX_MESSAGES_IN_MEMORY", async () => {
      // User carregou 180 msgs locais
      const localMsgs = generateMessages(180);
      useChatStore.setState({
        activeSessionId: "s1",
        messages: localMsgs,
        isStreaming: false,
        hasMoreMessages: true,
        nextCursor: "cursor-old",
      });

      // Server retorna 50 msgs com IDs distintos
      const serverMsgs = Array.from({ length: 50 }, (_, i) =>
        makeMockMessage(`fresh-${String(i + 1).padStart(3, "0")}`),
      );
      mockGetSessionMessagesPaginated.mockResolvedValue(
        makePaginatedResponse(serverMsgs, true, 300, "cursor-new"),
      );

      await useChatStore.getState().loadMessages();

      const state = useChatStore.getState();
      // 180 + 50 = 230 → pruned to 200
      expect(state.messages).toHaveLength(200);
      // Msgs mais antigas foram cortadas
      expect(state.messages[0].id).not.toBe("msg-001");
      // hasMoreMessages deve ser true (por causa do prune)
      expect(state.hasMoreMessages).toBe(true);
      // Cursor sintético gerado pelo prune
      expect(state.nextCursor).not.toBeNull();
      expect(state.nextCursor).toContain(state.messages[0].id);
    });

    it("não deve ativar smart merge quando local ≤ server (reload normal)", async () => {
      // Caso padrão: user tem poucas msgs ou é o load inicial
      const localMsgs = generateMessages(10);
      useChatStore.setState({
        activeSessionId: "s1",
        messages: localMsgs,
        isStreaming: false,
        hasMoreMessages: false,
        nextCursor: null,
      });

      // Server retorna 50 msgs
      const serverMsgs = generateMessages(50);
      mockGetSessionMessagesPaginated.mockResolvedValue(
        makePaginatedResponse(serverMsgs, true, 100, "cursor-x"),
      );

      await useChatStore.getState().loadMessages();

      const state = useChatStore.getState();
      // Normal replace: 50 msgs do servidor
      expect(state.messages).toHaveLength(50);
      expect(state.messages[0].id).toBe("msg-001");
      expect(state.nextCursor).toBe("cursor-x");
    });

    it("deve substituir mensagens que existem no fresh page com versão do servidor", async () => {
      // Msgs locais: msg-001..msg-100
      const localMsgs = generateMessages(100);
      // Alterar conteúdo de uma msg local para verificar que o server substitui
      localMsgs[95].content = "CONTEUDO_LOCAL_ANTIGO";

      useChatStore.setState({
        activeSessionId: "s1",
        messages: localMsgs,
        isStreaming: false,
        hasMoreMessages: true,
        nextCursor: "cursor-old",
      });

      // Server retorna msg-091..msg-100 (últimas 10, sobrepõem com local)
      const serverMsgs = Array.from({ length: 10 }, (_, i) =>
        makeMockMessage(`msg-${String(91 + i).padStart(3, "0")}`),
      );
      mockGetSessionMessagesPaginated.mockResolvedValue(
        makePaginatedResponse(serverMsgs, true, 200, "cursor-new"),
      );

      await useChatStore.getState().loadMessages();

      const state = useChatStore.getState();
      // 90 (older, not in fresh) + 10 (fresh from server) = 100
      expect(state.messages).toHaveLength(100);
      // A msg-096 deve ter o conteúdo do SERVER, não o local antigo
      const msg096 = state.messages.find((m) => m.id === "msg-096");
      expect(msg096).toBeDefined();
      expect(msg096!.content).toBe("Content of msg-096"); // server version
      expect(msg096!.content).not.toBe("CONTEUDO_LOCAL_ANTIGO");
    });
  });

  // ─── restoreLastSession com paginação ─────────────────────────

  describe("restoreLastSession — usa endpoint paginado", () => {
    it("deve usar getSessionMessagesPaginated quando disponível", async () => {
      // Mock getLastActiveSessionId para retornar um ID
      const sessionHelpers = await import("@/lib/session-helpers");
      (sessionHelpers.getLastActiveSessionId as ReturnType<typeof vi.fn>).mockReturnValue("restored-s1");

      // Mock bridge.sessions.list
      const { getActiveBridge } = await import("@/store/providerStore");
       
      const bridge = (getActiveBridge as any)();
      bridge.sessions = {
        list: vi.fn().mockResolvedValue([
          { id: "restored-s1", title: "Test", createdAt: Date.now(), updatedAt: Date.now() },
        ]),
      };

      // Server retorna 30 msgs paginadas
      const serverMsgs = generateMessages(30);
      mockGetSessionMessagesPaginated.mockResolvedValue(
        makePaginatedResponse(serverMsgs, true, 100, "cursor-restore"),
      );

      // Simular provider pronto (pular waitForProviderReady)
      useChatStore.setState({ providerReady: true });

      await useChatStore.getState().restoreLastSession();

      const state = useChatStore.getState();
      // Deve ter usado paginated (não o legacy getSessionMessages)
      expect(mockGetSessionMessagesPaginated).toHaveBeenCalledWith(
        "restored-s1",
        expect.objectContaining({ limit: 15 }),
      );
      // Deve ter setado pagination state
      expect(state.hasMoreMessages).toBe(true);
      expect(state.nextCursor).toBe("cursor-restore");
      expect(state.totalMessages).toBe(100);
      expect(state.messages).toHaveLength(30);
      expect(state.isLoading).toBe(false);
      expect(state.activeSessionId).toBe("restored-s1");

      // Cleanup
      (sessionHelpers.getLastActiveSessionId as ReturnType<typeof vi.fn>).mockReturnValue(null);
    });
  });
});

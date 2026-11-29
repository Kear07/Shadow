/**
 * Testes das inline actions do chatStore — setters triviais e ações simples
 * que não justificam módulo próprio.
 *
 * Cobre: setMessages, setCurrentDraft, setSessionInputMode, addMessage,
 * updateMessage, clearMessages, setPendingCount, addSystemNotification,
 * dismissNotification, toggleSidebar, setSidebarTab, showAgentHome,
 * setViewingAgent, openSettings, closeSettings, setReplyingTo,
 * setCreatingAgent, markSessionRead, setContextUsage, setSessionTodos.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Mockar dependências externas antes de importar o store
vi.mock("@/lib/session-helpers", () => ({
  setSessionInputMode: vi.fn(),
  getSessionInputMode: vi.fn(() => "chat"),
  getSessionDisabledMcpServers: vi.fn(() => []),
  setSessionDisabledMcpServers: vi.fn(),
  toggleSessionMcpServer: vi.fn(),
  removeSessionDirectory: vi.fn(),
  removeSessionDisabledMcpServers: vi.fn(),
  removeSessionDisabledSkills: vi.fn(),
  removeSessionThinkingBudget: vi.fn(),
  PENDING_SESSION_KEY: '__pending__',
  getSessionContextUsage: vi.fn(() => null),
}));

vi.mock("../chat/helpers", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    validateAndFixSelectedModel: vi.fn(),
  };
});

vi.mock("../chat/session-actions", () => ({
  createLoadSessions: () => vi.fn(),
  createSwitchSession: () => vi.fn(),
  createCreateNewSession: () => vi.fn(),
  createRestoreLastSession: () => vi.fn(),
  createCreateSessionWithModel: () => vi.fn(),
  createCreateAgentSession: () => vi.fn(),
  createUpdateSessionModel: () => vi.fn(),
  createDeleteSession: () => vi.fn(),
  createDeleteMessage: () => vi.fn(),
  createForkSession: () => vi.fn(),
  createRegisterChildSession: () => vi.fn(),
  createUpdateChildSession: () => vi.fn(),
  createNavigateToChild: () => vi.fn(),
  createNavigateBack: () => vi.fn(),
  createSetWorkingDirectory: () => vi.fn(),
  saveOutgoingSessionState: vi.fn(),
}));

vi.mock("../chat/question-actions", () => ({
  createAddPendingQuestion: () => vi.fn(),
  createRemovePendingQuestion: () => vi.fn(),
  createAnswerQuestion: () => vi.fn(),
  createRejectQuestion: () => vi.fn(),
  createCleanupStaleQuestions: () => vi.fn(),
  QUESTION_TIMEOUT_MS: 300000,
}));

vi.mock("../chat/streaming-actions", () => ({
  createSendMessage: () => vi.fn(),
}));

vi.mock("../chat/message-loading", () => ({
  createLoadMessages: () => vi.fn(),
  createLoadOlderMessages: () => vi.fn(),
}));

vi.mock("../chat/queue-actions", () => ({
  createEnqueueMessage: () => vi.fn(),
  createClearSessionQueue: () => vi.fn(),
  createRemoveFromQueue: () => vi.fn(),
  createGetActiveSessionQueue: () => vi.fn(() => []),
  createProcessNextInQueue: () => vi.fn(),
}));

vi.mock("../chat/abort-compact-actions", () => ({
  createAbortCurrentSession: () => vi.fn(),
  createCompactSession: () => vi.fn(),
}));

vi.mock("../chat/provider-lifecycle", () => ({
  createInitializeProvider: () => vi.fn(),
  createDestroyProvider: () => vi.fn(),
}));

import { useChatStore } from "@/store/chatStore";
import type { ChatMessage } from "@shadow/shared";

function makeMsg(overrides: Partial<ChatMessage> = {}): ChatMessage {
  return {
    id: `msg-${Math.random().toString(36).slice(2, 8)}`,
    role: "assistant",
    content: "conteúdo teste",
    timestamp: new Date().toISOString(),
    ...overrides,
  } as ChatMessage;
}

beforeEach(() => {
  vi.useFakeTimers();
  useChatStore.setState({
    messages: [],
    activeSessionId: "sess-1",
    systemNotifications: [],
    pendingCount: 0,
    streamingMessage: null,
    isStreaming: false,
    sidebarOpen: true,
    sidebarTab: "agents",
    viewingAgentId: null,
    creatingAgent: false,
    settingsOpen: false,
    settingsTab: "general",
    replyingTo: null,
    unreadSessionIds: ["sess-2", "sess-3"],
    contextUsage: null,
    sessionTodos: [],
    isLoading: false,
    currentDraft: "",
    sessionInputMode: undefined,
  });
});

afterEach(() => {
  vi.useRealTimers();
});

// ════════════════════════════════════════════
// Setters triviais
// ════════════════════════════════════════════

describe("chatStore — setters triviais", () => {
  it("setMessages substitui array de mensagens", () => {
    const msgs = [makeMsg({ id: "m1" }), makeMsg({ id: "m2" })];
    useChatStore.getState().setMessages(msgs);
    expect(useChatStore.getState().messages).toHaveLength(2);
    expect(useChatStore.getState().messages[0].id).toBe("m1");
  });

  it("setCurrentDraft atualiza o rascunho", () => {
    useChatStore.getState().setCurrentDraft("rascunho de teste");
    expect(useChatStore.getState().currentDraft).toBe("rascunho de teste");
  });

  it("setSessionInputMode atualiza mode e persiste quando sessionId existe", async () => {
    const { setSessionInputMode } = await import("@/lib/session-helpers");
    useChatStore.getState().setSessionInputMode("plan");
    expect(useChatStore.getState().sessionInputMode).toBe("plan");
    expect(setSessionInputMode).toHaveBeenCalledWith("sess-1", "plan");
  });

  it("setSessionInputMode NÃO persiste quando activeSessionId é null", async () => {
    const { setSessionInputMode } = await import("@/lib/session-helpers");
    vi.mocked(setSessionInputMode).mockClear();
    useChatStore.setState({ activeSessionId: null });
    useChatStore.getState().setSessionInputMode("plan");
    expect(useChatStore.getState().sessionInputMode).toBe("plan");
    expect(setSessionInputMode).not.toHaveBeenCalled();
  });
});

// ════════════════════════════════════════════
// addMessage
// ════════════════════════════════════════════

describe("chatStore — addMessage", () => {
  it("adiciona mensagem normal ao array", () => {
    const msg = makeMsg({ id: "m1", role: "assistant" });
    useChatStore.getState().addMessage(msg);
    expect(useChatStore.getState().messages).toHaveLength(1);
    expect(useChatStore.getState().messages[0].id).toBe("m1");
  });

  it("mensagem system vira notificação (não vai pra messages)", () => {
    const msg = makeMsg({ id: "sys-1", role: "system", content: "Aviso" });
    useChatStore.getState().addMessage(msg);
    expect(useChatStore.getState().systemNotifications).toHaveLength(1);
    expect(useChatStore.getState().systemNotifications[0].content).toBe("Aviso");
    // Não adiciona em messages
    expect(useChatStore.getState().messages).toHaveLength(0);
  });

  it("notificação system é auto-dismissada após 8s", () => {
    const msg = makeMsg({ id: "sys-1", role: "system", content: "Aviso" });
    useChatStore.getState().addMessage(msg);
    expect(useChatStore.getState().systemNotifications).toHaveLength(1);
    vi.advanceTimersByTime(8000);
    expect(useChatStore.getState().systemNotifications).toHaveLength(0);
  });

  it("evita duplicata por ID", () => {
    const msg = makeMsg({ id: "dup-1" });
    useChatStore.getState().addMessage(msg);
    useChatStore.getState().addMessage(msg);
    expect(useChatStore.getState().messages).toHaveLength(1);
  });

  it("substitui mensagem temp por mensagem real do server", () => {
    const tempMsg = makeMsg({ id: "temp-abc", role: "user", content: "olá" });
    useChatStore.setState({ messages: [tempMsg] });

    const realMsg = makeMsg({ id: "real-123", role: "user", content: "olá" });
    useChatStore.getState().addMessage(realMsg);

    expect(useChatStore.getState().messages).toHaveLength(1);
    expect(useChatStore.getState().messages[0].id).toBe("real-123");
  });

  it("NÃO substitui temp se conteúdo é diferente", () => {
    const tempMsg = makeMsg({ id: "temp-abc", role: "user", content: "olá" });
    useChatStore.setState({ messages: [tempMsg] });

    const realMsg = makeMsg({ id: "real-123", role: "user", content: "tchau" });
    useChatStore.getState().addMessage(realMsg);

    expect(useChatStore.getState().messages).toHaveLength(2);
  });

  it("mensagem de user com ID temp NÃO tenta substituir", () => {
    const tempMsg = makeMsg({ id: "temp-abc", role: "user", content: "olá" });
    useChatStore.setState({ messages: [tempMsg] });

    // Outra temp — não substitui, é adicionada (ou detecta duplicate)
    const anotherTemp = makeMsg({ id: "temp-def", role: "user", content: "olá" });
    useChatStore.getState().addMessage(anotherTemp);

    // temp-def starts with "temp-" so it won't try to replace
    expect(useChatStore.getState().messages).toHaveLength(2);
  });
});

// ════════════════════════════════════════════
// updateMessage
// ════════════════════════════════════════════

describe("chatStore — updateMessage", () => {
  it("atualiza campos de uma mensagem existente", () => {
    const msg = makeMsg({ id: "m1", content: "antes" });
    useChatStore.setState({ messages: [msg] });
    useChatStore.getState().updateMessage("m1", { content: "depois" });
    expect(useChatStore.getState().messages[0].content).toBe("depois");
  });

  it("não altera mensagens com ID diferente", () => {
    const msg1 = makeMsg({ id: "m1", content: "A" });
    const msg2 = makeMsg({ id: "m2", content: "B" });
    useChatStore.setState({ messages: [msg1, msg2] });
    useChatStore.getState().updateMessage("m1", { content: "X" });
    expect(useChatStore.getState().messages[1].content).toBe("B");
  });
});

// ════════════════════════════════════════════
// clearMessages
// ════════════════════════════════════════════

describe("chatStore — clearMessages", () => {
  it("limpa messages, streaming e pendingCount", () => {
    useChatStore.setState({
      messages: [makeMsg()],
      pendingCount: 3,
      streamingMessage: { id: "x", content: "", thinkingContent: "", toolSteps: [] },
      isStreaming: true,
    });
    useChatStore.getState().clearMessages();
    const s = useChatStore.getState();
    expect(s.messages).toHaveLength(0);
    expect(s.pendingCount).toBe(0);
    expect(s.streamingMessage).toBeNull();
    expect(s.isStreaming).toBe(false);
    expect(s.activeSessionId).toBeNull();
  });
});

// ════════════════════════════════════════════
// setPendingCount
// ════════════════════════════════════════════

describe("chatStore — setPendingCount", () => {
  it("seta valor positivo", () => {
    useChatStore.getState().setPendingCount(5);
    expect(useChatStore.getState().pendingCount).toBe(5);
  });

  it("Math.max(0, count) — não aceita negativo", () => {
    useChatStore.getState().setPendingCount(-3);
    expect(useChatStore.getState().pendingCount).toBe(0);
  });
});

// ════════════════════════════════════════════
// Notificações do Sistema
// ════════════════════════════════════════════

describe("chatStore — notificações", () => {
  it("addSystemNotification adiciona e auto-dismiss após 8s", () => {
    useChatStore.getState().addSystemNotification({ id: "n1", content: "Aviso", createdAt: new Date().toISOString() });
    expect(useChatStore.getState().systemNotifications).toHaveLength(1);
    vi.advanceTimersByTime(8000);
    expect(useChatStore.getState().systemNotifications).toHaveLength(0);
  });

  it("dismissNotification remove por ID", () => {
    useChatStore.setState({
      systemNotifications: [
        { id: "n1", content: "A", createdAt: "" },
        { id: "n2", content: "B", createdAt: "" },
      ],
    });
    useChatStore.getState().dismissNotification("n1");
    expect(useChatStore.getState().systemNotifications).toHaveLength(1);
    expect(useChatStore.getState().systemNotifications[0].id).toBe("n2");
  });
});

// ════════════════════════════════════════════
// Sidebar & UI
// ════════════════════════════════════════════

describe("chatStore — sidebar & UI", () => {
  it("toggleSidebar inverte sidebarOpen", () => {
    expect(useChatStore.getState().sidebarOpen).toBe(true);
    useChatStore.getState().toggleSidebar();
    expect(useChatStore.getState().sidebarOpen).toBe(false);
    useChatStore.getState().toggleSidebar();
    expect(useChatStore.getState().sidebarOpen).toBe(true);
  });

  it("setSidebarTab atualiza tab", () => {
    useChatStore.getState().setSidebarTab("sessions");
    expect(useChatStore.getState().sidebarTab).toBe("sessions");
  });

  it("showAgentHome reseta estado completo", () => {
    useChatStore.setState({
      viewingAgentId: "agent-1",
      activeSessionId: "sess-1",
      messages: [makeMsg()],
      isStreaming: true,
      pendingCount: 2,
    });
    useChatStore.getState().showAgentHome();
    const s = useChatStore.getState();
    expect(s.viewingAgentId).toBeNull();
    expect(s.activeSessionId).toBeNull();
    expect(s.messages).toHaveLength(0);
    expect(s.isStreaming).toBe(false);
    expect(s.pendingCount).toBe(0);
    expect(s.sidebarTab).toBe("agents");
  });

  it("setViewingAgent com agentId reseta streaming/messages", () => {
    useChatStore.setState({ isStreaming: true, messages: [makeMsg()], pendingCount: 3 });
    useChatStore.getState().setViewingAgent("agent-2");
    const s = useChatStore.getState();
    expect(s.viewingAgentId).toBe("agent-2");
    expect(s.activeSessionId).toBeNull();
    expect(s.messages).toHaveLength(0);
    expect(s.isStreaming).toBe(false);
    expect(s.pendingCount).toBe(0);
  });

  it("setViewingAgent(null) limpa viewingAgentId e reseta streaming", () => {
    useChatStore.setState({ viewingAgentId: "agent-2", isStreaming: true, pendingCount: 2 });
    useChatStore.getState().setViewingAgent(null);
    const s = useChatStore.getState();
    expect(s.viewingAgentId).toBeNull();
    expect(s.isStreaming).toBe(false);
    expect(s.pendingCount).toBe(0);
  });

  it("openSettings abre com tab custom", () => {
    useChatStore.getState().openSettings("providers");
    expect(useChatStore.getState().settingsOpen).toBe(true);
    expect(useChatStore.getState().settingsTab).toBe("providers");
  });

  it("openSettings sem tab usa 'general'", () => {
    useChatStore.getState().openSettings();
    expect(useChatStore.getState().settingsTab).toBe("general");
  });

  it("closeSettings fecha", () => {
    useChatStore.setState({ settingsOpen: true });
    useChatStore.getState().closeSettings();
    expect(useChatStore.getState().settingsOpen).toBe(false);
  });

  it("setReplyingTo atualiza referência", () => {
    const ref = { messageId: "m1", content: "ref", role: "user" as const };
    useChatStore.getState().setReplyingTo(ref);
    expect(useChatStore.getState().replyingTo).toEqual(ref);
  });

  it("setCreatingAgent(true) ativa modo criação", () => {
    useChatStore.setState({ messages: [makeMsg()], activeSessionId: "sess-1", viewingAgentId: "a1" });
    useChatStore.getState().setCreatingAgent(true);
    const s = useChatStore.getState();
    expect(s.creatingAgent).toBe(true);
    // Note: messages/sessionId/viewingAgentId are intentionally NOT cleared
    // The render condition is creatingAgent && messages.length === 0; sidebar handles clearing
  });

  it("setCreatingAgent(false) desativa e reseta streaming", () => {
    useChatStore.setState({ creatingAgent: true, isStreaming: true, pendingCount: 5 });
    useChatStore.getState().setCreatingAgent(false);
    const s = useChatStore.getState();
    expect(s.creatingAgent).toBe(false);
    expect(s.isStreaming).toBe(false);
    expect(s.pendingCount).toBe(0);
  });

  it("markSessionRead remove sessionId da lista", () => {
    useChatStore.getState().markSessionRead("sess-2");
    expect(useChatStore.getState().unreadSessionIds).toEqual(["sess-3"]);
  });

  it("setContextUsage atualiza info", () => {
    const info = { estimatedTokens: 1000, contextLimit: 128000, usage: 0.78, messageCount: 10 };
    useChatStore.getState().setContextUsage(info);
    expect(useChatStore.getState().contextUsage).toEqual(info);
  });

  it("setSessionTodos atualiza lista", () => {
    const todos = [{ id: "t1", content: "A", status: "pending" as const, priority: "medium" as const }];
    useChatStore.getState().setSessionTodos(todos);
    expect(useChatStore.getState().sessionTodos).toEqual(todos);
  });
});

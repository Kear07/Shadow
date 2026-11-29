/**
 * Testes para store/chat/session-actions.ts
 *
 * Foco: rebuildSessionsMap chamado após mutações de sessions,
 * navigateToChild usando sessionsMap.get() em vez de sessions.find(),
 * e rebuildChildSessions para reconstruir sessões filhas com identidade de agente.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { rebuildChildSessions } from "../session-actions";
import type { SessionListItem } from "@shadow/shared";

// ── Mocks ──────────────────────────────────────────────────────────

// vi.hoisted garante que as variáveis ficam disponíveis no escopo hoisted do vi.mock
const {
  mockSessionsList,
  mockSessionsDelete,
  mockGetSessionMessages,
  mockGetSessionMessagesPaginated,
  mockCreateSession,
  mockUpdateSessionModel,
  mockGetSessionTodos,
} = vi.hoisted(() => ({
  mockSessionsList: vi.fn<() => Promise<any[]>>(),
  mockSessionsDelete: vi.fn().mockResolvedValue(undefined),
  mockGetSessionMessages: vi.fn().mockResolvedValue([]),
  mockGetSessionMessagesPaginated: vi.fn().mockResolvedValue({
    messages: [],
    hasMore: false,
    total: 0,
  }),
  mockCreateSession: vi.fn().mockResolvedValue({ id: "new-1", title: "Nova sessão" }),
  mockUpdateSessionModel: vi.fn().mockResolvedValue(true),
  mockGetSessionTodos: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/store/providerStore", () => {
  const fakeProvider = {
    getSessionMessages: (...args: unknown[]) => mockGetSessionMessages(...args),
    getSessionMessagesPaginated: (...args: unknown[]) => mockGetSessionMessagesPaginated(...args),
    createSession: (...args: unknown[]) => mockCreateSession(...args),
    updateSessionModel: (...args: unknown[]) => mockUpdateSessionModel(...args),
    getSessionTodos: (...args: unknown[]) => mockGetSessionTodos(...args),
    sendMessage: vi.fn(),
    abort: vi.fn(),
    destroy: vi.fn(),
    id: "ghost",
    name: "Ghost",
    setGlobalCallbacks: vi.fn(),
    updateDirectory: vi.fn(),
  };
  const fakeBridge = {
    ...fakeProvider,
    ai: fakeProvider,
    sessions: {
      list: () => mockSessionsList(),
      delete: (...args: unknown[]) => mockSessionsDelete(...args),
      rename: vi.fn(),
      deleteMessage: vi.fn(),
    },
    questions: { answer: vi.fn(), reject: vi.fn() },
    config: { read: vi.fn(), update: vi.fn() },
    setGlobalCallbacks: vi.fn(),
    initialize: vi.fn().mockResolvedValue(true),
  };
  return {
    getActiveBridge: vi.fn(() => fakeBridge),
    ensureBridgeAI: vi.fn(() => fakeProvider),
  };
});

vi.mock("@/store/settingsStore", () => ({
  useSettingsStore: {
    getState: vi.fn(() => ({ inputMode: "build", thinkingBudget: "medium", setThinkingBudget: vi.fn() })),
    subscribe: vi.fn(() => vi.fn()),
  },
}));

vi.mock("@/store/flagsStore", () => ({
  useFlagsStore: {
    getState: vi.fn(() => ({
      isEnabled: vi.fn(() => false),
    })),
  },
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
  cleanupSessionData: vi.fn(),
  getSessionDisabledMcpServers: vi.fn(() => []),
  setSessionDisabledMcpServers: vi.fn(),
  toggleSessionMcpServer: vi.fn(),
  removeSessionDisabledMcpServers: vi.fn(),
  getSessionDisabledSkills: vi.fn(() => []),
  setSessionDisabledSkills: vi.fn(),
  removeSessionDisabledSkills: vi.fn(),
  getSessionContextUsage: vi.fn(() => null),
  PENDING_SESSION_KEY: '__pending__',
}));

vi.mock("../../agentStore", () => ({
  useAgentStore: {
    getState: vi.fn(() => ({
      getAgent: (id: string) => {
        const agents: Record<string, { id: string; name: string; emoji: string; avatar: string }> = {
          "agent-1": { id: "agent-1", name: "Code Master", emoji: "🧑‍💻", avatar: "https://example.com/avatar.png" },
          "agent-2": { id: "agent-2", name: "Reviewer", emoji: "👀", avatar: "" },
        };
        return agents[id];
      },
      createAgentSession: vi.fn().mockResolvedValue({ id: "agent-sess-1", title: "Test Session" }),
    })),
  },
}));

import {
  createLoadSessions,
  createUpdateSessionModel,
  createDeleteSession,
  createRestoreLastSession,
  createNavigateToChild,
  createSwitchSession,
  createCreateNewSession,
  createCreateSessionWithModel,
  createCreateAgentSession,
  createDeleteMessage,
  createRegisterChildSession,
  createUpdateChildSession,
  createNavigateBack,
  createSetWorkingDirectory,
} from "../session-actions";
import { rebuildSessionsMap, EMPTY_SESSIONS_MAP } from "../types";
import {
  setIsLoadingSessions,
  setInitialTabResolved,
} from "../helpers";
import { getLastActiveSessionId, cleanupSessionData, saveDraft, clearDraft, setLastActiveSessionId, setSessionDirectory, removeSessionDirectory, removeSessionDisabledMcpServers, removeSessionDisabledSkills, getSessionThinkingBudget, setSessionThinkingBudget, removeSessionThinkingBudget } from "@/lib/session-helpers";
import { getActiveBridge, ensureBridgeAI } from "@/store/providerStore";
import { saveOutgoingSessionState } from "../session-actions";
import { useFlagsStore } from "@/store/flagsStore";
import { useSettingsStore } from "@/store/settingsStore";

// ── Helpers ────────────────────────────────────────────────────────

function makeSession(id: string, title?: string) {
  return { id, title: title || `Session ${id}`, createdAt: Date.now(), updatedAt: Date.now() };
}

function makeSetGet(initial?: Record<string, any>) {
  let state: any = {
    activeSessionId: null,
    sessions: [],
    sessionsMap: EMPTY_SESSIONS_MAP,
    messages: [],
    isLoading: false,
    isStreaming: false,
    streamingMessage: null,
    pendingCount: 0,
    providerReady: true,
    busySessionIds: [],
    todosMap: {},
    questionsMap: {},
    childSessionsMap: {},
    questionSessionIds: [],
    errorSessionIds: [],
    messageQueues: {},
    currentDraft: "",
    sessionInputMode: "build",
    workingDirectory: null,
    gitBranch: null,
    hasMoreMessages: false,
    nextCursor: null,
    isLoadingOlder: false,
    totalMessages: 0,
    pendingQuestions: [],
    sessionTodos: [],
    unreadSessionIds: [],
    childSessions: {},
    viewingChildSessionId: null,
    childViewMessages: [],
    childViewStreaming: null,
    childViewLoading: false,
    parentSessionTitle: "",
    contextUsage: null,
    lastSentModel: null,
    sidebarTab: "sessions",
    viewingAgentId: null,
    creatingAgent: false,
    loadSessions: vi.fn(),
    markSessionRead: vi.fn(),
    processNextInQueue: vi.fn(),
    ...initial,
  };
  const set = vi.fn((partial: any) => {
    const update = typeof partial === "function" ? partial(state) : partial;
    if (update !== state) {
      state = { ...state, ...update };
    }
  });
  const get = vi.fn(() => state);
  return { set, get, getState: () => state };
}

// ── Test setup ────────────────────────────────────────────────────

beforeEach(() => {
  vi.clearAllMocks();
  // Reset module-level guards
  setIsLoadingSessions(false);
  setInitialTabResolved(false);
});

// ── Tests: loadSessions ────────────────────────────────────────────

describe("createLoadSessions — rebuildSessionsMap", () => {
  it("deve setar sessionsMap junto com sessions após carregar", async () => {
    const sessions = [makeSession("a"), makeSession("b")];
    mockSessionsList.mockResolvedValueOnce(sessions);

    const { set, get, getState } = makeSetGet();
    const loadSessions = createLoadSessions(set, get);
    await loadSessions();

    // set deve ter sido chamado com sessions e sessionsMap
    const setCall = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0](getState()) : call[0];
      return arg.sessions && arg.sessionsMap;
    });
    expect(setCall).toBeDefined();

    const update = typeof setCall![0] === "function" ? setCall![0](getState()) : setCall![0];
    expect(update.sessions).toBeDefined();
    expect(update.sessionsMap).toBeInstanceOf(Map);
    expect(update.sessionsMap.size).toBe(2);
    expect(update.sessionsMap.get("a")).toBeDefined();
    expect(update.sessionsMap.get("b")).toBeDefined();
  });

  it("deve ordenar sessions por updatedAt (mais recente primeiro)", async () => {
    const sessions = [
      { ...makeSession("old"), updatedAt: 1000 },
      { ...makeSession("new"), updatedAt: 5000 },
      { ...makeSession("mid"), updatedAt: 3000 },
    ];
    mockSessionsList.mockResolvedValueOnce(sessions);

    const { set, get, getState } = makeSetGet();
    const loadSessions = createLoadSessions(set, get);
    await loadSessions();

    const setCall = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0](getState()) : call[0];
      return arg.sessions;
    });
    const update = typeof setCall![0] === "function" ? setCall![0](getState()) : setCall![0];
    expect(update.sessions.map((s: any) => s.id)).toEqual(["new", "mid", "old"]);
  });
});

// ── Tests: updateSessionModel ──────────────────────────────────────

describe("createUpdateSessionModel — rebuildSessionsMap", () => {
  it("deve reconstruir sessionsMap após atualizar model da sessão", async () => {
    const sessions = [
      { ...makeSession("s1"), providerID: "old-prov", modelID: "old-model" },
      makeSession("s2"),
    ];
    const { set, get, getState } = makeSetGet({
      sessions,
      sessionsMap: rebuildSessionsMap(sessions),
    });

    const updateSessionModel = createUpdateSessionModel(set, get);
    const result = await updateSessionModel("s1", "new-prov/new-model");

    expect(result).toBe(true);

    // A chamada set com updater function deve produzir sessionsMap atualizado
    const updaterCall = set.mock.calls.find((call: any[]) => typeof call[0] === "function");
    expect(updaterCall).toBeDefined();

    const prevState = { sessions, sessionsMap: rebuildSessionsMap(sessions) };
    const update = updaterCall![0](prevState);
    expect(update.sessionsMap).toBeInstanceOf(Map);
    expect(update.sessionsMap.size).toBe(2);
    // Sessão atualizada deve ter novos IDs do model
    const updatedSession = update.sessionsMap.get("s1");
    expect(updatedSession.providerID).toBe("new-prov");
    expect(updatedSession.modelID).toBe("new-model");
  });

  it("deve retornar false se provider rejeitar o update", async () => {
    mockUpdateSessionModel.mockResolvedValueOnce(false);

    const { set, get } = makeSetGet({
      sessions: [makeSession("s1")],
      sessionsMap: rebuildSessionsMap([makeSession("s1")]),
    });

    const updateSessionModel = createUpdateSessionModel(set, get);
    const result = await updateSessionModel("s1", "prov/model");

    expect(result).toBe(false);
    // set não deve ter sido chamado com updater
    const updaterCalls = set.mock.calls.filter((call: any[]) => typeof call[0] === "function");
    expect(updaterCalls).toHaveLength(0);
  });
});

// ── Tests: deleteSession ────────────────────────────────────────────

describe("createDeleteSession — rebuildSessionsMap", () => {
  it("deve reconstruir sessionsMap após deletar sessão", async () => {
    const sessions = [makeSession("keep"), makeSession("del")];
    const { set, get } = makeSetGet({
      sessions,
      sessionsMap: rebuildSessionsMap(sessions),
    });

    const deleteSession = createDeleteSession(set, get);
    await deleteSession("del");

    // Deve ter chamado set com sessions e sessionsMap atualizados
    const setCall = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0]({}) : call[0];
      return arg.sessions !== undefined && arg.sessionsMap !== undefined;
    });
    expect(setCall).toBeDefined();

    const update = typeof setCall![0] === "function" ? setCall![0]({}) : setCall![0];
    expect(update.sessionsMap).toBeInstanceOf(Map);
    expect(update.sessionsMap.size).toBe(1);
    expect(update.sessionsMap.get("keep")).toBeDefined();
    expect(update.sessionsMap.get("del")).toBeUndefined();
  });

  it("deve limpar activeSessionId se for a sessão deletada", async () => {
    const sessions = [makeSession("s1")];
    const { set, get } = makeSetGet({
      sessions,
      sessionsMap: rebuildSessionsMap(sessions),
      activeSessionId: "s1",
    });

    const deleteSession = createDeleteSession(set, get);
    await deleteSession("s1");

    // Deve ter um set com activeSessionId: null
    const clearCall = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0]({}) : call[0];
      return arg.activeSessionId === null;
    });
    expect(clearCall).toBeDefined();
  });
});

// ── Tests: restoreLastSession ──────────────────────────────────────

describe("createRestoreLastSession — rebuildSessionsMap", () => {
  it("deve reconstruir sessionsMap ao adicionar sessão restaurada que não existia", async () => {
    const restoredSession = makeSession("restored", "Restored session");
    mockSessionsList.mockResolvedValueOnce([restoredSession]);
    vi.mocked(getLastActiveSessionId).mockReturnValue("restored");

    const { set, get, getState } = makeSetGet({
      providerReady: true,
      sessions: [],
      sessionsMap: EMPTY_SESSIONS_MAP,
    });

    const restoreLastSession = createRestoreLastSession(set, get);
    await restoreLastSession();

    // Deve ter chamado um set updater que adiciona a sessão e reconstrói sessionsMap
    const updaterCalls = set.mock.calls.filter((call: any[]) => typeof call[0] === "function");
    // Pelo menos uma chamada updater deve produzir sessionsMap
    const callWithMap = updaterCalls.find((call: any[]) => {
      const result = call[0]({ sessions: [], sessionsMap: EMPTY_SESSIONS_MAP });
      return result.sessionsMap instanceof Map;
    });
    expect(callWithMap).toBeDefined();

    if (callWithMap) {
      const result = callWithMap[0]({ sessions: [], sessionsMap: EMPTY_SESSIONS_MAP });
      expect(result.sessionsMap).toBeInstanceOf(Map);
      // Deve ter a sessão restaurada
      expect(result.sessions.length).toBeGreaterThan(0);
    }
  });
});

// ── Tests: navigateToChild ──────────────────────────────────────────

describe("createNavigateToChild — sessionsMap.get()", () => {
  it("deve usar sessionsMap.get() pra pegar título da sessão pai", async () => {
    const sessions = [makeSession("parent", "Sessão principal bonita")];
    const sessionsMap = rebuildSessionsMap(sessions);

    const { set, get } = makeSetGet({
      activeSessionId: "parent",
      sessions,
      sessionsMap,
    });

    mockGetSessionMessages.mockResolvedValueOnce([]);

    const navigateToChild = createNavigateToChild(set, get);
    await navigateToChild("child-1");

    // Deve ter setado parentSessionTitle com o título da sessão pai
    const setCall = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0]({}) : call[0];
      return arg.parentSessionTitle !== undefined;
    });
    expect(setCall).toBeDefined();
    const update = typeof setCall![0] === "function" ? setCall![0]({}) : setCall![0];
    expect(update.parentSessionTitle).toBe("Sessão principal bonita");
  });

  it("deve usar 'Sessão principal' como fallback quando sessionsMap não tem a sessão", async () => {
    const { set, get } = makeSetGet({
      activeSessionId: "parent",
      sessions: [],
      sessionsMap: EMPTY_SESSIONS_MAP,
    });

    mockGetSessionMessages.mockResolvedValueOnce([]);

    const navigateToChild = createNavigateToChild(set, get);
    await navigateToChild("child-1");

    const setCall = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0]({}) : call[0];
      return arg.parentSessionTitle !== undefined;
    });
    expect(setCall).toBeDefined();
    const update = typeof setCall![0] === "function" ? setCall![0]({}) : setCall![0];
    expect(update.parentSessionTitle).toBe("Sessão principal");
  });

  it("deve setar childViewLoading=true e depois false após carregar mensagens", async () => {
    const sessions = [makeSession("parent", "Parent")];
    const { set, get } = makeSetGet({
      activeSessionId: "parent",
      sessions,
      sessionsMap: rebuildSessionsMap(sessions),
    });

    const msgs = [{ id: "m1", role: "assistant", content: "Hello" }];
    mockGetSessionMessages.mockResolvedValueOnce(msgs);

    const navigateToChild = createNavigateToChild(set, get);
    await navigateToChild("child-1");

    // Primeira chamada: childViewLoading=true
    const loadingCall = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0]({}) : call[0];
      return arg.childViewLoading === true;
    });
    expect(loadingCall).toBeDefined();

    // Segunda chamada: childViewLoading=false com mensagens
    const doneCall = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0]({}) : call[0];
      return arg.childViewLoading === false && arg.childViewMessages;
    });
    expect(doneCall).toBeDefined();
  });

  it("deve usar 'Sessão principal' quando activeSessionId é null", async () => {
    const { set, get } = makeSetGet({
      activeSessionId: null,
      sessions: [],
      sessionsMap: EMPTY_SESSIONS_MAP,
    });

    mockGetSessionMessages.mockResolvedValueOnce([]);

    const navigateToChild = createNavigateToChild(set, get);
    await navigateToChild("child-1");

    const setCall = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0]({}) : call[0];
      return arg.parentSessionTitle !== undefined;
    });
    expect(setCall).toBeDefined();
    const update = typeof setCall![0] === "function" ? setCall![0]({}) : setCall![0];
    expect(update.parentSessionTitle).toBe("Sessão principal");
  });
});

// ── Tests: rebuildChildSessions ──────────────────────────────────────

describe("rebuildChildSessions", () => {
  const now = Date.now();

  const baseSessions: SessionListItem[] = [
    {
      id: "parent-1",
      title: "Parent Session",
      createdAt: now - 10000,
      updatedAt: now - 5000,
    },
    {
      id: "child-1",
      title: "Find files",
      createdAt: now - 8000,
      updatedAt: now - 3000,
      parentId: "parent-1",
      agents: [{ agentId: "agent-1", role: "primary", joinedAt: now }],
    },
    {
      id: "child-2",
      title: "Review code",
      createdAt: now - 6000,
      updatedAt: now - 2000,
      parentId: "parent-1",
      agents: [{ agentId: "agent-2", role: "primary", joinedAt: now }],
    },
    {
      id: "child-other",
      title: "Other child",
      createdAt: now - 4000,
      updatedAt: now - 1000,
      parentId: "parent-2", // different parent
    },
  ];

  it("should rebuild child sessions with agent info", () => {
    const result = rebuildChildSessions("parent-1", baseSessions);

    expect(Object.keys(result)).toHaveLength(2);

    const child1 = result["child-1"];
    expect(child1).toBeDefined();
    expect(child1.sessionId).toBe("child-1");
    expect(child1.parentSessionId).toBe("parent-1");
    expect(child1.description).toBe("Find files");
    expect(child1.agent).toBe("invoke");
    expect(child1.status).toBe("completed");
    expect(child1.agentId).toBe("agent-1");
    expect(child1.agentName).toBe("Code Master");
    expect(child1.agentEmoji).toBe("🧑‍💻");
    expect(child1.agentAvatar).toBe("https://example.com/avatar.png");
    // agentInfo should also be populated from the agent store
    expect(child1.agentInfo).toBeDefined();
    expect(child1.agentInfo?.id).toBe("agent-1");
    expect(child1.agentInfo?.name).toBe("Code Master");
    expect(child1.agentInfo?.emoji).toBe("🧑‍💻");
    expect(child1.agentInfo?.avatar).toBe("https://example.com/avatar.png");

    const child2 = result["child-2"];
    expect(child2).toBeDefined();
    expect(child2.agentId).toBe("agent-2");
    expect(child2.agentName).toBe("Reviewer");
    expect(child2.agentEmoji).toBe("👀");
  });

  it("should return empty object when no children exist", () => {
    const result = rebuildChildSessions("nonexistent", baseSessions);
    expect(result).toEqual({});
  });

  it("should not include children of other parents", () => {
    const result = rebuildChildSessions("parent-1", baseSessions);
    expect(result["child-other"]).toBeUndefined();
  });

  it("should use 'Sub-agent' as default description when title is empty", () => {
    const sessions: SessionListItem[] = [
      {
        id: "child-no-title",
        title: "",
        createdAt: now,
        updatedAt: now,
        parentId: "parent-1",
      },
    ];

    const result = rebuildChildSessions("parent-1", sessions);
    expect(result["child-no-title"].description).toBe("Sub-agent");
  });

  it("should handle child sessions without agents", () => {
    const sessions: SessionListItem[] = [
      {
        id: "child-no-agent",
        title: "Plain task",
        createdAt: now,
        updatedAt: now,
        parentId: "parent-1",
      },
    ];

    const result = rebuildChildSessions("parent-1", sessions);
    const child = result["child-no-agent"];
    expect(child).toBeDefined();
    expect(child.agentId).toBeUndefined();
    expect(child.agentName).toBeUndefined();
    expect(child.agentEmoji).toBeUndefined();
  });

  it("should handle child sessions with unknown agent ID", () => {
    const sessions: SessionListItem[] = [
      {
        id: "child-unknown-agent",
        title: "Unknown agent task",
        createdAt: now,
        updatedAt: now,
        parentId: "parent-1",
        agents: [{ agentId: "nonexistent-agent", role: "primary", joinedAt: now }],
      },
    ];

    const result = rebuildChildSessions("parent-1", sessions);
    const child = result["child-unknown-agent"];
    expect(child).toBeDefined();
    // Agent not found in store → no agent fields
    expect(child.agentId).toBeUndefined();
  });

  it("should handle empty sessions array", () => {
    const result = rebuildChildSessions("parent-1", []);
    expect(result).toEqual({});
  });

  it("should set lastActivity from updatedAt", () => {
    const result = rebuildChildSessions("parent-1", baseSessions);
    const child1 = result["child-1"];
    expect(child1.lastActivity).toBe(new Date(now - 3000).toISOString());
  });

  it("should ignore non-primary agents", () => {
    const sessions: SessionListItem[] = [
      {
        id: "child-secondary",
        title: "Task",
        createdAt: now,
        updatedAt: now,
        parentId: "parent-1",
        agents: [{ agentId: "agent-1", role: "secondary", joinedAt: now }],
      },
    ];

    const result = rebuildChildSessions("parent-1", sessions);
    const child = result["child-secondary"];
    // Only primary role agents are used for identity
    expect(child.agentId).toBeUndefined();
  });

  it("should pass through toolCallId from session to ChildSessionInfo", () => {
    const sessions: SessionListItem[] = [
      {
        id: "child-with-tcid",
        title: "Invoked agent",
        createdAt: now,
        updatedAt: now,
        parentId: "parent-1",
        toolCallId: "toolu_bdrk_01WWz6Jz77hoKhp8wJMV9mr3",
        agents: [{ agentId: "agent-1", role: "primary", joinedAt: now }],
      },
    ];

    const result = rebuildChildSessions("parent-1", sessions);
    const child = result["child-with-tcid"];
    expect(child).toBeDefined();
    expect(child.toolCallId).toBe("toolu_bdrk_01WWz6Jz77hoKhp8wJMV9mr3");
    // Agent fields should also be present
    expect(child.agentId).toBe("agent-1");
    expect(child.agentName).toBe("Code Master");
  });

  it("should not set toolCallId when session has no toolCallId", () => {
    const sessions: SessionListItem[] = [
      {
        id: "child-no-tcid",
        title: "Task agent",
        createdAt: now,
        updatedAt: now,
        parentId: "parent-1",
      },
    ];

    const result = rebuildChildSessions("parent-1", sessions);
    const child = result["child-no-tcid"];
    expect(child).toBeDefined();
    expect(child.toolCallId).toBeUndefined();
  });
});

// ── Tests: loadSessions — branches não cobertas ─────────────────────

describe("createLoadSessions — branches adicionais", () => {
  it("deve retornar imediatamente se já estiver carregando (isLoadingSessions guard)", async () => {
    setIsLoadingSessions(true);
    const { set, get } = makeSetGet();
    const loadSessions = createLoadSessions(set, get);
    await loadSessions();

    // set nunca deve ser chamado pois saiu cedo
    expect(set).not.toHaveBeenCalled();
    expect(mockSessionsList).not.toHaveBeenCalled();
  });

  it("deve logar warning e não setar sessions quando bridge.sessions.list falha", async () => {
    mockSessionsList.mockRejectedValueOnce(new Error("network error"));
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => { });

    const { set, get } = makeSetGet();
    const loadSessions = createLoadSessions(set, get);
    await loadSessions();

    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("Erro ao carregar sessões"),
      "network error",
    );
    // set nunca recebe sessions pois o catch roda antes
    const sessionsCalls = set.mock.calls.filter((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0]({}) : call[0];
      return arg.sessions !== undefined;
    });
    expect(sessionsCalls).toHaveLength(0);
    warnSpy.mockRestore();
  });

  it("deve retornar imediatamente se bridge for null", async () => {
    vi.mocked(getActiveBridge).mockReturnValueOnce(null as any);
    const { set, get } = makeSetGet();
    const loadSessions = createLoadSessions(set, get);
    await loadSessions();

    expect(mockSessionsList).not.toHaveBeenCalled();
  });

  it("deve setar sidebarTab='sessions' quando só tem sessões regulares sem agentes", async () => {
    setInitialTabResolved(false);
    const sessions = [
      { ...makeSession("s1"), agentConfig: undefined, parentId: undefined },
    ];
    mockSessionsList.mockResolvedValueOnce(sessions);

    const { set, get, getState } = makeSetGet();
    const loadSessions = createLoadSessions(set, get);
    await loadSessions();

    const setCall = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0](getState()) : call[0];
      return arg.sidebarTab !== undefined;
    });
    expect(setCall).toBeDefined();
    const update = typeof setCall![0] === "function" ? setCall![0](getState()) : setCall![0];
    expect(update.sidebarTab).toBe("sessions");
  });

  it("deve setar sidebarTab='agents' quando tem sessões com agentConfig", async () => {
    setInitialTabResolved(false);
    const sessions = [
      { ...makeSession("s1"), agentConfig: '{"name":"bot"}', parentId: undefined },
    ];
    mockSessionsList.mockResolvedValueOnce(sessions);

    const { set, get, getState } = makeSetGet();
    const loadSessions = createLoadSessions(set, get);
    await loadSessions();

    const setCall = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0](getState()) : call[0];
      return arg.sidebarTab !== undefined;
    });
    expect(setCall).toBeDefined();
    const update = typeof setCall![0] === "function" ? setCall![0](getState()) : setCall![0];
    expect(update.sidebarTab).toBe("agents");
  });

  it("não deve recalcular sidebarTab se initialTabResolved já é true", async () => {
    setInitialTabResolved(true);
    const sessions = [makeSession("s1")];
    mockSessionsList.mockResolvedValueOnce(sessions);

    const { set, get, getState } = makeSetGet();
    const loadSessions = createLoadSessions(set, get);
    await loadSessions();

    const setCall = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0](getState()) : call[0];
      return arg.sidebarTab !== undefined;
    });
    // Se initialTabResolved é true, sidebarTab NÃO deve estar nos updates
    expect(setCall).toBeUndefined();
  });
});

// ── Tests: switchSession ─────────────────────────────────────────────

describe("createSwitchSession", () => {
  it("deve salvar draft quando prevSessionId existe e draft não está vazio", async () => {
    mockGetSessionMessagesPaginated.mockResolvedValueOnce({
      messages: [],
      hasMore: false,
      total: 0,
    });

    const { set, get } = makeSetGet({
      activeSessionId: "prev-1",
      currentDraft: "   meu rascunho   ",
      sessionInputMode: "build",
    });

    const switchSession = createSwitchSession(set, get);
    await switchSession("new-1");

    expect(saveDraft).toHaveBeenCalledWith("prev-1", "   meu rascunho   ");
  });

  it("deve chamar clearDraft quando prevSessionId existe mas draft é vazio", async () => {
    mockGetSessionMessagesPaginated.mockResolvedValueOnce({
      messages: [],
      hasMore: false,
      total: 0,
    });

    const { set, get } = makeSetGet({
      activeSessionId: "prev-1",
      currentDraft: "   ",
      sessionInputMode: "build",
    });

    const switchSession = createSwitchSession(set, get);
    await switchSession("new-1");

    expect(clearDraft).toHaveBeenCalledWith("prev-1");
  });

  it("não deve salvar draft nem clearDraft quando prevSessionId é null", async () => {
    mockGetSessionMessagesPaginated.mockResolvedValueOnce({
      messages: [],
      hasMore: false,
      total: 0,
    });

    const { set, get } = makeSetGet({
      activeSessionId: null,
      currentDraft: "",
    });

    const switchSession = createSwitchSession(set, get);
    await switchSession("new-1");

    expect(saveDraft).not.toHaveBeenCalled();
    expect(clearDraft).not.toHaveBeenCalled();
  });

  it("deve reconstruir child sessions quando childSessionsMap está vazio", async () => {
    const sessions = [
      makeSession("parent-1"),
      { ...makeSession("child-x"), parentId: "parent-1", agents: [{ agentId: "agent-1", role: "primary", joinedAt: Date.now() }] },
    ];
    mockGetSessionMessagesPaginated.mockResolvedValueOnce({
      messages: [],
      hasMore: false,
      total: 0,
    });

    const { set, get, getState } = makeSetGet({
      activeSessionId: null,
      sessions,
      sessionsMap: rebuildSessionsMap(sessions),
      childSessionsMap: {},
    });

    const switchSession = createSwitchSession(set, get);
    await switchSession("parent-1");

    // Deve ter setado childSessions com o child reconstruído
    const csCall = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0](getState()) : call[0];
      return arg.childSessions && Object.keys(arg.childSessions).length > 0;
    });
    expect(csCall).toBeDefined();
  });

  it("deve buscar todos do servidor quando restoredTodos está vazio", async () => {
    const serverTodos = [{ id: "t1", content: "Fazer deploy", status: "pending" }];
    mockGetSessionTodos.mockResolvedValueOnce(serverTodos);
    mockGetSessionMessagesPaginated.mockResolvedValueOnce({
      messages: [],
      hasMore: false,
      total: 0,
    });

    const { set, get, getState } = makeSetGet({
      activeSessionId: null,
      todosMap: {},
    });

    const switchSession = createSwitchSession(set, get);
    await switchSession("sess-1");

    expect(mockGetSessionTodos).toHaveBeenCalledWith("sess-1");
  });

  it("não deve buscar todos do servidor quando já existem na todosMap", async () => {
    const existingTodos = [{ id: "t1", content: "Já existe", status: "done" }];
    mockGetSessionMessagesPaginated.mockResolvedValueOnce({
      messages: [],
      hasMore: false,
      total: 0,
    });

    const { set, get } = makeSetGet({
      activeSessionId: null,
      todosMap: { "sess-1": existingTodos },
    });

    const switchSession = createSwitchSession(set, get);
    await switchSession("sess-1");

    expect(mockGetSessionTodos).not.toHaveBeenCalled();
  });

  it("deve entrar em modo streaming quando session está busy", async () => {
    const msgs = [
      { id: "m1", role: "user", content: "hello" },
      { id: "m2", role: "assistant", content: "thinking...", thinkingContent: "", toolSteps: [] },
    ];
    mockGetSessionMessagesPaginated.mockResolvedValueOnce({
      messages: msgs,
      hasMore: false,
      total: 2,
    });

    const { set, get, getState } = makeSetGet({
      activeSessionId: null,
      busySessionIds: ["busy-1"],
    });

    const switchSession = createSwitchSession(set, get);
    await switchSession("busy-1");

    const streamCall = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0](getState()) : call[0];
      return arg.isStreaming === true && arg.pendingCount === 1;
    });
    expect(streamCall).toBeDefined();
  });

  it("deve marcar a última assistant com isStreaming:true ao restaurar sessão busy (evita duplicata com StreamingBubble)", async () => {
    const msgs = [
      { id: "u1", role: "user", content: "hello" },
      { id: "a1", role: "assistant", content: "first reply" },
      { id: "u2", role: "user", content: "another" },
      { id: "a2", role: "assistant", content: "second reply", thinkingContent: "", toolSteps: [] },
    ];
    mockGetSessionMessagesPaginated.mockResolvedValueOnce({
      messages: msgs,
      hasMore: false,
      total: 4,
    });

    const { set, get, getState } = makeSetGet({
      activeSessionId: null,
      busySessionIds: ["busy-dup"],
    });

    const switchSession = createSwitchSession(set, get);
    await switchSession("busy-dup");

    const streamCall = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0](getState()) : call[0];
      return arg.isStreaming === true && arg.messages;
    });
    expect(streamCall).toBeDefined();

    const arg = typeof streamCall![0] === "function" ? streamCall![0](getState()) : streamCall![0];
    const savedMessages = arg.messages;

    // Only the LAST assistant (a2) should be marked as isStreaming
    const a1 = savedMessages.find((m: any) => m.id === "a1");
    const a2 = savedMessages.find((m: any) => m.id === "a2");
    expect(a1?.isStreaming).toBeFalsy();
    expect(a2?.isStreaming).toBe(true);

    // streamingMessage should reference a2
    expect(arg.streamingMessage?.id).toBe("a2");
    expect(arg.streamingMessage?.content).toBe("second reply");
  });

  it("deve processar fila pendente quando session não está busy e tem itens na fila", async () => {
    mockGetSessionMessagesPaginated.mockResolvedValueOnce({
      messages: [],
      hasMore: false,
      total: 0,
    });

    const processNextInQueue = vi.fn();
    const { set, get } = makeSetGet({
      activeSessionId: null,
      busySessionIds: [],
      messageQueues: { "q-session": [{ id: "qm1", content: "queued msg", queuedAt: Date.now() }] },
      processNextInQueue,
    });

    const switchSession = createSwitchSession(set, get);
    await switchSession("q-session");

    expect(processNextInQueue).toHaveBeenCalledWith("q-session");
  });

  it("deve usar fallback getSessionMessages quando getSessionMessagesPaginated não existe", async () => {
    const fakeProvider = vi.mocked(ensureBridgeAI)();
    // Temporariamente remove getSessionMessagesPaginated
    const originalPaginated = fakeProvider.getSessionMessagesPaginated;
    (fakeProvider as any).getSessionMessagesPaginated = undefined;
    mockGetSessionMessages.mockResolvedValueOnce([{ id: "m1", role: "user", content: "hi" }]);

    const { set, get, getState } = makeSetGet({
      activeSessionId: null,
    });

    const switchSession = createSwitchSession(set, get);
    await switchSession("fallback-sess");

    expect(mockGetSessionMessages).toHaveBeenCalledWith("fallback-sess", undefined);

    // Restaurar
    (fakeProvider as any).getSessionMessagesPaginated = originalPaginated;
  });

  it("deve abortar se activeSessionId mudou durante carregamento", async () => {
    let callCount = 0;
    mockGetSessionMessagesPaginated.mockImplementationOnce(async () => {
      callCount++;
      return { messages: [], hasMore: false, total: 0 };
    });

    const { set, get, getState } = makeSetGet({
      activeSessionId: null,
    });

    // Simular que outra sessão foi ativada durante o await
    const originalGet = get.getMockImplementation()!;
    let getCallCount = 0;
    get.mockImplementation(() => {
      getCallCount++;
      const state = originalGet();
      // Após as primeiras chamadas (setup), simular que session mudou
      if (getCallCount > 8) {
        return { ...state, activeSessionId: "another-session" };
      }
      return state;
    });

    const switchSession = createSwitchSession(set, get);
    await switchSession("target-sess");

    // A chamada paginada ocorreu, mas o guard deve ter retornado após detectar divergência
    expect(callCount).toBe(1);
  });

  it("deve tratar erro no catch e setar isLoading false", async () => {
    mockGetSessionMessagesPaginated.mockRejectedValueOnce(new Error("server down"));
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => { });

    const { set, get, getState } = makeSetGet({
      activeSessionId: null,
    });

    const switchSession = createSwitchSession(set, get);
    await switchSession("err-sess");

    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("Erro ao trocar sessão"),
      "server down",
    );

    const loadingFalse = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0](getState()) : call[0];
      return arg.isLoading === false;
    });
    expect(loadingFalse).toBeDefined();
    warnSpy.mockRestore();
  });

  it("deve remover sessionId da questionSessionIds ao trocar sessão", async () => {
    mockGetSessionMessagesPaginated.mockResolvedValueOnce({
      messages: [],
      hasMore: false,
      total: 0,
    });

    const { set, get, getState } = makeSetGet({
      activeSessionId: null,
      questionSessionIds: ["sess-q", "other-q"],
    });

    const switchSession = createSwitchSession(set, get);
    await switchSession("sess-q");

    const filterCall = set.mock.calls.find((call: any[]) => {
      if (typeof call[0] !== "function") return false;
      const result = call[0]({ questionSessionIds: ["sess-q", "other-q"] });
      return result.questionSessionIds !== undefined;
    });
    expect(filterCall).toBeDefined();
    const result = filterCall![0]({ questionSessionIds: ["sess-q", "other-q"] });
    expect(result.questionSessionIds).toEqual(["other-q"]);
  });
});

// ── Tests: createNewSession ──────────────────────────────────────────

describe("createCreateNewSession", () => {
  it("deve salvar draft quando tem sessão ativa e draft não vazio", () => {
    const { set, get } = makeSetGet({
      activeSessionId: "active-1",
      currentDraft: "rascunho existente",
      sessionInputMode: "plan",
    });

    const createNewSession = createCreateNewSession(set, get);
    createNewSession();

    expect(saveDraft).toHaveBeenCalledWith("active-1", "rascunho existente");
  });

  it("deve chamar clearDraft quando draft é só espaços", () => {
    const { set, get } = makeSetGet({
      activeSessionId: "active-1",
      currentDraft: "    ",
      sessionInputMode: "build",
    });

    const createNewSession = createCreateNewSession(set, get);
    createNewSession();

    expect(clearDraft).toHaveBeenCalledWith("active-1");
  });

  it("deve resetar activeSessionId para null e limpar state", () => {
    const { set, get, getState } = makeSetGet({
      activeSessionId: "active-1",
      currentDraft: "",
    });

    const createNewSession = createCreateNewSession(set, get);
    createNewSession();

    expect(setLastActiveSessionId).toHaveBeenCalledWith(null);

    const resetCall = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0](getState()) : call[0];
      return arg.activeSessionId === null && arg.messages !== undefined;
    });
    expect(resetCall).toBeDefined();
    const update = typeof resetCall![0] === "function" ? resetCall![0](getState()) : resetCall![0];
    expect(update.activeSessionId).toBeNull();
    expect(update.messages).toEqual([]);
    expect(update.streamingMessage).toBeNull();
    expect(update.creatingAgent).toBe(false);
    expect(update.viewingAgentId).toBeNull();
    expect(update.childSessions).toEqual({});
  });

  it("não deve salvar draft quando não tem sessão ativa", () => {
    const { set, get } = makeSetGet({
      activeSessionId: null,
      currentDraft: "something",
    });

    const createNewSession = createCreateNewSession(set, get);
    createNewSession();

    expect(saveDraft).not.toHaveBeenCalled();
    expect(clearDraft).not.toHaveBeenCalled();
  });

  it("deve limpar PENDING_SESSION_KEY de diretório, MCP, skills e thinking", () => {
    const { set, get } = makeSetGet({
      activeSessionId: null,
    });

    const createNewSession = createCreateNewSession(set, get);
    createNewSession();

    expect(removeSessionDirectory).toHaveBeenCalledWith("__pending__");
    expect(removeSessionDisabledMcpServers).toHaveBeenCalledWith("__pending__");
    expect(removeSessionDisabledSkills).toHaveBeenCalledWith("__pending__");
    expect(removeSessionThinkingBudget).toHaveBeenCalledWith("__pending__");
  });
});

// ── Tests: createSessionWithModel ────────────────────────────────────

describe("createCreateSessionWithModel", () => {
  it("deve parsear providerID e modelID do modelId com /", async () => {
    mockCreateSession.mockResolvedValueOnce({ id: "new-model-1", title: "Nova sessão" });
    mockSessionsList.mockResolvedValueOnce([]);

    const { set, get } = makeSetGet({
      activeSessionId: null,
    });

    const createSessionWithModel = createCreateSessionWithModel(set, get);
    await createSessionWithModel("anthropic/claude-3");

    expect(mockCreateSession).toHaveBeenCalledWith(
      "Nova sessão",
      undefined,
      { providerID: "anthropic", modelID: "claude-3" },
    );
  });

  it("deve usar modelId como providerID e modelID quando não tem /", async () => {
    mockCreateSession.mockResolvedValueOnce({ id: "new-model-2", title: "Nova sessão" });
    mockSessionsList.mockResolvedValueOnce([]);

    const { set, get } = makeSetGet({
      activeSessionId: null,
    });

    const createSessionWithModel = createCreateSessionWithModel(set, get);
    await createSessionWithModel("gpt-4");

    expect(mockCreateSession).toHaveBeenCalledWith(
      "Nova sessão",
      undefined,
      { providerID: "gpt-4", modelID: "gpt-4" },
    );
  });

  it("deve salvar draft da sessão anterior quando prevSessionId existe", async () => {
    mockCreateSession.mockResolvedValueOnce({ id: "new-model-3", title: "Nova sessão" });
    mockSessionsList.mockResolvedValueOnce([]);

    const { set, get } = makeSetGet({
      activeSessionId: "prev-sess",
      currentDraft: "draft content",
      sessionInputMode: "plan",
    });

    const createSessionWithModel = createCreateSessionWithModel(set, get);
    await createSessionWithModel("openai/gpt-4");

    expect(saveDraft).toHaveBeenCalledWith("prev-sess", "draft content");
  });

  it("deve chamar clearDraft quando prevSessionId existe mas draft é vazio", async () => {
    mockCreateSession.mockResolvedValueOnce({ id: "new-model-4", title: "Nova sessão" });
    mockSessionsList.mockResolvedValueOnce([]);

    const { set, get } = makeSetGet({
      activeSessionId: "prev-sess",
      currentDraft: "  ",
      sessionInputMode: "build",
    });

    const createSessionWithModel = createCreateSessionWithModel(set, get);
    await createSessionWithModel("openai/gpt-4");

    expect(clearDraft).toHaveBeenCalledWith("prev-sess");
  });

  it("deve setar activeSessionId para a nova sessão criada", async () => {
    mockCreateSession.mockResolvedValueOnce({ id: "created-sess", title: "Nova sessão" });
    mockSessionsList.mockResolvedValueOnce([]);

    const { set, get, getState } = makeSetGet({
      activeSessionId: null,
    });

    const createSessionWithModel = createCreateSessionWithModel(set, get);
    await createSessionWithModel("openai/gpt-4");

    expect(setLastActiveSessionId).toHaveBeenCalledWith("created-sess");
    const sessionSet = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0](getState()) : call[0];
      return arg.activeSessionId === "created-sess";
    });
    expect(sessionSet).toBeDefined();
  });
});

// ── Tests: createAgentSession ────────────────────────────────────────

describe("createCreateAgentSession", () => {
  it("deve criar sessão via agentStore e setar state corretamente", async () => {
    const mockCreateOnServer = vi.fn().mockResolvedValue({ id: "agent-sess-1", title: "Test" });
    const { useAgentStore } = await import("../../agentStore");
    (useAgentStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      getAgent: () => undefined,
      createAgentSession: mockCreateOnServer,
    });

    const { set, get, getState } = makeSetGet();

    const createAgentSession = createCreateAgentSession(set, get);
    const sessionId = await createAgentSession("a1", "Minha conversa");

    // Deve ter chamado agentStore.createAgentSession
    expect(mockCreateOnServer).toHaveBeenCalledWith("a1", "Minha conversa");

    // Deve retornar o sessionId
    expect(sessionId).toBe("agent-sess-1");

    // Deve setar sidebarTab para 'agents' e ativar a sessão
    const agentCall = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0](getState()) : call[0];
      return arg.sidebarTab === "agents" && arg.activeSessionId === "agent-sess-1";
    });
    expect(agentCall).toBeDefined();

    // Deve resetar workingDirectory
    const stateUpdate = typeof agentCall![0] === "function" ? agentCall![0](getState()) : agentCall![0];
    expect(stateUpdate.workingDirectory).toBeNull();
    expect(stateUpdate.viewingAgentId).toBeNull();
  });

  it("deve persistir sessão ativa via setLastActiveSessionId", async () => {
    const mockCreateOnServer = vi.fn().mockResolvedValue({ id: "agent-sess-2", title: "Test" });
    const { useAgentStore } = await import("../../agentStore");
    (useAgentStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      getAgent: () => undefined,
      createAgentSession: mockCreateOnServer,
    });

    const { set, get } = makeSetGet();

    const createAgentSession = createCreateAgentSession(set, get);
    await createAgentSession("a2");

    expect(setLastActiveSessionId).toHaveBeenCalledWith("agent-sess-2");
  });

  it("deve salvar estado da sessão anterior antes de criar nova", async () => {
    const mockCreateOnServer = vi.fn().mockResolvedValue({ id: "new-agent-sess", title: "Test" });
    const { useAgentStore } = await import("../../agentStore");
    (useAgentStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      getAgent: () => undefined,
      createAgentSession: mockCreateOnServer,
    });

    const { set, get } = makeSetGet({
      activeSessionId: "prev-sess",
      currentDraft: "rascunho importante",
      workingDirectory: "/home/user/project",
      gitBranch: "main",
    });

    const createAgentSession = createCreateAgentSession(set, get);
    await createAgentSession("a1");

    // Deve ter salvo o draft da sessão anterior
    expect(saveDraft).toHaveBeenCalledWith("prev-sess", "rascunho importante");
    // Deve ter salvo o diretório da sessão anterior
    expect(setSessionDirectory).toHaveBeenCalledWith("prev-sess", "/home/user/project", "main", undefined);
  });

  it("deve preservar diretório pré-selecionado (sem sessão ativa) ao criar sessão de agente", async () => {
    const mockCreateOnServer = vi.fn().mockResolvedValue({ id: "agent-dir-sess", title: "Test" });
    const { useAgentStore } = await import("../../agentStore");
    (useAgentStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      getAgent: () => undefined,
      createAgentSession: mockCreateOnServer,
    });

    const { set, get, getState } = makeSetGet({
      activeSessionId: null,
      workingDirectory: "/home/user/my-project",
      gitBranch: "feat/new",
      isWorktree: true,
    });

    const createAgentSession = createCreateAgentSession(set, get);
    await createAgentSession("a1", "Conversa com dir");

    // Deve preservar o diretório no state (não resetar para null)
    const agentCall = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0](getState()) : call[0];
      return arg.activeSessionId === "agent-dir-sess";
    });
    expect(agentCall).toBeDefined();
    const stateUpdate = typeof agentCall![0] === "function" ? agentCall![0](getState()) : agentCall![0];
    expect(stateUpdate.workingDirectory).toBe("/home/user/my-project");
    expect(stateUpdate.gitBranch).toBe("feat/new");
    expect(stateUpdate.isWorktree).toBe(true);

    // Deve persistir diretório sob o novo sessionId
    expect(setSessionDirectory).toHaveBeenCalledWith("agent-dir-sess", "/home/user/my-project", "feat/new", true);
    // Deve limpar PENDING_SESSION_KEY
    expect(removeSessionDirectory).toHaveBeenCalledWith("__pending__");
  });

  it("deve limpar PENDING_SESSION_KEY mesmo sem diretório pré-selecionado", async () => {
    const mockCreateOnServer = vi.fn().mockResolvedValue({ id: "agent-no-dir", title: "Test" });
    const { useAgentStore } = await import("../../agentStore");
    (useAgentStore.getState as ReturnType<typeof vi.fn>).mockReturnValue({
      getAgent: () => undefined,
      createAgentSession: mockCreateOnServer,
    });

    const { set, get } = makeSetGet({
      activeSessionId: null,
      workingDirectory: null,
    });

    const createAgentSession = createCreateAgentSession(set, get);
    await createAgentSession("a1");

    // Mesmo sem diretório, deve limpar PENDING_SESSION_KEY
    expect(removeSessionDirectory).toHaveBeenCalledWith("__pending__");
    // Não deve persistir diretório vazio no novo sessionId
    expect(setSessionDirectory).not.toHaveBeenCalledWith("agent-no-dir", expect.anything(), expect.anything(), expect.anything());
  });
});

// ── Tests: deleteSession — branches extras ───────────────────────────

describe("createDeleteSession — branches extras", () => {
  it("deve limpar todosMap, questionsMap e childSessionsMap da sessão deletada", async () => {
    const sessions = [makeSession("del-s")];
    const { set, get, getState } = makeSetGet({
      sessions,
      sessionsMap: rebuildSessionsMap(sessions),
      todosMap: { "del-s": [{ id: "t1", content: "todo", status: "pending" }] },
      questionsMap: { "del-s": [{ requestId: "q1" } as any] },
      childSessionsMap: { "del-s": { "child-1": {} as any } },
      questionSessionIds: ["del-s", "other"],
      errorSessionIds: ["del-s"],
      messageQueues: { "del-s": [{ id: "qm", content: "msg", queuedAt: 1 }], "keep": [] },
    });

    const deleteSession = createDeleteSession(set, get);
    await deleteSession("del-s");

    expect(cleanupSessionData).toHaveBeenCalledWith("del-s");

    const mainSet = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0]({}) : call[0];
      return arg.todosMap !== undefined;
    });
    expect(mainSet).toBeDefined();
    const update = typeof mainSet![0] === "function" ? mainSet![0]({}) : mainSet![0];
    expect(update.todosMap["del-s"]).toBeUndefined();
    expect(update.questionsMap["del-s"]).toBeUndefined();
    expect(update.childSessionsMap["del-s"]).toBeUndefined();
    expect(update.questionSessionIds).toEqual(["other"]);
    expect(update.errorSessionIds).toEqual([]);
    expect(update.messageQueues["del-s"]).toBeUndefined();
    expect(update.messageQueues["keep"]).toEqual([]);
  });

  it("deve logar warning quando bridge.sessions.delete falha", async () => {
    mockSessionsDelete.mockRejectedValueOnce(new Error("delete failed"));
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => { });

    const sessions = [makeSession("fail-del")];
    const { set, get } = makeSetGet({
      sessions,
      sessionsMap: rebuildSessionsMap(sessions),
    });

    const deleteSession = createDeleteSession(set, get);
    await deleteSession("fail-del");

    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("Erro ao deletar sessão"),
      "delete failed",
    );
    warnSpy.mockRestore();
  });

  it("não deve limpar activeSessionId se a sessão deletada não é a ativa", async () => {
    const sessions = [makeSession("s1"), makeSession("s2")];
    const { set, get } = makeSetGet({
      sessions,
      sessionsMap: rebuildSessionsMap(sessions),
      activeSessionId: "s1",
    });

    const deleteSession = createDeleteSession(set, get);
    await deleteSession("s2");

    const clearCall = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0]({}) : call[0];
      return arg.activeSessionId === null;
    });
    expect(clearCall).toBeUndefined();
  });
});

// ── Tests: deleteMessage ─────────────────────────────────────────────

describe("createDeleteMessage", () => {
  it("deve deletar mensagem da sessão ativa e atualizar messages", async () => {
    const bridge = vi.mocked(getActiveBridge)();
    vi.mocked(bridge!.sessions.deleteMessage).mockResolvedValueOnce(undefined as any);

    const msgs = [
      { id: "m1", role: "user", content: "hello" },
      { id: "m2", role: "assistant", content: "hi" },
    ];

    const { set, get, getState } = makeSetGet({
      activeSessionId: "sess-1",
      messages: msgs,
    });

    const deleteMessage = createDeleteMessage(set, get);
    await deleteMessage("sess-1", "m1");

    expect(bridge!.sessions.deleteMessage).toHaveBeenCalledWith("sess-1", "m1");

    const filterCall = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0](getState()) : call[0];
      return arg.messages !== undefined;
    });
    expect(filterCall).toBeDefined();
  });

  it("deve atualizar childViewMessages quando viewingChildSessionId corresponde", async () => {
    const bridge = vi.mocked(getActiveBridge)();
    vi.mocked(bridge!.sessions.deleteMessage).mockResolvedValueOnce(undefined as any);

    const childMsgs = [
      { id: "cm1", role: "user", content: "child msg" },
      { id: "cm2", role: "assistant", content: "child reply" },
    ];

    const { set, get, getState } = makeSetGet({
      activeSessionId: "parent",
      viewingChildSessionId: "child-sess",
      messages: [],
      childViewMessages: childMsgs,
    });

    const deleteMessage = createDeleteMessage(set, get);
    await deleteMessage("child-sess", "cm1");

    const childFilter = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0](getState()) : call[0];
      return arg.childViewMessages !== undefined;
    });
    expect(childFilter).toBeDefined();
  });

  it("deve retornar imediatamente se bridge não disponível", async () => {
    vi.mocked(getActiveBridge).mockReturnValueOnce(null as any);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => { });

    const { set, get } = makeSetGet();

    const deleteMessage = createDeleteMessage(set, get);
    await deleteMessage("sess-1", "m1");

    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("deleteMessage: bridge não disponível"),
    );
    expect(set).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it("deve tratar erro no catch e logar warning", async () => {
    const bridge = vi.mocked(getActiveBridge)();
    vi.mocked(bridge!.sessions.deleteMessage).mockRejectedValueOnce(new Error("fail delete msg"));
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => { });

    const { set, get } = makeSetGet({
      activeSessionId: "sess-1",
    });

    const deleteMessage = createDeleteMessage(set, get);
    await deleteMessage("sess-1", "m1");

    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("Erro ao deletar mensagem"),
      "fail delete msg",
    );
    warnSpy.mockRestore();
  });
});

// ── Tests: restoreLastSession — branches extras ──────────────────────

describe("createRestoreLastSession — branches extras", () => {
  it("deve abortar se não há lastActiveSessionId", async () => {
    vi.mocked(getLastActiveSessionId).mockReturnValue(null);
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => { });

    const { set, get } = makeSetGet();
    const restoreLastSession = createRestoreLastSession(set, get);
    await restoreLastSession();

    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining("sem sessão anterior"));
    // set nunca deve setar activeSessionId
    const activeCall = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0]({}) : call[0];
      return arg.activeSessionId !== undefined;
    });
    expect(activeCall).toBeUndefined();
    logSpy.mockRestore();
  });

  it("deve abortar se providerReady é false após waitForProviderReady", async () => {
    vi.mocked(getLastActiveSessionId).mockReturnValue("sess-x");
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => { });
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => { });

    const { set, get } = makeSetGet({
      providerReady: false,
    });

    const restoreLastSession = createRestoreLastSession(set, get);
    await restoreLastSession();

    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("provider não está saudável"));
    warnSpy.mockRestore();
    logSpy.mockRestore();
  });

  it("deve abortar se bridge não disponível", async () => {
    vi.mocked(getLastActiveSessionId).mockReturnValue("sess-y");
    vi.mocked(getActiveBridge).mockReturnValueOnce(null as any);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => { });
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => { });

    const { set, get } = makeSetGet({ providerReady: true });

    const restoreLastSession = createRestoreLastSession(set, get);
    await restoreLastSession();

    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("bridge não disponível"));
    warnSpy.mockRestore();
    logSpy.mockRestore();
  });

  it("deve abortar se bridge.sessions.list falha", async () => {
    vi.mocked(getLastActiveSessionId).mockReturnValue("sess-z");
    mockSessionsList.mockReset().mockRejectedValueOnce(new Error("list failed"));
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => { });
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => { });

    const { set, get } = makeSetGet({ providerReady: true });

    const restoreLastSession = createRestoreLastSession(set, get);
    await restoreLastSession();

    expect(warnSpy).toHaveBeenCalledWith(
      "[chatStore] restoreLastSession: falha ao listar sessões via bridge",
    );
    warnSpy.mockRestore();
    logSpy.mockRestore();
  });

  it("deve limpar referência quando sessão não existe mais no servidor", async () => {
    vi.mocked(getLastActiveSessionId).mockReturnValue("gone-sess");
    mockSessionsList.mockResolvedValueOnce([makeSession("other-sess")]); // "gone-sess" not in list
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => { });

    const { set, get } = makeSetGet({ providerReady: true });

    const restoreLastSession = createRestoreLastSession(set, get);
    await restoreLastSession();

    expect(setLastActiveSessionId).toHaveBeenCalledWith(null);
    expect(cleanupSessionData).toHaveBeenCalledWith("gone-sess");
    logSpy.mockRestore();
  });

  it("deve buscar todos do servidor e atualizar todosMap", async () => {
    vi.mocked(getLastActiveSessionId).mockReturnValue("todo-sess");
    const serverTodos = [{ id: "t1", content: "Fazer review", status: "pending" }];
    mockSessionsList.mockReset().mockResolvedValueOnce([makeSession("todo-sess")]);
    mockGetSessionTodos.mockReset().mockResolvedValueOnce(serverTodos);
    mockGetSessionMessagesPaginated.mockReset().mockResolvedValueOnce({
      messages: [],
      hasMore: false,
      total: 0,
    });
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => { });

    const { set, get, getState } = makeSetGet({ providerReady: true });

    const restoreLastSession = createRestoreLastSession(set, get);
    await restoreLastSession();

    expect(mockGetSessionTodos).toHaveBeenCalledWith("todo-sess");
    logSpy.mockRestore();
  });

  it("deve entrar em modo streaming quando session está busy na restauração", async () => {
    vi.mocked(getLastActiveSessionId).mockReturnValue("busy-restore");
    const msgs = [
      { id: "m1", role: "user", content: "test" },
      { id: "m2", role: "assistant", content: "response", thinkingContent: "", toolSteps: [] },
    ];
    mockSessionsList.mockReset().mockResolvedValueOnce([makeSession("busy-restore")]);
    mockGetSessionTodos.mockReset().mockResolvedValueOnce([]);
    mockGetSessionMessagesPaginated.mockReset().mockResolvedValueOnce({
      messages: msgs,
      hasMore: true,
      total: 5,
      nextCursor: "cursor-1",
    });
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => { });

    const { set, get, getState } = makeSetGet({
      providerReady: true,
      busySessionIds: ["busy-restore"],
    });

    const restoreLastSession = createRestoreLastSession(set, get);
    await restoreLastSession();

    const streamCall = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0](getState()) : call[0];
      return arg.isStreaming === true && arg.pendingCount === 1;
    });
    expect(streamCall).toBeDefined();
    logSpy.mockRestore();
  });

  it("deve setar streamingMessage=null quando busy mas sem mensagem de assistant", async () => {
    vi.mocked(getLastActiveSessionId).mockReturnValue("busy-no-asst");
    const msgs = [
      { id: "m1", role: "user", content: "test" },
    ];
    mockSessionsList.mockReset().mockResolvedValueOnce([makeSession("busy-no-asst")]);
    mockGetSessionTodos.mockReset().mockResolvedValueOnce([]);
    mockGetSessionMessagesPaginated.mockReset().mockResolvedValueOnce({
      messages: msgs,
      hasMore: false,
      total: 1,
    });
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => { });

    const { set, get, getState } = makeSetGet({
      providerReady: true,
      busySessionIds: ["busy-no-asst"],
    });

    const restoreLastSession = createRestoreLastSession(set, get);
    await restoreLastSession();

    const streamCall = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0](getState()) : call[0];
      return arg.isStreaming === true && arg.streamingMessage === null;
    });
    expect(streamCall).toBeDefined();
    logSpy.mockRestore();
  });

  it("deve usar childMapUpdate vazio quando não há child sessions reconstruídas", async () => {
    vi.mocked(getLastActiveSessionId).mockReturnValue("no-children");
    mockSessionsList.mockReset().mockResolvedValueOnce([makeSession("no-children")]);
    mockGetSessionTodos.mockReset().mockResolvedValueOnce([]);
    mockGetSessionMessagesPaginated.mockReset().mockResolvedValueOnce({
      messages: [],
      hasMore: false,
      total: 0,
    });
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => { });

    const { set, get, getState } = makeSetGet({
      providerReady: true,
      busySessionIds: [],
      childSessionsMap: {},
    });

    const restoreLastSession = createRestoreLastSession(set, get);
    await restoreLastSession();

    // Deve ter um set com messages e childSessions vazio, sem childSessionsMap
    const finalSet = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0](getState()) : call[0];
      return arg.messages !== undefined && arg.isLoading === false && arg.childSessions !== undefined;
    });
    expect(finalSet).toBeDefined();
    const update = typeof finalSet![0] === "function" ? finalSet![0](getState()) : finalSet![0];
    expect(update.childSessions).toEqual({});
    // Quando childMapUpdate é vazio, childSessionsMap não é atualizado pelo set
    // (spread de {} não adiciona keys), mas o state existente já tem childSessionsMap
    logSpy.mockRestore();
  });

  it("deve usar fallback getSessionMessages quando getSessionMessagesPaginated não existe", async () => {
    vi.mocked(getLastActiveSessionId).mockReturnValue("fallback-restore");
    mockSessionsList.mockReset().mockResolvedValueOnce([makeSession("fallback-restore")]);
    mockGetSessionTodos.mockReset().mockResolvedValueOnce([]);

    const fakeProvider = vi.mocked(ensureBridgeAI)();
    const originalPaginated = fakeProvider.getSessionMessagesPaginated;
    (fakeProvider as any).getSessionMessagesPaginated = undefined;
    mockGetSessionMessages.mockReset().mockResolvedValueOnce([{ id: "m1", role: "user", content: "hi" }]);
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => { });

    const { set, get } = makeSetGet({ providerReady: true });

    const restoreLastSession = createRestoreLastSession(set, get);
    await restoreLastSession();

    expect(mockGetSessionMessages).toHaveBeenCalledWith("fallback-restore", undefined);

    // Restaurar
    (fakeProvider as any).getSessionMessagesPaginated = originalPaginated;
    logSpy.mockRestore();
  });

  it("deve tratar erro geral no catch e setar isLoading false", async () => {
    vi.mocked(getLastActiveSessionId).mockReturnValue("err-restore");
    mockSessionsList.mockReset().mockResolvedValueOnce([makeSession("err-restore")]);
    mockGetSessionMessagesPaginated.mockReset().mockRejectedValueOnce(new Error("restore failed"));
    mockGetSessionTodos.mockReset().mockResolvedValueOnce([]);
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => { });
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => { });

    const { set, get, getState } = makeSetGet({ providerReady: true });

    const restoreLastSession = createRestoreLastSession(set, get);
    await restoreLastSession();

    expect(errorSpy).toHaveBeenCalledWith(
      expect.stringContaining("erro ao restaurar sessão"),
      expect.any(Error),
    );

    const loadingFalse = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0](getState()) : call[0];
      return arg.isLoading === false;
    });
    expect(loadingFalse).toBeDefined();
    errorSpy.mockRestore();
    logSpy.mockRestore();
  });
});

// ── Tests: registerChildSession ──────────────────────────────────────

describe("createRegisterChildSession", () => {
  it("deve registrar child session no state e no childSessionsMap", () => {
    const { set, get, getState } = makeSetGet({
      childSessions: {},
      childSessionsMap: {},
    });

    const registerChildSession = createRegisterChildSession(set, get);
    const info = {
      sessionId: "child-new",
      parentSessionId: "parent-1",
      description: "New child",
      agent: "general" as const,
      status: "running" as const,
      messageCount: 0,
      toolCount: 0,
      lastActivity: new Date().toISOString(),
    };
    registerChildSession(info);

    expect(set).toHaveBeenCalled();
    const updater = set.mock.calls[0][0];
    expect(typeof updater).toBe("function");

    const result = updater({
      childSessions: {},
      childSessionsMap: {},
    });
    expect(result.childSessions["child-new"]).toEqual(info);
    expect(result.childSessionsMap["parent-1"]["child-new"]).toEqual(info);
  });

  it("deve adicionar ao childSessionsMap existente sem sobrescrever outros", () => {
    const existingChild = {
      sessionId: "existing",
      parentSessionId: "parent-1",
      description: "Existing",
      agent: "general" as const,
      status: "completed" as const,
      messageCount: 5,
      toolCount: 2,
      lastActivity: new Date().toISOString(),
    };

    const { set, get } = makeSetGet({
      childSessions: { existing: existingChild },
      childSessionsMap: { "parent-1": { existing: existingChild } },
    });

    const registerChildSession = createRegisterChildSession(set, get);
    const newInfo = {
      sessionId: "child-2",
      parentSessionId: "parent-1",
      description: "Second child",
      agent: "general" as const,
      status: "running" as const,
      messageCount: 0,
      toolCount: 0,
      lastActivity: new Date().toISOString(),
    };
    registerChildSession(newInfo);

    const updater = set.mock.calls[0][0];
    const result = updater({
      childSessions: { existing: existingChild },
      childSessionsMap: { "parent-1": { existing: existingChild } },
    });
    expect(result.childSessions["existing"]).toEqual(existingChild);
    expect(result.childSessions["child-2"]).toEqual(newInfo);
    expect(result.childSessionsMap["parent-1"]["existing"]).toEqual(existingChild);
    expect(result.childSessionsMap["parent-1"]["child-2"]).toEqual(newInfo);
  });
});

// ── Tests: updateChildSession ────────────────────────────────────────

describe("createUpdateChildSession", () => {
  it("deve atualizar campos parciais de uma child session existente", () => {
    const existing = {
      sessionId: "child-1",
      parentSessionId: "parent-1",
      description: "Old description",
      agent: "general" as const,
      status: "running" as const,
      messageCount: 3,
      toolCount: 1,
      lastActivity: "2024-01-01T00:00:00.000Z",
    };

    const { set, get } = makeSetGet({
      childSessions: { "child-1": existing },
      childSessionsMap: { "parent-1": { "child-1": existing } },
    });

    const updateChildSession = createUpdateChildSession(set, get);
    updateChildSession("child-1", { status: "completed" as any, messageCount: 10 });

    const updater = set.mock.calls[0][0];
    const result = updater({
      childSessions: { "child-1": existing },
      childSessionsMap: { "parent-1": { "child-1": existing } },
    });

    expect(result.childSessions["child-1"].status).toBe("completed");
    expect(result.childSessions["child-1"].messageCount).toBe(10);
    expect(result.childSessions["child-1"].description).toBe("Old description");
    expect(result.childSessionsMap["parent-1"]["child-1"].status).toBe("completed");
  });

  it("deve usar {} como fallback quando parentId não existe no childSessionsMap", () => {
    const existing = {
      sessionId: "child-orphan",
      parentSessionId: "parent-missing",
      description: "Orphan child",
      agent: "general" as const,
      status: "running" as const,
      messageCount: 0,
      toolCount: 0,
      lastActivity: "2024-01-01T00:00:00.000Z",
    };

    const { set, get } = makeSetGet({
      childSessions: { "child-orphan": existing },
      childSessionsMap: {}, // parent-missing não está no map
    });

    const updateChildSession = createUpdateChildSession(set, get);
    updateChildSession("child-orphan", { status: "completed" as any });

    const updater = set.mock.calls[0][0];
    const result = updater({
      childSessions: { "child-orphan": existing },
      childSessionsMap: {},
    });

    expect(result.childSessionsMap["parent-missing"]["child-orphan"].status).toBe("completed");
  });

  it("deve retornar state inalterado quando child session não existe", () => {
    const { set, get } = makeSetGet({
      childSessions: {},
      childSessionsMap: {},
    });

    const updateChildSession = createUpdateChildSession(set, get);
    updateChildSession("nonexistent", { status: "completed" as any });

    const updater = set.mock.calls[0][0];
    const state = { childSessions: {}, childSessionsMap: {} };
    const result = updater(state);
    expect(result).toBe(state); // same reference = no change
  });
});

// ── Tests: navigateToChild — error branch ────────────────────────────

describe("createNavigateToChild — erro ao carregar mensagens", () => {
  it("deve setar childViewLoading=false e logar warning quando getSessionMessages falha", async () => {
    const sessions = [makeSession("parent", "Parent")];
    const { set, get, getState } = makeSetGet({
      activeSessionId: "parent",
      sessions,
      sessionsMap: rebuildSessionsMap(sessions),
    });

    mockGetSessionMessages.mockReset().mockRejectedValueOnce(new Error("load child failed"));
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => { });

    const navigateToChild = createNavigateToChild(set, get);
    await navigateToChild("child-err");

    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("Erro ao carregar mensagens do sub-agent"),
      "load child failed",
    );

    const doneCall = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0](getState()) : call[0];
      return arg.childViewLoading === false && arg.childViewMessages === undefined;
    });
    expect(doneCall).toBeDefined();
    warnSpy.mockRestore();
  });

  it("não deve atualizar state se viewingChildSessionId mudou durante o carregamento", async () => {
    const sessions = [makeSession("parent", "Parent")];
    let getCallCount = 0;
    const { set, get, getState } = makeSetGet({
      activeSessionId: "parent",
      sessions,
      sessionsMap: rebuildSessionsMap(sessions),
      viewingChildSessionId: null,
    });

    // Simular que outro child foi aberto durante o await
    const originalGet = get.getMockImplementation()!;
    get.mockImplementation(() => {
      getCallCount++;
      const state = originalGet();
      // Após o primeiro get (setup), simular que viewingChildSessionId mudou
      if (getCallCount > 1) {
        return { ...state, viewingChildSessionId: "different-child" };
      }
      return state;
    });

    mockGetSessionMessages.mockReset().mockResolvedValueOnce([{ id: "m1", role: "user", content: "hi" }]);

    const navigateToChild = createNavigateToChild(set, get);
    await navigateToChild("child-1");

    // Não deve ter setado childViewMessages pois o viewingChildSessionId divergiu
    const msgCall = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0](getState()) : call[0];
      return arg.childViewMessages && arg.childViewMessages.length > 0;
    });
    expect(msgCall).toBeUndefined();
  });

  it("não deve atualizar state no catch se viewingChildSessionId mudou", async () => {
    const sessions = [makeSession("parent", "Parent")];
    let getCallCount = 0;
    const { set, get, getState } = makeSetGet({
      activeSessionId: "parent",
      sessions,
      sessionsMap: rebuildSessionsMap(sessions),
      viewingChildSessionId: null,
    });

    const originalGet = get.getMockImplementation()!;
    get.mockImplementation(() => {
      getCallCount++;
      const state = originalGet();
      if (getCallCount > 1) {
        return { ...state, viewingChildSessionId: "other-child" };
      }
      return state;
    });

    mockGetSessionMessages.mockReset().mockRejectedValueOnce(new Error("fail"));
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => { });

    const navigateToChild = createNavigateToChild(set, get);
    await navigateToChild("child-x");

    // childViewLoading=false NÃO deve ser setado se viewingChildSessionId mudou
    const loadingCall = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0](getState()) : call[0];
      return arg.childViewLoading === false && arg.childViewMessages === undefined;
    });
    expect(loadingCall).toBeUndefined();
    warnSpy.mockRestore();
  });
});

// ── Tests: navigateBack ──────────────────────────────────────────────

describe("createNavigateBack", () => {
  it("deve resetar todos os campos de child view", () => {
    const { set, get, getState } = makeSetGet({
      viewingChildSessionId: "child-1",
      childViewMessages: [{ id: "m1", role: "user", content: "hi" }],
      childViewStreaming: { id: "s1", content: "...", thinkingContent: "", toolSteps: [] },
      childViewLoading: true,
      parentSessionTitle: "Parent",
    });

    const navigateBack = createNavigateBack(set, get);
    navigateBack();

    expect(set).toHaveBeenCalledWith({
      viewingChildSessionId: null,
      childViewMessages: [],
      childViewStreaming: null,
      childViewLoading: false,
      parentSessionTitle: "",
    });
  });
});

// ── Tests: setWorkingDirectory ───────────────────────────────────────

describe("createSetWorkingDirectory", () => {
  it("deve setar diretório e branch no state e persistir quando sessionId existe", () => {
    const { set, get } = makeSetGet({
      activeSessionId: "sess-wd",
    });

    const setWorkingDirectory = createSetWorkingDirectory(set, get);
    setWorkingDirectory("/home/user/project", "main");

    expect(set).toHaveBeenCalledWith({
      workingDirectory: "/home/user/project",
      gitBranch: "main",
      isWorktree: false,
    });
    expect(setSessionDirectory).toHaveBeenCalledWith("sess-wd", "/home/user/project", "main", undefined);
  });

  it("deve persistir string vazia quando dir é null", () => {
    const { set, get } = makeSetGet({
      activeSessionId: "sess-wd-null",
    });

    const setWorkingDirectory = createSetWorkingDirectory(set, get);
    setWorkingDirectory(null, null);

    expect(set).toHaveBeenCalledWith({
      workingDirectory: null,
      gitBranch: null,
      isWorktree: false,
    });
    expect(setSessionDirectory).toHaveBeenCalledWith("sess-wd-null", "", null, false);
  });

  it("deve persistir com PENDING_SESSION_KEY quando activeSessionId é null", () => {
    const { set, get } = makeSetGet({
      activeSessionId: null,
    });

    const setWorkingDirectory = createSetWorkingDirectory(set, get);
    setWorkingDirectory("/some/dir", "feat-branch");

    expect(set).toHaveBeenCalledWith({
      workingDirectory: "/some/dir",
      gitBranch: "feat-branch",
      isWorktree: false,
    });
    expect(setSessionDirectory).toHaveBeenCalledWith("__pending__", "/some/dir", "feat-branch", undefined);
  });

  it("deve persistir string vazia via PENDING_SESSION_KEY quando dir é null e sem sessão ativa", () => {
    const { set, get } = makeSetGet({
      activeSessionId: null,
    });

    const setWorkingDirectory = createSetWorkingDirectory(set, get);
    setWorkingDirectory(null, null);

    expect(setSessionDirectory).toHaveBeenCalledWith("__pending__", "", null, false);
  });
});

// ── Tests: restoreLastSession — branches extras ────────────────────

describe("createRestoreLastSession — cobertura adicional", () => {
  beforeEach(() => {
    // Garante defaults limpos — clearAllMocks preserva mockResolvedValue,
    // mas testes anteriores podem ter usado mockImplementationOnce que polui
    mockGetSessionMessages.mockResolvedValue([]);
    mockGetSessionMessagesPaginated.mockResolvedValue({ messages: [], hasMore: false, total: 0 });
    mockGetSessionTodos.mockResolvedValue([]);
    mockCreateSession.mockResolvedValue({ id: "new-1", title: "Nova sessão" });
  });

  it("deve pular inserção de sessionEntry quando sessão já existe no array", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => { });
    vi.mocked(getLastActiveSessionId).mockReturnValue("existing-1");
    const existingSession = { id: "existing-1", title: "Já existe", createdAt: 1000, updatedAt: 2000 };
    mockSessionsList.mockResolvedValueOnce([existingSession]);

    const { set, get, getState } = makeSetGet({
      sessions: [existingSession],
      sessionsMap: rebuildSessionsMap([existingSession] as any),
      providerReady: true,
    });

    const restoreLastSession = createRestoreLastSession(set, get);
    await restoreLastSession();

    // O set com updater function (sessionEntry dedup) deve retornar `s` sem mudar
    const updaterCall = set.mock.calls.find((call: any[]) => {
      if (typeof call[0] !== "function") return false;
      const result = call[0](getState());
      return result === getState(); // retorna o mesmo state = noop
    });
    // Deve ter encontrado o updater que retornou o state inalterado
    expect(updaterCall).toBeDefined();
    logSpy.mockRestore();
  });

  it("deve restaurar todos do servidor quando getSessionTodos retorna dados", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => { });
    vi.mocked(getLastActiveSessionId).mockReturnValue("sess-todo");
    mockSessionsList.mockResolvedValueOnce([{ id: "sess-todo", title: "T", createdAt: 1, updatedAt: 2 }]);
    const fakeTodos = [{ id: "t1", content: "Fazer algo", status: "pending", sessionId: "sess-todo" }];
    mockGetSessionTodos.mockResolvedValueOnce(fakeTodos);

    const { set, get, getState } = makeSetGet({ providerReady: true });
    const restoreLastSession = createRestoreLastSession(set, get);
    await restoreLastSession();

    // Deve ter chamado set com sessionTodos e todosMap
    const todoCall = set.mock.calls.find((call: any[]) => {
      if (typeof call[0] !== "function") return false;
      const result = call[0](getState());
      return result.sessionTodos !== undefined;
    });
    expect(todoCall).toBeDefined();
    const todoUpdate = todoCall![0](getState());
    expect(todoUpdate.sessionTodos).toEqual(fakeTodos);
    expect(todoUpdate.todosMap["sess-todo"]).toEqual(fakeTodos);
    logSpy.mockRestore();
  });

  it("deve restaurar com busy mode e criar streamingMessage do lastAssistant", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => { });
    vi.mocked(getLastActiveSessionId).mockReturnValue("busy-sess");
    mockSessionsList.mockResolvedValueOnce([{ id: "busy-sess", title: "Busy", createdAt: 1, updatedAt: 2 }]);
    const assistantMsg = {
      id: "m-asst",
      role: "assistant",
      content: "Parcial...",
      thinkingContent: "hmm",
      toolSteps: [{ id: "ts-1", toolName: "bash", status: "running" }],
    };
    mockGetSessionMessagesPaginated.mockResolvedValueOnce({
      messages: [
        { id: "m-user", role: "user", content: "oi" },
        assistantMsg,
      ],
      hasMore: false,
      total: 2,
    });

    const { set, get, getState } = makeSetGet({
      providerReady: true,
      busySessionIds: ["busy-sess"],
    });

    const restoreLastSession = createRestoreLastSession(set, get);
    await restoreLastSession();

    // Deve ter setado isStreaming, pendingCount, streamingMessage
    const busyCall = set.mock.calls.find((call: any[]) => {
      try {
        const arg = typeof call[0] === "function" ? call[0](getState()) : call[0];
        return arg.isStreaming === true && arg.pendingCount === 1;
      } catch { return false; }
    });
    expect(busyCall).toBeDefined();
    const busyUpdate = typeof busyCall![0] === "function" ? busyCall![0](getState()) : busyCall![0];
    expect(busyUpdate.streamingMessage).toEqual({
      id: "m-asst",
      content: "Parcial...",
      thinkingContent: "hmm",
      toolSteps: [{ id: "ts-1", toolName: "bash", status: "running" }],
    });
    logSpy.mockRestore();
  });

  it("deve restaurar com busy mode sem lastAssistant (streamingMessage null)", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => { });
    vi.mocked(getLastActiveSessionId).mockReturnValue("busy-no-asst");
    mockSessionsList.mockResolvedValueOnce([{ id: "busy-no-asst", title: "B", createdAt: 1, updatedAt: 2 }]);
    mockGetSessionMessagesPaginated.mockResolvedValueOnce({
      messages: [{ id: "m-user", role: "user", content: "oi" }],
      hasMore: false,
      total: 1,
    });

    const { set, get, getState } = makeSetGet({
      providerReady: true,
      busySessionIds: ["busy-no-asst"],
    });

    const restoreLastSession = createRestoreLastSession(set, get);
    await restoreLastSession();

    const busyCall = set.mock.calls.find((call: any[]) => {
      try {
        const arg = typeof call[0] === "function" ? call[0](getState()) : call[0];
        return arg.isStreaming === true && arg.streamingMessage === null;
      } catch { return false; }
    });
    expect(busyCall).toBeDefined();
    logSpy.mockRestore();
  });

  it("deve usar childSessionsMap existente quando já tem dados", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => { });
    vi.mocked(getLastActiveSessionId).mockReturnValue("sess-child-exist");
    mockSessionsList.mockResolvedValueOnce([{ id: "sess-child-exist", title: "C", createdAt: 1, updatedAt: 2 }]);

    const existingChildMap = {
      "child-1": {
        sessionId: "child-1",
        parentSessionId: "sess-child-exist",
        description: "Sub",
        agent: "general",
        status: "completed" as const,
        messageCount: 5,
        toolCount: 2,
      },
    };
    const { set, get, getState } = makeSetGet({
      providerReady: true,
      childSessionsMap: { "sess-child-exist": existingChildMap },
    });

    const restoreLastSession = createRestoreLastSession(set, get);
    await restoreLastSession();

    // childSessions deve ser o existingChildMap (reutilizado, não reconstruído)
    const msgCall = set.mock.calls.find((call: any[]) => {
      try {
        const arg = typeof call[0] === "function" ? call[0](getState()) : call[0];
        return arg.messages !== undefined && arg.isLoading === false && arg.childSessions !== undefined;
      } catch { return false; }
    });
    expect(msgCall).toBeDefined();
    const update = typeof msgCall![0] === "function" ? msgCall![0](getState()) : msgCall![0];
    expect(update.childSessions).toEqual(existingChildMap);
    logSpy.mockRestore();
  });

  it("deve usar getSessionMessagesPaginated quando disponível no restore", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => { });
    vi.mocked(getLastActiveSessionId).mockReturnValue("sess-pag");
    mockSessionsList.mockResolvedValueOnce([{ id: "sess-pag", title: "P", createdAt: 1, updatedAt: 2 }]);
    mockGetSessionMessagesPaginated.mockResolvedValueOnce({
      messages: [{ id: "m1", role: "user", content: "hello" }],
      hasMore: true,
      nextCursor: "cursor-abc",
      total: 50,
    });

    const { set, get, getState } = makeSetGet({ providerReady: true });
    const restoreLastSession = createRestoreLastSession(set, get);
    await restoreLastSession();

    expect(mockGetSessionMessagesPaginated).toHaveBeenCalledWith(
      "sess-pag",
      expect.objectContaining({ limit: 15 }),
    );
    // Deve ter setado hasMoreMessages e nextCursor
    const finalCall = set.mock.calls.find((call: any[]) => {
      try {
        const arg = typeof call[0] === "function" ? call[0](getState()) : call[0];
        return arg.hasMoreMessages === true && arg.nextCursor === "cursor-abc";
      } catch { return false; }
    });
    expect(finalCall).toBeDefined();
    logSpy.mockRestore();
  });
});

// ── Tests: switchSession — branches extras ──────────────────────

describe("createSwitchSession — cobertura adicional", () => {
  beforeEach(() => {
    mockGetSessionMessages.mockResolvedValue([]);
    mockGetSessionMessagesPaginated.mockResolvedValue({ messages: [], hasMore: false, total: 0 });
    mockGetSessionTodos.mockResolvedValue([]);
  });

  it("deve buscar todos quando provider.getSessionTodos retorna dados", async () => {
    mockSessionsList.mockResolvedValueOnce([makeSession("sw-todo")]);
    const fakeTodos = [{ id: "t1", content: "Do", status: "pending" }];
    mockGetSessionTodos.mockResolvedValueOnce(fakeTodos);

    const { set, get, getState } = makeSetGet({
      activeSessionId: "old",
      sessions: [makeSession("old"), makeSession("sw-todo")],
      sessionsMap: rebuildSessionsMap([makeSession("old"), makeSession("sw-todo")] as any),
      questionSessionIds: [],
      errorSessionIds: [],
    });

    const switchSession = createSwitchSession(set, get);
    await switchSession("sw-todo");

    // Verifica que getSessionTodos foi chamado
    expect(mockGetSessionTodos).toHaveBeenCalledWith("sw-todo");
    // Deve ter setado sessionTodos e todosMap
    const todoCall = set.mock.calls.find((call: any[]) => {
      if (typeof call[0] !== "function") return false;
      const result = call[0](getState());
      return result.sessionTodos !== undefined;
    });
    expect(todoCall).toBeDefined();
  });

  it("deve entrar em busy mode com streamingMessage quando sessão está busy", async () => {
    const assistantMsg = {
      id: "m-a",
      role: "assistant",
      content: "Respondendo...",
      thinkingContent: "",
      toolSteps: [],
    };
    mockGetSessionMessagesPaginated.mockResolvedValueOnce({
      messages: [
        { id: "m-u", role: "user", content: "q" },
        assistantMsg,
      ],
      hasMore: false,
      total: 2,
    });

    const { set, get, getState } = makeSetGet({
      activeSessionId: "prev",
      busySessionIds: ["busy-s"],
      questionSessionIds: [],
      errorSessionIds: [],
    });

    const switchSession = createSwitchSession(set, get);
    await switchSession("busy-s");

    const busyCall = set.mock.calls.find((call: any[]) => {
      try {
        const arg = typeof call[0] === "function" ? call[0](getState()) : call[0];
        return arg.isStreaming === true && arg.pendingCount === 1;
      } catch { return false; }
    });
    expect(busyCall).toBeDefined();
    const update = typeof busyCall![0] === "function" ? busyCall![0](getState()) : busyCall![0];
    expect(update.streamingMessage?.id).toBe("m-a");
  });

  it("deve processar fila pendente quando sessão não está busy", async () => {
    mockGetSessionMessages.mockResolvedValueOnce([]);
    const processNextInQueue = vi.fn();

    const { set, get } = makeSetGet({
      activeSessionId: "prev",
      messageQueues: { "target-q": [{ id: "q1" }] },
      processNextInQueue,
      questionSessionIds: [],
      errorSessionIds: [],
    });

    const switchSession = createSwitchSession(set, get);
    await switchSession("target-q");

    expect(processNextInQueue).toHaveBeenCalledWith("target-q");
  });
});

// ── Tests: deleteSession — cleanup extras ───────────────────────

describe("createDeleteSession — cobertura adicional", () => {
  it("deve limpar questionSessionIds e errorSessionIds ao deletar", async () => {
    const { set, get, getState } = makeSetGet({
      activeSessionId: "other",
      sessions: [makeSession("del-1"), makeSession("other")],
      sessionsMap: rebuildSessionsMap([makeSession("del-1"), makeSession("other")] as any),
      questionSessionIds: ["del-1", "other"],
      errorSessionIds: ["del-1"],
      todosMap: { "del-1": [{ id: "t1" }] },
      questionsMap: { "del-1": [{ id: "q1" }] },
      childSessionsMap: { "del-1": { "c1": {} } },
      messageQueues: { "del-1": [{ id: "mq1" }], "other": [{ id: "mq2" }] },
    });

    const deleteSession = createDeleteSession(set, get);
    await deleteSession("del-1");

    // Deve ter chamado set com questionSessionIds filtrado
    const cleanupCall = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0](getState()) : call[0];
      return arg.questionSessionIds !== undefined;
    });
    expect(cleanupCall).toBeDefined();
    const update = typeof cleanupCall![0] === "function" ? cleanupCall![0](getState()) : cleanupCall![0];
    expect(update.questionSessionIds).not.toContain("del-1");
    expect(update.errorSessionIds).not.toContain("del-1");
  });

  it("deve limpar activeSessionId e messages quando deletando sessão ativa", async () => {
    const { set, get, getState } = makeSetGet({
      activeSessionId: "active-del",
      sessions: [makeSession("active-del")],
      sessionsMap: rebuildSessionsMap([makeSession("active-del")] as any),
    });

    const deleteSession = createDeleteSession(set, get);
    await deleteSession("active-del");

    const clearCall = set.mock.calls.find((call: any[]) => {
      const arg = typeof call[0] === "function" ? call[0](getState()) : call[0];
      return arg.activeSessionId === null && Array.isArray(arg.messages);
    });
    expect(clearCall).toBeDefined();
  });
});

// ── Tests: saveOutgoingSessionState ─────────────────────────────────────────

describe("saveOutgoingSessionState", () => {
  it("persiste draft quando há rascunho", () => {
    const { get } = makeSetGet({
      activeSessionId: "s1",
      currentDraft: "meu rascunho",
      sessionInputMode: "build",
      workingDirectory: null,
      gitBranch: null,
    });
    saveOutgoingSessionState(get);
    expect(saveDraft).toHaveBeenCalledWith("s1", "meu rascunho");
  });

  it("limpa draft quando vazio", () => {
    const { get } = makeSetGet({
      activeSessionId: "s1",
      currentDraft: "   ",
      sessionInputMode: "build",
      workingDirectory: null,
      gitBranch: null,
    });
    saveOutgoingSessionState(get);
    expect(clearDraft).toHaveBeenCalledWith("s1");
  });

  it("persiste thinking budget quando flag ON", () => {
    const mockSetThinkingBudget = vi.fn();
    vi.mocked(useFlagsStore.getState).mockReturnValue({
      isEnabled: vi.fn(() => true),
    } as any);
    vi.mocked(useSettingsStore.getState).mockReturnValue({
      inputMode: "build",
      thinkingBudget: "high",
      setThinkingBudget: mockSetThinkingBudget,
    } as any);

    const { get } = makeSetGet({
      activeSessionId: "s1",
      currentDraft: "",
      sessionInputMode: "build",
      workingDirectory: null,
      gitBranch: null,
    });

    saveOutgoingSessionState(get);

    expect(setSessionThinkingBudget).toHaveBeenCalledWith("s1", "high");
  });

  it("não persiste thinking budget quando flag OFF", () => {
    vi.mocked(useFlagsStore.getState).mockReturnValue({
      isEnabled: vi.fn(() => false),
    } as any);

    const { get } = makeSetGet({
      activeSessionId: "s1",
      currentDraft: "",
      sessionInputMode: "build",
    });

    saveOutgoingSessionState(get);

    expect(setSessionThinkingBudget).not.toHaveBeenCalled();
  });

  it("não faz nada quando activeSessionId é null", () => {
    const { get } = makeSetGet({ activeSessionId: null });
    saveOutgoingSessionState(get);
    expect(saveDraft).not.toHaveBeenCalled();
    expect(clearDraft).not.toHaveBeenCalled();
    expect(setSessionThinkingBudget).not.toHaveBeenCalled();
  });
});

// ── Tests: switchSession — thinking budget restore ────────────────────────────

describe("createSwitchSession — thinking budget restore", () => {
  beforeEach(() => {
    // Reset para flag OFF por padrão
    vi.mocked(useFlagsStore.getState).mockReturnValue({
      isEnabled: vi.fn(() => false),
    } as any);
  });

  it("restaura thinking budget quando flag ON e valor existe", async () => {
    const mockSetThinkingBudget = vi.fn();
    vi.mocked(useFlagsStore.getState).mockReturnValue({
      isEnabled: vi.fn(() => true),
    } as any);
    vi.mocked(getSessionThinkingBudget).mockReturnValue("medium");
    vi.mocked(useSettingsStore.getState).mockReturnValue({
      inputMode: "build",
      thinkingBudget: "off",
      setThinkingBudget: mockSetThinkingBudget,
    } as any);

    const sessions = [makeSession("target")];
    mockSessionsList.mockResolvedValueOnce(sessions);
    const { set, get } = makeSetGet({
      activeSessionId: "prev",
      sessions,
      sessionsMap: rebuildSessionsMap(sessions as any),
    });

    const switchSession = createSwitchSession(set, get);
    await switchSession("target");

    expect(mockSetThinkingBudget).toHaveBeenCalledWith("medium");
  });

  it("restaura para 'off' quando flag ON mas nenhum budget salvo", async () => {
    const mockSetThinkingBudget = vi.fn();
    vi.mocked(useFlagsStore.getState).mockReturnValue({
      isEnabled: vi.fn(() => true),
    } as any);
    vi.mocked(getSessionThinkingBudget).mockReturnValue(undefined);
    vi.mocked(useSettingsStore.getState).mockReturnValue({
      inputMode: "build",
      thinkingBudget: "high",
      setThinkingBudget: mockSetThinkingBudget,
    } as any);

    const sessions = [makeSession("target")];
    mockSessionsList.mockResolvedValueOnce(sessions);
    const { set, get } = makeSetGet({
      activeSessionId: "prev",
      sessions,
      sessionsMap: rebuildSessionsMap(sessions as any),
    });

    const switchSession = createSwitchSession(set, get);
    await switchSession("target");

    expect(mockSetThinkingBudget).toHaveBeenCalledWith("off");
  });
});

// ── Tests: createCreateNewSession — PENDING cleanup ──────────────────────────

describe("createCreateNewSession — pending cleanup", () => {
  it("remove PENDING_SESSION_KEY data ao criar nova conversa", () => {
    const { set, get } = makeSetGet({ activeSessionId: "prev" });
    const createNew = createCreateNewSession(set, get);
    createNew();

    expect(removeSessionDirectory).toHaveBeenCalledWith("__pending__");
    expect(removeSessionDisabledMcpServers).toHaveBeenCalledWith("__pending__");
    expect(removeSessionDisabledSkills).toHaveBeenCalledWith("__pending__");
    expect(removeSessionThinkingBudget).toHaveBeenCalledWith("__pending__");
  });

  it("reseta thinking budget quando flag ON", () => {
    const mockSetThinkingBudget = vi.fn();
    vi.mocked(useFlagsStore.getState).mockReturnValue({
      isEnabled: vi.fn(() => true),
    } as any);
    vi.mocked(useSettingsStore.getState).mockReturnValue({
      inputMode: "build",
      thinkingBudget: "high",
      setThinkingBudget: mockSetThinkingBudget,
    } as any);

    const { set, get } = makeSetGet({ activeSessionId: "prev" });
    const createNew = createCreateNewSession(set, get);
    createNew();

    expect(mockSetThinkingBudget).toHaveBeenCalledWith("off");
  });
});

/**
 * Testes para sincronização do workingDirectory entre chatStore e provider.
 *
 * Bug fix: workingDirectory só era sincronizado no provider via updateDirectory()
 * em setWorkingDirectory(). switchSession, createNewSession, restoreLastSession
 * e createSessionWithModel atualizavam o state mas NÃO chamavam updateDirectory(),
 * causando desincronização (provider mantinha o diretório da sessão anterior).
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import type { SessionListItem } from "@shadow/shared";

// ── Mocks ──────────────────────────────────────────────────────────────────

const mockUpdateDirectory = vi.fn();
const mockGetSessionMessages = vi.fn().mockResolvedValue([]);
const mockGetSessionMessagesPaginated = vi.fn().mockResolvedValue({
  messages: [],
  hasMore: false,
  total: 0,
});
const mockCreateSession = vi.fn().mockResolvedValue({
  id: "new-session",
  title: "Nova sessão",
  createdAt: Date.now(),
});
const mockSessionsList = vi.fn<() => Promise<SessionListItem[]>>().mockResolvedValue([]);

vi.mock("@/store/providerStore", () => {
  const fakeProvider = {
    getSessionMessages: (...args: unknown[]) => mockGetSessionMessages(...args),
    getSessionMessagesPaginated: (...args: unknown[]) => mockGetSessionMessagesPaginated(...args),
    destroy: vi.fn(),
    id: "ghost",
    name: "Ghost",
    sendMessage: vi.fn(),
    abort: vi.fn(),
    createSession: (...args: unknown[]) => mockCreateSession(...args),
    deleteSession: vi.fn(),
    setGlobalCallbacks: vi.fn(),
    updateDirectory: (...args: unknown[]) => mockUpdateDirectory(...args),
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
  getSessionDirectory: vi.fn((id: string) => {
    // Simula diretório persistido para sessão "session-with-dir"
    if (id === "session-with-dir") {
      return { workingDirectory: "/Users/test/ProjetoB", gitBranch: "main" };
    }
    if (id === "session-worktree") {
      return { workingDirectory: "/Users/test/worktree-proj", gitBranch: "feat/wt", isWorktree: true };
    }
    if (id === "session-no-dir") {
      return undefined;
    }
    return undefined;
  }),
  setSessionDirectory: vi.fn(),
  removeSessionDirectory: vi.fn(),
  cleanupSessionData: vi.fn(),
  getSessionInputMode: vi.fn(() => undefined),
  setSessionInputMode: vi.fn(),
  removeSessionInputMode: vi.fn(),
  getSessionThinkingBudget: vi.fn(() => undefined),
  setSessionThinkingBudget: vi.fn(),
  removeSessionThinkingBudget: vi.fn(),
  getSessionDisabledMcpServers: vi.fn(() => []),
  setSessionDisabledMcpServers: vi.fn(),
  toggleSessionMcpServer: vi.fn(),
  removeSessionDisabledMcpServers: vi.fn(),
  removeSessionDisabledSkills: vi.fn(),
  PENDING_SESSION_KEY: '__pending__',
  getSessionContextUsage: vi.fn(() => null),
}));

vi.mock("@/lib/sounds", () => ({
  playSound: vi.fn(),
}));

vi.mock("@/store/soulStore", () => ({
  useSoulStore: Object.assign(vi.fn(() => ({})), {
    getState: vi.fn(() => ({
      getPersonalitySnippet: () => "",
      autoEvolve: false,
    })),
    setState: vi.fn(),
    subscribe: vi.fn(() => vi.fn()),
  }),
}));

vi.mock("@/store/mcpStore", () => ({
  useMCPStore: Object.assign(vi.fn(() => ({})), {
    getState: vi.fn(() => ({ servers: [] })),
    setState: vi.fn(),
    subscribe: vi.fn(() => vi.fn()),
  }),
}));

vi.mock("@/store/settingsStore", () => ({
  getElectronAPI: vi.fn(() => null),
  isElectron: vi.fn(() => false),
  useSettingsStore: Object.assign(vi.fn(() => ({})), {
    getState: vi.fn(() => ({
      selectedModel: "anthropic/claude-sonnet-4-20250514",
      thinkingBudget: "off",
      setThinkingBudget: vi.fn(),
      inputMode: "build",
    })),
    setState: vi.fn(),
    subscribe: vi.fn(() => vi.fn()),
  }),
}));

// ── Import store (após mocks) ─────────────────────────────────────────────

import { useChatStore } from "../chatStore";

// ── Tests ──────────────────────────────────────────────────────────────────

describe("chatStore — sincronização workingDirectory ↔ provider", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useChatStore.setState({
      activeSessionId: null,
      workingDirectory: null,
      gitBranch: null,
      isWorktree: false,
      messages: [],
      sessions: [],
      isStreaming: false,
      pendingCount: 0,
    });
  });

  it("setWorkingDirectory deve chamar updateDirectory no provider", () => {
    useChatStore.getState().setWorkingDirectory("/Users/test/ProjetoA", "feat/test");

    expect(mockUpdateDirectory).toHaveBeenCalledWith("/Users/test/ProjetoA");
    expect(useChatStore.getState().workingDirectory).toBe("/Users/test/ProjetoA");
    expect(useChatStore.getState().gitBranch).toBe("feat/test");
  });

  it("setWorkingDirectory(null) deve chamar updateDirectory(null) no provider", () => {
    // Primeiro setar um diretório
    useChatStore.getState().setWorkingDirectory("/Users/test/ProjetoA", "main");
    mockUpdateDirectory.mockClear();

    // Depois limpar
    useChatStore.getState().setWorkingDirectory(null, null);

    expect(mockUpdateDirectory).toHaveBeenCalledWith(null);
    expect(useChatStore.getState().workingDirectory).toBeNull();
  });

  it("switchSession deve sincronizar provider com diretório da sessão destino", async () => {
    // Setup: sessão atual com diretório A
    useChatStore.setState({
      activeSessionId: "session-a",
      workingDirectory: "/Users/test/ProjetoA",
      sessions: [
        { id: "session-a", title: "A", createdAt: 1000, updatedAt: 1000 },
        { id: "session-with-dir", title: "B", createdAt: 2000, updatedAt: 2000 },
      ],
    });
    mockUpdateDirectory.mockClear();

    // Trocar para sessão com diretório diferente
    await useChatStore.getState().switchSession("session-with-dir");

    expect(mockUpdateDirectory).toHaveBeenCalledWith("/Users/test/ProjetoB");
    expect(useChatStore.getState().workingDirectory).toBe("/Users/test/ProjetoB");
  });

  it("switchSession para sessão sem diretório deve sincronizar provider com null", async () => {
    useChatStore.setState({
      activeSessionId: "session-a",
      workingDirectory: "/Users/test/ProjetoA",
      sessions: [
        { id: "session-a", title: "A", createdAt: 1000, updatedAt: 1000 },
        { id: "session-no-dir", title: "C", createdAt: 3000, updatedAt: 3000 },
      ],
    });
    mockUpdateDirectory.mockClear();

    await useChatStore.getState().switchSession("session-no-dir");

    expect(mockUpdateDirectory).toHaveBeenCalledWith(null);
    expect(useChatStore.getState().workingDirectory).toBeNull();
  });

  it("createNewSession deve sincronizar provider com null", () => {
    // Setup: sessão com diretório ativo
    useChatStore.setState({
      activeSessionId: "session-a",
      workingDirectory: "/Users/test/ProjetoA",
    });
    mockUpdateDirectory.mockClear();

    useChatStore.getState().createNewSession();

    expect(mockUpdateDirectory).toHaveBeenCalledWith(null);
    expect(useChatStore.getState().workingDirectory).toBeNull();
  });

  it("createSessionWithModel deve sincronizar provider com null", async () => {
    useChatStore.setState({
      activeSessionId: "session-a",
      workingDirectory: "/Users/test/ProjetoA",
      sessions: [],
    });
    mockUpdateDirectory.mockClear();

    await useChatStore.getState().createSessionWithModel("anthropic/claude-sonnet-4-20250514");

    expect(mockUpdateDirectory).toHaveBeenCalledWith(null);
    expect(useChatStore.getState().workingDirectory).toBeNull();
  });

  // ── isWorktree tests ────────────────────────────────────────────────────

  it("setWorkingDirectory com isWorktree=true deve atualizar o state", () => {
    useChatStore.getState().setWorkingDirectory("/Users/test/worktree", "feat/wt", true);

    expect(useChatStore.getState().isWorktree).toBe(true);
    expect(useChatStore.getState().workingDirectory).toBe("/Users/test/worktree");
    expect(useChatStore.getState().gitBranch).toBe("feat/wt");
  });

  it("setWorkingDirectory sem isWorktree deve defaultar para false", () => {
    useChatStore.getState().setWorkingDirectory("/Users/test/repo", "main");

    expect(useChatStore.getState().isWorktree).toBe(false);
  });

  it("setWorkingDirectory(null) deve resetar isWorktree para false", () => {
    // Setup: worktree ativo
    useChatStore.setState({ isWorktree: true, workingDirectory: "/path", gitBranch: "feat" });

    useChatStore.getState().setWorkingDirectory(null, null);

    expect(useChatStore.getState().isWorktree).toBe(false);
  });

  it("createNewSession deve resetar isWorktree para false", () => {
    useChatStore.setState({
      activeSessionId: "session-a",
      isWorktree: true,
      workingDirectory: "/Users/test/worktree",
    });

    useChatStore.getState().createNewSession();

    expect(useChatStore.getState().isWorktree).toBe(false);
  });

  it("createSessionWithModel deve resetar isWorktree para false", async () => {
    useChatStore.setState({
      activeSessionId: "session-a",
      isWorktree: true,
      workingDirectory: "/Users/test/worktree",
      sessions: [],
    });

    await useChatStore.getState().createSessionWithModel("anthropic/claude-sonnet-4-20250514");

    expect(useChatStore.getState().isWorktree).toBe(false);
  });

  it("switchSession deve restaurar isWorktree da sessão destino", async () => {
    useChatStore.setState({
      activeSessionId: "session-a",
      isWorktree: false,
      sessions: [
        { id: "session-a", title: "A", createdAt: 1000, updatedAt: 1000 },
        { id: "session-worktree", title: "WT", createdAt: 2000, updatedAt: 2000 },
      ],
    });

    await useChatStore.getState().switchSession("session-worktree");

    expect(useChatStore.getState().isWorktree).toBe(true);
    expect(useChatStore.getState().workingDirectory).toBe("/Users/test/worktree-proj");
    expect(useChatStore.getState().gitBranch).toBe("feat/wt");
  });

  it("switchSession para sessão sem dir deve resetar isWorktree", async () => {
    useChatStore.setState({
      activeSessionId: "session-a",
      isWorktree: true,
      sessions: [
        { id: "session-a", title: "A", createdAt: 1000, updatedAt: 1000 },
        { id: "session-no-dir", title: "C", createdAt: 3000, updatedAt: 3000 },
      ],
    });

    await useChatStore.getState().switchSession("session-no-dir");

    expect(useChatStore.getState().isWorktree).toBe(false);
  });
});

// ── refreshGitInfo (live git data on session restore) ─────────────────────

import { isElectron, getElectronAPI } from "@/store/settingsStore";
import { setSessionDirectory } from "@/lib/session-helpers";

const mockIsElectron = vi.mocked(isElectron);
const mockGetElectronAPI = vi.mocked(getElectronAPI);
const mockSetSessionDirectory = vi.mocked(setSessionDirectory);
const mockGetGitInfo = vi.fn<(dir: string) => Promise<{ branch: string | null; isWorktree: boolean }>>();

describe("chatStore — refreshGitInfo on session restore", () => {

  beforeEach(() => {
    vi.clearAllMocks();
    useChatStore.setState({
      activeSessionId: null,
      workingDirectory: null,
      gitBranch: null,
      isWorktree: false,
      messages: [],
      sessions: [],
      isStreaming: false,
      pendingCount: 0,
    });
  });

  it("switchSession deve atualizar branch/isWorktree com dados live do filesystem", async () => {
    // Enable Electron mocks
    mockIsElectron.mockReturnValue(true);
    mockGetElectronAPI.mockReturnValue({
      getGitInfo: mockGetGitInfo,
    } as any);

    // Live data differs from cached: branch changed, became worktree
    mockGetGitInfo.mockResolvedValue({ branch: "feat/new-branch", isWorktree: true });

    useChatStore.setState({
      activeSessionId: "session-a",
      sessions: [
        { id: "session-a", title: "A", createdAt: 1000, updatedAt: 1000 },
        { id: "session-with-dir", title: "B", createdAt: 2000, updatedAt: 2000 },
      ],
    });

    await useChatStore.getState().switchSession("session-with-dir");
    // Wait for async refreshGitInfo to complete
    await vi.waitFor(() => {
      expect(mockGetGitInfo).toHaveBeenCalledWith("/Users/test/ProjetoB");
    });

    expect(useChatStore.getState().gitBranch).toBe("feat/new-branch");
    expect(useChatStore.getState().isWorktree).toBe(true);
    expect(mockSetSessionDirectory).toHaveBeenCalledWith(
      "session-with-dir",
      "/Users/test/ProjetoB",
      "feat/new-branch",
      true,
    );
  });

  it("switchSession sem diretório não deve chamar getGitInfo", async () => {
    mockIsElectron.mockReturnValue(true);
    mockGetElectronAPI.mockReturnValue({
      getGitInfo: mockGetGitInfo,
    } as any);

    useChatStore.setState({
      activeSessionId: "session-a",
      sessions: [
        { id: "session-a", title: "A", createdAt: 1000, updatedAt: 1000 },
        { id: "session-no-dir", title: "C", createdAt: 3000, updatedAt: 3000 },
      ],
    });

    await useChatStore.getState().switchSession("session-no-dir");
    // Give time for any async call
    await new Promise((r) => setTimeout(r, 50));

    expect(mockGetGitInfo).not.toHaveBeenCalled();
  });

  it("refreshGitInfo não atualiza se usuário trocou de sessão antes do resultado", async () => {
    mockIsElectron.mockReturnValue(true);

    // Slow getGitInfo — user will switch away before it resolves
    let resolveGitInfo: (v: { branch: string | null; isWorktree: boolean }) => void;
    mockGetGitInfo.mockReturnValue(
      new Promise((r) => { resolveGitInfo = r; }),
    );
    mockGetElectronAPI.mockReturnValue({
      getGitInfo: mockGetGitInfo,
    } as any);

    useChatStore.setState({
      activeSessionId: "session-a",
      sessions: [
        { id: "session-a", title: "A", createdAt: 1000, updatedAt: 1000 },
        { id: "session-with-dir", title: "B", createdAt: 2000, updatedAt: 2000 },
        { id: "session-no-dir", title: "C", createdAt: 3000, updatedAt: 3000 },
      ],
    });

    // Switch to session-with-dir (triggers refreshGitInfo)
    await useChatStore.getState().switchSession("session-with-dir");

    // User switches away before getGitInfo resolves
    await useChatStore.getState().switchSession("session-no-dir");

    // Now resolve the stale getGitInfo
    resolveGitInfo!({ branch: "stale-branch", isWorktree: true });
    await new Promise((r) => setTimeout(r, 50));

    // Should NOT have been updated — session changed
    expect(useChatStore.getState().activeSessionId).toBe("session-no-dir");
    expect(useChatStore.getState().gitBranch).toBeNull();
    expect(useChatStore.getState().isWorktree).toBe(false);
  });

  it("no browser (non-Electron), refreshGitInfo não é chamado", async () => {
    mockIsElectron.mockReturnValue(false);

    useChatStore.setState({
      activeSessionId: "session-a",
      sessions: [
        { id: "session-a", title: "A", createdAt: 1000, updatedAt: 1000 },
        { id: "session-with-dir", title: "B", createdAt: 2000, updatedAt: 2000 },
      ],
    });

    await useChatStore.getState().switchSession("session-with-dir");
    await new Promise((r) => setTimeout(r, 50));

    expect(mockGetGitInfo).not.toHaveBeenCalled();
    // Should still show cached data
    expect(useChatStore.getState().gitBranch).toBe("main");
  });
});

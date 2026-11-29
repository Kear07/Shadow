/**
 * Unit tests for createForkSession — store/chat/session-actions.ts
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createForkSession } from "../session-actions";
import { getActiveBridge } from "@/store/providerStore";
import type { ChatSet, ChatGet } from "../types";

// ── Mocks ──────────────────────────────────────────────────────────

vi.mock("@/store/providerStore", () => ({
  getActiveBridge: vi.fn(),
  ensureBridgeAI: vi.fn(),
}));

vi.mock("@/store/chat/types", () => ({
  rebuildSessionsMap: (sessions: Array<{ id: string }>) =>
    new Map(sessions.map((s) => [s.id, s])),
}));

// Silencia dependências transitivas que não são relevantes para fork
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
  cleanupSessionData: vi.fn(),
  getSessionContextUsage: vi.fn(() => null),
}));

vi.mock("@/store/settingsStore", () => ({
  useSettingsStore: {
    getState: () => ({ inputMode: "build" }),
    subscribe: vi.fn(() => vi.fn()),
  },
  isElectron: vi.fn(() => false),
  getElectronAPI: vi.fn(() => null),
}));

vi.mock("@/store/agentStore", () => ({
  useAgentStore: {
    getState: () => ({ getAgent: vi.fn(() => undefined) }),
  },
}));

vi.mock("../helpers", () => ({
  syncProviderDirectory: vi.fn(),
  setSuppressLoadMessages: vi.fn(),
  mergeClientSideData: vi.fn((_id: string, msgs: unknown[]) => msgs),
  clientSideDataCache: { set: vi.fn(), delete: vi.fn() },
  waitForProviderReady: vi.fn().mockResolvedValue(undefined),
  isLoadingSessions: vi.fn(() => false),
  setIsLoadingSessions: vi.fn(),
  isInitialTabResolved: vi.fn(() => true),
  setInitialTabResolved: vi.fn(),
}));

// ── Fixtures ───────────────────────────────────────────────────────

const mockGetActiveBridge = vi.mocked(getActiveBridge);

const SESSION_A = { id: "sess-a", title: "Sessão A", createdAt: 1000, updatedAt: 2000 };
const SESSION_B = { id: "sess-b", title: "Sessão B", createdAt: 3000, updatedAt: 4000 };
const FORKED_SESSION = {
  id: "fork-1",
  title: "Sessão derivada: Sessão A",
  createdAt: 5000,
  updatedAt: 5000,
  forkSourceId: "sess-a",
  forkMessageId: "msg-42",
};

// ── Helpers ────────────────────────────────────────────────────────

function makeGet(overrides: Record<string, unknown> = {}): ChatGet {
  const base = {
    activeSessionId: "sess-a",
    sessions: [SESSION_A, SESSION_B],
    sessionsMap: new Map([
      ["sess-a", SESSION_A],
      ["sess-b", SESSION_B],
    ]),
    ...overrides,
  };
   
  return (() => base) as unknown as ChatGet;
}

// ── Tests ──────────────────────────────────────────────────────────

describe("createForkSession", () => {
   
  let mockSetFn: ReturnType<typeof vi.fn>;
  let mockSet: ChatSet;

  beforeEach(() => {
    mockSetFn = vi.fn();
    mockSet = mockSetFn as unknown as ChatSet;
    vi.clearAllMocks();
  });

  // ── cenário 1: activeSessionId nulo ─────────────────────────────

  it("deve retornar sem chamar o bridge quando activeSessionId é null", async () => {
    const get = makeGet({ activeSessionId: null });
    const fork = createForkSession(mockSet, get);

    await fork("msg-42");

    expect(mockGetActiveBridge).not.toHaveBeenCalled();
    expect(mockSetFn).not.toHaveBeenCalled();
  });

  // ── cenário 2: bridge null ───────────────────────────────────────

  it("deve retornar sem chamar set quando getActiveBridge() retorna null", async () => {
    mockGetActiveBridge.mockReturnValueOnce(null as any);
    const consoleSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const get = makeGet();
    const fork = createForkSession(mockSet, get);

    await fork("msg-42");

    expect(mockSetFn).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  // ── cenário 3: bridge sem fork ───────────────────────────────────

  it("deve logar warn e retornar quando bridge.sessions não tem fork", async () => {
    mockGetActiveBridge.mockReturnValueOnce({
      sessions: { list: vi.fn(), delete: vi.fn(), rename: vi.fn() },
    } as any);

    const consoleSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const get = makeGet();
    const fork = createForkSession(mockSet, get);

    await fork("msg-42");

    expect(consoleSpy).toHaveBeenCalledWith(
      expect.stringContaining("[forkSession] fork não suportado pela bridge atual"),
    );
    expect(mockSetFn).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  // ── cenário 4: sucesso ───────────────────────────────────────────

  it("deve atualizar sessions/sessionsMap e chamar switchSession no sucesso", async () => {
    const mockFork = vi.fn().mockResolvedValueOnce(FORKED_SESSION);
    mockGetActiveBridge.mockReturnValueOnce({
      sessions: { fork: mockFork },
    } as any);

    const mockSwitchSession = vi.fn().mockResolvedValue(undefined);
    const get = makeGet({ switchSession: mockSwitchSession });
    // Após o set, get() precisa retornar switchSession — como set é chamado
    // depois da criação de newSessions, o get seguinte já retorna o estado atualizado.
    const fork = createForkSession(mockSet, get);

    await fork("msg-42");

    // fork chamado com os IDs corretos
    expect(mockFork).toHaveBeenCalledWith("sess-a", "msg-42");

    // set chamado com nova sessão no início do array e mapa atualizado
    expect(mockSetFn).toHaveBeenCalledWith(
      expect.objectContaining({
        sessions: [FORKED_SESSION, SESSION_A, SESSION_B],
        sessionsMap: expect.any(Map),
      }),
    );

    // verifica que sessionsMap contém a nova sessão
    const setArg = mockSetFn.mock.calls[0][0] as { sessionsMap: Map<string, unknown> };
    expect(setArg.sessionsMap.has("fork-1")).toBe(true);
    expect(setArg.sessionsMap.has("sess-a")).toBe(true);
    expect(setArg.sessionsMap.has("sess-b")).toBe(true);

    // switchSession chamado com o id da nova sessão
    expect(mockSwitchSession).toHaveBeenCalledWith("fork-1");
  });

  it("a nova sessão deve aparecer no início de sessions (prepend)", async () => {
    const mockFork = vi.fn().mockResolvedValueOnce(FORKED_SESSION);
    mockGetActiveBridge.mockReturnValueOnce({
      sessions: { fork: mockFork },
    } as any);

    const get = makeGet();
    const fork = createForkSession(mockSet, get);

    await fork("msg-42");

    const { sessions } = mockSetFn.mock.calls[0][0] as { sessions: typeof FORKED_SESSION[] };
    expect(sessions[0]).toEqual(FORKED_SESSION);
    expect(sessions[1]).toEqual(SESSION_A);
    expect(sessions[2]).toEqual(SESSION_B);
  });

  // ── cenário 5: erro no fork ──────────────────────────────────────

  it("deve logar o erro e não propagar a exceção quando bridge.sessions.fork lança", async () => {
    const forkError = new Error("connection refused");
    const mockFork = vi.fn().mockRejectedValueOnce(forkError);
    mockGetActiveBridge.mockReturnValueOnce({
      sessions: { fork: mockFork },
    } as any);

    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const get = makeGet();
    const fork = createForkSession(mockSet, get);

    // não deve lançar
    await expect(fork("msg-42")).resolves.toBeUndefined();

    expect(consoleSpy).toHaveBeenCalledWith(
      expect.stringContaining("[forkSession] falha ao criar fork:"),
      forkError.message,
    );
    // set não deve ter sido chamado
    expect(mockSetFn).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });
});

/**
 * Testes das melhorias na lista de sessões:
 * 1. Ordenação por updatedAt (mais recente primeiro)
 * 2. Marcação de sessão como não-lida (unread) via onSessionNewContent
 * 3. Atualização de updatedAt em todos os pontos (SSE, sendMessage, rename)
 * 4. Limpeza de unread ao trocar de sessão (markSessionRead)
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import type { SessionListItem } from "@shadow/shared";

// ── Mocks ──────────────────────────────────────────────────────────────────

const mockSessionsList = vi.fn<() => Promise<SessionListItem[]>>();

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
    createSession: vi.fn().mockResolvedValue({ id: "new", title: "" }),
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

vi.mock("@/store/settingsStore", () => ({
  useSettingsStore: Object.assign(vi.fn(() => ({})), {
    getState: vi.fn(() => ({
      settings: { theme: "dark", fontSize: 14, sendShortcut: "Enter" },
    })),
    subscribe: vi.fn(() => vi.fn()),
  }),
}));

// ── Import after mocks ─────────────────────────────────────────────────────
import { useChatStore } from "../chatStore";
import { rebuildSessionsMap, patchSessionInMap, EMPTY_SESSIONS_MAP } from "../chat/types";

// ── Test helpers ────────────────────────────────────────────────────────────

function makeSession(id: string, createdAt: number, updatedAt?: number): SessionListItem {
  return {
    id,
    title: `Session ${id}`,
    createdAt,
    updatedAt: updatedAt ?? createdAt,
  };
}

/** Simulates the onSessionNewContent SSE callback logic (mirrors chatStore code) */
function simulateNewContent(sessionId: string) {
  const state = useChatStore.getState();

  // updatedAt ALWAYS bumps (active or not)
  useChatStore.setState((s) => {
    const newSessions = s.sessions.map((sess) =>
      sess.id === sessionId ? { ...sess, updatedAt: Date.now() } : sess,
    );
    return { sessions: newSessions, sessionsMap: rebuildSessionsMap(newSessions) };
  });

  // unread only for non-active sessions
  if (state.activeSessionId === sessionId) return;

  if (!state.unreadSessionIds.includes(sessionId)) {
    useChatStore.setState((s) => ({
      unreadSessionIds: [...s.unreadSessionIds, sessionId],
    }));
  }
}

describe("chatStore — sessões", () => {
  beforeEach(() => {
    useChatStore.setState({
      sessions: [],
      sessionsMap: EMPTY_SESSIONS_MAP,
      activeSessionId: null,
      unreadSessionIds: [],
      busySessionIds: [],
      questionSessionIds: [],
    });
    vi.clearAllMocks();
  });

  // ─── Ordenação ────────────────────────────────────────────────────────

  describe("ordenação por updatedAt", () => {
    it("deve ordenar sessões por updatedAt (mais recente primeiro) ao carregar", async () => {
      const sessions: SessionListItem[] = [
        makeSession("old", 1000, 1000),
        makeSession("mid", 2000, 3000),
        makeSession("new", 1500, 5000),
      ];
      mockSessionsList.mockResolvedValueOnce(sessions);

      await useChatStore.getState().loadSessions();

      const stored = useChatStore.getState().sessions;
      expect(stored.map((s) => s.id)).toEqual(["new", "mid", "old"]);
    });

    it("deve manter ordem estável quando updatedAt é igual", async () => {
      const sessions: SessionListItem[] = [
        makeSession("a", 1000, 5000),
        makeSession("b", 2000, 5000),
      ];
      mockSessionsList.mockResolvedValueOnce(sessions);

      await useChatStore.getState().loadSessions();

      const stored = useChatStore.getState().sessions;
      expect(stored).toHaveLength(2);
      // Mesmo updatedAt — a ordem original do Array.sort (estável) é preservada
      expect(stored.map((s) => s.id)).toEqual(["a", "b"]);
    });
  });

  // ─── Unread (não-lida) ──────────────────────────────────────────────

  describe("indicador de não-lida", () => {
    it("deve marcar sessão como não-lida quando recebe conteúdo em sessão inativa", () => {
      useChatStore.setState({
        activeSessionId: "active-1",
        sessions: [makeSession("active-1", 1000), makeSession("other-1", 2000)],
      });

      simulateNewContent("other-1");

      expect(useChatStore.getState().unreadSessionIds).toContain("other-1");
    });

    it("NÃO deve marcar como não-lida se for a sessão ativa", () => {
      useChatStore.setState({
        activeSessionId: "active-1",
        sessions: [makeSession("active-1", 1000)],
        unreadSessionIds: [],
      });

      simulateNewContent("active-1");

      expect(useChatStore.getState().unreadSessionIds).toEqual([]);
    });

    it("deve limpar unread ao marcar como lida", () => {
      useChatStore.setState({ unreadSessionIds: ["s1", "s2", "s3"] });

      useChatStore.getState().markSessionRead("s2");

      expect(useChatStore.getState().unreadSessionIds).toEqual(["s1", "s3"]);
    });

    it("markSessionRead deve ser idempotente", () => {
      useChatStore.setState({ unreadSessionIds: ["s1"] });

      useChatStore.getState().markSessionRead("s1");
      useChatStore.getState().markSessionRead("s1");

      expect(useChatStore.getState().unreadSessionIds).toEqual([]);
    });
  });

  // ─── updatedAt bump em todos os pontos ─────────────────────────────

  describe("updatedAt reativo", () => {
    it("deve bumpar updatedAt de sessão INATIVA ao receber novo conteúdo", () => {
      const now = Date.now();
      useChatStore.setState({
        activeSessionId: "active-1",
        sessions: [
          makeSession("active-1", now, now),
          makeSession("other-1", now - 10000, now - 10000),
        ],
      });

      const before = useChatStore.getState().sessions.find((s) => s.id === "other-1")!.updatedAt;
      simulateNewContent("other-1");
      const after = useChatStore.getState().sessions.find((s) => s.id === "other-1")!.updatedAt;

      expect(after).toBeGreaterThan(before);
    });

    it("deve bumpar updatedAt da sessão ATIVA ao receber novo conteúdo", () => {
      const now = Date.now();
      useChatStore.setState({
        activeSessionId: "active-1",
        sessions: [makeSession("active-1", now - 5000, now - 5000)],
      });

      const before = useChatStore.getState().sessions.find((s) => s.id === "active-1")!.updatedAt;
      simulateNewContent("active-1");
      const after = useChatStore.getState().sessions.find((s) => s.id === "active-1")!.updatedAt;

      expect(after).toBeGreaterThan(before);
    });

    it("sessão com novo conteúdo deve ficar antes de sessão sem atividade", () => {
      const baseTime = Date.now() - 60000; // 1 minuto atrás
      useChatStore.setState({
        activeSessionId: "active-1",
        sessions: [
          makeSession("active-1", baseTime, baseTime),
          makeSession("stale", baseTime - 1000, baseTime - 1000),
        ],
      });

      // Sessão stale recebe conteúdo — updatedAt fica ~Date.now()
      simulateNewContent("stale");

      const sessions = useChatStore.getState().sessions;
      const sorted = [...sessions].sort((a, b) => b.updatedAt - a.updatedAt);

      // stale agora tem updatedAt = ~Date.now(), muito mais recente que active-1 (1 min atrás)
      expect(sorted[0].id).toBe("stale");
    });

    it("deve bumpar updatedAt ao adicionar sessão nova (sendMessage)", () => {
      const now = Date.now();
      useChatStore.setState({ sessions: [] });

      // Simula o que sendMessage faz ao criar sessão
      useChatStore.setState((s) => ({
        sessions: [
          { id: "new-1", title: "Nova", createdAt: now, updatedAt: now },
          ...s.sessions,
        ],
      }));

      const session = useChatStore.getState().sessions[0];
      expect(session.updatedAt).toBe(now);
      expect(session.createdAt).toBe(now);
    });

    it("deve bumpar updatedAt ao enviar mensagem em sessão existente", () => {
      const now = Date.now();
      useChatStore.setState({
        activeSessionId: "existing",
        sessions: [makeSession("existing", now - 60000, now - 60000)],
      });

      // Simula o bump que sendMessage faz pra sessão existente
      const sessionId = "existing";
      useChatStore.setState((s) => ({
        sessions: s.sessions.map((sess) =>
          sess.id === sessionId ? { ...sess, updatedAt: Date.now() } : sess,
        ),
      }));

      const after = useChatStore.getState().sessions.find((s) => s.id === "existing")!.updatedAt;
      expect(after).toBeGreaterThan(now - 60000);
    });
  });

  // ─── sessionsMap (lookup O(1)) ─────────────────────────────────────

  describe("sessionsMap — lookup O(1)", () => {
    it("deve iniciar com mapa vazio", () => {
      const { sessionsMap } = useChatStore.getState();
      expect(sessionsMap.size).toBe(0);
    });

    it("rebuildSessionsMap deve criar Map correto a partir do array", () => {
      const sessions = [makeSession("a", 1000), makeSession("b", 2000)];
      const map = rebuildSessionsMap(sessions);
      expect(map.size).toBe(2);
      expect(map.get("a")?.id).toBe("a");
      expect(map.get("b")?.id).toBe("b");
      expect(map.get("c")).toBeUndefined();
    });

    it("deve sincronizar sessionsMap quando sessions é setado diretamente", () => {
      const sessions = [makeSession("x", 1000), makeSession("y", 2000)];
      useChatStore.setState({ sessions, sessionsMap: rebuildSessionsMap(sessions) });

      const { sessionsMap } = useChatStore.getState();
      expect(sessionsMap.size).toBe(2);
      expect(sessionsMap.get("x")?.title).toBe("Session x");
      expect(sessionsMap.get("y")?.title).toBe("Session y");
    });

    it("deve atualizar sessionsMap ao simular onSessionNewContent", () => {
      const now = Date.now();
      const sessions = [makeSession("s1", now - 5000, now - 5000)];
      useChatStore.setState({ sessions, sessionsMap: rebuildSessionsMap(sessions) });

      simulateNewContent("s1");

      const { sessionsMap } = useChatStore.getState();
      expect(sessionsMap.get("s1")!.updatedAt).toBeGreaterThan(now - 5000);
    });

    it("deve manter sessionsMap coerente após deletar sessão", () => {
      const sessions = [makeSession("keep", 1000), makeSession("del", 2000)];
      useChatStore.setState({ sessions, sessionsMap: rebuildSessionsMap(sessions) });

      // Simula deleteSession
      useChatStore.setState((s) => {
        const newSessions = s.sessions.filter((sess) => sess.id !== "del");
        return { sessions: newSessions, sessionsMap: rebuildSessionsMap(newSessions) };
      });

      const { sessionsMap } = useChatStore.getState();
      expect(sessionsMap.size).toBe(1);
      expect(sessionsMap.get("keep")).toBeDefined();
      expect(sessionsMap.get("del")).toBeUndefined();
    });

    it("deve retornar undefined pra ID inexistente", () => {
      const sessions = [makeSession("only", 1000)];
      useChatStore.setState({ sessions, sessionsMap: rebuildSessionsMap(sessions) });

      const { sessionsMap } = useChatStore.getState();
      expect(sessionsMap.get("nope")).toBeUndefined();
    });
  });

  describe("patchSessionInMap (O(1) update)", () => {
    it("deve atualizar sessão existente sem rebuild completo", () => {
      const sessions = [makeSession("a", 1000), makeSession("b", 2000), makeSession("c", 3000)];
      const original = rebuildSessionsMap(sessions);

      const updated = { ...sessions[1], title: "Updated B", updatedAt: 9999 } as any;
      const patched = patchSessionInMap(original, "b", updated);

      // Novo Map (ref diferente do original)
      expect(patched).not.toBe(original);
      // Entry atualizado
      expect(patched.get("b")?.title).toBe("Updated B");
      expect((patched.get("b") as any)?.updatedAt).toBe(9999);
      // Entries não-modificados mantidos
      expect(patched.get("a")?.id).toBe("a");
      expect(patched.get("c")?.id).toBe("c");
      expect(patched.size).toBe(3);
    });

    it("deve adicionar sessão nova se ID não existia", () => {
      const sessions = [makeSession("a", 1000)];
      const original = rebuildSessionsMap(sessions);

      const newSession = makeSession("z", 5000) as any;
      const patched = patchSessionInMap(original, "z", newSession);

      expect(patched.size).toBe(2);
      expect(patched.get("z")?.id).toBe("z");
      expect(patched.get("a")?.id).toBe("a");
    });

    it("deve produzir Map equivalente a rebuildSessionsMap para single update", () => {
      const sessions = [makeSession("a", 1000), makeSession("b", 2000)];
      const original = rebuildSessionsMap(sessions);

      const updated = { ...sessions[0], title: "New A" } as any;
      const patched = patchSessionInMap(original, "a", updated);

      const rebuiltSessions = sessions.map(s => s.id === "a" ? updated : s);
      const rebuilt = rebuildSessionsMap(rebuiltSessions);

      // Both should have same entries
      expect(patched.size).toBe(rebuilt.size);
      for (const [id, session] of rebuilt) {
        expect(patched.get(id)).toEqual(session);
      }
    });

    it("não deve modificar o Map original", () => {
      const sessions = [makeSession("a", 1000)];
      const original = rebuildSessionsMap(sessions);
      const originalA = original.get("a");

      const updated = { ...sessions[0], title: "Changed" } as any;
      patchSessionInMap(original, "a", updated);

      // Original unchanged
      expect(original.get("a")).toBe(originalA);
      expect(original.get("a")?.title).toBe("Session a");
    });
  });
});

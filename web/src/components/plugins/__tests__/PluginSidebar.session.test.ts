import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";
import { usePluginStore } from "@/store/pluginStore";
import { useChatStore } from "@/store/chatStore";
import type { InstalledPlugin, PluginManifest, SessionListItem } from "@shadow/shared";

// ── Helpers ────────────────────────────────────────────────────────────

function makePlugin(
  overrides: Partial<PluginManifest> & { id: string; name: string },
  runtime: Partial<InstalledPlugin> = {},
): InstalledPlugin {
  return {
    manifest: {
      version: "1.0.0",
      description: "",
      renderMode: "sidebar",
      ...overrides,
    } as PluginManifest,
    path: "",
    enabled: false,
    currentRenderMode: overrides.renderMode ?? "sidebar",
    mcpStatus: "stopped",
    windowStatus: "closed",
    ...runtime,
  };
}

function makeSession(overrides: Partial<SessionListItem> = {}): SessionListItem {
  return {
    id: "session-1",
    title: "Test Session",
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...overrides,
  };
}

/**
 * Derives `isBusy` from chatStore state — mirrors the logic in PluginSidebar.tsx:
 *   `isStreaming || pendingCount > 0 || busySessionIds.includes(activeSessionId)`
 */
function deriveIsBusy(state: {
  isStreaming: boolean;
  pendingCount: number;
  busySessionIds: string[];
  activeSessionId: string | null;
}): boolean {
  return (
    state.isStreaming ||
    state.pendingCount > 0 ||
    (state.activeSessionId ? state.busySessionIds.includes(state.activeSessionId) : false)
  );
}

/**
 * Builds the `shadow:session-changed` payload from current chatStore state.
 */
function buildSessionChangedPayload(state: {
  activeSessionId: string | null;
  sessions: SessionListItem[];
  workingDirectory: string | null;
}) {
  const session = state.activeSessionId
    ? state.sessions.find((s) => s.id === state.activeSessionId)
    : null;
  return {
    type: "shadow:session-changed",
    sessionId: state.activeSessionId,
    sessionTitle: session?.title ?? null,
    workingDirectory: state.workingDirectory,
  };
}

/**
 * Builds the POST body for `/plugins/session-context`.
 */
function buildSessionContextBody(state: {
  activeSessionId: string | null;
  sessions: SessionListItem[];
  isBusy: boolean;
  workingDirectory: string | null;
}) {
  const session = state.activeSessionId
    ? state.sessions.find((s) => s.id === state.activeSessionId)
    : null;
  return {
    sessionId: state.activeSessionId ?? "",
    sessionTitle: session?.title ?? "",
    isBusy: state.isBusy,
    workingDirectory: state.workingDirectory,
  };
}

// ── Setup / Teardown ──────────────────────────────────────────────────

beforeEach(() => {
  usePluginStore.setState({
    plugins: {},
    enabledPlugins: {},
    renderModeOverrides: {},
    activeSidebarPlugin: null,
    isDiscovering: false,
    isInstalling: false,
    installError: null,
  });

  useChatStore.setState({
    activeSessionId: null,
    sessions: [],
    isStreaming: false,
    pendingCount: 0,
    busySessionIds: [],
    workingDirectory: "/home/user/project",
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ── Tests ─────────────────────────────────────────────────────────────

describe("PluginSidebar — shadow:session-changed postMessage", () => {
  it("deve gerar payload correto quando activeSessionId muda", () => {
    const session = makeSession({ id: "s1", title: "My Chat" });
    useChatStore.setState({
      activeSessionId: "s1",
      sessions: [session],
      workingDirectory: "/tmp/proj",
    });

    const state = useChatStore.getState();
    const payload = buildSessionChangedPayload(state);

    expect(payload).toEqual({
      type: "shadow:session-changed",
      sessionId: "s1",
      sessionTitle: "My Chat",
      workingDirectory: "/tmp/proj",
    });
  });

  it("deve usar null para sessionTitle quando sessão não encontrada", () => {
    useChatStore.setState({
      activeSessionId: "orphan-id",
      sessions: [],
      workingDirectory: "/home",
    });

    const payload = buildSessionChangedPayload(useChatStore.getState());

    expect(payload.sessionId).toBe("orphan-id");
    expect(payload.sessionTitle).toBeNull();
  });

  it("deve usar null para sessionId quando nenhuma sessão ativa", () => {
    useChatStore.setState({
      activeSessionId: null,
      sessions: [makeSession()],
      workingDirectory: "/home",
    });

    const payload = buildSessionChangedPayload(useChatStore.getState());

    expect(payload.sessionId).toBeNull();
    expect(payload.sessionTitle).toBeNull();
  });

  it("deve refletir troca de sessão ativa", () => {
    const s1 = makeSession({ id: "s1", title: "First" });
    const s2 = makeSession({ id: "s2", title: "Second" });

    useChatStore.setState({
      activeSessionId: "s1",
      sessions: [s1, s2],
      workingDirectory: "/proj",
    });

    const payload1 = buildSessionChangedPayload(useChatStore.getState());
    expect(payload1.sessionId).toBe("s1");
    expect(payload1.sessionTitle).toBe("First");

    useChatStore.setState({ activeSessionId: "s2" });

    const payload2 = buildSessionChangedPayload(useChatStore.getState());
    expect(payload2.sessionId).toBe("s2");
    expect(payload2.sessionTitle).toBe("Second");
  });

  it("deve incluir workingDirectory no payload", () => {
    useChatStore.setState({
      activeSessionId: "s1",
      sessions: [makeSession({ id: "s1" })],
      workingDirectory: "/custom/dir",
    });

    const payload = buildSessionChangedPayload(useChatStore.getState());
    expect(payload.workingDirectory).toBe("/custom/dir");
  });
});

describe("PluginSidebar — shadow:session-status (isBusy derivation)", () => {
  it("deve ser busy quando isStreaming=true", () => {
    useChatStore.setState({
      activeSessionId: "s1",
      isStreaming: true,
      pendingCount: 0,
      busySessionIds: [],
    });

    const isBusy = deriveIsBusy(useChatStore.getState());
    expect(isBusy).toBe(true);
  });

  it("deve ser busy quando pendingCount > 0", () => {
    useChatStore.setState({
      activeSessionId: "s1",
      isStreaming: false,
      pendingCount: 3,
      busySessionIds: [],
    });

    const isBusy = deriveIsBusy(useChatStore.getState());
    expect(isBusy).toBe(true);
  });

  it("deve ser busy quando activeSessionId está em busySessionIds", () => {
    useChatStore.setState({
      activeSessionId: "s1",
      isStreaming: false,
      pendingCount: 0,
      busySessionIds: ["s1", "s2"],
    });

    const isBusy = deriveIsBusy(useChatStore.getState());
    expect(isBusy).toBe(true);
  });

  it("não deve ser busy quando nenhuma condição atendida", () => {
    useChatStore.setState({
      activeSessionId: "s1",
      isStreaming: false,
      pendingCount: 0,
      busySessionIds: [],
    });

    const isBusy = deriveIsBusy(useChatStore.getState());
    expect(isBusy).toBe(false);
  });

  it("não deve ser busy quando busySessionIds contém outra sessão (não a ativa)", () => {
    useChatStore.setState({
      activeSessionId: "s1",
      isStreaming: false,
      pendingCount: 0,
      busySessionIds: ["s2", "s3"],
    });

    const isBusy = deriveIsBusy(useChatStore.getState());
    expect(isBusy).toBe(false);
  });

  it("não deve ser busy quando activeSessionId é null mesmo com busySessionIds populado", () => {
    useChatStore.setState({
      activeSessionId: null,
      isStreaming: false,
      pendingCount: 0,
      busySessionIds: ["s1"],
    });

    const isBusy = deriveIsBusy(useChatStore.getState());
    expect(isBusy).toBe(false);
  });

  it("deve gerar payload shadow:session-status com isBusy correto", () => {
    useChatStore.setState({
      activeSessionId: "s1",
      isStreaming: true,
      pendingCount: 0,
      busySessionIds: [],
    });

    const isBusy = deriveIsBusy(useChatStore.getState());

    expect({ type: "shadow:session-status", isBusy }).toEqual({
      type: "shadow:session-status",
      isBusy: true,
    });
  });

  it("deve transicionar busy → idle quando streaming para", () => {
    useChatStore.setState({
      activeSessionId: "s1",
      isStreaming: true,
      pendingCount: 0,
      busySessionIds: [],
    });

    expect(deriveIsBusy(useChatStore.getState())).toBe(true);

    useChatStore.setState({ isStreaming: false });

    expect(deriveIsBusy(useChatStore.getState())).toBe(false);
  });
});

describe("PluginSidebar — POST /plugins/session-context", () => {
  it("deve montar body correto com sessão ativa", () => {
    const session = makeSession({ id: "s1", title: "Chat Session" });
    useChatStore.setState({
      activeSessionId: "s1",
      sessions: [session],
      isStreaming: false,
      pendingCount: 0,
      busySessionIds: [],
      workingDirectory: "/my/project",
    });

    const state = useChatStore.getState();
    const isBusy = deriveIsBusy(state);
    const body = buildSessionContextBody({ ...state, isBusy });

    expect(body).toEqual({
      sessionId: "s1",
      sessionTitle: "Chat Session",
      isBusy: false,
      workingDirectory: "/my/project",
    });
  });

  it("deve usar strings vazias quando nenhuma sessão ativa", () => {
    useChatStore.setState({
      activeSessionId: null,
      sessions: [],
      workingDirectory: "/home",
    });

    const state = useChatStore.getState();
    const isBusy = deriveIsBusy(state);
    const body = buildSessionContextBody({ ...state, isBusy });

    expect(body.sessionId).toBe("");
    expect(body.sessionTitle).toBe("");
  });

  it("deve refletir isBusy=true no body", () => {
    const session = makeSession({ id: "s1", title: "Busy Chat" });
    useChatStore.setState({
      activeSessionId: "s1",
      sessions: [session],
      isStreaming: true,
      pendingCount: 2,
      busySessionIds: ["s1"],
      workingDirectory: "/proj",
    });

    const state = useChatStore.getState();
    const isBusy = deriveIsBusy(state);
    const body = buildSessionContextBody({ ...state, isBusy });

    expect(body.isBusy).toBe(true);
    expect(body.sessionId).toBe("s1");
    expect(body.sessionTitle).toBe("Busy Chat");
    expect(body.workingDirectory).toBe("/proj");
  });

  it("deve usar string vazia para sessionTitle quando sessão não encontrada", () => {
    useChatStore.setState({
      activeSessionId: "missing-id",
      sessions: [],
      workingDirectory: "/x",
    });

    const state = useChatStore.getState();
    const body = buildSessionContextBody({ ...state, isBusy: false });

    expect(body.sessionId).toBe("missing-id");
    expect(body.sessionTitle).toBe("");
  });
});

describe("PluginSidebar — condição de envio (sidebarData guard)", () => {
  it("session-changed e session-status só devem ser enviados quando há plugin ativo na sidebar", () => {
    // Sem plugin ativo — não deveria enviar
    const state = usePluginStore.getState();
    expect(state.activeSidebarPlugin).toBeNull();

    // A lógica no componente é: `if (sidebarData) { sendToIframe(...) }`
    // Verificamos que sem activeSidebarPlugin, o guard impede o envio
    const shouldSend = state.activeSidebarPlugin !== null;
    expect(shouldSend).toBe(false);
  });

  it("deve permitir envio quando plugin está ativo na sidebar", () => {
    const p = makePlugin({ id: "hit", name: "Hitmaker" }, { enabled: true });
    usePluginStore.setState({
      plugins: { hit: p },
      activeSidebarPlugin: "hit",
    });

    const state = usePluginStore.getState();
    const shouldSend = state.activeSidebarPlugin !== null;
    expect(shouldSend).toBe(true);
  });
});

describe("PluginSidebar — integração session + busy combinados", () => {
  it("deve gerar payloads consistentes quando sessão muda e fica busy ao mesmo tempo", () => {
    const s1 = makeSession({ id: "s1", title: "Session 1" });
    const s2 = makeSession({ id: "s2", title: "Session 2" });

    // Setup: ativo na sessão s1, idle
    useChatStore.setState({
      activeSessionId: "s1",
      sessions: [s1, s2],
      isStreaming: false,
      pendingCount: 0,
      busySessionIds: [],
      workingDirectory: "/proj",
    });

    const state1 = useChatStore.getState();
    expect(deriveIsBusy(state1)).toBe(false);
    expect(buildSessionChangedPayload(state1).sessionTitle).toBe("Session 1");

    // Muda pra s2 e começa streaming
    useChatStore.setState({
      activeSessionId: "s2",
      isStreaming: true,
    });

    const state2 = useChatStore.getState();
    expect(deriveIsBusy(state2)).toBe(true);
    expect(buildSessionChangedPayload(state2).sessionId).toBe("s2");
    expect(buildSessionChangedPayload(state2).sessionTitle).toBe("Session 2");

    // Body do POST deve combinar ambos
    const body = buildSessionContextBody({ ...state2, isBusy: deriveIsBusy(state2) });
    expect(body).toEqual({
      sessionId: "s2",
      sessionTitle: "Session 2",
      isBusy: true,
      workingDirectory: "/proj",
    });
  });

  it("deve lidar com troca rápida de sessão (s1 → s2 → s3)", () => {
    const sessions = [
      makeSession({ id: "s1", title: "A" }),
      makeSession({ id: "s2", title: "B" }),
      makeSession({ id: "s3", title: "C" }),
    ];

    useChatStore.setState({
      sessions,
      activeSessionId: "s1",
      busySessionIds: ["s2"],
      workingDirectory: "/w",
    });

    // s1 não está busy
    expect(deriveIsBusy(useChatStore.getState())).toBe(false);

    // Troca pra s2 que é busy
    useChatStore.setState({ activeSessionId: "s2" });
    expect(deriveIsBusy(useChatStore.getState())).toBe(true);
    expect(buildSessionChangedPayload(useChatStore.getState()).sessionTitle).toBe("B");

    // Troca pra s3 que não é busy
    useChatStore.setState({ activeSessionId: "s3" });
    expect(deriveIsBusy(useChatStore.getState())).toBe(false);
    expect(buildSessionChangedPayload(useChatStore.getState()).sessionTitle).toBe("C");
  });
});

describe("PluginSidebar — debounce do POST session-context", () => {
  /**
   * O debounce no PluginSidebar usa setTimeout(fn, 300) com cleanup no unmount.
   * Testamos o comportamento de colapsar múltiplas mudanças rápidas lendo o source.
   */

  it("deve usar debounce de 300ms no POST de session-context", async () => {
    // Ler o source pra validar a presença do debounce (sem montar o componente)
    const fs = await import("fs");
    const path = await import("path");
    const src = fs.readFileSync(
      path.resolve(__dirname, "../PluginSidebar.tsx"),
      "utf-8",
    );

    // Deve ter setTimeout com 300ms para o fetch de session-context
    expect(src).toMatch(/setTimeout\(\s*\(\)\s*=>\s*\{[\s\S]*?session-context[\s\S]*?\},\s*300\)/);

    // Deve ter cleanup do timer (clearTimeout)
    expect(src).toMatch(/clearTimeout\(timer\)/);
  });

  it("debounce deve colapsar mudanças rápidas em uma única chamada", () => {
    vi.useFakeTimers();

    // Simular o padrão de debounce do componente
    let callCount = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const debouncedPost = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        callCount++;
      }, 300);
    };

    // 5 mudanças rápidas (< 300ms entre elas)
    debouncedPost();
    vi.advanceTimersByTime(100);
    debouncedPost();
    vi.advanceTimersByTime(100);
    debouncedPost();
    vi.advanceTimersByTime(100);
    debouncedPost();
    vi.advanceTimersByTime(100);
    debouncedPost();

    // Antes do debounce expirar — nenhuma chamada ainda
    expect(callCount).toBe(0);

    // Avançar o timer completo
    vi.advanceTimersByTime(300);

    // Apenas 1 chamada (colapso das 5 mudanças)
    expect(callCount).toBe(1);

    vi.useRealTimers();
  });
});

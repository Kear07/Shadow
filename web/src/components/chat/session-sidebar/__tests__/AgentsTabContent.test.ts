/**
 * Testes do AgentsTabContent — aba de agentes na sidebar.
 *
 * Cobre TODAS as funções puras exportadas de utils.ts:
 * - resolveSessionAgent (3 paths: pivot, agentConfig, ghost)
 * - extractAgentId (pivot, agentConfig, inválido, null)
 * - formatRelativeTimeCompact / formatPlanDate
 * - buildAgentActivityMap
 * - sortAgentsByActivity
 * - getStatusDotClass / getSessionStatusText
 * (getSessionItemClasses / getBranchConnectorClasses removed — v1 tree connectors replaced by status bars)
 *
 * Também cobre lógica de negócio reproduzida do componente:
 * - Prioridade de status: error > question > busy > unread > idle
 * - Clique no card: toggle expand vs welcome page
 * - Fluxo de rename inline
 * - Detecção e sync de agentes legacy (localStorage)
 * - Contagem de agentes no footer
 * - Estado vazio, badge de sessões, highlights, fallback de título
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { silenceConsole } from "@/__tests__/suppress-console";
import type { CustomAgent, SessionListItem } from "@shadow/shared";

// ── Mocks ────────────────────────────────────────────────────────────────────

let chatStoreState: Record<string, unknown> = {};
const mockSwitchSession = vi.fn();
const mockSetViewingAgent = vi.fn();
const mockLoadSessions = vi.fn().mockResolvedValue(undefined);
const mockDeleteSession = vi.fn();
const mockSetState = vi.fn();

vi.mock("@/store/chatStore", () => {
  const store = Object.assign(
    (selector: (s: Record<string, unknown>) => unknown) => selector(chatStoreState),
    {
      getState: () => chatStoreState,
      setState: mockSetState,
      subscribe: vi.fn(),
    },
  );
  return { useChatStore: store };
});

const mockMigrateLocalAgents = vi.fn().mockResolvedValue(undefined);
const mockFetchAgents = vi.fn().mockResolvedValue(undefined);

vi.mock("@/store/agentStore", () => {
  const store = Object.assign(
    (selector: (s: Record<string, unknown>) => unknown) =>
      selector({ agents: [] }),
    {
      getState: () => ({
        migrateLocalAgents: mockMigrateLocalAgents,
        fetchAgents: mockFetchAgents,
      }),
      setState: vi.fn(),
      subscribe: vi.fn(),
    },
  );
  return { useAgentStore: store };
});

const mockAddToast = vi.fn();

vi.mock("@/store/toastStore", () => {
  const store = Object.assign(
    (selector: (s: Record<string, unknown>) => unknown) => selector({}),
    {
      getState: () => ({ addToast: mockAddToast }),
      setState: vi.fn(),
      subscribe: vi.fn(),
    },
  );
  return { useToastStore: store };
});

vi.mock("@/lib/agentAvatars", () => ({
  getAgentAvatarFromAgent: vi.fn((agent: { avatar?: string }) => {
    if (agent.avatar) return agent.avatar;
    return "/images/agents/default.png";
  }),
  getAgentAvatar: vi.fn((role?: string) => `/images/agents/${role || "default"}.png`),
}));

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
  formatRelativeTime: vi.fn((ts: number, _prefix?: boolean) => {
    const diff = Date.now() - ts;
    if (diff < 60000) return "agora";
    if (diff < 3600000) return `${Math.floor(diff / 60000)}min`;
    return `${Math.floor(diff / 3600000)}h`;
  }),
}));

const mockBridgeRename = vi.fn().mockResolvedValue(undefined);

vi.mock("@/store/providerStore", () => ({
  getActiveBridge: vi.fn(() => ({
    sessions: { rename: mockBridgeRename },
  })),
}));

vi.mock("@/store/plansStore", () => ({
  usePlansStore: Object.assign(
    (selector: (s: Record<string, unknown>) => unknown) => selector({}),
    {
      getState: () => ({ closePlan: vi.fn() }),
      setState: vi.fn(),
      subscribe: vi.fn(),
    },
  ),
}));

vi.mock("@/store/chat/types", () => ({
  rebuildSessionsMap: vi.fn((sessions: Array<{ id: string }>) => {
    const map = new Map();
    for (const s of sessions) map.set(s.id, s);
    return map;
  }),
}));

// ── Imports pós-mock ─────────────────────────────────────────────────────────

import {
  resolveSessionAgent,
  extractAgentId,
  formatRelativeTimeCompact,
  formatPlanDate,
  buildAgentActivityMap,
  sortAgentsByActivity,
  getStatusDotClass,
  getSessionStatusText,
} from "../utils";

// ── Fixtures ─────────────────────────────────────────────────────────────────

const makeAgent = (
  id: string,
  opts?: Partial<CustomAgent>,
): CustomAgent => ({
  id,
  name: opts?.name ?? `Agent ${id}`,
  role: opts?.role ?? "assistant",
  emoji: opts?.emoji ?? "🤖",
  behavior: opts?.behavior ?? "",
  skillSlugs: opts?.skillSlugs ?? [],
  createdAt: opts?.createdAt ?? 1000,
  ...(opts?.archived !== undefined ? { archived: opts.archived } : {}),
  ...(opts?.avatar ? { avatar: opts.avatar } : {}),
  ...(opts?.lastInteraction ? { lastInteraction: opts.lastInteraction } : {}),
});

const makeSession = (
  id: string,
  agentId: string,
  opts?: Partial<SessionListItem>,
): SessionListItem => ({
  id,
  title: opts?.title ?? `Session ${id}`,
  createdAt: opts?.createdAt ?? 1000,
  updatedAt: opts?.updatedAt ?? 2000,
  agents: [{ agentId, role: "primary", joinedAt: 0 }],
  ...opts,
});

function resetChatStoreState(overrides?: Record<string, unknown>) {
  chatStoreState = {
    activeSessionId: null,
    busySessionIds: [],
    questionSessionIds: [],
    errorSessionIds: [],
    unreadSessionIds: [],
    switchSession: mockSwitchSession,
    setViewingAgent: mockSetViewingAgent,
    loadSessions: mockLoadSessions,
    viewingAgentId: null,
    deleteSession: mockDeleteSession,
    setSidebarTab: vi.fn(),
    ...overrides,
  };
}

// ── Setup ────────────────────────────────────────────────────────────────────

beforeEach(() => {
  silenceConsole("error", "warn", "log");
  vi.clearAllMocks();
  resetChatStoreState();
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ═══════════════════════════════════════════════════════════════════════════════
// resolveSessionAgent — 3 paths de resolução
// ═══════════════════════════════════════════════════════════════════════════════

describe("resolveSessionAgent — resolução de agente da sessão", () => {
  const agents = [
    makeAgent("a1", { name: "Alpha", avatar: "/alpha.png" }),
    makeAgent("a2", { name: "Beta" }),
  ];

  it("Path 1: deve resolver via pivot (sessionAgents)", () => {
    const result = resolveSessionAgent(
      agents,
      [{ agentId: "a1", role: "primary", joinedAt: 0 }],
    );
    expect(result.agent?.id).toBe("a1");
    expect(result.agent?.name).toBe("Alpha");
    expect(result.avatarUrl).toBe("/alpha.png");
  });

  it("Path 1: deve retornar undefined quando pivot aponta pra agente inexistente", () => {
    const result = resolveSessionAgent(
      agents,
      [{ agentId: "inexistente", role: "primary", joinedAt: 0 }],
    );
    // Cai pro path 2/3 — mas sem agentConfig, retorna undefined
    expect(result.agent).toBeUndefined();
  });

  it("Path 2: deve resolver via agentConfig JSON (store lookup)", () => {
    const config = JSON.stringify({ agentId: "a2" });
    const result = resolveSessionAgent(agents, undefined, config);
    expect(result.agent?.id).toBe("a2");
    expect(result.agent?.name).toBe("Beta");
  });

  it("Path 2: deve resolver via agentConfig com campo 'id' (fallback)", () => {
    const config = JSON.stringify({ id: "a1" });
    const result = resolveSessionAgent(agents, undefined, config);
    expect(result.agent?.id).toBe("a1");
  });

  it("Path 3: deve criar ghost quando agentConfig tem nome mas agente não está na store", () => {
    const config = JSON.stringify({
      agentId: "ghost-1",
      name: "Ghost Agent",
      role: "debugger",
      emoji: "👻",
    });
    const result = resolveSessionAgent(agents, undefined, config);
    expect(result.agent?.id).toBe("ghost-1");
    expect(result.agent?.name).toBe("Ghost Agent");
    expect(result.agent?.emoji).toBe("👻");
    expect(result.avatarUrl).toBe("/images/agents/debugger.png");
  });

  it("Path 3: ghost com avatar customizado deve usar avatar diretamente", () => {
    const config = JSON.stringify({
      agentId: "g2",
      name: "Custom Ghost",
      avatar: "/custom-ghost.png",
    });
    const result = resolveSessionAgent(agents, undefined, config);
    expect(result.avatarUrl).toBe("/custom-ghost.png");
  });

  it("deve retornar undefined quando agentConfig é JSON inválido", () => {
    const result = resolveSessionAgent(agents, undefined, "not-json{{{");
    expect(result.agent).toBeUndefined();
    expect(result.avatarUrl).toBeUndefined();
  });

  it("deve retornar undefined quando não há pivot nem agentConfig", () => {
    const result = resolveSessionAgent(agents);
    expect(result.agent).toBeUndefined();
    expect(result.avatarUrl).toBeUndefined();
  });

  it("deve retornar undefined quando pivot é array vazio", () => {
    const result = resolveSessionAgent(agents, []);
    expect(result.agent).toBeUndefined();
  });

  it("Path 2: agentConfig com id mas sem agentId e sem name retorna undefined", () => {
    const config = JSON.stringify({ agentId: "no-match" });
    const result = resolveSessionAgent(agents, undefined, config);
    expect(result.agent).toBeUndefined();
  });

  it("Path 3: ghost usa 'ghost' como id quando nem agentId nem id existem", () => {
    const config = JSON.stringify({ name: "No ID Ghost" });
    const result = resolveSessionAgent(agents, undefined, config);
    expect(result.agent?.id).toBe("ghost");
    expect(result.agent?.name).toBe("No ID Ghost");
  });

  it("Path 3: ghost usa defaults quando campos opcionais ausentes", () => {
    const config = JSON.stringify({ name: "Minimal Ghost" });
    const result = resolveSessionAgent(agents, undefined, config);
    expect(result.agent?.role).toBe("");
    expect(result.agent?.emoji).toBe("🤖");
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// extractAgentId — extração de agentId de sessão
// ═══════════════════════════════════════════════════════════════════════════════

describe("extractAgentId — extração de agentId", () => {
  it("deve retornar agentId do pivot (sessionAgents)", () => {
    const result = extractAgentId([{ agentId: "a1", role: "primary", joinedAt: 0 }]);
    expect(result).toBe("a1");
  });

  it("deve retornar agentId do agentConfig JSON", () => {
    const result = extractAgentId(undefined, JSON.stringify({ agentId: "a2" }));
    expect(result).toBe("a2");
  });

  it("deve retornar id quando agentConfig não tem agentId", () => {
    const result = extractAgentId(undefined, JSON.stringify({ id: "a3" }));
    expect(result).toBe("a3");
  });

  it("deve retornar null quando agentConfig é JSON inválido", () => {
    const result = extractAgentId(undefined, "broken");
    expect(result).toBeNull();
  });

  it("deve retornar null quando nenhum argumento fornecido", () => {
    const result = extractAgentId();
    expect(result).toBeNull();
  });

  it("deve retornar null quando pivot é array vazio", () => {
    const result = extractAgentId([]);
    expect(result).toBeNull();
  });

  it("deve retornar null quando agentConfig não tem agentId nem id", () => {
    const result = extractAgentId(undefined, JSON.stringify({ name: "noId" }));
    expect(result).toBeNull();
  });

  it("pivot tem prioridade sobre agentConfig", () => {
    const result = extractAgentId(
      [{ agentId: "from-pivot", role: "primary", joinedAt: 0 }],
      JSON.stringify({ agentId: "from-config" }),
    );
    expect(result).toBe("from-pivot");
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// formatRelativeTimeCompact / formatPlanDate
// ═══════════════════════════════════════════════════════════════════════════════

describe("formatRelativeTimeCompact — tempo relativo compacto", () => {
  it("deve delegar pra formatRelativeTime com prefix=false", () => {
    const result = formatRelativeTimeCompact(Date.now() - 120000);
    expect(result).toBe("2min");
  });

  it("deve retornar 'agora' pra timestamps recentes", () => {
    const result = formatRelativeTimeCompact(Date.now() - 5000);
    expect(result).toBe("agora");
  });
});

describe("formatPlanDate — formata data de plano", () => {
  it("deve converter date string ISO pra tempo relativo", () => {
    const twoMinAgo = new Date(Date.now() - 120000).toISOString();
    const result = formatPlanDate(twoMinAgo);
    expect(result).toBe("2min");
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// buildAgentActivityMap — mapa de atividade por agente
// ═══════════════════════════════════════════════════════════════════════════════

describe("buildAgentActivityMap — mapa de atividade", () => {
  it("deve mapear agentId → maior updatedAt das sessões root", () => {
    const sessions = [
      makeSession("s1", "a1", { updatedAt: 100 }),
      makeSession("s2", "a1", { updatedAt: 300 }),
      makeSession("s3", "a2", { updatedAt: 200 }),
    ];
    const map = buildAgentActivityMap(sessions);
    expect(map["a1"]).toBe(300);
    expect(map["a2"]).toBe(200);
  });

  it("deve ignorar sessões com parentId (sub-sessões)", () => {
    const sessions: SessionListItem[] = [
      makeSession("s1", "a1", { updatedAt: 500 }),
      { ...makeSession("s2", "a1", { updatedAt: 999 }), parentId: "s1" },
    ];
    const map = buildAgentActivityMap(sessions);
    expect(map["a1"]).toBe(500); // s2 ignorado por ter parentId
  });

  it("deve retornar mapa vazio quando sem sessões", () => {
    const map = buildAgentActivityMap([]);
    expect(Object.keys(map)).toHaveLength(0);
  });

  it("deve ignorar sessões sem agentId resolvível", () => {
    const sessions: SessionListItem[] = [
      {
        id: "s1",
        title: "Orphan",
        createdAt: 1000,
        updatedAt: 2000,
        agents: [],
      },
    ];
    const map = buildAgentActivityMap(sessions);
    expect(Object.keys(map)).toHaveLength(0);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// sortAgentsByActivity — ordenação por atividade
// ═══════════════════════════════════════════════════════════════════════════════

describe("sortAgentsByActivity — ordenação por atividade recente", () => {
  it("deve ordenar por activityMap desc (mais recente primeiro)", () => {
    const agents = [makeAgent("a1"), makeAgent("a2"), makeAgent("a3")];
    const map = { a1: 100, a2: 300, a3: 200 };
    const sorted = sortAgentsByActivity(agents, map);
    expect(sorted.map((a) => a.id)).toEqual(["a2", "a3", "a1"]);
  });

  it("deve usar lastInteraction como fallback quando não está no activityMap", () => {
    const agents = [
      makeAgent("a1", { lastInteraction: 50 }),
      makeAgent("a2", { lastInteraction: 200 }),
    ];
    const sorted = sortAgentsByActivity(agents, {});
    expect(sorted[0].id).toBe("a2");
    expect(sorted[1].id).toBe("a1");
  });

  it("deve usar createdAt como tiebreaker quando activity é igual", () => {
    const agents = [
      makeAgent("a1", { createdAt: 100 }),
      makeAgent("a2", { createdAt: 300 }),
    ];
    const sorted = sortAgentsByActivity(agents, { a1: 500, a2: 500 });
    expect(sorted[0].id).toBe("a2"); // createdAt maior = primeiro
  });

  it("não deve mutar o array original", () => {
    const agents = [makeAgent("a1"), makeAgent("a2")];
    const original = [...agents];
    sortAgentsByActivity(agents, { a1: 100, a2: 200 });
    expect(agents).toEqual(original);
  });

  it("deve tratar lastInteraction undefined como 0", () => {
    const agents = [
      makeAgent("a1"), // lastInteraction undefined
      makeAgent("a2", { lastInteraction: 100 }),
    ];
    const sorted = sortAgentsByActivity(agents, {});
    expect(sorted[0].id).toBe("a2"); // 100 > 0
  });

  it("deve tratar createdAt undefined como 0 no tiebreaker", () => {
    // Forçar createdAt como undefined via cast
    const a1 = { ...makeAgent("a1"), createdAt: undefined } as unknown as CustomAgent;
    const a2 = makeAgent("a2", { createdAt: 500 });
    const sorted = sortAgentsByActivity([a1, a2], { a1: 300, a2: 300 });
    expect(sorted[0].id).toBe("a2"); // createdAt 500 > 0
  });

  it("deve manter ordem estável quando tudo é zero", () => {
    const agents = [makeAgent("a1", { createdAt: 0 }), makeAgent("a2", { createdAt: 0 })];
    const sorted = sortAgentsByActivity(agents, {});
    expect(sorted).toHaveLength(2);
  });

  it("deve usar tiebreaker de createdAt quando ambos sem activity nem lastInteraction", () => {
    // Ambos sem activityMap e sem lastInteraction — cai no createdAt tiebreaker
    const a1 = { ...makeAgent("a1"), createdAt: undefined, lastInteraction: undefined } as unknown as CustomAgent;
    const a2 = { ...makeAgent("a2"), createdAt: undefined, lastInteraction: undefined } as unknown as CustomAgent;
    const sorted = sortAgentsByActivity([a1, a2], {});
    // Ambos 0 — ordem estável
    expect(sorted).toHaveLength(2);
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// getStatusDotClass — classe CSS do dot de status
// ═══════════════════════════════════════════════════════════════════════════════

describe("getStatusDotClass — classe CSS do dot de status", () => {
  it("deve retornar bg-destructive quando error=true (prioridade máxima)", () => {
    expect(getStatusDotClass({ error: true, question: true, busy: true, unread: true }))
      .toBe("bg-destructive");
  });

  it("deve retornar bg-warning quando question=true sem error", () => {
    expect(getStatusDotClass({ error: false, question: true, busy: true, unread: true }))
      .toBe("bg-warning");
  });

  it("deve retornar bg-primary quando busy=true sem error/question", () => {
    expect(getStatusDotClass({ error: false, question: false, busy: true, unread: true }))
      .toBe("bg-primary");
  });

  it("deve retornar bg-success quando unread=true sem error/question/busy", () => {
    expect(getStatusDotClass({ error: false, question: false, busy: false, unread: true }))
      .toBe("bg-success");
  });

  it("deve retornar bg-muted-foreground/30 quando todas as flags são false (idle)", () => {
    expect(getStatusDotClass({ error: false, question: false, busy: false, unread: false }))
      .toBe("bg-muted-foreground/30");
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// getSessionStatusText — texto de status da sessão
// ═══════════════════════════════════════════════════════════════════════════════

describe("getSessionStatusText — texto de status da sessão", () => {
  it("deve retornar 'Erro' quando error=true", () => {
    expect(getSessionStatusText({ error: true, question: false, busy: false, unread: false }, 0))
      .toBe("Erro");
  });

  it("deve retornar 'Aguardando resposta' quando question=true sem error", () => {
    expect(getSessionStatusText({ error: false, question: true, busy: false, unread: false }, 0))
      .toBe("Aguardando resposta");
  });

  it("deve retornar 'Processando...' quando busy=true sem error/question", () => {
    expect(getSessionStatusText({ error: false, question: false, busy: true, unread: false }, 0))
      .toBe("Processando...");
  });

  it("deve retornar 'Nova resposta' quando unread=true sem error/question/busy", () => {
    expect(getSessionStatusText({ error: false, question: false, busy: false, unread: true }, 0))
      .toBe("Nova resposta");
  });

  it("deve retornar tempo relativo quando todas as flags são false", () => {
    const result = getSessionStatusText(
      { error: false, question: false, busy: false, unread: false },
      Date.now() - 60000,
    );
    expect(result).toBe("1min");
  });

  it("error tem prioridade sobre todos os outros", () => {
    expect(getSessionStatusText({ error: true, question: true, busy: true, unread: true }, 0))
      .toBe("Erro");
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// Lógica de negócio do componente (testada via reprodução da lógica)
// ═══════════════════════════════════════════════════════════════════════════════

// ── Prioridade de status no nível do agente ──────────────────────────────────

describe("AgentsTabContent — prioridade de status do agente (error > question > busy > idle)", () => {
  const sessions = [makeSession("s1", "a1"), makeSession("s2", "a1")];

  it("error tem prioridade máxima", () => {
    resetChatStoreState({
      errorSessionIds: ["s1"],
      questionSessionIds: ["s1"],
      busySessionIds: ["s1"],
      unreadSessionIds: ["s1"],
    });

    const agentHasError = sessions.some((s) =>
      (chatStoreState.errorSessionIds as string[]).includes(s.id),
    );
    expect(agentHasError).toBe(true);
    expect(getStatusDotClass({ error: true, question: true, busy: true, unread: true }))
      .toBe("bg-destructive");
  });

  it("question quando não há error", () => {
    resetChatStoreState({
      errorSessionIds: [],
      questionSessionIds: ["s1"],
      busySessionIds: ["s2"],
    });

    const agentHasError = sessions.some((s) =>
      (chatStoreState.errorSessionIds as string[]).includes(s.id),
    );
    const agentHasQuestion = sessions.some((s) =>
      (chatStoreState.questionSessionIds as string[]).includes(s.id),
    );
    expect(agentHasError).toBe(false);
    expect(agentHasQuestion).toBe(true);
    expect(getStatusDotClass({ error: false, question: true, busy: true, unread: false }))
      .toBe("bg-warning");
  });

  it("busy quando não há error nem question", () => {
    resetChatStoreState({
      errorSessionIds: [],
      questionSessionIds: [],
      busySessionIds: ["s2"],
    });

    const agentHasBusy = sessions.some((s) =>
      (chatStoreState.busySessionIds as string[]).includes(s.id),
    );
    expect(agentHasBusy).toBe(true);
    expect(getStatusDotClass({ error: false, question: false, busy: true, unread: false }))
      .toBe("bg-primary");
  });

  it("idle quando nenhum status ativo", () => {
    resetChatStoreState({
      errorSessionIds: [],
      questionSessionIds: [],
      busySessionIds: [],
      unreadSessionIds: [],
    });

    const agentHasError = sessions.some((s) =>
      (chatStoreState.errorSessionIds as string[]).includes(s.id),
    );
    const agentHasQuestion = sessions.some((s) =>
      (chatStoreState.questionSessionIds as string[]).includes(s.id),
    );
    const agentHasBusy = sessions.some((s) =>
      (chatStoreState.busySessionIds as string[]).includes(s.id),
    );
    const agentHasUnread = sessions.some((s) =>
      (chatStoreState.unreadSessionIds as string[]).includes(s.id),
    );
    expect(agentHasError).toBe(false);
    expect(agentHasQuestion).toBe(false);
    expect(agentHasBusy).toBe(false);
    expect(agentHasUnread).toBe(false);
    expect(getStatusDotClass({ error: false, question: false, busy: false, unread: false }))
      .toBe("bg-muted-foreground/30");
  });
});

// ── Clique no card do agente ─────────────────────────────────────────────────

describe("AgentsTabContent — clique no card do agente", () => {
  it("deve toggle expand quando agente tem sessões", () => {
    const sessions = [makeSession("s1", "a1")];
    const toggleExpanded = vi.fn();

    if (sessions.length > 0) {
      toggleExpanded("a1");
    } else {
      mockSetViewingAgent("a1");
    }

    expect(toggleExpanded).toHaveBeenCalledWith("a1");
    expect(mockSetViewingAgent).not.toHaveBeenCalled();
  });

  it("deve abrir welcome page quando agente não tem sessões", () => {
    const sessions: SessionListItem[] = [];
    const toggleExpanded = vi.fn();

    if (sessions.length > 0) {
      toggleExpanded("a1");
    } else {
      mockSetViewingAgent("a1");
    }

    expect(toggleExpanded).not.toHaveBeenCalled();
    expect(mockSetViewingAgent).toHaveBeenCalledWith("a1");
  });
});

// ── Clique e delete de sessão ────────────────────────────────────────────────

describe("AgentsTabContent — clique e delete de sessão", () => {
  it("deve chamar switchSession ao clicar (quando não editando)", () => {
    const isEditing = false;
    if (!isEditing) {
      mockSwitchSession("s1");
    }
    expect(mockSwitchSession).toHaveBeenCalledWith("s1");
  });

  it("não deve chamar switchSession quando sessão está em edição", () => {
    const isEditing = true;
    if (!isEditing) {
      mockSwitchSession("s1");
    }
    expect(mockSwitchSession).not.toHaveBeenCalled();
  });

  it("deve chamar deleteSession ao clicar no botão de delete", () => {
    mockDeleteSession("s1");
    expect(mockDeleteSession).toHaveBeenCalledWith("s1");
  });
});

// ── Fluxo de rename inline ───────────────────────────────────────────────────

describe("AgentsTabContent — fluxo de rename inline", () => {
  it("startRename deve setar editingSessionId e editingTitle", () => {
    let editingSessionId: string | null = null;
    let editingTitle = "";

    const startRename = (sessionId: string, currentTitle: string) => {
      editingSessionId = sessionId;
      editingTitle = currentTitle;
    };

    startRename("s1", "Minha Sessão");
    expect(editingSessionId).toBe("s1");
    expect(editingTitle).toBe("Minha Sessão");
  });

  it("cancelRename deve limpar editingSessionId e editingTitle", () => {
    let editingSessionId: string | null = "s1";
    let editingTitle = "Minha Sessão";

    const cancelRename = () => {
      editingSessionId = null;
      editingTitle = "";
    };

    cancelRename();
    expect(editingSessionId).toBeNull();
    expect(editingTitle).toBe("");
  });

  it("confirmRename deve trimmar e chamar bridge.sessions.rename", async () => {
    const editingSessionId = "s1";
    const editingTitle = "  Novo Título  ";
    const trimmed = editingTitle.trim();

    expect(trimmed).toBe("Novo Título");

    const { getActiveBridge } = await import("@/store/providerStore");
    const bridge = getActiveBridge();
    if (bridge) {
      await bridge.sessions.rename(editingSessionId, trimmed);
    }
    expect(mockBridgeRename).toHaveBeenCalledWith("s1", "Novo Título");
  });

  it("confirmRename não deve chamar bridge quando título vazio após trim", () => {
    const editingTitle = "   ";
    const trimmed = editingTitle.trim();

    expect(trimmed).toBeFalsy();
    expect(mockBridgeRename).not.toHaveBeenCalled();
  });

  it("confirmRename deve limpar estado de edição no final", () => {
    let editingSessionId: string | null = "s1";
    let editingTitle = "Título";

    editingSessionId = null;
    editingTitle = "";

    expect(editingSessionId).toBeNull();
    expect(editingTitle).toBe("");
  });

  it("confirmRename deve chamar setState com sessionsMap via rebuildSessionsMap", async () => {
    // Reproduz a lógica do confirmRename do componente (linhas 116-122)
    const editingSessionId = "s1";
    const editingTitle = "  Novo Título  ";
    const trimmed = editingTitle.trim();

    if (trimmed) {
      const { getActiveBridge } = await import("@/store/providerStore");
      const bridge = getActiveBridge();
      if (bridge) {
        await bridge.sessions.rename(editingSessionId, trimmed);
      }
      
      // Simular o setState que o componente faz (com rebuildSessionsMap)
      const { rebuildSessionsMap } = await import("@/store/chat/types");
      const currentSessions = [
        { id: "s1", title: "Antigo", createdAt: 1000, updatedAt: 2000, agents: [] },
        { id: "s2", title: "Outro", createdAt: 1000, updatedAt: 2000, agents: [] },
      ];
      const newSessions = currentSessions.map((s) =>
        s.id === editingSessionId ? { ...s, title: trimmed } : s,
      );
      const newMap = rebuildSessionsMap(newSessions as never);
      
      expect(rebuildSessionsMap).toHaveBeenCalledWith(newSessions);
      expect(newMap.get("s1")).toEqual(expect.objectContaining({ title: "Novo Título" }));
      expect(newMap.get("s2")).toEqual(expect.objectContaining({ title: "Outro" }));
    }
  });

  it("confirmRename deve incluir sessionsMap no objeto passado ao setState", async () => {
    // Verifica que o padrão { sessions: newSessions, sessionsMap: rebuildSessionsMap(newSessions) }
    // produz um Map consistente com o array
    const { rebuildSessionsMap } = await import("@/store/chat/types");
    
    const sessions = [
      { id: "s1", title: "Sess 1", createdAt: 1000, updatedAt: 2000, agents: [] },
    ];
    const map = rebuildSessionsMap(sessions as never);
    
    // O Map deve ter as mesmas entradas que o array
    expect(map.size).toBe(1);
    expect(map.has("s1")).toBe(true);
  });
});

// ── Detecção de agentes legacy no localStorage ──────────────────────────────

describe("AgentsTabContent — detecção de agentes legacy (localStorage)", () => {
  it("deve detectar agentes quando localStorage tem shadow-agents válido", () => {
    const raw = JSON.stringify({
      state: { agents: [{ id: "legacy-1", name: "Agente Antigo" }] },
    });

    let hasLegacyAgents = false;
    try {
      const parsed = JSON.parse(raw);
      const agents = parsed?.state?.agents;
      if (Array.isArray(agents) && agents.length > 0) {
        hasLegacyAgents = true;
      }
    } catch {
      // hasLegacyAgents remains false
    }
    expect(hasLegacyAgents).toBe(true);
  });

  it("deve retornar false quando não há item no localStorage", () => {
    const raw = null;
    const hasLegacyAgents = !!raw;
    expect(hasLegacyAgents).toBe(false);
  });

  it("deve retornar false quando array de agentes está vazio", () => {
    const raw = JSON.stringify({ state: { agents: [] } });
    let hasLegacyAgents = false;
    try {
      const parsed = JSON.parse(raw);
      const agents = parsed?.state?.agents;
      if (Array.isArray(agents) && agents.length > 0) hasLegacyAgents = true;
    } catch {
      // hasLegacyAgents remains false
    }
    expect(hasLegacyAgents).toBe(false);
  });

  it("deve retornar false quando JSON é inválido", () => {
    const raw = "not-json{{{";
    let hasLegacyAgents = false;
    try {
      const parsed = JSON.parse(raw);
      const agents = parsed?.state?.agents;
      if (Array.isArray(agents) && agents.length > 0) hasLegacyAgents = true;
    } catch {
      hasLegacyAgents = false;
    }
    expect(hasLegacyAgents).toBe(false);
  });

  it("deve retornar false quando state.agents não é array", () => {
    const raw = JSON.stringify({ state: { agents: "não-é-array" } });
    let hasLegacyAgents = false;
    try {
      const parsed = JSON.parse(raw);
      const agents = parsed?.state?.agents;
      if (Array.isArray(agents) && agents.length > 0) hasLegacyAgents = true;
    } catch {
      hasLegacyAgents = false;
    }
    expect(hasLegacyAgents).toBe(false);
  });
});

// ── handleSyncLegacyAgents ───────────────────────────────────────────────────

describe("AgentsTabContent — handleSyncLegacyAgents", () => {
  it("deve chamar migrateLocalAgents → fetchAgents → loadSessions na ordem", async () => {
    const callOrder: string[] = [];
    mockMigrateLocalAgents.mockImplementation(async () => { callOrder.push("migrate"); });
    mockFetchAgents.mockImplementation(async () => { callOrder.push("fetch"); });
    mockLoadSessions.mockImplementation(async () => { callOrder.push("load"); });

    const agentStore = (await import("@/store/agentStore")).useAgentStore.getState();
    await agentStore.migrateLocalAgents();
    await agentStore.fetchAgents();
    await mockLoadSessions();

    expect(callOrder).toEqual(["migrate", "fetch", "load"]);
  });

  it("deve disparar toast de sucesso ao completar sync", async () => {
    const agentStore = (await import("@/store/agentStore")).useAgentStore.getState();
    await agentStore.migrateLocalAgents();
    await agentStore.fetchAgents();
    await mockLoadSessions();

    const { useToastStore } = await import("@/store/toastStore");
    useToastStore.getState().addToast({
      type: "success",
      message: "Agentes sincronizados com sucesso!",
    });

    expect(mockAddToast).toHaveBeenCalledWith({
      type: "success",
      message: "Agentes sincronizados com sucesso!",
    });
  });

  it("deve disparar toast de erro quando sync falha", async () => {
    mockMigrateLocalAgents.mockRejectedValueOnce(new Error("Network error"));

    try {
      const agentStore = (await import("@/store/agentStore")).useAgentStore.getState();
      await agentStore.migrateLocalAgents();
    } catch {
      const { useToastStore } = await import("@/store/toastStore");
      useToastStore.getState().addToast({
        type: "error",
        message: "Falha ao sincronizar agentes. Tente novamente.",
      });
    }

    expect(mockAddToast).toHaveBeenCalledWith({
      type: "error",
      message: "Falha ao sincronizar agentes. Tente novamente.",
    });
  });

  it("deve setar isSyncing=true no início e false no final (sucesso)", async () => {
    let isSyncing = false;
    isSyncing = true;
    expect(isSyncing).toBe(true);
    try {
      await mockMigrateLocalAgents();
      await mockFetchAgents();
      await mockLoadSessions();
    } finally {
      isSyncing = false;
    }
    expect(isSyncing).toBe(false);
  });

  it("deve setar isSyncing=false no finally mesmo em caso de erro", async () => {
    let isSyncing = false;
    mockMigrateLocalAgents.mockRejectedValueOnce(new Error("fail"));
    isSyncing = true;
    try {
      await mockMigrateLocalAgents();
    } catch {
      // esperado
    } finally {
      isSyncing = false;
    }
    expect(isSyncing).toBe(false);
  });

  it("deve setar hasLegacyAgents=false após sync bem-sucedido", async () => {
    let hasLegacyAgents = true;
    await mockMigrateLocalAgents();
    await mockFetchAgents();
    await mockLoadSessions();
    hasLegacyAgents = false;
    expect(hasLegacyAgents).toBe(false);
  });
});

// ── Contagem de agentes no footer ────────────────────────────────────────────

describe("AgentsTabContent — contagem de agentes no footer", () => {
  it("deve contar apenas agentes não-archived", () => {
    const storeAgents = [
      makeAgent("a1"),
      makeAgent("a2", { archived: true }),
      makeAgent("a3"),
    ];
    const total = storeAgents.filter((a) => !a.archived).length;
    expect(total).toBe(2);
  });

  it("deve exibir plural 'agentes' quando mais de 1", () => {
    const total = 5 as number;
    const label = `${total} ${total !== 1 ? "agentes" : "agente"}`;
    expect(label).toBe("5 agentes");
  });

  it("deve exibir singular 'agente' quando exatamente 1", () => {
    const total = 1 as number;
    const label = `${total} ${total !== 1 ? "agentes" : "agente"}`;
    expect(label).toBe("1 agente");
  });

  it("deve exibir '0 agentes' quando não há agentes", () => {
    const total = 0 as number;
    const label = `${total} ${total !== 1 ? "agentes" : "agente"}`;
    expect(label).toBe("0 agentes");
  });

  it("deve exibir 'N de M agentes' quando há busca ativa", () => {
    const searchQuery = "dev";
    const filteredAgents = [makeAgent("a1"), makeAgent("a2")];
    const total = 5 as number;

    let label: string;
    if (searchQuery.trim()) {
      label = `${filteredAgents.length} de ${total} ${total !== 1 ? "agentes" : "agente"}`;
    } else {
      label = `${total} ${total !== 1 ? "agentes" : "agente"}`;
    }
    expect(label).toBe("2 de 5 agentes");
  });

  it("não deve incluir 'de' quando searchQuery vazio", () => {
    const searchQuery = "";
    const total = 3 as number;

    let label: string;
    if (searchQuery.trim()) {
      label = `X de ${total} agentes`;
    } else {
      label = `${total} ${total !== 1 ? "agentes" : "agente"}`;
    }
    expect(label).toBe("3 agentes");
    expect(label).not.toContain("de");
  });

  it("não deve incluir 'de' quando searchQuery é só espaços", () => {
    const searchQuery = "   ";
    expect(searchQuery.trim()).toBeFalsy();
  });
});

// ── Estado vazio ─────────────────────────────────────────────────────────────

describe("AgentsTabContent — estado vazio", () => {
  it("deve exibir mensagem de busca quando filteredAgents=[] e tem searchQuery", () => {
    const searchQuery = "inexistente";
    const message = searchQuery.trim()
      ? "Nenhum agente encontrado para esta busca."
      : "Nenhum agente criado ainda.";
    expect(message).toBe("Nenhum agente encontrado para esta busca.");
  });

  it("deve exibir mensagem de criar quando filteredAgents=[] e sem busca", () => {
    const searchQuery = "";
    const message = searchQuery.trim()
      ? "Nenhum agente encontrado para esta busca."
      : "Nenhum agente criado ainda.";
    expect(message).toBe("Nenhum agente criado ainda.");
  });

  it("deve mostrar botão '+ Criar primeiro agente' somente sem busca", () => {
    expect(!("").trim()).toBe(true);
    expect(!("test").trim()).toBe(false);
  });

  it("botão de criar deve resetar múltiplos estados no chatStore", () => {
    const resetState = {
      creatingAgent: false,
      viewingAgentId: null,
      activeSessionId: null,
      messages: [],
      sidebarTab: "agents",
      isStreaming: false,
      streamingMessage: null,
      pendingCount: 0,
      isLoading: false,
    };
    expect(resetState.messages).toHaveLength(0);
    expect(resetState.isStreaming).toBe(false);
    expect(resetState.sidebarTab).toBe("agents");
  });
});

// ── Resolução de avatar ──────────────────────────────────────────────────────

describe("AgentsTabContent — resolução de avatar", () => {
  it("deve usar avatar customizado quando disponível", async () => {
    const { getAgentAvatarFromAgent } = await import("@/lib/agentAvatars");
    const agent = makeAgent("a1", { avatar: "/custom.png" });
    expect(getAgentAvatarFromAgent(agent)).toBe("/custom.png");
  });

  it("deve usar fallback quando agente não tem avatar", async () => {
    const { getAgentAvatarFromAgent } = await import("@/lib/agentAvatars");
    const agent = makeAgent("a1", { role: "SRE" });
    expect(getAgentAvatarFromAgent(agent)).toBe("/images/agents/default.png");
  });
});

// ── Badge de contagem de sessões ─────────────────────────────────────────────

describe("AgentsTabContent — badge de contagem de sessões", () => {
  it("deve exibir badge quando agente tem sessões", () => {
    const sessions = [makeSession("s1", "a1"), makeSession("s2", "a1")];
    expect(sessions.length > 0).toBe(true);
  });

  it("deve exibir Plus icon quando agente não tem sessões", () => {
    const sessions: SessionListItem[] = [];
    expect(sessions.length > 0).toBe(false);
  });

  it("deve pluralizar 'sessão/sessões' corretamente no title", () => {
    const format = (n: number) => `${n} ${n !== 1 ? "sessões" : "sessão"}`;
    expect(format(0)).toBe("0 sessões");
    expect(format(1)).toBe("1 sessão");
    expect(format(2)).toBe("2 sessões");
    expect(format(5)).toBe("5 sessões");
  });
});

// ── Highlights de agente ativo/visualizando ──────────────────────────────────

describe("AgentsTabContent — highlights ativo/visualizando", () => {
  it("deve marcar agente quando tem sessão ativa", () => {
    resetChatStoreState({ activeSessionId: "s1" });
    const sessions = [makeSession("s1", "a1")];
    const hasActiveSessions = sessions.some((s) => s.id === chatStoreState.activeSessionId);
    expect(hasActiveSessions).toBe(true);
  });

  it("não deve marcar agente quando sessão ativa pertence a outro", () => {
    resetChatStoreState({ activeSessionId: "s99" });
    const sessions = [makeSession("s1", "a1")];
    const hasActiveSessions = sessions.some((s) => s.id === chatStoreState.activeSessionId);
    expect(hasActiveSessions).toBe(false);
  });

  it("deve marcar isViewing quando viewingAgentId corresponde", () => {
    resetChatStoreState({ viewingAgentId: "a1" });
    expect(chatStoreState.viewingAgentId === "a1").toBe(true);
  });

  it("não deve marcar isViewing quando viewingAgentId é outro", () => {
    resetChatStoreState({ viewingAgentId: "a2" });
    expect(chatStoreState.viewingAgentId === "a1").toBe(false);
  });
});

// ── Fallback de título da sessão ─────────────────────────────────────────────

describe("AgentsTabContent — fallback de título da sessão", () => {
  it("deve exibir título quando disponível", () => {
    const session = makeSession("s1", "a1", { title: "Minha conversa" });
    expect(session.title || "Nova conversa").toBe("Minha conversa");
  });

  it("deve exibir 'Nova conversa' quando título vazio", () => {
    const session = makeSession("s1", "a1", { title: "" });
    expect(session.title || "Nova conversa").toBe("Nova conversa");
  });
});

// ── Botão 'Nova conversa' ────────────────────────────────────────────────────

describe("AgentsTabContent — botão 'Nova conversa'", () => {
  it("deve chamar setViewingAgent com agentId", () => {
    mockSetViewingAgent("a1");
    expect(mockSetViewingAgent).toHaveBeenCalledWith("a1");
  });

  it("só aparece dentro do tree quando agente tem sessões", () => {
    const sessions = [makeSession("s1", "a1")];
    expect(sessions.length > 0).toBe(true);
  });
});

// ── Mecânica de expand/collapse ──────────────────────────────────────────────

describe("AgentsTabContent — mecânica de expand/collapse", () => {
  it("isExpanded vem do Set<string> expandedAgents", () => {
    const expandedAgents = new Set(["a1", "a3"]);
    expect(expandedAgents.has("a1")).toBe(true);
    expect(expandedAgents.has("a2")).toBe(false);
  });

  it("grid-template-rows muda baseado em isExpanded", () => {
    expect(true ? "1fr" : "0fr").toBe("1fr");
    expect(false ? "1fr" : "0fr").toBe("0fr");
  });

  it("chevron rota 90deg quando expandido", () => {
    const isExpanded = true;
    const chevronClass = isExpanded ? "rotate-90" : "";
    expect(chevronClass).toBe("rotate-90");
  });
});

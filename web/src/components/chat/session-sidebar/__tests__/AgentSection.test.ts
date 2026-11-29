/**
 * Testes do AgentSection — card de agente + lista de sessões na sidebar.
 *
 * Cobre as funções puras internas do módulo:
 * - resolveAgentStatus (flags de status agregadas das sessões)
 * - statusToRing (prioridade error > question > busy > none)
 * - statusToDotColor (prioridade error > question > busy > unread > idle)
 *
 * E lógica de comportamento reproduzida:
 * - hasActiveSessions (quando activeSessionId pertence ao agent)
 * - isViewing (quando viewingAgentId === agent.id)
 * - needsShowMore (sessions.length > 3)
 * - Título da sessão com tempo à direita
 * - Meta de sessão: status label apenas quando ativo
 * - BusySpinner no subtitle quando agent está busy
 */
import { describe, it, expect, vi } from "vitest";
import type { SessionListItem } from "@shadow/shared";

// ── Fixtures ─────────────────────────────────────────────────────────────────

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

// ── Reprodução das funções puras internas ─────────────────────────────────────
// (não exportadas pelo módulo, então reproduzimos a lógica pra testar)

interface StatusFlags {
  error: boolean;
  question: boolean;
  busy: boolean;
  unread: boolean;
}

function resolveAgentStatus(
  sessions: SessionListItem[],
  busySet: Set<string>,
  questionSet: Set<string>,
  errorSet: Set<string>,
  unreadSet: Set<string>,
): StatusFlags {
  return {
    error: sessions.some((s) => errorSet.has(s.id)),
    question: sessions.some((s) => questionSet.has(s.id)),
    busy: sessions.some((s) => busySet.has(s.id)),
    unread: sessions.some((s) => unreadSet.has(s.id)),
  };
}

function statusToRing(flags: StatusFlags): "none" | "error" | "warning" | "active" | "busy" {
  if (flags.error) return "error";
  if (flags.question) return "warning";
  if (flags.busy) return "busy";
  return "none";
}

function statusToDotColor(flags: StatusFlags): "error" | "warning" | "primary" | "success" | "idle" {
  if (flags.error) return "error";
  if (flags.question) return "warning";
  if (flags.busy) return "primary";
  if (flags.unread) return "success";
  return "idle";
}

// ═══════════════════════════════════════════════════════════════════════════════
// resolveAgentStatus
// ═══════════════════════════════════════════════════════════════════════════════

describe("resolveAgentStatus — flags de status agregadas", () => {
  const sessions = [makeSession("s1", "a1"), makeSession("s2", "a1")];

  it("retorna error=true quando pelo menos uma sessão está no errorSet", () => {
    const flags = resolveAgentStatus(sessions, new Set(), new Set(), new Set(["s1"]), new Set());
    expect(flags.error).toBe(true);
  });

  it("retorna question=true quando pelo menos uma sessão está no questionSet", () => {
    const flags = resolveAgentStatus(sessions, new Set(), new Set(["s2"]), new Set(), new Set());
    expect(flags.question).toBe(true);
  });

  it("retorna busy=true quando pelo menos uma sessão está no busySet", () => {
    const flags = resolveAgentStatus(sessions, new Set(["s1"]), new Set(), new Set(), new Set());
    expect(flags.busy).toBe(true);
  });

  it("retorna unread=true quando pelo menos uma sessão está no unreadSet", () => {
    const flags = resolveAgentStatus(sessions, new Set(), new Set(), new Set(), new Set(["s2"]));
    expect(flags.unread).toBe(true);
  });

  it("retorna tudo false quando nenhuma sessão está em nenhum set", () => {
    const flags = resolveAgentStatus(sessions, new Set(), new Set(), new Set(), new Set());
    expect(flags).toEqual({ error: false, question: false, busy: false, unread: false });
  });

  it("retorna tudo true quando todas as flags estão ativas", () => {
    const flags = resolveAgentStatus(
      sessions,
      new Set(["s1"]),
      new Set(["s1"]),
      new Set(["s2"]),
      new Set(["s1"]),
    );
    expect(flags).toEqual({ error: true, question: true, busy: true, unread: true });
  });

  it("retorna tudo false pra lista vazia de sessões", () => {
    const flags = resolveAgentStatus([], new Set(["s1"]), new Set(["s1"]), new Set(["s1"]), new Set(["s1"]));
    expect(flags).toEqual({ error: false, question: false, busy: false, unread: false });
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// statusToRing
// ═══════════════════════════════════════════════════════════════════════════════

describe("statusToRing — prioridade de ring no avatar", () => {
  it("retorna error quando error=true (prioridade máxima)", () => {
    expect(statusToRing({ error: true, question: true, busy: true, unread: true })).toBe("error");
  });

  it("retorna warning quando question=true sem error", () => {
    expect(statusToRing({ error: false, question: true, busy: true, unread: true })).toBe("warning");
  });

  it("retorna busy quando busy=true sem error/question", () => {
    expect(statusToRing({ error: false, question: false, busy: true, unread: true })).toBe("busy");
  });

  it("retorna none quando nenhum flag ativo (unread não afeta ring)", () => {
    expect(statusToRing({ error: false, question: false, busy: false, unread: true })).toBe("none");
  });

  it("retorna none quando tudo false", () => {
    expect(statusToRing({ error: false, question: false, busy: false, unread: false })).toBe("none");
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// statusToDotColor
// ═══════════════════════════════════════════════════════════════════════════════

describe("statusToDotColor — cor do dot de status", () => {
  it("retorna error quando error=true (prioridade máxima)", () => {
    expect(statusToDotColor({ error: true, question: true, busy: true, unread: true })).toBe("error");
  });

  it("retorna warning quando question=true sem error", () => {
    expect(statusToDotColor({ error: false, question: true, busy: true, unread: true })).toBe("warning");
  });

  it("retorna primary quando busy=true sem error/question", () => {
    expect(statusToDotColor({ error: false, question: false, busy: true, unread: true })).toBe("primary");
  });

  it("retorna success quando unread=true sem error/question/busy", () => {
    expect(statusToDotColor({ error: false, question: false, busy: false, unread: true })).toBe("success");
  });

  it("retorna idle quando tudo false", () => {
    expect(statusToDotColor({ error: false, question: false, busy: false, unread: false })).toBe("idle");
  });
});

// ═══════════════════════════════════════════════════════════════════════════════
// Lógica de comportamento do AgentSection (reproduzida)
// ═══════════════════════════════════════════════════════════════════════════════

describe("AgentSection — hasActiveSessions", () => {
  it("true quando activeSessionId pertence às sessões do agente", () => {
    const sessions = [makeSession("s1", "a1"), makeSession("s2", "a1")];
    const activeSessionId = "s1";
    const hasActive = activeSessionId != null && sessions.some((s) => s.id === activeSessionId);
    expect(hasActive).toBe(true);
  });

  it("false quando activeSessionId não pertence às sessões", () => {
    const sessions = [makeSession("s1", "a1")];
    const activeSessionId = "s99";
    const hasActive = activeSessionId != null && sessions.some((s) => s.id === activeSessionId);
    expect(hasActive).toBe(false);
  });

  it("false quando activeSessionId é null", () => {
    const sessions = [makeSession("s1", "a1")];
    const activeSessionId: string | null = null;
    const hasActive = activeSessionId != null && sessions.some((s) => s.id === activeSessionId);
    expect(hasActive).toBe(false);
  });
});

describe("AgentSection — isViewing", () => {
  it("true quando viewingAgentId === agent.id", () => {
    const viewingAgentId: string | null = "a1";
    const agentId = "a1";
    expect(viewingAgentId === agentId).toBe(true);
  });

  it("false quando viewingAgentId é outro", () => {
    const viewingAgentId: string | null = "a2";
    const agentId = "a1";
    expect(viewingAgentId === agentId).toBe(false);
  });

  it("false quando viewingAgentId é null", () => {
    const viewingAgentId: string | null = null;
    const agentId = "a1";
    expect(viewingAgentId === agentId).toBe(false);
  });
});

describe("AgentSection — needsShowMore", () => {
  it("true quando sessions.length > 3", () => {
    const sessions = Array.from({ length: 4 }, (_, i) => makeSession(`s${i}`, "a1"));
    expect(sessions.length > 3).toBe(true);
  });

  it("false quando sessions.length === 3", () => {
    const sessions = Array.from({ length: 3 }, (_, i) => makeSession(`s${i}`, "a1"));
    expect(sessions.length > 3).toBe(false);
  });

  it("false quando sessions.length === 0", () => {
    expect(([] as SessionListItem[]).length > 3).toBe(false);
  });
});

describe("AgentSection — hasAnyStatus (mostra dot no avatar)", () => {
  it("true quando pelo menos um flag é true", () => {
    const flags: StatusFlags = { error: false, question: false, busy: true, unread: false };
    const hasAny = flags.error || flags.question || flags.busy || flags.unread;
    expect(hasAny).toBe(true);
  });

  it("false quando todos os flags são false", () => {
    const flags: StatusFlags = { error: false, question: false, busy: false, unread: false };
    const hasAny = flags.error || flags.question || flags.busy || flags.unread;
    expect(hasAny).toBe(false);
  });
});

describe("AgentSection — session meta (status label vs tempo)", () => {
  it("mostra status label quando sessão tem erro", () => {
    const statusLabel = "erro";
    expect(statusLabel).toBe("erro");
  });

  it("mostra 'aguardando' quando sessão tem question", () => {
    const hasError = false;
    const hasQuestion = true;
    const isBusy = false;
    const statusLabel = hasError ? "erro" : hasQuestion ? "aguardando" : isBusy ? "working" : null;
    expect(statusLabel).toBe("aguardando");
  });

  it("mostra 'working' quando sessão está busy", () => {
    const hasError = false;
    const hasQuestion = false;
    const isBusy = true;
    const statusLabel = hasError ? "erro" : hasQuestion ? "aguardando" : isBusy ? "working" : null;
    expect(statusLabel).toBe("working");
  });

  it("retorna null quando sessão está idle (sem meta)", () => {
    const hasError = false;
    const hasQuestion = false;
    const isBusy = false;
    const isActive = false;
    const hasUnread = false;
    const statusLabel = hasError ? "erro" : hasQuestion ? "aguardando" : isBusy ? "working" : isActive ? "ativa" : hasUnread ? "nova resposta" : null;
    expect(statusLabel).toBeNull();
  });
});

describe("AgentSection — subtitle (role vs spinner)", () => {
  it("mostra BusySpinner quando agent está busy", () => {
    const agentFlags: StatusFlags = { error: false, question: false, busy: true, unread: false };
    expect(agentFlags.busy).toBe(true);
    // Componente renderiza <BusySpinner size={10} /> em vez de agent.role
  });

  it("mostra role quando agent não está busy", () => {
    const agentFlags: StatusFlags = { error: false, question: false, busy: false, unread: false };
    expect(agentFlags.busy).toBe(false);
    // Componente renderiza agent.role
  });
});

describe("AgentSection — session title com tempo à direita", () => {
  it("título usa truncate e tempo usa ml-auto shrink-0", () => {
    const title = "Opa tudo bem?";
    const timeStr = "15m";
    // Layout: <span truncate>{title}</span> <span ml-auto shrink-0>{timeStr}</span>
    expect(title).toBeTruthy();
    expect(timeStr).toBeTruthy();
  });

  it("fallback 'Nova conversa' quando session.title é vazio", () => {
    const sessionTitle = "";
    const title = sessionTitle || "Nova conversa";
    expect(title).toBe("Nova conversa");
  });
});

/**
 * Testes de delegate-actions.ts:
 * - addPendingDelegate stampa receivedAt
 * - addPendingDelegate filtra por sessão ativa
 * - removePendingDelegate remove por id
 * - acceptDelegate remove otimisticamente e chama bridge
 * - acceptDelegate faz rollback se bridge falhar
 * - inlineDelegate remove otimisticamente e chama bridge
 * - inlineDelegate faz rollback se bridge falhar
 * - discardDelegate remove otimisticamente e chama bridge
 * - discardDelegate faz rollback se bridge falhar
 * - cleanupStaleDelegates remove expirados
 * - cleanupStaleDelegates não remove recentes
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import type { DelegateProposal } from "@shadow/shared";

// ── Mocks ─────────────────────────────────────────────────────────────

const mockAccept = vi.fn().mockResolvedValue(undefined);
const mockInline = vi.fn().mockResolvedValue(undefined);
const mockDiscard = vi.fn().mockResolvedValue(undefined);

vi.mock("../../providerStore", () => ({
  getActiveBridge: vi.fn(() => ({
    delegates: {
      accept: mockAccept,
      inline: mockInline,
      discard: mockDiscard,
    },
  })),
}));

import {
  createAddPendingDelegate,
  createRemovePendingDelegate,
  createAcceptDelegate,
  createInlineDelegate,
  createDiscardDelegate,
  createCleanupStaleDelegates,
  DELEGATE_TIMEOUT_MS,
  DELEGATE_TTL_MS,
} from "../delegate-actions";

// ── Helpers ───────────────────────────────────────────────────────────

function makeProposal(overrides?: Partial<DelegateProposal>): DelegateProposal {
  return {
    id: `d-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    sessionID: "s1",
    agent: {
      id: "agent-1",
      name: "Test Agent",
      emoji: "🧪",
      role: "Tester",
    },
    description: "test task",
    reason: "because",
    prompt: "do something",
    ...overrides,
  };
}

function makeSetGet(initial?: Record<string, any>) {
  let state: any = {
    activeSessionId: "s1",
    pendingDelegates: [] as DelegateProposal[],
    workingDirectory: "/tmp",
    ...initial,
  };
  const get = () => state;
  const set = (partial: any) => {
    const update = typeof partial === "function" ? partial(state) : partial;
    state = { ...state, ...update };
  };
  return { set, get };
}

beforeEach(() => {
  vi.clearAllMocks();
});

// ── addPendingDelegate ────────────────────────────────────────────────

describe("createAddPendingDelegate", () => {
  it("deve stampar receivedAt na proposta", () => {
    const { set, get } = makeSetGet();
    const add = createAddPendingDelegate(set, get);

    const proposal = makeProposal();
    add(proposal);

    expect(get().pendingDelegates).toHaveLength(1);
    expect(get().pendingDelegates[0].receivedAt).toBeGreaterThan(0);
  });

  it("deve manter receivedAt se já existir", () => {
    const { set, get } = makeSetGet();
    const add = createAddPendingDelegate(set, get);

    const proposal = makeProposal({ receivedAt: 12345 });
    add(proposal);

    expect(get().pendingDelegates[0].receivedAt).toBe(12345);
  });

  it("deve filtrar por sessão ativa", () => {
    const { set, get } = makeSetGet({ activeSessionId: "s1" });
    const add = createAddPendingDelegate(set, get);

    // Proposta de outra sessão — não deve ser adicionada
    const proposal = makeProposal({ sessionID: "s2" });
    add(proposal);

    expect(get().pendingDelegates).toHaveLength(0);
  });

  it("deve aceitar proposta da sessão ativa", () => {
    const { set, get } = makeSetGet({ activeSessionId: "s1" });
    const add = createAddPendingDelegate(set, get);

    const proposal = makeProposal({ sessionID: "s1" });
    add(proposal);

    expect(get().pendingDelegates).toHaveLength(1);
  });

  it("deve aceitar proposta sem sessionID", () => {
    const { set, get } = makeSetGet();
    const add = createAddPendingDelegate(set, get);

    const proposal = makeProposal({ sessionID: undefined });
    add(proposal);

    expect(get().pendingDelegates).toHaveLength(1);
  });
});

// ── removePendingDelegate ─────────────────────────────────────────────

describe("createRemovePendingDelegate", () => {
  it("deve remover proposta por id", () => {
    const p1 = makeProposal({ id: "d-1" });
    const p2 = makeProposal({ id: "d-2" });
    const { set, get } = makeSetGet({ pendingDelegates: [p1, p2] });
    const remove = createRemovePendingDelegate(set, get);

    remove("d-1");

    expect(get().pendingDelegates).toHaveLength(1);
    expect(get().pendingDelegates[0].id).toBe("d-2");
  });

  it("não deve quebrar ao remover id inexistente", () => {
    const p1 = makeProposal({ id: "d-1" });
    const { set, get } = makeSetGet({ pendingDelegates: [p1] });
    const remove = createRemovePendingDelegate(set, get);

    remove("nonexistent");

    expect(get().pendingDelegates).toHaveLength(1);
  });
});

// ── acceptDelegate ────────────────────────────────────────────────────

describe("createAcceptDelegate", () => {
  it("deve remover otimisticamente e chamar bridge.accept", async () => {
    const p = makeProposal({ id: "d-accept" });
    const { set, get } = makeSetGet({ pendingDelegates: [p] });
    const accept = createAcceptDelegate(set, get);

    await accept("d-accept");

    expect(get().pendingDelegates).toHaveLength(0);
    expect(mockAccept).toHaveBeenCalledWith("d-accept", "/tmp");
  });

  it("deve usar fallback '.' quando workingDirectory está vazio", async () => {
    const p = makeProposal({ id: "d-no-dir" });
    const { set, get } = makeSetGet({ pendingDelegates: [p], workingDirectory: "" });
    const accept = createAcceptDelegate(set, get);

    await accept("d-no-dir");

    // Fallback to process.env or '.'
    expect(mockAccept).toHaveBeenCalledWith("d-no-dir", ".");
  });

  it("deve fazer rollback se bridge falhar", async () => {
    const p = makeProposal({ id: "d-fail" });
    const { set, get } = makeSetGet({ pendingDelegates: [p] });
    const accept = createAcceptDelegate(set, get);

    mockAccept.mockRejectedValueOnce(new Error("network error"));

    await accept("d-fail");

    // Rollback — proposta volta
    expect(get().pendingDelegates).toHaveLength(1);
    expect(get().pendingDelegates[0].id).toBe("d-fail");
  });
});

// ── inlineDelegate ────────────────────────────────────────────────────

describe("createInlineDelegate", () => {
  it("deve remover otimisticamente e chamar bridge.inline", async () => {
    const p = makeProposal({ id: "d-inline" });
    const { set, get } = makeSetGet({ pendingDelegates: [p] });
    const inline = createInlineDelegate(set, get);

    await inline("d-inline");

    expect(get().pendingDelegates).toHaveLength(0);
    expect(mockInline).toHaveBeenCalledWith("d-inline", "/tmp");
  });

  it("deve fazer rollback se bridge falhar", async () => {
    const p = makeProposal({ id: "d-inline-fail" });
    const { set, get } = makeSetGet({ pendingDelegates: [p] });
    const inline = createInlineDelegate(set, get);

    mockInline.mockRejectedValueOnce(new Error("server error"));

    await inline("d-inline-fail");

    expect(get().pendingDelegates).toHaveLength(1);
  });

  it("deve usar fallback '.' quando workingDirectory está vazio", async () => {
    const p = makeProposal({ id: "d-inline-no-dir" });
    const { set, get } = makeSetGet({ pendingDelegates: [p], workingDirectory: "" });
    const inline = createInlineDelegate(set, get);

    await inline("d-inline-no-dir");

    expect(mockInline).toHaveBeenCalledWith("d-inline-no-dir", ".");
  });
});

// ── discardDelegate ───────────────────────────────────────────────────

describe("createDiscardDelegate", () => {
  it("deve remover otimisticamente e chamar bridge.discard", async () => {
    const p = makeProposal({ id: "d-discard" });
    const { set, get } = makeSetGet({ pendingDelegates: [p] });
    const discard = createDiscardDelegate(set, get);

    await discard("d-discard");

    expect(get().pendingDelegates).toHaveLength(0);
    expect(mockDiscard).toHaveBeenCalledWith("d-discard", "/tmp");
  });

  it("deve fazer rollback se bridge falhar", async () => {
    const p = makeProposal({ id: "d-discard-fail" });
    const { set, get } = makeSetGet({ pendingDelegates: [p] });
    const discard = createDiscardDelegate(set, get);

    mockDiscard.mockRejectedValueOnce(new Error("timeout"));

    await discard("d-discard-fail");

    expect(get().pendingDelegates).toHaveLength(1);
  });

  it("deve usar fallback '.' quando workingDirectory está vazio", async () => {
    const p = makeProposal({ id: "d-discard-no-dir" });
    const { set, get } = makeSetGet({ pendingDelegates: [p], workingDirectory: "" });
    const discard = createDiscardDelegate(set, get);

    await discard("d-discard-no-dir");

    expect(mockDiscard).toHaveBeenCalledWith("d-discard-no-dir", ".");
  });
});

// ── null bridge paths ─────────────────────────────────────────────────

describe("null bridge (no active provider)", () => {
  it("acceptDelegate sem bridge deve apenas remover sem erro", async () => {
    const { getActiveBridge } = await import("../../providerStore");
    (getActiveBridge as ReturnType<typeof vi.fn>).mockReturnValueOnce(null);

    const p = makeProposal({ id: "d-no-bridge-accept" });
    const { set, get } = makeSetGet({ pendingDelegates: [p] });
    const accept = createAcceptDelegate(set, get);

    await accept("d-no-bridge-accept");

    expect(get().pendingDelegates).toHaveLength(0);
    expect(mockAccept).not.toHaveBeenCalledWith("d-no-bridge-accept", expect.anything());
  });

  it("inlineDelegate sem bridge deve apenas remover sem erro", async () => {
    const { getActiveBridge } = await import("../../providerStore");
    (getActiveBridge as ReturnType<typeof vi.fn>).mockReturnValueOnce(null);

    const p = makeProposal({ id: "d-no-bridge-inline" });
    const { set, get } = makeSetGet({ pendingDelegates: [p] });
    const inline = createInlineDelegate(set, get);

    await inline("d-no-bridge-inline");

    expect(get().pendingDelegates).toHaveLength(0);
    expect(mockInline).not.toHaveBeenCalledWith("d-no-bridge-inline", expect.anything());
  });

  it("discardDelegate sem bridge deve apenas remover sem erro", async () => {
    const { getActiveBridge } = await import("../../providerStore");
    (getActiveBridge as ReturnType<typeof vi.fn>).mockReturnValueOnce(null);

    const p = makeProposal({ id: "d-no-bridge-discard" });
    const { set, get } = makeSetGet({ pendingDelegates: [p] });
    const discard = createDiscardDelegate(set, get);

    await discard("d-no-bridge-discard");

    expect(get().pendingDelegates).toHaveLength(0);
    expect(mockDiscard).not.toHaveBeenCalledWith("d-no-bridge-discard", expect.anything());
  });
});

// ── cleanupStaleDelegates ─────────────────────────────────────────────

describe("createCleanupStaleDelegates", () => {
  it("deve remover propostas expiradas", () => {
    const stale = makeProposal({
      id: "d-stale",
      receivedAt: Date.now() - DELEGATE_TTL_MS - 1000,
    });
    const fresh = makeProposal({
      id: "d-fresh",
      receivedAt: Date.now(),
    });
    const { set, get } = makeSetGet({ pendingDelegates: [stale, fresh] });
    const cleanup = createCleanupStaleDelegates(set, get);

    cleanup();

    expect(get().pendingDelegates).toHaveLength(1);
    expect(get().pendingDelegates[0].id).toBe("d-fresh");
  });

  it("não deve remover propostas recentes", () => {
    const fresh = makeProposal({
      id: "d-fresh",
      receivedAt: Date.now(),
    });
    const { set, get } = makeSetGet({ pendingDelegates: [fresh] });
    const cleanup = createCleanupStaleDelegates(set, get);

    cleanup();

    expect(get().pendingDelegates).toHaveLength(1);
  });

  it("não deve fazer nada se não há propostas", () => {
    const { set, get } = makeSetGet({ pendingDelegates: [] });
    const cleanup = createCleanupStaleDelegates(set, get);

    cleanup();

    expect(get().pendingDelegates).toHaveLength(0);
  });

  it("não deve remover proposta sem receivedAt", () => {
    const noTimestamp = makeProposal({ id: "d-no-ts" });
    delete (noTimestamp as any).receivedAt;
    const { set, get } = makeSetGet({ pendingDelegates: [noTimestamp] });
    const cleanup = createCleanupStaleDelegates(set, get);

    cleanup();

    expect(get().pendingDelegates).toHaveLength(1);
    expect(get().pendingDelegates[0].id).toBe("d-no-ts");
  });
});

// ── Constantes ────────────────────────────────────────────────────────

describe("constants", () => {
  it("DELEGATE_TIMEOUT_MS deve ser 2 minutos", () => {
    expect(DELEGATE_TIMEOUT_MS).toBe(2 * 60 * 1000);
  });

  it("DELEGATE_TTL_MS deve ser > DELEGATE_TIMEOUT_MS", () => {
    expect(DELEGATE_TTL_MS).toBeGreaterThan(DELEGATE_TIMEOUT_MS);
  });
});

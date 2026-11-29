/**
 * Ações de delegação assíncrona do chat store.
 *
 * Gerencia o fluxo de DelegateProposals: quando um agente propõe delegar
 * uma tarefa, o usuário decide: accept (background), inline (síncrono),
 * ou discard (cancelar).
 */

import { getActiveBridge } from "../providerStore";
import type { ChatSet, ChatGet } from "./types";

/** Timeout visual do card de delegação — 2 minutos (server-side match). */
export const DELEGATE_TIMEOUT_MS = 2 * 60 * 1000; // 2min

/** TTL de limpeza do store — rede de segurança contra ghost proposals. */
export const DELEGATE_TTL_MS = DELEGATE_TIMEOUT_MS + 30_000; // 2min30s

// ─── addPendingDelegate ──────────────────────────────────────────

export function createAddPendingDelegate(set: ChatSet, _get: ChatGet) {
  return (proposal: import("@shadow/shared").DelegateProposal): void => {
    const stamped = { ...proposal, receivedAt: proposal.receivedAt ?? Date.now() };

    set((s) => {
      const isActiveSession = !proposal.sessionID || proposal.sessionID === s.activeSessionId;

      return {
        pendingDelegates: isActiveSession
          ? [...s.pendingDelegates, stamped]
          : s.pendingDelegates,
      };
    });
  };
}

// ─── removePendingDelegate ───────────────────────────────────────

export function createRemovePendingDelegate(set: ChatSet, _get: ChatGet) {
  return (requestId: string): void => {
    set((s) => ({
      pendingDelegates: s.pendingDelegates.filter((d) => d.id !== requestId),
    }));
  };
}

// ─── acceptDelegate ──────────────────────────────────────────────

export function createAcceptDelegate(set: ChatSet, get: ChatGet) {
  return async (requestId: string): Promise<void> => {
    const prevDelegates = get().pendingDelegates;

    // Optimistic removal
    set((s) => ({
      pendingDelegates: s.pendingDelegates.filter((d) => d.id !== requestId),
    }));

    try {
      const bridge = getActiveBridge();
      if (bridge) {
        const directory = get().workingDirectory || process.env.NEXT_PUBLIC_PROJECT_DIR || '.';
        await bridge.delegates.accept(requestId, directory);
      }
    } catch (err) {
      console.error('[chatStore] Erro ao aceitar delegate, rollback:', err);
      set({ pendingDelegates: prevDelegates });
    }
  };
}

// ─── inlineDelegate ──────────────────────────────────────────────

export function createInlineDelegate(set: ChatSet, get: ChatGet) {
  return async (requestId: string): Promise<void> => {
    const prevDelegates = get().pendingDelegates;

    set((s) => ({
      pendingDelegates: s.pendingDelegates.filter((d) => d.id !== requestId),
    }));

    try {
      const bridge = getActiveBridge();
      if (bridge) {
        const directory = get().workingDirectory || process.env.NEXT_PUBLIC_PROJECT_DIR || '.';
        await bridge.delegates.inline(requestId, directory);
      }
    } catch (err) {
      console.error('[chatStore] Erro ao inline delegate, rollback:', err);
      set({ pendingDelegates: prevDelegates });
    }
  };
}

// ─── discardDelegate ─────────────────────────────────────────────

export function createDiscardDelegate(set: ChatSet, get: ChatGet) {
  return async (requestId: string): Promise<void> => {
    const prevDelegates = get().pendingDelegates;

    set((s) => ({
      pendingDelegates: s.pendingDelegates.filter((d) => d.id !== requestId),
    }));

    try {
      const bridge = getActiveBridge();
      if (bridge) {
        const directory = get().workingDirectory || process.env.NEXT_PUBLIC_PROJECT_DIR || '.';
        await bridge.delegates.discard(requestId, directory);
      }
    } catch (err) {
      console.error('[chatStore] Erro ao descartar delegate, rollback:', err);
      set({ pendingDelegates: prevDelegates });
    }
  };
}

// ─── cleanupStaleDelegates ───────────────────────────────────────

/**
 * Remove propostas pendentes há mais tempo que DELEGATE_TTL_MS.
 * Chamar periodicamente (ex.: a cada 60s via setInterval).
 */
export function createCleanupStaleDelegates(set: ChatSet, get: ChatGet) {
  return (): void => {
    const now = Date.now();
    const state = get();

    const staleIds = new Set<string>();
    for (const d of state.pendingDelegates) {
      if (d.receivedAt && now - d.receivedAt > DELEGATE_TTL_MS) {
        staleIds.add(d.id);
      }
    }

    if (staleIds.size === 0) return;

    console.warn(`[chatStore] Limpando ${staleIds.size} delegate(s) expirado(s)`);
    set((s) => ({
      pendingDelegates: s.pendingDelegates.filter((d) => !staleIds.has(d.id)),
    }));
  };
}

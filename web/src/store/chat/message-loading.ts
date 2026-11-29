/**
 * Message loading actions for the chat store.
 *
 * Extracted from chatStore.ts — loadMessages and loadOlderMessages.
 * Handles paginated fetching, smart merging, and message window pruning.
 */

import { ensureBridgeAI } from "../providerStore";
import type { ChatSet, ChatGet } from "./types";
import {
  isSuppressLoadMessages,
  mergeClientSideDataFromState,
  pruneOldMessages,
} from "./helpers";

// ─── loadMessages ─────────────────────────────────────────────────

interface PrunedResult {
  messages: import("@shadow/shared").ChatMessage[];
  hasMore: boolean;
  cursor: string | null;
  total: number;
}

/**
 * Optimistic placeholders created client-side that the server replaces with real IDs.
 * `temp-{ts}` — user message rendered locally before the server confirms.
 * `pending-{ts}` — assistant streaming placeholder.
 *
 * These must be dropped during loadMessages merging — otherwise an aborted message
 * shows up twice (the temp- never got replaced + the real one from the server).
 */
function isOptimisticPlaceholder(m: import("@shadow/shared").ChatMessage): boolean {
  return m.id.startsWith("temp-") || m.id.startsWith("pending-");
}

/** Computes final pagination state after pruning merged older+newer messages. */
function computeMergedPagination(
  freshState: import("./types").ChatState,
  merged: import("@shadow/shared").ChatMessage[],
  page: { hasMore: boolean; nextCursor?: string | null; total: number },
): PrunedResult {
  const freshIds = new Set(merged.map((m) => m.id));
  const olderPrefix = freshState.messages.filter(
    (m) => !freshIds.has(m.id) && !isOptimisticPlaceholder(m),
  );
  const combined = [...olderPrefix, ...merged];

  const { messages: finalMessages, pruned } = pruneOldMessages(combined);
  let finalHasMore = page.hasMore || pruned;
  let finalCursor = page.nextCursor ?? null;

  if (pruned && finalMessages.length > 0) {
    const oldest = finalMessages[0];
    const ts = oldest.timestamp || new Date().toISOString();
    finalCursor = `${ts}|${oldest.id}`;
  } else if (olderPrefix.length > 0 && finalMessages.length > 0) {
    finalHasMore = freshState.hasMoreMessages;
    finalCursor = freshState.nextCursor;
  }

  return { messages: finalMessages, hasMore: finalHasMore, cursor: finalCursor, total: page.total };
}

/** Computes final pagination state for a simple (no older loaded) page. */
function computeSimplePagination(
  merged: import("@shadow/shared").ChatMessage[],
  page: { hasMore: boolean; nextCursor?: string | null; total: number },
): PrunedResult {
  const { messages: finalMessages, pruned } = pruneOldMessages(merged);
  let finalHasMore = page.hasMore;
  let finalCursor = page.nextCursor ?? null;
  if (pruned) {
    finalHasMore = true;
    if (finalMessages.length > 0) {
      const oldest = finalMessages[0];
      const ts = oldest.timestamp || new Date().toISOString();
      finalCursor = `${ts}|${oldest.id}`;
    }
  }
  return { messages: finalMessages, hasMore: finalHasMore, cursor: finalCursor, total: page.total };
}

export function createLoadMessages(set: ChatSet, get: ChatGet) {
  return async (): Promise<void> => {
    const state = get();

    // Se estamos em streaming ativo, NÃO sobrescrever mensagens
    const suppressed = isSuppressLoadMessages(state.activeSessionId);
    if (suppressed || state.isStreaming) {
      return;
    }

    if (!state.activeSessionId) {
      return;
    }

    // Não setar isLoading: true para evitar flash visual durante reloads de background
    try {
      const provider = ensureBridgeAI();

      // Use paginated endpoint if available, otherwise fall back to legacy.
      if (provider.getSessionMessagesPaginated) {
        const page = await provider.getSessionMessagesPaginated(state.activeSessionId, {
          limit: 50,
          directory: state.workingDirectory ?? undefined,
        });

        const freshState = get();
        if (freshState.isStreaming || isSuppressLoadMessages(freshState.activeSessionId)) {
          return;
        }

        const merged = mergeClientSideDataFromState(freshState, page.messages);

        // Strip optimistic placeholders before deciding which path to take —
        // otherwise temp-/pending- messages inflate state.messages.length and
        // we erroneously go through computeMergedPagination, which preserves them.
        const realMessageCount = freshState.messages.filter((m) => !isOptimisticPlaceholder(m)).length;
        const hasOlderLoaded = realMessageCount > merged.length;
        const result = hasOlderLoaded && merged.length > 0
          ? computeMergedPagination(freshState, merged, page)
          : computeSimplePagination(merged, page);

        set({
          messages: result.messages,
          hasMoreMessages: result.hasMore,
          nextCursor: result.cursor,
          totalMessages: result.total,
        });
      } else {
        // Legacy path — load all messages.
        const messages = await provider.getSessionMessages(state.activeSessionId, state.workingDirectory ?? undefined);

        const freshState = get();
        if (freshState.isStreaming || isSuppressLoadMessages(freshState.activeSessionId)) return;

        const merged = mergeClientSideDataFromState(freshState, messages);
        set({
          messages: merged,
          hasMoreMessages: false,
          nextCursor: null,
          totalMessages: messages.length,
        });
      }
    } catch (error) {
      console.warn("[chatStore] Erro ao recarregar mensagens:", error instanceof Error ? error.message : error);
    }
  };
}

// ─── loadOlderMessages ────────────────────────────────────────────

export function createLoadOlderMessages(set: ChatSet, get: ChatGet) {
  return async (): Promise<void> => {
    const state = get();
    if (!state.activeSessionId || !state.hasMoreMessages || state.isLoadingOlder || !state.nextCursor) {
      return;
    }

    set({ isLoadingOlder: true });

    try {
      const provider = ensureBridgeAI();
      if (!provider.getSessionMessagesPaginated) {
        set({ isLoadingOlder: false });
        return;
      }

      const page = await provider.getSessionMessagesPaginated(state.activeSessionId, {
        limit: 50,
        before: state.nextCursor,
        directory: state.workingDirectory ?? undefined,
      });

      // Stale check — session might have changed while we were fetching.
      if (get().activeSessionId !== state.activeSessionId) {
        set({ isLoadingOlder: false });
        return;
      }

      set((s) => {
        // Deduplicate: older messages are prepended, avoid duplicates at the boundary.
        const existingIds = new Set(s.messages.map((m) => m.id));
        const newMessages = page.messages.filter((m) => !existingIds.has(m.id));

        return {
          messages: [...newMessages, ...s.messages],
          hasMoreMessages: page.hasMore,
          nextCursor: page.nextCursor ?? null,
          totalMessages: page.total,
          isLoadingOlder: false,
        };
      });
    } catch (error) {
      console.warn("[chatStore] Erro ao carregar mensagens anteriores:", error instanceof Error ? error.message : error);
      set({ isLoadingOlder: false });
    }
  };
}

/**
 * Encapsulates the mutable streaming state used during SSE event processing.
 *
 * Instead of 10+ private Maps/Sets scattered across GhostProvider,
 * this class groups them with explicit getter/mutation methods.
 *
 * Guards de tamanho previnem memory leaks caso sessions não sejam
 * limpos corretamente (ex: reconexão com estado stale).
 */

import type { AIStreamCallbacks } from "@shadow/shared";
import type { GlobalCallbacks } from "./types";

// ─── Limites de tamanho ──────────────────────────────────────
// Se qualquer Map/Set exceder esses limites, as entries mais antigas são removidas.
// Os valores são generosos o suficiente pra operação normal, mas previnem leaks unbounded.
const MAX_ACTIVE_CALLBACKS = 50;
const MAX_ACTIVE_MESSAGE_IDS = 200;
const MAX_ACCUMULATORS = 100;
const MAX_PART_TYPES = 500;
const MAX_USER_MESSAGE_IDS = 500;
const MAX_CHILD_SESSIONS = 100;

/** Remove as N entries mais antigas de um Map quando excede o limite */
function evictOldest<K, V>(map: Map<K, V>, maxSize: number): void {
  if (map.size <= maxSize) return;
  const excess = map.size - maxSize;
  const keys = map.keys();
  for (let i = 0; i < excess; i++) {
    const { value, done } = keys.next();
    if (done) break;
    map.delete(value);
  }
}

/** Remove as N entries mais antigas de um Set quando excede o limite */
function evictOldestSet<T>(set: Set<T>, maxSize: number): void {
  if (set.size <= maxSize) return;
  const excess = set.size - maxSize;
  const values = set.values();
  for (let i = 0; i < excess; i++) {
    const { value, done } = values.next();
    if (done) break;
    set.delete(value);
  }
}

export class StreamingState {
  /** Per-session streaming callbacks (registered on sendMessage, cleared on idle) */
  readonly activeCallbacks = new Map<string, Partial<AIStreamCallbacks>>();
  /** sessionId → current assistant messageId */
  readonly activeMessageIds = new Map<string, string>();
  /** User message IDs (to ignore their deltas) */
  readonly userMessageIds = new Set<string>();
  /** messageId → accumulated text content */
  readonly textAccumulators = new Map<string, string>();
  /** messageId → accumulated thinking/reasoning content */
  readonly thinkingAccumulators = new Map<string, string>();
  /** partID → part type (for routing deltas to text vs reasoning) */
  readonly partTypes = new Map<string, "text" | "reasoning">();

  // ─── Child session tracking ─────────────────────────────────────

  /** IDs of child sessions being monitored (spawned by sub-agents) */
  readonly trackedChildSessionIds = new Set<string>();
  /** Pending subtask correlation: parentSessionId → subtask info */
  readonly pendingSubtasks = new Map<string, { description: string; agent: string; parentMessageId: string }>();
  /** Activity counters per child session */
  readonly childSessionCounts = new Map<string, { messageCount: number; toolCount: number }>();
  /** Accumulated completed tool entries per child session (for activity line history) */
  readonly childCompletedTools = new Map<string, import("@shadow/shared").CompletedToolEntry[]>();

  // ─── Global callbacks (session-independent events) ──────────────

  globalCallbacks: GlobalCallbacks = {};

  // ─── Size guards ─────────────────────────────────────────────────
  // Chamados após inserções pra prevenir leaks unbounded.

  /** Aplica guards de tamanho em todas as collections */
  enforceGuards(): void {
    evictOldest(this.activeCallbacks, MAX_ACTIVE_CALLBACKS);
    evictOldest(this.activeMessageIds, MAX_ACTIVE_MESSAGE_IDS);
    evictOldest(this.textAccumulators, MAX_ACCUMULATORS);
    evictOldest(this.thinkingAccumulators, MAX_ACCUMULATORS);
    evictOldest(this.partTypes, MAX_PART_TYPES);
    evictOldestSet(this.userMessageIds, MAX_USER_MESSAGE_IDS);
    evictOldestSet(this.trackedChildSessionIds, MAX_CHILD_SESSIONS);
    evictOldest(this.pendingSubtasks, MAX_CHILD_SESSIONS);
    evictOldest(this.childSessionCounts, MAX_CHILD_SESSIONS);
    evictOldest(this.childCompletedTools, MAX_CHILD_SESSIONS);
  }

  // ─── Cleanup helpers ────────────────────────────────────────────

  /** Cleanup after a session goes idle or errors out */
  cleanupSession(sessionId: string): void {
    this.activeCallbacks.delete(sessionId);
    const messageId = this.activeMessageIds.get(sessionId);
    this.activeMessageIds.delete(sessionId);
    if (messageId) {
      this.textAccumulators.delete(messageId);
      this.thinkingAccumulators.delete(messageId);
    }
    // Safe to clear — frontend operates one active session at a time.
    this.partTypes.clear();
    this.userMessageIds.clear();
  }

  /** Full reset — called by destroy() */
  clearAll(): void {
    this.activeCallbacks.clear();
    this.activeMessageIds.clear();
    this.userMessageIds.clear();
    this.textAccumulators.clear();
    this.thinkingAccumulators.clear();
    this.partTypes.clear();
    this.trackedChildSessionIds.clear();
    this.pendingSubtasks.clear();
    this.childSessionCounts.clear();
    this.childCompletedTools.clear();
  }
}

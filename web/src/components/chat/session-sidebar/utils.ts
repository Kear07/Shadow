import type { CustomAgent, SessionAgent } from "@shadow/shared";
import type { SessionListItem } from "@shadow/shared";
import { getAgentAvatarFromAgent, getAgentAvatar } from "@/lib/agentAvatars";
import { formatRelativeTime } from "@/lib/utils";

/**
 * Resolve agent info for a session. Pure function (not a hook) — safe to call
 * inside closures/callbacks. Requires the `agents` array from the store to be
 * passed in so the calling component can subscribe reactively.
 *
 * Resolution: pivot → agentConfig lookup → agentConfig inline (ghost).
 */
export function resolveSessionAgent(
  agents: CustomAgent[],
  sessionAgents?: SessionAgent[],
  agentConfig?: string,
): { agent: CustomAgent | undefined; avatarUrl: string | undefined } {
  // Path 1: server pivot
  if (sessionAgents?.length) {
    const found = agents.find((a) => a.id === sessionAgents[0].agentId);
    if (found) return { agent: found, avatarUrl: getAgentAvatarFromAgent(found) };
  }
  // Path 2: legacy agentConfig → store lookup
  if (agentConfig) {
    try {
      const config = JSON.parse(agentConfig);
      const aid = config.agentId || config.id;
      if (aid) {
        const found = agents.find((a) => a.id === aid);
        if (found) return { agent: found, avatarUrl: getAgentAvatarFromAgent(found) };
      }
      // Path 3: migration-fail ghost — agent not in store, use inline data
      if (config.name) {
        const ghost: CustomAgent = {
          id: config.agentId || config.id || "ghost",
          name: config.name,
          role: config.role || "",
          emoji: config.emoji || "🤖",
          avatar: config.avatar,
          tone: config.tone,
          behavior: "",
          skillSlugs: [],
          createdAt: 0,
        };
        return { agent: ghost, avatarUrl: ghost.avatar || getAgentAvatar(ghost.role) };
      }
    } catch {
      /* invalid JSON */
    }
  }
  return { agent: undefined, avatarUrl: undefined };
}

/**
 * Extract agentId from a session using pivot or agentConfig fallback.
 */
export function extractAgentId(
  sessionAgents?: SessionAgent[],
  agentConfig?: string,
): string | null {
  if (sessionAgents?.length) return sessionAgents[0].agentId;
  if (agentConfig) {
    try {
      const c = JSON.parse(agentConfig);
      return c.agentId || c.id || null;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Compact relative time (no "há" prefix) for sidebar items.
 * Re-exports formatRelativeTime from @/lib/utils with includePrefix=false.
 */
export function formatRelativeTimeCompact(createdAt: number): string {
  return formatRelativeTime(createdAt, false);
}

/**
 * Formata data de plano para exibição relativa compacta.
 * Wrapper que converte date string → timestamp.
 */
export function formatPlanDate(dateStr: string): string {
  return formatRelativeTime(new Date(dateStr).getTime(), false);
}

// ─── Agent sorting helpers (pure functions, easily testable) ─────────

/**
 * Build a map of agentId → latest updatedAt from ALL root sessions.
 * Decoupled from any search filter so agent sort order stays stable.
 */
export function buildAgentActivityMap(
  sessions: SessionListItem[],
): Record<string, number> {
  const result: Record<string, number> = {};
  for (const s of sessions) {
    if (s.parentId) continue;
    const agentId = extractAgentId(s.agents, s.agentConfig);
    if (agentId) {
      result[agentId] = Math.max(result[agentId] ?? 0, s.updatedAt);
    }
  }
  return result;
}

/**
 * Sort agents by real-time activity (from session updatedAt),
 * falling back to lastInteraction, then createdAt desc.
 */
export function sortAgentsByActivity(
  agents: CustomAgent[],
  activityMap: Record<string, number>,
): CustomAgent[] {
  return [...agents].sort((a, b) => {
    const aLatest = activityMap[a.id] || (a.lastInteraction ?? 0);
    const bLatest = activityMap[b.id] || (b.lastInteraction ?? 0);
    if (aLatest !== bLatest) return bLatest - aLatest;
    return (b.createdAt ?? 0) - (a.createdAt ?? 0);
  });
}

// ─── Status helpers (funções puras, usadas no AgentsTabContent) ─────────────

/** Flags de status de um agente/sessão. */
export interface StatusFlags {
  error: boolean;
  question: boolean;
  busy: boolean;
  unread: boolean;
}

/**
 * Retorna a classe CSS do dot de status do agente.
 * Prioridade: error > question > busy > unread > idle.
 */
export function getStatusDotClass(flags: StatusFlags): string {
  if (flags.error) return "bg-destructive";
  if (flags.question) return "bg-warning";
  if (flags.busy) return "bg-primary";
  if (flags.unread) return "bg-success";
  return "bg-muted-foreground/30";
}

/**
 * Retorna o texto de status de uma sessão na árvore de agentes.
 * Prioridade: error > question > busy > unread > tempo relativo.
 */
export function getSessionStatusText(
  flags: StatusFlags,
  fallbackTimestamp: number,
): string {
  if (flags.error) return "Erro";
  if (flags.question) return "Aguardando resposta";
  if (flags.busy) return "Processando...";
  if (flags.unread) return "Nova resposta";
  return formatRelativeTimeCompact(fallbackTimestamp);
}

// ─── Date Bucketing ─────────────────────────────────────────────────────────

export type DateBucket = "recent" | "older";

const BUCKET_LABELS: Record<DateBucket, string> = {
  recent: "Recentes",
  older: "Anteriores",
};

export function getDateBucketLabel(bucket: DateBucket): string {
  return BUCKET_LABELS[bucket];
}

export function getDateBucket(timestampMs: number): DateBucket {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const weekStart = todayStart - 7 * 86_400_000;

  if (timestampMs >= weekStart) return "recent";
  return "older";
}

export interface SessionBucketGroup {
  bucket: DateBucket;
  label: string;
  sessions: import("@/types/shared").SessionListItem[];
}

export function groupSessionsByDate(
  sessions: import("@/types/shared").SessionListItem[],
): SessionBucketGroup[] {
  const bucketMap = new Map<DateBucket, import("@/types/shared").SessionListItem[]>();

  for (const s of sessions) {
    const bucket = getDateBucket(s.updatedAt || s.createdAt);
    let list = bucketMap.get(bucket);
    if (!list) { list = []; bucketMap.set(bucket, list); }
    list.push(s);
  }

  const groups: SessionBucketGroup[] = [];
  const order: DateBucket[] = ["recent", "older"];
  for (const b of order) {
    const list = bucketMap.get(b);
    if (list && list.length > 0) groups.push({ bucket: b, label: BUCKET_LABELS[b], sessions: list });
  }
  return groups;
}

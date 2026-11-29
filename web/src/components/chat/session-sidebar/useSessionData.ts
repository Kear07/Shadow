import { useCallback, useEffect, useMemo, useState } from "react";
import type { SessionListItem, ChildSessionInfo } from "@shadow/shared";
import { useAgentStore } from "@/store/agentStore";
import { SUBAGENT_EXPIRE_MS } from "./constants";
import { extractAgentId, buildAgentActivityMap, sortAgentsByActivity, groupSessionsByDate, type SessionBucketGroup } from "./utils";

/**
 * Hook for session data processing: filtering, sorting, root/child split,
 * agent/regular separation, expand/collapse, and auto-expire.
 */
export function useSessionData(
  sessions: SessionListItem[],
  childSessionsMap: Record<string, Record<string, ChildSessionInfo>>,
  sidebarTab: "agents" | "sessions" | "plans" | "workflows" | "notifications" | "connectors" | "cronjobs",
  searchQuery: string,
  activeSessionId: string | null,
) {
  // ─── Subscribe to agent store reactively ────────────────────────
  // This ensures sidebar re-renders when agents are renamed/created/deleted.
  const storeAgents = useAgentStore((s) => s.agents);

  // ─── Auto-expire timer: ticks every 30s while there are completed sub-agents ──
  const [expireTick, setExpireTick] = useState(0);
  const hasCompletedChildren = useMemo(() => {
    for (const parentMap of Object.values(childSessionsMap)) {
      for (const info of Object.values(parentMap)) {
        if (info.completedAt) return true;
      }
    }
    return false;
  }, [childSessionsMap]);

  useEffect(() => {
    if (!hasCompletedChildren) return;
    const interval = setInterval(() => setExpireTick((t) => t + 1), 30_000);
    return () => clearInterval(interval);
  }, [hasCompletedChildren]);

  // Filtrar sessões por busca (case-insensitive)
  const filteredSessions = searchQuery.trim()
    ? sessions.filter((s) => (s.title || "Nova conversa").toLowerCase().includes(searchQuery.trim().toLowerCase()))
    : sessions;

  // ─── Separar sessões pai (root) de sessões filhas ──────────────
  const { rootSessions, childrenByParent } = useMemo(() => {
    const roots: SessionListItem[] = [];
    const children: Record<string, SessionListItem[]> = {};
    const now = Date.now();

    for (const s of filteredSessions) {
      if (s.parentId) {
        const childInfo = childSessionsMap[s.parentId]?.[s.id];
        if (childInfo?.completedAt) {
          const elapsed = now - childInfo.completedAt;
          if (elapsed > SUBAGENT_EXPIRE_MS) continue; // skip expired
        }
        if (!children[s.parentId]) children[s.parentId] = [];
        children[s.parentId].push(s);
      } else {
        roots.push(s);
      }
    }

    // Ordenar children por updatedAt (mais recentes primeiro)
    for (const parentId of Object.keys(children)) {
      children[parentId].sort((a, b) => b.updatedAt - a.updatedAt);
    }

    return { rootSessions: roots, childrenByParent: children };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filteredSessions, childSessionsMap, expireTick]);

  // ─── Separar sessões de agentes vs sessões normais ──────────────
  // Tab "Agentes" mostra agentes do DB com sessões aninhadas.
  // Tab "Sessões" mostra sessões sem agent (conversas normais).
  const { agentSessionsByAgentId, regularSessions } = useMemo(() => {
    const byAgent: Record<string, SessionListItem[]> = {};
    const regular: SessionListItem[] = [];
    for (const s of rootSessions) {
      const agentId = extractAgentId(s.agents, s.agentConfig);
      if (agentId) {
        if (!byAgent[agentId]) byAgent[agentId] = [];
        byAgent[agentId].push(s);
      } else {
        regular.push(s);
      }
    }
    // Sort sessions within each agent by updatedAt desc
    for (const id of Object.keys(byAgent)) {
      byAgent[id].sort((a, b) => b.updatedAt - a.updatedAt);
    }
    return { agentSessionsByAgentId: byAgent, regularSessions: regular };
  }, [rootSessions]);

  // ─── Agent activity index (ALL sessions, not filtered by searchQuery) ─────
  // Used exclusively for sorting agents by real-time activity.
  // Decoupled from filteredSessions so that typing a search query in the
  // session title field does not accidentally alter agent sort order.
  const allAgentActivity = useMemo(
    () => buildAgentActivityMap(sessions),
    [sessions],
  );

  // Estado de expand/collapse por sessão pai
  const [expandedParents, setExpandedParents] = useState<Set<string>>(() => new Set());

  const toggleExpanded = useCallback((parentId: string) => {
    setExpandedParents((prev) => {
      const next = new Set(prev);
      if (next.has(parentId)) {
        next.delete(parentId);
      } else {
        next.add(parentId);
      }
      return next;
    });
  }, []);

  // Ordenar sessões por updatedAt (mais recentes primeiro) — tab sessões
  const sortedSessions = useMemo(
    () => [...regularSessions].sort((a, b) => b.updatedAt - a.updatedAt),
    [regularSessions],
  );

  // ─── Grouped sessions by date ──────────────────────────────────
  const groupedSessions: SessionBucketGroup[] = useMemo(
    () => groupSessionsByDate(sortedSessions),
    [sortedSessions],
  );

  // Agents from DB, filtered by search query for agents tab
  // Sorted by most recent session activity (real-time updatedAt from ALL sessions),
  // falling back to lastInteraction from API, then createdAt desc.
  const filteredAgents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = storeAgents.filter((a) => !a.archived);
    const filtered = !q
      ? list
      : list.filter(
          (a) =>
            a.name.toLowerCase().includes(q) ||
            a.role.toLowerCase().includes(q),
        );

    return sortAgentsByActivity(filtered, allAgentActivity);
  }, [storeAgents, searchQuery, allAgentActivity]);

  /** Determina se uma sessão (ou algum child dela) está ativa */
  const isSessionOrChildActive = useCallback(
    (sessionId: string): boolean => {
      if (sessionId === activeSessionId) return true;
      const children = childrenByParent[sessionId];
      if (children) {
        return children.some((c) => c.id === activeSessionId);
      }
      return false;
    },
    [activeSessionId, childrenByParent],
  );

  return {
    storeAgents,
    rootSessions,
    childrenByParent,
    agentSessionsByAgentId,
    regularSessions,
    filteredAgents,
    sortedSessions,
    groupedSessions,
    expandedParents,
    toggleExpanded,
    isSessionOrChildActive,
  };
}

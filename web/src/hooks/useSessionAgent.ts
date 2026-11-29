/**
 * useSessionAgent — resolves a CustomAgent for a session.
 *
 * Resolution order:
 *  1. Server-side pivot (session.agents[]) → lookup in agentStore
 *  2. Legacy agentConfig JSON blob → lookup in agentStore by agentId || id
 *  3. Migration-fail fallback → if agent not found in store, parse agentConfig
 *     inline to build a minimal "ghost" agent so UI still renders name/avatar/role.
 *
 * Returns { agent, avatarUrl } — both undefined for non-agent sessions.
 * Reactive: re-renders when agents are created/renamed/deleted.
 */

'use client';

import { useMemo } from 'react';
import { useAgentStore } from '@/store/agentStore';
import { getAgentAvatarFromAgent, getAgentAvatar } from '@/lib/agentAvatars';
import type { CustomAgent, SessionAgent } from '@shadow/shared';

interface SessionLike {
  agentConfig?: string;
  agents?: SessionAgent[];
}

interface SessionAgentResult {
  /** Resolved agent (full if in store, ghost if migration-fail fallback) */
  agent: CustomAgent | undefined;
  /** Avatar URL ready for <img src> */
  avatarUrl: string | undefined;
}

/**
 * Parse agentConfig JSON safely, returning null on failure.
 */
function parseAgentConfig(raw: string | undefined): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Build a minimal "ghost" CustomAgent from the agentConfig JSON blob.
 * This covers the scenario where migration failed (server unreachable, etc.)
 * and the agent doesn't exist in the store yet, but we still have the
 * inline data baked into the session.
 */
function buildGhostAgent(config: Record<string, unknown>): CustomAgent | null {
  const name = config.name as string | undefined;
  if (!name) return null; // can't render anything without a name

  return {
    id: (config.agentId as string) || (config.id as string) || 'ghost',
    name,
    role: (config.role as string) || '',
    emoji: (config.emoji as string) || '',
    avatar: (config.avatar as string) || undefined,
    tone: (config.tone as string) || undefined,
    behavior: '', // not needed for display
    skillSlugs: [],
    createdAt: 0,
  } as CustomAgent;
}

export function useSessionAgent(session: SessionLike | undefined): SessionAgentResult {
  // Reactive subscription — re-renders when agents change (create/rename/delete)
  const agents = useAgentStore((s) => s.agents);

  return useMemo(() => {
    const none: SessionAgentResult = { agent: undefined, avatarUrl: undefined };
    if (!session) return none;

    // --- Path 1: Server-side pivot (Wave 1+) ---
    if (session.agents?.length) {
      const pivotAgentId = session.agents[0].agentId;
      const found = agents.find((a) => a.id === pivotAgentId);
      if (found) {
        return { agent: found, avatarUrl: getAgentAvatarFromAgent(found) };
      }
      // Pivot exists but agent not in store — fall through to agentConfig fallback
    }

    // --- Path 2: Legacy agentConfig JSON blob ---
    const config = parseAgentConfig(session.agentConfig);
    if (config) {
      const aid = (config.agentId as string) || (config.id as string);
      if (aid) {
        const found = agents.find((a) => a.id === aid);
        if (found) {
          return { agent: found, avatarUrl: getAgentAvatarFromAgent(found) };
        }
      }

      // --- Path 3: Migration-fail fallback ---
      // Agent not in store (migration failed or agent was deleted).
      // Build a "ghost" from the inline config so UI still works.
      const ghost = buildGhostAgent(config);
      if (ghost) {
        const avatarUrl = ghost.avatar || getAgentAvatar(ghost.role);
        return { agent: ghost, avatarUrl };
      }
    }

    return none;
  }, [session, agents]);
}

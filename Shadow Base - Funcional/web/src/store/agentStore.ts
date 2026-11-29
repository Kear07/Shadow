"use client";
/**
 * Agent Store — HTTP client over ghost-server Agent API.
 *
 * Wave 1: Agents are first-class server entities. This store is a thin cache
 * that fetches from and mutates via the REST API. No localStorage persistence.
 *
 * Endpoints consumed:
 *   GET    /agent             — list agents (active only by default)
 *   POST   /agent             — create or upsert agent
 *   GET    /agent/{id}        — get single agent
 *   PATCH  /agent/{id}        — partial update
 *   DELETE /agent/{id}        — permanent delete (hard delete)
 *   POST   /agent/{id}/session — create session linked to agent via pivot
 *   POST   /agent/migrate     — bulk upsert from localStorage migration
 */

import { create } from "zustand";
import type {
  CustomAgent,
  CreateAgentRequest,
  UpdateAgentRequest,
  CreateAgentSessionResponse,
  MigrateAgentsResponse,
  SessionAgent,
} from "@shadow/shared";

// ─── Config ──────────────────────────────────────────────────────────────────

const GHOST_URL =
  process.env.NEXT_PUBLIC_GHOST_URL || "http://127.0.0.1:4080";

const LEGACY_STORAGE_KEY = "shadow-agents";

function agentUrl(path: string, params?: Record<string, string>): string {
  const url = new URL(`${GHOST_URL}${path}`);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      url.searchParams.set(k, v);
    }
  }
  return url.toString();
}

// ─── Types ───────────────────────────────────────────────────────────────────

interface AgentState {
  agents: CustomAgent[];
  isLoading: boolean;
  hasFetched: boolean;
  /** Descrição livre digitada no EmptyState, passada para o AgentCreationForm */
  pendingAgentDescription: string;
  /** Role label de um agente pré-definido selecionado no EmptyState */
  pendingPreset: string | null;
  /** True while AI generation is pending — used by AgentCreationForm to show loader on first frame */
  pendingGeneration: boolean;
  /** Full agent data for duplication — opens form in create mode but pre-filled */
  pendingDuplicateAgent: CustomAgent | null;
  /** Agent ID being edited — when set, AgentCreationForm opens in edit mode */
  editingAgentId: string | null;

  // Actions
  setPendingAgentDescription: (description: string) => void;
  setPendingPreset: (role: string | null) => void;
  setPendingGeneration: (generating: boolean) => void;
  setPendingDuplicateAgent: (agent: CustomAgent | null) => void;
  setEditingAgent: (id: string | null) => void;
  fetchAgents: () => Promise<void>;
  createAgent: (data: CreateAgentRequest) => Promise<CustomAgent>;
  updateAgent: (id: string, data: UpdateAgentRequest) => Promise<CustomAgent>;
  /** Permanently delete an agent. */
  deleteAgent: (id: string) => Promise<void>;
  getAgent: (id: string) => CustomAgent | undefined;
  /** Resolve agent for a session — checks agents[] pivot, falls back to agentConfig JSON */
  getAgentForSession: (agentConfig?: string, agents?: SessionAgent[]) => CustomAgent | undefined;
  createAgentSession: (agentId: string, title?: string) => Promise<CreateAgentSessionResponse>;
  /** One-shot migration: move agents from localStorage to server */
  migrateLocalAgents: () => Promise<void>;
}

// ─── Store ───────────────────────────────────────────────────────────────────

export const useAgentStore = create<AgentState>()((set, get) => ({
  agents: [],
  isLoading: false,
  hasFetched: false,
  pendingAgentDescription: "",
  pendingPreset: null,
  pendingGeneration: false,
  pendingDuplicateAgent: null,
  editingAgentId: null,

  setPendingAgentDescription: (description) => set({ pendingAgentDescription: description }),
  setPendingPreset: (role) => set({ pendingPreset: role }),
  setPendingGeneration: (generating) => set({ pendingGeneration: generating }),
  setPendingDuplicateAgent: (agent) => set({ pendingDuplicateAgent: agent }),
  setEditingAgent: (id) => set({ editingAgentId: id }),

  fetchAgents: async () => {
    set({ isLoading: true });
    try {
      const res = await fetch(agentUrl("/agent"));
      if (!res.ok) {
        console.error("[AgentStore] Failed to fetch agents:", res.status);
        return;
      }
      const agents: CustomAgent[] = await res.json();
      set({ agents, hasFetched: true });
    } catch (err) {
      console.error("[AgentStore] Error fetching agents:", err);
    } finally {
      set({ isLoading: false });
    }
  },

  createAgent: async (data) => {
    const res = await fetch(agentUrl("/agent"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const err = await res.text();
      throw new Error(`Failed to create agent: ${err}`);
    }
    const agent: CustomAgent = await res.json();
    set((state) => ({
      agents: [
        // Upsert: replace if exists, otherwise append
        ...state.agents.filter((a) => a.id !== agent.id),
        agent,
      ],
    }));
    return agent;
  },

  updateAgent: async (id, data) => {
    const res = await fetch(agentUrl(`/agent/${encodeURIComponent(id)}`), {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const err = await res.text();
      throw new Error(`Failed to update agent: ${err}`);
    }
    const updated: CustomAgent = await res.json();
    set((state) => ({
      agents: state.agents.map((a) => (a.id === id ? updated : a)),
    }));
    return updated;
  },

  deleteAgent: async (id) => {
    const res = await fetch(agentUrl(`/agent/${encodeURIComponent(id)}`), {
      method: "DELETE",
    });
    if (!res.ok) {
      const err = await res.text();
      throw new Error(`Failed to delete agent: ${err}`);
    }
    set((state) => ({
      agents: state.agents.filter((a) => a.id !== id),
    }));
  },

  getAgent: (id) => get().agents.find((a) => a.id === id),

  /** @deprecated Use `useSessionAgent` hook or `resolveSessionAgent` helper instead. */
  getAgentForSession: (agentConfig, agents) => {
    // Path 1: server-side pivot (Wave 1+)
    if (agents && agents.length > 0) {
      return get().agents.find((a) => a.id === agents[0].agentId);
    }
    // Path 2: legacy agentConfig JSON blob
    if (agentConfig) {
      try {
        const config = JSON.parse(agentConfig);
        const aid = config.agentId || config.id;
        if (aid) {
          return get().agents.find((a) => a.id === aid);
        }
      } catch {
        // not valid JSON — ignore
      }
    }
    return undefined;
  },

  createAgentSession: async (agentId, title) => {
    const res = await fetch(agentUrl(`/agent/${encodeURIComponent(agentId)}/session`), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title }),
    });
    if (!res.ok) {
      const err = await res.text();
      throw new Error(`Failed to create agent session: ${err}`);
    }
    return await res.json() as CreateAgentSessionResponse;
  },

  migrateLocalAgents: async () => {
    // Check for legacy localStorage data
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(LEGACY_STORAGE_KEY);
    } catch {
      // SSR or no localStorage — nothing to migrate
      return;
    }

    if (!raw) return;

    let legacyData: { state?: { agents?: CustomAgent[] } };
    try {
      legacyData = JSON.parse(raw);
    } catch {
      // Corrupt data — remove and move on
      localStorage.removeItem(LEGACY_STORAGE_KEY);
      return;
    }

    const agents = legacyData?.state?.agents;
    if (!agents || agents.length === 0) {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
      return;
    }

    // Bulk upsert to server
    try {
      const res = await fetch(agentUrl("/agent/migrate"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          agents.map((a) => ({
            id: a.id,
            name: a.name,
            role: a.role,
            emoji: a.emoji,
            avatar: a.avatar,
            tone: a.tone,
            behavior: a.behavior,
            skillSlugs: a.skillSlugs,
          })),
        ),
      });

      if (!res.ok) {
        console.error("[AgentStore] Migration failed:", res.status);
        // Don't remove localStorage — retry next time
        return;
      }

      const result: MigrateAgentsResponse = await res.json();
      console.info(
        `[AgentStore] Migration complete: ${result.created} created, ${result.updated} updated`,
      );

      // Success — remove legacy storage
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch (err) {
      console.error("[AgentStore] Migration error:", err);
      // Don't remove localStorage — retry next time
    }
  },
}));

/**
 * Agent Presets — fetched from ghost-server API.
 *
 * Sources (server-side, in priority order):
 *  1. Disk overrides — {dataDir}/agents/*.json (future S3 pipeline target)
 *  2. Embedded defaults — bundled in the binary
 *
 * Pattern:
 * - On first call, fetches from GET /agent/presets
 * - In-memory cache avoids redundant network calls within the same session
 * - Caller can force a reload via reloadAgentPresets() → POST /agent/presets/reload
 */

import type { BehaviorSliders, CustomAgent } from "@shadow/shared";

const GHOST_URL =
  process.env.NEXT_PUBLIC_GHOST_URL || "http://127.0.0.1:4080";

export interface AgentPreset {
  /** Role label — matches SPECIALTIES key and agentAvatars map */
  role: string;
  /** Creative AI-generated name */
  name: string;
  /** Emoji for the agent */
  emoji?: string;
  /** Avatar image path or filename */
  avatar?: string;
  /** Short description of what the agent does */
  summary: string;
  /** Detailed behavior instructions in Markdown */
  behavior: string;
  /** @deprecated Kept for backward compat. New agents use sliders. */
  tone?: CustomAgent["tone"];
  /** Behavioral slider overrides — only non-default (≠3) values */
  sliders?: Partial<BehaviorSliders>;
}

// ── In-memory cache ────────────────────────────────────────────────────────

let cachedPresets: AgentPreset[] | null = null;
let fetchPromise: Promise<AgentPreset[]> | null = null;

/**
 * Fetch all agent presets from the ghost-server.
 * Returns cached data if available, otherwise fetches from the API.
 * Multiple concurrent callers share the same in-flight request.
 */
export async function fetchAgentPresets(): Promise<AgentPreset[]> {
  if (cachedPresets) return cachedPresets;

  // Deduplicate concurrent calls
  if (fetchPromise) return fetchPromise;

  fetchPromise = (async () => {
    try {
      const res = await fetch(`${GHOST_URL}/agent/presets`);
      if (!res.ok) {
        console.warn(`[agentPresets] GET /agent/presets failed: ${res.status}`);
        return [];
      }
      const data: AgentPreset[] = await res.json();
      cachedPresets = data;
      return data;
    } catch (err) {
      console.warn("[agentPresets] fetch failed:", err);
      return [];
    } finally {
      fetchPromise = null;
    }
  })();

  return fetchPromise;
}

/**
 * Get a preset by role from the in-memory cache.
 * Returns undefined if not cached yet or role not found.
 * Call fetchAgentPresets() first to populate the cache.
 */
export function getAgentPreset(role: string): AgentPreset | undefined {
  return cachedPresets?.find((p) => p.role === role);
}

/**
 * Re-read presets from disk on the server, then reload the client cache.
 * Useful after dropping new JSON files into {dataDir}/agents/.
 */
export async function reloadAgentPresets(): Promise<AgentPreset[]> {
  try {
    await fetch(`${GHOST_URL}/agent/presets/reload`, { method: "POST" });
  } catch {
    // reload is best-effort — still re-fetch current state
  }
  cachedPresets = null;
  return fetchAgentPresets();
}

/**
 * Invalidate the in-memory cache so the next fetchAgentPresets() hits the API.
 */
export function invalidatePresetCache(): void {
  cachedPresets = null;
  fetchPromise = null;
}

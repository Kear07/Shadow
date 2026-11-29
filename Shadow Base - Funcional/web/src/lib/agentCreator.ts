/**
 * Agent Creator — calls POST /agent/generate to convert a free-form description
 * into a structured agent configuration via LLM.
 */

import type { GenerateAgentResponse, BehaviorSliders } from "@shadow/shared";
import { resolveAvatarKeyword } from "./agentAvatars";

const GHOST_URL =
  process.env.NEXT_PUBLIC_GHOST_URL || "http://127.0.0.1:4080";

export interface GeneratedAgent {
  name: string;
  role: string;
  emoji: string;
  avatar: string;
  summary: string;
  behavior: string;
  /** Behavioral slider overrides (only non-default values) */
  sliders?: Partial<BehaviorSliders>;
}

/**
 * Generate an agent configuration from a free-form description.
 * Calls the ghost-server POST /agent/generate endpoint which uses the
 * AGENT-CREATOR.md system prompt + the provided or default LLM provider.
 *
 * @throws Error if the request fails or the LLM returns unparseable output.
 */
export async function generateAgentFromDescription(
  description: string,
  signal?: AbortSignal,
  model?: { providerID: string; modelID: string },
): Promise<GeneratedAgent> {
  const res = await fetch(`${GHOST_URL}/agent/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      description,
      ...(model?.providerID ? { providerID: model.providerID } : {}),
      ...(model?.modelID ? { modelID: model.modelID } : {}),
    }),
    signal,
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Agent generation failed: ${text}`);
  }

  const data: GenerateAgentResponse = await res.json();

  // Handle case where LLM returned raw text instead of parsed JSON
  if (data.error && data.raw) {
    // Try to extract JSON from the raw response
    const jsonStart = data.raw.indexOf('{');
    const jsonEnd = data.raw.lastIndexOf('}');
    if (jsonStart >= 0 && jsonEnd > jsonStart) {
      const jsonCandidate = data.raw.slice(jsonStart, jsonEnd + 1);
      try {
        const parsed = JSON.parse(jsonCandidate);
        return {
          name: parsed.name || "Novo Agente",
          role: parsed.role || "Assistente Geral",
          emoji: parsed.emoji || "🤖",
          avatar: resolveAvatarKeyword(parsed.avatar || "general-assistant"),
          summary: parsed.summary || "",
          behavior: parsed.behavior || "",
          sliders: parsed.sliders || undefined,
        };
      } catch {
        // Fall through to error
      }
    }
    throw new Error("LLM returned unparseable response");
  }

  return {
    name: data.name || "Novo Agente",
    role: data.role || "Assistente Geral",
    emoji: data.emoji || "🤖",
    avatar: resolveAvatarKeyword(data.avatar || "general-assistant"),
    summary: data.summary || "",
    behavior: data.behavior || "",
    sliders: data.sliders || undefined,
  };
}

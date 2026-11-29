/**
 * Agent Markdown Import/Export — converts between agent data and
 * markdown with YAML frontmatter, matching the shadow-agents format.
 *
 * Supports two levels:
 *   1. Full CustomAgent export (Settings → Agents → Export)
 *   2. AgentPreset export (simpler, used internally for presets)
 *
 * Full format:
 *   ---
 *   name: "Agent Name"
 *   role: "Role"
 *   emoji: "🏛️"
 *   avatar: "18-software-architect.png"
 *   tone: formal
 *   summary: >
 *     Short description.
 *   skillSlugs:
 *     - code-review
 *     - testing
 *   memoryPolicy: recent
 *   sliders:
 *     critical_rigor: 4
 *   ---
 *
 *   ## Objetivo
 *   Markdown body here...
 */

import { parseAgentMetadata } from "./behaviorSliders";
import type { AgentPreset } from "./agentPresets";
import type { BehaviorSliders } from "@shadow/shared";
import { DEFAULT_BEHAVIOR_SLIDERS } from "@shadow/shared";

// ─── Types ────────────────────────────────────────────────────────────────

/** Data extracted from / fed into a full agent markdown file. */
export interface AgentMarkdownData {
  role: string;
  name: string;
  emoji?: string;
  avatar?: string;
  summary: string;
  behavior?: string;
  tone?: string;
  skillSlugs?: string[];
  memoryPolicy?: string;
  sliders?: Partial<BehaviorSliders>;
}

// ─── Export (full CustomAgent) ────────────────────────────────────────────

/**
 * Export a full CustomAgent to markdown with YAML frontmatter.
 * Includes emoji, skillSlugs, memoryPolicy, tone, and sliders.
 * Only non-default values are emitted for tone, memoryPolicy, and sliders.
 */
/** Emit non-default slider values as YAML. */
function emitSliders(lines: string[], sliders: Partial<BehaviorSliders> | undefined): void {
  if (!sliders) return;
  const nonDefault = Object.entries(sliders).filter(
    ([key, val]) =>
      val !== DEFAULT_BEHAVIOR_SLIDERS[key as keyof BehaviorSliders],
  );
  if (nonDefault.length === 0) return;
  lines.push("sliders:");
  for (const [key, val] of nonDefault) {
    lines.push(`  ${key}: ${val}`);
  }
}

export function exportAgentToMarkdown(agent: {
  role: string;
  name: string;
  emoji?: string;
  avatar?: string;
  summary: string;
  behavior?: string;
  tone?: string;
  skillSlugs?: string[];
  memoryPolicy?: string;
  sliders?: Partial<BehaviorSliders>;
}): string {
  const lines: string[] = ["---"];

  lines.push(`name: ${yamlString(agent.name)}`);
  lines.push(`role: ${yamlString(agent.role)}`);

  if (agent.emoji) lines.push(`emoji: ${yamlString(agent.emoji)}`);

  if (agent.avatar) {
    const filename = agent.avatar.replace(/^\/images\/agents\//, "");
    lines.push(`avatar: ${yamlString(filename)}`);
  }

  if (agent.tone && agent.tone !== "equilibrado") {
    lines.push(`tone: ${yamlString(agent.tone)}`);
  }

  lines.push(`summary: >`);
  const summaryLines = agent.summary.split("\n").map((l) => `  ${l.trimEnd()}`);
  lines.push(...summaryLines);

  if (agent.skillSlugs && agent.skillSlugs.length > 0) {
    lines.push("skillSlugs:");
    for (const slug of agent.skillSlugs) {
      lines.push(`  - ${slug}`);
    }
  }

  // Only emit memoryPolicy if not the default "full"
  if (agent.memoryPolicy && agent.memoryPolicy !== "full") {
    lines.push(`memoryPolicy: ${yamlString(agent.memoryPolicy)}`);
  }

  // Only include sliders with non-default values
  emitSliders(lines, agent.sliders);

  lines.push("---");

  if (agent.behavior?.trim()) {
    lines.push("");
    lines.push(agent.behavior.trim());
  }

  return lines.join("\n") + "\n";
}

// ─── Download helper (used by sidebar + settings) ───────────────────────

/**
 * Export a CustomAgent as a .md file download.
 * Shared by AgentsTabContentV2 (sidebar) and AgentsTab (settings).
 */
export function downloadAgentAsMarkdown(agent: {
  name: string;
  role?: string;
  emoji?: string;
  avatar?: string;
  tone?: string;
  behavior?: string;
  skillSlugs?: string[];
  memoryPolicy?: string;
  metadata?: string;
}): void {
  const meta = parseAgentMetadata(agent.metadata);
  const sliders = meta?.sliders;

  const md = exportAgentToMarkdown({
    name: agent.name,
    role: agent.role || "",
    emoji: agent.emoji || undefined,
    avatar: agent.avatar || undefined,
    tone: agent.tone || undefined,
    summary: meta?.summary || agent.role || "",
    behavior: agent.behavior || undefined,
    skillSlugs: agent.skillSlugs?.length ? agent.skillSlugs : undefined,
    memoryPolicy: agent.memoryPolicy || undefined,
    sliders: sliders || undefined,
  });

  const blob = new Blob([md], { type: "text/markdown" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `agent-${agent.name.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-")}.md`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ─── Export (AgentPreset — simpler) ───────────────────────────────────────

/**
 * Export an AgentPreset to markdown with YAML frontmatter.
 * Simpler version: only role, name, avatar, summary, sliders, behavior.
 */
export function exportPresetToMarkdown(preset: {
  role: string;
  name: string;
  avatar?: string;
  summary: string;
  behavior?: string;
  sliders?: Partial<BehaviorSliders>;
}): string {
  const lines: string[] = ["---"];

  lines.push(`role: ${yamlString(preset.role)}`);
  lines.push(`name: ${yamlString(preset.name)}`);

  if (preset.avatar) {
    const filename = preset.avatar.replace(/^\/images\/agents\//, "");
    lines.push(`avatar: ${yamlString(filename)}`);
  }

  lines.push(`summary: >`);
  const summaryLines = preset.summary.split("\n").map((l) => `  ${l.trimEnd()}`);
  lines.push(...summaryLines);

  if (preset.sliders) {
    const nonDefault = Object.entries(preset.sliders).filter(
      ([key, val]) =>
        val !== DEFAULT_BEHAVIOR_SLIDERS[key as keyof BehaviorSliders],
    );

    if (nonDefault.length > 0) {
      lines.push("sliders:");
      for (const [key, val] of nonDefault) {
        lines.push(`  ${key}: ${val}`);
      }
    }
  }

  lines.push("---");

  if (preset.behavior?.trim()) {
    lines.push("");
    lines.push(preset.behavior.trim());
  }

  return lines.join("\n") + "\n";
}

// ─── Import ──────────────────────────────────────────────────────────────

/**
 * Import an agent from markdown with YAML frontmatter.
 * Returns AgentMarkdownData with all supported fields.
 * Backward-compatible: old files without emoji/skillSlugs/etc still parse fine.
 */
export function importAgentFromMarkdown(md: string): AgentMarkdownData {
  const content = md.trim();

  if (!content.startsWith("---")) {
    throw new Error("Formato inválido: falta frontmatter YAML (---)");
  }

  // Find closing ---
  const rest = content.slice(3);
  const closingIdx = rest.indexOf("\n---");
  if (closingIdx < 0) {
    throw new Error("Formato inválido: falta fechamento do frontmatter (---)");
  }

  const fmRaw = rest.slice(0, closingIdx);
  const body = rest.slice(closingIdx + 4).trim();

  // Simple YAML parser for our known structure
  const fm = parseSimpleYaml(fmRaw);

  if (!fm.role) throw new Error("Campo obrigatório ausente: role");
  if (!fm.name) throw new Error("Campo obrigatório ausente: name");
  if (!fm.summary) throw new Error("Campo obrigatório ausente: summary");

  const result: AgentMarkdownData = {
    role: fm.role,
    name: fm.name,
    summary: fm.summary.trim(),
    behavior: body || undefined,
  };

  if (fm.emoji) result.emoji = fm.emoji;
  if (fm.avatar) {
    // Restore /images/agents/ prefix if it's just a filename (export strips the prefix)
    result.avatar = fm.avatar.startsWith("/") ? fm.avatar : `/images/agents/${fm.avatar}`;
  }
  if (fm.tone) result.tone = fm.tone;
  if (fm.skillSlugs && fm.skillSlugs.length > 0) result.skillSlugs = fm.skillSlugs;
  if (fm.memoryPolicy) result.memoryPolicy = fm.memoryPolicy;
  if (fm.sliders) result.sliders = fm.sliders;

  return result;
}

// ─── YAML helpers ────────────────────────────────────────────────────────

/** Escape a string for YAML — wrap in quotes if it contains special chars */
function yamlString(s: string): string {
  if (/[:#{}[\],&*?|>!%@`]/.test(s) || s.includes('"') || s.includes("'")) {
    return `"${s.replaceAll('\\', "\\\\").replaceAll('"', '\\"')}"`;
  }
  return `"${s}"`;
}

/** Parsed frontmatter shape — all optional since we validate after. */
interface ParsedFrontmatter {
  role?: string;
  name?: string;
  emoji?: string;
  avatar?: string;
  summary?: string;
  tone?: string;
  skillSlugs?: string[];
  memoryPolicy?: string;
  sliders?: Partial<BehaviorSliders>;
}

/** Read a YAML block scalar (> or |) from lines starting at index i */
function readBlockScalar(lines: string[], startIdx: number): { value: string; nextIdx: number } {
  const blockLines: string[] = [];
  let i = startIdx;
  while (i < lines.length && (lines[i].startsWith("  ") || lines[i].trim() === "")) {
    blockLines.push(lines[i].replace(/^ {2}/, ""));
    i++;
  }
  return { value: blockLines.join("\n").trim(), nextIdx: i };
}

/** Read a YAML list (- item) from lines starting at index i */
function readYamlList(lines: string[], startIdx: number): { items: string[]; nextIdx: number } {
  const items: string[] = [];
  let i = startIdx;
  while (i < lines.length && /^ +- /.test(lines[i])) {
    const itemMatch = /^ {1,8}- {1,4}(.+)$/.exec(lines[i]);
    if (itemMatch) items.push(itemMatch[1].trim().replace(/^["'](.*)["']$/, "$1"));
    i++;
  }
  return { items, nextIdx: i };
}

/** Read a YAML slider map (indented key: number) from lines starting at index i */
function readSliderMap(lines: string[], startIdx: number): { sliders: Partial<BehaviorSliders>; nextIdx: number } {
  const sliders: Partial<BehaviorSliders> = {};
  let i = startIdx;
  while (i < lines.length && lines[i].startsWith("  ")) {
    const match = /^\s+(\w+)\s*:\s*(\d+)/.exec(lines[i]);
    if (match) {
      const val = Number.parseInt(match[2], 10);
      if (val >= 1 && val <= 5) sliders[match[1] as keyof BehaviorSliders] = val;
    }
    i++;
  }
  return { sliders, nextIdx: i };
}

/** Map of scalar frontmatter keys to result fields */
const SCALAR_KEY_MAP: Record<string, keyof ParsedFrontmatter> = {
  role: "role", name: "name", emoji: "emoji", avatar: "avatar",
  summary: "summary", tone: "tone", memoryPolicy: "memoryPolicy",
};

/**
 * Minimal YAML parser — handles the flat + one-level-nested structure we use.
 * Supports: string values, block scalars (> and |), YAML lists (- item),
 * and nested key: number maps (sliders).
 * No external YAML library needed.
 */
function parseSimpleYaml(raw: string): ParsedFrontmatter {
  const result: ParsedFrontmatter = {};
  const lines = raw.split("\n");
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }

    const kvMatch = /^(\w[\w-]*)\s*:\s?(.+)$/.exec(line) ?? /^(\w[\w-]*)\s*:\s*$/.exec(line);
    if (!kvMatch) { i++; continue; }

    i = parseYamlEntry(lines, i, kvMatch[1], kvMatch[2]?.trim() ?? "", result);
  }

  return result;
}

/** Parse a single YAML key-value entry and update result. Returns next line index. */
function parseYamlEntry(
  lines: string[],
  currentIdx: number,
  key: string,
  rawValue: string,
  result: ParsedFrontmatter,
): number {
  let value = rawValue;
  let nextIdx = currentIdx + 1;

  // Handle YAML block scalar (> or |)
  if (value === ">" || value === "|") {
    const block = readBlockScalar(lines, nextIdx);
    value = block.value;
    nextIdx = block.nextIdx;
  }

  // Strip quotes from simple values
  value = value.replace(/^["'](.*)["']$/, "$1");

  // Scalar keys
  const scalarField = SCALAR_KEY_MAP[key];
  if (scalarField) {
    (result as Record<string, string>)[scalarField] = value;
    return nextIdx;
  }

  // Collection keys
  if (key === "skillSlugs") {
    const { items, nextIdx: listEnd } = readYamlList(lines, nextIdx);
    if (items.length > 0) result.skillSlugs = items;
    return listEnd;
  }
  if (key === "sliders") {
    const { sliders, nextIdx: sliderEnd } = readSliderMap(lines, nextIdx);
    if (Object.keys(sliders).length > 0) result.sliders = sliders;
    return sliderEnd;
  }

  return nextIdx;
}

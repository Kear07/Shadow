"use client";

import { cn } from "@/lib/utils";
import type { SkillSourceTool } from "@/store/skillsStore";

/**
 * Visual config per source tool — color classes and short labels.
 * Colors are subtle/muted via Tailwind opacity and low-contrast backgrounds.
 */
const SOURCE_TOOL_CONFIG: Record<
  SkillSourceTool,
  { label: string; abbr: string; dot: string; bg: string; text: string }
> = {
  ghost:     { label: "Shadow",   abbr: "shd", dot: "bg-blue-400",    bg: "bg-blue-500/10",    text: "text-blue-400" },
  claude:   { label: "Claude",   abbr: "cld", dot: "bg-orange-400",  bg: "bg-orange-500/10",  text: "text-orange-400" },
  cursor:   { label: "Cursor",   abbr: "cur", dot: "bg-green-400",   bg: "bg-green-500/10",   text: "text-green-400" },
  agents:   { label: "Agents",   abbr: "agt", dot: "bg-gray-400",    bg: "bg-gray-500/10",    text: "text-gray-400" },
  openai:   { label: "OpenAI",   abbr: "oai", dot: "bg-emerald-400", bg: "bg-emerald-500/10", text: "text-emerald-400" },
  copilot:  { label: "Copilot",  abbr: "cop", dot: "bg-sky-400",     bg: "bg-sky-500/10",     text: "text-sky-400" },
  windsurf: { label: "Windsurf", abbr: "wnd", dot: "bg-purple-400",  bg: "bg-purple-500/10",  text: "text-purple-400" },
  other:    { label: "",         abbr: "",    dot: "bg-transparent",  bg: "bg-transparent",    text: "text-transparent" },
};

/** Returns config for a source tool, defaults to "other" for unknown values */
export function getSourceToolConfig(tool?: string) {
  if (!tool) return null;
  return SOURCE_TOOL_CONFIG[tool as SkillSourceTool] ?? SOURCE_TOOL_CONFIG.other;
}

/**
 * Full badge with label — used in SkillsTab settings panel.
 * Shows "wolf", "claude", etc. with colored background.
 */
export function SourceToolBadge({
  tool,
  className,
}: Readonly<{
  tool?: string;
  className?: string;
}>) {
  const config = getSourceToolConfig(tool);
  if (!config) return null;

  return (
    <span
      className={cn(
        "text-xs font-medium px-1.5 py-0.5 rounded",
        config.bg,
        config.text,
        className,
      )}
    >
      {config.label}
    </span>
  );
}

/**
 * Compact dot indicator — used in SkillSelector dropdown.
 * Tiny colored dot with optional 3-letter abbreviation on hover.
 */
export function SourceToolDot({
  tool,
  showAbbr = false,
  className,
}: Readonly<{
  tool?: string;
  showAbbr?: boolean;
  className?: string;
}>) {
  const config = getSourceToolConfig(tool);
  if (!config) return null;

  return (
    <span
      className={cn("inline-flex items-center gap-0.5 shrink-0", className)}
      title={config.label}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full", config.dot)} />
      {showAbbr && (
        <span className={cn("text-xs font-medium", config.text)}>
          {config.abbr}
        </span>
      )}
    </span>
  );
}

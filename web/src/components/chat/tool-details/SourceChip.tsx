"use client";

import { cn } from "@/lib/utils";
import type { ToolSource } from "../utils";
import { SOURCE_CHIP_STYLES, SOURCE_CATEGORY_ICONS } from "./constants";

/** Chip compacta indicando a origem de uma ferramenta (MCP, Skill, Terminal, etc.)
 *  - `hideIcon`: quando true, renderiza só o label (badge de nome), sem ícone
 *  - Label textual aparece apenas se `source.showBadge !== false`
 */
export function SourceChip({ source, className, hideIcon }: Readonly<{ source: ToolSource | null; className?: string; hideIcon?: boolean }>) {
  if (!source) return null;
  const Icon = !hideIcon && source.category ? SOURCE_CATEGORY_ICONS[source.category] : null;
  const showLabel = source.showBadge !== false;
  // Se não vai mostrar nada (icon oculto + sem label), não renderiza
  if (!Icon && !showLabel) return null;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 rounded px-1 py-px text-xs font-medium border leading-tight shrink-0",
        SOURCE_CHIP_STYLES[source.variant],
        className,
      )}
      title={source.label}
    >
      {Icon && <Icon className="h-2.5 w-2.5" />}
      {showLabel && <span>{source.label}</span>}
    </span>
  );
}

/**
 * Popover universal que aparece quando o usuário digita "/" no ChatInput.
 *
 * DS contract:
 * - rounded-lg, bg-popover, border-border, shadow-xl
 * - DropdownRow para cada item (selected = bg-primary/10)
 * - SidebarGroupHeader para seções (quando múltiplas)
 * - Kbd component para atalhos
 * - Cores semânticas: success (prompts), warning (skills/MCP), info (files), accent (folders)
 */

import { memo, useMemo } from "react";
import { cn } from "@/lib/utils";
import {
  Zap,
  Plug,
  MessageSquare,
  FileText,
  FolderOpen,
  Search,
} from "lucide-react";
import { DropdownRow, Kbd, SectionHeader, Spinner } from "@/design-system";
import type { SkillItem, SkillItemKind, SkillSection } from "./useSkillPopover";
import { inferSkillSection } from "./useSkillPopover";

// ─── Visual config per kind ──────────────────────────────────────────────────

const KIND_CONFIG: Record<
  SkillItemKind,
  { icon: React.ComponentType<{ className?: string }>; color: string; bg: string; label: string }
> = {
  "quick-prompt": { icon: MessageSquare, color: "text-success",         bg: "bg-success/15",         label: "Prompt" },
  skill:          { icon: Zap,           color: "text-warning",         bg: "bg-warning/15",         label: "Skill" },
  mcp:            { icon: Plug,          color: "text-warning",         bg: "bg-warning/15",         label: "MCP" },
  file:           { icon: FileText,      color: "text-info",            bg: "bg-info/15",            label: "Arquivo" },
  folder:         { icon: FolderOpen,    color: "text-muted-foreground", bg: "bg-muted/30",          label: "Pasta" },
};

const SECTION_ORDER: SkillSection[] = ["quick-prompts", "skills", "mcp", "files"];

const SECTION_LABELS: Record<SkillSection, string> = {
  "quick-prompts": "Prompts Rápidos",
  skills:          "Skills",
  mcp:             "Servidores MCP",
  files:           "Arquivos",
};

// ─── Main component ───────────────────────────────────────────────────────────

interface SkillsPopoverProps {
  filteredSkills: SkillItem[];
  selectedIndex: number;
  onHover: (index: number) => void;
  onSelect: (skill: SkillItem) => void;
  containerRef: React.RefObject<HTMLDivElement | null>;
  loading?: boolean;
}

export const SkillsPopover = memo(function SkillsPopover({
  filteredSkills,
  selectedIndex,
  onHover,
  onSelect,
  containerRef,
  loading = false,
}: SkillsPopoverProps) {
  const sections = useMemo(() => {
    const grouped = new Map<SkillSection, { items: SkillItem[]; startIndex: number }>();
    let idx = 0;
    for (const section of SECTION_ORDER) {
      const sectionItems = filteredSkills.filter(
        (item) => (item.section ?? inferSkillSection(item.kind)) === section,
      );
      if (sectionItems.length > 0) {
        grouped.set(section, { items: sectionItems, startIndex: idx });
        idx += sectionItems.length;
      }
    }
    return grouped;
  }, [filteredSkills]);

  const hasMultipleSections = sections.size > 1;

  return (
    <div
      data-quick-prompts
      role="listbox"
      className={cn(
        "absolute bottom-full left-0 right-0 mb-2 z-30",
        "bg-popover rounded-lg ds-popover overflow-hidden",
        "animate-in fade-in zoom-in-95 duration-100",
      )}
    >
      {/* Header */}
      <div className="px-3 py-2 border-b border-border/50 flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground/60 font-medium">
          Skills &amp; ferramentas — <Kbd>↑↓</Kbd> navegar, <Kbd>Enter</Kbd> selecionar, <Kbd>Esc</Kbd> fechar
        </p>
        <div className="flex items-center gap-1.5 shrink-0">
          {loading && <Spinner size={12} className="text-muted-foreground/40" />}
        </div>
      </div>

      {/* Empty */}
      {filteredSkills.length === 0 && (
        <div className="px-4 py-4 text-center">
          <p className="text-xs text-muted-foreground/50">
            {loading ? "Buscando..." : "Nenhum resultado encontrado"}
          </p>
        </div>
      )}

      {/* Sectioned list */}
      <div ref={containerRef} className="max-h-[340px] overflow-y-auto p-1">
        {Array.from(sections.entries()).map(([section, { items: sectionItems, startIndex }]) => (
          <div key={section}>
            {hasMultipleSections && (
              <div className="flex items-center gap-3 px-3 pt-2 pb-1">
                <SectionHeader size="sm" className="text-muted-foreground/50">
                  {SECTION_LABELS[section]}
                </SectionHeader>
                <div className="flex-1 h-px bg-border/40" />{/* ds-guardrail-ignore — trailing line after SectionHeader */}
              </div>
            )}
            {sectionItems.map((item, i) => {
              const globalIndex = startIndex + i;
              const isSelected = globalIndex === selectedIndex;
              const cfg = KIND_CONFIG[item.kind];
              const Icon = cfg.icon;
              const isFile = item.kind === "file" || item.kind === "folder";
              const isHint = item.slug === "hint:no-directory";

              return (
                <DropdownRow
                  key={`${item.kind}:${item.source}:${item.slug}`}
                  role="option"
                  aria-selected={isSelected}
                  data-selected={isSelected}
                  selected={isSelected}
                  onMouseDown={(e) => { e.preventDefault(); onSelect(item); }}
                  onMouseEnter={() => onHover(globalIndex)}
                  icon={
                    <div className={cn(
                      "h-6 w-6 rounded-md flex items-center justify-center shrink-0",
                      isSelected ? "bg-primary/20" : cfg.bg,
                    )}>
                      <Icon className={cn("h-3.5 w-3.5", isSelected ? "text-primary" : cfg.color)} />
                    </div>
                  }
                  label={item.name}
                  description={item.description}
                  trailing={!isHint ? (
                    <span className={cn(
                      "text-xs px-1.5 py-0.5 rounded-full border shrink-0",
                      isSelected
                        ? "border-primary/30 text-primary/70"
                        : "border-border/40 text-muted-foreground/50",
                    )}>
                      {cfg.label}
                    </span>
                  ) : undefined}
                  className={cn(isFile && "[&_span:first-of-type]:font-mono")}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
});

// ─── SkillsEmptyState ────────────────────────────────────────────────────────

interface SkillsEmptyStateProps {
  searchQuery: string;
}

export const SkillsEmptyState = memo(function SkillsEmptyState({ searchQuery }: SkillsEmptyStateProps) {
  return (
    <div
      data-quick-prompts
      className={cn(
        "absolute bottom-full left-0 right-0 mb-2 z-30",
        "bg-popover rounded-lg ds-popover overflow-hidden",
        "animate-in fade-in zoom-in-95 duration-100",
      )}
    >
      <div className="flex flex-col items-center py-8 gap-2">
        <Search className="h-5 w-5 text-muted-foreground/30" />
        <p className="text-sm text-muted-foreground/50">
          Nenhum resultado para &ldquo;{searchQuery}&rdquo;
        </p>
      </div>
    </div>
  );
});

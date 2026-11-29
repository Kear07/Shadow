"use client";

import { useRef, useEffect, memo } from "react";
import { cn } from "@/lib/utils";
import { Wrench, Plug, ChevronRight, Bot } from "lucide-react";
import { DropdownRow, Kbd, Spinner } from "@/design-system";

// ─── Tipos ────────────────────────────────────────────────────────

/** Tipo de item de mention */
export type MentionType = "agent" | "tool" | "tool-item";

export interface MentionItem {
  type: MentionType;
  id: string;
  label: string;
  description?: string;
  insertValue: string;
  emoji?: string;
  avatarUrl?: string;
  section?: string;
}

interface MentionPopoverProps {
  items: MentionItem[];
  selectedIndex: number;
  loading: boolean;
  onSelect: (item: MentionItem) => void;
  onHover: (index: number) => void;
  serverContext?: string;
}

// ─── Configuração visual por tipo ────────────────────────────────

/** Empty state text for the mention popover */
function mentionEmptyText(loading: boolean, isDrillDown: boolean): string {
  if (loading) return isDrillDown ? "Buscando ferramentas..." : "Buscando...";
  return isDrillDown ? "Nenhuma ferramenta encontrada" : "Nenhum agente encontrado";
}

const TYPE_CONFIG: Record<MentionType, {
  icon: React.ComponentType<{ className?: string }>;
  color: string;
  bg: string;
  label: string;
}> = {
  agent: {
    icon: Bot,
    color: "text-primary",
    bg: "bg-primary/15",
    label: "Agente",
  },
  tool: {
    icon: Plug,
    color: "text-warning",
    bg: "bg-warning/15",
    label: "Servidor MCP",
  },
  "tool-item": {
    icon: Wrench,
    color: "text-info",
    bg: "bg-info/15",
    label: "Ferramenta",
  },
};

/**
 * Popover de autocomplete para @ mentions no ChatInput.
 *
 * DS contract:
 * - rounded-lg, bg-popover, border-border, shadow-xl
 * - DropdownRow para cada item (selected = bg-primary/10)
 * - Kbd component para atalhos
 * - Cores semânticas: primary (agentes), warning (MCP), info (tools)
 */
export const MentionPopover = memo(function MentionPopover({
  items,
  selectedIndex,
  loading,
  onSelect,
  onHover,
  serverContext,
}: MentionPopoverProps) {
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!listRef.current) return;
    const selected = listRef.current.querySelector("[data-selected='true']");
    if (selected) selected.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);

  const isDrillDown = !!serverContext;

  return (
    <div
      data-mention-popover
      role="listbox"
      className={cn(
        "absolute bottom-full left-0 right-0 mb-2 z-30",
        "bg-popover rounded-lg ds-popover overflow-hidden",
        "animate-in fade-in zoom-in-95 duration-100",
      )}
    >
      {/* Header */}
      <div className="px-3 py-2 border-b border-border/50 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          {isDrillDown ? (
            <>
              <span className="text-xs text-muted-foreground/50 font-medium shrink-0">MCP</span>
              <ChevronRight className="h-2.5 w-2.5 text-muted-foreground/40 shrink-0" />
              <span className="text-xs text-warning font-mono font-semibold truncate">{serverContext}</span>
              <ChevronRight className="h-2.5 w-2.5 text-muted-foreground/40 shrink-0" />
              <span className="text-xs text-muted-foreground/60 font-medium">Escolha uma ferramenta</span>
            </>
          ) : (
            <p className="text-xs text-muted-foreground/60 font-medium">
              Agentes — <Kbd>↑↓</Kbd> navegar, <Kbd>Enter</Kbd> selecionar, <Kbd>Esc</Kbd> fechar
            </p>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {isDrillDown && <Kbd>Esc fechar</Kbd>}
          {loading && <Spinner size={12} className="text-muted-foreground/40" />}
        </div>
      </div>

      {/* Empty / Loading */}
      {items.length === 0 && (
        <div className="px-4 py-4 text-center">
          <p className="text-xs text-muted-foreground/50">
            {mentionEmptyText(loading, isDrillDown)}
          </p>
          {!loading && !isDrillDown && (
            <p className="text-xs text-muted-foreground/40 mt-1">
              Crie agentes em Configurações → Agentes
            </p>
          )}
        </div>
      )}

      {/* Lista */}
      <div ref={listRef} className="max-h-60 overflow-y-auto p-1">
        {items.map((item, index) => {
          const cfg = TYPE_CONFIG[item.type];
          const isSelected = index === selectedIndex;
          const isAgent = item.type === "agent";
          const isServer = item.type === "tool";

          return (
            <DropdownRow
              key={item.id}
              role="option"
              aria-selected={isSelected}
              data-selected={isSelected}
              selected={isSelected}
              onMouseDown={(e) => { e.preventDefault(); onSelect(item); }}
              onMouseEnter={() => onHover(index)}
              icon={
                <MentionIcon item={item} isSelected={isSelected} cfg={cfg} />
              }
              label={item.label}
              description={item.description}
              trailing={
                <>
                  <span className={cn(
                    "text-xs px-1.5 py-0.5 rounded-full border shrink-0",
                    isSelected
                      ? "border-primary/30 text-primary/70"
                      : "border-border/40 text-muted-foreground/50",
                  )}>
                    {cfg.label}
                  </span>
                  {isServer && (
                    <ChevronRight className={cn(
                      "h-3.5 w-3.5 shrink-0",
                      isSelected ? "text-primary/70" : "text-muted-foreground/30",
                    )} />
                  )}
                </>
              }
              className={cn(
                !isAgent && "[&_span:first-of-type]:font-mono",
                isSelected && "[&_span:first-of-type]:text-primary",
              )}
            />
          );
        })}
      </div>
    </div>
  );
});

// ─── MentionIcon ──────────────────────────────────────────────────

interface MentionIconProps {
  item: MentionItem;
  isSelected: boolean;
  cfg: (typeof TYPE_CONFIG)[MentionType];
}

function MentionIcon({ item, isSelected, cfg }: Readonly<MentionIconProps>) {
  const isAgent = item.type === "agent";

  if (isAgent && item.avatarUrl) {
    return (
      <img
        src={item.avatarUrl}
        alt={item.label}
        className={cn(
          "h-6 w-6 rounded-full object-cover shrink-0 ring-1",
          isSelected ? "ring-primary/40" : "ring-border/30",
        )}
      />
    );
  }

  if (isAgent && item.emoji) {
    return (
      <div className={cn(
        "h-6 w-6 rounded-md flex items-center justify-center shrink-0 text-sm",
        isSelected ? "bg-primary/20" : cfg.bg,
      )}>
        {item.emoji}
      </div>
    );
  }

  const Icon = cfg.icon;
  return (
    <div className={cn(
      "h-6 w-6 rounded-md flex items-center justify-center shrink-0",
      isSelected ? "bg-primary/20" : cfg.bg,
    )}>
      <Icon className={cn("h-3.5 w-3.5", isSelected ? "text-primary" : cfg.color)} />
    </div>
  );
}

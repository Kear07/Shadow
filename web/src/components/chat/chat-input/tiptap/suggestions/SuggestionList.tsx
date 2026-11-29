"use client";

import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useState,
  useCallback,
  useRef,
  useMemo,
} from "react";
import { cn } from "@/lib/utils";
import {
  Bot, Wrench, Sparkles, Plug, FileText, FolderOpen,
  Zap, FolderSearch, Search, ChevronRight, ArrowLeft,
} from "lucide-react";
import { DropdownRow, IconButton, Kbd, SectionHeader } from "@/design-system";
import type { MentionKind } from "../extensions/mention-node";

// ─── Types ──────────────────────────────────────────────────────────

export interface SuggestionPopupItem {
  id: string;
  label: string;
  kind: MentionKind | "quick-prompt" | "hint";
  description?: string;
  emoji?: string;
  avatarUrl?: string;
  section?: string;
  promptText?: string;
  parentMcpKey?: string;
}

export interface SuggestionListHandle {
  onKeyDown: (props: { event: KeyboardEvent }) => boolean;
}

interface SuggestionListProps {
  items: SuggestionPopupItem[];
  command: (item: SuggestionPopupItem) => void;
  query?: string;
  browsable?: boolean;
}

// ─── Config ─────────────────────────────────────────────────────────

interface KindConfig { icon: React.ElementType; text: string; bg: string }

const KIND_CONFIG: Record<string, KindConfig> = {
  agent:          { icon: Bot,          text: "text-primary",          bg: "bg-primary/10" },
  tool:           { icon: Wrench,       text: "text-info",             bg: "bg-info/10" },
  skill:          { icon: Sparkles,     text: "text-warning",          bg: "bg-warning/10" },
  mcp:            { icon: Plug,         text: "text-warning",          bg: "bg-warning/10" },
  file:           { icon: FileText,     text: "text-info",             bg: "bg-info/10" },
  folder:         { icon: FolderOpen,   text: "text-muted-foreground", bg: "bg-muted/30" },
  "quick-prompt": { icon: Zap,          text: "text-success",          bg: "bg-success/10" },
  hint:           { icon: FolderSearch, text: "text-muted-foreground", bg: "bg-muted/40" },
};
const DEFAULT_CONFIG: KindConfig = KIND_CONFIG.agent;

const SECTION_META: Record<string, { label: string; icon: React.ComponentType<{ className?: string }>; order: number }> = {
  "quick-prompts": { label: "Prompts",  icon: Zap,        order: 0 },
  skills:          { label: "Skills",   icon: Sparkles,   order: 1 },
  mcp:             { label: "MCP",      icon: Plug,       order: 2 },
  agents:          { label: "Agentes",  icon: Bot,        order: 3 },
  files:           { label: "Arquivos", icon: FolderOpen, order: 4 },
};

// ─── DS panel ───────────────────────────────────────────────────────

const PANEL = "bg-popover rounded-lg ds-popover overflow-hidden";

// ─── Sub-components ─────────────────────────────────────────────────

function ItemIcon({ item, isSelected, config }: Readonly<{
  item: SuggestionPopupItem; isSelected: boolean; config: KindConfig;
}>) {
  const Icon = config.icon;
  return (
    <div className={cn(
      "shrink-0 h-5 w-5 rounded-md flex items-center justify-center",
      isSelected ? "bg-primary/20 text-primary" : cn(config.bg, config.text),
    )}>
      {item.avatarUrl ? (
        <img src={item.avatarUrl} alt="" className="h-5 w-5 rounded-full object-cover" />
      ) : null}
      {!item.avatarUrl && item.emoji ? (
        <span className="text-xs leading-none">{item.emoji}</span>
      ) : null}
      {!item.avatarUrl && !item.emoji && (
        <Icon className="h-3 w-3" />
      )}
    </div>
  );
}

function SectionDivider({ label, icon: Icon }: Readonly<{ label: string; icon: React.ComponentType<{ className?: string }> }>) {
  return (
    <div className="flex items-center gap-1.5 px-2.5 pt-2 pb-1 first:pt-1">
      <SectionHeader size="sm" icon={Icon} className="text-muted-foreground/50">
        {label}
      </SectionHeader>
      <div className="flex-1 h-px bg-border/30" />{/* ds-guardrail-ignore — trailing line after SectionHeader */}
    </div>
  );
}

// ─── Main ───────────────────────────────────────────────────────────

export const SuggestionList = forwardRef<SuggestionListHandle, SuggestionListProps>(
  function SuggestionList({ items, command, query = "", browsable = false }, ref) {
    const [selectedIdx, setSelectedIdx] = useState(0);
    // Drill-down: when user enters an MCP server, show its tools
    const [drillDown, setDrillDown] = useState<{ serverKey: string; serverLabel: string } | null>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const prevQueryRef = useRef(query);

    // Reset on query change
    if (prevQueryRef.current !== query) {
      prevQueryRef.current = query;
      setSelectedIdx(0);
      setDrillDown(null);
    }

    // ─── Data ───────────────────────────────────────────────────────

    // Sections for browse mode (grouped flat list)
    const sections = useMemo(() => {
      const map = new Map<string, SuggestionPopupItem[]>();
      for (const item of items) {
        if (item.parentMcpKey) continue; // hide tool children in top level
        const key = item.section ?? item.kind;
        if (!map.has(key)) map.set(key, []);
        map.get(key)!.push(item);
      }
      return [...map.entries()]
        .map(([key, sItems]) => ({ key, meta: SECTION_META[key], items: sItems }))
        .filter((s) => s.meta)
        .sort((a, b) => a.meta.order - b.meta.order);
    }, [items]);

    // Flat list of navigable items (top-level only)
    const flatItems = useMemo(() => {
      const result: SuggestionPopupItem[] = [];
      for (const item of items) {
        if (!item.parentMcpKey) result.push(item);
      }
      return result;
    }, [items]);

    // Tools for drill-down
    const drillDownTools = useMemo(() => {
      if (!drillDown) return [];
      return items.filter((it) => it.parentMcpKey === drillDown.serverKey);
    }, [items, drillDown]);

    // Which MCP servers have tools (for showing chevron)
    const mcpServersWithTools = useMemo(() => {
      const set = new Set<string>();
      for (const item of items) {
        if (item.parentMcpKey) set.add(item.parentMcpKey);
      }
      return set;
    }, [items]);

    // Active list for navigation
    const activeList = drillDown ? drillDownTools : flatItems;
    const activeCount = activeList.length;

    // Clamp selectedIdx
    useEffect(() => {
      if (selectedIdx >= activeCount && activeCount > 0) {
        setSelectedIdx(activeCount - 1);
      }
    }, [activeCount, selectedIdx]);

    // Scroll selected into view
    useEffect(() => {
      const el = listRef.current?.querySelector("[aria-selected='true']");
      (el as HTMLElement)?.scrollIntoView({ block: "nearest" });
    }, [selectedIdx]);

    // ─── Actions ────────────────────────────────────────────────────

    const enterDrillDown = useCallback((item: SuggestionPopupItem) => {
      const serverKey = item.id.replace(/^mcp:/, "");
      setDrillDown({ serverKey, serverLabel: item.label });
      setSelectedIdx(0);
    }, []);

    const exitDrillDown = useCallback(() => {
      setDrillDown(null);
      setSelectedIdx(0);
    }, []);

    const selectCurrent = useCallback(() => {
      const item = activeList[selectedIdx];
      if (!item) return;

      // MCP server with tools → drill down instead of selecting
      if (!drillDown && item.kind === "mcp" && mcpServersWithTools.has(item.id.replace(/^mcp:/, ""))) {
        enterDrillDown(item);
        return;
      }

      command(item);
    }, [activeList, selectedIdx, drillDown, mcpServersWithTools, enterDrillDown, command]);

    // ─── Keyboard ──────────────────────────────────────────────────
    useImperativeHandle(ref, () => ({
      onKeyDown: ({ event }) => {
        const k = event.key;

        if (k === "ArrowUp") {
          event.preventDefault();
          setSelectedIdx(i => i <= 0 ? activeCount - 1 : i - 1);
          return true;
        }
        if (k === "ArrowDown") {
          event.preventDefault();
          setSelectedIdx(i => i >= activeCount - 1 ? 0 : i + 1);
          return true;
        }
        if (k === "Enter" || k === "Tab") {
          if (activeCount === 0) return false;
          event.preventDefault();
          selectCurrent();
          return true;
        }
        if (k === "Escape" || k === "ArrowLeft") {
          if (drillDown) {
            event.preventDefault();
            exitDrillDown();
            return true;
          }
          if (k === "Escape") { event.preventDefault(); return true; }
          return false;
        }
        // ArrowRight on MCP server → drill down
        if (k === "ArrowRight" && !drillDown) {
          const item = activeList[selectedIdx];
          if (item?.kind === "mcp" && mcpServersWithTools.has(item.id.replace(/^mcp:/, ""))) {
            event.preventDefault();
            enterDrillDown(item);
            return true;
          }
        }
        return false;
      },
    }));

    // ─── Empty ─────────────────────────────────────────────────────
    if (items.length === 0) {
      return (
        <div className={cn(PANEL, "p-4 text-center min-w-[240px]")}>
          <Search className="h-4 w-4 mx-auto text-muted-foreground/30 mb-1.5" />
          <span className="text-xs text-muted-foreground/50">Nenhum resultado</span>
        </div>
      );
    }

    // ─── Drill-down: MCP tools ─────────────────────────────────────
    if (drillDown) {
      return (
        <div className={cn(PANEL, "min-w-[280px] max-w-[400px]")}>
          {/* Breadcrumb header */}
          <div className="px-3 py-2 border-b border-border/50 flex items-center gap-2">
            <IconButton
              onClick={exitDrillDown}
              size="xs"
              variant="muted"
              aria-label="Voltar"
              className="bg-muted/50 hover:bg-muted"
            >
              <ArrowLeft className="h-3 w-3" />
            </IconButton>
            <div className="flex items-center gap-1.5 min-w-0">
              <Plug className="h-3 w-3 text-warning shrink-0" />
              <span className="text-sm font-medium text-foreground truncate">
                {drillDown.serverLabel}
              </span>
              <span className="text-xs text-muted-foreground/50">
                · {drillDownTools.length} {drillDownTools.length === 1 ? "ferramenta" : "ferramentas"}
              </span>
            </div>
          </div>

          {/* Tools list */}
          <div ref={listRef} role="listbox" className="max-h-[300px] overflow-y-auto p-1">
            {drillDownTools.length === 0 ? (
              <div className="px-4 py-4 text-center">
                <span className="text-xs text-muted-foreground/50">Nenhuma ferramenta</span>
              </div>
            ) : (
              drillDownTools.map((tool, i) => {
                const isSelected = i === selectedIdx;
                const config = KIND_CONFIG[tool.kind] ?? DEFAULT_CONFIG;
                return (
                  <DropdownRow
                    key={tool.id}
                    role="option"
                    aria-selected={isSelected}
                    selected={isSelected}
                    icon={<ItemIcon item={tool} isSelected={isSelected} config={config} />}
                    label={tool.label}
                    description={tool.description}
                    onClick={() => command(tool)}
                    onMouseEnter={() => setSelectedIdx(i)}
                  />
                );
              })
            )}
          </div>

          {/* Footer */}
          <div className="px-2.5 py-1.5 border-t border-border/50">
            <span className="text-xs text-muted-foreground/40">
              <Kbd className="mr-0.5">Esc</Kbd> voltar · <Kbd className="mr-0.5">↑↓</Kbd> navegar · <Kbd>Enter</Kbd> selecionar
            </span>
          </div>
        </div>
      );
    }

    // ─── Main list: flat grouped ────────────────────────────────────
    // Same layout for both browse and search — sections with dividers
    let flatIdx = 0;
    return (
      <div className={cn(PANEL, "min-w-[280px] max-w-[400px]")}>
        {/* Header */}
        <div className="px-3 py-2 border-b border-border/50">
          <span className="text-xs font-semibold text-foreground">
            {query ? "Resultados" : "Comandos"}
          </span>
        </div>

        {/* List */}
        <div ref={listRef} role="listbox" className="max-h-[340px] overflow-y-auto p-1">
          {sections.map((section) => (
            <div key={section.key}>
              <SectionDivider label={section.meta.label} icon={section.meta.icon} />
              {section.items.map((item) => {
                const idx = flatIdx++;
                const isSelected = idx === selectedIdx;
                const config = KIND_CONFIG[item.kind] ?? DEFAULT_CONFIG;
                const isMcpServer = item.kind === "mcp" && mcpServersWithTools.has(item.id.replace(/^mcp:/, ""));

                return (
                  <DropdownRow
                    key={item.id}
                    role="option"
                    aria-selected={isSelected}
                    selected={isSelected}
                    icon={<ItemIcon item={item} isSelected={isSelected} config={config} />}
                    label={item.label}
                    description={!isMcpServer ? item.description : undefined}
                    trailing={isMcpServer ? (
                      <ChevronRight className={cn(
                        "h-3 w-3 shrink-0",
                        isSelected ? "text-primary/60" : "text-muted-foreground/30",
                      )} />
                    ) : undefined}
                    onClick={() => {
                      if (isMcpServer) { enterDrillDown(item); return; }
                      command(item);
                    }}
                    onMouseEnter={() => setSelectedIdx(idx)}
                    className={cn(
                      (item.kind === "file" || item.kind === "folder") && "[&_span:first-of-type]:font-mono",
                    )}
                  />
                );
              })}
            </div>
          ))}
        </div>

        {/* Footer */}
        <div className="px-2.5 py-1.5 border-t border-border/50">
          <span className="text-xs text-muted-foreground/40">
            <Kbd className="mr-0.5">↑↓</Kbd> navegar · <Kbd>Enter</Kbd> selecionar · digite filtrar
          </span>
        </div>
      </div>
    );
  },
);

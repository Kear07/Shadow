"use client";

import { useState, useEffect, useRef, useCallback, useMemo, type RefObject } from "react";
import { Button, Input, SectionHeader, TextDivider } from "@/design-system";
import { cn } from "@/lib/utils";
import { useChatStore } from "@/store/chatStore";
import { isMacOS } from "@/store/settingsStore";
import { trackMetric } from "@/lib/telemetry";

import type { PaletteCommand } from "@shadow/shared";
import type { ChatInputActions } from "./ChatInput";
import { stripDiacritics } from "./utils";
import {
  MessageSquare,
  Plus,
  Settings,
  Trash2,
  Download,
  Zap,
  Bot,
  Wrench,
  ClipboardList,
  Square,
  Search,
} from "lucide-react";

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onOpenSettings: () => void;
  onOpenExport: () => void;
  /** Ref para ações do ChatInput (foco + inserção) */
  inputActionsRef?: RefObject<ChatInputActions | null>;
  /** Se a sessão ativa tem mensagens */
  hasMessages?: boolean;
  /** Título da sessão ativa (undefined = nenhuma sessão) */
  sessionTitle?: string;
}

/* ─── Mapa de ícones ─── */
const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  Plus,
  Settings,
  Download,
  Trash2,
  Zap,
  MessageSquare,
  Bot,
  Wrench,
  ClipboardList,
  Square,
};

/* ─── Labels por categoria ─── */
const CATEGORY_LABELS_STATIC: Record<string, string> = {
  session: "Sessão",
  settings: "Configurações",
  action: "Ações",
  tools: "Prompts Rápidos",
  navigation: "Navegação",
};

/* ─── Ordem canônica das categorias ─── */
const CATEGORY_ORDER = ["session", "action", "settings", "navigation", "session-action", "tools"];

/**
 * Command Palette (Cmd+K) — Estilo Spotlight.
 *
 * Busca rápida unificada com lista flat, dividers sutis e
 * description visível apenas no item selecionado.
 */
export function CommandPalette({ open, onClose, onOpenSettings, onOpenExport, inputActionsRef, hasMessages, sessionTitle }: Readonly<CommandPaletteProps>) {
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const createNewSession = useChatStore((s) => s.createNewSession);
  const mod = isMacOS() ? "⌘" : "Ctrl+";
  const shift = isMacOS() ? "⇧" : "Shift+";

  /* ─── Labels de categoria (session-action usa título da sessão) ─── */
  const categoryLabels: Record<string, string> = useMemo(() => ({
    ...CATEGORY_LABELS_STATIC,
    "session-action": sessionTitle ?? "Sessão atual",
  }), [sessionTitle]);

  /* ─── Comandos fixos + prompts rápidos do localStorage ─── */
  const commands: PaletteCommand[] = useMemo(
    () => {
      const fixed: PaletteCommand[] = [
        {
          id: "new-session",
          label: "Nova sessão",
          description: "Criar uma nova sessão de chat",
          shortcut: `${mod}N`,
          category: "session",
          action: () => { createNewSession(); onClose(); },
          icon: "Plus",
        },
        {
          id: "settings",
          label: "Configurações",
          description: "Abrir configurações do Shadow",
          shortcut: `${mod},`,
          category: "settings",
          action: () => { onOpenSettings(); onClose(); },
          icon: "Settings",
        },
        // ── Ações que só fazem sentido com mensagens na sessão ──
        ...(hasMessages ? [
          {
            id: "export",
            label: "Exportar conversa",
            description: "Exportar mensagens da sessão atual",
            category: "session-action" as const,
            action: () => { onOpenExport(); onClose(); },
            icon: "Download",
          },
          {
            id: "clear",
            label: "Limpar mensagens",
            description: "Limpar todas as mensagens da sessão atual",
            category: "session-action" as const,
            action: () => { useChatStore.getState().clearMessages(); onClose(); },
            icon: "Trash2",
          },
        ] as PaletteCommand[] : []),
        {
          id: "select-agent",
          label: "Selecionar agente",
          description: "Focar no chat e abrir lista de agentes (@)",
          category: "action",
          action: () => { onClose(); setTimeout(() => inputActionsRef?.current?.focusAndInsert("@"), 100); },
          icon: "Bot",
        },
        {
          id: "use-skill",
          label: "Usar skill",
          description: "Focar no chat e abrir lista de skills (/)",
          category: "action",
          action: () => { onClose(); setTimeout(() => inputActionsRef?.current?.focusAndInsert("/"), 100); },
          icon: "Wrench",
        },
        {
          id: "toggle-plan-build",
          label: "Alternar Plan/Build",
          description: "Mudar entre modo planejamento e execução",
          shortcut: `${mod}${shift}P`,
          category: "action",
          action: () => {
            const { sessionInputMode, setSessionInputMode } = useChatStore.getState();
            setSessionInputMode(sessionInputMode === "build" ? "plan" : "build");
            onClose();
          },
          icon: "ClipboardList",
        },
        {
          id: "stop-generation",
          label: "Parar geração",
          description: "Interromper a resposta da IA em andamento",
          shortcut: "Esc",
          category: "action",
          action: () => { void useChatStore.getState().abortCurrentSession(); onClose(); },
          icon: "Square",
        },
      ];

      return fixed;
    },
    [createNewSession, onClose, onOpenSettings, onOpenExport, inputActionsRef, mod, shift, hasMessages],
  );

  /* ─── Filtragem (accent-insensitive) ─── */
  const filtered = useMemo(() => {
    if (!query.trim()) return commands;
    const q = stripDiacritics(query.toLowerCase());
    return commands.filter(
      (c) =>
        stripDiacritics(c.label.toLowerCase()).includes(q) ||
        stripDiacritics(c.description?.toLowerCase() ?? "").includes(q) ||
        stripDiacritics(c.category.toLowerCase()).includes(q),
    );
  }, [query, commands]);

  /* ─── Lista ordenada por categoria (single source of truth) ─── */
  const sortedFiltered = useMemo(
    () =>
      [...filtered].sort((a, b) => {
        const ai = CATEGORY_ORDER.indexOf(a.category);
        const bi = CATEGORY_ORDER.indexOf(b.category);
        const aw = ai === -1 ? 99 : ai;
        const bw = bi === -1 ? 99 : bi;
        return aw - bw;
      }),
    [filtered],
  );

  /* ─── Flat list com dividers: calcula onde inserir separadores ─── */
  const itemsWithDividers = useMemo(() => {
    const result: { cmd: PaletteCommand; flatIdx: number; dividerLabel?: string }[] = [];
    let lastCategory = "";
    sortedFiltered.forEach((cmd, i) => {
      const showDivider = cmd.category !== lastCategory && i > 0;
      result.push({
        cmd,
        flatIdx: i,
        dividerLabel: showDivider ? (categoryLabels[cmd.category] || cmd.category) : undefined,
      });
      lastCategory = cmd.category;
    });
    return result;
  }, [sortedFiltered, categoryLabels]);

  /* ─── Reset ao abrir ─── */
  useEffect(() => {
    if (open) {
      setQuery("");
      setSelectedIndex(0);
      trackMetric("palette.opened");
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, [open]);

  /* ─── Scroll-into-view do item selecionado ─── */
  useEffect(() => {
    if (!listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(`[data-idx="${selectedIndex}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);

  /* ─── Keyboard navigation ─── */
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIndex((i) => Math.min(i + 1, sortedFiltered.length - 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIndex((i) => Math.max(i - 1, 0));
      } else if (e.key === "Enter" && sortedFiltered[selectedIndex]) {
        e.preventDefault();
        trackMetric("palette.command_executed", "count", 1, { command_id: sortedFiltered[selectedIndex].id });
        sortedFiltered[selectedIndex].action();
      } else if (e.key === "Escape") {
        onClose();
      }
    },
    [sortedFiltered, selectedIndex, onClose],
  );

  if (!open) return null;

  return (
    <div
      role="presentation"
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] bg-overlay"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="w-full max-w-[480px] bg-popover rounded-lg ds-modal overflow-hidden animate-fade-in">

        {/* ── Search bar ── */}
        <div className="flex items-center gap-3 px-4 py-3.5">
          <Search className="h-[18px] w-[18px] text-muted-foreground/60 shrink-0" />
          <Input
            ref={inputRef}
            variant="ghost"
            type="text"
            placeholder="O que você procura?"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setSelectedIndex(0); }}
            onKeyDown={handleKeyDown}
            className="flex-1 text-base h-auto px-0 placeholder:text-muted-foreground/40 focus-visible:ring-0"
          />
        </div>

        <TextDivider />

        {/* ── Results ── */}
        <div ref={listRef} className="max-h-[340px] overflow-y-auto py-1">
          {itemsWithDividers.map(({ cmd, flatIdx, dividerLabel }) => {
            const Icon = (cmd.icon && ICON_MAP[cmd.icon]) || Zap;
            const isSelected = flatIdx === selectedIndex;

            return (
              <div key={cmd.id}>
                {/* Divider sutil entre categorias */}
                {dividerLabel && (
                  <div className="flex items-center gap-3 px-4 pt-2 pb-1">
                    <SectionHeader size="sm" className="text-muted-foreground/50">
                      {dividerLabel}
                    </SectionHeader>
                    <div className="flex-1 h-px bg-border/40" />{/* ds-guardrail-ignore — trailing line after SectionHeader */}
                  </div>
                )}

                <Button
                  variant="ghost"
                  data-idx={flatIdx}
                  onClick={() => {
                    trackMetric("palette.command_executed", "count", 1, { command_id: cmd.id });
                    cmd.action();
                  }}
                  onMouseEnter={() => setSelectedIndex(flatIdx)}
                  className={cn(
                    "flex items-center gap-3 w-full px-4 py-2 h-auto rounded-none text-left justify-start transition-colors duration-75",
                    isSelected
                      ? "bg-accent text-foreground"
                      : "text-foreground/80 hover:bg-accent/50",
                  )}
                >
                  {/* Ícone */}
                  <div className={cn(
                    "h-7 w-7 rounded-lg flex items-center justify-center shrink-0 transition-colors duration-75",
                    isSelected ? "bg-primary/15" : "bg-muted/50",
                  )}>
                    <Icon className={cn(
                      "h-3.5 w-3.5 transition-colors duration-75",
                      isSelected ? "text-primary" : "text-muted-foreground",
                    )} />
                  </div>

                  {/* Label + description (description só no selecionado) */}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium leading-tight truncate">{cmd.label}</p>
                    {isSelected && cmd.description && (
                      <p className="text-xs text-muted-foreground/60 truncate mt-0.5">
                        {cmd.description}
                      </p>
                    )}
                  </div>

                  {/* Shortcut badge */}
                  {cmd.shortcut && (
                    <kbd className={cn(
                      "text-xs px-1.5 py-0.5 rounded-md shrink-0 font-mono transition-colors duration-75",
                      isSelected
                        ? "text-primary/80 bg-primary/10"
                        : "text-muted-foreground/40 bg-muted/30",
                    )}>
                      {cmd.shortcut}
                    </kbd>
                  )}
                </Button>
              </div>
            );
          })}

          {filtered.length === 0 && (
            <div className="flex flex-col items-center py-10 gap-2">
              <Search className="h-5 w-5 text-muted-foreground/30" />
              <p className="text-sm text-muted-foreground/50">
                Nenhum resultado encontrado
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

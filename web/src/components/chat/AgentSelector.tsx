"use client";

import { useMemo, useState, useCallback, useEffect, useRef } from "react";
import { useAgentStore } from "@/store/agentStore";
import { useChatStore } from "@/store/chatStore";
import { getAgentAvatarFromAgent } from "@/lib/agentAvatars";
import { Bot, Zap } from "lucide-react";
import { Popover, PopoverTrigger, PopoverContent, SelectorChip, DropdownRow, SectionHeader, Kbd } from "@/design-system";

// ─── Constants ────────────────────────────────────────────────────
// Shadow doesn't have a fixed "default agent" ID like Nitro's NITRO_AI_AGENT_ID.
// null selectedAgentId means "use the default agent" (first in list).

// ─── Types ──────────────────────────────────────────────────────────

interface AgentOption {
  id: string | null;
  name: string;
  role: string;
  avatarUrl: string | null;
}

// ─── Sub-components ────────────────────────────────────────────────

function AgentIcon({ avatarUrl, isSelected }: Readonly<{ avatarUrl: string | null; isSelected: boolean }>) {
  return (
    <div className={`shrink-0 h-5 w-5 rounded-md flex items-center justify-center ${isSelected ? "bg-primary/20 text-primary" : "bg-primary/10 text-primary"}`}>
      {avatarUrl ? (
        <img src={avatarUrl} alt="" className="h-5 w-5 rounded-md object-cover" draggable={false} />
      ) : (
        <Zap className="h-3 w-3" />
      )}
    </div>
  );
}

// ─── Main ──────────────────────────────────────────────────────────

/**
 * Generic agent selector for per-message agent switching.
 *
 * Reads/writes selectedAgentId from chatStore (source of truth).
 * STICKY: the selected agent persists until the user explicitly changes it.
 * Dropdown styled identically to the @ mention SuggestionList.
 *
 * NOTE: Shadow chatStore may not yet have selectedAgentId / setSelectedAgentId.
 * This component will need those fields added to ChatState to function.
 * For now it compiles but selection won't persist until the store is extended.
 */
export function AgentSelector() {
  const agents = useAgentStore((s) => s.agents);
  // TODO: Add selectedAgentId / setSelectedAgentId to Shadow chatStore
  const selectedAgentId = useChatStore((s) => ((s as unknown as Record<string, unknown>).selectedAgentId as string | null) ?? null);
  const setSelectedAgentId = useChatStore((s) => ((s as unknown as Record<string, unknown>).setSelectedAgentId as ((id: string | null) => void) | undefined));

  const defaultAgent = useMemo(() => agents[0], [agents]);
  const defaultName = defaultAgent?.name ?? "Shadow";
  const defaultAvatar = defaultAgent ? getAgentAvatarFromAgent(defaultAgent) : null;

  const options: AgentOption[] = useMemo(() => {
    const list: AgentOption[] = [
      { id: null, name: defaultName, role: "Assistente AI", avatarUrl: defaultAvatar },
    ];
    for (const a of agents) {
      if (!a.archived && a !== defaultAgent) {
        list.push({ id: a.id, name: a.name, role: a.role, avatarUrl: getAgentAvatarFromAgent(a) });
      }
    }
    return list;
  }, [agents, defaultName, defaultAvatar, defaultAgent]);

  const activeAgent = useMemo(
    () => (selectedAgentId ? agents.find((a) => a.id === selectedAgentId) : undefined),
    [selectedAgentId, agents],
  );
  const displayName = activeAgent?.name || defaultName;
  const avatarUrl = activeAgent ? getAgentAvatarFromAgent(activeAgent) : defaultAvatar;

  // Initialize selectedIdx to the currently active agent
  const currentIdx = useMemo(() => {
    const idx = options.findIndex((o) => o.id === selectedAgentId || (o.id === null && !selectedAgentId));
    return idx >= 0 ? idx : 0;
  }, [options, selectedAgentId]);

  const [selectedIdx, setSelectedIdx] = useState(currentIdx);
  const listRef = useRef<HTMLDivElement>(null);

  // Reset selectedIdx to current agent when popover opens (options/selection change)
  useEffect(() => { setSelectedIdx(currentIdx); }, [currentIdx]);

  // Scroll selected into view
  useEffect(() => {
    const el = listRef.current?.querySelector("[aria-selected='true']");
    (el as HTMLElement)?.scrollIntoView({ block: "nearest" });
  }, [selectedIdx]);

  return (
    <Popover placement="top-start">
      {({ setOpen }) => {
        const selectAgent = (idx: number) => {
          const opt = options[idx];
          if (opt) { setSelectedAgentId?.(opt.id); setOpen(false); }
        };

        const handleKeyDown = (e: React.KeyboardEvent) => {
          if (e.key === "ArrowUp") {
            e.preventDefault();
            setSelectedIdx((i) => (i <= 0 ? options.length - 1 : i - 1));
          } else if (e.key === "ArrowDown") {
            e.preventDefault();
            setSelectedIdx((i) => (i >= options.length - 1 ? 0 : i + 1));
          } else if (e.key === "Enter") {
            e.preventDefault();
            selectAgent(selectedIdx);
          }
        };

        return (
          <>
            <PopoverTrigger asChild>
              <SelectorChip
                iconNode={avatarUrl ? (
                  <img src={avatarUrl} alt="" style={{ width: 30, height: 30 }} className="rounded-sm object-cover" draggable={false} />
                ) : (
                  <Zap className="h-2.5 w-2.5 text-primary/60" />
                )}
                label={displayName}
                color="muted"
                chevronDirection="down"
                title="Trocar agente"
                className="h-9"
              />
            </PopoverTrigger>
            <PopoverContent className="!w-auto min-w-[280px] max-w-[400px] p-0 overflow-hidden" width="sm">
              {/* Header */}
              <div className="px-2.5 pt-2 pb-1">
                <SectionHeader size="sm" icon={Bot} className="text-muted-foreground/50">
                  Agentes
                </SectionHeader>
              </div>

              {/* List with scroll */}
              <div ref={listRef} role="listbox" tabIndex={0} className="max-h-[300px] overflow-y-auto p-1 outline-none" onKeyDown={handleKeyDown}>
                {options.map((opt, i) => {
                  const isHighlighted = i === selectedIdx;
                  const isCurrent = opt.id === selectedAgentId || (opt.id === null && !selectedAgentId);
                  return (
                    <DropdownRow
                      key={opt.id ?? "__default__"}
                      role="option"
                      aria-selected={isHighlighted}
                      selected={isHighlighted}
                      active={isCurrent}
                      icon={<AgentIcon avatarUrl={opt.avatarUrl} isSelected={isHighlighted} />}
                      label={opt.name}
                      description={opt.role}
                      onClick={() => selectAgent(i)}
                      onMouseEnter={() => setSelectedIdx(i)}
                    />
                  );
                })}
              </div>

              {/* Footer */}
              <div className="px-2.5 py-1.5 border-t border-border/50">
                <span className="text-xs text-muted-foreground/40">
                  <Kbd className="mr-0.5">↑↓</Kbd> navegar · <Kbd>Enter</Kbd> selecionar
                </span>
              </div>
            </PopoverContent>
          </>
        );
      }}
    </Popover>
  );
}

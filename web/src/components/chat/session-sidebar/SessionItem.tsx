"use client";

import { memo } from "react";
import { cn } from "@/lib/utils";
import { Bot, ChevronDown, ChevronRight, Pencil, Trash2, FolderOpen, FolderMinus } from "lucide-react";
import { useState } from "react";
import { Button, Input, SectionHeader, SessionRow, Popover, PopoverTrigger, PopoverContent, PopoverItem, Divider } from "@/design-system";
import { ChildSessionItem } from "./ChildSessionItem";
import { formatRelativeTimeCompact, resolveSessionAgent } from "./utils";
import type { SessionItemProps } from "./types";
import { useFlagsStore } from "@/store/flagsStore";
import { FLAGS } from "@/lib/flag-keys";
import { getConversationLabels } from "@/lib/conversation-labels";

/** Resolve the subtitle text for a session */
function resolveSubtitle(
  agentRole: string | undefined,
  hasError: boolean, hasQuestion: boolean, isBusy: boolean,
  updatedAt: number | undefined, createdAt: number,
): string {
  if (agentRole) return agentRole;
  if (hasError) return "Erro";
  if (hasQuestion) return "Aguardando resposta...";
  if (isBusy) return "Processando...";
  return formatRelativeTimeCompact(updatedAt || createdAt);
}

/** Resolve the subtitle color class */
function subtitleColorClass(agentInfo: boolean, hasError: boolean, hasQuestion: boolean): string {
  if (agentInfo) return "text-muted-foreground/70";
  if (hasError) return "text-destructive/80";
  if (hasQuestion) return "text-warning/80";
  return "text-muted-foreground/50";
}

/** Resolve the title color class */
function titleColorClass(agentInfo: boolean, isActive: boolean, hasUnread: boolean): string {
  if (hasUnread) return "font-semibold text-foreground";
  if (agentInfo) return "text-foreground font-semibold";
  if (isActive) return "text-foreground font-medium";
  return "text-muted-foreground";
}

/**
 * Renders a parent (root) session item including the child sub-agent tree.
 *
 * DS contract:
 * - rounded-lg, duration-150 transitions
 * - Active: bg-primary/10 (inline, no floating indicator)
 * - Hover: bg-muted/50
 * - Expand/collapse: grid-template-rows 0fr→1fr (GPU, no layout shift)
 * - No stagger animations — simple opacity transition
 */
export const SessionItem = memo(function SessionItem({
  session,
  storeAgents,
  isActive,
  isActiveTree,
  isBusy,
  hasError,
  hasQuestion,
  hasUnread,
  isEditing,
  editingTitle,
  childCount,
  isExpanded,
  confirmDeleteId,
  childSessions = [],
  childSessionsMap,
  busySessionIds,
  questionSessionIds,
  errorSessionIds,
  activeSessionId,
  folders,
  onMoveToFolder,
  onRemoveFromFolder,
  onSwitchSession,
  onClosePlan,
  onToggleExpanded,
  onStartRename,
  onSetEditingTitle,
  onConfirmRename,
  onCancelRename,
  onRequestDelete,
  onConfirmDelete,
  onSetSessionItemRef,
}: SessionItemProps) {
  const conversationsEnabled = useFlagsStore((s) => s.isEnabled(FLAGS.CONVERSATIONS_MULTI_AGENT.key));
  const labels = getConversationLabels(conversationsEnabled);

  const { agent: agentInfo } = resolveSessionAgent(
    storeAgents,
    session.agents,
    session.agentConfig,
  );

  const [confirmDelete, setConfirmDelete] = useState(false);

  // Resolve status for the SessionRow DS component
  const rowStatus = hasError ? "error" as const
    : hasQuestion ? "question" as const
    : isBusy ? "busy" as const
    : hasUnread ? "unread" as const
    : isActive ? "active" as const
    : "idle" as const;

  // Meta text — status or agent role or timestamp
  const metaText = hasError
    ? "Erro"
    : hasQuestion
      ? "Aguardando resposta..."
      : isBusy
        ? "Processando..."
        : agentInfo
          ? agentInfo.role
          : "";

  // Meta content — status text + optional sub-agent badge
  const metaContent = childCount > 0 ? (
    <span className="flex items-center gap-1.5">
      <span className="truncate">{metaText}</span>
      <span
        role="button"
        tabIndex={0}
        onClick={(e) => { e.stopPropagation(); onToggleExpanded(session.id); }}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); onToggleExpanded(session.id); } }}
        className="inline-flex items-center gap-0.5 text-muted-foreground/40 hover:text-foreground shrink-0 h-auto cursor-pointer"
        title={`${childCount} sub-agent${childCount === 1 ? "" : "s"}`}
      >
        <Bot className="h-2.5 w-2.5" />
        <span className="text-xs">{childCount}</span>
        <ChevronRight className={cn("h-2.5 w-2.5 transition-transform duration-200", isExpanded && "rotate-90")} />
      </span>
    </span>
  ) : metaText;

  return (
    <div
      data-testid={`session-item-${session.id}`}
      ref={(el) => onSetSessionItemRef(session.id, el)}
    >
      {isEditing ? (
        <div className="px-2 py-1.5">
          <Input
            type="text"
            data-testid="session-rename-input"
            value={editingTitle}
            onChange={(e) => onSetEditingTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                onConfirmRename();
              } else if (e.key === "Escape") {
                e.preventDefault();
                onCancelRename();
              }            }}
            onBlur={onConfirmRename}
            onClick={(e) => e.stopPropagation()}
            variant="ghost"
            className="w-full text-xs leading-tight px-1 py-0.5 -mx-1 rounded border border-primary/30 focus:border-primary/50 focus:ring-1 focus:ring-primary/20"
            autoFocus
          />
        </div>
      ) : (
        <SessionRow
          data-testid={`session-row-${session.id}`}
          active={isActive}
          status={rowStatus}
          title={
            <span
              className="flex items-center justify-between gap-1 w-full"
              data-testid={`session-title-${session.id}`}
              role="button"
              tabIndex={0}
              onDoubleClick={(e) => {
                e.stopPropagation();
                onStartRename(session.id, session.title);
              }}
              onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); onStartRename(session.id, session.title); } }}
              title="Duplo-clique para renomear"
            >
              <span className="truncate">{agentInfo ? agentInfo.name : session.title}</span>
              <span className="text-xs text-muted-foreground/40 shrink-0 tabular-nums font-normal">
                {formatRelativeTimeCompact(session.updatedAt || session.createdAt)}
              </span>
            </span>
          }
          meta={metaContent}
          trailing={
            <div className="flex items-center gap-0.5">
              {/* Rename — div instead of button to avoid button-inside-button (SessionRow is a button) */}
              <div
                role="button"
                tabIndex={0}
                onClick={(e) => {
                  e.stopPropagation();
                  onStartRename(session.id, session.title);
                }}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); onStartRename(session.id, session.title); } }}
                className="inline-flex items-center justify-center h-6 w-6 rounded-md hover:bg-muted text-muted-foreground/50 hover:text-foreground cursor-pointer"
                aria-label={labels.renameLabel}
              >
                <Pencil className="h-3 w-3" />
              </div>
              {/* More actions chevron */}
              <Popover placement="bottom-end" onOpenChange={(open) => { if (!open) setConfirmDelete(false); }}>
                {({ setOpen }) => (
                  <>
                    <PopoverTrigger asChild>
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); } }}
                        className="inline-flex items-center justify-center h-6 w-6 rounded-md hover:bg-muted text-muted-foreground/50 hover:text-foreground cursor-pointer"
                        aria-label="Mais opções"
                      >
                        <ChevronDown className="h-3 w-3" />
                      </div>
                    </PopoverTrigger>
                    <PopoverContent width="xs">
                      {/* Folder actions */}
                      {folders && folders.length > 0 && onMoveToFolder && (
                        <>
                          {folders.map((f) => (
                            <PopoverItem
                              key={f.id}
                              icon={<FolderOpen className="h-3.5 w-3.5" />}
                              label={f.name}
                              compact
                              onClick={() => { onMoveToFolder(f.id, session.id); setOpen(false); }}
                            />
                          ))}
                          {onRemoveFromFolder && folders.some((f) => f.sessionIds?.includes(session.id)) && (
                            <PopoverItem
                              icon={<FolderMinus className="h-3.5 w-3.5" />}
                              label="Remover da pasta"
                              compact
                              onClick={() => { onRemoveFromFolder(session.id); setOpen(false); }}
                            />
                          )}
                          <Divider className="mx-2 my-0.5" />
                        </>
                      )}
                      {confirmDelete ? (
                        <div className="flex items-center gap-1 px-3 py-1.5">
                          <Button variant="ghost" size="sm" onClick={(e) => { e.stopPropagation(); onConfirmDelete(session.id); setOpen(false); setConfirmDelete(false); }} className="px-2 py-0.5 rounded text-xs font-medium bg-destructive/15 text-destructive hover:bg-destructive/25 h-auto">Confirmar</Button>
                          <Button variant="ghost" size="sm" onClick={(e) => { e.stopPropagation(); setConfirmDelete(false); }} className="px-2 py-0.5 rounded text-xs text-muted-foreground hover:text-foreground hover:bg-muted h-auto">Não</Button>
                        </div>
                      ) : (
                        <PopoverItem
                          icon={<Trash2 className="h-3.5 w-3.5" />}
                          label={labels.deleteLabel}
                          variant="destructive"
                          compact
                          onClick={() => setConfirmDelete(true)}
                        />
                      )}
                    </PopoverContent>
                  </>
                )}
              </Popover>
            </div>
          }
          onClick={() => {
            onClosePlan();
            onSwitchSession(session.id);
          }}
        />
      )}

      {/* Árvore de sub-agents — expand/collapse via grid-template-rows */}
      {childCount > 0 && (
        <div
          className="grid transition-[grid-template-rows] duration-200 ease-[cubic-bezier(0.16,1,0.3,1)]"
          style={{ gridTemplateRows: isExpanded ? "1fr" : "0fr" }}
        >
          <div className="overflow-hidden">
            <div
              className={cn(
                "pb-2 pt-0.5 ml-3 relative",
                "transition-opacity duration-150",
                isExpanded ? "opacity-100" : "opacity-0",
              )}
            >
              {/* Borda esquerda filetree */}
              <div
                className={cn(
                  "absolute left-0 top-0 bottom-2 w-px",
                  isActiveTree ? "bg-primary/30" : "bg-border",
                )}
              />
              {/* Header sub-agents */}
              <SectionHeader
                size="sm"
                icon={Bot}
                className={cn(
                  "py-0.5 px-2",
                  isActiveTree ? "text-primary/50" : "text-muted-foreground/30",
                )}
              >
                Sub-agents ({childCount})
              </SectionHeader>
              {/* Lista de children */}
              <div className="space-y-px max-h-[180px] overflow-y-auto overscroll-contain sidebar-scroll">
                {childSessions.map((child) => (
                  <ChildSessionItem
                    key={child.id}
                    child={child}
                    parentId={session.id}
                    idx={0}
                    isExpanded={isExpanded}
                    childIsActive={child.id === activeSessionId}
                    childIsBusy={busySessionIds.includes(child.id)}
                    childHasError={errorSessionIds.includes(child.id)}
                    childHasQuestion={questionSessionIds.includes(child.id)}
                    childInfo={childSessionsMap[session.id]?.[child.id]}
                    confirmDeleteId={confirmDeleteId}
                    onSwitchSession={onSwitchSession}
                    onClosePlan={onClosePlan}
                    onRequestDelete={onRequestDelete}
                    onConfirmDelete={onConfirmDelete}
                    onSetSessionItemRef={onSetSessionItemRef}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});

SessionItem.displayName = "SessionItem";

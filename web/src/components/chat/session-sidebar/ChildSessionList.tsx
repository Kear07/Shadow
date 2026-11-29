"use client";

import { memo, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import { Bot, Check, ChevronDown, ChevronRight } from "lucide-react";
import { SectionHeader } from "@/design-system";
import { ChildSessionItem } from "./ChildSessionItem";
import type { ChildSessionInfo, SessionListItem } from "@shadow/shared";

interface ChildSessionListProps {
  childSessions: SessionListItem[];
  session: { id: string };
  isExpanded: boolean;
  isActiveTree: boolean;
  activeSessionId: string | null;
  busySessionIds: string[];
  errorSessionIds: string[];
  questionSessionIds: string[];
  childSessionsMap: Record<string, Record<string, ChildSessionInfo>>;
  childCount: number;
  confirmDeleteId: string | null;
  onSwitchSession: (id: string) => void;
  onClosePlan: () => void;
  onRequestDelete: (id: string) => void;
  onConfirmDelete: (id: string) => void;
  onSetSessionItemRef: (id: string, el: HTMLElement | null) => void;
}

/**
 * Sub-agent list with smart collapsing:
 * - Running/error/question agents always show individually
 * - Completed agents collapse into a summary row "N concluídos"
 * - Click to expand/collapse completed agents
 */
export const ChildSessionList = memo(function ChildSessionList({
  childSessions,
  session,
  isExpanded,
  isActiveTree,
  activeSessionId,
  busySessionIds,
  errorSessionIds,
  questionSessionIds,
  childSessionsMap,
  childCount,
  confirmDeleteId,
  onSwitchSession,
  onClosePlan,
  onRequestDelete,
  onConfirmDelete,
  onSetSessionItemRef,
}: ChildSessionListProps) {
  const [showCompleted, setShowCompleted] = useState(false);

  const { active, completed } = useMemo(() => {
    const activeList: typeof childSessions = [];
    const completedList: typeof childSessions = [];

    for (const child of childSessions) {
      const isBusy = busySessionIds.includes(child.id);
      const hasError = errorSessionIds.includes(child.id);
      const hasQuestion = questionSessionIds.includes(child.id);
      const info = childSessionsMap[session.id]?.[child.id];
      const infoStatus = info?.status;
      const isRunning = isBusy || infoStatus === "running";
      const isActive = child.id === activeSessionId;

      if (isRunning || hasError || hasQuestion || isActive) {
        activeList.push(child);
      } else {
        completedList.push(child);
      }
    }

    return { active: activeList, completed: completedList };
  }, [childSessions, busySessionIds, errorSessionIds, questionSessionIds, childSessionsMap, session.id, activeSessionId]);

  const runningCount = active.length;
  const completedCount = completed.length;

  return (
    <>
      {/* Header */}
      <SectionHeader
        size="sm"
        icon={Bot}
        className={cn(
          "py-0.5 px-2",
          isActiveTree ? "text-primary/50" : "text-muted-foreground/30",
        )}
      >
        Sub-agents ({completedCount}/{childCount})
      </SectionHeader>

      {/* Progress bar */}
      {childCount > 0 && (
        <div className="mx-2 mb-1 h-1 rounded-full bg-muted/30 overflow-hidden">
          <div
            className="h-full rounded-full bg-success/60 transition-all duration-500"
            style={{ width: `${Math.round((completedCount / childCount) * 100)}%` }}
          />
        </div>
      )}

      {/* Running / active agents — always visible */}
      <div className="space-y-px max-h-[180px] overflow-y-auto overscroll-contain sidebar-scroll">
        {active.map((child) => (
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

        {/* Completed agents — collapsible summary */}
        {completedCount > 0 && (
          <>
            <button
              type="button"
              onClick={() => setShowCompleted((v) => !v)}
              className={cn(
                "flex items-center gap-1.5 w-full px-2 py-1 rounded-md text-xs",
                "transition-colors duration-150 hover:bg-muted/30",
                "text-muted-foreground/60",
              )}
            >
              {showCompleted
                ? <ChevronDown className="h-3 w-3 shrink-0" />
                : <ChevronRight className="h-3 w-3 shrink-0" />
              }
              <Check className="h-3 w-3 text-success/60 shrink-0" />
              <span>
                {completedCount} concluído{completedCount !== 1 ? "s" : ""}
              </span>
            </button>

            {showCompleted && (
              <div className="space-y-px">
                {completed.map((child) => (
                  <ChildSessionItem
                    key={child.id}
                    child={child}
                    parentId={session.id}
                    idx={0}
                    isExpanded={isExpanded}
                    childIsActive={child.id === activeSessionId}
                    childIsBusy={false}
                    childHasError={false}
                    childHasQuestion={false}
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
            )}
          </>
        )}
      </div>
    </>
  );
});

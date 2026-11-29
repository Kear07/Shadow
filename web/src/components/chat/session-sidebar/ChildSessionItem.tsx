"use client";

import { memo } from "react";
import { cn } from "@/lib/utils";
import { Loader2, HelpCircle, AlertCircle, Check, Trash2 } from "lucide-react";
import { Button, IconButton, Pressable, StatusDot } from "@/design-system";
import { SUBAGENT_EXPIRE_MS } from "./constants";
import { formatRelativeTimeCompact } from "./utils";
import type { ChildSessionItemProps } from "./types";

/** Compute opacity for fade-out near expiry */
function computeExpireOpacity(completedAt: number | undefined): number {
  if (!completedAt) return 1;
  const remaining = SUBAGENT_EXPIRE_MS - (Date.now() - completedAt);
  if (remaining <= 0) return 0;
  if (remaining < 60_000) return Math.max(0.3, remaining / 60_000);
  return 1;
}

/** Resolve the description text for a child session */
function resolveDescription(
  child: { title?: string },
  childInfo: { description?: string; agentEmoji?: string; agentName?: string; agentAvatar?: string } | undefined,
): string {
  const hasAgentAvatar = !!childInfo?.agentAvatar;
  const agentPrefix = !hasAgentAvatar && childInfo?.agentEmoji ? `${childInfo.agentEmoji} ` : "";

  if (childInfo?.description && childInfo.description !== "Sub-agent") {
    return `${agentPrefix}${childInfo.description}`;
  }
  if (child.title && child.title !== "Sub-agent" && child.title !== "sub-agent") {
    return `${agentPrefix}${child.title}`;
  }
  if (childInfo?.agentName) {
    return `${agentPrefix}${childInfo.agentName}`;
  }
  return "Sub-agent";
}

/** Resolve the status icon for a child session */
function ChildStatusIcon({ isBusy, hasQuestion, isError, isCompleted, isRunning }: Readonly<{
  isBusy: boolean; hasQuestion: boolean; isError: boolean; isCompleted: boolean; isRunning: boolean;
}>) {
  if (isBusy || isRunning) {
    return <div className="h-2.5 w-2.5 sidebar-spinner"><Loader2 className="h-2.5 w-2.5 text-success" /></div>;
  }
  if (hasQuestion) return <HelpCircle className="h-2.5 w-2.5 text-warning animate-pulse" />;
  if (isError) return <AlertCircle className="h-2.5 w-2.5 text-destructive" />;
  if (isCompleted) return <Check className="h-2.5 w-2.5 text-success/70" />;
  return <div className="h-1.5 w-1.5 rounded-full bg-muted-foreground/30" />;
}

/** Resolve the text color class for the description */
function descriptionColorClass(isActive: boolean, isRunning: boolean, isError: boolean): string {
  if (isActive) return "text-foreground font-medium";
  if (isRunning) return "text-success/80";
  if (isError) return "text-destructive/80";
  return "text-muted-foreground/70";
}

/** Resolve the text color class for the status label */
function statusLabelColorClass(isRunning: boolean, isError: boolean): string {
  if (isRunning) return "text-success/60";
  if (isError) return "text-destructive/50";
  return "text-muted-foreground/40";
}

/** Resolve the status label text */
function resolveStatusLabel(
  isBusy: boolean, hasQuestion: boolean, isError: boolean, isCompleted: boolean, isRunning: boolean,
  updatedAt: number | undefined, createdAt: number,
): string {
  if (isBusy) return "Executando...";
  if (hasQuestion) return "Aguardando resposta";
  if (isError) return "Erro";
  if (isCompleted) return "Concluído";
  if (isRunning) return "Executando...";
  return formatRelativeTimeCompact(updatedAt || createdAt);
}

/**
 * Renders a single child (sub-agent) session row within an expanded parent.
 *
 * DS contract:
 * - rounded-md, duration-150 transitions
 * - Active: bg-primary/15
 * - Hover: bg-muted/30
 * - No stagger animations — parent grid handles expand/collapse
 */
export const ChildSessionItem = memo(function ChildSessionItem({
  child,
  parentId,
  idx,
  isExpanded,
  childIsActive,
  childIsBusy,
  childHasError,
  childHasQuestion,
  childInfo,
  confirmDeleteId,
  onSwitchSession,
  onClosePlan,
  onRequestDelete,
  onConfirmDelete,
  onSetSessionItemRef,
}: ChildSessionItemProps) {
  const infoStatus = childInfo?.status;
  const childIsRunning = childIsBusy || infoStatus === "running";
  const childIsCompleted = !childIsRunning && (infoStatus === "idle" || infoStatus === "completed");
  const childIsError = childHasError || infoStatus === "error";

  const expireOpacity = computeExpireOpacity(childInfo?.completedAt);
  const description = resolveDescription(child, childInfo);
  const statusLabel = resolveStatusLabel(childIsBusy, childHasQuestion, childIsError, childIsCompleted, childIsRunning, child.updatedAt, child.createdAt);

  return (
    <Pressable
      ref={(el) => onSetSessionItemRef(child.id, el)}
      className={cn(
        "group/child flex items-center gap-1.5 px-2 py-1 rounded-md cursor-pointer",
        "transition-colors duration-150",
        childIsActive
          ? "bg-primary/15"
          : "hover:bg-muted/30",
      )}
      style={{ opacity: expireOpacity }}
      onClick={() => {
        onClosePlan();
        onSwitchSession(child.id);
      }}
    >
      {/* Status icon */}
      <div className="shrink-0 flex items-center justify-center h-3.5 w-3.5">
        <ChildStatusIcon isBusy={childIsBusy} hasQuestion={childHasQuestion} isError={childIsError} isCompleted={childIsCompleted} isRunning={childIsRunning} />
      </div>

      {/* Agent avatar */}
      {!!childInfo?.agentAvatar && (
        <img
          src={childInfo.agentAvatar}
          alt={childInfo?.agentName || "Agent"}
          className="h-3.5 w-3.5 rounded-full object-cover shrink-0"
          title={childInfo?.agentName}
        />
      )}

      {/* Description + status */}
      <div className="flex-1 min-w-0">
        <p className={cn("text-xs leading-tight truncate", descriptionColorClass(childIsActive, childIsRunning, childIsError))}>
          {description}
        </p>
        <p className={cn("text-xs leading-tight mt-0.5 truncate", statusLabelColorClass(childIsRunning, childIsError))}>
          {statusLabel}
        </p>
      </div>

      {/* Delete child */}
      {confirmDeleteId === child.id ? (
        <Button
          variant="destructive"
          onClick={(e) => {
            e.stopPropagation();
            onConfirmDelete(child.id);
          }}
          className="px-1.5 py-0.5 rounded text-xs font-medium bg-destructive/15 text-destructive hover:bg-destructive/25 transition-colors duration-150"
          title="Clique para confirmar"
        >
          Deletar?
        </Button>
      ) : (
        <IconButton
          variant="destructive"
          size="xs"
          onClick={(e) => {
            e.stopPropagation();
            onRequestDelete(child.id);
          }}
          className="opacity-0 group-hover/child:opacity-100 text-muted-foreground/40 hover:text-destructive transition-opacity duration-150"
          title="Deletar sub-agent"
        >
          <Trash2 className="h-2 w-2" />
        </IconButton>
      )}
    </Pressable>
  );
});

ChildSessionItem.displayName = "ChildSessionItem";

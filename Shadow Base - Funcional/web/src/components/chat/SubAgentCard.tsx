"use client";

import { useState, useMemo, memo } from "react";
import { cn } from "@/lib/utils";
import type { ToolStep, ChildSessionInfo } from "@shadow/shared";
import { normalizeToolName, getToolSummary, getToolSource, actionLabels } from "./utils";
import { isTaskTool, isInvokeTool, getShortLabel } from "./tool-details/helpers";
import { SOURCE_CATEGORY_ICONS, VARIANT_ICON_COLORS } from "./tool-details/constants";
import { getAgentAvatarFromAgent } from "@/lib/agentAvatars";
import { Button } from "@/design-system";
import {
  ChevronDown,
  ChevronRight,
  Check,
  CheckCircle2,
  CircleDot,
  XCircle,
  ArrowRight,
  Bot,
} from "lucide-react";

/* ── Status colors ────────────────────────────── */

const STATUS_STYLES = {
  running: {
    border: "border-info/30",
    dot: "bg-info",
    label: "text-info",
    glow: "shadow-[0_0_12px_rgba(59,130,246,0.08)]",
  },
  completed: {
    border: "border-success/20",
    dot: "bg-success",
    label: "text-success",
    glow: "",
  },
  error: {
    border: "border-destructive/20",
    dot: "bg-destructive",
    label: "text-destructive",
    glow: "",
  },
  idle: {
    border: "border-border/30",
    dot: "bg-muted-foreground/30",
    label: "text-muted-foreground/50",
    glow: "",
  },
};

/* ── PulsingDot ───────────────────────────────── */

function PulsingDot({ className }: Readonly<{ className?: string }>) {
  return (
    <span className="relative flex h-2 w-2 shrink-0">
      <span className={cn("absolute inline-flex h-full w-full animate-ping rounded-full opacity-75", className || "bg-primary")} />
      <span className={cn("relative inline-flex h-2 w-2 rounded-full", className || "bg-primary")} />
    </span>
  );
}

/** Resolve the visual status from step + child session info */
function resolveStatus(step: ToolStep, childSessionInfo?: ChildSessionInfo): keyof typeof STATUS_STYLES {
  if (step.status === "running" || childSessionInfo?.status === "running") return "running";
  if (step.status === "error" || childSessionInfo?.status === "error") return "error";
  if (step.status === "completed" || childSessionInfo?.status === "completed" || childSessionInfo?.status === "idle") return "completed";
  return "idle";
}

/** Format duration from step timestamps */
function formatStepDuration(startedAt?: string, completedAt?: string): string {
  if (!startedAt || !completedAt) return "";
  const ms = new Date(completedAt).getTime() - new Date(startedAt).getTime();
  if (ms < 0 || ms >= 600000) return "";
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}

const STATUS_LABEL_MAP: Record<string, string> = {
  running: "processando",
  error: "falhou",
  completed: "concluído",
  idle: "aguardando",
};

/* ── StatusPill ────────────────────────────────── */

function StatusPill({ status, styles, label, duration }: Readonly<{
  status: keyof typeof STATUS_STYLES;
  styles: typeof STATUS_STYLES[keyof typeof STATUS_STYLES];
  label: string;
  duration: string;
}>) {
  return (
    <span className={cn("inline-flex items-center gap-1 text-xs font-medium shrink-0", styles.label)}>
      {(() => {
        switch (status) {
          case "running": return <PulsingDot className={styles.dot} />;
          case "completed": return <Check className="h-2.5 w-2.5" />;
          case "error": return <XCircle className="h-2.5 w-2.5" />;
          default: return <CircleDot className="h-2.5 w-2.5 opacity-50" />;
        }
      })()}
      <span>{label}</span>
      {duration && <span className="text-muted-foreground/30 font-normal ml-0.5">{duration}</span>}
    </span>
  );
}

/* ── SubAgentCard ─────────────────────────────── */

const SubAgentCard = memo(function SubAgentCard({
  step,
  childSessionInfo,
  isLast,
  onNavigate,
}: {
  step: ToolStep;
  childSessionInfo?: ChildSessionInfo;
  isLast: boolean;
  onNavigate?: (childSessionId: string) => void;
}) {
  const isInvoke = isInvokeTool(step);
  const args = step.args;

  // Agent identity
  const agentInfo = childSessionInfo?.agentInfo;
  const agentName = agentInfo?.name || childSessionInfo?.agentName || (args?.description as string) || (isInvoke ? "Agent" : getShortLabel(step));
  const agentEmoji = agentInfo?.emoji || childSessionInfo?.agentEmoji || (isInvoke ? "🤖" : "⚙️");
  const agentRole = agentInfo?.role || "";

  const agentAvatar = useMemo(() => {
    if (agentInfo?.avatar) return agentInfo.avatar;
    if (childSessionInfo?.agentAvatar) return childSessionInfo.agentAvatar;
    if (agentInfo?.role) return getAgentAvatarFromAgent({ role: agentInfo.role });
    return null;
  }, [agentInfo?.avatar, agentInfo?.role, childSessionInfo?.agentAvatar]);

  // Status
  const status = resolveStatus(step, childSessionInfo);
  const isRunning = status === "running";
  const isError = status === "error";
  const isDone = status === "completed";
  const styles = STATUS_STYLES[status];
  const statusLabel = childSessionInfo?.status === "running" ? "processando" : STATUS_LABEL_MAP[status];
  const duration = formatStepDuration(step.startedAt, step.completedAt);

  const [expanded, setExpanded] = useState(isRunning);

  const msgCount = childSessionInfo?.messageCount || 0;
  const toolCount = childSessionInfo?.toolCount || 0;

  // Tool entries
  const resolveToolEntry = (name: string, tArgs?: Record<string, unknown>) => {
    const summary = getToolSummary(name, tArgs);
    const normalized = normalizeToolName(name);
    const label = summary || actionLabels[normalized] || actionLabels[name] || normalized;
    const source = getToolSource(name);
    const CategoryIcon = source?.category ? SOURCE_CATEGORY_ICONS[source.category] : null;
    const categoryColor = source?.variant ? VARIANT_ICON_COLORS[source.variant] : "text-muted-foreground/50";
    return { label, CategoryIcon, categoryColor };
  };

  const completedEntries = useMemo(() => {
    return (childSessionInfo?.completedTools || []).map((t) => ({
      ...resolveToolEntry(t.name, t.args),
      status: t.status,
    }));
  }, [childSessionInfo?.completedTools]);

  const runningTool = useMemo(() => {
    const name = childSessionInfo?.lastToolName;
    if (!name || childSessionInfo?.lastToolStatus !== "running") return null;
    return resolveToolEntry(name, childSessionInfo.lastToolArgs);
  }, [childSessionInfo?.lastToolName, childSessionInfo?.lastToolArgs, childSessionInfo?.lastToolStatus]);

  return (
    <div className={cn("rounded-xl border overflow-hidden transition-all duration-150", isLast ? "" : "mb-2", styles.border, styles.glow, "bg-card/40")}>
      {/* Header */}
      <Button onClick={() => setExpanded(!expanded)} variant="ghost" size="sm" className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/10 h-auto rounded-none">
        {/* Avatar — compact, inside the card */}
        <div className="shrink-0 h-8 w-8 rounded-lg overflow-hidden flex items-center justify-center bg-muted/30">
          {agentAvatar ? (
            <img src={agentAvatar} alt={agentName} className={cn("h-full w-full object-cover", isDone && "opacity-60", isError && "opacity-40")} />
          ) : (
            <span className="text-base">{agentEmoji}</span>
          )}
        </div>

        {/* Name + status */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-foreground truncate">{agentName}</span>
            {/* Status pill */}
            <StatusPill status={status} styles={styles} label={statusLabel} duration={duration} />
          </div>

          {/* Activity line */}
          <div className="flex flex-wrap items-center gap-x-1 gap-y-0.5 mt-0.5 min-w-0">
            {completedEntries.map((entry, i) => (
              <span key={`tool-${i}`} className="inline-flex items-center gap-0.5 max-w-[200px]">
                {entry.status === "error" ? (
                  <XCircle className="h-2.5 w-2.5 shrink-0 text-destructive/60" />
                ) : (
                  <CheckCircle2 className="h-2.5 w-2.5 shrink-0 text-success/60" />
                )}
                {entry.CategoryIcon && <entry.CategoryIcon className={cn("h-2.5 w-2.5 shrink-0", entry.categoryColor)} />}
                <span className="text-xs text-muted-foreground/50 truncate">{entry.label}</span>
              </span>
            ))}
            {isRunning && runningTool && (
              <span className="inline-flex items-center gap-0.5 max-w-[200px]">
                <CircleDot className="h-2.5 w-2.5 shrink-0 text-warning" />
                {runningTool.CategoryIcon && <runningTool.CategoryIcon className={cn("h-2.5 w-2.5 shrink-0", runningTool.categoryColor)} />}
                <span className="text-xs text-foreground font-medium truncate">{runningTool.label}</span>
              </span>
            )}
            {completedEntries.length === 0 && !runningTool && agentRole && (
              <span className="text-xs text-muted-foreground/40 truncate">{agentRole}</span>
            )}
          </div>
        </div>

        {/* Chevron */}
        <div className="shrink-0 text-muted-foreground/30">
          {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        </div>
      </Button>

      {/* Conteúdo expandido */}
      <div className="collapsible-wrapper" data-open={expanded}>
        <div className="collapsible-inner">
          <div className="border-t border-border/20 px-3 py-2.5 space-y-2">
            {/* Prompt */}
            {(args?.prompt as string) && (
              <div className="border-l-2 border-border/40 pl-2.5">
                <p className="text-xs leading-relaxed text-muted-foreground/70 line-clamp-3">{args!.prompt as string}</p>
              </div>
            )}

            {/* Counters */}
            {(msgCount > 0 || toolCount > 0) && (
              <div className="flex items-center gap-3 text-xs text-muted-foreground/50">
                {msgCount > 0 && <span>{msgCount} msg{msgCount !== 1 ? "s" : ""}</span>}
                {toolCount > 0 && <span>{toolCount} tool{toolCount !== 1 ? "s" : ""}</span>}
                {childSessionInfo?.lastActivity && (
                  <span className="ml-auto">{new Date(childSessionInfo.lastActivity).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span>
                )}
              </div>
            )}

            {/* Navigate button */}
            {onNavigate && childSessionInfo && (
              <Button
                onClick={(e) => { e.stopPropagation(); onNavigate(childSessionInfo.sessionId); }}
                variant="ghost"
                size="sm"
                className="flex items-center gap-1 text-xs text-primary/70 hover:text-primary group h-auto px-0 py-0"
              >
                <span>Ver conversa do agente</span>
                <ArrowRight className="h-2.5 w-2.5 transition-transform group-hover:translate-x-0.5" />
              </Button>
            )}

            {/* Result */}
            {step.result && (
              <div className="rounded-md bg-muted/30 border border-border/20 px-3 py-2 text-xs text-foreground/70 leading-relaxed max-h-48 overflow-y-auto">
                {step.result.length > 500 ? step.result.slice(0, 500) + "..." : step.result}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
});

/* ── AgentsPanel ──────────────────────────────── */

export const AgentsPanel = memo(function AgentsPanel({
  toolSteps,
  childSessions,
  onNavigateToChild,
}: {
  toolSteps: ToolStep[];
  childSessions?: Record<string, ChildSessionInfo>;
  onNavigateToChild?: (childSessionId: string) => void;
}) {
  const resolveChildSession = useMemo(() => {
    if (!childSessions) return (_step: ToolStep) => undefined as ChildSessionInfo | undefined;
    const byToolCallId = new Map<string, ChildSessionInfo>();
    for (const cs of Object.values(childSessions)) {
      if (cs.toolCallId) byToolCallId.set(cs.toolCallId, cs);
    }
    return (step: ToolStep): ChildSessionInfo | undefined => {
      if (step.childSessionId) return childSessions[step.childSessionId];
      if (step.toolCallId) return byToolCallId.get(step.toolCallId);
      return undefined;
    };
  }, [childSessions]);

  const agentSteps = useMemo(() => toolSteps.filter((s) => isInvokeTool(s)), [toolSteps]);

  if (agentSteps.length === 0) return null;

  const isStepRunning = (s: ToolStep) => {
    const cs = resolveChildSession(s);
    return s.status === "running" || cs?.status === "running";
  };

  const running = agentSteps.filter(isStepRunning).length;
  const done = agentSteps.filter((s) => {
    if (isStepRunning(s)) return false;
    const cs = resolveChildSession(s);
    return s.status === "completed" || cs?.status === "completed" || cs?.status === "idle";
  }).length;

  return (
    <div className="mt-2">
      {/* Header */}
      <div className="flex items-center justify-between mb-2 px-0.5">
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground/50 font-medium">
          <Bot className="h-3 w-3" />
          <span>{agentSteps.length} sub-agente{agentSteps.length !== 1 ? "s" : ""}</span>
        </div>
        <div className="flex items-center gap-3">
          {running > 0 && (
            <span className="flex items-center gap-1.5 text-xs text-info font-medium">
              <PulsingDot className="bg-info" />
              {running} em execução
            </span>
          )}
          {done > 0 && (
            <span className="flex items-center gap-1 text-xs text-success/60 font-medium">
              <Check className="h-2.5 w-2.5" />
              {done}/{agentSteps.length}
            </span>
          )}
        </div>
      </div>

      {/* Agent cards */}
      <div className="space-y-0">
        {agentSteps.map((step, i) => (
          <SubAgentCard
            key={step.id}
            step={step}
            childSessionInfo={resolveChildSession(step)}
            isLast={i === agentSteps.length - 1}
            onNavigate={onNavigateToChild}
          />
        ))}
      </div>
    </div>
  );
});

export { SubAgentCard };

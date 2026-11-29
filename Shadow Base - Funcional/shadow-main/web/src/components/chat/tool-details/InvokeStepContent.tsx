"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { Badge, Button, ToolQuote, ToolResultToggle } from "@/design-system";
import { MarkdownLazy as MarkdownRenderer } from "@/components/MarkdownLazy";
import type { ToolStep, ChildSessionInfo } from "@shadow/shared";
import {
  CheckCircle2,
  XCircle,
  CircleDot,
  ArrowRight,
  Sparkles,
} from "lucide-react";

// ─── Step status helpers ──────────────────────────────────────

interface StepStatusFlags {
  isError: boolean;
  isRunning: boolean;
  isCompleted: boolean;
}

function resolveStepStatus(step: ToolStep, childSessionInfo?: ChildSessionInfo): StepStatusFlags {
  const hasChild = !!childSessionInfo;
  const stepDone = step.status === "completed" || step.status === "error";
  const isError = step.status === "error" || childSessionInfo?.status === "error";
  const isRunning = !stepDone && (childSessionInfo?.status === "running" || (!hasChild && step.status === "running"));
  const isCompleted = !isError && (
    step.status === "completed" ||
    childSessionInfo?.status === "completed" ||
    childSessionInfo?.status === "idle"
  );
  return { isError: !!isError, isRunning: !!isRunning, isCompleted: !!isCompleted };
}

function statusLabel(flags: StepStatusFlags): string {
  if (flags.isRunning) return "Executando...";
  if (flags.isCompleted) return "Concluído";
  if (flags.isError) return "Erro";
  return "Idle";
}

function statusTextColor(flags: StepStatusFlags): string {
  if (flags.isRunning) return "text-primary/80";
  if (flags.isCompleted) return "text-success/80";
  if (flags.isError) return "text-destructive/80";
  return "text-muted-foreground";
}

// ─── Shared sub-components ──────────────────────────────────────

function CountersBadge({ messageCount, toolCount }: Readonly<{ messageCount: number; toolCount: number }>) {
  if (messageCount === 0 && toolCount === 0) return null;
  return (
    <span className="text-muted-foreground/50 ml-1">
      {messageCount > 0 && <span>{messageCount} msg{messageCount !== 1 ? "s" : ""}</span>}
      {messageCount > 0 && toolCount > 0 && <span className="mx-1">·</span>}
      {toolCount > 0 && <span>{toolCount} tool{toolCount !== 1 ? "s" : ""}</span>}
    </span>
  );
}

function ChildSessionStatusPanel({
  childSessionInfo,
  flags,
  onNavigate,
}: Readonly<{
  childSessionInfo: ChildSessionInfo;
  flags: StepStatusFlags;
  onNavigate?: (childSessionId: string) => void;
}>) {
  return (
    <div className="rounded border border-foreground/10 bg-muted/20 px-2.5 py-2 space-y-1.5">
      <div className="flex items-center gap-1.5 text-xs">
        <span className={cn("font-medium", statusTextColor(flags))}>
          {statusLabel(flags)}
        </span>
        <CountersBadge messageCount={childSessionInfo.messageCount} toolCount={childSessionInfo.toolCount} />
        {childSessionInfo.lastActivity && (
          <span className="text-muted-foreground/40 ml-auto shrink-0">
            {new Date(childSessionInfo.lastActivity).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
          </span>
        )}
      </div>
      {onNavigate && (
        <Button
          variant="ghost"
          onClick={(e) => { e.stopPropagation(); onNavigate(childSessionInfo.sessionId); }}
          className="flex items-center gap-1 text-xs text-primary/70 hover:text-primary h-auto p-0 group"
        >
          <span>Ver conversa do agente</span>
          <ArrowRight className="h-2.5 w-2.5 transition-transform group-hover:translate-x-0.5" />
        </Button>
      )}
    </div>
  );
}

/** Renders the status icon indicator for an invoke step */
function InvokeStatusIcon({ flags }: Readonly<{ flags: StepStatusFlags }>) {
  if (flags.isRunning) return <CircleDot className="h-3 w-3 text-primary" />;
  if (flags.isCompleted) return <CheckCircle2 className="h-3 w-3 text-success" />;
  if (flags.isError) return <XCircle className="h-3 w-3 text-destructive" />;
  return <Sparkles className="h-3 w-3 text-muted-foreground/50" />;
}

/** Resolves the border/bg classes for the identity card */
function identityCardClasses(flags: StepStatusFlags, hasChild: boolean): string {
  if (flags.isRunning) return "border-primary/30 bg-primary/5";
  if (flags.isCompleted) return "border-success/30 bg-success/5";
  if (flags.isError) return "border-destructive/30 bg-destructive/5";
  if (!hasChild) return "border-foreground/10 bg-muted/20";
  return "border-foreground/10 bg-muted/20";
}

/** Resolves the avatar bg class */
function avatarBgClass(flags: StepStatusFlags, hasChild: boolean): string {
  if (flags.isRunning) return "bg-primary/10";
  if (flags.isCompleted) return "bg-success/10";
  if (flags.isError) return "bg-destructive/10";
  if (!hasChild) return "bg-muted/30";
  return "bg-muted/30";
}

/**
 * Renderiza conteúdo de um tool step do tipo "invoke" (agent invocation).
 * Visual diferenciado com identidade do agente: emoji, nome, role.
 * Similar ao TaskStepContent mas com card branded do agente.
 */
export function InvokeStepContent({
  step,
  childSessionInfo,
  onNavigate,
}: Readonly<{
  step: ToolStep;
  childSessionInfo?: ChildSessionInfo;
  onNavigate?: (childSessionId: string) => void;
}>) {
  const [promptExpanded, setPromptExpanded] = useState(false);
  const args = step.args;

  const prompt = (args?.prompt as string) || "";
  const description = (args?.description as string) || "";

  // Agent info from SSE event or fallback from args
  const agentInfo = childSessionInfo?.agentInfo;
  const agentName = agentInfo?.name || description || "Agent";
  const agentEmoji = agentInfo?.emoji || "🤖";
  const agentRole = agentInfo?.role || "";

  // Truncar prompt para preview
  const promptPreview = prompt.length > 120
    ? prompt.slice(0, 120).trim() + "..."
    : prompt;
  const isPromptLong = prompt.length > 120;

  const hasChild = !!childSessionInfo;
  // The tool step itself may already be completed (e.g. SDK provider flow
  // where EventToolDone arrives before child session status updates).
  // Use step.status as the authoritative source when available.
  const { isError, isRunning, isCompleted } = resolveStepStatus(step, childSessionInfo);

  return (
    <div className="space-y-2.5">
      {/* Agent identity card */}
      <div
        className={cn(
          "flex items-center gap-2.5 rounded-md border px-2 py-1 transition-colors",
          identityCardClasses({ isError, isRunning, isCompleted }, hasChild)
        )}
      >
        {/* Agent avatar */}
        <div
          className={cn(
            "flex h-7 w-7 items-center justify-center rounded-md text-sm shrink-0",
            avatarBgClass({ isError, isRunning, isCompleted }, hasChild)
          )}
        >
          <span className={cn(isRunning && "animate-pulse")}>{agentEmoji}</span>
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-semibold text-foreground/90 truncate">
              {agentName}
            </span>
            <Badge
              variant="info"
              className="text-xs py-0 px-1 shrink-0"
            >
              invoke
            </Badge>
          </div>
          {agentRole && (
            <span className="text-xs text-muted-foreground/60 truncate block">
              {agentRole}
            </span>
          )}
        </div>

        {/* Status indicator */}
        <div className="flex items-center gap-1 shrink-0">
          <InvokeStatusIcon flags={{ isError, isRunning, isCompleted }} />
        </div>
      </div>

      {/* Prompt */}
      {prompt && (
        <ToolQuote color="primary">
          <div className="text-muted-foreground">
            {promptExpanded ? (
              <MarkdownRenderer
                content={prompt}
                className="text-xs"
              />
            ) : (
              <span>{promptPreview}</span>
            )}
          </div>
          {isPromptLong && (
            <Button
              variant="ghost"
              onClick={() => setPromptExpanded(!promptExpanded)}
              className="text-xs text-primary/70 hover:text-primary mt-0.5 h-auto p-0"
            >
              {promptExpanded ? "ver menos" : "ver mais"}
            </Button>
          )}
        </ToolQuote>
      )}

      {/* Live status */}
      {hasChild && (
        <ChildSessionStatusPanel
          childSessionInfo={childSessionInfo}
          flags={{ isRunning, isCompleted, isError }}
          onNavigate={onNavigate}
        />
      )}

      {/* Resultado — colapsável */}
      {step.result && (
        <ToolResultToggle
          size={
            step.result.length > 100
              ? `${(step.result.length / 1024).toFixed(1)}KB`
              : `${step.result.length} chars`
          }
        >
          <ToolQuote>
            <MarkdownRenderer
              content={
                step.result.length > 3000
                  ? step.result.slice(0, 3000) + "\n\n*... (truncado)*"
                  : step.result
              }
              className="text-xs"
            />
          </ToolQuote>
        </ToolResultToggle>
      )}
    </div>
  );
}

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
  Bot,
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
  const isError = step.status === "error" || childSessionInfo?.status === 'error';
  const isRunning = !stepDone && (childSessionInfo?.status === 'running' || (!hasChild && step.status === "running"));
  const isCompleted = !isError && (step.status === "completed" || childSessionInfo?.status === 'completed' || childSessionInfo?.status === 'idle');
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

function StatusIcon({ isRunning, isCompleted, isError, agentEmoji }: Readonly<{
  isRunning: boolean; isCompleted: boolean; isError: boolean; agentEmoji?: string;
}>) {
  if (isRunning) return <CircleDot className="h-2.5 w-2.5 text-primary shrink-0" />;
  if (isCompleted) return <CheckCircle2 className="h-2.5 w-2.5 text-success shrink-0" />;
  if (isError) return <XCircle className="h-2.5 w-2.5 text-destructive shrink-0" />;
  if (agentEmoji) return <span className="text-xs shrink-0">{agentEmoji}</span>;
  return <Bot className="h-2.5 w-2.5 text-muted-foreground shrink-0" />;
}

/**
 * Renderiza conteúdo de um tool step do tipo "task" (subagent).
 * Layout flat: badge + prompt inline + live status + botão navegação + resultado colapsável.
 */
export function TaskStepContent({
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
  const agentType = (args?.subagent_type as string) || "";

  // Agent identity from the child session (set when delegated to a specific persona).
  const agentEmoji = childSessionInfo?.agentEmoji;
  const agentName = childSessionInfo?.agentName;
  const agentAvatar = childSessionInfo?.agentAvatar;

  // Truncar prompt para preview (primeiras 2 linhas ou 120 chars)
  const promptPreview = prompt.length > 120
    ? prompt.slice(0, 120).trim() + "..."
    : prompt;
  const isPromptLong = prompt.length > 120;

  const hasChild = !!childSessionInfo;
  const { isError, isRunning, isCompleted } = resolveStepStatus(step, childSessionInfo);

  return (
    <div className="space-y-2.5">
      {/* Badge do tipo de agente (description já aparece no header do ToolStepRow) */}
      {(agentType || agentName) && (
        <div className="flex items-center gap-2 flex-wrap">
          {agentAvatar ? (
            <img
              src={agentAvatar}
              alt={agentName || "Agent"}
              className="h-4 w-4 rounded-full object-cover shrink-0"
              title={agentName}
            />
          ) : agentEmoji ? (
            <span className="text-xs" title={agentName}>{agentEmoji}</span>
          ) : null}
          {agentName && (
            <span className="text-xs font-medium text-primary/70">
              {agentName}
            </span>
          )}
          {agentType && (
            <Badge variant="info" className="text-xs py-0 px-1.5">
              {agentType}
            </Badge>
          )}
        </div>
      )}

      {/* Prompt — inline com borda esquerda accent */}
      {prompt && (
        <ToolQuote>
          <div className="text-muted-foreground">
            {promptExpanded ? (
              <MarkdownRenderer content={prompt} className="text-xs" />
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

      {/* Live status da sessão filha — exibido quando há childSessionInfo */}
      {hasChild && (
        <div className="rounded border border-foreground/10 bg-muted/20 px-2.5 py-2 space-y-1.5">
          {/* Linha de status */}
          <div className="flex items-center gap-1.5 text-xs">
            <StatusIcon isRunning={isRunning} isCompleted={isCompleted} isError={isError} agentEmoji={agentEmoji} />
            <span className={cn("font-medium", statusTextColor({ isRunning, isCompleted, isError }))}>
              {statusLabel({ isRunning, isCompleted, isError })}
            </span>
            <CountersBadge messageCount={childSessionInfo.messageCount} toolCount={childSessionInfo.toolCount} />
            {childSessionInfo.lastActivity && (
              <span className="text-muted-foreground/40 ml-auto shrink-0">
                {new Date(childSessionInfo.lastActivity).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
              </span>
            )}
          </div>

          {/* Botão de navegação */}
          {onNavigate && (
            <Button
              variant="ghost"
              onClick={(e) => { e.stopPropagation(); onNavigate(childSessionInfo.sessionId); }}
              className="flex items-center gap-1 text-xs text-primary/70 hover:text-primary h-auto p-0 group"
            >
              <span>Ver execução</span>
              <ArrowRight className="h-2.5 w-2.5 transition-transform group-hover:translate-x-0.5" />
            </Button>
          )}
        </div>
      )}

      {/* Resultado — colapsável flat */}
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

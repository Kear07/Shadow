"use client";

import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/design-system";
import type { ToolStep, TodoItem } from "@shadow/shared";
import { normalizeToolName } from "../utils";
import { useChatStore } from "@/store/chatStore";
import { TODO_TOOL_NAMES } from "./constants";
import {
  ChevronRight,
  ChevronUp,
  CheckCircle2,
  XCircle,
  CircleDot,
  Clock,
  ListTodo,
  Circle,
} from "lucide-react";

/**
 * Checks if a list of toolSteps contains any todowrite call.
 */
export function hasTodoWriteStep(toolSteps: ToolStep[] | undefined): boolean {
  if (!toolSteps || toolSteps.length === 0) return false;
  return toolSteps.some((s) => TODO_TOOL_NAMES.has(normalizeToolName(s.toolName)));
}

/** Pill border/bg/text color based on done/stale state */
function todoPillColors(allDone: boolean, hasStale: boolean): string {
  if (allDone) return "bg-success/10 border-success/30 text-success hover:bg-success/15";
  if (hasStale) return "bg-warning/10 border-warning/30 text-warning hover:bg-warning/15";
  return "bg-primary/10 border-primary/30 text-primary hover:bg-primary/15";
}

/** Icon for in_progress todo — varies by streaming state */
function TodoInProgressIcon({ streaming }: Readonly<{ streaming: boolean }>) {
  if (streaming) return <CircleDot className="h-3.5 w-3.5 text-primary shrink-0 mt-px" />;
  return <Clock className="h-3.5 w-3.5 text-warning shrink-0 mt-px" />;
}

/**
 * Widget de todos inline — pill compacto com click-to-expand popover.
 *
 * Só renderiza se `isLastTodoMessage` for true (indica que esta é a ÚLTIMA
 * mensagem com todowrite na conversa — evita repetição em cada mensagem).
 * StreamingBubble sempre passa isLastTodoMessage=true (streaming é sempre o mais recente).
 *
 * Extrai os todos do ÚLTIMO step de todowrite nos toolSteps da mensagem.
 *
 * `isStreaming` é lido diretamente da store (estado global da sessão), não via prop.
 * Isso resolve o bug onde mensagens já finalizadas (MessageBubble) não recebiam
 * isStreaming=true mesmo com a sessão ainda ativa — causando "Tarefas interrompidas"
 * incorretamente durante streaming.
 */
export function InlineTodoSummary({
  toolSteps,
  isLastTodoMessage,
}: Readonly<{
  toolSteps: ToolStep[];
  isLastTodoMessage: boolean;
}>) {
  const isStreaming = useChatStore((s) => s.isStreaming);
  const [isOpen, setIsOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  // Encontrar o último step de todowrite
  const lastTodoStep = useMemo(() => {
    for (let i = toolSteps.length - 1; i >= 0; i--) {
      const name = normalizeToolName(toolSteps[i].toolName);
      if (TODO_TOOL_NAMES.has(name)) return toolSteps[i];
    }
    return null;
  }, [toolSteps]);

  // Fechar popover ao clicar fora
  useEffect(() => {
    if (!isOpen) return;
    function handleClickOutside(e: MouseEvent) {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(e.target as Node) &&
        triggerRef.current &&
        !triggerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen]);

  // Fechar popover com Escape (acessibilidade/consistência com outros dropdowns)
  useEffect(() => {
    if (!isOpen) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setIsOpen(false);
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen]);

  if (!isLastTodoMessage || !lastTodoStep) return null;

  const args = lastTodoStep.args as { todos?: Array<{ content: string; status: string; priority: string }> } | undefined;
  const rawTodos = args?.todos;

  if (!rawTodos || !Array.isArray(rawTodos) || rawTodos.length === 0) return null;

  const todos: TodoItem[] = rawTodos.map((t, idx) => ({
    id: `inline-todo-${lastTodoStep.id}-${idx}`,
    content: t.content || "",
    status: (t.status as TodoItem["status"]) || "pending",
    priority: (t.priority as TodoItem["priority"]) || "medium",
  }));

  const completed = todos.filter((t) => t.status === "completed").length;
  const inProgress = todos.filter((t) => t.status === "in_progress").length;
  const total = todos.length;
  const allDone = completed === total;
  const progressPercent = total > 0 ? Math.round((completed / total) * 100) : 0;
  const hasStale = !isStreaming && inProgress > 0;

  return (
    <div className="relative mt-1.5">
      {/* Pill trigger — compact with progress */}
      <Button
        ref={triggerRef}
        variant="ghost"
        onClick={() => setIsOpen(!isOpen)}
        className={cn(
          "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium h-auto",
          "border duration-150 cursor-pointer select-none",
          "hover:shadow-sm active:scale-[0.98]",
          todoPillColors(allDone, hasStale),
        )}
      >
        {/* Ícone com possível spinner */}
        {isStreaming && inProgress > 0 ? (
          <CircleDot className="h-3 w-3 shrink-0" />
        ) : (
          <ListTodo className="h-3 w-3 shrink-0" />
        )}

        {/* Progresso */}
        <span>{completed}/{total}</span>

        {/* Mini barra de progresso */}
        <div className="w-10 h-1 rounded-full bg-current/20 overflow-hidden">
          <div
            className="h-full rounded-full bg-current transition-[width] duration-300"
            style={{ width: `${progressPercent}%` }}
          />
        </div>

        {/* Seta de expansão */}
        {isOpen ? (
          <ChevronUp className="h-3 w-3 shrink-0 opacity-50" />
        ) : (
          <ChevronRight className="h-3 w-3 shrink-0 opacity-50" />
        )}
      </Button>

      {/* Popover expandido — abre pra cima flutuante */}
      {isOpen && (
        <div
          ref={popoverRef}
          className={cn(
            "absolute bottom-full left-0 mb-1.5 w-72 max-h-64 overflow-hidden z-50",
            "bg-popover rounded-lg ds-popover",
            "animate-in fade-in slide-in-from-bottom-2 duration-150",
          )}
        >
          {/* Header */}
          <div className="flex items-center gap-2 px-3 py-2 border-b border-foreground/10 bg-muted/30">
            <ListTodo className="h-3.5 w-3.5 text-primary shrink-0" />
            <span className="text-xs font-medium text-foreground flex-1">Tarefas</span>
            <span className="text-xs text-muted-foreground">
              {completed}/{total}
            </span>
            <div className="w-12 h-1 rounded-full bg-border overflow-hidden">
              <div
                className={cn(
                  "h-full rounded-full transition-[width] duration-300",
                  allDone ? "bg-success" : "bg-primary",
                )}
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>

          {/* Stale warning */}
          {hasStale && (
            <div className="px-3 py-1.5 bg-warning/5 border-b border-warning/20">
              <span className="text-xs text-warning flex items-center gap-1">
                <Clock className="h-3 w-3" />
                {inProgress} tarefa{inProgress > 1 ? "s" : ""} interrompida{inProgress > 1 ? "s" : ""}
              </span>
            </div>
          )}

          {/* Lista */}
          <div className="overflow-y-auto max-h-48 p-1.5 space-y-0.5">
            {todos.map((todo) => (
              <div
                key={todo.id}
                className={cn(
                  "flex items-start gap-2 px-2.5 py-1.5 rounded-md text-left",
                  todo.status === "cancelled" && "opacity-50",
                  todo.status === "in_progress" && isStreaming && "bg-primary/5",
                  todo.status === "in_progress" && !isStreaming && "bg-warning/5",
                )}
              >
                {todo.status === "completed" ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-success shrink-0 mt-px" />
                ) : todo.status === "cancelled" ? (
                  <XCircle className="h-3.5 w-3.5 text-muted-foreground shrink-0 mt-px" />
                ) : todo.status === "in_progress" ? (
                  <TodoInProgressIcon streaming={isStreaming} />
                ) : (
                  <Circle className="h-3.5 w-3.5 text-muted-foreground/50 shrink-0 mt-px" />
                )}
                <span
                  className={cn(
                    "text-xs leading-relaxed flex-1",
                    todo.status === "completed" || todo.status === "cancelled"
                      ? "text-muted-foreground line-through"
                      : "text-foreground",
                  )}
                >
                  {todo.content}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}


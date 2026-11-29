"use client";

import { cn } from "@/lib/utils";
import type { TodoItem } from "@shadow/shared";
import {
  CheckCircle2,
  Circle,
  CircleDot,
  XCircle,
  ListTodo,
  ChevronUp,
  ChevronDown,
  Minus,
  Clock,
  X,
} from "lucide-react";
import { useState, useRef, useEffect, useCallback } from "react";
import { Button, Pressable } from "@/design-system";

interface TodoListProps {
  todos: TodoItem[];
  isStreaming?: boolean;
}

/** Pill border/bg/text color based on done/stale state */
function todoPillColors(allDone: boolean, hasStale: boolean): string {
  if (allDone) return "bg-success/10 border-success/30 text-success hover:bg-success/15";
  if (hasStale) return "bg-warning/10 border-warning/30 text-warning hover:bg-warning/15";
  return "bg-primary/10 border-primary/30 text-primary hover:bg-primary/15";
}

/** Ícone e cor por status — com awareness de streaming */
function statusIcon(status: TodoItem["status"], isStreaming: boolean) {
  switch (status) {
    case "completed":
      return <CheckCircle2 className="h-3.5 w-3.5 text-success shrink-0" />;
    case "in_progress":
      // Se não está streaming, o in_progress provavelmente ficou preso — mostra ícone estático
      if (!isStreaming) {
        return <Clock className="h-3.5 w-3.5 text-warning shrink-0" />;
      }
      return <CircleDot className="h-3.5 w-3.5 text-primary shrink-0" />;
    case "cancelled":
      return <XCircle className="h-3.5 w-3.5 text-muted-foreground shrink-0" />;
    case "pending":
    default:
      return <Circle className="h-3.5 w-3.5 text-muted-foreground shrink-0" />;
  }
}

/** Indicador de prioridade compacto */
function priorityIndicator(priority: TodoItem["priority"]) {
  switch (priority) {
    case "high":
      return (
        <span className="inline-flex items-center gap-0.5 text-destructive shrink-0" title="Alta">
          <ChevronUp className="h-3 w-3" />
        </span>
      );
    case "medium":
      return (
        <span className="inline-flex items-center gap-0.5 text-warning shrink-0" title="Média">
          <Minus className="h-3 w-3" />
        </span>
      );
    case "low":
      return (
        <span className="inline-flex items-center gap-0.5 text-muted-foreground/50 shrink-0" title="Baixa">
          <ChevronDown className="h-3 w-3" />
        </span>
      );
  }
}

/**
 * Widget flutuante de tarefas — posicionado acima do ChatInput.
 *
 * Quando colapsado: pill compacto com progresso.
 * Quando expandido: popover com lista completa.
 *
 * Se o agente não está mais em streaming e há itens in_progress,
 * troca o spinner por ícone de relógio (stale indicator).
 */
export function TodoList({ todos, isStreaming = false }: Readonly<TodoListProps>) {
  const [isOpen, setIsOpen] = useState(false);
  const [isDismissed, setIsDismissed] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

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

  // Reset dismiss quando os todos mudam (nova interação)
  useEffect(() => {
    setIsDismissed(false);
  }, [todos.length]);

  const handleDismiss = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    setIsDismissed(true);
    setIsOpen(false);
  }, []);

  if (todos.length === 0 || isDismissed) return null;

  const completed = todos.filter((t) => t.status === "completed").length;
  const inProgress = todos.filter((t) => t.status === "in_progress").length;
  const total = todos.length;
  const progressPercent = total > 0 ? Math.round((completed / total) * 100) : 0;
  const allDone = completed === total;
  const hasStale = !isStreaming && inProgress > 0;

  return (
    <div className="relative inline-flex">
      {/* Pill trigger */}
      <Button
        ref={triggerRef}
        onClick={() => setIsOpen(!isOpen)}
        variant="ghost"
        size="sm"
        className={cn(
          "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium",
          "border cursor-pointer select-none h-auto",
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

        {/* Botão de fechar */}
        <Pressable
          onClick={handleDismiss}
          className="ml-0.5 rounded-full p-0.5 hover:bg-current/10 transition-colors"
        >
          <X className="h-2.5 w-2.5" />
        </Pressable>
      </Button>

      {/* Popover (expandido pra cima) */}
      {isOpen && (
        <div
          ref={popoverRef}
          className={cn(
            "absolute bottom-full left-0 mb-2 z-50",
            "w-72 max-h-64 overflow-hidden",
            "bg-popover border border-border rounded-lg shadow-lg",
            "animate-in fade-in slide-in-from-bottom-2 duration-150",
          )}
        >
          {/* Header */}
          <div className="flex items-center gap-2 px-3 py-2 border-b border-border/50 bg-muted/30">
            <ListTodo className="h-3.5 w-3.5 text-primary shrink-0" />
            <span className="text-xs font-medium text-foreground flex-1">Tarefas</span>
            <span className="text-xs text-muted-foreground">
              {completed}/{total}
            </span>
            <div className="w-12 h-1 rounded-full bg-border overflow-hidden">
              <div
                className="h-full bg-primary rounded-full transition-[width] duration-300"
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
            {todos.map((todo, idx) => (
              <div
                key={todo.id ?? `todo-fallback-${idx}`}
                className={cn(
                  "flex items-start gap-2 px-2.5 py-1.5 rounded-md text-left",
                  todo.status === "cancelled" && "opacity-50",
                  todo.status === "in_progress" && isStreaming && "bg-primary/5",
                  todo.status === "in_progress" && !isStreaming && "bg-warning/5",
                )}
              >
                {statusIcon(todo.status, isStreaming)}
                <span
                  className={cn(
                    "text-xs leading-relaxed flex-1",
                    (todo.status === "completed" || todo.status === "cancelled")
                      ? "text-muted-foreground line-through"
                      : "text-foreground",
                  )}
                >
                  {todo.content}
                </span>
                {priorityIndicator(todo.priority)}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

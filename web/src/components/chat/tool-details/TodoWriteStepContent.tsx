"use client";

import { cn } from "@/lib/utils";
import type { ToolStep, TodoItem } from "@shadow/shared";
import { GenericStepContent } from "./GenericStepContent";
import { ProgressBar } from "@/design-system";
import {
  CheckCircle2,
  XCircle,
  CircleDot,
  ChevronUp,
  ChevronDown,
  ListTodo,
  Circle,
  Minus,
} from "lucide-react";

/**
 * Renderiza o conteúdo de um step "todowrite" como lista visual de tarefas,
 * reutilizando o mesmo estilo do TodoList.tsx.
 */
export function TodoWriteStepContent({ step }: Readonly<{ step: ToolStep }>) {
  const args = step.args as { todos?: Array<{ content: string; status: string; priority: string }> } | undefined;
  const rawTodos = args?.todos;

  if (!rawTodos || !Array.isArray(rawTodos) || rawTodos.length === 0) {
    return <GenericStepContent step={step} />;
  }

  const todos: TodoItem[] = rawTodos.map((t, idx) => ({
    id: `todo-step-${step.id}-${idx}`,
    content: t.content || "",
    status: (t.status as TodoItem["status"]) || "pending",
    priority: (t.priority as TodoItem["priority"]) || "medium",
  }));

  const completed = todos.filter((t) => t.status === "completed").length;
  const total = todos.length;

  const PriorityIndicators: Record<TodoItem["priority"], React.ReactNode> = {
    high: (
      <span className="inline-flex items-center gap-0.5 text-destructive" title="Prioridade alta">
        <ChevronUp className="h-2.5 w-2.5" />
        <span className="text-xs font-semibold uppercase leading-none">Alta</span>
      </span>
    ),
    medium: (
      <span className="inline-flex items-center gap-0.5 text-warning" title="Prioridade média">
        <Minus className="h-2.5 w-2.5" />
        <span className="text-xs font-semibold uppercase leading-none">Média</span>
      </span>
    ),
    low: (
      <span className="inline-flex items-center gap-0.5 text-muted-foreground/50" title="Prioridade baixa">
        <ChevronDown className="h-2.5 w-2.5" />
        <span className="text-xs font-semibold uppercase leading-none">Baixa</span>
      </span>
    ),
  };

  const StatusIcons: Record<TodoItem["status"], React.ReactNode> = {
    completed: <CheckCircle2 className="h-3 w-3 text-success shrink-0" />,
    in_progress: <CircleDot className="h-3 w-3 text-primary shrink-0" />,
    cancelled: <XCircle className="h-3 w-3 text-muted-foreground shrink-0" />,
    pending: <Circle className="h-3 w-3 text-muted-foreground/50 shrink-0" />,
  };

  return (
    <div className="space-y-1">
      {/* Header com progresso */}
      <div className="flex items-center gap-2 text-xs text-muted-foreground px-0.5">
        <ListTodo className="h-3 w-3 text-primary shrink-0" />
        <span className="font-medium">Tarefas</span>
        <span className="text-muted-foreground/60">{completed}/{total}</span>
        <ProgressBar progress={total > 0 ? Math.round((completed / total) * 100) : 0} className="w-10" />
      </div>

      {/* Lista de todos */}
      <div className="space-y-0.5">
        {todos.map((todo) => (
          <div
            key={todo.id}
            className={cn(
              "flex items-start gap-1.5 px-1.5 py-1 rounded text-xs",
              todo.status === "cancelled" && "opacity-50",
              todo.status === "in_progress" && "bg-primary/5",
            )}
          >
            {StatusIcons[todo.status]}
            <span
              className={cn(
                "flex-1 leading-relaxed",
                todo.status === "completed"
                  ? "text-muted-foreground line-through"
                  : todo.status === "cancelled"
                    ? "text-muted-foreground line-through"
                    : "text-foreground",
              )}
            >
              {todo.content}
            </span>
            {PriorityIndicators[todo.priority]}
          </div>
        ))}
      </div>
    </div>
  );
}

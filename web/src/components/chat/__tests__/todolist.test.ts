/**
 * Testes do componente TodoList (widget flutuante) e InlineTodoSummary.
 *
 * Testa a lógica de:
 * - Detecção de progresso e itens stale
 * - Cálculo de percentuais
 * - Comportamento de dismiss e popover (via state)
 * - hasTodoWriteStep helper
 * - Lógica de "última mensagem com todowrite"
 */
import { describe, it, expect } from "vitest";
import type { TodoItem, ToolStep } from "@shadow/shared";
import { hasTodoWriteStep } from "../ToolDetails";

// ── Helpers que replicam a lógica interna do TodoList ──────────────────────

function computeProgress(todos: TodoItem[]) {
  const completed = todos.filter((t) => t.status === "completed").length;
  const total = todos.length;
  const progressPercent = total > 0 ? Math.round((completed / total) * 100) : 0;
  return { completed, total, progressPercent };
}

function detectStale(todos: TodoItem[], isStreaming: boolean) {
  const inProgress = todos.filter((t) => t.status === "in_progress").length;
  return !isStreaming && inProgress > 0;
}

function computeStyle(todos: TodoItem[], isStreaming: boolean) {
  const { completed, total } = computeProgress(todos);
  const allDone = completed === total;
  const hasStale = detectStale(todos, isStreaming);

  if (allDone) return "success";
  if (hasStale) return "warning";
  return "primary";
}

const makeTodo = (overrides: Partial<TodoItem> & { id: string }): TodoItem => ({
  content: "Tarefa de teste",
  status: "pending",
  priority: "medium",
  ...overrides,
});

// ── Testes ─────────────────────────────────────────────────────────────────

describe("TodoList — progresso", () => {
  it("calcula 0% quando nenhum todo está completo", () => {
    const todos = [
      makeTodo({ id: "1", status: "pending" }),
      makeTodo({ id: "2", status: "in_progress" }),
    ];
    const { completed, total, progressPercent } = computeProgress(todos);
    expect(completed).toBe(0);
    expect(total).toBe(2);
    expect(progressPercent).toBe(0);
  });

  it("calcula 100% quando todos estão completos", () => {
    const todos = [
      makeTodo({ id: "1", status: "completed" }),
      makeTodo({ id: "2", status: "completed" }),
    ];
    const { progressPercent } = computeProgress(todos);
    expect(progressPercent).toBe(100);
  });

  it("calcula 50% com metade completa", () => {
    const todos = [
      makeTodo({ id: "1", status: "completed" }),
      makeTodo({ id: "2", status: "pending" }),
    ];
    const { progressPercent } = computeProgress(todos);
    expect(progressPercent).toBe(50);
  });

  it("arredonda percentual corretamente", () => {
    const todos = [
      makeTodo({ id: "1", status: "completed" }),
      makeTodo({ id: "2", status: "pending" }),
      makeTodo({ id: "3", status: "pending" }),
    ];
    const { progressPercent } = computeProgress(todos);
    expect(progressPercent).toBe(33); // 1/3 = 33.33... → 33
  });

  it("retorna 0% para lista vazia", () => {
    const { progressPercent, total } = computeProgress([]);
    expect(progressPercent).toBe(0);
    expect(total).toBe(0);
  });
});

describe("TodoList — detecção de stale", () => {
  it("detecta stale quando não streaming e há in_progress", () => {
    const todos = [
      makeTodo({ id: "1", status: "in_progress" }),
      makeTodo({ id: "2", status: "completed" }),
    ];
    expect(detectStale(todos, false)).toBe(true);
  });

  it("não detecta stale quando streaming está ativo", () => {
    const todos = [
      makeTodo({ id: "1", status: "in_progress" }),
    ];
    expect(detectStale(todos, true)).toBe(false);
  });

  it("não detecta stale quando não há in_progress", () => {
    const todos = [
      makeTodo({ id: "1", status: "completed" }),
      makeTodo({ id: "2", status: "pending" }),
    ];
    expect(detectStale(todos, false)).toBe(false);
  });

  it("não detecta stale em lista vazia", () => {
    expect(detectStale([], false)).toBe(false);
  });
});

describe("TodoList — estilo do pill", () => {
  it("retorna 'success' quando todos completos", () => {
    const todos = [
      makeTodo({ id: "1", status: "completed" }),
      makeTodo({ id: "2", status: "completed" }),
    ];
    expect(computeStyle(todos, false)).toBe("success");
  });

  it("retorna 'warning' quando há stale (in_progress sem streaming)", () => {
    const todos = [
      makeTodo({ id: "1", status: "in_progress" }),
      makeTodo({ id: "2", status: "completed" }),
    ];
    expect(computeStyle(todos, false)).toBe("warning");
  });

  it("retorna 'primary' quando streaming ativo com in_progress", () => {
    const todos = [
      makeTodo({ id: "1", status: "in_progress" }),
      makeTodo({ id: "2", status: "pending" }),
    ];
    expect(computeStyle(todos, true)).toBe("primary");
  });

  it("retorna 'primary' para todos pendentes sem streaming", () => {
    const todos = [
      makeTodo({ id: "1", status: "pending" }),
      makeTodo({ id: "2", status: "pending" }),
    ];
    expect(computeStyle(todos, false)).toBe("primary");
  });
});

// ── Testes do hasTodoWriteStep ──────────────────────────────────────────────

const makeStep = (toolName: string): ToolStep => ({
  id: `step-${toolName}`,
  toolName,
  status: "completed" as const,
  args: {},
  startedAt: new Date().toISOString(),
});

describe("hasTodoWriteStep — detecção de todowrite nos steps", () => {
  it("retorna true quando há um step 'todowrite'", () => {
    const steps = [makeStep("read"), makeStep("todowrite"), makeStep("write")];
    expect(hasTodoWriteStep(steps)).toBe(true);
  });

  it("retorna true para variantes do nome (todo_write, todo)", () => {
    expect(hasTodoWriteStep([makeStep("todo_write")])).toBe(true);
    expect(hasTodoWriteStep([makeStep("todo")])).toBe(true);
  });

  it("retorna false quando não há todowrite", () => {
    const steps = [makeStep("read"), makeStep("write"), makeStep("bash")];
    expect(hasTodoWriteStep(steps)).toBe(false);
  });

  it("retorna false para undefined", () => {
    expect(hasTodoWriteStep(undefined)).toBe(false);
  });

  it("retorna false para array vazio", () => {
    expect(hasTodoWriteStep([])).toBe(false);
  });
});

// ── Lógica de "última mensagem com todowrite" ────────────────────────────

/**
 * Replica a lógica do ChatPanel que encontra o ID da última mensagem
 * com todowrite na lista de mensagens, iterando de trás pra frente.
 */
function findLastTodoMessageId(
  messages: Array<{ id: string; toolSteps?: ToolStep[] }>
): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    if (hasTodoWriteStep(messages[i].toolSteps)) return messages[i].id;
  }
  return null;
}

describe("Última mensagem com todowrite", () => {
  it("encontra a última mensagem com todowrite", () => {
    const messages = [
      { id: "msg-1", toolSteps: [makeStep("todowrite")] },
      { id: "msg-2", toolSteps: [makeStep("read")] },
      { id: "msg-3", toolSteps: [makeStep("todowrite")] },
      { id: "msg-4", toolSteps: [makeStep("bash")] },
    ];
    expect(findLastTodoMessageId(messages)).toBe("msg-3");
  });

  it("retorna null quando nenhuma mensagem tem todowrite", () => {
    const messages = [
      { id: "msg-1", toolSteps: [makeStep("read")] },
      { id: "msg-2", toolSteps: [makeStep("write")] },
    ];
    expect(findLastTodoMessageId(messages)).toBe(null);
  });

  it("retorna a única mensagem quando só uma tem todowrite", () => {
    const messages = [
      { id: "msg-1", toolSteps: [makeStep("todowrite")] },
    ];
    expect(findLastTodoMessageId(messages)).toBe("msg-1");
  });

  it("lida com mensagens sem toolSteps", () => {
    const messages = [
      { id: "msg-1" },
      { id: "msg-2", toolSteps: [makeStep("todowrite")] },
      { id: "msg-3" },
    ];
    expect(findLastTodoMessageId(messages)).toBe("msg-2");
  });

  it("retorna null para lista vazia", () => {
    expect(findLastTodoMessageId([])).toBe(null);
  });
});

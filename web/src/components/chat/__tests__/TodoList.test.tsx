/**
 * @vitest-environment happy-dom
 *
 * Testes do TodoList — widget flutuante de tarefas com pill trigger e popover.
 *
 * Cobre:
 * - Lista vazia retorna null
 * - Pending item com ícone Circle
 * - In-progress item com ícone CircleDot (streaming) e Clock (stale)
 * - Completed item com ícone CheckCircle2 e line-through
 * - Mix de status com progresso correto
 * - Progress bar com largura proporcional
 * - Indicadores de prioridade (high, medium, low)
 * - Múltiplos itens renderizados na ordem
 * - Dismiss fecha e esconde o widget
 * - Popover abre/fecha com clique no pill
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import type { TodoItem } from "@shadow/shared";

// ─── Mocks ──────────────────────────────────────────────────────

vi.mock("@/lib/utils", () => ({ cn: (...args: unknown[]) => args.filter(Boolean).join(" ") }));

import { TodoList } from "../TodoList";

// ─── Helpers ────────────────────────────────────────────────────

function makeTodo(overrides: Partial<TodoItem> & { id: string; content: string }): TodoItem {
  return { status: "pending", priority: "medium", ...overrides };
}

afterEach(cleanup);

// ─── Tests ──────────────────────────────────────────────────────

describe("TodoList", () => {
  it("retorna null quando a lista está vazia", () => {
    const { container } = render(<TodoList todos={[]} />);
    expect(container.innerHTML).toBe("");
  });

  it("renderiza pill com item pending e ícone Circle no popover", () => {
    const todos: TodoItem[] = [makeTodo({ id: "1", content: "Tarefa pendente" })];
    render(<TodoList todos={todos} />);

    // Pill mostra contagem 0/1
    expect(screen.getByText("0/1")).toBeInTheDocument();

    // Abre popover
    fireEvent.click(screen.getByRole("button", { name: /0\/1/i }));
    expect(screen.getByText("Tarefa pendente")).toBeInTheDocument();
    expect(screen.getAllByTestId("icon-circle").length).toBeGreaterThanOrEqual(1);
  });

  it("renderiza item in_progress com CircleDot quando isStreaming=true", () => {
    const todos: TodoItem[] = [makeTodo({ id: "1", content: "Processando", status: "in_progress" })];
    render(<TodoList todos={todos} isStreaming />);

    // Pill mostra spinner icon (CircleDot) no trigger quando streaming + in_progress
    expect(screen.getAllByTestId("icon-circle-dot").length).toBeGreaterThanOrEqual(1);

    // Abre popover e verifica ícone dentro da lista
    fireEvent.click(screen.getByRole("button", { name: /0\/1/i }));
    expect(screen.getByText("Processando")).toBeInTheDocument();
  });

  it("renderiza item in_progress com Clock quando isStreaming=false (stale)", () => {
    const todos: TodoItem[] = [makeTodo({ id: "1", content: "Travou", status: "in_progress" })];
    render(<TodoList todos={todos} isStreaming={false} />);

    // Pill mostra ListTodo (não streaming)
    expect(screen.getAllByTestId("icon-list-todo").length).toBeGreaterThanOrEqual(1);

    // Abre popover — stale warning deve aparecer
    fireEvent.click(screen.getByRole("button", { name: /0\/1/i }));
    expect(screen.getByText("Travou")).toBeInTheDocument();
    expect(screen.getAllByTestId("icon-clock").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/tarefa interrompida/i)).toBeInTheDocument();
  });

  it("renderiza item completed com CheckCircle2 e line-through", () => {
    const todos: TodoItem[] = [makeTodo({ id: "1", content: "Feito", status: "completed" })];
    render(<TodoList todos={todos} />);

    // Pill mostra 1/1
    expect(screen.getByText("1/1")).toBeInTheDocument();

    // Abre popover
    fireEvent.click(screen.getByRole("button", { name: /1\/1/i }));
    expect(screen.getByText("Feito")).toBeInTheDocument();
    expect(screen.getAllByTestId("icon-check-circle2").length).toBeGreaterThanOrEqual(1);

    // line-through na classe do texto
    const textEl = screen.getByText("Feito");
    expect(textEl.className).toContain("line-through");
  });

  it("calcula progresso correto com mix de statuses", () => {
    const todos: TodoItem[] = [
      makeTodo({ id: "1", content: "A", status: "completed" }),
      makeTodo({ id: "2", content: "B", status: "in_progress" }),
      makeTodo({ id: "3", content: "C", status: "pending" }),
      makeTodo({ id: "4", content: "D", status: "completed" }),
    ];
    render(<TodoList todos={todos} isStreaming />);

    // 2 completed de 4 total = "2/4"
    expect(screen.getByText("2/4")).toBeInTheDocument();
  });

  it("progress bar tem width proporcional ao progresso", () => {
    const todos: TodoItem[] = [
      makeTodo({ id: "1", content: "A", status: "completed" }),
      makeTodo({ id: "2", content: "B", status: "pending" }),
      makeTodo({ id: "3", content: "C", status: "pending" }),
      makeTodo({ id: "4", content: "D", status: "pending" }),
    ];
    const { container } = render(<TodoList todos={todos} />);

    // 1/4 = 25%
    // O pill trigger tem um div com style width
    const bars = container.querySelectorAll<HTMLElement>('[style*="width"]');
    const pillBar = Array.from(bars).find((el) => el.style.width === "25%");
    expect(pillBar).toBeTruthy();
  });

  it("renderiza indicadores de prioridade corretamente", () => {
    const todos: TodoItem[] = [
      makeTodo({ id: "1", content: "Urgente", priority: "high" }),
      makeTodo({ id: "2", content: "Normal", priority: "medium" }),
      makeTodo({ id: "3", content: "Baixa prioridade", priority: "low" }),
    ];
    render(<TodoList todos={todos} />);

    // Abre popover
    fireEvent.click(screen.getByRole("button", { name: /0\/3/i }));

    // Alta → ChevronUp, Média → Minus, Baixa → ChevronDown
    expect(screen.getByTitle("Alta")).toBeInTheDocument();
    expect(screen.getByTitle("Média")).toBeInTheDocument();
    expect(screen.getByTitle("Baixa")).toBeInTheDocument();

    expect(screen.getByTestId("icon-chevron-up")).toBeInTheDocument();
    expect(screen.getByTestId("icon-minus")).toBeInTheDocument();
    expect(screen.getByTestId("icon-chevron-down")).toBeInTheDocument();
  });

  it("renderiza múltiplos itens na ordem correta", () => {
    const todos: TodoItem[] = [
      makeTodo({ id: "1", content: "Primeiro" }),
      makeTodo({ id: "2", content: "Segundo" }),
      makeTodo({ id: "3", content: "Terceiro" }),
    ];
    render(<TodoList todos={todos} />);

    // Abre popover
    fireEvent.click(screen.getByRole("button", { name: /0\/3/i }));

    const items = screen.getAllByText(/Primeiro|Segundo|Terceiro/);
    expect(items).toHaveLength(3);
    expect(items[0].textContent).toBe("Primeiro");
    expect(items[1].textContent).toBe("Segundo");
    expect(items[2].textContent).toBe("Terceiro");
  });

  it("dismiss esconde o widget e fecha o popover", () => {
    const todos: TodoItem[] = [makeTodo({ id: "1", content: "Tarefa" })];
    const { container } = render(<TodoList todos={todos} />);

    // Widget visível
    expect(screen.getByText("0/1")).toBeInTheDocument();

    // Clica no X (dismiss) — Pressable renders as div[role="button"]
    const allInteractive = container.querySelectorAll('[role="button"], button');
    // The dismiss button is the small X (not the pill trigger)
    const pillBtn = screen.getByRole("button", { name: /0\/1/i });
    const dismissBtn = Array.from(allInteractive).find(b => b !== pillBtn);
    expect(dismissBtn).toBeTruthy();
    fireEvent.click(dismissBtn!);

    // Widget desaparece
    expect(container.innerHTML).toBe("");
  });

  it("popover toggle — abre e fecha ao clicar no pill", () => {
    const todos: TodoItem[] = [makeTodo({ id: "1", content: "Tarefa" })];
    render(<TodoList todos={todos} />);

    const pill = screen.getByRole("button", { name: /0\/1/i });

    // Popover fechado — sem "Tarefas" header
    expect(screen.queryByText("Tarefas")).not.toBeInTheDocument();

    // Abre
    fireEvent.click(pill);
    expect(screen.getByText("Tarefas")).toBeInTheDocument();
    expect(screen.getByText("Tarefa")).toBeInTheDocument();

    // Fecha
    fireEvent.click(pill);
    expect(screen.queryByText("Tarefas")).not.toBeInTheDocument();
  });

  it("cancelled item renderiza com XCircle e opacity reduzida", () => {
    const todos: TodoItem[] = [
      makeTodo({ id: "1", content: "Cancelada", status: "cancelled" as TodoItem["status"] }),
    ];
    render(<TodoList todos={todos} />);

    fireEvent.click(screen.getByRole("button", { name: /0\/1/i }));
    expect(screen.getByText("Cancelada")).toBeInTheDocument();
    expect(screen.getByTestId("icon-x-circle")).toBeInTheDocument();

    // Verifica opacity-50 na classe do wrapper
    const textEl = screen.getByText("Cancelada");
    expect(textEl.closest('[class*="opacity-50"]')).toBeTruthy();
  });
});

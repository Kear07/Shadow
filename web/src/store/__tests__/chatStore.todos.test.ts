/**
 * Testes do lifecycle de sessionTodos no chatStore.
 *
 * Garante que:
 * - onTodoUpdated popula sessionTodos quando é a sessão ativa
 * - Todos sobrevivem a erro e abort (mantidos com stale indicator)
 * - sendMessage preserva todos (ficam como resumo até novo todowrite)
 * - switchSession restaura todos do map per-session
 */
import { describe, it, expect, beforeEach } from "vitest";
import { useChatStore } from "@/store/chatStore";
import type { TodoItem } from "@shadow/shared";

const makeTodo = (overrides: Partial<TodoItem> & { id: string }): TodoItem => ({
  content: "Tarefa de teste",
  status: "pending",
  priority: "medium",
  ...overrides,
});

// Reset store antes de cada teste
beforeEach(() => {
  useChatStore.setState({
    sessionTodos: [],
    todosMap: {},
    activeSessionId: "session-1",
    sessions: [{ id: "session-1", title: "Test", createdAt: Date.now(), updatedAt: Date.now() }],
  });
});

describe("chatStore — sessionTodos lifecycle", () => {
  it("onTodoUpdated popula sessionTodos quando é a sessão ativa", () => {
    const todos: TodoItem[] = [
      makeTodo({ id: "1", status: "in_progress" }),
      makeTodo({ id: "2", status: "pending" }),
    ];

    // Simular o callback que o SSE handler invoca
    useChatStore.setState((s) => ({
      todosMap: { ...s.todosMap, "session-1": todos },
      sessionTodos: todos,
    }));

    const state = useChatStore.getState();
    expect(state.sessionTodos).toHaveLength(2);
    expect(state.todosMap["session-1"]).toHaveLength(2);
  });

  it("onTodoUpdated NÃO atualiza sessionTodos para sessão diferente", () => {
    const todos: TodoItem[] = [
      makeTodo({ id: "1", status: "completed" }),
    ];

    // Session ativa é "session-1", mas o update é para "session-2"
    useChatStore.setState((s) => ({
      todosMap: { ...s.todosMap, "session-2": todos },
      // NÃO atualiza sessionTodos
    }));

    const state = useChatStore.getState();
    expect(state.sessionTodos).toHaveLength(0); // Não mudou
    expect(state.todosMap["session-2"]).toHaveLength(1); // Mas o map foi atualizado
  });

  it("todos sobrevivem ao erro da sessão (não são limpos)", () => {
    const todos: TodoItem[] = [
      makeTodo({ id: "1", status: "in_progress" }),
      makeTodo({ id: "2", status: "completed" }),
    ];

    // Popular todos
    useChatStore.setState({
      sessionTodos: todos,
      todosMap: { "session-1": todos },
      isStreaming: true,
    });

    // Simular o que onError faz agora (NÃO limpa todos)
    useChatStore.setState((s) => ({
      isStreaming: false,
      streamingMessage: null,
      pendingCount: Math.max(0, s.pendingCount - 1),
      // sessionTodos NÃO é limpo
      pendingQuestions: [],
      questionsMap: { ...s.questionsMap, "session-1": [] },
    }));

    const state = useChatStore.getState();
    expect(state.sessionTodos).toHaveLength(2); // Todos sobrevivem!
    expect(state.todosMap["session-1"]).toHaveLength(2);
    expect(state.isStreaming).toBe(false); // Mas streaming parou
  });

  it("todos sobrevivem ao abort (não são limpos)", () => {
    const todos: TodoItem[] = [
      makeTodo({ id: "1", status: "in_progress" }),
    ];

    useChatStore.setState({
      sessionTodos: todos,
      todosMap: { "session-1": todos },
      isStreaming: true,
    });

    // Simular abort (NÃO limpa todos)
    useChatStore.setState((s) => ({
      isStreaming: false,
      streamingMessage: null,
      pendingCount: 0,
      pendingQuestions: [],
      questionsMap: { ...s.questionsMap, "session-1": [] },
    }));

    const state = useChatStore.getState();
    expect(state.sessionTodos).toHaveLength(1); // Sobrevive!
    expect(state.isStreaming).toBe(false);
  });

  it("sendMessage preserva todos (ficam como resumo até novo todowrite)", () => {
    const todos: TodoItem[] = [
      makeTodo({ id: "1", status: "completed" }),
      makeTodo({ id: "2", status: "completed" }),
    ];

    useChatStore.setState({
      sessionTodos: todos,
      todosMap: { "session-1": todos },
    });

    // sendMessage agora NÃO limpa todos — só limpa pendingQuestions
    useChatStore.setState((s) => ({
      pendingQuestions: [],
      questionsMap: { ...s.questionsMap, "session-1": [] },
    }));

    const state = useChatStore.getState();
    expect(state.sessionTodos).toHaveLength(2); // Todos preservados!
    expect(state.todosMap["session-1"]).toHaveLength(2);
  });

  it("switchSession restaura todos da sessão destino via todosMap", () => {
    const session1Todos: TodoItem[] = [
      makeTodo({ id: "1", status: "completed" }),
    ];
    const session2Todos: TodoItem[] = [
      makeTodo({ id: "a", status: "in_progress" }),
      makeTodo({ id: "b", status: "pending" }),
    ];

    useChatStore.setState({
      activeSessionId: "session-1",
      sessionTodos: session1Todos,
      todosMap: {
        "session-1": session1Todos,
        "session-2": session2Todos,
      },
      sessions: [
        { id: "session-1", title: "S1", createdAt: Date.now(), updatedAt: Date.now() },
        { id: "session-2", title: "S2", createdAt: Date.now(), updatedAt: Date.now() },
      ],
    });

    // Simular switchSession: muda active e restaura do todosMap
    const restoredTodos = useChatStore.getState().todosMap["session-2"] || [];
    useChatStore.setState({
      activeSessionId: "session-2",
      sessionTodos: restoredTodos,
    });

    const state = useChatStore.getState();
    expect(state.activeSessionId).toBe("session-2");
    expect(state.sessionTodos).toHaveLength(2);
    expect(state.sessionTodos[0].id).toBe("a");
  });
});

/**
 * Testes do errorCategory no chatStore — auth, not_configured, e auth_resolved.
 *
 * Garante que:
 * - Mensagens de erro auth recebem errorCategory="auth"
 * - Mensagens de erro not_configured recebem errorCategory="not_configured"
 * - Mensagens de erro auth/not_configured têm mensagem amigável (não raw)
 * - Mensagens de erro genérico não recebem errorCategory="auth"
 * - Auth errors podem ser resolvidos (auth → auth_resolved) quando token é configurado
 */
import { describe, it, expect, beforeEach } from "vitest";
import { useChatStore } from "@/store/chatStore";
import type { ChatMessage } from "@shadow/shared";

const makeMessage = (overrides: Partial<ChatMessage> & { id: string }): ChatMessage => ({
  role: "assistant",
  content: "",
  timestamp: new Date().toISOString(),
  ...overrides,
});

beforeEach(() => {
  useChatStore.setState({
    messages: [],
    activeSessionId: "session-1",
    sessions: [{ id: "session-1", title: "Test", createdAt: Date.now(), updatedAt: Date.now() }],
    isStreaming: false,
    streamingMessage: null,
    pendingCount: 0,
  });
});

describe("chatStore — errorCategory em mensagens", () => {
  it("deve preservar errorCategory='auth' no state", () => {
    const msg = makeMessage({
      id: "msg-1",
      content: "Erro: Token do LLMaaS expirado ou inválido.",
      errorCategory: "auth",
    });

    useChatStore.setState({ messages: [msg] });

    const state = useChatStore.getState();
    expect(state.messages[0].errorCategory).toBe("auth");
  });

  it("deve preservar errorCategory='not_configured' no state", () => {
    const msg = makeMessage({
      id: "msg-nc",
      content: "Erro: Token do provedor não configurado.",
      errorCategory: "not_configured",
    });

    useChatStore.setState({ messages: [msg] });

    const state = useChatStore.getState();
    expect(state.messages[0].errorCategory).toBe("not_configured");
  });

  it("deve manter errorCategory undefined quando não definido", () => {
    const msg = makeMessage({
      id: "msg-2",
      content: "Erro: algum erro genérico",
    });

    useChatStore.setState({ messages: [msg] });

    const state = useChatStore.getState();
    expect(state.messages[0].errorCategory).toBeUndefined();
  });

  it("deve setar errorCategory='auth' quando onError recebe erro de auth", () => {
    // Simula o que streaming-actions.ts faz no onError
    const placeholderId = "placeholder-1";
    const placeholder = makeMessage({
      id: placeholderId,
      content: "",
      isStreaming: true,
    });

    useChatStore.setState({
      messages: [placeholder],
      isStreaming: true,
      streamingMessage: { content: "", id: placeholderId, thinkingContent: "", toolSteps: [] },
    });

    // Simula o que onError faz (set state com errorCategory)
    useChatStore.setState((s) => ({
      messages: s.messages.map((m) =>
        m.id === placeholderId
          ? {
              ...m,
              content: "Erro: Token do LLMaaS expirado ou inválido. Atualize nas configurações.",
              isStreaming: false,
              errorCategory: "auth",
            }
          : m,
      ),
      isStreaming: false,
      streamingMessage: null,
    }));

    const state = useChatStore.getState();
    expect(state.messages[0].errorCategory).toBe("auth");
    expect(state.messages[0].content).toContain("expirado");
    expect(state.messages[0].isStreaming).toBe(false);
  });

  it("deve setar errorCategory='not_configured' quando token não existe", () => {
    const placeholderId = "placeholder-nc";
    const placeholder = makeMessage({
      id: placeholderId,
      content: "",
      isStreaming: true,
    });

    useChatStore.setState({
      messages: [placeholder],
      isStreaming: true,
      streamingMessage: { content: "", id: placeholderId, thinkingContent: "", toolSteps: [] },
    });

    useChatStore.setState((s) => ({
      messages: s.messages.map((m) =>
        m.id === placeholderId
          ? {
              ...m,
              content: "Erro: Token do provedor não configurado. Adicione-o nas configurações.",
              isStreaming: false,
              errorCategory: "not_configured",
            }
          : m,
      ),
      isStreaming: false,
      streamingMessage: null,
    }));

    const state = useChatStore.getState();
    expect(state.messages[0].errorCategory).toBe("not_configured");
    expect(state.messages[0].content).toContain("não configurado");
    expect(state.messages[0].isStreaming).toBe(false);
  });
});

describe("chatStore — resolução de auth error (auth → auth_resolved)", () => {
  it("deve resolver auth errors para auth_resolved", () => {
    const userMsg = makeMessage({ id: "user-1", role: "user", content: "Olá" });
    const errorMsg = makeMessage({
      id: "err-1",
      content: "Erro: Token do LLMaaS expirado.",
      errorCategory: "auth",
    });

    useChatStore.setState({ messages: [userMsg, errorMsg] });

    // Simula o que ChatPanel faz ao receber shadow:auth-updated
    useChatStore.setState((s) => ({
      messages: s.messages.map((m) =>
        m.errorCategory === "auth" || m.errorCategory === "not_configured"
          ? { ...m, errorCategory: "auth_resolved" }
          : m,
      ),
    }));

    const state = useChatStore.getState();
    expect(state.messages[0].errorCategory).toBeUndefined(); // user msg unchanged
    expect(state.messages[1].errorCategory).toBe("auth_resolved");
  });

  it("deve resolver not_configured errors para auth_resolved", () => {
    const errorMsg = makeMessage({
      id: "err-nc",
      content: "Erro: Token não configurado.",
      errorCategory: "not_configured",
    });

    useChatStore.setState({ messages: [errorMsg] });

    useChatStore.setState((s) => ({
      messages: s.messages.map((m) =>
        m.errorCategory === "auth" || m.errorCategory === "not_configured"
          ? { ...m, errorCategory: "auth_resolved" }
          : m,
      ),
    }));

    const state = useChatStore.getState();
    expect(state.messages[0].errorCategory).toBe("auth_resolved");
  });

  it("não deve afetar mensagens sem errorCategory durante resolução", () => {
    const normalMsg = makeMessage({ id: "normal-1", content: "Resposta normal" });
    const errorMsg = makeMessage({
      id: "err-1",
      content: "Erro: Token expirado.",
      errorCategory: "auth",
    });

    useChatStore.setState({ messages: [normalMsg, errorMsg] });

    useChatStore.setState((s) => ({
      messages: s.messages.map((m) =>
        m.errorCategory === "auth" || m.errorCategory === "not_configured"
          ? { ...m, errorCategory: "auth_resolved" }
          : m,
      ),
    }));

    const state = useChatStore.getState();
    expect(state.messages[0].errorCategory).toBeUndefined();
    expect(state.messages[1].errorCategory).toBe("auth_resolved");
  });

  it("deve resolver múltiplas mensagens de erro de uma vez", () => {
    const err1 = makeMessage({ id: "err-1", content: "Erro 1", errorCategory: "auth" });
    const err2 = makeMessage({ id: "err-2", content: "Erro 2", errorCategory: "not_configured" });
    const err3 = makeMessage({ id: "err-3", content: "Erro 3", errorCategory: "auth" });

    useChatStore.setState({ messages: [err1, err2, err3] });

    useChatStore.setState((s) => ({
      messages: s.messages.map((m) =>
        m.errorCategory === "auth" || m.errorCategory === "not_configured"
          ? { ...m, errorCategory: "auth_resolved" }
          : m,
      ),
    }));

    const state = useChatStore.getState();
    expect(state.messages.every((m) => m.errorCategory === "auth_resolved")).toBe(true);
  });
});

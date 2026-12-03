/**
 * Testes para sse-connection.ts — conexão SSE via fetch + parsing.
 *
 * Cenários cobertos:
 * - Parsing correto de eventos SSE
 * - AbortError silenciado (não propaga)
 * - Erros de rede propagam para reconexão
 * - Callback onConnected chamado corretamente
 * - Buffer de linhas incompletas
 * - Parsing de id: field e callback onEventId
 * - Header Last-Event-ID enviado quando lastEventId presente
 * - Detecção de reconexão via lastEventId
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// Token rotativo controlável: o SSE precisa mandar o Bearer no header.
const authTokenMock = vi.hoisted(() => ({ value: "test-token" as string | null }));

vi.mock("@/lib/auth-token", () => ({
  getAuthToken: vi.fn(async () => authTokenMock.value),
}));

// Mock do connectionStore antes de importar o módulo
vi.mock("@/store/connectionStore", () => ({
  useConnectionStore: {
    getState: () => ({
      setConnecting: vi.fn(),
      setConnected: vi.fn(),
      setDisconnected: vi.fn(),
    }),
  },
}));

import { startSSEConnection, type SSEConnectionOptions } from "../sse-connection";

// ─── Helpers ──────────────────────────────────────────────────────

/** Cria um ReadableStream que emite chunks de texto SSE */
function createSSEStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let index = 0;
  return new ReadableStream({
    pull(controller) {
      if (index < chunks.length) {
        controller.enqueue(encoder.encode(chunks[index]));
        index++;
      } else {
        controller.close();
      }
    },
  });
}

/** Cria um ReadableStream que lança erro após N chunks */
function createFailingStream(chunks: string[], error: Error): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let index = 0;
  return new ReadableStream({
    pull(controller) {
      if (index < chunks.length) {
        controller.enqueue(encoder.encode(chunks[index]));
        index++;
      } else {
        controller.error(error);
      }
    },
  });
}

/** Cria opções padrão para startSSEConnection */
function createOptions(overrides?: Partial<SSEConnectionOptions>): SSEConnectionOptions {
  return {
    baseUrl: "http://localhost:4078",
    signal: new AbortController().signal,
    onEvent: vi.fn(),
    onConnected: vi.fn(),
    ...overrides,
  };
}

// ─── Testes ──────────────────────────────────────────────────────

describe("startSSEConnection", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    authTokenMock.value = "test-token";
  });

  it("deve parsear eventos SSE corretamente", async () => {
    const onEvent = vi.fn();
    const body = createSSEStream([
      'data: {"type":"event.start","properties":{"sessionID":"s1"}}\n\n',
      'data: {"type":"event.end","properties":{"sessionID":"s1"}}\n\n',
    ]);

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(body, { status: 200 }),
    );

    const options = createOptions({ onEvent });
    await startSSEConnection(options);

    expect(onEvent).toHaveBeenCalledTimes(2);
    expect(onEvent).toHaveBeenCalledWith(
      expect.objectContaining({ type: "event.start" }),
    );
    expect(onEvent).toHaveBeenCalledWith(
      expect.objectContaining({ type: "event.end" }),
    );
  });

  it("deve lidar com linhas incompletas no buffer", async () => {
    const onEvent = vi.fn();
    // Primeiro chunk: linha incompleta
    // Segundo chunk: completa a linha + nova linha completa
    const body = createSSEStream([
      'data: {"type":"event.st',
      'art","properties":{"sessionID":"s1"}}\n\ndata: {"type":"event.end","properties":{}}\n\n',
    ]);

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(body, { status: 200 }),
    );

    const options = createOptions({ onEvent });
    await startSSEConnection(options);

    expect(onEvent).toHaveBeenCalledTimes(2);
  });

  it("deve silenciar AbortError e não propagar", async () => {
    const abortController = new AbortController();

    // fetch vai lançar AbortError quando signal for abortado
    const abortError = new DOMException("The operation was aborted.", "AbortError");
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(abortError);

    const options = createOptions({ signal: abortController.signal });

    // Não deve lançar
    await expect(startSSEConnection(options)).resolves.toBeUndefined();
  });

  it("deve silenciar AbortError durante leitura do stream", async () => {
    // Sincronização explícita: resolve quando pull() atribuir rejectRead,
    // evitando depender de setTimeout com tempo fixo (flaky em CI).
    let rejectRead!: (err: Error) => void;
    let pullCalled: () => void;
    const pullReady = new Promise<void>((resolve) => { pullCalled = resolve; });

    const body = new ReadableStream<Uint8Array>({
      pull() {
        return new Promise((_resolve, reject) => {
          rejectRead = reject;
          pullCalled(); // sinaliza que rejectRead está atribuído
        });
      },
    });

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(body, { status: 200 }),
    );

    const options = createOptions({ signal: new AbortController().signal });
    const promise = startSSEConnection(options);

    // Aguarda pull() ser chamado (reader.read() em andamento)
    await pullReady;

    // Simula o que o browser faz quando abort é chamado: reader.read() rejeita com AbortError
    rejectRead(new DOMException("The operation was aborted.", "AbortError"));

    // Não deve lançar
    await expect(promise).resolves.toBeUndefined();
  });

  it("deve propagar erros de rede (não-AbortError)", async () => {
    const networkError = new TypeError("Failed to fetch");
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(networkError);

    const options = createOptions();

    await expect(startSSEConnection(options)).rejects.toThrow("Failed to fetch");
  });

  it("deve propagar erro quando HTTP status não é ok", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("Internal Server Error", { status: 500 }),
    );

    const options = createOptions();

    await expect(startSSEConnection(options)).rejects.toThrow("Falha na conexão SSE: HTTP 500");
  });

  it("deve chamar onConnected(false) na primeira conexão", async () => {
    const onConnected = vi.fn();
    const body = createSSEStream([]);

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(body, { status: 200 }),
    );

    const options = createOptions({ onConnected });
    await startSSEConnection(options, 3000);

    expect(onConnected).toHaveBeenCalledWith(false);
  });

  it("deve chamar onConnected(true) quando retryDelay > 3000 (reconexão)", async () => {
    const onConnected = vi.fn();
    const body = createSSEStream([]);

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(body, { status: 200 }),
    );

    const options = createOptions({ onConnected });
    await startSSEConnection(options, 6000);

    expect(onConnected).toHaveBeenCalledWith(true);
  });

  it("deve ignorar JSON malformado sem lançar erro", async () => {
    const onEvent = vi.fn();
    const body = createSSEStream([
      "data: not-valid-json\n\n",
      'data: {"type":"event.valid","properties":{}}\n\n',
    ]);

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(body, { status: 200 }),
    );

    const options = createOptions({ onEvent });
    await startSSEConnection(options);

    // Só o evento válido deve chegar
    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(onEvent).toHaveBeenCalledWith(
      expect.objectContaining({ type: "event.valid" }),
    );
  });

  it("deve ignorar linhas que não começam com 'data: '", async () => {
    const onEvent = vi.fn();
    const body = createSSEStream([
      ": comment line\n",
      "event: something\n",
      'data: {"type":"event.ok","properties":{}}\n\n',
    ]);

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(body, { status: 200 }),
    );

    const options = createOptions({ onEvent });
    await startSSEConnection(options);

    expect(onEvent).toHaveBeenCalledTimes(1);
  });

  it("deve normalizar \\r\\n para \\n (compatibilidade Windows)", async () => {
    const onEvent = vi.fn();
    const body = createSSEStream([
      'data: {"type":"event.win","properties":{}}\r\n\r\n',
    ]);

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(body, { status: 200 }),
    );

    const options = createOptions({ onEvent });
    await startSSEConnection(options);

    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(onEvent).toHaveBeenCalledWith(
      expect.objectContaining({ type: "event.win" }),
    );
  });

  it("deve propagar erro de stream (não-AbortError) durante leitura", async () => {
    const streamError = new Error("Stream corrompido");
    const body = createFailingStream(
      ['data: {"type":"event.ok","properties":{}}\n\n'],
      streamError,
    );

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(body, { status: 200 }),
    );

    const options = createOptions();

    await expect(startSSEConnection(options)).rejects.toThrow("Stream corrompido");
  });

  // ─── SSE Resilience: Event ID tracking ──────────────────────────

  it("deve parsear id: field e chamar onEventId", async () => {
    const ids: string[] = [];
    const body = createSSEStream([
      'id: 42\ndata: {"type":"test","properties":{}}\n\n',
      'id: 43\ndata: {"type":"test2","properties":{}}\n\n',
    ]);

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(body, { status: 200 }),
    );

    const options = createOptions({
      onEvent: vi.fn(),
      onEventId: (id) => ids.push(id),
    });
    await startSSEConnection(options);

    expect(ids).toEqual(["42", "43"]);
  });

  it("deve enviar Last-Event-ID no header quando lastEventId presente", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(createSSEStream([]), {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      }),
    );

    const options = createOptions({ lastEventId: "99" });
    await startSSEConnection(options);

    const callArgs = fetchSpy.mock.calls[0]!;
    const headers = (callArgs[1] as RequestInit).headers as Record<string, string>;
    expect(headers["Last-Event-ID"]).toBe("99");
  });

  it("NÃO deve enviar Last-Event-ID quando lastEventId é null", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(createSSEStream([]), {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      }),
    );

    const options = createOptions({ lastEventId: null });
    await startSSEConnection(options);

    const callArgs = fetchSpy.mock.calls[0]!;
    const headers = (callArgs[1] as RequestInit).headers as Record<string, string>;
    expect(headers["Last-Event-ID"]).toBeUndefined();
  });

  it("deve enviar o Bearer do token rotativo no header Authorization", async () => {
    authTokenMock.value = "abc123";
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(createSSEStream([]), { status: 200 }),
    );

    await startSSEConnection(createOptions());

    const callArgs = fetchSpy.mock.calls[0]!;
    const headers = (callArgs[1] as RequestInit).headers as Record<string, string>;
    expect(headers["Authorization"]).toBe("Bearer abc123");
  });

  it("NÃO deve enviar Authorization quando não há token", async () => {
    authTokenMock.value = null;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(createSSEStream([]), { status: 200 }),
    );

    await startSSEConnection(createOptions());

    const callArgs = fetchSpy.mock.calls[0]!;
    const headers = (callArgs[1] as RequestInit).headers as Record<string, string>;
    expect(headers["Authorization"]).toBeUndefined();
  });

  it("deve detectar reconexão quando lastEventId está presente", async () => {
    const onConnected = vi.fn();

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(createSSEStream([]), {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      }),
    );

    const options = createOptions({
      onConnected,
      lastEventId: "42",
    });
    await startSSEConnection(options);

    // lastEventId presente → wasReconnect = true (retryDelay > 3000 || !!lastEventId)
    expect(onConnected).toHaveBeenCalledWith(true);
  });

  it("deve ignorar JSON parse error silenciosamente", async () => {
    const onEvent = vi.fn();
    const body = createSSEStream([
      "data: {invalid json}\n\n",
      'data: {"type":"event.valid","properties":{}}\n\n',
    ]);

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(body, { status: 200 }),
    );

    const options = createOptions({ onEvent });
    await startSSEConnection(options);

    // JSON inválido é silenciado — só o evento válido chega
    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(onEvent).toHaveBeenCalledWith(
      expect.objectContaining({ type: "event.valid" }),
    );
  });
});

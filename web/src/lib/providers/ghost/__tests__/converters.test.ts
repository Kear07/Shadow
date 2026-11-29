/**
 * Testes completos de converters.ts — funções puras de conversão
 * ghost-server wire format → @shadow/shared types.
 *
 * Sem mocks: tudo são transformações de dados.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { convertMessages, convertToolPart } from "../converters";
import type {
  MessageEntry,
  TextPart,
  ReasoningPart,
  ToolPart,
  FilePart,
  Part,
} from "../types";

// ─── Helpers ─────────────────────────────────────────────────────────

/** Cria um MessageEntry mínimo com overrides. */
function makeEntry(
  overrides: Partial<MessageEntry["info"]> & { parts?: Part[] },
): MessageEntry {
  const { parts, ...infoOverrides } = overrides;
  return {
    info: {
      id: "msg-1",
      sessionID: "sess-1",
      role: "assistant",
      finish: "stop",
      agent: "",
      time: { created: 1704067200000 }, // 2024-01-01T00:00:00Z
      tokens: {},
      ...infoOverrides,
    } as MessageEntry["info"],
    parts: parts ?? [makeTextPart("Hello world")],
  };
}

function makeTextPart(text: string, id = "tp-1"): TextPart {
  return { id, type: "text", sessionID: "sess-1", messageID: "msg-1", text };
}

function makeReasoningPart(text?: string, id = "rp-1"): ReasoningPart {
  return { id, type: "reasoning", sessionID: "sess-1", messageID: "msg-1", text };
}

function makeToolPart(overrides: Partial<ToolPart> = {}): ToolPart {
  return {
    id: "tool-1",
    type: "tool",
    sessionID: "sess-1",
    messageID: "msg-1",
    tool: "bash",
    ...overrides,
  };
}

function makeFilePart(overrides: Partial<FilePart> = {}): FilePart {
  return {
    id: "file-1",
    type: "file",
    sessionID: "sess-1",
    messageID: "msg-1",
    mime: "image/png",
    url: "data:image/png;base64,abc123",
    ...overrides,
  };
}

// ─── Freeze de Date.now pra testes determinísticos ───────────────────

const FROZEN_NOW = 1704067200000; // 2024-01-01T00:00:00Z
const FROZEN_ISO = "2024-01-01T00:00:00.000Z";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(FROZEN_NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

// =====================================================================
// convertToolPart
// =====================================================================

describe("convertToolPart", () => {
  describe("sem state", () => {
    it("retorna status 'running' quando state é undefined", () => {
      const part = makeToolPart({ id: "t1", tool: "read" });
      const result = convertToolPart(part);

      expect(result).toMatchObject({
        id: "t1",
        toolName: "read",
        status: "running",
      });
    });

    it("define startedAt como Date.now() quando sem state", () => {
      const part = makeToolPart();
      const result = convertToolPart(part);
      expect(result.startedAt).toBe(FROZEN_ISO);
    });

    it("preserva toolCallId quando presente", () => {
      const part = makeToolPart({ toolCallId: "call_abc123" });
      const result = convertToolPart(part);
      expect(result.toolCallId).toBe("call_abc123");
    });

    it("não define args, result, error, completedAt quando sem state", () => {
      const part = makeToolPart();
      const result = convertToolPart(part);
      expect(result.args).toBeUndefined();
      expect(result.result).toBeUndefined();
      expect(result.error).toBeUndefined();
      expect(result.completedAt).toBeUndefined();
    });
  });

  describe("status mapping", () => {
    it("mapeia status 'completed' corretamente", () => {
      const part = makeToolPart({
        state: { status: "completed", output: "ok" },
      });
      expect(convertToolPart(part).status).toBe("completed");
    });

    it("mapeia status 'error' corretamente", () => {
      const part = makeToolPart({
        state: { status: "error", error: "fail" },
      });
      expect(convertToolPart(part).status).toBe("error");
    });

    it("mapeia status 'running' corretamente", () => {
      const part = makeToolPart({
        state: { status: "running" },
      });
      expect(convertToolPart(part).status).toBe("running");
    });

    it("mapeia status 'pending' como 'running' (fallback)", () => {
      const part = makeToolPart({
        state: { status: "pending" },
      });
      expect(convertToolPart(part).status).toBe("running");
    });
  });

  describe("extração de result e error", () => {
    it("extrai result de state.output quando completed", () => {
      const part = makeToolPart({
        state: { status: "completed", output: "file1.txt\nfile2.txt" },
      });
      const result = convertToolPart(part);
      expect(result.result).toBe("file1.txt\nfile2.txt");
      expect(result.error).toBeUndefined();
    });

    it("extrai error de state.error quando error", () => {
      const part = makeToolPart({
        state: { status: "error", error: "command not found" },
      });
      const result = convertToolPart(part);
      expect(result.error).toBe("command not found");
      expect(result.result).toBeUndefined();
    });

    it("não extrai result nem error quando status é running", () => {
      const part = makeToolPart({
        state: { status: "running", output: "partial" },
      });
      const result = convertToolPart(part);
      expect(result.result).toBeUndefined();
      expect(result.error).toBeUndefined();
    });

    it("extrai completedAt do time.end quando completed", () => {
      const endTime = 1704067260000; // +60s
      const part = makeToolPart({
        state: {
          status: "completed",
          output: "ok",
          time: { start: FROZEN_NOW, end: endTime },
        },
      });
      const result = convertToolPart(part);
      expect(result.completedAt).toBe(new Date(endTime).toISOString());
    });

    it("extrai completedAt do time.end quando error", () => {
      const endTime = 1704067260000;
      const part = makeToolPart({
        state: {
          status: "error",
          error: "timeout",
          time: { start: FROZEN_NOW, end: endTime },
        },
      });
      const result = convertToolPart(part);
      expect(result.completedAt).toBe(new Date(endTime).toISOString());
    });

    it("completedAt é undefined quando time.end não existe (completed)", () => {
      const part = makeToolPart({
        state: { status: "completed", output: "ok" },
      });
      expect(convertToolPart(part).completedAt).toBeUndefined();
    });

    it("completedAt é undefined quando time.end não existe (error)", () => {
      const part = makeToolPart({
        state: { status: "error", error: "fail" },
      });
      expect(convertToolPart(part).completedAt).toBeUndefined();
    });
  });

  describe("parsing de input (args)", () => {
    it("faz JSON.parse quando input é string JSON válida", () => {
      const part = makeToolPart({
        state: {
          status: "completed",
          input: '{"command":"ls -la","timeout":5000}',
          output: "ok",
        },
      });
      const result = convertToolPart(part);
      expect(result.args).toEqual({ command: "ls -la", timeout: 5000 });
    });

    it("encapsula em { raw } quando input é string JSON inválida", () => {
      const part = makeToolPart({
        state: {
          status: "completed",
          input: "not valid json {{{",
          output: "ok",
        },
      });
      const result = convertToolPart(part);
      expect(result.args).toEqual({ raw: "not valid json {{{" });
    });

    it("usa input direto quando já é um objeto", () => {
      const part = makeToolPart({
        state: {
          status: "completed",
          input: { filePath: "/tmp/test.txt" } as unknown as string,
          output: "ok",
        },
      });
      const result = convertToolPart(part);
      expect(result.args).toEqual({ filePath: "/tmp/test.txt" });
    });

    it("args é undefined quando input é undefined", () => {
      const part = makeToolPart({
        state: { status: "completed", output: "ok" },
      });
      expect(convertToolPart(part).args).toBeUndefined();
    });

    it("faz parse de string JSON vazia '{}' corretamente", () => {
      const part = makeToolPart({
        state: { status: "completed", input: "{}", output: "ok" },
      });
      expect(convertToolPart(part).args).toEqual({});
    });
  });

  describe("extração de startedAt", () => {
    it("usa time.start quando é número válido > 0", () => {
      const startTime = 1704067100000;
      const part = makeToolPart({
        state: {
          status: "running",
          time: { start: startTime },
        },
      });
      const result = convertToolPart(part);
      expect(result.startedAt).toBe(new Date(startTime).toISOString());
    });

    it("faz fallback pra Date.now() quando time.start é 0", () => {
      const part = makeToolPart({
        state: {
          status: "running",
          time: { start: 0 },
        },
      });
      expect(convertToolPart(part).startedAt).toBe(FROZEN_ISO);
    });

    it("faz fallback pra Date.now() quando time é undefined", () => {
      const part = makeToolPart({
        state: { status: "running" },
      });
      expect(convertToolPart(part).startedAt).toBe(FROZEN_ISO);
    });

    it("faz fallback pra Date.now() quando time.start é negativo", () => {
      const part = makeToolPart({
        state: {
          status: "running",
          time: { start: -1 },
        },
      });
      expect(convertToolPart(part).startedAt).toBe(FROZEN_ISO);
    });

    it("faz fallback pra Date.now() quando time.start não é número", () => {
      const part = makeToolPart({
        state: {
          status: "running",
          time: { start: "invalid" as unknown as number },
        },
      });
      expect(convertToolPart(part).startedAt).toBe(FROZEN_ISO);
    });
  });

  describe("extração de metadata", () => {
    it("retorna metadata do toolPart quando presente", () => {
      const part = makeToolPart() as ToolPart & { metadata: Record<string, unknown> };
      (part as unknown as Record<string, unknown>).metadata = { server: "mcp-jira" };
      (part as unknown as Record<string, unknown>).state = { status: "running" };

      const result = convertToolPart(part);
      expect(result.metadata).toEqual({ server: "mcp-jira" });
    });

    it("retorna metadata do state quando presente", () => {
      const part = makeToolPart({
        state: { status: "completed", output: "ok" } as ToolPart["state"],
      });
      (part.state as unknown as Record<string, unknown>).metadata = { source: "plugin" };

      const result = convertToolPart(part);
      expect(result.metadata).toEqual({ source: "plugin" });
    });

    it("faz merge de metadata do toolPart + state (state tem prioridade)", () => {
      const part = makeToolPart({
        state: { status: "completed", output: "ok" } as ToolPart["state"],
      });
      (part as unknown as Record<string, unknown>).metadata = { server: "mcp-jira", title: "part-level" };
      (part.state as unknown as Record<string, unknown>).metadata = { title: "state-level", extra: true };

      const result = convertToolPart(part);
      expect(result.metadata).toEqual({
        server: "mcp-jira",
        title: "state-level", // state sobrescreve part
        extra: true,
      });
    });

    it("retorna undefined quando nenhuma metadata existe", () => {
      const part = makeToolPart({
        state: { status: "running" },
      });
      expect(convertToolPart(part).metadata).toBeUndefined();
    });
  });
});

// =====================================================================
// convertMessages
// =====================================================================

describe("convertMessages", () => {
  // ─── Filtros ─────────────────────────────────────────────────────

  describe("filtros de agent sintético", () => {
    it("filtra mensagens com agent='retry'", () => {
      const entries = [
        makeEntry({ id: "u1", role: "user", parts: [makeTextPart("oi")] }),
        makeEntry({
          id: "retry-1",
          role: "user",
          agent: "retry",
          parts: [makeTextPart("continua")],
        }),
        makeEntry({ id: "a1", role: "assistant", parts: [makeTextPart("resp")] }),
      ];
      const result = convertMessages(entries);
      expect(result).toHaveLength(2);
      expect(result.map((m) => m.id)).toEqual(["u1", "a1"]);
    });

    it("filtra mensagens com agent='compaction'", () => {
      const entries = [
        makeEntry({ id: "u1", role: "user", parts: [makeTextPart("oi")] }),
        makeEntry({
          id: "c1",
          role: "assistant",
          agent: "compaction",
          parts: [makeTextPart("resumo")],
        }),
      ];
      const result = convertMessages(entries);
      expect(result).toHaveLength(1);
      expect(result[0].id).toBe("u1");
    });

    it("mantém mensagens com agent vazio", () => {
      const entries = [
        makeEntry({ id: "a1", role: "assistant", agent: "", parts: [makeTextPart("ok")] }),
      ];
      expect(convertMessages(entries)).toHaveLength(1);
    });

    it("mantém mensagens sem campo agent", () => {
      const entries = [
        makeEntry({ id: "a1", role: "assistant", parts: [makeTextPart("ok")] }),
      ];
      expect(convertMessages(entries)).toHaveLength(1);
    });
  });

  describe("filtro de role", () => {
    it("ignora mensagens com role 'system'", () => {
      const entries = [
        makeEntry({ id: "s1", role: "system" as never, parts: [makeTextPart("sys")] }),
      ];
      expect(convertMessages(entries)).toHaveLength(0);
    });

    it("ignora mensagens com role desconhecido", () => {
      const entries = [
        makeEntry({ id: "x1", role: "tool" as never, parts: [makeTextPart("data")] }),
      ];
      expect(convertMessages(entries)).toHaveLength(0);
    });
  });

  // ─── Conversão de user/assistant ─────────────────────────────────

  describe("conversão de mensagens user e assistant", () => {
    it("converte mensagens simples preservando ordem", () => {
      const entries = [
        makeEntry({ id: "u1", role: "user", parts: [makeTextPart("pergunta")] }),
        makeEntry({ id: "a1", role: "assistant", parts: [makeTextPart("resposta")] }),
        makeEntry({ id: "u2", role: "user", parts: [makeTextPart("outra")] }),
      ];
      const result = convertMessages(entries);
      expect(result).toHaveLength(3);
      expect(result[0]).toMatchObject({ id: "u1", role: "user", content: "pergunta" });
      expect(result[1]).toMatchObject({ id: "a1", role: "assistant", content: "resposta" });
      expect(result[2]).toMatchObject({ id: "u2", role: "user", content: "outra" });
    });

    it("gera timestamp ISO a partir de info.time.created", () => {
      const entries = [
        makeEntry({
          id: "u1",
          role: "user",
          time: { created: 1704067200000 },
          parts: [makeTextPart("test")],
        }),
      ];
      const result = convertMessages(entries);
      expect(result[0].timestamp).toBe("2024-01-01T00:00:00.000Z");
    });

    it("concatena múltiplos text parts de uma mensagem", () => {
      const entries = [
        makeEntry({
          id: "a1",
          role: "assistant",
          parts: [makeTextPart("parte 1 ", "tp1"), makeTextPart("parte 2", "tp2")],
        }),
      ];
      const result = convertMessages(entries);
      expect(result[0].content).toBe("parte 1parte 2");
    });
  });

  // ─── Base64 image stripping ──────────────────────────────────────

  describe("remoção de imagens base64 inline", () => {
    it("remove imagens base64 do texto markdown", () => {
      const textWithImage =
        "Veja: ![screenshot](data:image/png;base64,iVBORw0KGgoAAAANSUhEU) e mais texto";
      const entries = [
        makeEntry({ id: "a1", role: "assistant", parts: [makeTextPart(textWithImage)] }),
      ];
      const result = convertMessages(entries);
      expect(result[0].content).toBe("Veja:  e mais texto");
    });

    it("remove múltiplas imagens base64", () => {
      const text =
        "![a](data:image/jpeg;base64,abc) texto ![b](data:image/gif;base64,def)";
      const entries = [
        makeEntry({ id: "a1", role: "assistant", parts: [makeTextPart(text)] }),
      ];
      const result = convertMessages(entries);
      expect(result[0].content).toBe("texto");
    });

    it("preserva imagens com URL normal (não base64)", () => {
      const text = "![foto](https://example.com/img.png) texto";
      const entries = [
        makeEntry({ id: "a1", role: "assistant", parts: [makeTextPart(text)] }),
      ];
      const result = convertMessages(entries);
      expect(result[0].content).toBe("![foto](https://example.com/img.png) texto");
    });
  });

  // ─── Thinking/reasoning ──────────────────────────────────────────

  describe("extração de thinking content", () => {
    it("extrai texto de reasoning parts", () => {
      const entries = [
        makeEntry({
          id: "a1",
          role: "assistant",
          parts: [
            makeReasoningPart("pensando sobre isso"),
            makeTextPart("resposta final"),
          ],
        }),
      ];
      const result = convertMessages(entries);
      expect(result[0].thinkingContent).toBe("pensando sobre isso");
      expect(result[0].content).toBe("resposta final");
    });

    it("concatena múltiplas reasoning parts", () => {
      const entries = [
        makeEntry({
          id: "a1",
          role: "assistant",
          parts: [
            makeReasoningPart("passo 1", "r1"),
            makeReasoningPart("passo 2", "r2"),
            makeTextPart("resultado"),
          ],
        }),
      ];
      const result = convertMessages(entries);
      expect(result[0].thinkingContent).toBe("passo 1passo 2");
    });

    it("thinkingContent é undefined quando não há reasoning parts", () => {
      const entries = [
        makeEntry({ id: "a1", role: "assistant", parts: [makeTextPart("normal")] }),
      ];
      const result = convertMessages(entries);
      expect(result[0].thinkingContent).toBeUndefined();
    });

    it("trata reasoning part com text undefined como string vazia", () => {
      const entries = [
        makeEntry({
          id: "a1",
          role: "assistant",
          parts: [makeReasoningPart(), makeTextPart("resp")],
        }),
      ];
      const result = convertMessages(entries);
      // thinkingContent será "" que é falsy → undefined
      expect(result[0].thinkingContent).toBeUndefined();
    });

    it("mensagem com apenas thinking content é visível", () => {
      const entries = [
        makeEntry({
          id: "a1",
          role: "assistant",
          parts: [makeReasoningPart("pensando...")],
        }),
      ];
      const result = convertMessages(entries);
      expect(result).toHaveLength(1);
      expect(result[0].thinkingContent).toBe("pensando...");
      expect(result[0].content).toBe("");
    });
  });

  // ─── Tool steps ──────────────────────────────────────────────────

  describe("conversão de tool parts", () => {
    it("converte tool parts em toolSteps", () => {
      const entries = [
        makeEntry({
          id: "a1",
          role: "assistant",
          parts: [
            makeToolPart({
              id: "t1",
              tool: "bash",
              state: { status: "completed", input: '{"command":"ls"}', output: "file.txt" },
            }),
          ],
        }),
      ];
      const result = convertMessages(entries);
      expect(result[0].toolSteps).toHaveLength(1);
      expect(result[0].toolSteps![0]).toMatchObject({
        id: "t1",
        toolName: "bash",
        status: "completed",
        result: "file.txt",
      });
    });

    it("toolSteps é undefined quando não há tool parts", () => {
      const entries = [
        makeEntry({ id: "a1", role: "assistant", parts: [makeTextPart("sem tools")] }),
      ];
      expect(convertMessages(entries)[0].toolSteps).toBeUndefined();
    });

    it("mensagem com apenas tool steps é visível", () => {
      const entries = [
        makeEntry({
          id: "a1",
          role: "assistant",
          parts: [makeToolPart({ state: { status: "running" } })],
        }),
      ];
      const result = convertMessages(entries);
      expect(result).toHaveLength(1);
    });
  });

  // ─── File attachments ────────────────────────────────────────────

  describe("conversão de file parts", () => {
    it("converte file part com data URL", () => {
      const entries = [
        makeEntry({
          id: "a1",
          role: "assistant",
          parts: [
            makeFilePart({
              id: "f1",
              filename: "screenshot.png",
              mime: "image/png",
              url: "data:image/png;base64,iVBOR",
            }),
          ],
        }),
      ];
      const result = convertMessages(entries);
      expect(result).toHaveLength(1);
      expect(result[0].attachments).toHaveLength(1);
      expect(result[0].attachments![0]).toMatchObject({
        id: "f1",
        name: "screenshot.png",
        type: "image/png",
        content: "data:image/png;base64,iVBOR",
        previewUrl: "data:image/png;base64,iVBOR",
      });
    });

    it("converte file part com path de arquivo", () => {
      const entries = [
        makeEntry({
          id: "a1",
          role: "assistant",
          parts: [
            makeFilePart({
              id: "f2",
              filename: "doc.pdf",
              mime: "application/pdf",
              url: "/tmp/doc.pdf",
            }),
          ],
        }),
      ];
      const result = convertMessages(entries);
      expect(result[0].attachments![0]).toMatchObject({
        id: "f2",
        name: "doc.pdf",
        content: "/tmp/doc.pdf",
        previewUrl: undefined,
      });
    });

    it("usa 'imagem' como nome quando filename é undefined", () => {
      const entries = [
        makeEntry({
          id: "a1",
          role: "assistant",
          parts: [makeFilePart({ filename: undefined })],
        }),
      ];
      const result = convertMessages(entries);
      expect(result[0].attachments![0].name).toBe("imagem");
    });

    it("attachments é undefined quando não há file parts", () => {
      const entries = [
        makeEntry({ id: "a1", role: "assistant", parts: [makeTextPart("normal")] }),
      ];
      expect(convertMessages(entries)[0].attachments).toBeUndefined();
    });

    it("mensagem com apenas attachments é visível", () => {
      const entries = [
        makeEntry({
          id: "a1",
          role: "assistant",
          parts: [makeFilePart()],
        }),
      ];
      expect(convertMessages(entries)).toHaveLength(1);
    });

    it("converte file part com URL http como sem content e sem previewUrl", () => {
      const entries = [
        makeEntry({
          id: "a1",
          role: "assistant",
          parts: [
            makeFilePart({
              url: "https://cdn.example.com/image.png",
              mime: "image/png",
            }),
          ],
        }),
      ];
      const result = convertMessages(entries);
      expect(result[0].attachments![0].content).toBeUndefined();
      expect(result[0].attachments![0].previewUrl).toBeUndefined();
    });
  });

  // ─── Erros persistidos ───────────────────────────────────────────

  describe("detecção de erros persistidos", () => {
    it("detecta finish='error' e move conteúdo pra errorDetail", () => {
      const entries = [
        makeEntry({
          id: "err-1",
          role: "assistant",
          finish: "error",
          parts: [makeTextPart("Internal Server Error")],
        }),
      ];
      const result = convertMessages(entries);
      expect(result).toHaveLength(1);
      expect(result[0].content).toBe("");
      expect(result[0].errorDetail).toBe("Internal Server Error");
      expect(result[0].errorCategory).toBe("model_error");
    });

    it("não marca como erro quando finish='stop'", () => {
      const entries = [
        makeEntry({
          id: "ok-1",
          role: "assistant",
          finish: "stop",
          parts: [makeTextPart("tudo certo")],
        }),
      ];
      const result = convertMessages(entries);
      expect(result[0].content).toBe("tudo certo");
      expect(result[0].errorDetail).toBeUndefined();
      expect(result[0].errorCategory).toBeUndefined();
    });

    it("não marca user messages como erro mesmo com finish='error'", () => {
      const entries = [
        makeEntry({
          id: "u-err",
          role: "user",
          finish: "error",
          parts: [makeTextPart("msg do user")],
        }),
      ];
      const result = convertMessages(entries);
      expect(result[0].content).toBe("msg do user");
      expect(result[0].errorDetail).toBeUndefined();
    });

    it("descarta mensagem de erro com conteúdo vazio (não visível)", () => {
      const entries = [
        makeEntry({
          id: "empty-err",
          role: "assistant",
          finish: "error",
          parts: [makeTextPart("")],
        }),
      ];
      expect(convertMessages(entries)).toHaveLength(0);
    });
  });

  // ─── Tokens ──────────────────────────────────────────────────────

  describe("conversão de tokens", () => {
    it("converte tokens quando total está presente", () => {
      const entries = [
        makeEntry({
          id: "a1",
          role: "assistant",
          tokens: { input: 100, output: 50, reasoning: 10, total: 160 },
          parts: [makeTextPart("resp")],
        }),
      ];
      const result = convertMessages(entries);
      expect(result[0].tokens).toEqual({
        input: 100,
        output: 50,
        reasoning: 10,
        total: 160,
        cache: undefined,
      });
    });

    it("tokens é undefined quando total é falsy", () => {
      const entries = [
        makeEntry({
          id: "a1",
          role: "assistant",
          tokens: { input: 100, output: 50, reasoning: 0 },
          parts: [makeTextPart("resp")],
        }),
      ];
      expect(convertMessages(entries)[0].tokens).toBeUndefined();
    });

    it("inclui cache quando tem read ou write", () => {
      const entries = [
        makeEntry({
          id: "a1",
          role: "assistant",
          tokens: {
            input: 100,
            output: 50,
            reasoning: 0,
            total: 150,
            cache: { read: 30, write: 20 },
          },
          parts: [makeTextPart("resp")],
        }),
      ];
      const result = convertMessages(entries);
      expect(result[0].tokens!.cache).toEqual({ read: 30, write: 20 });
    });

    it("cache é undefined quando read e write são zero", () => {
      const entries = [
        makeEntry({
          id: "a1",
          role: "assistant",
          tokens: {
            input: 100,
            output: 50,
            reasoning: 0,
            total: 150,
            cache: { read: 0, write: 0 },
          },
          parts: [makeTextPart("resp")],
        }),
      ];
      const result = convertMessages(entries);
      expect(result[0].tokens!.cache).toBeUndefined();
    });

    it("usa 0 como default pra input/output/reasoning quando undefined", () => {
      const entries = [
        makeEntry({
          id: "a1",
          role: "assistant",
          tokens: { total: 100 } as MessageEntry["info"]["tokens"],
          parts: [makeTextPart("resp")],
        }),
      ];
      const result = convertMessages(entries);
      expect(result[0].tokens).toEqual({
        input: 0,
        output: 0,
        reasoning: 0,
        total: 100,
        cache: undefined,
      });
    });
  });

  // ─── Metadados opcionais ─────────────────────────────────────────

  describe("metadados opcionais da mensagem", () => {
    it("inclui agentId, agentName, agentEmoji quando presentes", () => {
      const entries = [
        makeEntry({
          id: "a1",
          role: "assistant",
          agentId: "agent-123",
          agentName: "Tester",
          agentEmoji: "🧪",
          parts: [makeTextPart("test")],
        }),
      ];
      const result = convertMessages(entries);
      expect(result[0].agentId).toBe("agent-123");
      expect(result[0].agentName).toBe("Tester");
      expect(result[0].agentEmoji).toBe("🧪");
    });

    it("agentId/Name/Emoji são undefined quando vazios", () => {
      const entries = [
        makeEntry({
          id: "a1",
          role: "assistant",
          agentId: "",
          agentName: "",
          agentEmoji: "",
          parts: [makeTextPart("test")],
        }),
      ];
      const result = convertMessages(entries);
      expect(result[0].agentId).toBeUndefined();
      expect(result[0].agentName).toBeUndefined();
      expect(result[0].agentEmoji).toBeUndefined();
    });

    it("inclui compacted=true quando summary é true", () => {
      const entries = [
        makeEntry({
          id: "a1",
          role: "assistant",
          summary: true,
          parts: [makeTextPart("resumo")],
        }),
      ];
      expect(convertMessages(entries)[0].compacted).toBe(true);
    });

    it("compacted é undefined quando summary é falsy", () => {
      const entries = [
        makeEntry({
          id: "a1",
          role: "assistant",
          parts: [makeTextPart("normal")],
        }),
      ];
      expect(convertMessages(entries)[0].compacted).toBeUndefined();
    });

    it("inclui modelId e providerId quando presentes", () => {
      const entries = [
        makeEntry({
          id: "a1",
          role: "assistant",
          modelId: "claude-sonnet-4-20250514",
          providerId: "copilot",
          parts: [makeTextPart("resp")],
        }),
      ];
      const result = convertMessages(entries);
      expect(result[0].modelId).toBe("claude-sonnet-4-20250514");
      expect(result[0].providerId).toBe("copilot");
    });

    it("inclui durationMs, ttftMs, interTokenLatencyMs quando presentes", () => {
      const entries = [
        makeEntry({
          id: "a1",
          role: "assistant",
          durationMs: 1500,
          ttftMs: 200,
          interTokenLatencyMs: 15,
          parts: [makeTextPart("resp")],
        }),
      ];
      const result = convertMessages(entries);
      expect(result[0].durationMs).toBe(1500);
      expect(result[0].ttftMs).toBe(200);
      expect(result[0].interTokenLatencyMs).toBe(15);
    });

    it("inclui workingDirectory quando presente", () => {
      const entries = [
        makeEntry({
          id: "a1",
          role: "assistant",
          workingDirectory: "/home/user/project",
          parts: [makeTextPart("resp")],
        }),
      ];
      expect(convertMessages(entries)[0].workingDirectory).toBe("/home/user/project");
    });

    it("inclui cost quando presente", () => {
      const entries = [
        makeEntry({
          id: "a1",
          role: "assistant",
          cost: 0.0042,
          parts: [makeTextPart("resp")],
        }),
      ];
      expect(convertMessages(entries)[0].cost).toBe(0.0042);
    });
  });

  // ─── Edge cases ──────────────────────────────────────────────────

  describe("edge cases", () => {
    it("retorna array vazio quando input é array vazio", () => {
      expect(convertMessages([])).toEqual([]);
    });

    it("pula mensagem sem parts (parts undefined)", () => {
      const entry: MessageEntry = {
        info: {
          id: "no-parts",
          sessionID: "s1",
          role: "assistant",
          time: { created: FROZEN_NOW },
          tokens: {},
        } as MessageEntry["info"],
        parts: undefined as unknown as Part[],
      };
      const result = convertMessages([entry]);
      expect(result).toHaveLength(0);
    });

    it("pula mensagem com array de parts vazio", () => {
      const entries = [
        makeEntry({ id: "empty", role: "assistant", parts: [] }),
      ];
      expect(convertMessages(entries)).toHaveLength(0);
    });

    it("mensagem com apenas file parts (sem texto) é visível", () => {
      const entries = [
        makeEntry({
          id: "files-only",
          role: "assistant",
          parts: [
            makeFilePart({ id: "f1", filename: "a.png" }),
            makeFilePart({ id: "f2", filename: "b.png" }),
          ],
        }),
      ];
      const result = convertMessages(entries);
      expect(result).toHaveLength(1);
      expect(result[0].content).toBe("");
      expect(result[0].attachments).toHaveLength(2);
    });

    it("text parts com apenas whitespace e base64 são filtrados (mensagem sem conteúdo visível)", () => {
      const entries = [
        makeEntry({
          id: "ws-only",
          role: "assistant",
          parts: [makeTextPart("   ")],
        }),
      ];
      // " " após trim = "" → filtered out → content = "" → sem conteúdo visível
      expect(convertMessages(entries)).toHaveLength(0);
    });

    it("mensagem mista com text + tool + reasoning + file parts", () => {
      const entries = [
        makeEntry({
          id: "mixed",
          role: "assistant",
          parts: [
            makeReasoningPart("analisando...", "r1"),
            makeTextPart("resultado"),
            makeToolPart({
              id: "t1",
              tool: "read",
              state: { status: "completed", output: "conteúdo" },
            }),
            makeFilePart({ id: "f1", filename: "output.txt", mime: "text/plain", url: "/tmp/output.txt" }),
          ],
        }),
      ];
      const result = convertMessages(entries);
      expect(result).toHaveLength(1);
      const msg = result[0];
      expect(msg.content).toBe("resultado");
      expect(msg.thinkingContent).toBe("analisando...");
      expect(msg.toolSteps).toHaveLength(1);
      expect(msg.attachments).toHaveLength(1);
    });

    it("preserva a ordem de múltiplas mensagens filtradas corretamente", () => {
      const entries = [
        makeEntry({ id: "u1", role: "user", parts: [makeTextPart("msg 1")] }),
        makeEntry({ id: "c1", role: "assistant", agent: "compaction", parts: [makeTextPart("skip")] }),
        makeEntry({ id: "a1", role: "assistant", parts: [makeTextPart("resp 1")] }),
        makeEntry({ id: "s1", role: "system" as never, parts: [makeTextPart("skip")] }),
        makeEntry({ id: "u2", role: "user", parts: [makeTextPart("msg 2")] }),
        makeEntry({ id: "r1", role: "user", agent: "retry", parts: [makeTextPart("skip")] }),
        makeEntry({ id: "a2", role: "assistant", parts: [makeTextPart("resp 2")] }),
      ];
      const result = convertMessages(entries);
      expect(result.map((m) => m.id)).toEqual(["u1", "a1", "u2", "a2"]);
    });

    it("file part com url vazia resulta em content e previewUrl undefined", () => {
      const entries = [
        makeEntry({
          id: "a1",
          role: "assistant",
          parts: [makeFilePart({ url: "" })],
        }),
      ];
      const result = convertMessages(entries);
      // url vazia: isDataUrl=false, isFilePath=false (length=0) → content=undefined, previewUrl=undefined
      // Mas a mensagem tem attachments → visível
      expect(result).toHaveLength(1);
      expect(result[0].attachments![0].content).toBeUndefined();
      expect(result[0].attachments![0].previewUrl).toBeUndefined();
    });
  });
});

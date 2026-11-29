/**
 * Testes unitários para mention-utils.ts — funções puras de parsing e expansão de @mentions.
 *
 * Cobre: detectMention (top + tool-detail), expandMentions (tool, file, folder, erros).
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { detectMention, expandMentions } from "../mention-utils";

// ─── detectMention ──────────────────────────────────────────────

describe("detectMention", () => {
  describe("modo top (nível 1)", () => {
    it("deve detectar @query simples no final do texto", () => {
      const result = detectMention("olá @serv", 9);
      expect(result).toEqual({
        mode: "top",
        query: "serv",
        start: 4,
      });
    });

    it("deve detectar @ vazio (sem query ainda)", () => {
      const result = detectMention("olá @", 5);
      expect(result).toEqual({
        mode: "top",
        query: "",
        start: 4,
      });
    });

    it("deve retornar null quando não há @", () => {
      const result = detectMention("olá mundo", 9);
      expect(result).toBeNull();
    });

    it("deve retornar null quando @ está no meio de uma palavra (email)", () => {
      const result = detectMention("email@test.com finalizado ", 26);
      expect(result).toBeNull();
    });

    it("deve retornar null quando @ está colado em palavra (sem whitespace antes)", () => {
      // Cursor logo após o @ — e.g. usuário digitando um email
      const result = detectMention("user@", 5);
      expect(result).toBeNull();
    });

    it("deve detectar @ com ponto no query (caminho de arquivo)", () => {
      const result = detectMention("veja @src/main.ts", 17);
      expect(result).toEqual({
        mode: "top",
        query: "src/main.ts",
        start: 5,
      });
    });

    it("deve detectar @ com barra invertida (Windows paths)", () => {
      const result = detectMention("veja @src\\main", 14);
      expect(result).toEqual({
        mode: "top",
        query: "src\\main",
        start: 5,
      });
    });

    it("deve usar posição do cursor, não fim do texto", () => {
      // Cursor no meio: "olá @se|rver depois"
      const result = detectMention("olá @server depois", 7);
      expect(result).toEqual({
        mode: "top",
        query: "se",
        start: 4,
      });
    });
  });

  describe("modo tool-detail (nível 2)", () => {
    it("deve detectar @tool:serverKey/toolQuery", () => {
      const result = detectMention("use @tool:my-server/read", 24);
      expect(result).toEqual({
        mode: "tool-detail",
        serverKey: "my-server",
        serverUrl: "", // resolvido depois
        toolQuery: "read",
        start: 4,
      });
    });

    it("deve detectar @tool:serverKey/ sem query de tool (drill-down recém iniciado)", () => {
      const result = detectMention("use @tool:my-server/", 20);
      expect(result).toEqual({
        mode: "tool-detail",
        serverKey: "my-server",
        serverUrl: "",
        toolQuery: "",
        start: 4,
      });
    });

    it("deve suportar espaços no server key", () => {
      const result = detectMention("@tool:My Server/list", 20);
      expect(result).toEqual({
        mode: "tool-detail",
        serverKey: "My Server",
        serverUrl: "",
        toolQuery: "list",
        start: 0,
      });
    });

    it("deve ter prioridade sobre modo top quando padrão tool-detail é encontrado", () => {
      const result = detectMention("@tool:srv/", 10);
      expect(result?.mode).toBe("tool-detail");
    });
  });

  describe("edge cases", () => {
    it("deve retornar null para texto vazio", () => {
      expect(detectMention("", 0)).toBeNull();
    });

    it("deve retornar null para cursor na posição 0", () => {
      expect(detectMention("@server", 0)).toBeNull();
    });

    it("deve detectar @ no início absoluto do texto", () => {
      const result = detectMention("@query", 6);
      expect(result).toEqual({
        mode: "top",
        query: "query",
        start: 0,
      });
    });

    it("deve lidar com múltiplos @ — usa o último antes do cursor", () => {
      // "olá @primeiro e @segundo" com cursor no final
      const result = detectMention("olá @primeiro e @segundo", 24);
      expect(result).toEqual({
        mode: "top",
        query: "segundo",
        start: 16,
      });
    });
  });
});

// ─── expandMentions ─────────────────────────────────────────────

describe("expandMentions", () => {
  // Usamos vi.fn() como mock do fetch — a asserção de tipo é feita uma vez aqui
  const mockFetch = vi.fn() as unknown as typeof fetch & ReturnType<typeof vi.fn>;
  const serverMap = { "my-server": "my-server", "db": "db" };

  beforeEach(() => {
    (mockFetch as ReturnType<typeof vi.fn>).mockReset();
  });

  it("deve retornar texto original se não há mentions", async () => {
    const result = await expandMentions("olá mundo", "/home", serverMap, mockFetch);
    expect(result).toBe("olá mundo");
    expect(mockFetch).not.toHaveBeenCalled();
  });

  // ─── Mentions que passam direto (sem expansão) ─────────────────

  it("deve manter @tool:serverKey como está (sem expansão)", async () => {
    const result = await expandMentions(
      "use @tool:my-server para ajudar",
      "/home",
      serverMap,
      mockFetch,
    );
    expect(result).toBe("use @tool:my-server para ajudar");
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("deve manter @tool:serverKey/toolName como está (sem expansão)", async () => {
    const result = await expandMentions(
      "use @tool:my-server/read_file",
      "/home",
      serverMap,
      mockFetch,
    );
    expect(result).toBe("use @tool:my-server/read_file");
  });

  it("deve manter @skill:Name como está (sem expansão)", async () => {
    const result = await expandMentions(
      "@skill:Avaliação de Segurança revise o código",
      "/home",
      serverMap,
      mockFetch,
    );
    expect(result).toBe("@skill:Avaliação de Segurança revise o código");
  });

  it("deve manter @mcp:key como está (sem expansão)", async () => {
    const result = await expandMentions(
      "@mcp:my-server ajude aqui",
      "/home",
      serverMap,
      mockFetch,
    );
    expect(result).toBe("@mcp:my-server ajude aqui");
  });

  it("deve manter @agent:Name como está (sem expansão)", async () => {
    const result = await expandMentions(
      "@agent:Wolf analise isso",
      "/home",
      serverMap,
      mockFetch,
    );
    expect(result).toBe("@agent:Wolf analise isso");
  });

  // ─── @file: expande (busca conteúdo) ──────────────────────────

  it("deve expandir @file:path com conteúdo do arquivo", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ content: "console.log('hi')" }),
    });

    const result = await expandMentions(
      "veja @file:src/main.ts",
      "/home/project",
      serverMap,
      mockFetch,
    );

    expect(mockFetch).toHaveBeenCalledWith(
      `/api/files/content?dir=${encodeURIComponent("/home/project")}&path=${encodeURIComponent("src/main.ts")}`,
    );
    expect(result).toContain('<arquivo path="src/main.ts">');
    expect(result).toContain("console.log('hi')");
  });

  // ─── @folder: expande (caminho absoluto) ──────────────────────

  it("deve expandir @folder:path substituindo pelo caminho absoluto", async () => {
    const result = await expandMentions(
      "liste @folder:src/",
      "/home/project",
      serverMap,
      mockFetch,
    );

    // Folder vira caminho absoluto nu, sem fetch, sem listagem
    expect(result).toBe("liste /home/project/src/");
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("deve ignorar @folder quando workingDirectory é null", async () => {
    const result = await expandMentions(
      "veja @folder:src/",
      null,
      serverMap,
      mockFetch,
    );
    expect(result).toBe("veja @folder:src/");
    expect(mockFetch).not.toHaveBeenCalled();
  });

  // ─── Erros silenciosos ────────────────────────────────────────

  it("deve lidar com erro de fetch silenciosamente", async () => {
    mockFetch.mockRejectedValueOnce(new Error("Network error"));

    const result = await expandMentions(
      "veja @file:src/fail.ts",
      "/home",
      serverMap,
      mockFetch,
    );

    // Mention não expandida → retorna texto original (sem context parts)
    expect(result).toBe("veja @file:src/fail.ts");
  });

  it("deve lidar com resposta não-ok silenciosamente", async () => {
    mockFetch.mockResolvedValueOnce({ ok: false });

    const result = await expandMentions(
      "veja @file:src/nofile.ts",
      "/home",
      serverMap,
      mockFetch,
    );

    expect(result).toBe("veja @file:src/nofile.ts");
  });

  it("deve lidar com resposta sem content", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ error: "not found" }),
    });

    const result = await expandMentions(
      "veja @file:src/empty.ts",
      "/home",
      serverMap,
      mockFetch,
    );

    expect(result).toBe("veja @file:src/empty.ts");
  });

  // ─── Misto: @file expande + @tool passa direto ────────────────

  it("deve expandir @file mas manter @tool como está no mesmo texto", async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: () => Promise.resolve({ content: "file content" }),
    });

    const result = await expandMentions(
      "use @tool:my-server/list e veja @file:readme.md",
      "/home",
      serverMap,
      mockFetch,
    );

    expect(result).toContain('<arquivo path="readme.md">');
    expect(result).toContain("@tool:my-server/list");
    expect(result).not.toContain("@file:readme.md");
  });

  it("deve manter @skill e @mcp juntos sem expandir", async () => {
    const result = await expandMentions(
      "@skill:Debug @mcp:my-server investigue",
      "/home",
      serverMap,
      mockFetch,
    );
    expect(result).toBe("@skill:Debug @mcp:my-server investigue");
  });
});

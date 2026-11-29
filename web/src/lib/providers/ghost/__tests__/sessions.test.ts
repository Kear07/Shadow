/**
 * Testes unitários para WolfSessionBridge — CRUD de sessões via HTTP.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { WolfSessionBridge } from "../sessions";

const BASE = "http://localhost:4070";
const DIR = "/home/project";

describe("WolfSessionBridge", () => {
  let bridge: WolfSessionBridge;
  const mockFetch = vi.fn() as unknown as typeof fetch & ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.stubGlobal("fetch", mockFetch);
    mockFetch.mockReset();
    bridge = new WolfSessionBridge(BASE, DIR);
  });

  // ─── list ─────────────────────────────────────────────────────

  describe("list", () => {
    it("deve retornar lista de sessões mapeadas corretamente", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve([
            {
              id: "s1",
              title: "Sessão 1",
              time: { created: 1000, updated: 2000 },
              parentID: "p1",
              providerID: "prov1",
              modelID: "m1",
              variant: "v1",
              agentConfig: "ac1",
              toolCallId: "tc1",
              agents: [{ agentId: "a1", role: "main" }],
            },
          ]),
      });

      const result = await bridge.list();

      expect(mockFetch).toHaveBeenCalledWith(`${BASE}/session`, {
        headers: { "x-opencode-directory": encodeURIComponent(DIR) },
      });
      expect(result).toEqual([
        {
          id: "s1",
          title: "Sessão 1",
          createdAt: 1000,
          updatedAt: 2000,
          parentId: "p1",
          providerID: "prov1",
          modelID: "m1",
          variant: "v1",
          agentConfig: "ac1",
          toolCallId: "tc1",
          agents: [{ agentId: "a1", role: "main", joinedAt: 0 }],
        },
      ]);
    });

    it("deve usar defaults quando campos opcionais estão ausentes", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve([{ id: "s2" }]),
      });

      const result = await bridge.list();

      expect(result[0]).toMatchObject({
        id: "s2",
        title: "Sessão",
        createdAt: 0,
        updatedAt: 0,
      });
      expect(result[0].parentId).toBeUndefined();
      expect(result[0].agents).toBeUndefined();
    });

    it("deve usar time.created como fallback de updatedAt", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve([{ id: "s3", time: { created: 5000 } }]),
      });

      const result = await bridge.list();
      expect(result[0].updatedAt).toBe(5000);
    });

    it("deve retornar lista vazia quando API retorna null", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve(null),
      });

      const result = await bridge.list();
      expect(result).toEqual([]);
    });

    it("deve lançar erro quando resposta não é ok", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
        statusText: "Internal Server Error",
      });

      await expect(bridge.list()).rejects.toThrow(
        "Falha ao listar sessões: 500 Internal Server Error",
      );
    });
  });

  // ─── delete ───────────────────────────────────────────────────

  describe("delete", () => {
    it("deve chamar DELETE no endpoint correto", async () => {
      mockFetch.mockResolvedValueOnce({ ok: true });

      await bridge.delete("s1");

      expect(mockFetch).toHaveBeenCalledWith(`${BASE}/session/s1`, {
        method: "DELETE",
        headers: { "x-opencode-directory": encodeURIComponent(DIR) },
      });
    });

    it("deve lançar erro quando resposta não é ok", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 404,
        statusText: "Not Found",
      });

      await expect(bridge.delete("s1")).rejects.toThrow(
        "Falha ao deletar sessão: 404 Not Found",
      );
    });
  });

  // ─── rename ───────────────────────────────────────────────────

  describe("rename", () => {
    it("deve chamar PATCH com título no body", async () => {
      mockFetch.mockResolvedValueOnce({ ok: true });

      await bridge.rename("s1", "Novo título");

      expect(mockFetch).toHaveBeenCalledWith(`${BASE}/session/s1`, {
        method: "PATCH",
        headers: {
          "x-opencode-directory": encodeURIComponent(DIR),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ title: "Novo título" }),
      });
    });

    it("deve lançar erro quando resposta não é ok", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 403,
        statusText: "Forbidden",
      });

      await expect(bridge.rename("s1", "x")).rejects.toThrow(
        "Falha ao renomear sessão: 403 Forbidden",
      );
    });
  });

  // ─── deleteMessage ────────────────────────────────────────────

  describe("deleteMessage", () => {
    it("deve chamar DELETE no endpoint de mensagem", async () => {
      mockFetch.mockResolvedValueOnce({ ok: true });

      await bridge.deleteMessage("s1", "m1");

      expect(mockFetch).toHaveBeenCalledWith(
        `${BASE}/session/s1/message/m1`,
        {
          method: "DELETE",
          headers: { "x-opencode-directory": encodeURIComponent(DIR) },
        },
      );
    });

    it("deve lançar erro quando resposta não é ok", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
        statusText: "Server Error",
      });

      await expect(bridge.deleteMessage("s1", "m1")).rejects.toThrow(
        "Falha ao deletar mensagem: 500 Server Error",
      );
    });
  });

  // ─── constructor defaults ─────────────────────────────────────

  it("deve usar diretório padrão '.' quando não fornecido", async () => {
    const defaultBridge = new WolfSessionBridge(BASE);
    mockFetch.mockResolvedValueOnce({ ok: true, json: () => Promise.resolve([]) });

    await defaultBridge.list();

    expect(mockFetch).toHaveBeenCalledWith(`${BASE}/session`, {
      headers: { "x-opencode-directory": encodeURIComponent(".") },
    });
  });

  // ─── fork ─────────────────────────────────────────────────────

  describe("fork", () => {
    it("deve chamar POST /session/{id}/fork com body e headers corretos", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({
            id: "f1",
            title: "Sessão derivada: test",
            forkSourceID: "src-1",
            forkMessageID: "msg-1",
            time: { created: 100, updated: 200 },
          }),
      });

      const result = await bridge.fork("src-1", "msg-1");

      expect(mockFetch).toHaveBeenCalledWith(
        `${BASE}/session/src-1/fork`,
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ messageId: "msg-1" }),
          headers: expect.objectContaining({
            "Content-Type": "application/json",
            "x-opencode-directory": encodeURIComponent(DIR),
          }),
        }),
      );
      expect(result.id).toBe("f1");
      expect(result.title).toBe("Sessão derivada: test");
    });

    it("deve mapear forkSourceID → forkSourceId e forkMessageID → forkMessageId", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({
            id: "f1",
            forkSourceID: "src-1",
            forkMessageID: "msg-1",
            time: { created: 100, updated: 200 },
          }),
      });

      const result = await bridge.fork("src-1", "msg-1");

      expect(result.forkSourceId).toBe("src-1");
      expect(result.forkMessageId).toBe("msg-1");
    });

    it("deve mapear os campos de tempo corretamente", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: true,
        json: () =>
          Promise.resolve({
            id: "f2",
            time: { created: 100, updated: 200 },
          }),
      });

      const result = await bridge.fork("src-1", "msg-1");

      expect(result.createdAt).toBe(100);
      expect(result.updatedAt).toBe(200);
    });

    it("deve lançar erro com status e body quando resposta não é ok", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 404,
        text: () => Promise.resolve("not found"),
      });

      await expect(bridge.fork("src-1", "msg-1")).rejects.toThrow(
        /Falha ao derivar conversa: 404.*not found/,
      );
    });

    it("deve lançar erro mesmo quando res.text() falha", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
        text: () => Promise.reject(new Error("stream closed")),
      });

      await expect(bridge.fork("src-1", "msg-1")).rejects.toThrow(
        "Falha ao derivar conversa: 500 ",
      );
    });
  });
});

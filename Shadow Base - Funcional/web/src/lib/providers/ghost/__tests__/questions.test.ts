import { describe, it, expect, vi, beforeEach } from "vitest";
import { WolfQuestionBridge } from "../questions";

const BASE = "http://localhost:4070";
const DIR = "/home/project";

let bridge: WolfQuestionBridge;
let mockFetch: ReturnType<typeof vi.fn>;

beforeEach(() => {
  mockFetch = vi.fn().mockResolvedValue({ ok: true, text: async () => "" });
  vi.stubGlobal("fetch", mockFetch);
  bridge = new WolfQuestionBridge(BASE, DIR);
});

describe("WolfQuestionBridge", () => {
  describe("answer", () => {
    it("deve enviar POST com answers para a URL correta", async () => {
      await bridge.answer("q1", [["opt-a"]]);

      expect(mockFetch).toHaveBeenCalledWith(
        `${BASE}/question/q1/reply`,
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ answers: [["opt-a"]] }),
        }),
      );
    });

    it("deve incluir directory como query param quando fornecido", async () => {
      await bridge.answer("q2", [["opt-b"]], "/custom/dir");

      const url = mockFetch.mock.calls[0][0] as string;
      expect(url).toContain("directory=" + encodeURIComponent("/custom/dir"));
    });

    it("deve enviar x-opencode-directory encoded no header", async () => {
      await bridge.answer("q3", [["opt-c"]]);

      const opts = mockFetch.mock.calls[0][1] as RequestInit;
      expect((opts.headers as Record<string, string>)["x-opencode-directory"]).toBe(
        encodeURIComponent(DIR),
      );
    });

    it("deve lançar erro quando resposta não é ok", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 400,
        text: async () => "bad request",
      });

      await expect(bridge.answer("q4", [["x"]])).rejects.toThrow(
        "Falha ao responder pergunta (400)",
      );
    });
  });

  describe("reject", () => {
    it("deve enviar POST para URL de reject", async () => {
      await bridge.reject("q5");

      expect(mockFetch).toHaveBeenCalledWith(
        `${BASE}/question/q5/reject`,
        expect.objectContaining({ method: "POST" }),
      );
    });

    it("deve incluir directory como query param quando fornecido", async () => {
      await bridge.reject("q6", "/other/dir");

      const url = mockFetch.mock.calls[0][0] as string;
      expect(url).toContain("directory=" + encodeURIComponent("/other/dir"));
    });

    it("deve lançar erro quando resposta não é ok", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
        text: async () => "internal error",
      });

      await expect(bridge.reject("q7")).rejects.toThrow(
        "Falha ao rejeitar pergunta (500)",
      );
    });
  });
});

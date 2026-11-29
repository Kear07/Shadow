/**
 * Testes do WolfDelegateBridge:
 * - accept/inline/discard chamam POST correto
 * - lança erro em HTTP não-ok
 * - passa directory como query param
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { WolfDelegateBridge } from "../delegates";

// ── Mock fetch ────────────────────────────────────────────────────────

const mockFetch = vi.fn();

beforeEach(() => {
  vi.stubGlobal("fetch", mockFetch);
  mockFetch.mockResolvedValue({ ok: true, status: 200 });
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ── Tests ─────────────────────────────────────────────────────────────

describe("WolfDelegateBridge", () => {
  const bridge = new WolfDelegateBridge("http://localhost:4100", "/home/user");

  describe("accept", () => {
    it("deve chamar POST /delegate/{id}/accept", async () => {
      await bridge.accept("req-1");

      expect(mockFetch).toHaveBeenCalledWith(
        "http://localhost:4100/delegate/req-1/accept",
        expect.objectContaining({ method: "POST" }),
      );
    });

    it("deve passar directory como query param", async () => {
      mockFetch.mockClear();
      await bridge.accept("req-dir", "/custom/dir");

      expect(mockFetch).toHaveBeenCalledTimes(1);
      const url = mockFetch.mock.calls[0][0] as string;
      expect(url).toBe(
        "http://localhost:4100/delegate/req-dir/accept?directory=%2Fcustom%2Fdir",
      );
    });

    it("deve lançar erro em HTTP não-ok", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
        text: () => Promise.resolve("internal error"),
      });

      await expect(bridge.accept("req-1")).rejects.toThrow("500");
    });
  });

  describe("inline", () => {
    it("deve chamar POST /delegate/{id}/inline", async () => {
      await bridge.inline("req-2");

      expect(mockFetch).toHaveBeenCalledWith(
        "http://localhost:4100/delegate/req-2/inline",
        expect.objectContaining({ method: "POST" }),
      );
    });

    it("deve lançar erro em HTTP não-ok", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 404,
        text: () => Promise.resolve("not found"),
      });

      await expect(bridge.inline("req-2")).rejects.toThrow("404");
    });
  });

  describe("discard", () => {
    it("deve chamar POST /delegate/{id}/discard", async () => {
      await bridge.discard("req-3");

      expect(mockFetch).toHaveBeenCalledWith(
        "http://localhost:4100/delegate/req-3/discard",
        expect.objectContaining({ method: "POST" }),
      );
    });

    it("deve lançar erro em HTTP não-ok", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 400,
        text: () => Promise.resolve("bad request"),
      });

      await expect(bridge.discard("req-3")).rejects.toThrow("400");
    });
  });

  describe("headers", () => {
    it("deve enviar x-opencode-directory header", async () => {
      await bridge.accept("req-h");

      const opts = mockFetch.mock.calls[0][1] as RequestInit;
      expect((opts.headers as Record<string, string>)["x-opencode-directory"]).toBe(encodeURIComponent("/home/user"));
    });

    it("deve enviar Accept application/json", async () => {
      await bridge.accept("req-h2");

      const opts = mockFetch.mock.calls[0][1] as RequestInit;
      expect((opts.headers as Record<string, string>)["Accept"]).toBe("application/json");
    });
  });

  describe("error handling", () => {
    it("deve incluir body do erro na mensagem", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 500,
        text: () => Promise.resolve("db timeout"),
      });

      await expect(bridge.accept("req-err")).rejects.toThrow("db timeout");
    });

    it("deve lidar com text() falhando", async () => {
      mockFetch.mockResolvedValueOnce({
        ok: false,
        status: 502,
        text: () => Promise.reject(new Error("parse error")),
      });

      await expect(bridge.accept("req-err2")).rejects.toThrow("502");
    });
  });
});

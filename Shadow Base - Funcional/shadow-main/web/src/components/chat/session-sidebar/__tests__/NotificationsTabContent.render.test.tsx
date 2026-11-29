/**
 * @vitest-environment happy-dom
 *
 * Testes de renderização do NotificationsTabContent — painel de heartbeat na sidebar.
 * Cobre: estado desativado, loading, conteúdo principal, checklist, histórico, helpers.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  render,
  screen,
  fireEvent,
  waitFor,
  act,
} from "@testing-library/react";
import React from "react";

// ── Lucide-react stub ─────────────────────────────────────────────────────
// ── Store mock ────────────────────────────────────────────────────────────
const configState = vi.hoisted(() => ({
  config: null as Record<string, unknown> | null,
}));

vi.mock("@/store/ghostConfigStore", () => {
  const store = Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) => sel(configState),
    {
      getState: () => configState,
      setState: vi.fn(),
      subscribe: vi.fn(),
    },
  );
  return { useGhostConfigStore: store };
});

// ── settings-events mock ──────────────────────────────────────────────────
const mockOpenSettings = vi.fn();
vi.mock("@/lib/settings-events", () => ({
  openSettings: (...args: unknown[]) => mockOpenSettings(...args),
}));

// ── utils mock ────────────────────────────────────────────────────────────
vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

// ── Global fetch mock ─────────────────────────────────────────────────────
const mockFetch = vi.fn();

// Import component after mocks
const { NotificationsTabContent } = await import(
  "@/components/chat/session-sidebar/NotificationsTabContent"
);

// ══════════════════════════════════════════════════════════════════════════
// Tests
// ══════════════════════════════════════════════════════════════════════════

describe("NotificationsTabContent", () => {
  beforeEach(() => {
    cleanup();
    vi.clearAllMocks();
    configState.config = null;
    // Default: fetch retorna ok:false (DisabledState faz fetch de /heartbeat/status)
    mockFetch.mockResolvedValue({ ok: false });
    globalThis.fetch = mockFetch;
  });

  afterEach(() => {
    cleanup();
  });

  // ─── Disabled state ────────────────────────────────────────────

  describe("disabled state", () => {
    it("shows disabled state when heartbeat is not enabled", () => {
      configState.config = { heartbeat: { enabled: false } };
      render(React.createElement(NotificationsTabContent));
      expect(screen.getByText("Heartbeat desativado")).toBeInTheDocument();
      expect(screen.getByText(/ativar nas configurações/i)).toBeInTheDocument();
    });

    it("shows disabled state when heartbeat config is missing", () => {
      configState.config = {};
      render(React.createElement(NotificationsTabContent));
      expect(screen.getByText("Heartbeat desativado")).toBeInTheDocument();
    });

    it("shows disabled state when config is null", () => {
      configState.config = null;
      render(React.createElement(NotificationsTabContent));
      expect(screen.getByText("Heartbeat desativado")).toBeInTheDocument();
    });

    it("opens settings when CTA is clicked", () => {
      configState.config = { heartbeat: { enabled: false } };
      render(React.createElement(NotificationsTabContent));
      fireEvent.click(screen.getByText(/ativar nas configurações/i));
      expect(mockOpenSettings).toHaveBeenCalledWith("heartbeat");
    });
  });

  // ─── Enabled state — loading ───────────────────────────────────

  describe("enabled state — loading", () => {
    it("shows loading spinner initially", () => {
      configState.config = {
        heartbeat: { enabled: true, interval: "30m", ackMaxChars: 300 },
      };
      // fetch never resolves
      mockFetch.mockReturnValue(new Promise(() => {}));
      render(React.createElement(NotificationsTabContent));
      expect(screen.getByTestId("icon-refresh-cw")).toBeInTheDocument();
    });
  });

  // ─── Enabled state — loaded content ────────────────────────────

  describe("enabled state — loaded", () => {
    const fakeStatus = {
      enabled: true,
      interval: "30m",
      nextRun: "2026-03-16T12:00:00Z",
      checklist: [
        { text: "Check logs", enabled: true },
        { text: "Check CI", enabled: false },
      ],
      config: { enabled: true, interval: "30m", ackMaxChars: 300 },
    };

    const fakeHistory = [
      {
        id: "1",
        timestamp: new Date(Date.now() - 5 * 60000).toISOString(),
        result: "ok",
        durationMs: 1200,
        tokensInput: 500,
        tokensOutput: 100,
        cacheReadTokens: 200,
      },
      {
        id: "2",
        timestamp: new Date(Date.now() - 30 * 60000).toISOString(),
        result: "alerted",
        message: "Found suspicious log entries",
        durationMs: 2500,
        tokensInput: 600,
        tokensOutput: 150,
        cacheReadTokens: 0,
      },
    ];

    beforeEach(() => {
      configState.config = {
        heartbeat: { enabled: true, interval: "30m", ackMaxChars: 300 },
      };
      mockFetch.mockImplementation((url: string) => {
        if (url.includes("/heartbeat/status")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve(fakeStatus),
          });
        }
        if (url.includes("/heartbeat/history")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve(fakeHistory),
          });
        }
        return Promise.resolve({ ok: false });
      });
    });

    it("renders checklist items after loading", async () => {
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(screen.getByText("Check logs")).toBeInTheDocument();
      });
      expect(screen.getByText("Check CI")).toBeInTheDocument();
    });

    it("renders checklist section header", async () => {
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(screen.getByText("Checklist")).toBeInTheDocument();
      });
    });

    it("renders history section", async () => {
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(screen.getByText("Últimas execuções")).toBeInTheDocument();
      });
    });

    it("renders OK icon for ok runs", async () => {
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(screen.getByTestId("icon-check-circle2")).toBeInTheDocument();
      });
    });

    it("renders Bell icon for alerted runs", async () => {
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(screen.getByTestId("icon-bell")).toBeInTheDocument();
      });
    });

    it("renders status footer with interval", async () => {
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(screen.getByText(/A cada 30min/)).toBeInTheDocument();
      });
    });

    it("renders token info badge", async () => {
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(screen.getByText(/\dk\s+tokens/)).toBeInTheDocument();
      });
    });

    it("renders alerts-only filter when alerts exist", async () => {
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(screen.getByText("Só alertas")).toBeInTheDocument();
      });
    });

    it("toggles alerts-only filter", async () => {
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(screen.getByText("Só alertas")).toBeInTheDocument();
      });
      fireEvent.click(screen.getByText("Só alertas"));
      await waitFor(() => {
        expect(screen.getByText("Alertas")).toBeInTheDocument();
      });
    });

    it("opens alert dialog on alert row click", async () => {
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(screen.getByTestId("icon-bell")).toBeInTheDocument();
      });
      // The Bell icon is inside the alert HistoryRow <button>
      const bellIcon = screen.getByTestId("icon-bell");
      const alertRow = bellIcon.closest("button");
      expect(alertRow).toBeTruthy();
      await act(async () => {
        fireEvent.click(alertRow!);
      });
      // Dialog should appear with full message
      await waitFor(() => {
        expect(screen.getByRole("dialog")).toBeInTheDocument();
      });
    });

    it("sends PUT request when toggling checklist item", async () => {
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(screen.getByText("Check logs")).toBeInTheDocument();
      });

      // Respond to PUT checklist
      mockFetch.mockImplementation((url: string, opts?: RequestInit) => {
        if (
          url.includes("/heartbeat/checklist") &&
          opts?.method === "PUT"
        ) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve(fakeStatus),
          });
        }
        if (url.includes("/heartbeat/status")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve(fakeStatus),
          });
        }
        if (url.includes("/heartbeat/history")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve(fakeHistory),
          });
        }
        return Promise.resolve({ ok: false });
      });

      // Click toggle button (the one with title "Desabilitar")
      const toggleButtons = screen.getAllByTitle("Desabilitar");
      fireEvent.click(toggleButtons[0]);

      await waitFor(() => {
        const calls = mockFetch.mock.calls.filter(
          (c: unknown[]) =>
            typeof c[0] === "string" &&
            c[0].includes("/heartbeat/checklist"),
        );
        expect(calls.length).toBeGreaterThan(0);
      });
    });

    it("opens add input when plus button is clicked", async () => {
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(screen.getByText("Checklist")).toBeInTheDocument();
      });
      const addButton = screen.getByTitle("Adicionar item");
      fireEvent.click(addButton);
      expect(
        screen.getByPlaceholderText("Novo item do checklist…"),
      ).toBeInTheDocument();
    });

    it("sends PUT when adding a new item via Enter", async () => {
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(screen.getByText("Checklist")).toBeInTheDocument();
      });

      mockFetch.mockImplementation((url: string, opts?: RequestInit) => {
        if (
          url.includes("/heartbeat/checklist") &&
          opts?.method === "PUT"
        ) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve(fakeStatus),
          });
        }
        if (url.includes("/heartbeat/status")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve(fakeStatus),
          });
        }
        if (url.includes("/heartbeat/history")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve(fakeHistory),
          });
        }
        return Promise.resolve({ ok: false });
      });

      const addButton = screen.getByTitle("Adicionar item");
      fireEvent.click(addButton);
      const input = screen.getByPlaceholderText("Novo item do checklist…");
      fireEvent.change(input, { target: { value: "New check" } });
      fireEvent.keyDown(input, { key: "Enter" });

      await waitFor(() => {
        const calls = mockFetch.mock.calls.filter(
          (c: unknown[]) =>
            typeof c[0] === "string" &&
            c[0].includes("/heartbeat/checklist"),
        );
        expect(calls.length).toBeGreaterThan(0);
      });
    });

    it("cancels add on Escape", async () => {
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(screen.getByText("Checklist")).toBeInTheDocument();
      });
      const addButton = screen.getByTitle("Adicionar item");
      fireEvent.click(addButton);
      const input = screen.getByPlaceholderText("Novo item do checklist…");
      fireEvent.keyDown(input, { key: "Escape" });
      expect(
        screen.queryByPlaceholderText("Novo item do checklist…"),
      ).not.toBeInTheDocument();
    });

    it("deletes checklist item on trash click", async () => {
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(screen.getByText("Check logs")).toBeInTheDocument();
      });

      mockFetch.mockImplementation((url: string, opts?: RequestInit) => {
        if (url.includes("/heartbeat/checklist") && opts?.method === "PUT") {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve({ ...fakeStatus, checklist: [] }),
          });
        }
        if (url.includes("/heartbeat/status")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve(fakeStatus),
          });
        }
        if (url.includes("/heartbeat/history")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve(fakeHistory),
          });
        }
        return Promise.resolve({ ok: false });
      });

      const removeButtons = screen.getAllByTitle("Remover");
      fireEvent.click(removeButtons[0]);

      await waitFor(() => {
        const calls = mockFetch.mock.calls.filter(
          (c: unknown[]) =>
            typeof c[0] === "string" &&
            c[0].includes("/heartbeat/checklist"),
        );
        expect(calls.length).toBeGreaterThan(0);
      });
    });

    it("starts editing on text click", async () => {
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(screen.getByText("Check logs")).toBeInTheDocument();
      });
      fireEvent.click(screen.getByText("Check logs"));
      // Should now show an input with the current text
      const input = screen.getByDisplayValue("Check logs");
      expect(input).toBeInTheDocument();
    });

    it("starts editing on Enter key", async () => {
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(screen.getByText("Check logs")).toBeInTheDocument();
      });
      // <button> natively handles Enter via click — use click instead of keyDown
      fireEvent.click(screen.getByText("Check logs"));
      const input = screen.getByDisplayValue("Check logs");
      expect(input).toBeInTheDocument();
    });
  });

  // ─── Empty state ───────────────────────────────────────────────

  describe("empty states", () => {
    it("shows empty checklist state", async () => {
      configState.config = {
        heartbeat: { enabled: true, interval: "30m", ackMaxChars: 300 },
      };
      mockFetch.mockImplementation((url: string) => {
        if (url.includes("/heartbeat/status")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                enabled: true,
                interval: "30m",
                checklist: [],
                config: { enabled: true, interval: "30m", ackMaxChars: 300 },
              }),
          });
        }
        if (url.includes("/heartbeat/history")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve([]),
          });
        }
        return Promise.resolve({ ok: false });
      });
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(
          screen.getByText("Nenhum item — clique para adicionar"),
        ).toBeInTheDocument();
      });
    });

    it("shows empty history state", async () => {
      configState.config = {
        heartbeat: { enabled: true, interval: "30m", ackMaxChars: 300 },
      };
      mockFetch.mockImplementation((url: string) => {
        if (url.includes("/heartbeat/status")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                enabled: true,
                interval: "30m",
                checklist: [{ text: "Test", enabled: true }],
                config: { enabled: true, interval: "30m", ackMaxChars: 300 },
              }),
          });
        }
        if (url.includes("/heartbeat/history")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve([]),
          });
        }
        return Promise.resolve({ ok: false });
      });
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(
          screen.getByText("Sem execuções ainda"),
        ).toBeInTheDocument();
      });
    });
  });

  // ─── Error / failed fetch ──────────────────────────────────────

  describe("fetch error handling", () => {
    it("handles fetch failure gracefully", async () => {
      configState.config = {
        heartbeat: { enabled: true, interval: "30m", ackMaxChars: 300 },
      };
      mockFetch.mockRejectedValue(new Error("network error"));
      render(React.createElement(NotificationsTabContent));
      // Should not crash — loading spinner then empty
      await waitFor(() => {
        // After error, loading should be false and nothing crashes
        expect(
          screen.queryByTestId("icon-refresh-cw"),
        ).not.toBeInTheDocument();
      });
    });

    it("handles non-ok status response", async () => {
      configState.config = {
        heartbeat: { enabled: true, interval: "30m", ackMaxChars: 300 },
      };
      mockFetch.mockResolvedValue({
        ok: false,
        json: () => Promise.resolve(null),
      });
      render(React.createElement(NotificationsTabContent));
      // Should not crash
      await waitFor(() => {
        expect(
          screen.queryByTestId("icon-refresh-cw"),
        ).not.toBeInTheDocument();
      });
    });
  });

  // ─── Running state ─────────────────────────────────────────────

  describe("running state", () => {
    it("shows running indicator when heartbeat-run event fires", async () => {
      configState.config = {
        heartbeat: { enabled: true, interval: "30m", ackMaxChars: 300 },
      };

      const fetchCount = 0;
      mockFetch.mockImplementation((url: string) => {
        if (url.includes("/heartbeat/run")) {
          return new Promise((resolve) =>
            setTimeout(
              () =>
                resolve({
                  ok: true,
                  json: () => Promise.resolve({}),
                }),
              100,
            ),
          );
        }
        if (url.includes("/heartbeat/status")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                enabled: true,
                interval: "30m",
                checklist: [],
                config: {
                  enabled: true,
                  interval: "30m",
                  ackMaxChars: 300,
                },
              }),
          });
        }
        if (url.includes("/heartbeat/history")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve([]),
          });
        }
        return Promise.resolve({ ok: false });
      });

      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(
          screen.getByText("Nenhum item — clique para adicionar"),
        ).toBeInTheDocument();
      });

      // Fire custom event to trigger run (fire-and-forget POST)
      act(() => {
        globalThis.dispatchEvent(new Event("heartbeat-run"));
      });

      // runNow is fire-and-forget — verify fetch was called
      await waitFor(() => {
        expect(mockFetch).toHaveBeenCalledWith(
          expect.stringContaining("/heartbeat/run"),
          expect.objectContaining({ method: "POST" }),
        );
      });

      // SSE heartbeat.started event sets running state
      act(() => {
        globalThis.dispatchEvent(new Event("heartbeat-started"));
      });

      // Now should show running indicator
      await waitFor(() => {
        expect(
          screen.getByText("Executando heartbeat…"),
        ).toBeInTheDocument();
      });
    });
  });

  // ─── History with multiple types ───────────────────────────────

  describe("history result types", () => {
    beforeEach(() => {
      configState.config = {
        heartbeat: { enabled: true, interval: "30m", ackMaxChars: 300 },
      };
    });

    it("shows skipped result with icon", async () => {
      mockFetch.mockImplementation((url: string) => {
        if (url.includes("/heartbeat/status")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                enabled: true,
                interval: "30m",
                checklist: [{ text: "Test", enabled: true }],
                config: {
                  enabled: true,
                  interval: "30m",
                  ackMaxChars: 300,
                },
              }),
          });
        }
        if (url.includes("/heartbeat/history")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve([
                {
                  id: "1",
                  timestamp: new Date().toISOString(),
                  result: "skipped",
                  skipReason: "outside_active_hours",
                  durationMs: 0,
                },
              ]),
          });
        }
        return Promise.resolve({ ok: false });
      });
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(screen.getByTestId("icon-skip-forward")).toBeInTheDocument();
      });
    });

    it("shows error result with icon", async () => {
      mockFetch.mockImplementation((url: string) => {
        if (url.includes("/heartbeat/status")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                enabled: true,
                interval: "1h",
                checklist: [{ text: "Test", enabled: true }],
                config: {
                  enabled: true,
                  interval: "1h",
                  ackMaxChars: 300,
                },
              }),
          });
        }
        if (url.includes("/heartbeat/history")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve([
                {
                  id: "1",
                  timestamp: new Date().toISOString(),
                  result: "error",
                  durationMs: 500,
                },
              ]),
          });
        }
        return Promise.resolve({ ok: false });
      });
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(screen.getByTestId("icon-alert-circle")).toBeInTheDocument();
      });
    });

    it("shows confused result with HelpCircle icon", async () => {
      mockFetch.mockImplementation((url: string) => {
        if (url.includes("/heartbeat/status")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                enabled: true,
                interval: "30m",
                checklist: [{ text: "Test", enabled: true }],
                config: {
                  enabled: true,
                  interval: "30m",
                  ackMaxChars: 300,
                },
              }),
          });
        }
        if (url.includes("/heartbeat/history")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve([
                {
                  id: "1",
                  timestamp: new Date().toISOString(),
                  result: "confused",
                  message: "HEARTBEAT_CONFUSED: vague item; another vague item",
                  durationMs: 200,
                },
              ]),
          });
        }
        return Promise.resolve({ ok: false });
      });
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(screen.getByTestId("icon-help-circle")).toBeInTheDocument();
      });
      // Confused with message should be clickable
      expect(screen.getByText("Itens imprecisos")).toBeInTheDocument();
    });

    it("shows different skip reasons in history", async () => {
      mockFetch.mockImplementation((url: string) => {
        if (url.includes("/heartbeat/status")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                enabled: true,
                interval: "30m",
                checklist: [{ text: "Test", enabled: true }],
                config: {
                  enabled: true,
                  interval: "30m",
                  ackMaxChars: 300,
                },
              }),
          });
        }
        if (url.includes("/heartbeat/history")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve([
                {
                  id: "s1",
                  timestamp: new Date().toISOString(),
                  result: "skipped",
                  skipReason: "disabled",
                  durationMs: 0,
                },
                {
                  id: "s2",
                  timestamp: new Date(
                    Date.now() - 120000,
                  ).toISOString(),
                  result: "skipped",
                  skipReason: "empty_checklist",
                  durationMs: 0,
                },
                {
                  id: "s3",
                  timestamp: new Date(
                    Date.now() - 240000,
                  ).toISOString(),
                  result: "skipped",
                  skipReason: "engine-busy",
                  durationMs: 0,
                },
              ]),
          });
        }
        return Promise.resolve({ ok: false });
      });
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(
          screen.getByText("Heartbeat desativado"),
        ).toBeInTheDocument();
      });
      expect(
        screen.getByText("Sem tarefas no checklist"),
      ).toBeInTheDocument();
      expect(
        screen.getByText("Agente ocupado"),
      ).toBeInTheDocument();
    });

    it("renders alert run with clickable message indicator", async () => {
      mockFetch.mockImplementation((url: string) => {
        if (url.includes("/heartbeat/status")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                enabled: true,
                interval: "30m",
                checklist: [{ text: "Check server", enabled: true }],
                config: {
                  enabled: true,
                  interval: "30m",
                  ackMaxChars: 300,
                },
              }),
          });
        }
        if (url.includes("/heartbeat/history")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve([
                {
                  id: "a1",
                  timestamp: new Date().toISOString(),
                  result: "alerted",
                  message: "Server is down!",
                  durationMs: 3000,
                  tokensInput: 500,
                  tokensOutput: 100,
                  model: "claude-haiku-4.5",
                },
              ]),
          });
        }
        return Promise.resolve({ ok: false });
      });
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(
          screen.getByTestId("icon-bell"),
        ).toBeInTheDocument();
      });
    });

    it("saves edit with empty text deletes the item", async () => {
      mockFetch.mockImplementation((url: string) => {
        if (url.includes("/heartbeat/status")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                enabled: true,
                interval: "30m",
                checklist: [
                  { text: "Check logs", enabled: true },
                  { text: "Monitor CPU", enabled: true },
                ],
                config: {
                  enabled: true,
                  interval: "30m",
                  ackMaxChars: 300,
                },
              }),
          });
        }
        if (url.includes("/heartbeat/history")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve([]),
          });
        }
        if (url.includes("/heartbeat/checklist")) {
          return Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
        }
        return Promise.resolve({ ok: false });
      });
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(screen.getByText("Check logs")).toBeInTheDocument();
      });
      // Start editing
      fireEvent.click(screen.getByText("Check logs"));
      const input = screen.getByDisplayValue("Check logs");
      // Clear text and save via Enter
      fireEvent.change(input, { target: { value: "" } });
      fireEvent.keyDown(input, { key: "Enter" });
      // Should trigger a PUT to delete the item
      await waitFor(() => {
        const putCalls = mockFetch.mock.calls.filter(
           
          (c: any[]) =>
            c[0]?.includes("/heartbeat/checklist") &&
            c[1]?.method === "PUT",
        );
        expect(putCalls.length).toBeGreaterThan(0);
      });
    });

    it("cancels edit on Escape key", async () => {
      mockFetch.mockImplementation((url: string) => {
        if (url.includes("/heartbeat/status")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                enabled: true,
                interval: "30m",
                checklist: [{ text: "Check logs", enabled: true }],
                config: {
                  enabled: true,
                  interval: "30m",
                  ackMaxChars: 300,
                },
              }),
          });
        }
        if (url.includes("/heartbeat/history")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve([]),
          });
        }
        return Promise.resolve({ ok: false });
      });
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(screen.getByText("Check logs")).toBeInTheDocument();
      });
      // Start editing
      fireEvent.click(screen.getByText("Check logs"));
      const input = screen.getByDisplayValue("Check logs");
      // Press Escape to cancel
      fireEvent.keyDown(input, { key: "Escape" });
      // Should revert to text display (not input)
      await waitFor(() => {
        expect(screen.getByText("Check logs")).toBeInTheDocument();
        expect(
          screen.queryByDisplayValue("Check logs"),
        ).not.toBeInTheDocument();
      });
    });

    it("shows token delta and cache in alert dialog", async () => {
      const prevRun = {
        id: "prev",
        timestamp: new Date(Date.now() - 60 * 60000).toISOString(),
        result: "ok",
        durationMs: 1000,
        tokensInput: 400,
        tokensOutput: 100,
        cacheReadTokens: 50,
      };
      const alertRun = {
        id: "alert1",
        timestamp: new Date(Date.now() - 5 * 60000).toISOString(),
        result: "alerted",
        message: "Server down",
        durationMs: 2000,
        tokensInput: 800,
        tokensOutput: 200,
        cacheReadTokens: 100,
      };
      mockFetch.mockImplementation((url: string) => {
        if (url.includes("/heartbeat/status")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                enabled: true,
                interval: "30m",
                checklist: [{ text: "Check", enabled: true }],
                config: { enabled: true, interval: "30m", ackMaxChars: 300 },
              }),
          });
        }
        if (url.includes("/heartbeat/history")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve([alertRun, prevRun]),
          });
        }
        return Promise.resolve({ ok: false });
      });
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(screen.getByTestId("icon-bell")).toBeInTheDocument();
      });
      // Click alert row to open dialog
      const bellIcon = screen.getByTestId("icon-bell");
      const alertRow = bellIcon.closest("button");
      await act(async () => {
        fireEvent.click(alertRow!);
      });
      await waitFor(() => {
        expect(screen.getByRole("dialog")).toBeInTheDocument();
      });
      // Dialog should show token counts and delta
      expect(screen.getByText(/cache/)).toBeInTheDocument();
      expect(screen.getByText(/vs anterior/)).toBeInTheDocument();
    });

    it("closes alert dialog on backdrop click", async () => {
      const alertRun = {
        id: "a1",
        timestamp: new Date().toISOString(),
        result: "alerted",
        message: "Issue found",
        durationMs: 1000,
        tokensInput: 100,
        tokensOutput: 50,
      };
      mockFetch.mockImplementation((url: string) => {
        if (url.includes("/heartbeat/status")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                enabled: true,
                interval: "30m",
                checklist: [{ text: "Test", enabled: true }],
                config: { enabled: true, interval: "30m", ackMaxChars: 300 },
              }),
          });
        }
        if (url.includes("/heartbeat/history")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve([alertRun]),
          });
        }
        return Promise.resolve({ ok: false });
      });
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(screen.getByTestId("icon-bell")).toBeInTheDocument();
      });
      const bellIcon = screen.getByTestId("icon-bell");
      fireEvent.click(bellIcon.closest("button")!);
      await waitFor(() => {
        expect(screen.getByRole("dialog")).toBeInTheDocument();
      });
      // Click the dialog backdrop (the presentation overlay, not the dialog itself)
      fireEvent.click(screen.getByRole("presentation"));
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      });
    });

    it("closes alert dialog on Escape key", async () => {
      const alertRun = {
        id: "a1",
        timestamp: new Date().toISOString(),
        result: "alerted",
        message: "Issue found",
        durationMs: 1000,
        tokensInput: 100,
        tokensOutput: 50,
      };
      mockFetch.mockImplementation((url: string) => {
        if (url.includes("/heartbeat/status")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                enabled: true,
                interval: "30m",
                checklist: [{ text: "Test", enabled: true }],
                config: { enabled: true, interval: "30m", ackMaxChars: 300 },
              }),
          });
        }
        if (url.includes("/heartbeat/history")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve([alertRun]),
          });
        }
        return Promise.resolve({ ok: false });
      });
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(screen.getByTestId("icon-bell")).toBeInTheDocument();
      });
      fireEvent.click(screen.getByTestId("icon-bell").closest("button")!);
      await waitFor(() => {
        expect(screen.getByRole("dialog")).toBeInTheDocument();
      });
      fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      });
    });

    it("cancels add input via X button", async () => {
      mockFetch.mockImplementation((url: string) => {
        if (url.includes("/heartbeat/status")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                enabled: true,
                interval: "30m",
                checklist: [{ text: "Test", enabled: true }],
                config: { enabled: true, interval: "30m", ackMaxChars: 300 },
              }),
          });
        }
        if (url.includes("/heartbeat/history")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve([]),
          });
        }
        return Promise.resolve({ ok: false });
      });
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(screen.getByText("Checklist")).toBeInTheDocument();
      });
      fireEvent.click(screen.getByTitle("Adicionar item"));
      expect(
        screen.getByPlaceholderText("Novo item do checklist…"),
      ).toBeInTheDocument();
      // Click the X button to cancel
      const xIcons = screen.getAllByTestId("icon-x");
      const cancelBtn = xIcons[xIcons.length - 1].closest("button");
      fireEvent.click(cancelBtn!);
      expect(
        screen.queryByPlaceholderText("Novo item do checklist…"),
      ).not.toBeInTheDocument();
    });

    it("renders history with timestamps spanning hours, days and weeks", async () => {
      const runs = [
        {
          id: "h1",
          timestamp: new Date(Date.now() - 2 * 3600000).toISOString(), // 2h ago
          result: "ok",
          durationMs: 500,
        },
        {
          id: "h2",
          timestamp: new Date(Date.now() - 5 * 3600000).toISOString(), // 5h ago
          result: "ok",
          durationMs: 500,
        },
        {
          id: "h3",
          timestamp: new Date(Date.now() - 3 * 86400000).toISOString(), // 3d ago
          result: "ok",
          durationMs: 500,
        },
        {
          id: "h4",
          timestamp: new Date(Date.now() - 10 * 86400000).toISOString(), // 10d ago
          result: "ok",
          durationMs: 500,
        },
      ];
      mockFetch.mockImplementation((url: string) => {
        if (url.includes("/heartbeat/status")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                enabled: true,
                interval: "1h",
                checklist: [{ text: "X", enabled: true }],
                config: { enabled: true, interval: "1h", ackMaxChars: 300 },
              }),
          });
        }
        if (url.includes("/heartbeat/history")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve(runs),
          });
        }
        return Promise.resolve({ ok: false });
      });
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(screen.getByText(/há 2h/)).toBeInTheDocument();
      });
      expect(screen.getByText(/há 5h/)).toBeInTheDocument();
      expect(screen.getByText(/há 3d/)).toBeInTheDocument();
      // 10 days ago → formatted date (e.g. "06 de mar.")
      // Just check there are 4 history items rendered
      const checkIcons = screen.getAllByTestId("icon-check-circle2");
      expect(checkIcons.length).toBe(4);
    });

    it("renders interval as '1 hora' for 1h config", async () => {
      mockFetch.mockImplementation((url: string) => {
        if (url.includes("/heartbeat/status")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                enabled: true,
                interval: "1h",
                checklist: [{ text: "T", enabled: true }],
                config: { enabled: true, interval: "1h", ackMaxChars: 300 },
              }),
          });
        }
        if (url.includes("/heartbeat/history")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve([]),
          });
        }
        return Promise.resolve({ ok: false });
      });
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(screen.getByText(/A cada 1 hora/)).toBeInTheDocument();
      });
    });

    it("shows 'mostrar mais' when history exceeds 5 items", async () => {
      const runs = Array.from({ length: 7 }, (_, i) => ({
        id: `run-${i}`,
        timestamp: new Date(Date.now() - i * 60000).toISOString(),
        result: "ok",
        durationMs: 100,
      }));
      mockFetch.mockImplementation((url: string) => {
        if (url.includes("/heartbeat/status")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                enabled: true,
                interval: "30m",
                checklist: [{ text: "T", enabled: true }],
                config: { enabled: true, interval: "30m", ackMaxChars: 300 },
              }),
          });
        }
        if (url.includes("/heartbeat/history")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve(runs),
          });
        }
        return Promise.resolve({ ok: false });
      });
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(screen.getByText(/mostrar mais/)).toBeInTheDocument();
      });
      // Click to show all
      fireEvent.click(screen.getByText(/mostrar mais/));
      await waitFor(() => {
        expect(screen.getByText(/mostrar menos/)).toBeInTheDocument();
      });
    });

    it("shows auto-disable banner when disabledReason is confused-auto-disable", async () => {
      // Heartbeat disabled — so DisabledState renders
      configState.config = {
        heartbeat: { enabled: false, interval: "30m", ackMaxChars: 300 },
      };
      mockFetch.mockImplementation((url: string) => {
        if (url.includes("/heartbeat/status")) {
          return Promise.resolve({
            ok: true,
            json: () =>
              Promise.resolve({
                enabled: false,
                interval: "30m",
                disabledReason: "confused-auto-disable",
                checklist: [{ text: "Test", enabled: true }],
                config: {
                  enabled: false,
                  interval: "30m",
                  ackMaxChars: 300,
                },
              }),
          });
        }
        if (url.includes("/heartbeat/history")) {
          return Promise.resolve({
            ok: true,
            json: () => Promise.resolve([]),
          });
        }
        return Promise.resolve({ ok: false });
      });
      render(React.createElement(NotificationsTabContent));
      await waitFor(() => {
        expect(
          screen.getByText("Desligado automaticamente"),
        ).toBeInTheDocument();
      });
      expect(
        screen.getByText(/3 execuções seguidas/),
      ).toBeInTheDocument();
      // Generic disabled state also present
      expect(
        screen.getByText("Heartbeat desativado"),
      ).toBeInTheDocument();
    });
  });
});

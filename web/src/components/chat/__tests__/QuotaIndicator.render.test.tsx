/** @vitest-environment happy-dom */
/**
 * Testes de renderização do QuotaIndicator — pill de quota do Copilot SDK.
 *
 * Cenários cobertos:
 * - Retorna null quando quotaUsage é null
 * - Retorna null quando isUnlimited é true
 * - Exibe percentual restante
 * - Cor adaptativa por threshold (destructive/warning/muted)
 * - Fetch de quota no mount (happy path)
 * - Não faz fetch quando provider não é copilot-sdk
 * - Title tooltip com detalhes
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";

// ─── Mocks ──────────────────────────────────────────────────────────

let mockQuotaUsage: Record<string, any> | null = null;
let mockActiveSessionId: string | null = "session-1";
const mockSetQuotaUsage = vi.fn();
let mockSelectedModel = "copilot-sdk/claude-sonnet-4";

vi.mock("@/store/chatStore", () => ({
  useChatStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      quotaUsage: mockQuotaUsage,
      activeSessionId: mockActiveSessionId,
      setQuotaUsage: mockSetQuotaUsage,
    }),
}));

vi.mock("@/store/settingsStore", () => ({
  useSettingsStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      selectedModel: mockSelectedModel,
    }),
}));

vi.mock("@/lib/ghost-url", () => ({
  GHOST_URL: "http://localhost:4077",
}));

import { QuotaIndicator } from "../QuotaIndicator";

beforeEach(() => {
  cleanup();
  mockQuotaUsage = null;
  mockActiveSessionId = "session-1";
  mockSetQuotaUsage.mockClear();
  mockSelectedModel = "copilot-sdk/claude-sonnet-4";
  vi.restoreAllMocks();
});

// ─── Testes ─────────────────────────────────────────────────────────

describe("QuotaIndicator — renderização", () => {
  it("não deve renderizar quando quotaUsage é null", () => {
    mockQuotaUsage = null;
    const { container } = render(<QuotaIndicator />);
    expect(container.innerHTML).toBe("");
  });

  it("não deve renderizar quando isUnlimited é true", () => {
    mockQuotaUsage = { usedRequests: 0, remainingPct: 100, resetDate: "", isUnlimited: true };
    const { container } = render(<QuotaIndicator />);
    expect(container.innerHTML).toBe("");
  });

  it("deve exibir percentual restante", () => {
    mockQuotaUsage = { usedRequests: 150, remainingPct: 85, resetDate: "2026-02-01", isUnlimited: false };
    render(<QuotaIndicator />);
    expect(screen.getByText("85%")).toBeInTheDocument();
  });

  it("deve usar cor destructive quando <= 10%", () => {
    mockQuotaUsage = { usedRequests: 900, remainingPct: 5, resetDate: "", isUnlimited: false };
    const { container } = render(<QuotaIndicator />);
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper?.className).toContain("text-destructive");
  });

  it("deve usar cor warning quando <= 25%", () => {
    mockQuotaUsage = { usedRequests: 800, remainingPct: 20, resetDate: "", isUnlimited: false };
    const { container } = render(<QuotaIndicator />);
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper?.className).toContain("text-warning");
  });

  it("deve usar cor muted quando > 25%", () => {
    mockQuotaUsage = { usedRequests: 100, remainingPct: 90, resetDate: "", isUnlimited: false };
    const { container } = render(<QuotaIndicator />);
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper?.className).toContain("text-muted-foreground");
  });

  it("deve ter title tooltip com detalhes da quota", () => {
    mockQuotaUsage = { usedRequests: 150, remainingPct: 85, resetDate: "", isUnlimited: false };
    render(<QuotaIndicator />);
    const el = screen.getByTitle(/Quota: 85% restante/);
    expect(el).toBeInTheDocument();
    expect(el.title).toContain("150 requests usados");
  });

  it("deve fazer fetch ao montar quando provider é copilot-sdk", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ snapshots: { premium_requests: { usedRequests: 42, remainingPct: 58, resetDate: "2026-02-01" } } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await act(async () => {
      render(<QuotaIndicator />);
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining("/sdk/quota"),
      expect.any(Object),
    );
  });

  it("não deve fazer fetch quando provider não é copilot-sdk", async () => {
    mockSelectedModel = "anthropic/claude-sonnet-4";
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    await act(async () => {
      render(<QuotaIndicator />);
    });

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

/** @vitest-environment happy-dom */
/**
 * Testes de renderização do SessionSummaryCard — card end-of-session do SDK.
 *
 * Cenários cobertos:
 * - Retorna null quando sessionSummary é null
 * - Exibe header com título
 * - Exibe métricas gerais (requests, tokens, tempo API)
 * - Exibe breakdown por modelo quando múltiplos modelos
 * - Não exibe breakdown por modelo quando só 1 modelo
 * - Exibe code changes (linhas +/-)
 * - Botão X chama setSessionSummary(null)
 * - Exibe custo quando > 0
 * - Exibe premium requests quando > 0
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

// ─── Mocks ──────────────────────────────────────────────────────────

let mockSessionSummary: Record<string, any> | null = null;
const mockSetSessionSummary = vi.fn();

vi.mock("@/store/chatStore", () => ({
  useChatStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      sessionSummary: mockSessionSummary,
      setSessionSummary: mockSetSessionSummary,
    }),
}));

import { SessionSummaryCard } from "../SessionSummaryCard";

beforeEach(() => {
  cleanup();
  mockSessionSummary = null;
  mockSetSessionSummary.mockClear();
});

// ─── Testes ─────────────────────────────────────────────────────────

describe("SessionSummaryCard — renderização", () => {
  it("não deve renderizar quando sessionSummary é null", () => {
    mockSessionSummary = null;
    const { container } = render(<SessionSummaryCard />);
    expect(container.innerHTML).toBe("");
  });

  it("deve exibir título 'Resumo da sessão'", () => {
    mockSessionSummary = {
      shutdownType: "routine",
      totalAPIDurationMs: 5000,
      totalPremiumRequests: 0,
      models: { "gpt-4o": { requests: 1, cost: 0, inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 } },
      codeChanges: null,
    };
    render(<SessionSummaryCard />);
    expect(screen.getByText(/Resumo da sess/)).toBeInTheDocument();
  });

  it("deve exibir métricas gerais (Requests, Tokens, Tempo API)", () => {
    mockSessionSummary = {
      shutdownType: "routine",
      totalAPIDurationMs: 90000,
      totalPremiumRequests: 3,
      models: {
        "claude-sonnet-4": { requests: 3, cost: 0.12, inputTokens: 5000, outputTokens: 2000, cacheReadTokens: 0, cacheWriteTokens: 0 },
      },
      codeChanges: null,
    };
    render(<SessionSummaryCard />);
    expect(screen.getByText("Requests")).toBeInTheDocument();
    expect(screen.getByText("Tokens")).toBeInTheDocument();
    expect(screen.getByText("Tempo API")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument(); // total requests
    expect(screen.getByText("7.0k")).toBeInTheDocument(); // total tokens
    expect(screen.getByText("1m 30s")).toBeInTheDocument(); // duration
  });

  it("deve exibir breakdown por modelo quando há 2+ modelos", () => {
    mockSessionSummary = {
      shutdownType: "routine",
      totalAPIDurationMs: 1000,
      totalPremiumRequests: 0,
      models: {
        "claude-sonnet-4": { requests: 2, cost: 0, inputTokens: 3000, outputTokens: 1000, cacheReadTokens: 0, cacheWriteTokens: 0 },
        "gpt-4o": { requests: 1, cost: 0, inputTokens: 1000, outputTokens: 500, cacheReadTokens: 0, cacheWriteTokens: 0 },
      },
      codeChanges: null,
    };
    render(<SessionSummaryCard />);
    expect(screen.getByText("Por modelo")).toBeInTheDocument();
    expect(screen.getByText("claude-sonnet-4")).toBeInTheDocument();
    expect(screen.getByText("gpt-4o")).toBeInTheDocument();
  });

  it("não deve exibir breakdown por modelo quando só 1 modelo", () => {
    mockSessionSummary = {
      shutdownType: "routine",
      totalAPIDurationMs: 1000,
      totalPremiumRequests: 0,
      models: {
        "gpt-4o": { requests: 1, cost: 0, inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 },
      },
      codeChanges: null,
    };
    render(<SessionSummaryCard />);
    expect(screen.queryByText("Por modelo")).not.toBeInTheDocument();
  });

  it("deve exibir code changes com linhas +/-", () => {
    mockSessionSummary = {
      shutdownType: "routine",
      totalAPIDurationMs: 1000,
      totalPremiumRequests: 0,
      models: {
        "gpt-4o": { requests: 1, cost: 0, inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 },
      },
      codeChanges: { filesModified: ["a.ts", "b.ts"], linesAdded: 42, linesRemoved: 7 },
    };
    render(<SessionSummaryCard />);
    expect(screen.getByText("+42")).toBeInTheDocument();
    expect(screen.getByText("-7")).toBeInTheDocument();
    expect(screen.getByText(/2 arquivos/)).toBeInTheDocument();
  });

  it("deve chamar setSessionSummary(null) ao clicar no X", () => {
    mockSessionSummary = {
      shutdownType: "routine",
      totalAPIDurationMs: 1000,
      totalPremiumRequests: 0,
      models: { "gpt-4o": { requests: 1, cost: 0, inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 } },
      codeChanges: null,
    };
    render(<SessionSummaryCard />);
    const closeBtn = screen.getByRole("button");
    fireEvent.click(closeBtn);
    expect(mockSetSessionSummary).toHaveBeenCalledWith(null);
  });

  it("deve exibir custo quando > 0", () => {
    mockSessionSummary = {
      shutdownType: "routine",
      totalAPIDurationMs: 1000,
      totalPremiumRequests: 0,
      models: { "gpt-4o": { requests: 1, cost: 0.123, inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 } },
      codeChanges: null,
    };
    render(<SessionSummaryCard />);
    expect(screen.getByText(/custo: 0\.123/)).toBeInTheDocument();
  });

  it("deve exibir premium requests quando > 0", () => {
    mockSessionSummary = {
      shutdownType: "routine",
      totalAPIDurationMs: 1000,
      totalPremiumRequests: 5,
      models: { "gpt-4o": { requests: 1, cost: 0, inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 } },
      codeChanges: null,
    };
    render(<SessionSummaryCard />);
    expect(screen.getByText(/5 premium/)).toBeInTheDocument();
  });
});

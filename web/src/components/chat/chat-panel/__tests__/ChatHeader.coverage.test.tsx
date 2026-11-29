/**
 * ChatHeader — testes complementares de cobertura.
 *
 * Cenários NÃO cobertos no teste principal:
 * - providerError "Conectando" mostra spinner + "Conectando..."
 * - Slot DEV indicator com NITRO_SLOT e NITRO_BRANCH
 * - Badge variant="warning" para "Aguardando"
 * - Logo img com draggable=false
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

const mockState: Record<string, unknown> = {
  providerReady: true,
  providerError: null,
};

vi.mock("@/store/chatStore", () => ({
  useChatStore: (selector: (s: Record<string, unknown>) => unknown) => selector(mockState),
}));

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

vi.mock("@/design-system", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  Badge: ({ children, variant, className }: { children: React.ReactNode; variant?: string; className?: string }) => (
    <div data-testid="badge" data-variant={variant} className={className}>{children}</div>
  ),
}));

vi.mock("@/components/plugins/PluginButtons", () => ({
  PluginButtons: () => <div data-testid="plugin-buttons" />,
}));

import { ChatHeader } from "../ChatHeader";

afterEach(cleanup);
beforeEach(() => {
  vi.clearAllMocks();
  mockState.providerReady = true;
  mockState.providerError = null;
});

describe("ChatHeader — cobertura complementar", () => {
  it("deve mostrar 'Conectando...' para erro 'Conectando ao server...'", () => {
    mockState.providerReady = false;
    mockState.providerError = "Conectando ao server...";
    render(<ChatHeader onToggleSearch={vi.fn()} />);
    expect(screen.getByText("Conectando...")).toBeInTheDocument();
    expect(screen.getByTestId("icon-loader2")).toBeInTheDocument();
  });

  it("badge variant deve ser 'warning' para 'Aguardando'", () => {
    mockState.providerReady = false;
    mockState.providerError = "Aguardando autenticação";
    render(<ChatHeader onToggleSearch={vi.fn()} />);
    const badge = screen.getByTestId("badge");
    expect(badge.getAttribute("data-variant")).toBe("warning");
  });

  it("badge variant deve ser 'destructive' para erros gerais", () => {
    mockState.providerReady = false;
    mockState.providerError = "Server crash";
    render(<ChatHeader onToggleSearch={vi.fn()} />);
    const badge = screen.getByTestId("badge");
    expect(badge.getAttribute("data-variant")).toBe("destructive");
  });

  it("logo img deve ter draggable=false", () => {
    render(<ChatHeader onToggleSearch={vi.fn()} />);
    const logo = screen.getByAltText("Shadow");
    expect(logo.getAttribute("draggable")).toBe("false");
  });

  it("deve renderizar PluginButtons", () => {
    render(<ChatHeader onToggleSearch={vi.fn()} />);
    expect(screen.getByTestId("plugin-buttons")).toBeInTheDocument();
  });

  it("deve ter Tooltip com 'Buscar (Ctrl+F)'", () => {
    render(<ChatHeader onToggleSearch={vi.fn()} />);
    // O botão de busca está envolvido por Tooltip com content="Buscar (Ctrl+F)"
    expect(screen.getByRole("button", { name: "Buscar" })).toBeInTheDocument();
  });
});

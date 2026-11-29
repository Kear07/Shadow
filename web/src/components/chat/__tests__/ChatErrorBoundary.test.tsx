/**
 * @vitest-environment happy-dom
 *
 * ChatErrorBoundary — testes do error boundary de chat.
 *
 * Cenários cobertos:
 * - Renderiza children normalmente quando não há erro
 * - Mostra UI de erro quando child lança exceção
 * - Chama trackErrorBoundary no erro
 * - Mostra error.message na UI
 * - Mostra "erro desconhecido" quando message é undefined
 * - Botão "Tentar" reseta estado e re-renderiza children
 * - Prop context aparece quando fornecida
 */

import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

// ── Mocks ──

const mockTrackErrorBoundary = vi.fn();

vi.mock("@/lib/telemetry", () => ({
  trackErrorBoundary: (...args: unknown[]) => mockTrackErrorBoundary(...args),
}));

vi.mock("@/design-system", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
}));

import { ChatErrorBoundary } from "../ChatErrorBoundary";

// ── Helpers ──

/** Componente que lança erro na renderização */
function ThrowingChild({ shouldThrow, message }: Readonly<{ shouldThrow: boolean; message?: string }>) {
  if (shouldThrow) {
    throw new Error(message ?? "boom");
  }
  return <div data-testid="child">conteúdo normal</div>;
}

/** Componente que lança um objeto sem .message */
function ThrowingChildNoMessage({ shouldThrow }: Readonly<{ shouldThrow: boolean }>) {
  if (shouldThrow) {
    // Error com message vazia simula "erro desconhecido"
    const err = new Error();
    err.message = "";
    throw err;
  }
  return <div data-testid="child">ok</div>;
}

// ── Testes ──

describe("ChatErrorBoundary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Silencia console.error do React pra não poluir output
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("deve renderizar children normalmente quando não há erro", () => {
    render(
      <ChatErrorBoundary>
        <ThrowingChild shouldThrow={false} />
      </ChatErrorBoundary>,
    );

    expect(screen.getByTestId("child")).toBeInTheDocument();
    expect(screen.getByText("conteúdo normal")).toBeInTheDocument();
    expect(mockTrackErrorBoundary).not.toHaveBeenCalled();
  });

  it("deve mostrar UI de erro quando child lança exceção", () => {
    render(
      <ChatErrorBoundary>
        <ThrowingChild shouldThrow message="falha crítica" />
      </ChatErrorBoundary>,
    );

    expect(screen.queryByTestId("child")).not.toBeInTheDocument();
    expect(screen.getByText(/Erro ao renderizar/)).toBeInTheDocument();
    expect(screen.getByText(/Tentar/)).toBeInTheDocument();
  });

  it("deve chamar trackErrorBoundary quando ocorre erro", () => {
    render(
      <ChatErrorBoundary context="msg-123">
        <ThrowingChild shouldThrow message="kaboom" />
      </ChatErrorBoundary>,
    );

    expect(mockTrackErrorBoundary).toHaveBeenCalledTimes(1);
    expect(mockTrackErrorBoundary).toHaveBeenCalledWith(
      "chat",
      expect.objectContaining({ message: "kaboom" }),
      "msg-123",
    );
  });

  it("deve mostrar error.message na UI de erro", () => {
    render(
      <ChatErrorBoundary>
        <ThrowingChild shouldThrow message="mensagem detalhada do erro" />
      </ChatErrorBoundary>,
    );

    expect(screen.getByText(/mensagem detalhada do erro/)).toBeInTheDocument();
  });

  it('deve mostrar "erro desconhecido" quando message é vazia', () => {
    render(
      <ChatErrorBoundary>
        <ThrowingChildNoMessage shouldThrow />
      </ChatErrorBoundary>,
    );

    expect(screen.getByText(/erro desconhecido/)).toBeInTheDocument();
  });

  it("deve resetar estado e re-renderizar children ao clicar em Tentar", () => {
    let shouldThrow = true;

    function ConditionalChild() {
      if (shouldThrow) throw new Error("erro temporário");
      return <div data-testid="child">recuperado</div>;
    }

    render(
      <ChatErrorBoundary>
        <ConditionalChild />
      </ChatErrorBoundary>,
    );

    // Está no estado de erro
    expect(screen.getByText(/Erro ao renderizar/)).toBeInTheDocument();
    expect(screen.queryByTestId("child")).not.toBeInTheDocument();

    // Corrige a condição e clica em retry
    shouldThrow = false;
    fireEvent.click(screen.getByText(/Tentar/));

    // Deve re-renderizar children com sucesso
    expect(screen.getByTestId("child")).toBeInTheDocument();
    expect(screen.getByText("recuperado")).toBeInTheDocument();
    expect(screen.queryByText(/Erro ao renderizar/)).not.toBeInTheDocument();
  });

  it("deve mostrar context na mensagem de erro quando fornecido", () => {
    render(
      <ChatErrorBoundary context="message-abc123">
        <ThrowingChild shouldThrow message="render fail" />
      </ChatErrorBoundary>,
    );

    expect(screen.getByText(/\(message-abc123\)/)).toBeInTheDocument();
  });

  it("não deve mostrar parênteses de context quando não fornecido", () => {
    render(
      <ChatErrorBoundary>
        <ThrowingChild shouldThrow message="sem context" />
      </ChatErrorBoundary>,
    );

    const errorText = screen.getByText(/Erro ao renderizar/).textContent ?? "";
    expect(errorText).not.toContain("(");
    expect(errorText).toContain("sem context");
  });

  it("deve chamar trackErrorBoundary sem context quando não fornecido", () => {
    render(
      <ChatErrorBoundary>
        <ThrowingChild shouldThrow message="err" />
      </ChatErrorBoundary>,
    );

    expect(mockTrackErrorBoundary).toHaveBeenCalledWith("chat", expect.any(Error), undefined);
  });
});

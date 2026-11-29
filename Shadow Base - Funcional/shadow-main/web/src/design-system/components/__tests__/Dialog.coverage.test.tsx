/**
 * Dialog — testes complementares de cobertura.
 *
 * Cenários NÃO cobertos no teste principal:
 * - onKeyDown Escape chama onClose
 * - Animação de saída: closing=true aplica dialog-overlay-exit e dialog-content-exit
 * - handleAnimationEnd com closing=true desmonta o dialog
 * - Transição open=true→false→animationEnd completa o ciclo de desmontagem
 */

/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

vi.mock("../IconButton", () => ({
  IconButton: ({ children, onClick, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button onClick={onClick} {...props}>{children}</button>
  ),
}));

vi.mock("@/hooks/useEscapeKey", () => ({
  useEscapeKey: vi.fn(),
}));

import { Dialog } from "../Dialog";

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Dialog — cobertura complementar", () => {
  it("onKeyDown Escape no overlay chama onClose", () => {
    const onClose = vi.fn();
    render(
      <Dialog open={true} onClose={onClose} title="Test">
        Conteúdo
      </Dialog>,
    );

    const overlay = screen.getByText("Test").closest(".fixed")!;
    fireEvent.keyDown(overlay, { key: "Escape" });

    expect(onClose).toHaveBeenCalledOnce();
  });

  it("transição open=true→false aplica classes de exit animation", () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <Dialog open={true} onClose={onClose} title="Test">C</Dialog>,
    );

    // Fecha o dialog
    rerender(
      <Dialog open={false} onClose={onClose} title="Test">C</Dialog>,
    );

    const overlay = screen.getByText("Test").closest(".fixed");
    expect(overlay!.className).toContain("dialog-overlay-exit");

    const panel = screen.getByText("Test").closest(".ds-modal");
    expect(panel!.className).toContain("dialog-content-exit");
  });

  it("handleAnimationEnd com closing=true desmonta o dialog", () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <Dialog open={true} onClose={onClose} title="Test">C</Dialog>,
    );

    // Fecha
    rerender(
      <Dialog open={false} onClose={onClose} title="Test">C</Dialog>,
    );

    // Dialog ainda visível (exit animation em andamento)
    expect(screen.getByText("Test")).toBeInTheDocument();

    // Dispara animationEnd
    const overlay = screen.getByText("Test").closest(".fixed")!;
    fireEvent.animationEnd(overlay);

    // Dialog desmontado
    expect(screen.queryByText("Test")).not.toBeInTheDocument();
  });

  it("handleAnimationEnd sem closing não desmonta", () => {
    const onClose = vi.fn();
    render(
      <Dialog open={true} onClose={onClose} title="Test">C</Dialog>,
    );

    const overlay = screen.getByText("Test").closest(".fixed")!;
    fireEvent.animationEnd(overlay);

    // Dialog ainda visível
    expect(screen.getByText("Test")).toBeInTheDocument();
  });

  it("onKeyDown com tecla diferente de Escape não chama onClose", () => {
    const onClose = vi.fn();
    render(
      <Dialog open={true} onClose={onClose} title="Test">C</Dialog>,
    );

    const overlay = screen.getByText("Test").closest(".fixed")!;
    fireEvent.keyDown(overlay, { key: "Enter" });

    expect(onClose).not.toHaveBeenCalled();
  });
});

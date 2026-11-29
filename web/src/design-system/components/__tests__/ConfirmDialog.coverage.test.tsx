/**
 * ConfirmDialog — testes complementares de cobertura.
 *
 * Cenários NÃO cobertos no teste principal:
 * - onKeyDown Escape chama onClose
 * - Animação de saída: closing aplica dialog-overlay-exit e dialog-content-exit
 * - handleAnimationEnd com closing=true desmonta o dialog
 * - Ciclo completo: open=true→false→animationEnd
 */

/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

vi.mock("@/hooks/useEscapeKey", () => ({
  useEscapeKey: vi.fn(),
}));

import { ConfirmDialog } from "../ConfirmDialog";

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ConfirmDialog — cobertura complementar", () => {
  const baseProps = {
    open: true,
    onClose: vi.fn(),
    onConfirm: vi.fn(),
    title: "Confirmar exclusão",
  };

  it("onKeyDown Escape no overlay chama onClose", () => {
    const onClose = vi.fn();
    render(<ConfirmDialog {...baseProps} onClose={onClose} />);

    const overlay = screen.getByText("Confirmar exclusão").closest(".fixed")!;
    fireEvent.keyDown(overlay, { key: "Escape" });

    expect(onClose).toHaveBeenCalledOnce();
  });

  it("onKeyDown com tecla diferente de Escape não chama onClose", () => {
    const onClose = vi.fn();
    render(<ConfirmDialog {...baseProps} onClose={onClose} />);

    const overlay = screen.getByText("Confirmar exclusão").closest(".fixed")!;
    fireEvent.keyDown(overlay, { key: "Enter" });

    expect(onClose).not.toHaveBeenCalled();
  });

  it("transição open=true→false aplica classes de exit animation", () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <ConfirmDialog {...baseProps} onClose={onClose} />,
    );

    rerender(<ConfirmDialog {...baseProps} open={false} onClose={onClose} />);

    const overlay = screen.getByText("Confirmar exclusão").closest(".fixed");
    expect(overlay!.className).toContain("dialog-overlay-exit");

    const panel = screen.getByText("Confirmar exclusão").closest(".ds-modal");
    expect(panel!.className).toContain("dialog-content-exit");
  });

  it("handleAnimationEnd com closing desmonta o dialog", () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <ConfirmDialog {...baseProps} onClose={onClose} />,
    );

    rerender(<ConfirmDialog {...baseProps} open={false} onClose={onClose} />);

    expect(screen.getByText("Confirmar exclusão")).toBeInTheDocument();

    const overlay = screen.getByText("Confirmar exclusão").closest(".fixed")!;
    fireEvent.animationEnd(overlay);

    expect(screen.queryByText("Confirmar exclusão")).not.toBeInTheDocument();
  });

  it("handleAnimationEnd sem closing não desmonta", () => {
    const onClose = vi.fn();
    render(<ConfirmDialog {...baseProps} onClose={onClose} />);

    const overlay = screen.getByText("Confirmar exclusão").closest(".fixed")!;
    fireEvent.animationEnd(overlay);

    expect(screen.getByText("Confirmar exclusão")).toBeInTheDocument();
  });

  it("description renderiza como parágrafo quando fornecida", () => {
    render(
      <ConfirmDialog {...baseProps} description="Esta ação não pode ser desfeita." />,
    );
    const desc = screen.getByText("Esta ação não pode ser desfeita.");
    expect(desc.tagName).toBe("P");
  });
});

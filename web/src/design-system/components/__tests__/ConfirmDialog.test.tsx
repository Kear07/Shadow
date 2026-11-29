/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

vi.mock("@/hooks/useEscapeKey", () => ({
  useEscapeKey: vi.fn(),
}));

import { ConfirmDialog } from "../ConfirmDialog";

beforeEach(() => cleanup());

describe("ConfirmDialog", () => {
  const defaultProps = {
    open: true,
    onClose: vi.fn(),
    onConfirm: vi.fn(),
    title: "Confirmar ação",
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("não renderiza quando open=false", () => {
    render(<ConfirmDialog {...defaultProps} open={false} />);
    expect(screen.queryByText("Confirmar ação")).not.toBeInTheDocument();
  });

  it("renderiza título quando open=true", () => {
    render(<ConfirmDialog {...defaultProps} />);
    expect(screen.getByText("Confirmar ação")).toBeInTheDocument();
  });

  it("renderiza descrição quando fornecida", () => {
    render(
      <ConfirmDialog {...defaultProps} description="Tem certeza?" />,
    );
    expect(screen.getByText("Tem certeza?")).toBeInTheDocument();
  });

  it("não renderiza descrição quando não fornecida", () => {
    const { container } = render(<ConfirmDialog {...defaultProps} />);
    const p = container.querySelector("p");
    expect(p).toBeNull();
  });

  it("usa labels padrão 'Confirmar' e 'Cancelar'", () => {
    render(<ConfirmDialog {...defaultProps} />);
    expect(screen.getByText("Confirmar")).toBeInTheDocument();
    expect(screen.getByText("Cancelar")).toBeInTheDocument();
  });

  it("usa labels customizados", () => {
    render(
      <ConfirmDialog
        {...defaultProps}
        confirmLabel="Deletar"
        cancelLabel="Voltar"
      />,
    );
    expect(screen.getByText("Deletar")).toBeInTheDocument();
    expect(screen.getByText("Voltar")).toBeInTheDocument();
  });

  it("chama onClose ao clicar em Cancelar", () => {
    render(<ConfirmDialog {...defaultProps} />);
    fireEvent.click(screen.getByText("Cancelar"));
    expect(defaultProps.onClose).toHaveBeenCalledOnce();
  });

  it("chama onConfirm e onClose ao clicar em Confirmar", () => {
    render(<ConfirmDialog {...defaultProps} />);
    fireEvent.click(screen.getByText("Confirmar"));
    expect(defaultProps.onConfirm).toHaveBeenCalledOnce();
    expect(defaultProps.onClose).toHaveBeenCalledOnce();
  });

  it("chama onClose ao clicar no overlay (fundo)", () => {
    render(<ConfirmDialog {...defaultProps} />);
    const overlay = screen.getByText("Confirmar ação").closest(".fixed");
    fireEvent.click(overlay!);
    expect(defaultProps.onClose).toHaveBeenCalledOnce();
  });

  it("não chama onClose ao clicar no conteúdo do dialog", () => {
    render(<ConfirmDialog {...defaultProps} />);
    fireEvent.click(screen.getByText("Confirmar ação"));
    expect(defaultProps.onClose).not.toHaveBeenCalled();
  });

  it("aplica classes destructive no botão de confirmar quando variant=destructive", () => {
    render(<ConfirmDialog {...defaultProps} variant="destructive" />);
    const confirmBtn = screen.getByText("Confirmar");
    expect(confirmBtn.className).toContain("bg-destructive");
    expect(confirmBtn.className).toContain("text-destructive-foreground");
  });

  it("aplica classes primary no botão de confirmar quando variant=default", () => {
    render(<ConfirmDialog {...defaultProps} />);
    const confirmBtn = screen.getByText("Confirmar");
    expect(confirmBtn.className).toContain("bg-primary");
    expect(confirmBtn.className).toContain("text-primary-foreground");
  });

  it("aplica dialog-overlay-enter quando abrindo", () => {
    render(<ConfirmDialog {...defaultProps} />);
    const overlay = screen.getByText("Confirmar ação").closest(".fixed");
    expect(overlay!.className).toContain("dialog-overlay-enter");
  });

  it("aplica dialog-content-enter no painel quando abrindo", () => {
    render(<ConfirmDialog {...defaultProps} />);
    const panel = screen.getByText("Confirmar ação").closest(".ds-modal");
    expect(panel!.className).toContain("dialog-content-enter");
  });

  it("renderiza título como h2", () => {
    render(<ConfirmDialog {...defaultProps} />);
    expect(screen.getByText("Confirmar ação").tagName).toBe("H2");
  });
});

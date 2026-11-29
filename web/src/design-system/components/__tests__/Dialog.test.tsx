/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

vi.mock("../IconButton", () => ({
  IconButton: ({ children, onClick, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button onClick={onClick} {...props}>
      {children}
    </button>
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

describe("Dialog", () => {
  const defaultProps = {
    open: true,
    onClose: vi.fn(),
    title: "Título do Dialog",
  };

  it("não renderiza quando open=false", () => {
    render(
      <Dialog {...defaultProps} open={false}>
        Conteúdo
      </Dialog>,
    );
    expect(screen.queryByText("Título do Dialog")).not.toBeInTheDocument();
  });

  it("renderiza título e children quando open=true", () => {
    render(<Dialog {...defaultProps}>Conteúdo do dialog</Dialog>);
    expect(screen.getByText("Título do Dialog")).toBeInTheDocument();
    expect(screen.getByText("Conteúdo do dialog")).toBeInTheDocument();
  });

  it("renderiza título como h2", () => {
    render(<Dialog {...defaultProps}>C</Dialog>);
    expect(screen.getByText("Título do Dialog").tagName).toBe("H2");
  });

  it("renderiza botão de fechar com ícone X", () => {
    render(<Dialog {...defaultProps}>C</Dialog>);
    expect(screen.getByTestId("icon-x")).toBeInTheDocument();
    expect(screen.getByLabelText("Fechar")).toBeInTheDocument();
  });

  it("chama onClose ao clicar no botão X", () => {
    render(<Dialog {...defaultProps}>C</Dialog>);
    fireEvent.click(screen.getByLabelText("Fechar"));
    expect(defaultProps.onClose).toHaveBeenCalledOnce();
  });

  it("chama onClose ao clicar no overlay (fundo)", () => {
    render(<Dialog {...defaultProps}>C</Dialog>);
    const overlay = screen.getByText("Título do Dialog").closest(".fixed");
    fireEvent.click(overlay!);
    expect(defaultProps.onClose).toHaveBeenCalledOnce();
  });

  it("não chama onClose ao clicar no conteúdo do dialog", () => {
    render(<Dialog {...defaultProps}>C</Dialog>);
    fireEvent.click(screen.getByText("C"));
    expect(defaultProps.onClose).not.toHaveBeenCalled();
  });

  it("aplica max-w-sm para size='sm'", () => {
    render(
      <Dialog {...defaultProps} size="sm">
        C
      </Dialog>,
    );
    const panel = screen.getByText("Título do Dialog").closest(".ds-modal");
    expect(panel!.className).toContain("max-w-sm");
  });

  it("aplica max-w-md para size='md' (default)", () => {
    render(<Dialog {...defaultProps}>C</Dialog>);
    const panel = screen.getByText("Título do Dialog").closest(".ds-modal");
    expect(panel!.className).toContain("max-w-md");
  });

  it("aplica max-w-lg para size='lg'", () => {
    render(
      <Dialog {...defaultProps} size="lg">
        C
      </Dialog>,
    );
    const panel = screen.getByText("Título do Dialog").closest(".ds-modal");
    expect(panel!.className).toContain("max-w-lg");
  });

  it("aplica max-w-xl para size='xl'", () => {
    render(
      <Dialog {...defaultProps} size="xl">
        C
      </Dialog>,
    );
    const panel = screen.getByText("Título do Dialog").closest(".ds-modal");
    expect(panel!.className).toContain("max-w-xl");
  });

  it("aplica padding p-4 no body por padrão", () => {
    render(<Dialog {...defaultProps}>Conteúdo</Dialog>);
    const body = screen.getByText("Conteúdo");
    expect(body.className).toContain("p-4");
  });

  it("remove padding do body quando fullBody=true", () => {
    render(
      <Dialog {...defaultProps} fullBody>
        Conteúdo
      </Dialog>,
    );
    const body = screen.getByText("Conteúdo");
    expect(body.className).not.toContain("p-4");
  });

  it("aplica dialog-overlay-enter quando abrindo", () => {
    render(<Dialog {...defaultProps}>C</Dialog>);
    const overlay = screen.getByText("Título do Dialog").closest(".fixed");
    expect(overlay!.className).toContain("dialog-overlay-enter");
  });

  it("aplica dialog-content-enter no painel quando abrindo", () => {
    render(<Dialog {...defaultProps}>C</Dialog>);
    const panel = screen.getByText("Título do Dialog").closest(".ds-modal");
    expect(panel!.className).toContain("dialog-content-enter");
  });

  it("renderiza header com borda inferior", () => {
    render(<Dialog {...defaultProps}>C</Dialog>);
    const header = screen.getByText("Título do Dialog").parentElement!;
    expect(header.className).toContain("border-b");
    expect(header.className).toContain("border-border");
  });

  it("renderiza children complexos", () => {
    render(
      <Dialog {...defaultProps}>
        <form data-testid="form">
          <input data-testid="input" />
        </form>
      </Dialog>,
    );
    expect(screen.getByTestId("form")).toBeInTheDocument();
    expect(screen.getByTestId("input")).toBeInTheDocument();
  });
});

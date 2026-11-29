/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { SettingsModal } from "../SettingsModal";

vi.mock("@/hooks/useEscapeKey", () => ({
  useEscapeKey: vi.fn(),
}));

describe("SettingsModal", () => {
  beforeEach(() => cleanup());

  const baseProps = {
    open: true,
    onClose: vi.fn(),
    title: "Configurações",
    children: <p>Conteúdo do modal</p>,
  };

  it("não renderiza nada quando open é false", () => {
    const { container } = render(
      <SettingsModal {...baseProps} open={false}>
        <p>nada</p>
      </SettingsModal>,
    );
    expect(container.innerHTML).toBe("");
  });

  it("renderiza overlay e conteúdo quando open é true", () => {
    render(<SettingsModal {...baseProps} />);
    expect(screen.getByText("Configurações")).toBeInTheDocument();
    expect(screen.getByText("Conteúdo do modal")).toBeInTheDocument();
  });

  it("renderiza o título no header", () => {
    render(<SettingsModal {...baseProps} title="Criar skill" />);
    const heading = screen.getByText("Criar skill");
    expect(heading.tagName).toBe("H3");
  });

  it("renderiza o botão de fechar com ícone X", () => {
    render(<SettingsModal {...baseProps} />);
    expect(screen.getByTestId("icon-x")).toBeInTheDocument();
  });

  it("chama onClose ao clicar no botão X", () => {
    const onClose = vi.fn();
    render(<SettingsModal {...baseProps} onClose={onClose} />);
    const closeBtn = screen.getByTestId("icon-x").closest("button")!;
    fireEvent.click(closeBtn);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("chama onClose ao clicar no overlay", () => {
    const onClose = vi.fn();
    const { container } = render(
      <SettingsModal {...baseProps} onClose={onClose} />,
    );
    const overlay = container.firstElementChild as HTMLElement;
    fireEvent.click(overlay);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("não chama onClose ao clicar dentro do conteúdo", () => {
    const onClose = vi.fn();
    render(<SettingsModal {...baseProps} onClose={onClose} />);
    fireEvent.click(screen.getByText("Conteúdo do modal"));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("renderiza footer quando fornecido", () => {
    render(
      <SettingsModal
        {...baseProps}
        footer={<button>Salvar</button>}
      />,
    );
    expect(screen.getByText("Salvar")).toBeInTheDocument();
  });

  it("não renderiza footer quando não fornecido", () => {
    const { container } = render(<SettingsModal {...baseProps} />);
    const borders = container.querySelectorAll(".border-t");
    expect(borders.length).toBe(0);
  });

  it("aplica max-w-sm para size sm", () => {
    const { container } = render(
      <SettingsModal {...baseProps} size="sm" />,
    );
    const modal = container.querySelector(".ds-modal")!;
    expect(modal.className).toContain("max-w-sm");
  });

  it("aplica max-w-md por padrão (size md)", () => {
    const { container } = render(<SettingsModal {...baseProps} />);
    const modal = container.querySelector(".ds-modal")!;
    expect(modal.className).toContain("max-w-md");
  });

  it("aplica max-w-lg para size lg", () => {
    const { container } = render(
      <SettingsModal {...baseProps} size="lg" />,
    );
    const modal = container.querySelector(".ds-modal")!;
    expect(modal.className).toContain("max-w-lg");
  });

  it("aplica classes de animação de entrada", () => {
    const { container } = render(<SettingsModal {...baseProps} />);
    const overlay = container.firstElementChild as HTMLElement;
    expect(overlay.className).toContain("dialog-overlay-enter");
  });

  it("aplica classes de animação de saída ao fechar", () => {
    const { rerender, container } = render(
      <SettingsModal {...baseProps} open={true} />,
    );
    rerender(<SettingsModal {...baseProps} open={false} />);
    const overlay = container.firstElementChild as HTMLElement;
    expect(overlay.className).toContain("dialog-overlay-exit");
  });

  it("desmonta após animação de saída", () => {
    const { rerender, container } = render(
      <SettingsModal {...baseProps} open={true} />,
    );
    rerender(<SettingsModal {...baseProps} open={false} />);
    const overlay = container.firstElementChild as HTMLElement;
    fireEvent.animationEnd(overlay);
    expect(container.innerHTML).toBe("");
  });

  it("overlay tem z-50 e posição fixed", () => {
    const { container } = render(<SettingsModal {...baseProps} />);
    const overlay = container.firstElementChild as HTMLElement;
    expect(overlay.className).toContain("fixed");
    expect(overlay.className).toContain("z-50");
  });

  it("children são renderizados dentro da área de conteúdo", () => {
    render(
      <SettingsModal {...baseProps}>
        <input placeholder="Nome" />
      </SettingsModal>,
    );
    expect(screen.getByPlaceholderText("Nome")).toBeInTheDocument();
  });
});

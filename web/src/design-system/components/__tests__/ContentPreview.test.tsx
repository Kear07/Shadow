/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

vi.mock("../Button", () => ({
  Button: ({ children, onClick, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button onClick={onClick} {...props}>
      {children}
    </button>
  ),
}));

import { ContentPreview } from "../ContentPreview";

beforeEach(() => cleanup());

describe("ContentPreview", () => {
  const shortText = "Texto curto para teste";
  const longText = "A".repeat(500);

  it("renderiza conteúdo curto diretamente", () => {
    render(<ContentPreview content={shortText} />);
    expect(screen.getByText(shortText)).toBeInTheDocument();
  });

  it("renderiza título quando fornecido", () => {
    render(<ContentPreview content={shortText} title="Conteúdo" />);
    expect(screen.getByText("Conteúdo")).toBeInTheDocument();
  });

  it("não renderiza título quando não fornecido", () => {
    const { container } = render(<ContentPreview content={shortText} />);
    const p = container.querySelector("p");
    expect(p).toBeNull();
  });

  it("trunca conteúdo longo no maxLength padrão (400)", () => {
    render(<ContentPreview content={longText} />);
    const pre = screen.getByText((_, el) => el?.tagName === "PRE");
    // O textContent inclui "… ver mais"
    expect(pre.textContent!.length).toBeLessThan(longText.length + 20);
    expect(pre.textContent).toContain("… ver mais");
  });

  it("trunca no maxLength customizado", () => {
    render(<ContentPreview content={longText} maxLength={100} />);
    const pre = screen.getByText((_, el) => el?.tagName === "PRE");
    expect(pre.textContent).toContain("… ver mais");
  });

  it("não mostra 'ver mais' para texto curto", () => {
    render(<ContentPreview content={shortText} />);
    expect(screen.queryByText(/ver mais/)).not.toBeInTheDocument();
  });

  it("mostra botão 'ver mais' para texto longo", () => {
    render(<ContentPreview content={longText} />);
    expect(screen.getByText(/ver mais/)).toBeInTheDocument();
  });

  it("expande conteúdo ao clicar em 'ver mais'", () => {
    render(<ContentPreview content={longText} />);
    fireEvent.click(screen.getByText(/ver mais/));
    // Após expandir, o conteúdo inteiro deve estar visível
    const pre = screen.getByText((_, el) => el?.tagName === "PRE");
    expect(pre.textContent).toContain(longText);
  });

  it("mostra 'ver menos' após expandir", () => {
    render(<ContentPreview content={longText} />);
    fireEvent.click(screen.getByText(/ver mais/));
    expect(screen.getByText("ver menos")).toBeInTheDocument();
  });

  it("colapsa ao clicar em 'ver menos'", () => {
    render(<ContentPreview content={longText} />);
    fireEvent.click(screen.getByText(/ver mais/));
    fireEvent.click(screen.getByText("ver menos"));
    expect(screen.getByText(/ver mais/)).toBeInTheDocument();
  });

  it("renderiza em <pre> com font-sans", () => {
    const { container } = render(<ContentPreview content={shortText} />);
    const pre = container.querySelector("pre");
    expect(pre).toBeTruthy();
    expect(pre!.className).toContain("font-sans");
    expect(pre!.className).toContain("whitespace-pre-wrap");
  });

  it("aceita className customizado", () => {
    const { container } = render(
      <ContentPreview content={shortText} className="extra" />,
    );
    expect(container.firstElementChild!.className).toContain("extra");
  });

  it("não trunca quando conteúdo tem exatamente maxLength caracteres", () => {
    const exact = "B".repeat(400);
    render(<ContentPreview content={exact} />);
    expect(screen.queryByText(/ver mais/)).not.toBeInTheDocument();
  });

  it("trunca quando conteúdo tem maxLength + 1 caracteres", () => {
    const over = "C".repeat(401);
    render(<ContentPreview content={over} />);
    expect(screen.getByText(/ver mais/)).toBeInTheDocument();
  });
});

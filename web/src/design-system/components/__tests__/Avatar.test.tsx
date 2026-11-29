/** @vitest-environment happy-dom */
import { describe, it, expect, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { Avatar } from "../Avatar";

beforeEach(() => cleanup());

describe("Avatar", () => {
  it("renderiza com tamanho padrão 32px", () => {
    const { container } = render(<Avatar name="Ana" />);
    const el = container.firstElementChild as HTMLElement;
    expect(el.style.width).toBe("32px");
    expect(el.style.height).toBe("32px");
  });

  it("renderiza com tamanho customizado", () => {
    const { container } = render(<Avatar name="Ana" size={48} />);
    const el = container.firstElementChild as HTMLElement;
    expect(el.style.width).toBe("48px");
    expect(el.style.height).toBe("48px");
  });

  it("aplica fontSize proporcional ao tamanho (40%)", () => {
    const { container } = render(<Avatar name="Ana" size={40} />);
    const el = container.firstElementChild as HTMLElement;
    expect(el.style.fontSize).toBe("16px");
  });

  it("exibe iniciais de nome com uma palavra", () => {
    render(<Avatar name="Lucas" />);
    expect(screen.getByText("L")).toBeInTheDocument();
  });

  it("exibe iniciais de nome com duas palavras", () => {
    render(<Avatar name="Lucas Romano" />);
    expect(screen.getByText("LR")).toBeInTheDocument();
  });

  it("exibe iniciais de nome com três palavras (primeira + última)", () => {
    render(<Avatar name="Ana Maria Silva" />);
    expect(screen.getByText("AS")).toBeInTheDocument();
  });

  it("exibe '?' quando não há nome", () => {
    render(<Avatar />);
    expect(screen.getByText("?")).toBeInTheDocument();
  });

  it("exibe '?' quando nome é string vazia", () => {
    render(<Avatar name="" />);
    expect(screen.getByText("?")).toBeInTheDocument();
  });

  it("renderiza imagem quando src é fornecido", () => {
    render(<Avatar src="https://example.com/photo.jpg" name="Ana" />);
    const img = screen.getByRole("img");
    expect(img).toHaveAttribute("src", "https://example.com/photo.jpg");
    expect(img).toHaveAttribute("alt", "Ana");
  });

  it("usa 'avatar' como alt quando name não é fornecido com src", () => {
    render(<Avatar src="https://example.com/photo.jpg" />);
    expect(screen.getByRole("img")).toHaveAttribute("alt", "avatar");
  });

  it("esconde imagem no onError (fallback para iniciais)", () => {
    render(<Avatar src="https://broken.jpg" name="Ana" />);
    const img = screen.getByRole("img");
    fireEvent.error(img);
    expect((img as HTMLImageElement).style.display).toBe("none");
  });

  it("mostra iniciais com cor de fundo baseada no nome (span fallback)", () => {
    const { container } = render(<Avatar name="Ana" />);
    const span = container.querySelector("span");
    expect(span).toBeTruthy();
    expect(span!.style.backgroundColor).toContain("hsl(");
  });

  it("gera hue determinístico — mesmo nome = mesma cor", () => {
    const { container: c1 } = render(<Avatar name="João" />);
    const bg1 = c1.querySelector("span")!.style.backgroundColor;
    cleanup();
    const { container: c2 } = render(<Avatar name="João" />);
    const bg2 = c2.querySelector("span")!.style.backgroundColor;
    expect(bg1).toBe(bg2);
  });

  it("gera hues diferentes para nomes diferentes", () => {
    const { container: c1 } = render(<Avatar name="Ana" />);
    const bg1 = c1.querySelector("span")!.style.backgroundColor;
    cleanup();
    const { container: c2 } = render(<Avatar name="Zeca" />);
    const bg2 = c2.querySelector("span")!.style.backgroundColor;
    expect(bg1).not.toBe(bg2);
  });

  it("usa hue 160 quando name é undefined", () => {
    const { container } = render(<Avatar />);
    const span = container.querySelector("span");
    expect(span!.style.backgroundColor).toBe("hsl(160, 55%, 45%)");
  });

  it("exibe title com o nome", () => {
    const { container } = render(<Avatar name="Lucas" />);
    expect(container.firstElementChild).toHaveAttribute("title", "Lucas");
  });

  it("aceita className customizado", () => {
    const { container } = render(<Avatar name="A" className="custom-class" />);
    expect(container.firstElementChild!.className).toContain("custom-class");
  });

  it("não renderiza imagem quando src é null", () => {
    render(<Avatar src={null} name="Ana" />);
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(screen.getByText("A")).toBeInTheDocument();
  });

  it("aplica classes base no container", () => {
    const { container } = render(<Avatar name="A" />);
    const el = container.firstElementChild!;
    expect(el.className).toContain("rounded-full");
    expect(el.className).toContain("items-center");
    expect(el.className).toContain("justify-center");
    expect(el.className).toContain("overflow-hidden");
  });
});

/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { Textarea } from "../Textarea";

beforeEach(() => cleanup());

describe("Textarea", () => {
  it("renderiza um textarea", () => {
    render(<Textarea aria-label="Mensagem" />);
    expect(screen.getByRole("textbox")).toBeInTheDocument();
  });

  it("aceita e exibe valor", () => {
    render(<Textarea defaultValue="Hello" />);
    expect(screen.getByRole("textbox")).toHaveValue("Hello");
  });

  it("dispara onChange ao digitar", () => {
    const onChange = vi.fn();
    render(<Textarea onChange={onChange} />);
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "texto" },
    });
    expect(onChange).toHaveBeenCalledOnce();
  });

  it("aceita placeholder", () => {
    render(<Textarea placeholder="Digite aqui..." />);
    expect(screen.getByPlaceholderText("Digite aqui...")).toBeInTheDocument();
  });

  it("fica desabilitado com disabled", () => {
    render(<Textarea disabled />);
    expect(screen.getByRole("textbox")).toBeDisabled();
  });

  it("aplica classes de disabled", () => {
    render(<Textarea disabled />);
    const el = screen.getByRole("textbox");
    expect(el.className).toContain("disabled:cursor-not-allowed");
    expect(el.className).toContain("disabled:opacity-50");
  });

  it("aplica classes base de estilo", () => {
    render(<Textarea />);
    const el = screen.getByRole("textbox");
    expect(el.className).toContain("rounded-md");
    expect(el.className).toContain("border-border");
    expect(el.className).toContain("text-sm");
  });

  it("aplica resize-none e overflow-hidden quando autoResize=true", () => {
    render(<Textarea autoResize />);
    const el = screen.getByRole("textbox");
    expect(el.className).toContain("resize-none");
    expect(el.className).toContain("overflow-hidden");
  });

  it("não aplica resize-none quando autoResize=false", () => {
    render(<Textarea />);
    const el = screen.getByRole("textbox");
    expect(el.className).not.toContain("resize-none");
  });

  it("aceita className customizado", () => {
    render(<Textarea className="my-textarea" />);
    expect(screen.getByRole("textbox").className).toContain("my-textarea");
  });

  it("encaminha ref corretamente (object ref)", () => {
    const ref = { current: null as HTMLTextAreaElement | null };
    render(<Textarea ref={ref} />);
    expect(ref.current).toBeInstanceOf(HTMLTextAreaElement);
  });

  it("encaminha ref corretamente (callback ref)", () => {
    let element: HTMLTextAreaElement | null = null;
    render(<Textarea ref={(el) => { element = el; }} />);
    expect(element).toBeInstanceOf(HTMLTextAreaElement);
  });

  it("tem displayName correto", () => {
    expect(Textarea.displayName).toBe("Textarea");
  });

  it("aplica rows quando passado", () => {
    render(<Textarea rows={5} />);
    expect(screen.getByRole("textbox")).toHaveAttribute("rows", "5");
  });
});

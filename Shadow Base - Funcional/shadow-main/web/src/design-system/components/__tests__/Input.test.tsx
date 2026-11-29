/** @vitest-environment happy-dom */
import { describe, it, expect, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { Input } from "../Input";

describe("Input", () => {
  it("renderiza como input", () => {
    render(<Input placeholder="Digite aqui" />);
    expect(screen.getByPlaceholderText("Digite aqui")).toBeInTheDocument();
  });

  it("aplica variant default por padrão", () => {
    render(<Input data-testid="input" />);
    const input = screen.getByTestId("input");
    expect(input.className).toContain("h-9");
    expect(input.className).toContain("border");
    expect(input.className).toContain("border-border");
  });

  it("aplica variant ghost", () => {
    render(<Input variant="ghost" data-testid="input" />);
    const input = screen.getByTestId("input");
    expect(input.className).toContain("h-8");
    expect(input.className).toContain("hover:bg-muted/50");
  });

  it("fica desabilitado", () => {
    render(<Input disabled data-testid="input" />);
    expect(screen.getByTestId("input")).toBeDisabled();
  });

  it("aplica classes de disabled quando desabilitado", () => {
    render(<Input disabled data-testid="input" />);
    expect(screen.getByTestId("input").className).toContain("disabled:opacity-50");
    expect(screen.getByTestId("input").className).toContain("disabled:cursor-not-allowed");
  });

  it("aceita e atualiza value", () => {
    const onChange = vi.fn();
    render(<Input value="teste" onChange={onChange} data-testid="input" />);
    expect(screen.getByTestId("input")).toHaveValue("teste");
    fireEvent.change(screen.getByTestId("input"), { target: { value: "novo" } });
    expect(onChange).toHaveBeenCalledOnce();
  });

  it("aceita className customizado", () => {
    render(<Input className="minha-classe" data-testid="input" />);
    expect(screen.getByTestId("input").className).toContain("minha-classe");
  });

  it("encaminha ref corretamente", () => {
    const ref = { current: null as HTMLInputElement | null };
    render(<Input ref={ref} />);
    expect(ref.current).toBeInstanceOf(HTMLInputElement);
  });

  it("tem displayName correto", () => {
    expect(Input.displayName).toBe("Input");
  });

  it("aplica classes base", () => {
    render(<Input data-testid="input" />);
    const input = screen.getByTestId("input");
    expect(input.className).toContain("w-full");
    expect(input.className).toContain("rounded-md");
    expect(input.className).toContain("bg-transparent");
  });

  it("aceita tipo text", () => {
    render(<Input type="text" data-testid="input" />);
    expect(screen.getByTestId("input")).toHaveAttribute("type", "text");
  });

  it("aceita tipo password", () => {
    render(<Input type="password" data-testid="input" />);
    expect(screen.getByTestId("input")).toHaveAttribute("type", "password");
  });

  it("aplica placeholder styles", () => {
    render(<Input data-testid="input" />);
    expect(screen.getByTestId("input").className).toContain("placeholder:text-muted-foreground");
  });
});

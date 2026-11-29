/** @vitest-environment happy-dom */
import { describe, it, expect, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { Button } from "../Button";

describe("Button", () => {
  it("renderiza com texto", () => {
    render(<Button>Salvar</Button>);
    expect(screen.getByRole("button", { name: "Salvar" })).toBeInTheDocument();
  });

  it("aplica variant default por padrão", () => {
    render(<Button>Ok</Button>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("bg-primary");
  });

  it("aplica variant secondary", () => {
    render(<Button variant="secondary">Cancelar</Button>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("bg-secondary");
  });

  it("aplica variant destructive", () => {
    render(<Button variant="destructive">Excluir</Button>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("bg-destructive");
  });

  it("aplica variant outline", () => {
    render(<Button variant="outline">Outline</Button>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("border-border");
  });

  it("aplica variant ghost", () => {
    render(<Button variant="ghost">Ghost</Button>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("hover:bg-accent");
  });

  it("aplica size sm", () => {
    render(<Button size="sm">Pequeno</Button>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("h-8");
    expect(btn.className).toContain("px-3");
  });

  it("aplica size md por padrão", () => {
    render(<Button>Médio</Button>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("h-9");
    expect(btn.className).toContain("px-4");
  });

  it("aplica size lg", () => {
    render(<Button size="lg">Grande</Button>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("h-10");
    expect(btn.className).toContain("px-6");
  });

  it("aplica size icon", () => {
    render(<Button size="icon">I</Button>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("h-9");
    expect(btn.className).toContain("w-9");
  });

  it("fica desabilitado com disabled", () => {
    render(<Button disabled>Desabilitado</Button>);
    expect(screen.getByRole("button")).toBeDisabled();
  });

  it("aplica classes de disabled quando desabilitado", () => {
    render(<Button disabled>Disabled</Button>);
    expect(screen.getByRole("button").className).toContain("disabled:opacity-50");
  });

  it("dispara onClick ao clicar", () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Clicar</Button>);
    fireEvent.click(screen.getByRole("button"));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("não dispara onClick quando desabilitado", () => {
    const onClick = vi.fn();
    render(<Button disabled onClick={onClick}>No</Button>);
    fireEvent.click(screen.getByRole("button"));
    expect(onClick).not.toHaveBeenCalled();
  });

  it("aceita className customizado", () => {
    render(<Button className="custom-class">Custom</Button>);
    expect(screen.getByRole("button").className).toContain("custom-class");
  });

  it("encaminha ref corretamente", () => {
    const ref = { current: null as HTMLButtonElement | null };
    render(<Button ref={ref}>Ref</Button>);
    expect(ref.current).toBeInstanceOf(HTMLButtonElement);
  });

  it("tem displayName correto", () => {
    expect(Button.displayName).toBe("Button");
  });

  it("aplica classes base de estilo", () => {
    render(<Button>Base</Button>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("inline-flex");
    expect(btn.className).toContain("items-center");
    expect(btn.className).toContain("justify-center");
    expect(btn.className).toContain("rounded-md");
  });
});

/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { MenuItem } from "../MenuItem";

beforeEach(() => cleanup());

describe("MenuItem", () => {
  it("renderiza como botão com conteúdo", () => {
    render(<MenuItem>Editar</MenuItem>);
    expect(screen.getByRole("button", { name: "Editar" })).toBeInTheDocument();
  });

  it("ocupa largura total", () => {
    render(<MenuItem>Item</MenuItem>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("w-full");
  });

  it("alinha texto à esquerda", () => {
    render(<MenuItem>Item</MenuItem>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("text-left");
  });

  it("aplica estilo default por padrão", () => {
    render(<MenuItem>Item</MenuItem>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("text-muted-foreground");
    expect(btn.className).toContain("hover:text-foreground");
  });

  it("aplica estilo active quando active=true", () => {
    render(<MenuItem active>Item</MenuItem>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("bg-muted");
    expect(btn.className).toContain("text-foreground");
  });

  it("aplica estilo destructive", () => {
    render(<MenuItem variant="destructive">Excluir</MenuItem>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("text-destructive");
    expect(btn.className).toContain("hover:bg-destructive/10");
  });

  it("aplica padding compacto quando compact=true", () => {
    render(<MenuItem compact>Item</MenuItem>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("px-2");
    expect(btn.className).toContain("py-1");
    expect(btn.className).toContain("rounded-md");
  });

  it("aplica padding normal quando compact não é passado", () => {
    render(<MenuItem>Item</MenuItem>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("px-2.5");
    expect(btn.className).toContain("py-1.5");
    expect(btn.className).toContain("rounded-lg");
  });

  it("dispara onClick ao clicar", () => {
    const onClick = vi.fn();
    render(<MenuItem onClick={onClick}>Clicar</MenuItem>);
    fireEvent.click(screen.getByRole("button"));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("fica desabilitado com disabled", () => {
    render(<MenuItem disabled>Desabilitado</MenuItem>);
    expect(screen.getByRole("button")).toBeDisabled();
    expect(screen.getByRole("button").className).toContain("disabled:opacity-50");
  });

  it("aceita className customizado", () => {
    render(<MenuItem className="extra-class">Item</MenuItem>);
    expect(screen.getByRole("button").className).toContain("extra-class");
  });

  it("encaminha ref corretamente", () => {
    const ref = { current: null as HTMLButtonElement | null };
    render(<MenuItem ref={ref}>Ref</MenuItem>);
    expect(ref.current).toBeInstanceOf(HTMLButtonElement);
  });

  it("tem displayName correto", () => {
    expect(MenuItem.displayName).toBe("MenuItem");
  });

  it("renderiza children complexos (ícone + texto)", () => {
    render(
      <MenuItem>
        <span data-testid="icon">I</span>
        <span>Label</span>
      </MenuItem>
    );
    expect(screen.getByTestId("icon")).toBeInTheDocument();
    expect(screen.getByText("Label")).toBeInTheDocument();
  });
});

/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { NavIconButton } from "../NavIconButton";

beforeEach(() => cleanup());

describe("NavIconButton", () => {
  it("renderiza como botão", () => {
    render(<NavIconButton aria-label="Agentes">I</NavIconButton>);
    expect(screen.getByRole("button", { name: "Agentes" })).toBeInTheDocument();
  });

  it("tem type='button'", () => {
    render(<NavIconButton>I</NavIconButton>);
    expect(screen.getByRole("button")).toHaveAttribute("type", "button");
  });

  it("tem tamanho 36x36 (w-9 h-9)", () => {
    render(<NavIconButton>I</NavIconButton>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("w-9");
    expect(btn.className).toContain("h-9");
  });

  it("tem rounded-lg", () => {
    render(<NavIconButton>I</NavIconButton>);
    expect(screen.getByRole("button").className).toContain("rounded-lg");
  });

  it("aplica estilo inativo por padrão", () => {
    render(<NavIconButton>I</NavIconButton>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("text-muted-foreground");
    expect(btn.className).toContain("hover:bg-muted");
  });

  it("aplica estilo active + panelOpen (bg-accent + text-foreground + accent bar)", () => {
    render(<NavIconButton active panelOpen>I</NavIconButton>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("bg-accent");
    expect(btn.className).toContain("text-foreground");
    // Active accent bar (left indicator)
    const bar = btn.querySelector("span");
    expect(bar).toBeTruthy();
    expect(bar!.className).toContain("bg-primary");
  });

  it("aplica estilo active + panelOpen=false (text-foreground, sem bar)", () => {
    render(<NavIconButton active panelOpen={false}>I</NavIconButton>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("text-foreground");
    expect(btn.className).not.toContain("bg-accent");
    // No accent bar when panel is closed
    const bar = btn.querySelector("span");
    expect(bar).toBeNull();
  });

  it("panelOpen default é true", () => {
    render(<NavIconButton active>I</NavIconButton>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("bg-accent");
    // Has accent bar
    expect(btn.querySelector("span")).toBeTruthy();
  });

  it("dispara onClick ao clicar", () => {
    const onClick = vi.fn();
    render(<NavIconButton onClick={onClick}>I</NavIconButton>);
    fireEvent.click(screen.getByRole("button"));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("fica desabilitado com disabled", () => {
    render(<NavIconButton disabled>I</NavIconButton>);
    expect(screen.getByRole("button")).toBeDisabled();
    expect(screen.getByRole("button").className).toContain("disabled:opacity-50");
  });

  it("renderiza children", () => {
    render(
      <NavIconButton>
        <span data-testid="icon">I</span>
      </NavIconButton>
    );
    expect(screen.getByTestId("icon")).toBeInTheDocument();
  });

  it("aceita className customizado", () => {
    render(<NavIconButton className="extra">I</NavIconButton>);
    expect(screen.getByRole("button").className).toContain("extra");
  });

  it("encaminha ref corretamente", () => {
    const ref = { current: null as HTMLButtonElement | null };
    render(<NavIconButton ref={ref}>I</NavIconButton>);
    expect(ref.current).toBeInstanceOf(HTMLButtonElement);
  });

  it("tem displayName correto", () => {
    expect(NavIconButton.displayName).toBe("NavIconButton");
  });

  it("centraliza conteúdo", () => {
    render(<NavIconButton>I</NavIconButton>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("items-center");
    expect(btn.className).toContain("justify-center");
  });
});

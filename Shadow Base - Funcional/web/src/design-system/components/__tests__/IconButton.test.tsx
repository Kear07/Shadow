/** @vitest-environment happy-dom */
import { describe, it, expect, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { IconButton } from "../IconButton";

describe("IconButton", () => {
  it("renderiza como botão", () => {
    render(<IconButton aria-label="fechar">X</IconButton>);
    expect(screen.getByRole("button", { name: "fechar" })).toBeInTheDocument();
  });

  it("aplica size md por padrão", () => {
    render(<IconButton>X</IconButton>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("h-7");
    expect(btn.className).toContain("w-7");
  });

  it("aplica size xs", () => {
    render(<IconButton size="xs">X</IconButton>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("h-5");
    expect(btn.className).toContain("w-5");
  });

  it("aplica size sm", () => {
    render(<IconButton size="sm">X</IconButton>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("h-6");
    expect(btn.className).toContain("w-6");
  });

  it("aplica size lg", () => {
    render(<IconButton size="lg">X</IconButton>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("h-8");
    expect(btn.className).toContain("w-8");
  });

  it("aplica variant ghost por padrão", () => {
    render(<IconButton>X</IconButton>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("hover:text-foreground");
    expect(btn.className).toContain("hover:bg-muted/50");
  });

  it("aplica variant muted", () => {
    render(<IconButton variant="muted">X</IconButton>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("hover:bg-muted/30");
  });

  it("aplica variant destructive", () => {
    render(<IconButton variant="destructive">X</IconButton>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("hover:text-destructive");
    expect(btn.className).toContain("hover:bg-destructive/10");
  });

  it("fica desabilitado", () => {
    render(<IconButton disabled>X</IconButton>);
    expect(screen.getByRole("button")).toBeDisabled();
  });

  it("aplica classes de disabled quando desabilitado", () => {
    render(<IconButton disabled>X</IconButton>);
    expect(screen.getByRole("button").className).toContain("disabled:opacity-50");
  });

  it("dispara onClick ao clicar", () => {
    const onClick = vi.fn();
    render(<IconButton onClick={onClick}>X</IconButton>);
    fireEvent.click(screen.getByRole("button"));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("não dispara onClick quando desabilitado", () => {
    const onClick = vi.fn();
    render(<IconButton disabled onClick={onClick}>X</IconButton>);
    fireEvent.click(screen.getByRole("button"));
    expect(onClick).not.toHaveBeenCalled();
  });

  it("aceita className customizado", () => {
    render(<IconButton className="my-class">X</IconButton>);
    expect(screen.getByRole("button").className).toContain("my-class");
  });

  it("encaminha ref corretamente", () => {
    const ref = { current: null as HTMLButtonElement | null };
    render(<IconButton ref={ref}>X</IconButton>);
    expect(ref.current).toBeInstanceOf(HTMLButtonElement);
  });

  it("tem displayName correto", () => {
    expect(IconButton.displayName).toBe("IconButton");
  });

  it("aplica classes base de layout", () => {
    render(<IconButton>X</IconButton>);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("inline-flex");
    expect(btn.className).toContain("items-center");
    expect(btn.className).toContain("justify-center");
    expect(btn.className).toContain("shrink-0");
  });
});

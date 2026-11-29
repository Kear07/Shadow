/** @vitest-environment happy-dom */
import { describe, it, expect } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { Badge } from "../Badge";

describe("Badge", () => {
  it("renderiza com texto", () => {
    render(<Badge>Ativo</Badge>);
    expect(screen.getByText("Ativo")).toBeInTheDocument();
  });

  it("renderiza como span", () => {
    render(<Badge>Tag</Badge>);
    expect(screen.getByText("Tag").tagName).toBe("SPAN");
  });

  it("aplica variant default por padrão", () => {
    render(<Badge>Default</Badge>);
    const badge = screen.getByText("Default");
    expect(badge.className).toContain("bg-primary/10");
    expect(badge.className).toContain("text-primary");
  });

  it("aplica variant muted", () => {
    render(<Badge variant="muted">Muted</Badge>);
    const badge = screen.getByText("Muted");
    expect(badge.className).toContain("bg-muted");
    expect(badge.className).toContain("text-muted-foreground");
  });

  it("aplica variant accent", () => {
    render(<Badge variant="accent">Accent</Badge>);
    expect(screen.getByText("Accent").className).toContain("bg-primary/15");
  });

  it("aplica variant success", () => {
    render(<Badge variant="success">Sucesso</Badge>);
    const badge = screen.getByText("Sucesso");
    expect(badge.className).toContain("bg-success/10");
    expect(badge.className).toContain("text-success");
  });

  it("aplica variant warning", () => {
    render(<Badge variant="warning">Alerta</Badge>);
    const badge = screen.getByText("Alerta");
    expect(badge.className).toContain("bg-warning/10");
    expect(badge.className).toContain("text-warning");
  });

  it("aplica variant destructive", () => {
    render(<Badge variant="destructive">Erro</Badge>);
    const badge = screen.getByText("Erro");
    expect(badge.className).toContain("bg-destructive/10");
    expect(badge.className).toContain("text-destructive");
  });

  it("aplica variant info", () => {
    render(<Badge variant="info">Info</Badge>);
    expect(screen.getByText("Info").className).toContain("bg-info/10");
  });

  it("aplica variant outline", () => {
    render(<Badge variant="outline">Outline</Badge>);
    const badge = screen.getByText("Outline");
    expect(badge.className).toContain("bg-transparent");
    expect(badge.className).toContain("border-border");
  });

  it("aceita title para tooltip nativo", () => {
    render(<Badge title="Detalhes">Info</Badge>);
    expect(screen.getByText("Info")).toHaveAttribute("title", "Detalhes");
  });

  it("aceita className customizado", () => {
    render(<Badge className="extra">Custom</Badge>);
    expect(screen.getByText("Custom").className).toContain("extra");
  });

  it("aplica classes base de estilo", () => {
    render(<Badge>Base</Badge>);
    const badge = screen.getByText("Base");
    expect(badge.className).toContain("inline-flex");
    expect(badge.className).toContain("items-center");
    expect(badge.className).toContain("rounded-full");
    expect(badge.className).toContain("border");
    expect(badge.className).toContain("text-xs");
    expect(badge.className).toContain("font-medium");
  });

  it("renderiza children complexos", () => {
    render(
      <Badge>
        <span data-testid="inner">Texto</span>
      </Badge>,
    );
    expect(screen.getByTestId("inner")).toBeInTheDocument();
  });
});

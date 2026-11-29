/** @vitest-environment happy-dom */
import { describe, it, expect } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { SectionHeader } from "../SectionHeader";

describe("SectionHeader", () => {
  it("renderiza o children como texto", () => {
    render(<SectionHeader>Filtros</SectionHeader>);
    expect(screen.getByText("Filtros")).toBeInTheDocument();
  });

  it("aplica uppercase e tracking-wider", () => {
    render(<SectionHeader>Seção</SectionHeader>);
    const el = screen.getByText("Seção");
    expect(el).toHaveClass("uppercase", "tracking-wider");
  });

  describe("tamanhos", () => {
    it("aplica text-xs font-medium para size='sm' (padrão)", () => {
      render(<SectionHeader>Label</SectionHeader>);
      const el = screen.getByText("Label");
      expect(el).toHaveClass("text-xs", "font-medium");
    });

    it("aplica text-xs font-semibold para size='md'", () => {
      render(<SectionHeader size="md">Subseção</SectionHeader>);
      const el = screen.getByText("Subseção");
      expect(el).toHaveClass("text-xs", "font-semibold");
    });

    it("aplica text-xs font-medium para size='lg'", () => {
      render(<SectionHeader size="lg">Página</SectionHeader>);
      const el = screen.getByText("Página");
      expect(el).toHaveClass("text-xs", "font-medium");
    });
  });

  it("renderiza ícone quando fornecido", () => {
    const Icon = ({ className }: { className?: string }) => (
      <svg data-testid="section-icon" className={className} />
    );
    render(<SectionHeader icon={Icon}>Com Ícone</SectionHeader>);
    const icon = screen.getByTestId("section-icon");
    expect(icon).toBeInTheDocument();
    expect(icon).toHaveClass("h-3.5", "w-3.5");
  });

  it("não renderiza ícone quando não fornecido", () => {
    const { container } = render(<SectionHeader>Sem Ícone</SectionHeader>);
    expect(container.querySelector("svg")).not.toBeInTheDocument();
  });

  it("renderiza trailing quando fornecido", () => {
    render(
      <SectionHeader trailing={<span data-testid="badge">3</span>}>
        Com Trailing
      </SectionHeader>
    );
    expect(screen.getByTestId("badge")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
  });

  it("não renderiza trailing quando não fornecido", () => {
    const { container } = render(<SectionHeader>Simples</SectionHeader>);
    // Apenas 1 child direto (o span com label), sem wrapper de trailing
    const children = container.firstElementChild!.children;
    expect(children).toHaveLength(1);
  });

  it("aceita className extra", () => {
    const { container } = render(
      <SectionHeader className="px-4 py-2">Extra</SectionHeader>
    );
    expect(container.firstElementChild).toHaveClass("px-4", "py-2");
  });

  it("layout usa flex com items-center e justify-between", () => {
    const { container } = render(<SectionHeader>Layout</SectionHeader>);
    const el = container.firstElementChild!;
    expect(el).toHaveClass("flex", "items-center", "justify-between");
  });
});

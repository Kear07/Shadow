/** @vitest-environment happy-dom */
import { describe, it, expect } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { DropdownPanel } from "../DropdownPanel";

describe("DropdownPanel", () => {
  it("renderiza o children", () => {
    render(<DropdownPanel>Conteúdo</DropdownPanel>);
    expect(screen.getByText("Conteúdo")).toBeInTheDocument();
  });

  it("renderiza título quando fornecido", () => {
    render(<DropdownPanel title="Modelos">Items</DropdownPanel>);
    expect(screen.getByText("Modelos")).toBeInTheDocument();
  });

  it("renderiza subtítulo junto do título", () => {
    render(
      <DropdownPanel title="Skills" subtitle="3 ativas">
        Items
      </DropdownPanel>
    );
    expect(screen.getByText("Skills")).toBeInTheDocument();
    expect(screen.getByText("3 ativas")).toBeInTheDocument();
  });

  it("não renderiza header quando título não é fornecido", () => {
    const { container } = render(<DropdownPanel>Items</DropdownPanel>);
    expect(container.querySelector("h3")).not.toBeInTheDocument();
  });

  it("renderiza slot de search", () => {
    render(
      <DropdownPanel search={<input data-testid="search" />}>
        Items
      </DropdownPanel>
    );
    expect(screen.getByTestId("search")).toBeInTheDocument();
  });

  it("não renderiza bloco de search quando não fornecido", () => {
    const { container } = render(<DropdownPanel>Items</DropdownPanel>);
    // Search wrapper tem border-b e py-1.5 — sem search, só 1 div filho (lista)
    const borderDivs = container.querySelectorAll(".border-b");
    expect(borderDivs).toHaveLength(0);
  });

  it("renderiza footer quando fornecido", () => {
    render(<DropdownPanel footer="Dica: use /help">Items</DropdownPanel>);
    expect(screen.getByText("Dica: use /help")).toBeInTheDocument();
  });

  it("não renderiza footer quando não fornecido", () => {
    const { container } = render(<DropdownPanel>Items</DropdownPanel>);
    const borderTDivs = container.querySelectorAll(".border-t");
    expect(borderTDivs).toHaveLength(0);
  });

  describe("direção", () => {
    it("aplica bottom-full para direction='up' (padrão)", () => {
      const { container } = render(<DropdownPanel>Items</DropdownPanel>);
      expect(container.firstElementChild).toHaveClass("bottom-full");
    });

    it("aplica top-full para direction='down'", () => {
      const { container } = render(
        <DropdownPanel direction="down">Items</DropdownPanel>
      );
      expect(container.firstElementChild).toHaveClass("top-full");
    });
  });

  describe("largura", () => {
    it("aplica w-80 para width='md' (padrão)", () => {
      const { container } = render(<DropdownPanel>Items</DropdownPanel>);
      expect(container.firstElementChild).toHaveClass("w-80");
    });

    it("aplica w-72 para width='sm'", () => {
      const { container } = render(
        <DropdownPanel width="sm">Items</DropdownPanel>
      );
      expect(container.firstElementChild).toHaveClass("w-72");
    });

    it("aplica w-96 para width='lg'", () => {
      const { container } = render(
        <DropdownPanel width="lg">Items</DropdownPanel>
      );
      expect(container.firstElementChild).toHaveClass("w-96");
    });
  });

  it("aceita className extra", () => {
    const { container } = render(
      <DropdownPanel className="custom-class">Items</DropdownPanel>
    );
    expect(container.firstElementChild).toHaveClass("custom-class");
  });

  it("tem z-[100] e animação de entrada", () => {
    const { container } = render(<DropdownPanel>Items</DropdownPanel>);
    expect(container.firstElementChild).toHaveClass("z-[100]");
    expect(container.firstElementChild).toHaveClass("animate-popover-in");
  });
});

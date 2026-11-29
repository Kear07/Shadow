/** @vitest-environment happy-dom */
import { describe, it, expect, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { PopoverPanel } from "../PopoverPanel";

describe("PopoverPanel", () => {
  it("renderiza o children", () => {
    render(<PopoverPanel>Conteúdo</PopoverPanel>);
    expect(screen.getByText("Conteúdo")).toBeInTheDocument();
  });

  it("renderiza header quando fornecido", () => {
    render(
      <PopoverPanel header={<input data-testid="search" />}>
        Items
      </PopoverPanel>
    );
    expect(screen.getByTestId("search")).toBeInTheDocument();
  });

  it("não renderiza header quando não fornecido", () => {
    const { container } = render(<PopoverPanel>Items</PopoverPanel>);
    const borderBDivs = container.querySelectorAll(".border-b");
    expect(borderBDivs).toHaveLength(0);
  });

  it("renderiza footer quando fornecido", () => {
    render(
      <PopoverPanel footer={<span>Dica</span>}>Items</PopoverPanel>
    );
    expect(screen.getByText("Dica")).toBeInTheDocument();
  });

  it("não renderiza footer quando não fornecido", () => {
    const { container } = render(<PopoverPanel>Items</PopoverPanel>);
    const borderTDivs = container.querySelectorAll(".border-t");
    expect(borderTDivs).toHaveLength(0);
  });

  describe("largura", () => {
    it("aplica w-72 para width='md' (padrão)", () => {
      const { container } = render(<PopoverPanel>C</PopoverPanel>);
      expect(container.firstElementChild).toHaveClass("w-72");
    });

    it("aplica w-44 para width='xs'", () => {
      const { container } = render(
        <PopoverPanel width="xs">C</PopoverPanel>
      );
      expect(container.firstElementChild).toHaveClass("w-44");
    });

    it("aplica w-56 para width='sm'", () => {
      const { container } = render(
        <PopoverPanel width="sm">C</PopoverPanel>
      );
      expect(container.firstElementChild).toHaveClass("w-56");
    });

    it("aplica w-80 para width='lg'", () => {
      const { container } = render(
        <PopoverPanel width="lg">C</PopoverPanel>
      );
      expect(container.firstElementChild).toHaveClass("w-80");
    });

    it("aplica w-96 para width='xl'", () => {
      const { container } = render(
        <PopoverPanel width="xl">C</PopoverPanel>
      );
      expect(container.firstElementChild).toHaveClass("w-96");
    });

    it("aplica w-full para width='full'", () => {
      const { container } = render(
        <PopoverPanel width="full">C</PopoverPanel>
      );
      expect(container.firstElementChild).toHaveClass("w-full");
    });
  });

  describe("animação", () => {
    it("aplica slide-in-from-top-2 para openFrom='top' (padrão)", () => {
      const { container } = render(<PopoverPanel>C</PopoverPanel>);
      expect(container.firstElementChild).toHaveClass("slide-in-from-top-2");
    });

    it("aplica slide-in-from-bottom-2 para openFrom='bottom'", () => {
      const { container } = render(
        <PopoverPanel openFrom="bottom">C</PopoverPanel>
      );
      expect(container.firstElementChild).toHaveClass(
        "slide-in-from-bottom-2"
      );
    });

    it("aplica animate-popover-in quando animating='enter'", () => {
      const { container } = render(
        <PopoverPanel animating="enter">C</PopoverPanel>
      );
      expect(container.firstElementChild).toHaveClass("animate-popover-in");
    });

    it("aplica animate-popover-out quando animating='exit'", () => {
      const { container } = render(
        <PopoverPanel animating="exit">C</PopoverPanel>
      );
      expect(container.firstElementChild).toHaveClass("animate-popover-out");
    });
  });

  it("aplica maxHeight customizado no container scrollável", () => {
    const { container } = render(
      <PopoverPanel maxHeight="max-h-60">C</PopoverPanel>
    );
    const scrollable = container.querySelector(".overflow-y-auto");
    expect(scrollable).toHaveClass("max-h-60");
  });

  it("não aplica overflow-y-auto nem maxHeight por padrão (sem scroll desnecessário)", () => {
    const { container } = render(<PopoverPanel>C</PopoverPanel>);
    const scrollable = container.querySelector(".overflow-y-auto");
    expect(scrollable).toBeNull();
  });

  it("aplica overflow-y-auto quando maxHeight é fornecido", () => {
    const { container } = render(<PopoverPanel maxHeight="max-h-80">C</PopoverPanel>);
    const scrollable = container.querySelector(".overflow-y-auto");
    expect(scrollable).not.toBeNull();
    expect(scrollable).toHaveClass("max-h-80");
  });

  it("tem surface classes base", () => {
    const { container } = render(<PopoverPanel>C</PopoverPanel>);
    const el = container.firstElementChild!;
    expect(el).toHaveClass("bg-popover/95", "rounded-lg", "z-30");
  });

  it("aceita className extra", () => {
    const { container } = render(
      <PopoverPanel className="custom">C</PopoverPanel>
    );
    expect(container.firstElementChild).toHaveClass("custom");
  });

  it("aceita ref via forwardRef", () => {
    const ref = vi.fn();
    render(<PopoverPanel ref={ref}>C</PopoverPanel>);
    expect(ref).toHaveBeenCalled();
  });
});

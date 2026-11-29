/** @vitest-environment happy-dom */
import { describe, it, expect, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { DropdownRow } from "../DropdownRow";

describe("DropdownRow", () => {
  it("renderiza o label", () => {
    render(<DropdownRow label="GPT-4o" />);
    expect(screen.getByText("GPT-4o")).toBeInTheDocument();
  });

  it("renderiza descrição quando fornecida", () => {
    render(<DropdownRow label="GPT-4o" description="Modelo rápido" />);
    expect(screen.getByText("Modelo rápido")).toBeInTheDocument();
  });

  it("não renderiza descrição quando não fornecida", () => {
    const { container } = render(<DropdownRow label="GPT-4o" />);
    expect(container.querySelector("p")).not.toBeInTheDocument();
  });

  it("renderiza ícone quando fornecido", () => {
    render(
      <DropdownRow
        label="Item"
        icon={<svg data-testid="icon-svg" />}
      />
    );
    expect(screen.getByTestId("icon-svg")).toBeInTheDocument();
  });

  it("renderiza trailing quando fornecido", () => {
    render(
      <DropdownRow label="Item" trailing={<span data-testid="badge">ON</span>} />
    );
    expect(screen.getByTestId("badge")).toBeInTheDocument();
  });

  describe("wrapper dinâmico", () => {
    it("renderiza como button quando onClick é fornecido", () => {
      const onClick = vi.fn();
      render(<DropdownRow label="Clicável" onClick={onClick} />);
      const el = screen.getByRole("button");
      expect(el.tagName).toBe("BUTTON");
    });

    it("renderiza como button quando onMouseDown é fornecido", () => {
      const onMouseDown = vi.fn();
      render(<DropdownRow label="Clicável" onMouseDown={onMouseDown} />);
      const el = screen.getByText("Clicável").closest("button");
      expect(el).toBeInTheDocument();
    });

    it("renderiza como div quando sem handlers de clique", () => {
      render(<DropdownRow label="Estático" />);
      const el = screen.getByText("Estático").closest("div");
      expect(el).toBeInTheDocument();
      expect(el?.tagName).toBe("DIV");
    });
  });

  describe("callbacks", () => {
    it("chama onClick ao clicar", () => {
      const onClick = vi.fn();
      render(<DropdownRow label="Item" onClick={onClick} />);
      fireEvent.click(screen.getByRole("button"));
      expect(onClick).toHaveBeenCalledTimes(1);
    });

    it("chama onMouseDown ao pressionar", () => {
      const onMouseDown = vi.fn();
      render(<DropdownRow label="Item" onMouseDown={onMouseDown} />);
      fireEvent.mouseDown(screen.getByText("Item").closest("button")!);
      expect(onMouseDown).toHaveBeenCalledTimes(1);
    });

    it("chama onMouseEnter ao passar o mouse", () => {
      const onMouseEnter = vi.fn();
      render(
        <DropdownRow label="Item" onClick={() => {}} onMouseEnter={onMouseEnter} />
      );
      fireEvent.mouseEnter(screen.getByRole("button"));
      expect(onMouseEnter).toHaveBeenCalledTimes(1);
    });

    it("stopPropagation no clique do trailing", () => {
      const onClick = vi.fn();
      render(
        <DropdownRow
          label="Item"
          onClick={onClick}
          trailing={<button data-testid="inner-btn">X</button>}
        />
      );
      fireEvent.click(screen.getByTestId("inner-btn"));
      // O clique no trailing não deve propagar pro onClick da row
      expect(onClick).not.toHaveBeenCalled();
    });
  });

  describe("estados visuais", () => {
    it("aplica bg-primary/10 quando selected", () => {
      const { container } = render(<DropdownRow label="Sel" selected />);
      const el = container.firstElementChild!;
      expect(el.className).toContain("bg-primary/10");
    });

    it("aplica bg-primary/5 quando active (e não selected)", () => {
      const { container } = render(<DropdownRow label="Act" active />);
      const el = container.firstElementChild!;
      expect(el.className).toContain("bg-primary/5");
    });

    it("selected tem prioridade sobre active para classe de background", () => {
      const { container } = render(<DropdownRow label="Both" active selected />);
      const el = container.firstElementChild!;
      expect(el.className).toContain("bg-primary/10");
    });
  });

  describe("ARIA e data attributes", () => {
    it("repassa role, aria-selected e data-selected", () => {
      render(
        <DropdownRow
          label="Item"
          onClick={() => {}}
          role="option"
          aria-selected={true}
          data-selected={true}
        />
      );
      const el = screen.getByRole("option");
      expect(el).toHaveAttribute("aria-selected", "true");
      expect(el).toHaveAttribute("data-selected", "true");
    });

    it("repassa title", () => {
      render(<DropdownRow label="Longo" title="Título completo do item" />);
      expect(screen.getByTitle("Título completo do item")).toBeInTheDocument();
    });
  });

  it("aceita className extra", () => {
    const { container } = render(<DropdownRow label="Item" className="my-custom" />);
    const el = container.firstElementChild!;
    expect(el).toHaveClass("my-custom");
  });
});

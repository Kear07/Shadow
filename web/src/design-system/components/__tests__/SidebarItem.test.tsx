/** @vitest-environment happy-dom */
import { describe, it, expect, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { SidebarItem } from "../SidebarItem";

describe("SidebarItem", () => {
  it("renderiza o label", () => {
    render(<SidebarItem label="Sessão 1" />);
    expect(screen.getByText("Sessão 1")).toBeInTheDocument();
  });

  it("renderiza sublabel quando fornecido", () => {
    render(<SidebarItem label="Sessão 1" sublabel="Há 5 min" />);
    expect(screen.getByText("Há 5 min")).toBeInTheDocument();
  });

  it("não renderiza sublabel quando não fornecido", () => {
    const { container } = render(<SidebarItem label="Sessão 1" />);
    const sublabels = container.querySelectorAll(".text-xs");
    expect(sublabels).toHaveLength(0);
  });

  it("renderiza ícone quando fornecido", () => {
    render(
      <SidebarItem label="Item" icon={<svg data-testid="icon" />} />
    );
    expect(screen.getByTestId("icon")).toBeInTheDocument();
  });

  it("renderiza trailing quando fornecido", () => {
    render(
      <SidebarItem label="Item" trailing={<span data-testid="badge">3</span>} />
    );
    expect(screen.getByTestId("badge")).toBeInTheDocument();
  });

  describe("callbacks", () => {
    it("chama onClick ao clicar", () => {
      const onClick = vi.fn();
      render(<SidebarItem label="Item" onClick={onClick} />);
      fireEvent.click(screen.getByRole("button"));
      expect(onClick).toHaveBeenCalledTimes(1);
    });

    it("chama onDoubleClick ao duplo clique", () => {
      const onDoubleClick = vi.fn();
      render(<SidebarItem label="Item" onDoubleClick={onDoubleClick} />);
      fireEvent.doubleClick(screen.getByRole("button"));
      expect(onDoubleClick).toHaveBeenCalledTimes(1);
    });

    it("chama onContextMenu no clique direito", () => {
      const onContextMenu = vi.fn();
      render(<SidebarItem label="Item" onContextMenu={onContextMenu} />);
      fireEvent.contextMenu(screen.getByRole("button"));
      expect(onContextMenu).toHaveBeenCalledTimes(1);
    });

    it("chama onMouseEnter e onMouseLeave", () => {
      const onMouseEnter = vi.fn();
      const onMouseLeave = vi.fn();
      render(
        <SidebarItem
          label="Item"
          onMouseEnter={onMouseEnter}
          onMouseLeave={onMouseLeave}
        />
      );
      const el = screen.getByRole("button");
      fireEvent.mouseEnter(el);
      fireEvent.mouseLeave(el);
      expect(onMouseEnter).toHaveBeenCalledTimes(1);
      expect(onMouseLeave).toHaveBeenCalledTimes(1);
    });
  });

  describe("acessibilidade via teclado", () => {
    it("chama onClick ao pressionar Enter", () => {
      const onClick = vi.fn();
      render(<SidebarItem label="Item" onClick={onClick} />);
      fireEvent.keyDown(screen.getByRole("button"), { key: "Enter" });
      expect(onClick).toHaveBeenCalledTimes(1);
    });

    it("chama onClick ao pressionar Espaço", () => {
      const onClick = vi.fn();
      render(<SidebarItem label="Item" onClick={onClick} />);
      fireEvent.keyDown(screen.getByRole("button"), { key: " " });
      expect(onClick).toHaveBeenCalledTimes(1);
    });

    it("não chama onClick ao pressionar outra tecla", () => {
      const onClick = vi.fn();
      render(<SidebarItem label="Item" onClick={onClick} />);
      fireEvent.keyDown(screen.getByRole("button"), { key: "Tab" });
      expect(onClick).not.toHaveBeenCalled();
    });
  });

  describe("estado ativo", () => {
    it("aplica bg-primary/10 quando active=true", () => {
      render(<SidebarItem label="Item" active />);
      expect(screen.getByRole("button")).toHaveClass("bg-primary/10");
    });

    it("tem aria-selected=true quando active=true", () => {
      render(<SidebarItem label="Item" active />);
      expect(screen.getByRole("button")).toHaveAttribute(
        "aria-selected",
        "true"
      );
    });

    it("tem aria-selected=false quando active=false", () => {
      render(<SidebarItem label="Item" />);
      expect(screen.getByRole("button")).toHaveAttribute(
        "aria-selected",
        "false"
      );
    });
  });

  describe("estado disabled", () => {
    it("aplica opacity-50 e pointer-events-none quando disabled", () => {
      render(<SidebarItem label="Item" disabled />);
      const el = screen.getByRole("button");
      expect(el).toHaveClass("opacity-50");
      expect(el).toHaveClass("pointer-events-none");
    });

    it("tem tabIndex -1 quando disabled", () => {
      render(<SidebarItem label="Item" disabled />);
      expect(screen.getByRole("button")).toHaveAttribute("tabindex", "-1");
    });

    it("tem tabIndex 0 quando não disabled", () => {
      render(<SidebarItem label="Item" />);
      expect(screen.getByRole("button")).toHaveAttribute("tabindex", "0");
    });

    it("não chama onClick quando disabled", () => {
      const onClick = vi.fn();
      render(<SidebarItem label="Item" disabled onClick={onClick} />);
      fireEvent.click(screen.getByRole("button"));
      expect(onClick).not.toHaveBeenCalled();
    });

    it("não chama onClick via teclado quando disabled", () => {
      const onClick = vi.fn();
      render(<SidebarItem label="Item" disabled onClick={onClick} />);
      fireEvent.keyDown(screen.getByRole("button"), { key: "Enter" });
      expect(onClick).not.toHaveBeenCalled();
    });
  });

  describe("tamanho", () => {
    it("aplica padding default (px-2 py-1.5 gap-2.5)", () => {
      render(<SidebarItem label="Item" />);
      const el = screen.getByRole("button");
      expect(el).toHaveClass("px-2", "py-1.5", "gap-2.5");
    });

    it("aplica padding compact (px-2 py-1 gap-2)", () => {
      render(<SidebarItem label="Item" size="compact" />);
      const el = screen.getByRole("button");
      expect(el).toHaveClass("px-2", "py-1", "gap-2");
    });
  });

  it("aceita role override", () => {
    render(<SidebarItem label="Item" role="option" />);
    expect(screen.getByRole("option")).toBeInTheDocument();
  });

  it("aceita aria-label", () => {
    render(<SidebarItem label="Item" aria-label="Sessão principal" />);
    expect(screen.getByLabelText("Sessão principal")).toBeInTheDocument();
  });

  it("aceita data-testid", () => {
    render(<SidebarItem label="Item" data-testid="sidebar-item-1" />);
    expect(screen.getByTestId("sidebar-item-1")).toBeInTheDocument();
  });

  it("aceita className extra", () => {
    render(<SidebarItem label="Item" className="custom" />);
    expect(screen.getByRole("button")).toHaveClass("custom");
  });
});

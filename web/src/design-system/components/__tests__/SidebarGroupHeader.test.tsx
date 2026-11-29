/** @vitest-environment happy-dom */
import { describe, it, expect, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { SidebarGroupHeader } from "../SidebarGroupHeader";

describe("SidebarGroupHeader", () => {
  it("renderiza o label em uppercase", () => {
    render(<SidebarGroupHeader label="Em andamento" />);
    const el = screen.getByText("Em andamento");
    expect(el).toBeInTheDocument();
    expect(el).toHaveClass("uppercase");
  });

  it("renderiza como button", () => {
    render(<SidebarGroupHeader label="Grupo" />);
    expect(screen.getByRole("button")).toBeInTheDocument();
  });

  it("renderiza o ícone chevron", () => {
    render(<SidebarGroupHeader label="Grupo" />);
    expect(screen.getByTestId("icon-chevron-down")).toBeInTheDocument();
  });

  it("renderiza count quando fornecido", () => {
    render(<SidebarGroupHeader label="Ativos" count={5} />);
    expect(screen.getByText("5")).toBeInTheDocument();
  });

  it("renderiza count 0", () => {
    render(<SidebarGroupHeader label="Vazios" count={0} />);
    expect(screen.getByText("0")).toBeInTheDocument();
  });

  it("não renderiza count quando não fornecido", () => {
    const { container } = render(<SidebarGroupHeader label="Grupo" />);
    // Apenas chevron + label, sem count span
    const spans = container.querySelectorAll("span");
    // 1 span para label
    expect(spans).toHaveLength(1);
  });

  it("renderiza ícone personalizado quando fornecido", () => {
    render(
      <SidebarGroupHeader
        label="Grupo"
        icon={<svg data-testid="custom-icon" />}
      />
    );
    expect(screen.getByTestId("custom-icon")).toBeInTheDocument();
  });

  describe("estado collapsed", () => {
    it("aplica -rotate-90 no chevron quando collapsed=true", () => {
      render(<SidebarGroupHeader label="Grupo" collapsed />);
      expect(screen.getByTestId("icon-chevron-down")).toHaveClass("-rotate-90");
    });

    it("não aplica -rotate-90 quando collapsed=false (padrão)", () => {
      render(<SidebarGroupHeader label="Grupo" />);
      expect(screen.getByTestId("icon-chevron-down")).not.toHaveClass("-rotate-90");
    });
  });

  describe("callbacks", () => {
    it("chama onClick ao clicar", () => {
      const onClick = vi.fn();
      render(<SidebarGroupHeader label="Grupo" onClick={onClick} />);
      fireEvent.click(screen.getByRole("button"));
      expect(onClick).toHaveBeenCalledTimes(1);
    });
  });

  it("aceita className extra", () => {
    render(<SidebarGroupHeader label="Grupo" className="px-1 py-1" />);
    expect(screen.getByRole("button")).toHaveClass("px-1", "py-1");
  });

  it("tem type=button", () => {
    render(<SidebarGroupHeader label="Grupo" />);
    expect(screen.getByRole("button")).toHaveAttribute("type", "button");
  });
});

/** @vitest-environment happy-dom */
import { describe, it, expect } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { SidebarFooter } from "../SidebarFooter";

describe("SidebarFooter", () => {
  it("renderiza o children", () => {
    render(<SidebarFooter>Rodapé</SidebarFooter>);
    expect(screen.getByText("Rodapé")).toBeInTheDocument();
  });

  it("renderiza elementos complexos como children", () => {
    render(
      <SidebarFooter>
        <button data-testid="footer-btn">Ação</button>
        <span>Info</span>
      </SidebarFooter>
    );
    expect(screen.getByTestId("footer-btn")).toBeInTheDocument();
    expect(screen.getByText("Info")).toBeInTheDocument();
  });

  it("aplica classes base de estilo", () => {
    const { container } = render(<SidebarFooter>Conteúdo</SidebarFooter>);
    const el = container.firstElementChild!;
    expect(el).toHaveClass("px-3", "py-1.5", "border-t", "border-border");
    expect(el).toHaveClass("text-xs", "text-muted-foreground", "shrink-0");
  });

  it("aceita className extra", () => {
    const { container } = render(
      <SidebarFooter className="bg-red-500">Conteúdo</SidebarFooter>
    );
    expect(container.firstElementChild).toHaveClass("bg-red-500");
  });

  it("aceita data-testid", () => {
    render(
      <SidebarFooter data-testid="sidebar-footer">Conteúdo</SidebarFooter>
    );
    expect(screen.getByTestId("sidebar-footer")).toBeInTheDocument();
  });
});

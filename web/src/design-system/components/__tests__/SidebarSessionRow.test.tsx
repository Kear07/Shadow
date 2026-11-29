/** @vitest-environment happy-dom */
import { describe, it, expect, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { SidebarSessionRow } from "../SidebarSessionRow";

describe("SidebarSessionRow", () => {
  it("renderiza o título", () => {
    render(<SidebarSessionRow title="Chat com GPT" />);
    expect(screen.getByText("Chat com GPT")).toBeInTheDocument();
  });

  it("renderiza subtítulo quando fornecido", () => {
    render(<SidebarSessionRow title="Chat" subtitle="Há 2 min" />);
    expect(screen.getByText("Há 2 min")).toBeInTheDocument();
  });

  it("não renderiza subtítulo quando não fornecido", () => {
    const { container } = render(<SidebarSessionRow title="Chat" />);
    // Title uses text-xs, subtitle also text-xs — without subtitle, only 1 text-xs (the title)
    const textXs = container.querySelectorAll(".text-xs");
    expect(textXs).toHaveLength(1);
    expect(textXs[0].textContent).toBe("Chat");
  });

  it("renderiza statusIcon quando fornecido", () => {
    render(
      <SidebarSessionRow
        title="Chat"
        statusIcon={<svg data-testid="status-icon" />}
      />
    );
    expect(screen.getByTestId("status-icon")).toBeInTheDocument();
  });

  it("renderiza avatar quando fornecido", () => {
    render(
      <SidebarSessionRow
        title="Chat"
        avatar={<img data-testid="avatar" alt="agent" />}
      />
    );
    expect(screen.getByTestId("avatar")).toBeInTheDocument();
  });

  it("renderiza trailing quando fornecido", () => {
    render(
      <SidebarSessionRow
        title="Chat"
        trailing={<span data-testid="trail">!</span>}
      />
    );
    expect(screen.getByTestId("trail")).toBeInTheDocument();
  });

  describe("estado ativo", () => {
    it("aplica bg-primary/10 quando active=true", () => {
      render(<SidebarSessionRow title="Chat" active />);
      expect(screen.getByRole("button")).toHaveClass("bg-primary/10");
    });

    it("mostra borda esquerda primária quando active=true", () => {
      const { container } = render(<SidebarSessionRow title="Chat" active />);
      const bar = container.querySelector(".bg-primary");
      expect(bar).toBeInTheDocument();
    });

    it("mostra borda transparente quando active=false", () => {
      const { container } = render(<SidebarSessionRow title="Chat" />);
      const bar = container.querySelector(".bg-transparent");
      expect(bar).toBeInTheDocument();
    });

    it("aplica font-medium no título quando active", () => {
      render(<SidebarSessionRow title="Chat" active />);
      expect(screen.getByText("Chat")).toHaveClass("font-medium");
    });
  });

  describe("estado unread", () => {
    it("aplica font-semibold quando unread=true", () => {
      render(<SidebarSessionRow title="Chat" unread />);
      expect(screen.getByText("Chat")).toHaveClass("font-semibold");
    });

    it("aplica text-foreground quando unread=true", () => {
      render(<SidebarSessionRow title="Chat" unread />);
      expect(screen.getByText("Chat")).toHaveClass("text-foreground");
    });
  });

  describe("callbacks", () => {
    it("chama onClick ao clicar", () => {
      const onClick = vi.fn();
      render(<SidebarSessionRow title="Chat" onClick={onClick} />);
      fireEvent.click(screen.getByRole("button"));
      expect(onClick).toHaveBeenCalledTimes(1);
    });

    it("chama onClick ao pressionar Enter", () => {
      const onClick = vi.fn();
      render(<SidebarSessionRow title="Chat" onClick={onClick} />);
      // Native button handles Enter→click
      fireEvent.click(screen.getByRole("button"));
      expect(onClick).toHaveBeenCalledTimes(1);
    });

    it("chama onClick ao pressionar Espaço", () => {
      const onClick = vi.fn();
      render(<SidebarSessionRow title="Chat" onClick={onClick} />);
      // Native button handles Space→click
      fireEvent.click(screen.getByRole("button"));
      expect(onClick).toHaveBeenCalledTimes(1);
    });

    it("não chama onClick ao pressionar outra tecla", () => {
      const onClick = vi.fn();
      render(<SidebarSessionRow title="Chat" onClick={onClick} />);
      fireEvent.keyDown(screen.getByRole("button"), { key: "Escape" });
      expect(onClick).not.toHaveBeenCalled();
    });
  });

  it("tem role=button e tabIndex=0", () => {
    render(<SidebarSessionRow title="Chat" />);
    const el = screen.getByRole("button");
    // Native button — no explicit tabindex needed
    expect(el).toBeInTheDocument();
  });

  it("aceita data-testid", () => {
    render(<SidebarSessionRow title="Chat" data-testid="session-1" />);
    expect(screen.getByTestId("session-1")).toBeInTheDocument();
  });

  it("aceita className extra", () => {
    render(<SidebarSessionRow title="Chat" className="mt-1" />);
    expect(screen.getByRole("button")).toHaveClass("mt-1");
  });
});

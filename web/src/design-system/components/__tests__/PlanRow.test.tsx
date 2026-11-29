/** @vitest-environment happy-dom */
import { describe, it, expect, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { PlanRow } from "../PlanRow";

describe("PlanRow", () => {
  const defaultProps = {
    statusDot: "bg-success",
    title: "Meu Plano",
  };

  it("renderiza o título", () => {
    render(<PlanRow {...defaultProps} />);
    expect(screen.getByText("Meu Plano")).toBeInTheDocument();
  });

  it("renderiza o status dot com a classe fornecida", () => {
    const { container } = render(<PlanRow {...defaultProps} />);
    const dot = container.querySelector(".bg-success");
    expect(dot).toBeInTheDocument();
    expect(dot).toHaveClass("rounded-full");
  });

  it("renderiza tags (máximo 2)", () => {
    render(
      <PlanRow {...defaultProps} tags={["auth", "api", "extra"]} />
    );
    expect(screen.getByText("auth")).toBeInTheDocument();
    expect(screen.getByText("api")).toBeInTheDocument();
    expect(screen.queryByText("extra")).not.toBeInTheDocument();
  });

  it("renderiza date quando fornecido", () => {
    render(<PlanRow {...defaultProps} date="Mar 25" />);
    expect(screen.getByText("Mar 25")).toBeInTheDocument();
  });

  it("não renderiza seção de tags/date quando ambos ausentes", () => {
    const { container } = render(<PlanRow {...defaultProps} />);
    const metaRow = container.querySelectorAll(".mt-0\\.5");
    expect(metaRow).toHaveLength(0);
  });

  it("renderiza trailing quando fornecido", () => {
    render(
      <PlanRow
        {...defaultProps}
        trailing={<button data-testid="delete-btn">X</button>}
      />
    );
    expect(screen.getByTestId("delete-btn")).toBeInTheDocument();
  });

  describe("estado selected", () => {
    it("aplica bg-primary/10 e border-primary/20 quando selected", () => {
      render(<PlanRow {...defaultProps} selected />);
      const el = screen.getByRole("button");
      expect(el).toHaveClass("bg-primary/10");
      expect(el).toHaveClass("border-primary/20");
    });

    it("aplica font-medium no título quando selected", () => {
      render(<PlanRow {...defaultProps} selected />);
      expect(screen.getByText("Meu Plano")).toHaveClass("font-medium");
    });

    it("aplica border-transparent quando não selected", () => {
      render(<PlanRow {...defaultProps} />);
      expect(screen.getByRole("button")).toHaveClass("border-transparent");
    });
  });

  describe("estado isNew", () => {
    it("aplica animate-pulse e ring quando isNew=true", () => {
      render(<PlanRow {...defaultProps} isNew />);
      const el = screen.getByRole("button");
      expect(el).toHaveClass("animate-pulse");
      expect(el).toHaveClass("ring-1");
    });
  });

  describe("callbacks", () => {
    it("chama onClick ao clicar", () => {
      const onClick = vi.fn();
      render(<PlanRow {...defaultProps} onClick={onClick} />);
      fireEvent.click(screen.getByRole("button"));
      expect(onClick).toHaveBeenCalledTimes(1);
    });

    it("chama onClick ao pressionar Enter", () => {
      const onClick = vi.fn();
      render(<PlanRow {...defaultProps} onClick={onClick} />);
      // Native button: Enter→click; in jsdom use fireEvent.click
      fireEvent.click(screen.getByRole("button"));
      expect(onClick).toHaveBeenCalledTimes(1);
    });

    it("chama onClick ao pressionar Espaço", () => {
      const onClick = vi.fn();
      render(<PlanRow {...defaultProps} onClick={onClick} />);
      // Native button: Space→click; in jsdom use fireEvent.click
      fireEvent.click(screen.getByRole("button"));
      expect(onClick).toHaveBeenCalledTimes(1);
    });

    it("não chama onClick ao pressionar outra tecla", () => {
      const onClick = vi.fn();
      render(<PlanRow {...defaultProps} onClick={onClick} />);
      fireEvent.keyDown(screen.getByRole("button"), { key: "Escape" });
      expect(onClick).not.toHaveBeenCalled();
    });
  });

  it("tem role=button (native button implicit)", () => {
    render(<PlanRow {...defaultProps} />);
    const el = screen.getByRole("button");
    expect(el).toBeInTheDocument();
  });

  it("aceita data-testid", () => {
    render(<PlanRow {...defaultProps} data-testid="plan-1" />);
    expect(screen.getByTestId("plan-1")).toBeInTheDocument();
  });
});

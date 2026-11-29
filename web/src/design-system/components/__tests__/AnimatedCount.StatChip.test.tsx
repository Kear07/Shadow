/** @vitest-environment happy-dom */
import { describe, it, expect } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { AnimatedCount } from "../AnimatedCount";
import { StatChip } from "../StatChip";

describe("AnimatedCount", () => {
  it("renderiza o valor numérico", () => {
    render(<AnimatedCount value={42} />);
    expect(screen.getByText("42")).toBeInTheDocument();
  });

  it("aplica classe de animação", () => {
    const { container } = render(<AnimatedCount value={5} />);
    expect(container.firstChild).toHaveClass("animate-count-up");
  });

  it("aplica className customizado", () => {
    const { container } = render(<AnimatedCount value={1} className="custom" />);
    expect(container.firstChild).toHaveClass("custom");
  });

  it("re-renderiza com novo valor", () => {
    const { rerender } = render(<AnimatedCount value={1} />);
    expect(screen.getByText("1")).toBeInTheDocument();
    rerender(<AnimatedCount value={2} />);
    expect(screen.getByText("2")).toBeInTheDocument();
  });
});

describe("StatChip", () => {
  it("renderiza ícone, valor e label", () => {
    render(<StatChip icon={<span data-testid="icon">I</span>} value={12} label="Instalados" />);
    expect(screen.getByTestId("icon")).toBeInTheDocument();
    expect(screen.getByText("12")).toBeInTheDocument();
    expect(screen.getByText("Instalados")).toBeInTheDocument();
  });

  it("aplica estilo accent quando prop accent=true", () => {
    const { container } = render(
      <StatChip icon={<span>I</span>} value={3} label="Updates" accent />,
    );
    const chip = container.firstChild as HTMLElement;
    expect(chip.className).toContain("border-primary/20");
    expect(chip.className).toContain("bg-primary/5");
  });

  it("aplica estilo padrão quando sem accent", () => {
    const { container } = render(
      <StatChip icon={<span>I</span>} value={5} label="Total" />,
    );
    const chip = container.firstChild as HTMLElement;
    expect(chip.className).toContain("border-border");
    expect(chip.className).toContain("bg-card");
  });

  it("aplica className customizado", () => {
    const { container } = render(
      <StatChip icon={<span>I</span>} value={0} label="L" className="extra" />,
    );
    expect(container.firstChild).toHaveClass("extra");
  });

  it("renderiza valor com tabular-nums", () => {
    const { container } = render(
      <StatChip icon={<span>I</span>} value={99} label="L" />,
    );
    const valueSpan = container.querySelector(".tabular-nums");
    expect(valueSpan).not.toBeNull();
    expect(valueSpan!.textContent).toBe("99");
  });
});

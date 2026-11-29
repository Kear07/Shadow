/** @vitest-environment happy-dom */
import { describe, it, expect, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { Carousel } from "../Carousel";

describe("Carousel", () => {
  it("renderiza título e contagem", () => {
    render(
      <Carousel title="Novidades" icon={<span data-testid="icon">★</span>} count={5}>
        <div>Card 1</div>
      </Carousel>,
    );
    expect(screen.getByText(/Novidades/)).toBeInTheDocument();
    expect(screen.getByText("5")).toBeInTheDocument();
  });

  it("renderiza ícone", () => {
    render(
      <Carousel title="T" icon={<span data-testid="c-icon">★</span>} count={1}>
        <div>C</div>
      </Carousel>,
    );
    expect(screen.getByTestId("c-icon")).toBeInTheDocument();
  });

  it("renderiza children", () => {
    render(
      <Carousel title="T" icon={<span>★</span>} count={2}>
        <div>Card A</div>
        <div>Card B</div>
      </Carousel>,
    );
    expect(screen.getByText("Card A")).toBeInTheDocument();
    expect(screen.getByText("Card B")).toBeInTheDocument();
  });

  it("renderiza setas de navegação", () => {
    const { container } = render(
      <Carousel title="T" icon={<span>★</span>} count={1}>
        <div>C</div>
      </Carousel>,
    );
    expect(container.querySelector('[aria-label="Anterior"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Próximo"]')).not.toBeNull();
  });

  it("setas desabilitadas inicialmente (sem overflow)", () => {
    const { container } = render(
      <Carousel title="T" icon={<span>★</span>} count={1}>
        <div>C</div>
      </Carousel>,
    );
    const prev = container.querySelector('[aria-label="Anterior"]') as HTMLButtonElement;
    const next = container.querySelector('[aria-label="Próximo"]') as HTMLButtonElement;
    // In happy-dom, scrollWidth === clientWidth, so both disabled
    expect(prev.disabled).toBe(true);
    expect(next.disabled).toBe(true);
  });

  it("clique nas setas não causa erro", () => {
    const { container } = render(
      <Carousel title="T" icon={<span>★</span>} count={1}>
        <div>C</div>
      </Carousel>,
    );
    const prev = container.querySelector('[aria-label="Anterior"]') as HTMLElement;
    const next = container.querySelector('[aria-label="Próximo"]') as HTMLElement;
    fireEvent.click(prev);
    fireEvent.click(next);
    // No error = code path exercised
    expect(true).toBe(true);
  });

  it("aplica className customizado", () => {
    const { container } = render(
      <Carousel title="T" icon={<span>★</span>} count={1} className="extra">
        <div>C</div>
      </Carousel>,
    );
    expect(container.firstChild).toHaveClass("extra");
  });

  it("scroll strip tem scrollbar-none", () => {
    const { container } = render(
      <Carousel title="T" icon={<span>★</span>} count={1}>
        <div>C</div>
      </Carousel>,
    );
    const strip = container.querySelector(".scrollbar-none");
    expect(strip).not.toBeNull();
  });
});

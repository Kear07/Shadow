/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { Slider } from "../Slider";

beforeEach(() => cleanup());

describe("Slider", () => {
  it("renderiza um input range", () => {
    render(<Slider value={50} onChange={vi.fn()} />);
    expect(screen.getByRole("slider")).toBeInTheDocument();
  });

  it("aplica valor correto", () => {
    render(<Slider value={75} onChange={vi.fn()} />);
    expect(screen.getByRole("slider")).toHaveValue("75");
  });

  it("usa min=0, max=100, step=1 por padrão", () => {
    render(<Slider value={50} onChange={vi.fn()} />);
    const input = screen.getByRole("slider");
    expect(input).toHaveAttribute("min", "0");
    expect(input).toHaveAttribute("max", "100");
    expect(input).toHaveAttribute("step", "1");
  });

  it("aceita min, max, step customizados", () => {
    render(<Slider value={5} onChange={vi.fn()} min={1} max={10} step={0.5} />);
    const input = screen.getByRole("slider");
    expect(input).toHaveAttribute("min", "1");
    expect(input).toHaveAttribute("max", "10");
    expect(input).toHaveAttribute("step", "0.5");
  });

  it("dispara onChange com valor numérico ao mover", () => {
    const onChange = vi.fn();
    render(<Slider value={50} onChange={onChange} />);
    fireEvent.change(screen.getByRole("slider"), {
      target: { value: "80" },
    });
    expect(onChange).toHaveBeenCalledWith(80);
  });

  it("renderiza label quando fornecido", () => {
    render(<Slider value={50} onChange={vi.fn()} label="Volume" />);
    expect(screen.getByText("Volume")).toBeInTheDocument();
  });

  it("renderiza hint quando fornecido", () => {
    render(<Slider value={50} onChange={vi.fn()} hint="Ajuste fino" />);
    expect(screen.getByText("Ajuste fino")).toBeInTheDocument();
  });

  it("mostra valor quando showValue=true", () => {
    render(<Slider value={42} onChange={vi.fn()} showValue />);
    expect(screen.getByText("42")).toBeInTheDocument();
  });

  it("mostra valor com sufixo quando valueSuffix é passado", () => {
    render(
      <Slider value={75} onChange={vi.fn()} showValue valueSuffix="%" />
    );
    expect(screen.getByText("75%")).toBeInTheDocument();
  });

  it("não mostra valor quando showValue=false", () => {
    render(<Slider value={42} onChange={vi.fn()} />);
    expect(screen.queryByText("42")).not.toBeInTheDocument();
  });

  it("renderiza leftAdornment", () => {
    render(
      <Slider
        value={50}
        onChange={vi.fn()}
        leftAdornment={<span data-testid="left">L</span>}
      />
    );
    expect(screen.getByTestId("left")).toBeInTheDocument();
  });

  it("renderiza rightAdornment", () => {
    render(
      <Slider
        value={50}
        onChange={vi.fn()}
        rightAdornment={<span data-testid="right">R</span>}
      />
    );
    expect(screen.getByTestId("right")).toBeInTheDocument();
  });

  it("fica desabilitado com disabled", () => {
    render(<Slider value={50} onChange={vi.fn()} disabled />);
    expect(screen.getByRole("slider")).toBeDisabled();
  });

  it("aceita className customizado", () => {
    const { container } = render(
      <Slider value={50} onChange={vi.fn()} className="custom-slider" />
    );
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain("custom-slider");
  });

  it("encaminha ref corretamente", () => {
    const ref = { current: null as HTMLInputElement | null };
    render(<Slider ref={ref} value={50} onChange={vi.fn()} />);
    expect(ref.current).toBeInstanceOf(HTMLInputElement);
    expect(ref.current?.type).toBe("range");
  });

  it("não renderiza header quando sem label, hint e showValue", () => {
    const { container } = render(<Slider value={50} onChange={vi.fn()} />);
    // O header div só existe quando label, hint ou showValue estão presentes
    const children = container.firstElementChild!.children;
    expect(children).toHaveLength(1); // apenas o div com o input
  });

  it("renderiza header quando label está presente", () => {
    const { container } = render(
      <Slider value={50} onChange={vi.fn()} label="Teste" />
    );
    const children = container.firstElementChild!.children;
    expect(children).toHaveLength(2); // header + slider row
  });
});

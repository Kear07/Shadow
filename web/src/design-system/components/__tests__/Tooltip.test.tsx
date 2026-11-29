/** @vitest-environment happy-dom */
import { describe, it, expect, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";

vi.mock("../../hooks/useAnimatedVisibility", () => ({
  useAnimatedVisibility: vi.fn(),
}));

import { Tooltip } from "../Tooltip";
import { useAnimatedVisibility } from "../../hooks/useAnimatedVisibility";

const mockUseAnimatedVisibility = vi.mocked(useAnimatedVisibility);

function setupHook(overrides: Partial<ReturnType<typeof useAnimatedVisibility>> = {}) {
  const state = {
    mounted: false,
    animating: null as "enter" | "exit" | null,
    show: vi.fn(),
    hide: vi.fn(),
    ...overrides,
  };
  mockUseAnimatedVisibility.mockReturnValue(state);
  return state;
}

describe("Tooltip", () => {
  it("renderiza children sem tooltip quando não hover", () => {
    setupHook({ mounted: false });
    render(
      <Tooltip content="Dica">
        <button>Botão</button>
      </Tooltip>,
    );
    expect(screen.getByText("Botão")).toBeInTheDocument();
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
  });

  it("exibe tooltip quando mounted é true", () => {
    setupHook({ mounted: true, animating: "enter" });
    render(
      <Tooltip content="Dica útil">
        <button>Hover</button>
      </Tooltip>,
    );
    expect(screen.getByRole("tooltip")).toBeInTheDocument();
    expect(screen.getByText("Dica útil")).toBeInTheDocument();
  });

  it("chama show no mouseEnter", () => {
    const state = setupHook();
    const { container } = render(
      <Tooltip content="Info">
        <button>Trigger</button>
      </Tooltip>,
    );
    fireEvent.mouseEnter(container.firstChild as Element);
    expect(state.show).toHaveBeenCalled();
  });

  it("chama hide no mouseLeave", () => {
    const state = setupHook({ mounted: true, animating: "enter" });
    const { container } = render(
      <Tooltip content="Info">
        <button>Trigger</button>
      </Tooltip>,
    );
    fireEvent.mouseLeave(container.firstChild as Element);
    expect(state.hide).toHaveBeenCalled();
  });

  it("chama show no focus", () => {
    const state = setupHook();
    const { container } = render(
      <Tooltip content="Info">
        <button>Trigger</button>
      </Tooltip>,
    );
    fireEvent.focus(container.firstChild as Element);
    expect(state.show).toHaveBeenCalled();
  });

  it("chama hide no blur", () => {
    const state = setupHook({ mounted: true, animating: "enter" });
    const { container } = render(
      <Tooltip content="Info">
        <button>Trigger</button>
      </Tooltip>,
    );
    fireEvent.blur(container.firstChild as Element);
    expect(state.hide).toHaveBeenCalled();
  });

  it("aplica classe animate-tooltip-in durante enter", () => {
    setupHook({ mounted: true, animating: "enter" });
    render(
      <Tooltip content="Animando">
        <button>A</button>
      </Tooltip>,
    );
    expect(screen.getByRole("tooltip").className).toContain("animate-tooltip-in");
  });

  it("aplica classe animate-tooltip-out durante exit", () => {
    setupHook({ mounted: true, animating: "exit" });
    render(
      <Tooltip content="Saindo">
        <button>A</button>
      </Tooltip>,
    );
    expect(screen.getByRole("tooltip").className).toContain("animate-tooltip-out");
  });

  it("posiciona no topo por padrão", () => {
    setupHook({ mounted: true, animating: "enter" });
    render(
      <Tooltip content="Top">
        <button>B</button>
      </Tooltip>,
    );
    expect(screen.getByRole("tooltip").className).toContain("bottom-full");
  });

  it("posiciona embaixo com side bottom", () => {
    setupHook({ mounted: true, animating: "enter" });
    render(
      <Tooltip content="Bottom" side="bottom">
        <button>B</button>
      </Tooltip>,
    );
    expect(screen.getByRole("tooltip").className).toContain("top-full");
  });

  it("posiciona à esquerda com side left", () => {
    setupHook({ mounted: true, animating: "enter" });
    render(
      <Tooltip content="Left" side="left">
        <button>B</button>
      </Tooltip>,
    );
    expect(screen.getByRole("tooltip").className).toContain("right-full");
  });

  it("posiciona à direita com side right", () => {
    setupHook({ mounted: true, animating: "enter" });
    render(
      <Tooltip content="Right" side="right">
        <button>B</button>
      </Tooltip>,
    );
    expect(screen.getByRole("tooltip").className).toContain("left-full");
  });

  it("passa delay e duration para o hook", () => {
    setupHook();
    render(
      <Tooltip content="Custom" delay={200}>
        <button>C</button>
      </Tooltip>,
    );
    expect(mockUseAnimatedVisibility).toHaveBeenCalledWith({
      duration: 100,
      delay: 200,
    });
  });

  it("usa delay 400 por padrão", () => {
    setupHook();
    render(
      <Tooltip content="Default">
        <button>D</button>
      </Tooltip>,
    );
    expect(mockUseAnimatedVisibility).toHaveBeenCalledWith({
      duration: 100,
      delay: 400,
    });
  });

  it("aceita className customizado", () => {
    setupHook({ mounted: true, animating: "enter" });
    render(
      <Tooltip content="Cls" className="my-tooltip">
        <button>E</button>
      </Tooltip>,
    );
    expect(screen.getByRole("tooltip").className).toContain("my-tooltip");
  });

  it("tooltip é pointer-events-none", () => {
    setupHook({ mounted: true, animating: "enter" });
    render(
      <Tooltip content="No click">
        <button>F</button>
      </Tooltip>,
    );
    expect(screen.getByRole("tooltip").className).toContain("pointer-events-none");
  });
});

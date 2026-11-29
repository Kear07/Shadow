/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  act,
  waitFor,
} from "@testing-library/react";

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

import { HoverDetail } from "../components/HoverDetail";

describe("HoverDetail", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    cleanup();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // ─── Renderização básica ──────────────────────────────────────────────────

  it("renderiza o children (trigger)", () => {
    render(
      <HoverDetail detail="Detalhe">
        <span>Gatilho</span>
      </HoverDetail>,
    );
    expect(screen.getByText("Gatilho")).toBeInTheDocument();
  });

  it("não mostra o card de detalhe inicialmente", () => {
    render(
      <HoverDetail detail="Detalhe">
        <span>Gatilho</span>
      </HoverDetail>,
    );
    expect(screen.queryByText("Detalhe")).not.toBeInTheDocument();
  });

  // ─── Hover show/hide com delay ────────────────────────────────────────────

  it("mostra detalhe após hover + delay padrão (400ms)", () => {
    render(
      <HoverDetail detail="Info do detalhe">
        <span>Gatilho</span>
      </HoverDetail>,
    );
    const trigger = screen.getByText("Gatilho").parentElement!;

    fireEvent.mouseEnter(trigger);

    // Antes do delay
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(screen.queryByText("Info do detalhe")).not.toBeInTheDocument();

    // Após o delay
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(screen.getByText("Info do detalhe")).toBeInTheDocument();
  });

  it("mostra detalhe com delay customizado", () => {
    render(
      <HoverDetail detail="Custom delay" delay={100}>
        <span>Gatilho</span>
      </HoverDetail>,
    );
    const trigger = screen.getByText("Gatilho").parentElement!;

    fireEvent.mouseEnter(trigger);

    act(() => {
      vi.advanceTimersByTime(50);
    });
    expect(screen.queryByText("Custom delay")).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(60);
    });
    expect(screen.getByText("Custom delay")).toBeInTheDocument();
  });

  it("esconde detalhe após mouseLeave com grace period de 150ms", () => {
    render(
      <HoverDetail detail="Vai sumir" delay={0}>
        <span>Gatilho</span>
      </HoverDetail>,
    );
    const trigger = screen.getByText("Gatilho").parentElement!;

    // Mostra
    fireEvent.mouseEnter(trigger);
    act(() => {
      vi.advanceTimersByTime(10);
    });
    expect(screen.getByText("Vai sumir")).toBeInTheDocument();

    // MouseLeave — grace period
    fireEvent.mouseLeave(trigger);
    act(() => {
      vi.advanceTimersByTime(100);
    });
    // Ainda visível durante grace period
    expect(screen.getByText("Vai sumir")).toBeInTheDocument();

    // Após grace period
    act(() => {
      vi.advanceTimersByTime(60);
    });
    expect(screen.queryByText("Vai sumir")).not.toBeInTheDocument();
  });

  it("cancela show se mouseLeave antes do delay", () => {
    render(
      <HoverDetail detail="Cancelado" delay={400}>
        <span>Gatilho</span>
      </HoverDetail>,
    );
    const trigger = screen.getByText("Gatilho").parentElement!;

    fireEvent.mouseEnter(trigger);
    act(() => {
      vi.advanceTimersByTime(200);
    });
    fireEvent.mouseLeave(trigger);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(screen.queryByText("Cancelado")).not.toBeInTheDocument();
  });

  // ─── Focus/Blur ───────────────────────────────────────────────────────────

  it("mostra detalhe ao receber focus", () => {
    render(
      <HoverDetail detail="Focus detail" delay={0}>
        <span>Gatilho</span>
      </HoverDetail>,
    );
    const trigger = screen.getByText("Gatilho").parentElement!;

    fireEvent.focus(trigger);
    act(() => {
      vi.advanceTimersByTime(10);
    });
    expect(screen.getByText("Focus detail")).toBeInTheDocument();
  });

  it("esconde detalhe ao perder focus (blur)", () => {
    render(
      <HoverDetail detail="Blur detail" delay={0}>
        <span>Gatilho</span>
      </HoverDetail>,
    );
    const trigger = screen.getByText("Gatilho").parentElement!;

    fireEvent.focus(trigger);
    act(() => {
      vi.advanceTimersByTime(10);
    });
    expect(screen.getByText("Blur detail")).toBeInTheDocument();

    fireEvent.blur(trigger);
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(screen.queryByText("Blur detail")).not.toBeInTheDocument();
  });

  // ─── Portal rendering ────────────────────────────────────────────────────

  it("renderiza card no body via portal", () => {
    render(
      <HoverDetail detail="Portal content" delay={0}>
        <span>Gatilho</span>
      </HoverDetail>,
    );
    const trigger = screen.getByText("Gatilho").parentElement!;
    fireEvent.mouseEnter(trigger);
    act(() => {
      vi.advanceTimersByTime(10);
    });

    const card = screen.getByText("Portal content");
    // Card está no body, não dentro do trigger
    expect(card.closest("[class*='fixed']")).toBeTruthy();
  });

  // ─── Detail como string vs ReactNode ──────────────────────────────────────

  it("renderiza string detail dentro de um <p>", () => {
    render(
      <HoverDetail detail="Texto simples" delay={0}>
        <span>Gatilho</span>
      </HoverDetail>,
    );
    const trigger = screen.getByText("Gatilho").parentElement!;
    fireEvent.mouseEnter(trigger);
    act(() => {
      vi.advanceTimersByTime(10);
    });

    const p = screen.getByText("Texto simples");
    expect(p.tagName).toBe("P");
    expect(p.className).toContain("text-sm");
  });

  it("renderiza ReactNode detail diretamente", () => {
    render(
      <HoverDetail detail={<div data-testid="custom-detail">Custom</div>} delay={0}>
        <span>Gatilho</span>
      </HoverDetail>,
    );
    const trigger = screen.getByText("Gatilho").parentElement!;
    fireEvent.mouseEnter(trigger);
    act(() => {
      vi.advanceTimersByTime(10);
    });

    expect(screen.getByTestId("custom-detail")).toBeInTheDocument();
    expect(screen.getByTestId("custom-detail").tagName).toBe("DIV");
  });

  // ─── Card interativo (cancelHide ao hover no card) ────────────────────────

  it("mantém card visível quando mouse entra no card", () => {
    render(
      <HoverDetail detail="Interactive card" delay={0}>
        <span>Gatilho</span>
      </HoverDetail>,
    );
    const trigger = screen.getByText("Gatilho").parentElement!;

    // Mostra
    fireEvent.mouseEnter(trigger);
    act(() => {
      vi.advanceTimersByTime(10);
    });

    // Sai do trigger
    fireEvent.mouseLeave(trigger);

    // Entra no card antes do grace period acabar
    act(() => {
      vi.advanceTimersByTime(50);
    });
    const card = screen.getByText("Interactive card").closest("[class*='fixed']")!;
    fireEvent.mouseEnter(card);

    // Mesmo após muito tempo, card permanece
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(screen.getByText("Interactive card")).toBeInTheDocument();
  });

  it("esconde card quando mouse sai do card", () => {
    render(
      <HoverDetail detail="Leave card" delay={0}>
        <span>Gatilho</span>
      </HoverDetail>,
    );
    const trigger = screen.getByText("Gatilho").parentElement!;

    fireEvent.mouseEnter(trigger);
    act(() => {
      vi.advanceTimersByTime(10);
    });

    const card = screen.getByText("Leave card").closest("[class*='fixed']")!;
    fireEvent.mouseLeave(trigger);
    act(() => {
      vi.advanceTimersByTime(50);
    });
    fireEvent.mouseEnter(card);
    fireEvent.mouseLeave(card);

    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(screen.queryByText("Leave card")).not.toBeInTheDocument();
  });

  // ─── Posicionamento ──────────────────────────────────────────────────────

  it("posiciona abaixo quando trigger está perto do topo (top < 200)", () => {
    render(
      <HoverDetail detail="Below" delay={0}>
        <span>Gatilho</span>
      </HoverDetail>,
    );
    const trigger = screen.getByText("Gatilho").parentElement!;

    // Mock getBoundingClientRect to simulate near-top position
    vi.spyOn(trigger, "getBoundingClientRect").mockReturnValue({
      top: 50,
      bottom: 80,
      left: 100,
      right: 200,
      width: 100,
      height: 30,
      x: 100,
      y: 50,
      toJSON: () => {},
    });

    fireEvent.mouseEnter(trigger);
    act(() => {
      vi.advanceTimersByTime(10);
    });

    const card = screen.getByText("Below").closest("[class*='fixed']") as HTMLElement;
    expect(card.style.top).toBeTruthy();
    expect(card.style.bottom).toBeFalsy();
  });

  it("posiciona acima quando trigger está longe do topo (top >= 200)", () => {
    render(
      <HoverDetail detail="Above" delay={0}>
        <span>Gatilho</span>
      </HoverDetail>,
    );
    const trigger = screen.getByText("Gatilho").parentElement!;

    vi.spyOn(trigger, "getBoundingClientRect").mockReturnValue({
      top: 400,
      bottom: 430,
      left: 100,
      right: 200,
      width: 100,
      height: 30,
      x: 100,
      y: 400,
      toJSON: () => {},
    });

    fireEvent.mouseEnter(trigger);
    act(() => {
      vi.advanceTimersByTime(10);
    });

    const card = screen.getByText("Above").closest("[class*='fixed']") as HTMLElement;
    expect(card.style.bottom).toBeTruthy();
    expect(card.style.top).toBeFalsy();
  });

  // ─── Props customizáveis ──────────────────────────────────────────────────

  it("aplica className customizada no trigger wrapper", () => {
    render(
      <HoverDetail detail="d" className="custom-wrapper">
        <span>Gatilho</span>
      </HoverDetail>,
    );
    const trigger = screen.getByText("Gatilho").parentElement!;
    expect(trigger.className).toContain("custom-wrapper");
  });

  it("aplica scroll classes por padrão", () => {
    render(
      <HoverDetail detail="scrollable" delay={0}>
        <span>Gatilho</span>
      </HoverDetail>,
    );
    const trigger = screen.getByText("Gatilho").parentElement!;
    fireEvent.mouseEnter(trigger);
    act(() => {
      vi.advanceTimersByTime(10);
    });

    const card = screen.getByText("scrollable").closest("[class*='fixed']") as HTMLElement;
    expect(card.className).toContain("overflow-y-auto");
    expect(card.className).toContain("overscroll-contain");
  });

  it("remove scroll classes quando scroll=false", () => {
    render(
      <HoverDetail detail="no-scroll" delay={0} scroll={false}>
        <span>Gatilho</span>
      </HoverDetail>,
    );
    const trigger = screen.getByText("Gatilho").parentElement!;
    fireEvent.mouseEnter(trigger);
    act(() => {
      vi.advanceTimersByTime(10);
    });

    const card = screen.getByText("no-scroll").closest("[class*='fixed']") as HTMLElement;
    expect(card.className).not.toContain("overflow-y-auto");
  });

  // ─── Cleanup (unmount limpa timers) ───────────────────────────────────────

  it("limpa timers ao desmontar", () => {
    const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");
    const { unmount } = render(
      <HoverDetail detail="cleanup" delay={400}>
        <span>Gatilho</span>
      </HoverDetail>,
    );
    const trigger = screen.getByText("Gatilho").parentElement!;
    fireEvent.mouseEnter(trigger);

    unmount();

    // clearTimeout deve ter sido chamado no cleanup do useEffect
    expect(clearTimeoutSpy).toHaveBeenCalled();
    clearTimeoutSpy.mockRestore();
  });
});

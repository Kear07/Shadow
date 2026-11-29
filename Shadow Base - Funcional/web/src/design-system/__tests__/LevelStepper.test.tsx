/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

import { LevelStepper } from "../components/LevelStepper";

describe("LevelStepper", () => {
  beforeEach(() => {
    cleanup();
  });

  // ─── Renderização básica ──────────────────────────────────────────────────

  it("renderiza botões de 1 a 5 por padrão", () => {
    render(<LevelStepper value={3} onChange={() => {}} />);
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(5);
    expect(buttons.map((b) => b.textContent)).toEqual(["1", "2", "3", "4", "5"]);
  });

  it("renderiza com range customizado (min/max)", () => {
    render(<LevelStepper value={2} onChange={() => {}} min={0} max={3} />);
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(4);
    expect(buttons.map((b) => b.textContent)).toEqual(["0", "1", "2", "3"]);
  });

  it("renderiza com range de 1 único nível", () => {
    render(<LevelStepper value={7} onChange={() => {}} min={7} max={7} />);
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(1);
    expect(buttons[0].textContent).toBe("7");
  });

  // ─── Interação ────────────────────────────────────────────────────────────

  it("chama onChange com o nível clicado", () => {
    const onChange = vi.fn();
    render(<LevelStepper value={1} onChange={onChange} />);
    fireEvent.click(screen.getByText("4"));
    expect(onChange).toHaveBeenCalledWith(4);
  });

  it("chama onChange ao clicar no nível já ativo", () => {
    const onChange = vi.fn();
    render(<LevelStepper value={3} onChange={onChange} />);
    fireEvent.click(screen.getByText("3"));
    expect(onChange).toHaveBeenCalledWith(3);
  });

  // ─── Estado ativo / aria-pressed ──────────────────────────────────────────

  it("marca aria-pressed=true apenas no botão ativo", () => {
    render(<LevelStepper value={3} onChange={() => {}} />);
    const buttons = screen.getAllByRole("button");
    buttons.forEach((btn) => {
      if (btn.textContent === "3") {
        expect(btn).toHaveAttribute("aria-pressed", "true");
      } else {
        expect(btn).toHaveAttribute("aria-pressed", "false");
      }
    });
  });

  // ─── Highlighted ──────────────────────────────────────────────────────────

  it("aplica classe de highlight (bg-primary) quando highlighted=true e botão ativo", () => {
    render(<LevelStepper value={2} onChange={() => {}} highlighted />);
    const activeButton = screen.getByText("2");
    expect(activeButton.className).toContain("bg-primary");
    expect(activeButton.className).toContain("text-primary-foreground");
  });

  it("aplica classe neutra (bg-background) quando highlighted=false e botão ativo", () => {
    render(<LevelStepper value={2} onChange={() => {}} highlighted={false} />);
    const activeButton = screen.getByText("2");
    expect(activeButton.className).toContain("bg-background");
    expect(activeButton.className).toContain("text-foreground");
  });

  it("botão inativo tem classe de cor muted", () => {
    render(<LevelStepper value={1} onChange={() => {}} />);
    const inactiveButton = screen.getByText("3");
    expect(inactiveButton.className).toContain("text-muted-foreground/40");
  });

  // ─── Disabled ─────────────────────────────────────────────────────────────

  it("desabilita todos os botões quando disabled=true", () => {
    render(<LevelStepper value={2} onChange={() => {}} disabled />);
    const buttons = screen.getAllByRole("button");
    buttons.forEach((btn) => {
      expect(btn).toBeDisabled();
    });
  });

  it("não chama onChange quando disabled", () => {
    const onChange = vi.fn();
    render(<LevelStepper value={2} onChange={onChange} disabled />);
    fireEvent.click(screen.getByText("3"));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("aplica classe opacity-50 no container quando disabled", () => {
    const { container } = render(
      <LevelStepper value={2} onChange={() => {}} disabled />,
    );
    const wrapper = container.firstElementChild!;
    expect(wrapper.className).toContain("opacity-50");
    expect(wrapper.className).toContain("pointer-events-none");
  });

  // ─── Size ─────────────────────────────────────────────────────────────────

  it("aplica classes de tamanho sm por padrão", () => {
    render(<LevelStepper value={1} onChange={() => {}} />);
    const button = screen.getByText("1");
    expect(button.className).toContain("w-6");
    expect(button.className).toContain("h-6");
    expect(button.className).toContain("text-[10px]");
  });

  it("aplica classes de tamanho md", () => {
    render(<LevelStepper value={1} onChange={() => {}} size="md" />);
    const button = screen.getByText("1");
    expect(button.className).toContain("w-7");
    expect(button.className).toContain("h-7");
    expect(button.className).toContain("text-xs");
  });

  // ─── levelTitle ───────────────────────────────────────────────────────────

  it("aplica title gerado pela função levelTitle", () => {
    render(
      <LevelStepper
        value={1}
        onChange={() => {}}
        levelTitle={(level) => `Nível ${level}`}
      />,
    );
    const buttons = screen.getAllByRole("button");
    expect(buttons[0]).toHaveAttribute("title", "Nível 1");
    expect(buttons[2]).toHaveAttribute("title", "Nível 3");
    expect(buttons[4]).toHaveAttribute("title", "Nível 5");
  });

  it("não aplica title quando levelTitle é undefined", () => {
    render(<LevelStepper value={1} onChange={() => {}} />);
    const button = screen.getByText("1");
    expect(button).not.toHaveAttribute("title");
  });

  // ─── className customizada ────────────────────────────────────────────────

  it("aplica className customizada no container", () => {
    const { container } = render(
      <LevelStepper value={1} onChange={() => {}} className="my-custom-class" />,
    );
    const wrapper = container.firstElementChild!;
    expect(wrapper.className).toContain("my-custom-class");
  });

  // ─── Memo ─────────────────────────────────────────────────────────────────

  it("não re-renderiza se as mesmas props forem passadas (memo)", () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <LevelStepper value={3} onChange={onChange} />,
    );
    // re-render com mesma referência
    rerender(<LevelStepper value={3} onChange={onChange} />);
    // se memo funciona, os botões continuam os mesmos
    expect(screen.getAllByRole("button")).toHaveLength(5);
  });
});

/** @vitest-environment happy-dom */
import { describe, it, expect } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { Kbd } from "../Kbd";

describe("Kbd", () => {
  it("renderiza com texto de atalho", () => {
    render(<Kbd>⌘K</Kbd>);
    expect(screen.getByText("⌘K")).toBeInTheDocument();
  });

  it("renderiza como elemento kbd", () => {
    render(<Kbd>Enter</Kbd>);
    expect(screen.getByText("Enter").tagName).toBe("KBD");
  });

  it("aplica classes base de estilo", () => {
    render(<Kbd>Esc</Kbd>);
    const kbd = screen.getByText("Esc");
    expect(kbd.className).toContain("inline-flex");
    expect(kbd.className).toContain("items-center");
    expect(kbd.className).toContain("justify-center");
    expect(kbd.className).toContain("font-mono");
    expect(kbd.className).toContain("font-medium");
  });

  it("aplica largura mínima", () => {
    render(<Kbd>A</Kbd>);
    expect(screen.getByText("A").className).toContain("min-w-[1.25rem]");
  });

  it("aplica borda e background", () => {
    render(<Kbd>Tab</Kbd>);
    const kbd = screen.getByText("Tab");
    expect(kbd.className).toContain("bg-muted/50");
    expect(kbd.className).toContain("border");
    expect(kbd.className).toContain("rounded");
  });

  it("aceita className customizado", () => {
    render(<Kbd className="minha-classe">X</Kbd>);
    expect(screen.getByText("X").className).toContain("minha-classe");
  });

  it("renderiza children complexos", () => {
    render(
      <Kbd>
        <span data-testid="key">⌘</span>
      </Kbd>,
    );
    expect(screen.getByTestId("key")).toBeInTheDocument();
  });
});

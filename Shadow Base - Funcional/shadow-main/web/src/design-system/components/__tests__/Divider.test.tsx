/** @vitest-environment happy-dom */
import { describe, it, expect } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { Divider } from "../Divider";

describe("Divider", () => {
  it("renderiza separador horizontal por padrão", () => {
    render(<Divider />);
    const sep = screen.getByRole("separator");
    expect(sep).toBeInTheDocument();
    expect(sep).toHaveAttribute("aria-orientation", "horizontal");
  });

  it("aplica classes de separador horizontal", () => {
    render(<Divider />);
    const sep = screen.getByRole("separator");
    expect(sep.className).toContain("h-px");
    expect(sep.className).toContain("w-full");
    expect(sep.className).toContain("bg-border/50");
  });

  it("renderiza separador vertical", () => {
    render(<Divider orientation="vertical" />);
    const sep = screen.getByRole("separator");
    expect(sep).toHaveAttribute("aria-orientation", "vertical");
  });

  it("aplica classes de separador vertical", () => {
    render(<Divider orientation="vertical" />);
    const sep = screen.getByRole("separator");
    expect(sep.className).toContain("w-px");
    expect(sep.className).toContain("self-stretch");
  });

  it("renderiza separador horizontal com label", () => {
    render(<Divider label="ou" />);
    const sep = screen.getByRole("separator");
    expect(sep).toBeInTheDocument();
    expect(screen.getByText("ou")).toBeInTheDocument();
  });

  it("aplica uppercase e tracking no label", () => {
    render(<Divider label="seção" />);
    const label = screen.getByText("seção");
    expect(label.className).toContain("uppercase");
    expect(label.className).toContain("tracking-wider");
  });

  it("renderiza duas linhas separadoras quando tem label", () => {
    render(<Divider label="divisor" />);
    const sep = screen.getByRole("separator");
    const lines = sep.querySelectorAll(".flex-1");
    expect(lines).toHaveLength(2);
  });

  it("aceita className customizado no horizontal", () => {
    render(<Divider className="my-class" />);
    expect(screen.getByRole("separator").className).toContain("my-class");
  });

  it("aceita className customizado no vertical", () => {
    render(<Divider orientation="vertical" className="v-class" />);
    expect(screen.getByRole("separator").className).toContain("v-class");
  });

  it("aceita className customizado no label", () => {
    render(<Divider label="test" className="l-class" />);
    expect(screen.getByRole("separator").className).toContain("l-class");
  });
});

/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { DropdownBackdrop } from "../DropdownBackdrop";

beforeEach(() => cleanup());

describe("DropdownBackdrop", () => {
  it("renderiza um elemento invisível cobrindo a tela", () => {
    render(<DropdownBackdrop onClose={vi.fn()} />);
    const el = document.querySelector("[aria-hidden='true']") as HTMLElement;
    expect(el).toBeInTheDocument();
    expect(el.className).toContain("fixed");
    expect(el.className).toContain("inset-0");
  });

  it("tem aria-hidden true", () => {
    render(<DropdownBackdrop onClose={vi.fn()} />);
    const el = document.querySelector("[aria-hidden='true']");
    expect(el).toBeTruthy();
  });

  it("aplica z-40 por padrão", () => {
    render(<DropdownBackdrop onClose={vi.fn()} />);
    const el = document.querySelector("[aria-hidden='true']") as HTMLElement;
    expect(el.className).toContain("z-40");
  });

  it("aplica bg-transparent", () => {
    render(<DropdownBackdrop onClose={vi.fn()} />);
    const el = document.querySelector("[aria-hidden='true']") as HTMLElement;
    expect(el.className).toContain("bg-transparent");
  });

  it("dispara onClose ao clicar", () => {
    const onClose = vi.fn();
    render(<DropdownBackdrop onClose={onClose} />);
    const el = document.querySelector("[aria-hidden='true']") as HTMLElement;
    fireEvent.click(el);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("aceita className customizado que sobrescreve z-index", () => {
    render(<DropdownBackdrop onClose={vi.fn()} className="z-[9998]" />);
    const el = document.querySelector("[aria-hidden='true']") as HTMLElement;
    expect(el.className).toContain("z-[9998]");
  });
});

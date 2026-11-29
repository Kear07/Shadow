/** @vitest-environment happy-dom */
import { describe, it, expect, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { Toggle } from "../Toggle";

describe("Toggle", () => {
  it("renderiza um input checkbox oculto", () => {
    render(<Toggle checked={false} onChange={() => {}} />);
    const input = screen.getByRole("checkbox", { hidden: true });
    expect(input).toBeInTheDocument();
    expect(input.className).toContain("sr-only");
  });

  it("checkbox reflete estado checked false", () => {
    render(<Toggle checked={false} onChange={() => {}} />);
    const input = screen.getByRole("checkbox", { hidden: true });
    expect(input).not.toBeChecked();
  });

  it("checkbox reflete estado checked true", () => {
    render(<Toggle checked={true} onChange={() => {}} />);
    const input = screen.getByRole("checkbox", { hidden: true });
    expect(input).toBeChecked();
  });

  it("chama onChange ao clicar", () => {
    const onChange = vi.fn();
    render(<Toggle checked={false} onChange={onChange} />);
    const input = screen.getByRole("checkbox", { hidden: true });
    fireEvent.click(input);
    expect(onChange).toHaveBeenCalledOnce();
  });

  it("fica desabilitado", () => {
    render(<Toggle checked={false} onChange={() => {}} disabled />);
    const input = screen.getByRole("checkbox", { hidden: true });
    expect(input).toBeDisabled();
  });

  it("aplica opacity quando desabilitado", () => {
    const { container } = render(<Toggle checked={false} onChange={() => {}} disabled />);
    const label = container.querySelector("label")!;
    expect(label.className).toContain("opacity-50");
    expect(label.className).toContain("cursor-not-allowed");
  });

  it("aplica aria-label", () => {
    render(<Toggle checked={false} onChange={() => {}} label="Ativar notificações" />);
    const input = screen.getByRole("checkbox", { hidden: true });
    expect(input).toHaveAttribute("aria-label", "Ativar notificações");
  });

  it("aplica cor primary por padrão", () => {
    const { container } = render(<Toggle checked={true} onChange={() => {}} />);
    const track = container.querySelector("label > div")!;
    expect(track.className).toContain("peer-checked:bg-primary");
  });

  it("aplica cor warning", () => {
    const { container } = render(<Toggle checked={true} onChange={() => {}} color="warning" />);
    const track = container.querySelector("label > div")!;
    expect(track.className).toContain("peer-checked:bg-warning");
  });

  it("aplica cor success", () => {
    const { container } = render(<Toggle checked={true} onChange={() => {}} color="success" />);
    const track = container.querySelector("label > div")!;
    expect(track.className).toContain("peer-checked:bg-success");
  });

  it("aplica cor destructive", () => {
    const { container } = render(<Toggle checked={true} onChange={() => {}} color="destructive" />);
    const track = container.querySelector("label > div")!;
    expect(track.className).toContain("peer-checked:bg-destructive");
  });

  it("aplica size sm por padrão", () => {
    const { container } = render(<Toggle checked={false} onChange={() => {}} />);
    const track = container.querySelector("label > div")!;
    expect(track.className).toContain("w-[34px]");
    expect(track.className).toContain("h-[18px]");
  });

  it("aplica size md", () => {
    const { container } = render(<Toggle checked={false} onChange={() => {}} size="md" />);
    const track = container.querySelector("label > div")!;
    expect(track.className).toContain("w-[42px]");
    expect(track.className).toContain("h-[22px]");
  });

  it("renderiza thumb com classes de transição", () => {
    const { container } = render(<Toggle checked={false} onChange={() => {}} />);
    const divs = container.querySelectorAll("label > div");
    const thumb = divs[1]!;
    expect(thumb.className).toContain("bg-white");
    expect(thumb.className).toContain("rounded-full");
    expect(thumb.className).toContain("shadow-sm");
  });

  it("aplica cursor-pointer no label quando habilitado", () => {
    const { container } = render(<Toggle checked={false} onChange={() => {}} />);
    const label = container.querySelector("label")!;
    expect(label.className).toContain("cursor-pointer");
  });
});

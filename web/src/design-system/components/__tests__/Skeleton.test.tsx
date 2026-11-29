/** @vitest-environment happy-dom */
import { describe, it, expect, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, cleanup } from "@testing-library/react";
import { Skeleton } from "../Skeleton";

describe("Skeleton", () => {
  beforeEach(() => cleanup());

  it("renderiza uma div", () => {
    const { container } = render(<Skeleton />);
    expect(container.firstElementChild!.tagName).toBe("DIV");
  });

  it("aplica animate-pulse", () => {
    const { container } = render(<Skeleton />);
    expect(container.firstElementChild!.className).toContain("animate-pulse");
  });

  it("aplica rounded-md", () => {
    const { container } = render(<Skeleton />);
    expect(container.firstElementChild!.className).toContain("rounded-md");
  });

  it("aplica bg-muted", () => {
    const { container } = render(<Skeleton />);
    expect(container.firstElementChild!.className).toContain("bg-muted");
  });

  it("aplica className adicional", () => {
    const { container } = render(<Skeleton className="h-4 w-3/4" />);
    const el = container.firstElementChild!;
    expect(el.className).toContain("h-4");
    expect(el.className).toContain("w-3/4");
  });

  it("mantém classes base mesmo com className extra", () => {
    const { container } = render(<Skeleton className="h-8" />);
    const el = container.firstElementChild!;
    expect(el.className).toContain("animate-pulse");
    expect(el.className).toContain("rounded-md");
    expect(el.className).toContain("bg-muted");
    expect(el.className).toContain("h-8");
  });

  it("renderiza sem conteúdo interno", () => {
    const { container } = render(<Skeleton />);
    expect(container.firstElementChild!.innerHTML).toBe("");
  });
});

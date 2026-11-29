/** @vitest-environment happy-dom */
import { describe, it, expect, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render } from "@testing-library/react";

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

import { BusySpinner } from "../BusySpinner";

describe("BusySpinner", () => {
  it("renderiza um span com sidebar-spinner", () => {
    const { container } = render(<BusySpinner />);
    const span = container.querySelector("span");
    expect(span).toBeInTheDocument();
    expect(span?.className).toContain("sidebar-spinner");
  });

  it("aplica tamanho default de 12px", () => {
    const { container } = render(<BusySpinner />);
    const span = container.querySelector("span")!;
    expect(span.style.width).toBe("12px");
    expect(span.style.height).toBe("12px");
  });

  it("aplica tamanho customizado", () => {
    const { container } = render(<BusySpinner size={10} />);
    const span = container.querySelector("span")!;
    expect(span.style.width).toBe("10px");
    expect(span.style.height).toBe("10px");
  });

  it("tem aria-hidden=true", () => {
    const { container } = render(<BusySpinner />);
    const span = container.querySelector("span");
    expect(span).toHaveAttribute("aria-hidden", "true");
  });

  it("aceita className extra", () => {
    const { container } = render(<BusySpinner className="minha-classe" />);
    const span = container.querySelector("span")!;
    expect(span.className).toContain("minha-classe");
  });

  it("tem border-top com --color-primary", () => {
    const { container } = render(<BusySpinner />);
    const span = container.querySelector("span")!;
    expect(span.style.borderTopColor).toBe("var(--color-primary)");
  });

  it("tem inline-block e rounded-full", () => {
    const { container } = render(<BusySpinner />);
    const span = container.querySelector("span")!;
    expect(span.className).toContain("inline-block");
    expect(span.className).toContain("rounded-full");
  });
});

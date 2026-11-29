/** @vitest-environment happy-dom */
import { describe, it, expect } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render } from "@testing-library/react";
import { StatusDot } from "../StatusDot";

describe("StatusDot", () => {
  it("renderiza como span", () => {
    const { container } = render(<StatusDot />);
    expect(container.querySelector("span")).toBeInTheDocument();
  });

  it("aplica aria-hidden true", () => {
    const { container } = render(<StatusDot />);
    expect(container.querySelector("span")).toHaveAttribute("aria-hidden", "true");
  });

  it("aplica color idle por padrão", () => {
    const { container } = render(<StatusDot />);
    expect(container.querySelector("span")!.className).toContain("bg-muted-foreground/30");
  });

  it("aplica color success", () => {
    const { container } = render(<StatusDot color="success" />);
    expect(container.querySelector("span")!.className).toContain("bg-success");
  });

  it("aplica color warning", () => {
    const { container } = render(<StatusDot color="warning" />);
    expect(container.querySelector("span")!.className).toContain("bg-warning");
  });

  it("aplica color error", () => {
    const { container } = render(<StatusDot color="error" />);
    expect(container.querySelector("span")!.className).toContain("bg-destructive");
  });

  it("aplica color info", () => {
    const { container } = render(<StatusDot color="info" />);
    expect(container.querySelector("span")!.className).toContain("bg-info");
  });

  it("aplica color primary", () => {
    const { container } = render(<StatusDot color="primary" />);
    expect(container.querySelector("span")!.className).toContain("bg-primary");
  });

  it("aplica size sm por padrão", () => {
    const { container } = render(<StatusDot />);
    const dot = container.querySelector("span")!;
    expect(dot.className).toContain("h-1.5");
    expect(dot.className).toContain("w-1.5");
  });

  it("aplica size xs", () => {
    const { container } = render(<StatusDot size="xs" />);
    const dot = container.querySelector("span")!;
    expect(dot.className).toContain("h-1");
    expect(dot.className).toContain("w-1");
  });

  it("aplica size md", () => {
    const { container } = render(<StatusDot size="md" />);
    const dot = container.querySelector("span")!;
    expect(dot.className).toContain("h-2");
    expect(dot.className).toContain("w-2");
  });

  it("aplica size lg", () => {
    const { container } = render(<StatusDot size="lg" />);
    const dot = container.querySelector("span")!;
    expect(dot.className).toContain("h-3");
    expect(dot.className).toContain("w-3");
  });

  it("aplica animate-pulse quando pulse é true", () => {
    const { container } = render(<StatusDot pulse />);
    expect(container.querySelector("span")!.className).toContain("animate-pulse");
  });

  it("não aplica animate-pulse por padrão", () => {
    const { container } = render(<StatusDot />);
    expect(container.querySelector("span")!.className).not.toContain("animate-pulse");
  });

  it("aceita className customizado", () => {
    const { container } = render(<StatusDot className="bg-blue-400" />);
    expect(container.querySelector("span")!.className).toContain("bg-blue-400");
  });

  it("aplica classes base de layout", () => {
    const { container } = render(<StatusDot />);
    const dot = container.querySelector("span")!;
    expect(dot.className).toContain("inline-block");
    expect(dot.className).toContain("shrink-0");
    expect(dot.className).toContain("rounded-full");
  });
});

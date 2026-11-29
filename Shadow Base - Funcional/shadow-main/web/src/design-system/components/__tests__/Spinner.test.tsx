/** @vitest-environment happy-dom */
import { describe, it, expect, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";

import { Spinner } from "../Spinner";

describe("Spinner", () => {
  it("renderiza o ícone Loader2", () => {
    render(<Spinner />);
    expect(screen.getByTestId("icon-loader2")).toBeInTheDocument();
  });

  it("aplica ds-spin", () => {
    render(<Spinner />);
    expect(screen.getByTestId("icon-loader2").getAttribute("class")).toContain("ds-spin");
  });

  it("aplica cor muted-foreground por padrão", () => {
    render(<Spinner />);
    expect(screen.getByTestId("icon-loader2").getAttribute("class")).toContain("text-muted-foreground");
  });

  it("aplica size 16 por padrão", () => {
    render(<Spinner />);
    expect(screen.getByTestId("icon-loader2")).toHaveAttribute("size", "16");
  });

  it("aceita size customizado", () => {
    render(<Spinner size={24} />);
    expect(screen.getByTestId("icon-loader2")).toHaveAttribute("size", "24");
  });

  it("aceita className customizado", () => {
    render(<Spinner className="text-primary" />);
    expect(screen.getByTestId("icon-loader2").getAttribute("class")).toContain("text-primary");
  });
});

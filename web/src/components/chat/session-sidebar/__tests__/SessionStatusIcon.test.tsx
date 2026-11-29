/**
 * Testes do SessionStatusIcon — indicador de status da sessão.
 *
 * 5 estados em cascata: busy > error > question > active > idle.
 * Cada estado renderiza um ícone diferente com classes CSS específicas.
 */
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { SessionStatusIcon } from "../SessionStatusIcon";

describe("SessionStatusIcon", () => {
  afterEach(() => {
    cleanup();
  });

  it("deve renderizar spinner com wrapper div quando busy", () => {
    const { container } = render(
      <SessionStatusIcon isBusy hasError={false} hasQuestion={false} isActive={false} />,
    );
    const wrapper = container.querySelector(".sidebar-spinner");
    expect(wrapper).toBeTruthy();
    expect(wrapper!.tagName).toBe("DIV");
    expect(wrapper!.classList.contains("h-3")).toBe(true);
    expect(wrapper!.classList.contains("w-3")).toBe(true);
    // Loader2 SVG inside
    const svg = wrapper!.querySelector("svg");
    expect(svg).toBeTruthy();
  });

  it("deve renderizar AlertCircle com animate-pulse quando error", () => {
    const { container } = render(
      <SessionStatusIcon isBusy={false} hasError hasQuestion={false} isActive={false} />,
    );
    const svg = container.querySelector("svg");
    expect(svg).toBeTruthy();
    expect(svg!.classList.contains("text-destructive")).toBe(true);
    expect(svg!.classList.contains("animate-pulse")).toBe(true);
  });

  it("deve renderizar HelpCircle quando question", () => {
    const { container } = render(
      <SessionStatusIcon isBusy={false} hasError={false} hasQuestion isActive={false} />,
    );
    const svg = container.querySelector("svg");
    expect(svg).toBeTruthy();
    expect(svg!.classList.contains("text-warning")).toBe(true);
  });

  it("deve renderizar dot verde quando active", () => {
    const { container } = render(
      <SessionStatusIcon isBusy={false} hasError={false} hasQuestion={false} isActive />,
    );
    const dot = container.querySelector(".bg-primary\\/70");
    expect(dot).toBeTruthy();
    expect(dot!.classList.contains("rounded-full")).toBe(true);
  });

  it("deve renderizar Clock quando idle (todos false)", () => {
    const { container } = render(
      <SessionStatusIcon isBusy={false} hasError={false} hasQuestion={false} isActive={false} />,
    );
    const svg = container.querySelector("svg");
    expect(svg).toBeTruthy();
    expect(svg!.classList.contains("text-muted-foreground/40")).toBe(true);
  });

  it("busy tem prioridade sobre error", () => {
    const { container } = render(
      <SessionStatusIcon isBusy hasError hasQuestion={false} isActive={false} />,
    );
    expect(container.querySelector(".sidebar-spinner")).toBeTruthy();
    expect(container.querySelector(".text-destructive")).toBeFalsy();
  });

  it("error tem prioridade sobre question", () => {
    const { container } = render(
      <SessionStatusIcon isBusy={false} hasError hasQuestion isActive={false} />,
    );
    expect(container.querySelector(".text-destructive")).toBeTruthy();
    expect(container.querySelector(".text-warning")).toBeFalsy();
  });

  it("question tem prioridade sobre active", () => {
    const { container } = render(
      <SessionStatusIcon isBusy={false} hasError={false} hasQuestion isActive />,
    );
    expect(container.querySelector(".text-warning")).toBeTruthy();
    expect(container.querySelector(".bg-primary\\/70")).toBeFalsy();
  });
});

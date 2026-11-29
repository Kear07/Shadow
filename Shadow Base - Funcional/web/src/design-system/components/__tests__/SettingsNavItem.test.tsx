/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import React from "react";
import { SettingsNavItem } from "../SettingsNavItem";

const MockIcon = React.forwardRef<SVGSVGElement, React.SVGProps<SVGSVGElement>>((props, ref) => (
  <svg data-testid="mock-icon" {...props} ref={ref} />
));

describe("SettingsNavItem", () => {
  beforeEach(() => cleanup());

  it("renderiza label e ícone", () => {
    render(<SettingsNavItem label="Geral" icon={MockIcon} />);
    expect(screen.getByText("Geral")).toBeInTheDocument();
    expect(screen.getByTestId("mock-icon")).toBeInTheDocument();
  });

  it("renderiza como button", () => {
    render(<SettingsNavItem label="Geral" icon={MockIcon} />);
    expect(screen.getByRole("button")).toBeInTheDocument();
  });

  it("aplica title com o label", () => {
    render(<SettingsNavItem label="Aparência" icon={MockIcon} />);
    expect(screen.getByRole("button")).toHaveAttribute("title", "Aparência");
  });

  it("chama onClick ao clicar", () => {
    const onClick = vi.fn();
    render(<SettingsNavItem label="Geral" icon={MockIcon} onClick={onClick} />);
    fireEvent.click(screen.getByRole("button"));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it("aplica data-testid", () => {
    render(
      <SettingsNavItem
        label="Geral"
        icon={MockIcon}
        data-testid="nav-geral"
      />,
    );
    expect(screen.getByTestId("nav-geral")).toBeInTheDocument();
  });

  it("aplica classes de active quando active=true", () => {
    render(<SettingsNavItem label="Geral" icon={MockIcon} active />);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("bg-primary/10");
    expect(btn.className).toContain("text-primary");
    expect(btn.className).toContain("font-medium");
  });

  it("aplica classes de idle quando active=false", () => {
    render(<SettingsNavItem label="Geral" icon={MockIcon} active={false} />);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("text-muted-foreground");
  });

  it("não aplica classes de active por padrão", () => {
    render(<SettingsNavItem label="Geral" icon={MockIcon} />);
    const btn = screen.getByRole("button");
    expect(btn.className).not.toContain("bg-primary/10");
  });

  it("aplica h-7 e rounded-lg no botão", () => {
    render(<SettingsNavItem label="Geral" icon={MockIcon} />);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("h-7");
    expect(btn.className).toContain("rounded-lg");
  });

  it("aplica text-xs no botão", () => {
    render(<SettingsNavItem label="Geral" icon={MockIcon} />);
    const btn = screen.getByRole("button");
    expect(btn.className).toContain("text-xs");
  });

  it("ícone tem classes h-3.5 w-3.5", () => {
    render(<SettingsNavItem label="Geral" icon={MockIcon} />);
    const icon = screen.getByTestId("mock-icon");
    expect(icon.getAttribute("class")).toContain("h-3.5");
    expect(icon.getAttribute("class")).toContain("w-3.5");
  });

  it("label tem classe truncate", () => {
    render(<SettingsNavItem label="Um label muito longo" icon={MockIcon} />);
    const span = screen.getByText("Um label muito longo");
    expect(span.className).toContain("truncate");
  });
});

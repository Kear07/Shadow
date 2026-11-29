/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { SettingsToggle } from "../SettingsToggle";

vi.mock("../Toggle", () => ({
  Toggle: ({ checked }: any) => (
    <div data-testid="toggle-primitive" data-checked={checked} />
  ),
}));

const MockIcon = (props: React.SVGProps<SVGSVGElement>) => (
  <svg data-testid="toggle-icon" {...props} />
);

describe("SettingsToggle", () => {
  beforeEach(() => cleanup());

  const baseProps = {
    label: "Notificações",
    description: "Receber alertas",
    icon: MockIcon,
    checked: false,
    onChange: vi.fn(),
  };

  it("renderiza label, description e ícone", () => {
    render(<SettingsToggle {...baseProps} />);
    expect(screen.getByText("Notificações")).toBeInTheDocument();
    expect(screen.getByText("Receber alertas")).toBeInTheDocument();
    expect(screen.getByTestId("toggle-icon")).toBeInTheDocument();
  });

  it("renderiza Toggle primitivo com checked correto", () => {
    render(<SettingsToggle {...baseProps} checked={true} />);
    expect(screen.getByTestId("toggle-primitive")).toHaveAttribute(
      "data-checked",
      "true",
    );
  });

  it("renderiza como button com role switch", () => {
    render(<SettingsToggle {...baseProps} />);
    const btn = screen.getByRole("switch");
    expect(btn.tagName).toBe("BUTTON");
  });

  it("aplica aria-checked com o valor de checked", () => {
    render(<SettingsToggle {...baseProps} checked={true} />);
    expect(screen.getByRole("switch")).toHaveAttribute("aria-checked", "true");
  });

  it("aplica aria-label com o label", () => {
    render(<SettingsToggle {...baseProps} />);
    expect(screen.getByRole("switch")).toHaveAttribute(
      "aria-label",
      "Notificações",
    );
  });

  it("chama onChange ao clicar", () => {
    const onChange = vi.fn();
    render(<SettingsToggle {...baseProps} onChange={onChange} />);
    fireEvent.click(screen.getByRole("switch"));
    expect(onChange).toHaveBeenCalledOnce();
  });

  it("ícone tem classes h-3.5 w-3.5", () => {
    render(<SettingsToggle {...baseProps} />);
    const icon = screen.getByTestId("toggle-icon");
    expect(icon.getAttribute("class")).toContain("h-3.5");
    expect(icon.getAttribute("class")).toContain("w-3.5");
  });

  it("Toggle primitivo tem pointer-events-none", () => {
    render(<SettingsToggle {...baseProps} />);
    const wrapper = screen.getByTestId("toggle-primitive").parentElement!;
    expect(wrapper.className).toContain("pointer-events-none");
  });

  it("aplica hover:bg-muted/30 no botão", () => {
    render(<SettingsToggle {...baseProps} />);
    const btn = screen.getByRole("switch");
    expect(btn.className).toContain("hover:bg-muted/30");
  });

  it("aplica text-left no botão", () => {
    render(<SettingsToggle {...baseProps} />);
    const btn = screen.getByRole("switch");
    expect(btn.className).toContain("text-left");
  });
});

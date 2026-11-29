/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { SettingsRow } from "../SettingsRow";

vi.mock("../Toggle", () => ({
  Toggle: ({ checked, onChange, disabled }: any) => (
    <input
      type="checkbox"
      data-testid="toggle"
      checked={checked}
      onChange={(e: any) => onChange(e.target.checked)}
      disabled={disabled}
    />
  ),
}));

const MockIcon = (props: React.SVGProps<SVGSVGElement>) => (
  <svg data-testid="row-icon" {...props} />
);

describe("SettingsRow", () => {
  beforeEach(() => cleanup());

  it("renderiza label", () => {
    render(<SettingsRow label="Notificações" checked={false} onChange={() => {}} />);
    expect(screen.getByText("Notificações")).toBeInTheDocument();
  });

  it("renderiza description quando fornecida", () => {
    render(
      <SettingsRow
        label="Sons"
        description="Ativar sons de notificação"
        checked={false}
        onChange={() => {}}
      />,
    );
    expect(screen.getByText("Ativar sons de notificação")).toBeInTheDocument();
  });

  it("não renderiza description quando não fornecida", () => {
    const { container } = render(
      <SettingsRow label="Sons" checked={false} onChange={() => {}} />,
    );
    // Label also uses text-xs, so check there's exactly 1 text-xs (the label)
    const textXs = container.querySelectorAll(".text-xs");
    expect(textXs.length).toBe(1);
    expect(textXs[0].textContent).toBe("Sons");
  });

  it("renderiza Toggle quando checked e onChange são fornecidos", () => {
    render(<SettingsRow label="Ativar" checked={true} onChange={() => {}} />);
    expect(screen.getByTestId("toggle")).toBeInTheDocument();
    expect(screen.getByTestId("toggle")).toBeChecked();
  });

  it("chama onChange do toggle", () => {
    const onChange = vi.fn();
    render(<SettingsRow label="Ativar" checked={false} onChange={onChange} />);
    fireEvent.click(screen.getByTestId("toggle"));
    expect(onChange).toHaveBeenCalled();
  });

  it("renderiza children em vez de toggle quando sem checked/onChange", () => {
    render(
      <SettingsRow label="Tema">
        <select data-testid="select-tema">
          <option>Escuro</option>
        </select>
      </SettingsRow>,
    );
    expect(screen.getByTestId("select-tema")).toBeInTheDocument();
    expect(screen.queryByTestId("toggle")).toBeNull();
  });

  it("renderiza ícone quando fornecido", () => {
    render(
      <SettingsRow
        label="Sons"
        icon={MockIcon}
        checked={false}
        onChange={() => {}}
      />,
    );
    expect(screen.getByTestId("row-icon")).toBeInTheDocument();
  });

  it("aplica role switch e aria-checked quando tem ícone e toggle", () => {
    render(
      <SettingsRow
        label="Sons"
        icon={MockIcon}
        checked={true}
        onChange={() => {}}
      />,
    );
    const row = screen.getByRole("switch");
    expect(row).toHaveAttribute("aria-checked", "true");
    expect(row).toHaveAttribute("aria-label", "Sons");
  });

  it("clica na row inteira para alternar quando tem ícone e toggle", () => {
    const onChange = vi.fn();
    render(
      <SettingsRow
        label="Sons"
        icon={MockIcon}
        checked={false}
        onChange={onChange}
      />,
    );
    fireEvent.click(screen.getByRole("switch"));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("não aplica role switch quando sem ícone", () => {
    const { container } = render(
      <SettingsRow label="Sons" checked={false} onChange={() => {}} />,
    );
    expect(container.querySelector("[role='switch']")).toBeNull();
  });

  it("aplica hover bg quando tem ícone", () => {
    const { container } = render(
      <SettingsRow
        label="Sons"
        icon={MockIcon}
        checked={false}
        onChange={() => {}}
      />,
    );
    const row = container.firstElementChild as HTMLElement;
    expect(row.className).toContain("hover:bg-muted/30");
    expect(row.className).toContain("cursor-pointer");
  });

  it("aplica className adicional", () => {
    const { container } = render(
      <SettingsRow label="X" checked={false} onChange={() => {}} className="mt-4" />,
    );
    const row = container.firstElementChild as HTMLElement;
    expect(row.className).toContain("mt-4");
  });

  it("repassa disabled para o toggle", () => {
    render(
      <SettingsRow label="X" checked={false} onChange={() => {}} disabled />,
    );
    expect(screen.getByTestId("toggle")).toBeDisabled();
  });
});

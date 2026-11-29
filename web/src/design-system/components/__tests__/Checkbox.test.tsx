/** @vitest-environment happy-dom */
import { describe, it, expect, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";

import { Checkbox } from "../Checkbox";

describe("Checkbox", () => {
  it("renderiza como botão com role checkbox", () => {
    render(<Checkbox checked={false} onChange={() => {}} />);
    expect(screen.getByRole("checkbox")).toBeInTheDocument();
  });

  it("exibe aria-checked false quando desmarcado", () => {
    render(<Checkbox checked={false} onChange={() => {}} />);
    expect(screen.getByRole("checkbox")).toHaveAttribute("aria-checked", "false");
  });

  it("exibe aria-checked true quando marcado", () => {
    render(<Checkbox checked={true} onChange={() => {}} />);
    expect(screen.getByRole("checkbox")).toHaveAttribute("aria-checked", "true");
  });

  it("exibe ícone Check quando marcado", () => {
    render(<Checkbox checked={true} onChange={() => {}} />);
    expect(screen.getByTestId("icon-check")).toBeInTheDocument();
  });

  it("não exibe ícone Check quando desmarcado", () => {
    render(<Checkbox checked={false} onChange={() => {}} />);
    expect(screen.queryByTestId("icon-check")).not.toBeInTheDocument();
  });

  it("chama onChange com valor invertido ao clicar", () => {
    const onChange = vi.fn();
    render(<Checkbox checked={false} onChange={onChange} />);
    fireEvent.click(screen.getByRole("checkbox"));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("chama onChange com false quando desmarca", () => {
    const onChange = vi.fn();
    render(<Checkbox checked={true} onChange={onChange} />);
    fireEvent.click(screen.getByRole("checkbox"));
    expect(onChange).toHaveBeenCalledWith(false);
  });

  it("fica desabilitado", () => {
    render(<Checkbox checked={false} onChange={() => {}} disabled />);
    expect(screen.getByRole("checkbox")).toBeDisabled();
  });

  it("não chama onChange quando desabilitado", () => {
    const onChange = vi.fn();
    render(<Checkbox checked={false} onChange={onChange} disabled />);
    fireEvent.click(screen.getByRole("checkbox"));
    expect(onChange).not.toHaveBeenCalled();
  });

  it("aplica rounded-full no modo radio", () => {
    render(<Checkbox checked={false} onChange={() => {}} radio />);
    expect(screen.getByRole("checkbox").className).toContain("rounded-full");
  });

  it("aplica rounded (quadrado) no modo padrão", () => {
    render(<Checkbox checked={false} onChange={() => {}} />);
    const btn = screen.getByRole("checkbox");
    expect(btn.className).toContain("rounded");
    expect(btn.className).not.toContain("rounded-full");
  });

  it("aplica classes de checked quando marcado", () => {
    render(<Checkbox checked={true} onChange={() => {}} />);
    const btn = screen.getByRole("checkbox");
    expect(btn.className).toContain("bg-primary");
    expect(btn.className).toContain("border-primary");
  });

  it("aplica classes de unchecked quando desmarcado", () => {
    render(<Checkbox checked={false} onChange={() => {}} />);
    expect(screen.getByRole("checkbox").className).toContain("border-muted-foreground/50");
  });

  it("aplica aria-label", () => {
    render(<Checkbox checked={false} onChange={() => {}} label="Aceitar termos" />);
    expect(screen.getByRole("checkbox")).toHaveAttribute("aria-label", "Aceitar termos");
  });

  it("aceita className customizado", () => {
    render(<Checkbox checked={false} onChange={() => {}} className="extra" />);
    expect(screen.getByRole("checkbox").className).toContain("extra");
  });

  it("tem type button para não submitar formulários", () => {
    render(<Checkbox checked={false} onChange={() => {}} />);
    expect(screen.getByRole("checkbox")).toHaveAttribute("type", "button");
  });
});

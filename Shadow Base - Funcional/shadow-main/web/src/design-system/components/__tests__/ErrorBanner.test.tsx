/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { ErrorBanner } from "../ErrorBanner";

beforeEach(() => cleanup());

describe("ErrorBanner", () => {
  it("renderiza a mensagem de erro", () => {
    render(<ErrorBanner message="Algo deu errado" />);
    expect(screen.getByText("Algo deu errado")).toBeInTheDocument();
  });

  it("renderiza o ícone AlertCircle", () => {
    render(<ErrorBanner message="Erro" />);
    expect(screen.getByTestId("icon-alert-circle")).toBeInTheDocument();
  });

  it("aplica classes de estilo destrutivo", () => {
    const { container } = render(<ErrorBanner message="Erro" />);
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain("text-destructive");
    expect(wrapper.className).toContain("bg-destructive/5");
  });

  it("não renderiza botão de fechar quando onDismiss não é passado", () => {
    render(<ErrorBanner message="Erro" />);
    expect(screen.queryByLabelText("Fechar erro")).not.toBeInTheDocument();
  });

  it("renderiza botão de fechar quando onDismiss é passado", () => {
    render(<ErrorBanner message="Erro" onDismiss={vi.fn()} />);
    expect(screen.getByLabelText("Fechar erro")).toBeInTheDocument();
  });

  it("dispara onDismiss ao clicar no botão de fechar", () => {
    const onDismiss = vi.fn();
    render(<ErrorBanner message="Erro" onDismiss={onDismiss} />);
    fireEvent.click(screen.getByLabelText("Fechar erro"));
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it("aceita className customizado", () => {
    const { container } = render(
      <ErrorBanner message="Erro" className="my-class" />
    );
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain("my-class");
  });

  it("tem borda destrutiva", () => {
    const { container } = render(<ErrorBanner message="Erro" />);
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain("border-destructive/10");
  });
});

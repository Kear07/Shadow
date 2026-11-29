/** @vitest-environment happy-dom */
import { describe, it, expect, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";

import { EmptyState } from "../EmptyState";
import { AlertCircle, Search } from "lucide-react";

describe("EmptyState", () => {
  it("renderiza título", () => {
    render(<EmptyState icon={Search} title="Nenhum resultado" />);
    expect(screen.getByText("Nenhum resultado")).toBeInTheDocument();
  });

  it("renderiza ícone", () => {
    render(<EmptyState icon={Search} title="Vazio" />);
    expect(screen.getByTestId("icon-search")).toBeInTheDocument();
  });

  it("renderiza descrição quando fornecida", () => {
    render(
      <EmptyState
        icon={Search}
        title="Nenhum resultado"
        description="Tente buscar com outros termos"
      />,
    );
    expect(screen.getByText("Tente buscar com outros termos")).toBeInTheDocument();
  });

  it("não renderiza descrição quando não fornecida", () => {
    const { container } = render(
      <EmptyState icon={Search} title="Vazio" />,
    );
    const paragraphs = container.querySelectorAll("p");
    expect(paragraphs).toHaveLength(1);
  });

  it("renderiza ação quando fornecida", () => {
    render(
      <EmptyState
        icon={Search}
        title="Vazio"
        action={<button>Tentar novamente</button>}
      />,
    );
    expect(screen.getByText("Tentar novamente")).toBeInTheDocument();
  });

  it("não renderiza ação quando não fornecida", () => {
    render(<EmptyState icon={Search} title="Vazio" />);
    expect(screen.queryByText("Tentar novamente")).not.toBeInTheDocument();
  });

  it("aceita ícones diferentes", () => {
    render(<EmptyState icon={AlertCircle} title="Erro" />);
    expect(screen.getByTestId("icon-alert-circle")).toBeInTheDocument();
  });

  it("aceita className customizado", () => {
    const { container } = render(
      <EmptyState icon={Search} title="Custom" className="extra-class" />,
    );
    expect(container.firstChild).toHaveClass("extra-class");
  });

  it("aplica classes base de layout", () => {
    const { container } = render(
      <EmptyState icon={Search} title="Layout" />,
    );
    const root = container.firstChild as HTMLElement;
    expect(root.className).toContain("flex");
    expect(root.className).toContain("flex-col");
    expect(root.className).toContain("items-center");
    expect(root.className).toContain("justify-center");
    expect(root.className).toContain("text-center");
  });

  it("aplica container redondo para o ícone", () => {
    const { container } = render(
      <EmptyState icon={Search} title="Icon container" />,
    );
    const iconContainer = container.querySelector(".rounded-full");
    expect(iconContainer).toBeInTheDocument();
    expect(iconContainer!.className).toContain("bg-muted");
    expect(iconContainer!.className).toContain("h-10");
    expect(iconContainer!.className).toContain("w-10");
  });

  it("descrição tem largura máxima limitada", () => {
    render(
      <EmptyState
        icon={Search}
        title="Desc"
        description="Texto longo"
      />,
    );
    const desc = screen.getByText("Texto longo");
    expect(desc.className).toContain("max-w-[280px]");
  });

  it("ação está em container separado", () => {
    render(
      <EmptyState
        icon={Search}
        title="Action"
        action={<button data-testid="action-btn">Ação</button>}
      />,
    );
    const actionBtn = screen.getByTestId("action-btn");
    const wrapper = actionBtn.parentElement!;
    expect(wrapper.className).toContain("mt-3");
  });
});

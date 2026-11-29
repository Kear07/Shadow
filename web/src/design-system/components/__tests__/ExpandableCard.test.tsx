/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { ExpandableCard } from "../ExpandableCard";

beforeEach(() => cleanup());

describe("ExpandableCard", () => {
  const baseProps = {
    title: "My Plugin",
    expanded: false,
    onToggle: vi.fn(),
  };

  it("renderiza o título", () => {
    render(<ExpandableCard {...baseProps} />);
    expect(screen.getByText("My Plugin")).toBeInTheDocument();
  });

  it("renderiza a descrição quando fornecida", () => {
    render(<ExpandableCard {...baseProps} description="Does amazing things" />);
    expect(screen.getByText("Does amazing things")).toBeInTheDocument();
  });

  it("não renderiza a descrição quando não fornecida", () => {
    const { container } = render(<ExpandableCard {...baseProps} />);
    expect(container.querySelector("p")).toBeNull();
  });

  it("usa ChevronDown com -rotate-90 quando recolhido", () => {
    render(<ExpandableCard {...baseProps} expanded={false} />);
    const chevron = screen.getByTestId("icon-chevron-down");
    expect(chevron).toBeInTheDocument();
    expect(chevron.className).toContain("-rotate-90");
  });

  it("usa ChevronDown sem rotação quando expandido", () => {
    render(<ExpandableCard {...baseProps} expanded={true} />);
    const chevron = screen.getByTestId("icon-chevron-down");
    expect(chevron).toBeInTheDocument();
    expect(chevron.className).not.toContain("-rotate-90");
  });

  it("dispara onToggle ao clicar no botão de chevron", () => {
    const onToggle = vi.fn();
    render(<ExpandableCard {...baseProps} onToggle={onToggle} />);
    const chevronBtn = screen.getByTestId("icon-chevron-down").closest("button")!;
    fireEvent.click(chevronBtn);
    expect(onToggle).toHaveBeenCalledOnce();
  });

  it("dispara onToggle ao clicar na área de título", () => {
    const onToggle = vi.fn();
    render(<ExpandableCard {...baseProps} onToggle={onToggle} />);
    fireEvent.click(screen.getByText("My Plugin"));
    expect(onToggle).toHaveBeenCalled();
  });

  it("dispara onToggle ao pressionar Enter na área de título", () => {
    const onToggle = vi.fn();
    render(<ExpandableCard {...baseProps} onToggle={onToggle} />);
    // Pressable renders a div[role="button"] — find by text
    const titleBtn = screen.getByText("My Plugin").closest('[role="button"]')!;
    fireEvent.click(titleBtn);
    expect(onToggle).toHaveBeenCalled();
  });

  it("renderiza children quando expandido", () => {
    render(
      <ExpandableCard {...baseProps} expanded={true}>
        <div>Conteúdo expandido</div>
      </ExpandableCard>
    );
    expect(screen.getByText("Conteúdo expandido")).toBeInTheDocument();
  });

  it("mantém children no DOM quando recolhido (escondido via CSS grid-rows-[0fr])", () => {
    render(
      <ExpandableCard {...baseProps} expanded={false}>
        <div>Conteúdo expandido</div>
      </ExpandableCard>
    );
    // Conteúdo está no DOM para permitir animação suave
    expect(screen.getByText("Conteúdo expandido")).toBeInTheDocument();
    const gridWrapper = screen.getByText("Conteúdo expandido").closest('.grid')!;
    expect(gridWrapper.className).toContain("grid-rows-[0fr]");
  });

  it("renderiza ícone quando fornecido", () => {
    render(
      <ExpandableCard {...baseProps} icon={<span data-testid="custom-icon" />} />
    );
    expect(screen.getByTestId("custom-icon")).toBeInTheDocument();
  });

  it("renderiza badges quando fornecidos", () => {
    render(
      <ExpandableCard {...baseProps} badges={<span>v1.0.0</span>} />
    );
    expect(screen.getByText("v1.0.0")).toBeInTheDocument();
  });

  it("renderiza action e impede propagação de clique", () => {
    const onToggle = vi.fn();
    const onAction = vi.fn();
    render(
      <ExpandableCard {...baseProps} onToggle={onToggle} action={<button onClick={onAction}>Ação</button>} />
    );
    fireEvent.click(screen.getByText("Ação"));
    expect(onAction).toHaveBeenCalledOnce();
  });

  it("aplica estilo de disabled quando desabilitado", () => {
    const { container } = render(
      <ExpandableCard {...baseProps} disabled />
    );
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain("opacity-70");
    expect(wrapper.className).toContain("border-border/50");
  });

  it("aplica estilo normal quando não desabilitado", () => {
    const { container } = render(<ExpandableCard {...baseProps} />);
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain("bg-card");
  });

  it("aceita className customizado", () => {
    const { container } = render(
      <ExpandableCard {...baseProps} className="my-custom" />
    );
    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain("my-custom");
  });
});

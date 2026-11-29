/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

import { Collapsible, CollapsibleContent } from "../Collapsible";

beforeEach(() => cleanup());

describe("Collapsible", () => {
  it("renderiza título", () => {
    render(<Collapsible title="Seção">Conteúdo</Collapsible>);
    expect(screen.getByText("Seção")).toBeInTheDocument();
  });

  it("renderiza conteúdo quando defaultOpen=true (padrão)", () => {
    render(<Collapsible title="Seção">Conteúdo visível</Collapsible>);
    expect(screen.getByText("Conteúdo visível")).toBeInTheDocument();
  });

  it("esconde conteúdo via CSS quando defaultOpen=false (conteúdo permanece no DOM)", () => {
    render(
      <Collapsible title="Seção" defaultOpen={false}>
        Escondido
      </Collapsible>,
    );
    // Conteúdo está no DOM (para animação), mas escondido via grid-rows-[0fr]
    expect(screen.getByText("Escondido")).toBeInTheDocument();
  });

  it("alterna visibilidade ao clicar no botão", () => {
    render(<Collapsible title="Seção">Conteúdo</Collapsible>);
    expect(screen.getByText("Conteúdo")).toBeInTheDocument();

    const button = screen.getByRole("button");
    // Aberto: grid-rows-[1fr]
    const gridWrapper = screen.getByText("Conteúdo").closest('.grid')!;
    expect(gridWrapper.className).toContain("grid-rows-[1fr]");

    fireEvent.click(button);
    // Fechado: grid-rows-[0fr] — conteúdo ainda no DOM
    expect(screen.getByText("Conteúdo")).toBeInTheDocument();
    expect(gridWrapper.className).toContain("grid-rows-[0fr]");

    fireEvent.click(button);
    expect(gridWrapper.className).toContain("grid-rows-[1fr]");
  });

  it("usa ChevronDown com rotação: -rotate-90 quando fechado, sem rotação quando aberto", () => {
    render(<Collapsible title="Seção">C</Collapsible>);
    const chevron = screen.getByTestId("icon-chevron-down");
    expect(chevron).toBeInTheDocument();
    // Aberto: sem -rotate-90
    expect(chevron.className).not.toContain("-rotate-90");

    fireEvent.click(screen.getByRole("button"));
    // Fechado: com -rotate-90
    expect(chevron.className).toContain("-rotate-90");
  });

  it("exibe contagem quando count é fornecido", () => {
    render(
      <Collapsible title="Seção" count={5}>
        C
      </Collapsible>,
    );
    expect(screen.getByText("5")).toBeInTheDocument();
  });

  it("exibe activeCount/count quando ambos fornecidos", () => {
    render(
      <Collapsible title="Seção" count={10} activeCount={3}>
        C
      </Collapsible>,
    );
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText("/10")).toBeInTheDocument();
  });

  it("não exibe activeCount quando é 0", () => {
    render(
      <Collapsible title="Seção" count={5} activeCount={0}>
        C
      </Collapsible>,
    );
    // Deve exibir count simples (5), não "0/5"
    expect(screen.getByText("5")).toBeInTheDocument();
  });

  it("renderiza ícone customizado quando fornecido", () => {
    const CustomIcon = (props: React.SVGProps<SVGSVGElement>) => (
      <svg {...props} data-testid="custom-icon" />
    );
    render(
      <Collapsible title="Seção" icon={CustomIcon}>
        C
      </Collapsible>,
    );
    expect(screen.getByTestId("custom-icon")).toBeInTheDocument();
  });

  it("renderiza action slot", () => {
    render(
      <Collapsible title="Seção" action={<button data-testid="action">Add</button>}>
        C
      </Collapsible>,
    );
    expect(screen.getByTestId("action")).toBeInTheDocument();
  });

  it("abre automaticamente quando count vai de 0 para > 0", () => {
    const { rerender } = render(
      <Collapsible title="Seção" count={0} defaultOpen={false}>
        Conteúdo
      </Collapsible>,
    );
    // Conteúdo está no DOM mas escondido via grid-rows-[0fr]
    const gridWrapper = screen.getByText("Conteúdo").closest('.grid')!;
    expect(gridWrapper.className).toContain("grid-rows-[0fr]");

    rerender(
      <Collapsible title="Seção" count={3} defaultOpen={false}>
        Conteúdo
      </Collapsible>,
    );
    // Auto-abriu: grid-rows-[1fr]
    expect(gridWrapper.className).toContain("grid-rows-[1fr]");
  });

  it("aplica data-testid quando testId é fornecido", () => {
    render(
      <Collapsible title="Seção" testId="my-section">
        C
      </Collapsible>,
    );
    expect(screen.getByTestId("my-section")).toBeInTheDocument();
  });

  it("aceita className customizado", () => {
    const { container } = render(
      <Collapsible title="Seção" className="extra">
        C
      </Collapsible>,
    );
    expect(container.firstElementChild!.className).toContain("extra");
  });

  it("renderiza como <section>", () => {
    const { container } = render(<Collapsible title="S">C</Collapsible>);
    expect(container.firstElementChild!.tagName).toBe("SECTION");
  });
});

describe("CollapsibleContent", () => {
  it("renderiza children", () => {
    render(<CollapsibleContent open>Conteúdo</CollapsibleContent>);
    expect(screen.getByText("Conteúdo")).toBeInTheDocument();
  });

  it("aplica grid-rows-[1fr] quando open=true", () => {
    const { container } = render(
      <CollapsibleContent open>C</CollapsibleContent>,
    );
    expect(container.firstElementChild!.className).toContain("grid-rows-[1fr]");
  });

  it("aplica grid-rows-[0fr] quando open=false", () => {
    const { container } = render(
      <CollapsibleContent open={false}>C</CollapsibleContent>,
    );
    expect(container.firstElementChild!.className).toContain("grid-rows-[0fr]");
  });

  it("aceita className customizado", () => {
    const { container } = render(
      <CollapsibleContent open className="extra">
        C
      </CollapsibleContent>,
    );
    expect(container.firstElementChild!.className).toContain("extra");
  });

  it("conteúdo está no DOM mesmo quando fechado (hidden via CSS)", () => {
    render(<CollapsibleContent open={false}>Escondido CSS</CollapsibleContent>);
    expect(screen.getByText("Escondido CSS")).toBeInTheDocument();
  });
});

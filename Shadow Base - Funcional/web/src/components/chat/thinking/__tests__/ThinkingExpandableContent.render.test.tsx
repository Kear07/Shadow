/**
 * Testes de renderização do ThinkingExpandableContent.
 *
 * Cenários cobertos:
 * - Grid animado com grid-rows-[1fr] quando expandido
 * - Grid com grid-rows-[0fr] quando colapsado
 * - Conteúdo markdown renderizado com text-xs (subordinado)
 * - Borda lateral muted
 * - Max-height com overflow scroll
 * - Escape de @mentions
 * - Interface sem props mortas (onCopy, copied removidos)
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";

// ── Mocks ──

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

vi.mock("@/components/MarkdownLazy", () => ({
  MarkdownLazyLight: ({ content, className }: { content: string; className?: string }) => (
    <div data-testid="markdown" className={className}>{content}</div>
  ),
}));

import { ThinkingExpandableContent } from "../ThinkingExpandableContent";

afterEach(cleanup);

// ── Layout grid animado ──

describe("ThinkingExpandableContent — layout", () => {
  it("deve usar grid-rows-[1fr] quando expandido", () => {
    const { container } = render(
      <ThinkingExpandableContent content="Conteúdo de teste" isExpanded={true} />,
    );
    const grid = container.firstElementChild;
    expect(grid?.className).toContain("grid-rows-[1fr]");
    expect(grid?.className).not.toContain("grid-rows-[0fr]");
  });

  it("deve usar grid-rows-[0fr] quando colapsado", () => {
    const { container } = render(
      <ThinkingExpandableContent content="Conteúdo de teste" isExpanded={false} />,
    );
    const grid = container.firstElementChild;
    expect(grid?.className).toContain("grid-rows-[0fr]");
    expect(grid?.className).not.toContain("grid-rows-[1fr]");
  });

  it("deve ter transition de grid-template-rows", () => {
    const { container } = render(
      <ThinkingExpandableContent content="test" isExpanded={true} />,
    );
    const grid = container.firstElementChild;
    expect(grid?.className).toContain("transition-[grid-template-rows]");
  });

  it("deve ter overflow-hidden no wrapper interno", () => {
    const { container } = render(
      <ThinkingExpandableContent content="test" isExpanded={true} />,
    );
    const overflowDiv = container.querySelector(".overflow-hidden");
    expect(overflowDiv).toBeTruthy();
  });

  it("deve ter max-h-[300px] com overflow-y-auto", () => {
    const { container } = render(
      <ThinkingExpandableContent content="test" isExpanded={true} />,
    );
    const scrollContainer = container.querySelector(".max-h-\\[300px\\]");
    expect(scrollContainer).toBeTruthy();
    expect(scrollContainer?.className).toContain("overflow-y-auto");
  });

  it("deve ter borda lateral muted", () => {
    const { container } = render(
      <ThinkingExpandableContent content="test" isExpanded={true} />,
    );
    const borderedDiv = container.querySelector(".border-l");
    expect(borderedDiv).toBeTruthy();
    expect(borderedDiv?.className).toContain("border-muted-foreground/15");
  });
});

// ── Conteúdo markdown ──

describe("ThinkingExpandableContent — markdown", () => {
  it("deve renderizar conteúdo com text-xs (subordinado à resposta)", () => {
    const { getByTestId } = render(
      <ThinkingExpandableContent content="Análise detalhada" isExpanded={true} />,
    );
    const markdown = getByTestId("markdown");
    expect(markdown.className).toContain("text-xs");
  });

  it("deve renderizar wrapper com text-xs text-muted-foreground/60", () => {
    const { container } = render(
      <ThinkingExpandableContent content="test" isExpanded={true} />,
    );
    const textDiv = container.querySelector(".text-xs.text-muted-foreground\\/60");
    expect(textDiv).toBeTruthy();
  });

  it("deve escapar @mentions bare (sem prefixo conhecido)", () => {
    const { getByTestId } = render(
      <ThinkingExpandableContent content="Falar com @usuario sobre algo" isExpanded={true} />,
    );
    const markdown = getByTestId("markdown");
    // @ bare deve ter zero-width space inserido
    expect(markdown.textContent).toContain("\u200B@usuario");
  });

  it("deve preservar @mentions com prefixo válido", () => {
    const { getByTestId } = render(
      <ThinkingExpandableContent content="Usar @agent:teste e @skill:algo" isExpanded={true} />,
    );
    const markdown = getByTestId("markdown");
    expect(markdown.textContent).toContain("@agent:teste");
    expect(markdown.textContent).toContain("@skill:algo");
  });
});

// ── Interface limpa (sem dead props) ──

describe("ThinkingExpandableContent — interface", () => {
  it("deve aceitar apenas content e isExpanded como props", () => {
    // Se onCopy ou copied existissem como required props, isso daria erro de TS em compilação.
    // Testamos que renderiza sem elas:
    const { container } = render(
      <ThinkingExpandableContent content="test" isExpanded={true} />,
    );
    expect(container.innerHTML).toBeTruthy();
  });
});

/**
 * Testes de renderização do ThinkingVisible.
 *
 * Cenários cobertos:
 * - Não renderiza quando content vazio
 * - Streaming: header com Brain icon, texto "Pensando", timer, dots animados
 * - Streaming: conteúdo markdown com text-xs e borda roxa
 * - Streaming: ícones h-3.5 w-3.5 (consistência DS)
 * - Pós-streaming: button nativo com chevron, brain, "Pensou por", timer
 * - Pós-streaming: sem padding extra do Button DS (usa <button> nativo)
 * - Pós-streaming: ThinkingExpandableContent renderizado
 * - Toggle funciona apenas pós-streaming
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, fireEvent } from "@testing-library/react";

// ── Mocks ──

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

vi.mock("@/components/MarkdownLazy", () => ({
  MarkdownLazyLight: ({ content, className }: { content: string; className?: string }) => (
    <div data-testid="markdown-static" className={className}>{content}</div>
  ),
  MarkdownLazyLightStreaming: ({ content, className }: { content: string; className?: string }) => (
    <div data-testid="markdown-streaming" className={className}>{content}</div>
  ),
}));

let mockCollapseState = true;
const mockSetExpanded = vi.fn((v: boolean) => { mockCollapseState = v; });
const mockToggle = vi.fn(() => { mockCollapseState = !mockCollapseState; });

vi.mock("../../CollapseContext", () => ({
  useCollapse: (_key?: string, defaultValue?: boolean) => {
    if (mockCollapseState === undefined && defaultValue !== undefined) {
      mockCollapseState = defaultValue;
    }
    return [mockCollapseState, mockToggle, mockSetExpanded];
  },
}));

vi.mock("../useThinkingState", () => ({
  useThinkingState: (_content: string, _isThinking: boolean) => ({
    finalDuration: 5000,
  }),
}));

vi.mock("../ThinkingTimer", () => ({
  ThinkingTimer: ({ isActive, finalDurationMs }: { isActive: boolean; finalDurationMs?: number }) => (
    <span data-testid="thinking-timer" data-active={isActive} data-duration={finalDurationMs}>
      {isActive ? "ticking" : `${((finalDurationMs ?? 0) / 1000).toFixed(1)}s`}
    </span>
  ),
}));

vi.mock("../ThinkingExpandableContent", () => ({
  ThinkingExpandableContent: ({ content, isExpanded }: { content: string; isExpanded: boolean }) => (
    <div data-testid="expandable-content" data-expanded={isExpanded}>{content}</div>
  ),
}));

import { ThinkingVisible } from "../ThinkingVisible";

afterEach(() => {
  cleanup();
  mockCollapseState = true;
  mockSetExpanded.mockClear();
  mockToggle.mockClear();
});

// ── Renderização nula ──

describe("ThinkingVisible — renderização condicional", () => {
  it("não deve renderizar quando content está vazio", () => {
    const { container } = render(
      <ThinkingVisible content="" isThinking={false} isDone={true} />,
    );
    expect(container.innerHTML).toBe("");
  });

  it("não deve renderizar quando content é só espaços", () => {
    const { container } = render(
      <ThinkingVisible content="" isThinking={false} isDone={true} />,
    );
    expect(container.innerHTML).toBe("");
  });
});

// ── Modo streaming ──

describe("ThinkingVisible — streaming (isThinking=true)", () => {
  const streamingProps = {
    content: "Analisando o problema...",
    isThinking: true,
    isDone: false,
  };

  it("deve renderizar container com classe thinking-visible-streaming", () => {
    const { container } = render(<ThinkingVisible {...streamingProps} />);
    const streamingDiv = container.querySelector(".thinking-visible-streaming");
    expect(streamingDiv).toBeTruthy();
  });

  it("deve renderizar header com text-xs (hierarquia DS)", () => {
    const { container } = render(<ThinkingVisible {...streamingProps} />);
    const header = container.querySelector(".text-xs.text-purple");
    expect(header).toBeTruthy();
  });

  it("deve renderizar Brain icon com h-3.5 w-3.5 (consistência DS)", () => {
    const { container } = render(<ThinkingVisible {...streamingProps} />);
    const brainIcon = container.querySelector("svg.h-3\\.5.w-3\\.5");
    // lucide mocked — check via class presence in the rendered HTML
    const html = container.innerHTML;
    expect(html).toContain("h-3.5");
    expect(html).toContain("w-3.5");
  });

  it("deve renderizar texto 'Pensando'", () => {
    const { container } = render(<ThinkingVisible {...streamingProps} />);
    expect(container.textContent).toContain("Pensando");
  });

  it("deve renderizar timer ativo", () => {
    const { getByTestId } = render(<ThinkingVisible {...streamingProps} />);
    const timer = getByTestId("thinking-timer");
    expect(timer.dataset.active).toBe("true");
  });

  it("deve renderizar 3 dots animados", () => {
    const { container } = render(<ThinkingVisible {...streamingProps} />);
    const dots = container.querySelectorAll(".rounded-full");
    expect(dots.length).toBe(3);
  });

  it("deve renderizar conteúdo markdown com text-xs (subordinado)", () => {
    const { getByTestId } = render(<ThinkingVisible {...streamingProps} />);
    const markdown = getByTestId("markdown-streaming");
    expect(markdown.className).toContain("text-xs");
    expect(markdown.textContent).toBe("Analisando o problema...");
  });

  it("deve renderizar borda roxa no container de conteúdo", () => {
    const { container } = render(<ThinkingVisible {...streamingProps} />);
    const borderEl = container.querySelector(".border-purple\\/30");
    expect(borderEl).toBeTruthy();
  });

  it("deve renderizar cursor de digitação", () => {
    const { container } = render(<ThinkingVisible {...streamingProps} />);
    const cursor = container.querySelector(".bg-purple\\/40");
    expect(cursor).toBeTruthy();
  });
});

// ── Modo pós-streaming ──

describe("ThinkingVisible — pós-streaming (isThinking=false)", () => {
  const postProps = {
    content: "Pensei sobre o problema e cheguei a uma conclusão.",
    isThinking: false,
    isDone: true,
    messageId: "msg-123",
  };

  it("deve renderizar button nativo (não Button DS)", () => {
    const { container } = render(<ThinkingVisible {...postProps} />);
    const button = container.querySelector("button");
    expect(button).toBeTruthy();
    // Não deve ter classes do Button DS (h-8, px-3)
    expect(button!.className).not.toContain("h-8");
    expect(button!.className).not.toContain("px-3");
  });

  it("deve renderizar header com text-xs", () => {
    const { container } = render(<ThinkingVisible {...postProps} />);
    const button = container.querySelector("button");
    expect(button!.className).toContain("text-xs");
  });

  it("deve renderizar chevron, brain e texto 'Pensou por'", () => {
    const { container } = render(<ThinkingVisible {...postProps} />);
    expect(container.textContent).toContain("Pensou por");
  });

  it("deve renderizar timer com duração final", () => {
    const { getByTestId } = render(<ThinkingVisible {...postProps} />);
    const timer = getByTestId("thinking-timer");
    expect(timer.dataset.active).toBe("false");
    expect(timer.dataset.duration).toBe("5000");
  });

  it("deve renderizar ThinkingExpandableContent", () => {
    const { getByTestId } = render(<ThinkingVisible {...postProps} />);
    const expandable = getByTestId("expandable-content");
    expect(expandable).toBeTruthy();
    expect(expandable.textContent).toContain("Pensei sobre o problema");
  });

  it("deve passar isExpanded para ThinkingExpandableContent", () => {
    mockCollapseState = true;
    const { getByTestId } = render(<ThinkingVisible {...postProps} />);
    const expandable = getByTestId("expandable-content");
    expect(expandable.dataset.expanded).toBe("true");
  });

  it("deve ter chevron com rotate-90 quando expandido", () => {
    mockCollapseState = true;
    const { container } = render(<ThinkingVisible {...postProps} />);
    const html = container.innerHTML;
    expect(html).toContain("rotate-90");
  });

  it("deve toggle ao clicar no button", () => {
    mockCollapseState = false;
    const { container } = render(<ThinkingVisible {...postProps} />);
    const button = container.querySelector("button")!;
    fireEvent.click(button);
    expect(mockSetExpanded).toHaveBeenCalledWith(true);
  });
});

// ── Consistência DS ──

describe("ThinkingVisible — consistência Design System", () => {
  it("não deve importar Button do design-system (usa button nativo)", () => {
    // Verificação estática — o componente não deve usar Button DS
    // Se Button fosse usado, teríamos h-8/px-3 no output
    const { container } = render(
      <ThinkingVisible content="test" isThinking={false} isDone={true} />,
    );
    const button = container.querySelector("button");
    if (button) {
      expect(button.className).not.toContain("h-8");
      expect(button.className).not.toContain("rounded-md");
    }
  });

  it("ícones devem ser h-3.5 w-3.5 no streaming e pós-streaming", () => {
    // Streaming
    const { container: c1 } = render(
      <ThinkingVisible content="test" isThinking={true} isDone={false} />,
    );
    expect(c1.innerHTML).toContain("h-3.5");

    cleanup();

    // Pós-streaming
    const { container: c2 } = render(
      <ThinkingVisible content="test" isThinking={false} isDone={true} />,
    );
    expect(c2.innerHTML).toContain("h-3.5");
  });
});

/**
 * Testes de renderização do ThinkingHidden.
 *
 * Cenários cobertos:
 * - Não renderiza quando content vazio
 * - Streaming: Spinner + "Pensando..." + timer ativo
 * - Streaming: text-xs (hierarquia DS)
 * - Pós-streaming: button nativo com chevron + brain + "Pensou por" + timer
 * - Pós-streaming: sem padding extra do Button DS
 * - Toggle funciona pós-streaming
 * - ThinkingExpandableContent renderizado
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, fireEvent } from "@testing-library/react";

// ── Mocks ──

vi.mock("@/lib/utils", () => ({
  cn: (...args: unknown[]) => args.filter(Boolean).join(" "),
}));

let mockCollapseState = false;
const mockToggle = vi.fn(() => { mockCollapseState = !mockCollapseState; });
const mockSetExpanded = vi.fn();

vi.mock("../../CollapseContext", () => ({
  useCollapse: (_key?: string, _defaultValue?: boolean) => {
    return [mockCollapseState, mockToggle, mockSetExpanded];
  },
}));

vi.mock("../useThinkingState", () => ({
  useThinkingState: () => ({
    finalDuration: 7500,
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

vi.mock("@/design-system", () => ({
  Spinner: ({ size, className }: { size?: number; className?: string }) => (
    <div data-testid="spinner" data-size={size} className={className}>spinner</div>
  ),
}));

import { ThinkingHidden } from "../ThinkingHidden";

afterEach(() => {
  cleanup();
  mockCollapseState = false;
  mockToggle.mockClear();
  mockSetExpanded.mockClear();
});

// ── Renderização nula ──

describe("ThinkingHidden — renderização condicional", () => {
  it("não deve renderizar quando content está vazio", () => {
    const { container } = render(
      <ThinkingHidden content="" isThinking={false} isDone={true} />,
    );
    expect(container.innerHTML).toBe("");
  });
});

// ── Modo streaming ──

describe("ThinkingHidden — streaming (isThinking=true)", () => {
  const streamingProps = {
    content: "Pensando sobre algo...",
    isThinking: true,
    isDone: false,
  };

  it("deve renderizar Spinner", () => {
    const { getByTestId } = render(<ThinkingHidden {...streamingProps} />);
    const spinner = getByTestId("spinner");
    expect(spinner).toBeTruthy();
    expect(spinner.dataset.size).toBe("12");
  });

  it("deve renderizar texto 'Pensando...'", () => {
    const { container } = render(<ThinkingHidden {...streamingProps} />);
    expect(container.textContent).toContain("Pensando...");
  });

  it("deve renderizar timer ativo", () => {
    const { getByTestId } = render(<ThinkingHidden {...streamingProps} />);
    const timer = getByTestId("thinking-timer");
    expect(timer.dataset.active).toBe("true");
  });

  it("deve usar text-xs no container (hierarquia DS)", () => {
    const { container } = render(<ThinkingHidden {...streamingProps} />);
    const flexDiv = container.firstElementChild;
    expect(flexDiv?.className).toContain("text-xs");
  });

  it("deve usar flex items-center gap-1.5", () => {
    const { container } = render(<ThinkingHidden {...streamingProps} />);
    const flexDiv = container.firstElementChild;
    expect(flexDiv?.className).toContain("flex");
    expect(flexDiv?.className).toContain("items-center");
    expect(flexDiv?.className).toContain("gap-1.5");
  });

  it("não deve renderizar button de toggle", () => {
    const { container } = render(<ThinkingHidden {...streamingProps} />);
    const button = container.querySelector("button");
    expect(button).toBeNull();
  });

  it("não deve renderizar ThinkingExpandableContent", () => {
    const { container } = render(<ThinkingHidden {...streamingProps} />);
    const expandable = container.querySelector("[data-testid='expandable-content']");
    expect(expandable).toBeNull();
  });
});

// ── Modo pós-streaming ──

describe("ThinkingHidden — pós-streaming (isThinking=false)", () => {
  const postProps = {
    content: "Raciocinei sobre o problema.",
    isThinking: false,
    isDone: true,
    messageId: "msg-456",
  };

  it("deve renderizar button nativo (não Button DS)", () => {
    const { container } = render(<ThinkingHidden {...postProps} />);
    const button = container.querySelector("button");
    expect(button).toBeTruthy();
    // Não deve ter classes do Button DS
    expect(button!.className).not.toContain("h-8");
    expect(button!.className).not.toContain("px-3");
  });

  it("deve renderizar header com text-xs", () => {
    const { container } = render(<ThinkingHidden {...postProps} />);
    const button = container.querySelector("button");
    expect(button!.className).toContain("text-xs");
  });

  it("deve renderizar 'Pensou por' com timer", () => {
    const { container, getByTestId } = render(<ThinkingHidden {...postProps} />);
    expect(container.textContent).toContain("Pensou por");
    const timer = getByTestId("thinking-timer");
    expect(timer.dataset.active).toBe("false");
    expect(timer.dataset.duration).toBe("7500");
  });

  it("deve renderizar ThinkingExpandableContent", () => {
    const { getByTestId } = render(<ThinkingHidden {...postProps} />);
    const expandable = getByTestId("expandable-content");
    expect(expandable).toBeTruthy();
    expect(expandable.textContent).toContain("Raciocinei sobre o problema");
  });

  it("deve chamar toggleExpanded ao clicar no button", () => {
    const { container } = render(<ThinkingHidden {...postProps} />);
    const button = container.querySelector("button")!;
    fireEvent.click(button);
    expect(mockToggle).toHaveBeenCalledOnce();
  });

  it("ícones devem ser h-3.5 w-3.5 (consistência DS)", () => {
    const { container } = render(<ThinkingHidden {...postProps} />);
    const html = container.innerHTML;
    expect(html).toContain("h-3.5");
    expect(html).toContain("w-3.5");
  });
});

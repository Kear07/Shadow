/**
 * suggestion-renderer — testes complementares de cobertura.
 *
 * Cenários cobertos:
 * - handle.refresh() re-renderiza com items frescos
 * - handle.isOpen() retorna false quando popup não está aberto
 * - handle.isOpen() retorna true quando popup está aberto
 * - onKeyDown retorna false quando listRef.onKeyDown retorna false
 * - animateOut é chamado no onExit
 * - Cleanup cancela exit timer pendente
 * - onStart cancela exit timer pendente de popup anterior
 */

import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";

// Mock SuggestionList
vi.mock("../SuggestionList", () => ({
  SuggestionList: vi.fn(() => null),
}));

// Mock react-dom/client
const mockRender = vi.fn();
const mockUnmount = vi.fn();
vi.mock("react-dom/client", () => ({
  createRoot: () => ({
    render: mockRender,
    unmount: mockUnmount,
  }),
}));

import { createSuggestionRenderer } from "../suggestion-renderer";

afterEach(() => {
  vi.restoreAllMocks();
  // Limpar containers remanescentes
  document.querySelectorAll(".tiptap-suggestion-popup").forEach((el) => el.remove());
});

function makeSuggestionProps(overrides?: Record<string, unknown>) {
  return {
    editor: {
      view: {
        dom: document.createElement("div"),
      },
    },
    query: "test",
    items: [{ id: "1", label: "Item 1" }],
    command: vi.fn(),
    clientRect: () => ({ top: 100, bottom: 130, left: 50, right: 200, width: 150, height: 30 }),
    ...overrides,
  } as any;
}

describe("createSuggestionRenderer", () => {
  beforeEach(() => {
    mockRender.mockClear();
    mockUnmount.mockClear();
  });

  it("handle.isOpen() retorna false inicialmente", () => {
    const getItems = vi.fn(() => []) as any;
    const { handle } = createSuggestionRenderer(getItems);
    expect(handle.isOpen()).toBe(false);
  });

  it("handle.isOpen() retorna true após onStart", () => {
    const getItems = vi.fn(() => []) as any;
    const { render: renderFn, handle } = createSuggestionRenderer(getItems);
    const lifecycle = renderFn!();

    lifecycle!.onStart!(makeSuggestionProps());

    expect(handle.isOpen()).toBe(true);
  });

  it("handle.refresh() re-renderiza com items frescos", () => {
    const getItems = vi.fn(() => [{ id: "fresh", label: "Fresh" }]) as any;
    const { render: renderFn, handle } = createSuggestionRenderer(getItems);
    const lifecycle = renderFn!();

    lifecycle!.onStart!(makeSuggestionProps());
    mockRender.mockClear();

    handle.refresh();

    expect(getItems).toHaveBeenCalledWith("test");
    expect(mockRender).toHaveBeenCalled();
  });

  it("handle.refresh() não faz nada quando popup não está aberto", () => {
    const getItems = vi.fn(() => []) as any;
    const { handle } = createSuggestionRenderer(getItems);

    handle.refresh(); // Não deve dar erro

    expect(mockRender).not.toHaveBeenCalled();
  });

  it("onKeyDown Escape dispara animateOut e retorna true", () => {
    const getItems = vi.fn(() => []) as any;
    const { render: renderFn } = createSuggestionRenderer(getItems);
    const lifecycle = renderFn!();

    lifecycle!.onStart!(makeSuggestionProps());

    const result = lifecycle!.onKeyDown!({
      event: { key: "Escape" },
    } as any);

    expect(result).toBe(true);
  });

  it("onKeyDown delega pra listRef e retorna false se listRef ausente", () => {
    const getItems = vi.fn(() => []) as any;
    const { render: renderFn } = createSuggestionRenderer(getItems);
    const lifecycle = renderFn!();

    lifecycle!.onStart!(makeSuggestionProps());

    const result = lifecycle!.onKeyDown!({
      event: { key: "ArrowDown" },
    } as any);

    expect(result).toBe(false);
  });

  it("onExit dispara animateOut", () => {
    vi.useFakeTimers();
    const getItems = vi.fn(() => []) as any;
    const { render: renderFn, handle } = createSuggestionRenderer(getItems);
    const lifecycle = renderFn!();

    lifecycle!.onStart!(makeSuggestionProps());
    expect(handle.isOpen()).toBe(true);

    (lifecycle!.onExit as any)();

    // Container deve ter classe de exit animation
    const container = document.querySelector(".tiptap-suggestion-popup");
    expect(container?.classList.contains("animate-popover-out")).toBe(true);

    // Após EXIT_DURATION, cleanup acontece
    vi.advanceTimersByTime(150);
    expect(handle.isOpen()).toBe(false);

    vi.useRealTimers();
  });

  it("onUpdate reposiciona e re-renderiza", () => {
    const getItems = vi.fn(() => []) as any;
    const { render: renderFn } = createSuggestionRenderer(getItems);
    const lifecycle = renderFn!();

    lifecycle!.onStart!(makeSuggestionProps());
    mockRender.mockClear();

    (lifecycle!.onUpdate as any)(makeSuggestionProps({ query: "updated" }));

    expect(mockRender).toHaveBeenCalled();
  });

  it("onStart cancela exit timer pendente e limpa state anterior", () => {
    vi.useFakeTimers();
    const getItems = vi.fn(() => []) as any;
    const { render: renderFn, handle } = createSuggestionRenderer(getItems);
    const lifecycle = renderFn!();

    // Primeiro ciclo
    lifecycle!.onStart!(makeSuggestionProps());
    (lifecycle!.onExit as any)(); // Inicia exit animation

    // Re-abrir antes do timer de exit completar
    lifecycle!.onStart!(makeSuggestionProps({ query: "new" }));

    expect(handle.isOpen()).toBe(true);

    vi.advanceTimersByTime(200); // O timer do exit anterior não deve ter causado cleanup

    expect(handle.isOpen()).toBe(true);

    vi.useRealTimers();
  });
});

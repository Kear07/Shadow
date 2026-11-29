/**
 * Testes do hook useOffscreenPause.
 *
 * Valida que o hook:
 * - Cria IntersectionObserver com root e rootMargin corretos
 * - Observa elementos que batem com o selector
 * - Adiciona classe "offscreen" quando elementos saem do viewport
 * - Remove classe "offscreen" quando elementos entram no viewport
 * - Lida com mutações no DOM (elementos adicionados/removidos)
 * - Faz cleanup no unmount (disconnect, remove classes)
 * - Respeita o flag enabled
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, cleanup } from "@testing-library/react";
import { createRef } from "react";

// ── Mock IntersectionObserver ──
type IOCallback = (entries: Partial<IntersectionObserverEntry>[]) => void;

let ioCallback: IOCallback;
let ioRoot: Element | null;
let ioOptions: IntersectionObserverInit;
const ioObserved = new Set<Element>();
const ioDisconnect = vi.fn();
const ioUnobserve = vi.fn((el: Element) => ioObserved.delete(el));

class MockIntersectionObserver {
  static readonly instances: MockIntersectionObserver[] = [];
  constructor(cb: IOCallback, opts: IntersectionObserverInit) {
    ioCallback = cb;
    ioRoot = opts?.root as Element | null;
    ioOptions = opts;
    MockIntersectionObserver.instances.push(this);
  }
  observe = vi.fn((el: Element) => ioObserved.add(el));
  unobserve = ioUnobserve;
  disconnect = ioDisconnect;
  takeRecords = vi.fn();
}

// ── Mock MutationObserver ──
type MOCallback = (mutations: MutationRecord[]) => void;
let moCallback: MOCallback;
const moDisconnect = vi.fn();

class MockMutationObserver {
  static readonly instances: MockMutationObserver[] = [];
  constructor(cb: MOCallback) {
    moCallback = cb;
    MockMutationObserver.instances.push(this);
  }
  observe = vi.fn();
  disconnect = moDisconnect;
  takeRecords = vi.fn();
}

// Install mocks
vi.stubGlobal("IntersectionObserver", MockIntersectionObserver);
vi.stubGlobal("MutationObserver", MockMutationObserver);

import { useOffscreenPause } from "../useOffscreenPause";

function createScrollContainer(...childTestIds: string[]): HTMLDivElement {
  const container = document.createElement("div");
  for (const id of childTestIds) {
    const child = document.createElement("div");
    child.setAttribute("data-testid", id);
    container.appendChild(child);
  }
  document.body.appendChild(container);
  return container;
}

describe("useOffscreenPause", () => {
  beforeEach(() => {
    ioObserved.clear();
    ioDisconnect.mockClear();
    ioUnobserve.mockClear();
    moDisconnect.mockClear();
    MockIntersectionObserver.instances.length = 0;
    MockMutationObserver.instances.length = 0;
  });

  afterEach(() => {
    cleanup();
    document.body.innerHTML = "";
  });

  it("deve criar IntersectionObserver com scroll container como root", () => {
    const container = createScrollContainer("agent-card-1", "agent-card-2");
    const ref = createRef<HTMLDivElement>();
    (ref as { current: HTMLDivElement }).current = container;

    renderHook(() => useOffscreenPause(ref, '[data-testid^="agent-card-"]'));

    expect(MockIntersectionObserver.instances.length).toBeGreaterThan(0);
    expect(ioRoot).toBe(container);
  });

  it("deve usar rootMargin de 50px pra ativação antecipada", () => {
    const container = createScrollContainer("agent-card-1");
    const ref = createRef<HTMLDivElement>();
    (ref as { current: HTMLDivElement }).current = container;

    renderHook(() => useOffscreenPause(ref, '[data-testid^="agent-card-"]'));

    expect(ioOptions.rootMargin).toBe("50px 0px");
  });

  it("deve observar todos os elementos que batem com o selector", () => {
    const container = createScrollContainer("agent-card-1", "agent-card-2", "agent-card-3");
    const ref = createRef<HTMLDivElement>();
    (ref as { current: HTMLDivElement }).current = container;

    renderHook(() => useOffscreenPause(ref, '[data-testid^="agent-card-"]'));

    expect(ioObserved.size).toBe(3);
  });

  it("não deve observar elementos que não batem com o selector", () => {
    const container = createScrollContainer("agent-card-1", "other-thing");
    const ref = createRef<HTMLDivElement>();
    (ref as { current: HTMLDivElement }).current = container;

    renderHook(() => useOffscreenPause(ref, '[data-testid^="agent-card-"]'));

    expect(ioObserved.size).toBe(1);
  });

  it("deve adicionar classe offscreen quando elemento sai do viewport", () => {
    const container = createScrollContainer("agent-card-1");
    const ref = createRef<HTMLDivElement>();
    (ref as { current: HTMLDivElement }).current = container;

    renderHook(() => useOffscreenPause(ref, '[data-testid^="agent-card-"]'));

    const card = container.querySelector('[data-testid="agent-card-1"]')!;
    ioCallback([{ target: card, isIntersecting: false }]);

    expect(card.classList.contains("offscreen")).toBe(true);
  });

  it("deve remover classe offscreen quando elemento entra no viewport", () => {
    const container = createScrollContainer("agent-card-1");
    const ref = createRef<HTMLDivElement>();
    (ref as { current: HTMLDivElement }).current = container;

    renderHook(() => useOffscreenPause(ref, '[data-testid^="agent-card-"]'));

    const card = container.querySelector('[data-testid="agent-card-1"]')!;

    // First leave viewport
    ioCallback([{ target: card, isIntersecting: false }]);
    expect(card.classList.contains("offscreen")).toBe(true);

    // Then re-enter viewport
    ioCallback([{ target: card, isIntersecting: true }]);
    expect(card.classList.contains("offscreen")).toBe(false);
  });

  it("deve lidar com múltiplas entries num único callback", () => {
    const container = createScrollContainer("agent-card-1", "agent-card-2", "agent-card-3");
    const ref = createRef<HTMLDivElement>();
    (ref as { current: HTMLDivElement }).current = container;

    renderHook(() => useOffscreenPause(ref, '[data-testid^="agent-card-"]'));

    const cards = container.querySelectorAll('[data-testid^="agent-card-"]');

    ioCallback([
      { target: cards[0], isIntersecting: false },
      { target: cards[1], isIntersecting: true },
      { target: cards[2], isIntersecting: false },
    ]);

    expect(cards[0].classList.contains("offscreen")).toBe(true);
    expect(cards[1].classList.contains("offscreen")).toBe(false);
    expect(cards[2].classList.contains("offscreen")).toBe(true);
  });

  it("deve observar novos elementos adicionados via mutação no DOM", () => {
    const container = createScrollContainer("agent-card-1");
    const ref = createRef<HTMLDivElement>();
    (ref as { current: HTMLDivElement }).current = container;

    renderHook(() => useOffscreenPause(ref, '[data-testid^="agent-card-"]'));

    expect(ioObserved.size).toBe(1);

    // Simulate adding a new card to the DOM
    const newCard = document.createElement("div");
    newCard.setAttribute("data-testid", "agent-card-2");
    container.appendChild(newCard);

    // Trigger MutationObserver callback
    moCallback([] as MutationRecord[]);

    expect(ioObserved.size).toBe(2);
  });

  it("deve parar de observar elementos removidos via mutação no DOM", () => {
    const container = createScrollContainer("agent-card-1", "agent-card-2");
    const ref = createRef<HTMLDivElement>();
    (ref as { current: HTMLDivElement }).current = container;

    renderHook(() => useOffscreenPause(ref, '[data-testid^="agent-card-"]'));

    expect(ioObserved.size).toBe(2);

    // Remove one card
    const card1 = container.querySelector('[data-testid="agent-card-1"]')!;
    card1.classList.add("offscreen"); // simulate it was offscreen
    container.removeChild(card1);

    // Trigger MutationObserver callback
    moCallback([] as MutationRecord[]);

    expect(ioObserved.size).toBe(1);
    // Removed element should have offscreen class cleaned up
    expect(card1.classList.contains("offscreen")).toBe(false);
    expect(ioUnobserve).toHaveBeenCalled();
  });

  it("deve fazer cleanup no unmount: disconnect observers e remover classes offscreen", () => {
    const container = createScrollContainer("agent-card-1", "agent-card-2");
    const ref = createRef<HTMLDivElement>();
    (ref as { current: HTMLDivElement }).current = container;

    const { unmount } = renderHook(() =>
      useOffscreenPause(ref, '[data-testid^="agent-card-"]'),
    );

    // Mark one as offscreen
    const card1 = container.querySelector('[data-testid="agent-card-1"]')!;
    ioCallback([{ target: card1, isIntersecting: false }]);
    expect(card1.classList.contains("offscreen")).toBe(true);

    unmount();

    expect(ioDisconnect).toHaveBeenCalled();
    expect(moDisconnect).toHaveBeenCalled();
    // offscreen class should be removed on cleanup
    expect(card1.classList.contains("offscreen")).toBe(false);
  });

  it("não deve criar observers quando enabled=false", () => {
    const container = createScrollContainer("agent-card-1");
    const ref = createRef<HTMLDivElement>();
    (ref as { current: HTMLDivElement }).current = container;

    const ioBefore = MockIntersectionObserver.instances.length;
    const moBefore = MockMutationObserver.instances.length;

    renderHook(() => useOffscreenPause(ref, '[data-testid^="agent-card-"]', false));

    expect(MockIntersectionObserver.instances.length).toBe(ioBefore);
    expect(MockMutationObserver.instances.length).toBe(moBefore);
  });

  it("não deve criar observers quando ref é null", () => {
    const ref = createRef<HTMLDivElement>();

    const ioBefore = MockIntersectionObserver.instances.length;
    const moBefore = MockMutationObserver.instances.length;

    renderHook(() => useOffscreenPause(ref, '[data-testid^="agent-card-"]'));

    expect(MockIntersectionObserver.instances.length).toBe(ioBefore);
    expect(MockMutationObserver.instances.length).toBe(moBefore);
  });

  it("deve usar selector padrão ':scope > *' quando não informado", () => {
    const container = document.createElement("div");
    const child1 = document.createElement("div");
    const child2 = document.createElement("div");
    container.appendChild(child1);
    container.appendChild(child2);
    document.body.appendChild(container);

    const ref = createRef<HTMLDivElement>();
    (ref as { current: HTMLDivElement }).current = container;

    renderHook(() => useOffscreenPause(ref));

    // Should observe both direct children
    expect(ioObserved.size).toBe(2);
  });
});

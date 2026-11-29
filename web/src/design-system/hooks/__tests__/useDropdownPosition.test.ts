/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useDropdownPosition } from '../useDropdownPosition';

// ─── Mocks ─────────────────────────────────────────────────────────

let roInstances: MockResizeObserver[] = [];

class MockResizeObserver {
  callback: ResizeObserverCallback;
  observe = vi.fn();
  disconnect = vi.fn();
  unobserve = vi.fn();
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
    roInstances.push(this);
  }
}

beforeEach(() => {
  roInstances = [];
  vi.stubGlobal('ResizeObserver', MockResizeObserver);
  // Viewport padrão
  vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(800);
  vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(1200);
});

function createMockRef(rect: Partial<DOMRect> = {}) {
  const el = document.createElement('div');
  el.getBoundingClientRect = () => ({
    top: 100,
    bottom: 140,
    left: 50,
    right: 200,
    width: 150,
    height: 40,
    x: 50,
    y: 100,
    toJSON: () => ({}),
    ...rect,
  });
  return { current: el };
}

function createPanelRef(dims: { offsetHeight?: number; offsetWidth?: number } = {}) {
  const el = document.createElement('div');
  Object.defineProperty(el, 'offsetHeight', { value: dims.offsetHeight ?? 200 });
  Object.defineProperty(el, 'offsetWidth', { value: dims.offsetWidth ?? 240 });
  return { current: el };
}

// ─── Testes ────────────────────────────────────────────────────────

describe('useDropdownPosition', () => {
  it('retorna style com top/left para placement bottom-start (default)', () => {
    const triggerRef = createMockRef();
    const panelRef = createPanelRef();

    const { result } = renderHook(() =>
      useDropdownPosition(triggerRef, panelRef),
    );

    // rect.bottom=140, gap=4 → top=144
    // rect.left=50 → left=50
    expect(result.current.style.top).toBe(144);
    expect(result.current.style.left).toBe(50);
    expect(result.current.style.bottom).toBeUndefined();
  });

  it('flipa para cima quando não cabe embaixo', () => {
    // Trigger perto do fundo: bottom=750, top=710
    const triggerRef = createMockRef({
      top: 710,
      bottom: 750,
      left: 50,
      right: 200,
    });
    const panelRef = createPanelRef({ offsetHeight: 200 });

    // vh=800, spaceBelow = 800 - 750 - 8 - 4 = 38 < 200
    // spaceAbove = 710 - 8 - 4 = 698 > 38
    const { result } = renderHook(() =>
      useDropdownPosition(triggerRef, panelRef),
    );

    // openUp=true → bottom = vh - rect.top + gap = 800 - 710 + 4 = 94
    expect(result.current.style.bottom).toBe(94);
    expect(result.current.style.top).toBeUndefined();
  });

  it('flipa horizontal quando overflow na direita', () => {
    // Trigger no canto direito
    const triggerRef = createMockRef({
      top: 100,
      bottom: 140,
      left: 1050,
      right: 1190,
    });
    const panelRef = createPanelRef({ offsetWidth: 240 });

    // vw=1200, left=1050, 1050+240+8=1298 > 1200 → flip to end: left = 1190 - 240 = 950
    const { result } = renderHook(() =>
      useDropdownPosition(triggerRef, panelRef, { placement: 'bottom-start' }),
    );

    expect(result.current.style.left).toBe(950);
  });

  it('respeita opção gap customizado', () => {
    const triggerRef = createMockRef();
    const panelRef = createPanelRef();

    const { result } = renderHook(() =>
      useDropdownPosition(triggerRef, panelRef, { gap: 12 }),
    );

    // rect.bottom=140, gap=12 → top=152
    expect(result.current.style.top).toBe(152);
  });

  it('recalculate atualiza style', () => {
    const triggerRef = createMockRef();
    const panelRef = createPanelRef();

    const { result } = renderHook(() =>
      useDropdownPosition(triggerRef, panelRef),
    );

    const styleBefore = result.current.style;

    // Mudar posição do trigger
    triggerRef.current.getBoundingClientRect = () => ({
      top: 200,
      bottom: 240,
      left: 100,
      right: 250,
      width: 150,
      height: 40,
      x: 100,
      y: 200,
      toJSON: () => ({}),
    });

    act(() => {
      result.current.recalculate();
    });

    expect(result.current.style.top).toBe(244); // 240 + 4
    expect(result.current.style.left).toBe(100);
    expect(result.current.style).not.toEqual(styleBefore);
  });

  it('retorna style vazio quando trigger ref é null', () => {
    const triggerRef = { current: null };
    const panelRef = createPanelRef();

    const { result } = renderHook(() =>
      useDropdownPosition(triggerRef, panelRef),
    );

    expect(result.current.style).toEqual({});
  });

  it('desconecta ResizeObserver no unmount', () => {
    const triggerRef = createMockRef();
    const panelRef = createPanelRef();

    const { unmount } = renderHook(() =>
      useDropdownPosition(triggerRef, panelRef),
    );

    expect(roInstances.length).toBeGreaterThan(0);
    const lastRo = roInstances[roInstances.length - 1];

    unmount();

    expect(lastRo.disconnect).toHaveBeenCalled();
  });

  it('não cria ResizeObserver quando open=false', () => {
    const triggerRef = createMockRef();
    const panelRef = createPanelRef();
    roInstances = [];

    renderHook(() =>
      useDropdownPosition(triggerRef, panelRef, { open: false }),
    );

    // Nenhum observer criado quando open=false (early return no useLayoutEffect)
    expect(roInstances.length).toBe(0);
  });

  it('placement top-start abre por cima quando cabe', () => {
    const triggerRef = createMockRef({
      top: 400,
      bottom: 440,
      left: 50,
      right: 200,
    });
    const panelRef = createPanelRef({ offsetHeight: 200 });

    // prefersUp=true, spaceAbove = 400 - 8 - 4 = 388 >= 200 → openUp
    const { result } = renderHook(() =>
      useDropdownPosition(triggerRef, panelRef, { placement: 'top-start' }),
    );

    // bottom = vh - rect.top + gap = 800 - 400 + 4 = 404
    expect(result.current.style.bottom).toBe(404);
    expect(result.current.style.top).toBeUndefined();
  });

  it('placement bottom-end alinha pela borda direita', () => {
    const triggerRef = createMockRef({
      top: 100,
      bottom: 140,
      left: 300,
      right: 500,
    });
    const panelRef = createPanelRef({ offsetWidth: 240 });

    // prefersEnd=true → left = rect.right - panelW = 500 - 240 = 260
    const { result } = renderHook(() =>
      useDropdownPosition(triggerRef, panelRef, { placement: 'bottom-end' }),
    );

    expect(result.current.style.left).toBe(260);
  });

  it('placement bottom-end flipa pra start quando cai fora da viewport esquerda', () => {
    const triggerRef = createMockRef({
      top: 100,
      bottom: 140,
      left: 20,
      right: 120,
    });
    const panelRef = createPanelRef({ offsetWidth: 240 });

    // prefersEnd=true → left = 120 - 240 = -120 < margin(8) → flip: left = rect.left = 20
    // clamp: max(8, min(20, 1200-240-8)) = 20
    const { result } = renderHook(() =>
      useDropdownPosition(triggerRef, panelRef, { placement: 'bottom-end' }),
    );

    expect(result.current.style.left).toBe(20);
  });

  it('usa estimatedHeight quando panelRef é null', () => {
    const triggerRef = createMockRef({
      top: 700,
      bottom: 740,
      left: 50,
      right: 200,
    });
    const panelRef = { current: null };

    // panelH = estimatedHeight(320 default), spaceBelow = 800-740-8-4 = 48 < 320
    // spaceAbove = 700-8-4 = 688 > 48 → openUp
    const { result } = renderHook(() =>
      useDropdownPosition(triggerRef, panelRef),
    );

    expect(result.current.style.bottom).toBe(104); // 800 - 700 + 4
    expect(result.current.style.top).toBeUndefined();
  });

  it('clampa left pra viewport margin mínima', () => {
    const triggerRef = createMockRef({
      top: 100,
      bottom: 140,
      left: -10,
      right: 50,
    });
    const panelRef = createPanelRef({ offsetWidth: 240 });

    const { result } = renderHook(() =>
      useDropdownPosition(triggerRef, panelRef, { placement: 'bottom-start' }),
    );

    // left=-10 → clamp: max(8, ...) = 8
    expect(result.current.style.left).toBe(8);
  });

  it('observa o panel com ResizeObserver', () => {
    const triggerRef = createMockRef();
    const panelRef = createPanelRef();

    renderHook(() =>
      useDropdownPosition(triggerRef, panelRef),
    );

    const lastRo = roInstances[roInstances.length - 1];
    expect(lastRo.observe).toHaveBeenCalledWith(panelRef.current);
  });
});

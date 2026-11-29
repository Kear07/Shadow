/**
 * @vitest-environment happy-dom
 *
 * Testes do usePopover — hook de popover com delay show/hide.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { usePopover } from '../usePopover';
import React from 'react';

function createMockRefs() {
  const map = new Map<string, HTMLDivElement>();
  return { current: map } as React.RefObject<Map<string, HTMLDivElement>>;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('usePopover', () => {
  it('deve iniciar com popover fechado', () => {
    const refs = createMockRefs();
    const { result } = renderHook(() => usePopover(refs));

    expect(result.current.popoverSessionId).toBeNull();
    expect(result.current.popoverPos).toBeNull();
  });

  it('deve abrir popover após delay de 400ms', () => {
    const refs = createMockRefs();
    const el = document.createElement('div');
    el.getBoundingClientRect = () => ({
      top: 100, left: 50, right: 200, bottom: 130,
      height: 30, width: 150, x: 50, y: 100, toJSON: () => {},
    });
    refs.current.set('session-1', el);

    const { result } = renderHook(() => usePopover(refs));

    act(() => { result.current.startPopoverTimer('session-1'); });

    // Antes do delay
    expect(result.current.popoverSessionId).toBeNull();

    // Após 400ms
    act(() => { vi.advanceTimersByTime(400); });

    expect(result.current.popoverSessionId).toBe('session-1');
    expect(result.current.popoverPos).toEqual({
      top: 115, // 100 + 30/2
      left: 204, // 200 + 4
    });
  });

  it('deve cancelar popover imediatamente com cancelPopoverNow', () => {
    const refs = createMockRefs();
    const el = document.createElement('div');
    el.getBoundingClientRect = () => ({
      top: 0, left: 0, right: 100, bottom: 50,
      height: 50, width: 100, x: 0, y: 0, toJSON: () => {},
    });
    refs.current.set('s1', el);

    const { result } = renderHook(() => usePopover(refs));

    // Abre
    act(() => { result.current.startPopoverTimer('s1'); });
    act(() => { vi.advanceTimersByTime(400); });
    expect(result.current.popoverSessionId).toBe('s1');

    // Cancela
    act(() => { result.current.cancelPopoverNow(); });
    expect(result.current.popoverSessionId).toBeNull();
    expect(result.current.popoverPos).toBeNull();
  });

  it('deve cancelar popover com delay de 150ms via cancelPopover', () => {
    const refs = createMockRefs();
    const el = document.createElement('div');
    el.getBoundingClientRect = () => ({
      top: 0, left: 0, right: 100, bottom: 50,
      height: 50, width: 100, x: 0, y: 0, toJSON: () => {},
    });
    refs.current.set('s1', el);

    const { result } = renderHook(() => usePopover(refs));

    // Abre
    act(() => { result.current.startPopoverTimer('s1'); });
    act(() => { vi.advanceTimersByTime(400); });
    expect(result.current.popoverSessionId).toBe('s1');

    // Cancela com delay
    act(() => { result.current.cancelPopover(); });
    expect(result.current.popoverSessionId).toBe('s1'); // ainda aberto

    act(() => { vi.advanceTimersByTime(150); });
    expect(result.current.popoverSessionId).toBeNull();
  });

  it('deve cancelar timer de abertura se cancelPopoverNow for chamado antes', () => {
    const refs = createMockRefs();
    const { result } = renderHook(() => usePopover(refs));

    act(() => { result.current.startPopoverTimer('s1'); });
    act(() => { result.current.cancelPopoverNow(); });
    act(() => { vi.advanceTimersByTime(500); });

    expect(result.current.popoverSessionId).toBeNull();
  });

  it('deve cancelar close timer quando novo startPopoverTimer é chamado', () => {
    const refs = createMockRefs();
    const el = document.createElement('div');
    el.getBoundingClientRect = () => ({
      top: 0, left: 0, right: 100, bottom: 50,
      height: 50, width: 100, x: 0, y: 0, toJSON: () => {},
    });
    refs.current.set('s1', el);
    refs.current.set('s2', el);

    const { result } = renderHook(() => usePopover(refs));

    // Abre e depois cancela com delay
    act(() => { result.current.startPopoverTimer('s1'); });
    act(() => { vi.advanceTimersByTime(400); });
    act(() => { result.current.cancelPopover(); });

    // Antes do close timer expirar, inicia novo
    act(() => { vi.advanceTimersByTime(50); });
    act(() => { result.current.startPopoverTimer('s2'); });
    act(() => { vi.advanceTimersByTime(400); });

    // Deve mostrar s2, close timer de s1 foi cancelado
    expect(result.current.popoverSessionId).toBe('s2');
  });

  it('deve setar popoverSessionId mesmo quando elemento não está no mapa', () => {
    const refs = createMockRefs();
    // Não seta elemento no mapa

    const { result } = renderHook(() => usePopover(refs));

    act(() => { result.current.startPopoverTimer('missing'); });
    act(() => { vi.advanceTimersByTime(400); });

    // sessionId é setado, mas pos fica null
    expect(result.current.popoverSessionId).toBe('missing');
    expect(result.current.popoverPos).toBeNull();
  });
});

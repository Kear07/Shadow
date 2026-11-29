/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { usePopoverPosition } from '../usePopoverPosition'

// Mock ResizeObserver — happy-dom não suporta nativamente
class MockResizeObserver {
  callback: ResizeObserverCallback
  observed: Element[] = []
  constructor(callback: ResizeObserverCallback) {
    this.callback = callback
  }
  observe(target: Element) {
    this.observed.push(target)
  }
  unobserve() {}
  disconnect() {
    this.observed = []
  }
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', MockResizeObserver)
})

function mockBoundingRect(
  el: HTMLElement,
  rect: Partial<DOMRect>,
) {
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: 0,
    height: 0,
    x: 0,
    y: 0,
    toJSON: () => ({}),
    ...rect,
  })
}

describe('usePopoverPosition', () => {
  it('deve retornar refs e valores iniciais para placement "bottom-end"', () => {
    const { result } = renderHook(() => usePopoverPosition())

    expect(result.current.triggerRef).toBeDefined()
    expect(result.current.panelRef).toBeDefined()
    expect(result.current.opensUp).toBe(false) // bottom → não abre pra cima
    expect(result.current.opensLeft).toBe(true) // end → abre pra esquerda
    expect(typeof result.current.recalculate).toBe('function')
  })

  it('deve iniciar com opensUp=true para placement "top"', () => {
    const { result } = renderHook(() =>
      usePopoverPosition({ placement: 'top' }),
    )

    expect(result.current.opensUp).toBe(true)
  })

  it('deve iniciar com opensUp=true para placement "top-start"', () => {
    const { result } = renderHook(() =>
      usePopoverPosition({ placement: 'top-start' }),
    )

    expect(result.current.opensUp).toBe(true)
    expect(result.current.opensLeft).toBe(false) // start → não abre pra esquerda
  })

  it('deve flipar pra cima quando não há espaço embaixo', () => {
    const { result } = renderHook(() =>
      usePopoverPosition({ placement: 'bottom', estimatedHeight: 300 }),
    )

    // Simular trigger próximo do fundo da tela
    const trigger = document.createElement('div')
    ;(result.current.triggerRef as { current: HTMLElement }).current = trigger
    mockBoundingRect(trigger, {
      top: 500,
      bottom: 530,
      left: 100,
      right: 200,
    })

    // Viewport pequena: vh=600 → spaceBelow = 600-530-8-6 = 56 < 300
    // spaceAbove = 500-8-6 = 486 > 56 → flip up
    vi.stubGlobal('innerHeight', 600)
    vi.stubGlobal('innerWidth', 800)

    act(() => {
      result.current.recalculate()
    })

    expect(result.current.opensUp).toBe(true)
  })

  it('deve manter embaixo quando há espaço suficiente', () => {
    const { result } = renderHook(() =>
      usePopoverPosition({ placement: 'bottom', estimatedHeight: 200 }),
    )

    const trigger = document.createElement('div')
    ;(result.current.triggerRef as { current: HTMLElement }).current = trigger
    mockBoundingRect(trigger, {
      top: 50,
      bottom: 80,
      left: 100,
      right: 200,
    })

    vi.stubGlobal('innerHeight', 800)
    vi.stubGlobal('innerWidth', 800)

    act(() => {
      result.current.recalculate()
    })

    expect(result.current.opensUp).toBe(false)
  })

  it('deve flipar de top pra bottom quando não há espaço acima', () => {
    const { result } = renderHook(() =>
      usePopoverPosition({ placement: 'top', estimatedHeight: 300 }),
    )

    const trigger = document.createElement('div')
    ;(result.current.triggerRef as { current: HTMLElement }).current = trigger
    mockBoundingRect(trigger, {
      top: 50,
      bottom: 80,
      left: 100,
      right: 200,
    })

    // spaceAbove = 50-8-6 = 36 < 300
    // spaceBelow = 800-80-8-6 = 706 > 36 → flip down
    vi.stubGlobal('innerHeight', 800)
    vi.stubGlobal('innerWidth', 800)

    act(() => {
      result.current.recalculate()
    })

    expect(result.current.opensUp).toBe(false)
  })

  it('não deve fazer nada no recalculate se triggerRef é null', () => {
    const { result } = renderHook(() => usePopoverPosition())

    // Não deve lançar erro
    expect(() => {
      act(() => {
        result.current.recalculate()
      })
    }).not.toThrow()
  })

  it('deve expor recalculate como função estável (useCallback)', () => {
    const { result, rerender } = renderHook(() =>
      usePopoverPosition({ placement: 'bottom-end' }),
    )

    const firstRecalculate = result.current.recalculate
    rerender()
    expect(result.current.recalculate).toBe(firstRecalculate)
  })
})

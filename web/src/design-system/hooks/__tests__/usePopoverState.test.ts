/** @vitest-environment happy-dom */
import { describe, it, expect, vi } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { usePopoverState } from '../usePopoverState'

function fireKeydown(key: string) {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
  })
  document.dispatchEvent(event)
}

function fireMouseDown(target: EventTarget) {
  const event = new MouseEvent('mousedown', { bubbles: true })
  target.dispatchEvent(event)
}

describe('usePopoverState', () => {
  describe('estado inicial', () => {
    it('deve iniciar fechado por padrão', () => {
      const { result } = renderHook(() => usePopoverState())

      expect(result.current.open).toBe(false)
    })

    it('deve iniciar aberto quando defaultOpen=true', () => {
      const { result } = renderHook(() =>
        usePopoverState({ defaultOpen: true }),
      )

      expect(result.current.open).toBe(true)
    })
  })

  describe('toggle e setOpen', () => {
    it('deve alternar open ao chamar toggle()', () => {
      const { result } = renderHook(() => usePopoverState())

      act(() => {
        result.current.toggle()
      })
      expect(result.current.open).toBe(true)

      act(() => {
        result.current.toggle()
      })
      expect(result.current.open).toBe(false)
    })

    it('deve definir open explicitamente com setOpen()', () => {
      const { result } = renderHook(() => usePopoverState())

      act(() => {
        result.current.setOpen(true)
      })
      expect(result.current.open).toBe(true)

      act(() => {
        result.current.setOpen(false)
      })
      expect(result.current.open).toBe(false)
    })

    it('deve chamar onOpenChange quando open muda', () => {
      const onOpenChange = vi.fn()
      const { result } = renderHook(() =>
        usePopoverState({ onOpenChange }),
      )

      act(() => {
        result.current.setOpen(true)
      })
      expect(onOpenChange).toHaveBeenCalledWith(true)

      act(() => {
        result.current.setOpen(false)
      })
      expect(onOpenChange).toHaveBeenCalledWith(false)
    })
  })

  describe('Escape key', () => {
    it('deve fechar ao pressionar Escape quando aberto', () => {
      const { result } = renderHook(() =>
        usePopoverState({ defaultOpen: true }),
      )

      act(() => {
        fireKeydown('Escape')
      })
      expect(result.current.open).toBe(false)
    })

    it('não deve fechar com Escape quando closeOnEscape=false', () => {
      const { result } = renderHook(() =>
        usePopoverState({ defaultOpen: true, closeOnEscape: false }),
      )

      act(() => {
        fireKeydown('Escape')
      })
      expect(result.current.open).toBe(true)
    })

    it('não deve reagir ao Escape quando já está fechado', () => {
      const onOpenChange = vi.fn()
      renderHook(() =>
        usePopoverState({ onOpenChange }),
      )

      act(() => {
        fireKeydown('Escape')
      })
      expect(onOpenChange).not.toHaveBeenCalled()
    })
  })

  describe('click outside', () => {
    it('deve fechar ao clicar fora do panel quando aberto', () => {
      const { result } = renderHook(() =>
        usePopoverState({ defaultOpen: true }),
      )

      const panel = document.createElement('div')
      document.body.appendChild(panel)
      ;(result.current.panelRef as { current: HTMLDivElement }).current = panel

      const outside = document.createElement('div')
      document.body.appendChild(outside)

      act(() => {
        fireMouseDown(outside)
      })
      expect(result.current.open).toBe(false)

      outside.remove()
      panel.remove()
    })

    it('não deve fechar ao clicar dentro do panel', () => {
      const { result } = renderHook(() =>
        usePopoverState({ defaultOpen: true }),
      )

      const panel = document.createElement('div')
      const child = document.createElement('span')
      panel.appendChild(child)
      document.body.appendChild(panel)
      ;(result.current.panelRef as { current: HTMLDivElement }).current = panel

      act(() => {
        fireMouseDown(child)
      })
      expect(result.current.open).toBe(true)

      panel.remove()
    })

    it('não deve fechar ao clicar fora quando closeOnClickOutside=false', () => {
      const { result } = renderHook(() =>
        usePopoverState({ defaultOpen: true, closeOnClickOutside: false }),
      )

      const outside = document.createElement('div')
      document.body.appendChild(outside)

      act(() => {
        fireMouseDown(outside)
      })
      expect(result.current.open).toBe(true)

      outside.remove()
    })
  })

  describe('triggerProps', () => {
    it('deve retornar props de acessibilidade corretas', () => {
      const { result } = renderHook(() => usePopoverState())

      const { triggerProps } = result.current
      expect(triggerProps['aria-expanded']).toBe(false)
      expect(triggerProps['aria-haspopup']).toBe(true)
      expect(typeof triggerProps.onClick).toBe('function')
      expect(triggerProps.ref).toBe(result.current.triggerRef)
    })

    it('deve refletir aria-expanded quando aberto', () => {
      const { result } = renderHook(() =>
        usePopoverState({ defaultOpen: true }),
      )

      expect(result.current.triggerProps['aria-expanded']).toBe(true)
    })

    it('deve fazer toggle ao chamar onClick do triggerProps', () => {
      const { result } = renderHook(() => usePopoverState())

      act(() => {
        result.current.triggerProps.onClick()
      })
      expect(result.current.open).toBe(true)
    })
  })

  describe('refs', () => {
    it('deve expor triggerRef e panelRef', () => {
      const { result } = renderHook(() => usePopoverState())

      expect(result.current.triggerRef).toBeDefined()
      expect(result.current.panelRef).toBeDefined()
      expect(result.current.triggerRef.current).toBeNull()
      expect(result.current.panelRef.current).toBeNull()
    })
  })
})

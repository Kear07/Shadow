/** @vitest-environment happy-dom */
import { describe, it, expect, vi } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useMenuKeyboard } from '../useMenuKeyboard'
import type { KeyboardEvent } from 'react'

function createKeyEvent(key: string): KeyboardEvent {
  return {
    key,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  } as unknown as KeyboardEvent
}

describe('useMenuKeyboard', () => {
  describe('navegação vertical', () => {
    it('deve iniciar com highlightedIndex -1 por padrão', () => {
      const { result } = renderHook(() =>
        useMenuKeyboard({ itemCount: 3, onSelect: vi.fn() }),
      )

      expect(result.current.highlightedIndex).toBe(-1)
    })

    it('deve navegar para baixo com ArrowDown', () => {
      const { result } = renderHook(() =>
        useMenuKeyboard({ itemCount: 3, onSelect: vi.fn() }),
      )

      act(() => {
        result.current.listProps.onKeyDown(createKeyEvent('ArrowDown'))
      })
      expect(result.current.highlightedIndex).toBe(0)

      act(() => {
        result.current.listProps.onKeyDown(createKeyEvent('ArrowDown'))
      })
      expect(result.current.highlightedIndex).toBe(1)
    })

    it('deve navegar para cima com ArrowUp', () => {
      const { result } = renderHook(() =>
        useMenuKeyboard({ itemCount: 3, onSelect: vi.fn(), initialIndex: 2 }),
      )

      act(() => {
        result.current.listProps.onKeyDown(createKeyEvent('ArrowUp'))
      })
      expect(result.current.highlightedIndex).toBe(1)
    })

    it('deve fazer loop no final da lista (loop=true)', () => {
      const { result } = renderHook(() =>
        useMenuKeyboard({ itemCount: 3, onSelect: vi.fn(), initialIndex: 2 }),
      )

      act(() => {
        result.current.listProps.onKeyDown(createKeyEvent('ArrowDown'))
      })
      expect(result.current.highlightedIndex).toBe(0)
    })

    it('deve fazer loop no início da lista (loop=true)', () => {
      const { result } = renderHook(() =>
        useMenuKeyboard({ itemCount: 3, onSelect: vi.fn(), initialIndex: 0 }),
      )

      act(() => {
        result.current.listProps.onKeyDown(createKeyEvent('ArrowUp'))
      })
      expect(result.current.highlightedIndex).toBe(2)
    })

    it('não deve fazer loop quando loop=false', () => {
      const { result } = renderHook(() =>
        useMenuKeyboard({
          itemCount: 3,
          onSelect: vi.fn(),
          initialIndex: 2,
          loop: false,
        }),
      )

      act(() => {
        result.current.listProps.onKeyDown(createKeyEvent('ArrowDown'))
      })
      expect(result.current.highlightedIndex).toBe(2)
    })

    it('não deve fazer loop pra cima quando loop=false e index é 0', () => {
      const { result } = renderHook(() =>
        useMenuKeyboard({
          itemCount: 3,
          onSelect: vi.fn(),
          initialIndex: 0,
          loop: false,
        }),
      )

      act(() => {
        result.current.listProps.onKeyDown(createKeyEvent('ArrowUp'))
      })
      expect(result.current.highlightedIndex).toBe(0)
    })
  })

  describe('navegação horizontal', () => {
    it('deve usar ArrowRight/ArrowLeft em orientação horizontal', () => {
      const { result } = renderHook(() =>
        useMenuKeyboard({
          itemCount: 3,
          onSelect: vi.fn(),
          orientation: 'horizontal',
        }),
      )

      act(() => {
        result.current.listProps.onKeyDown(createKeyEvent('ArrowRight'))
      })
      expect(result.current.highlightedIndex).toBe(0)

      act(() => {
        result.current.listProps.onKeyDown(createKeyEvent('ArrowRight'))
      })
      expect(result.current.highlightedIndex).toBe(1)

      act(() => {
        result.current.listProps.onKeyDown(createKeyEvent('ArrowLeft'))
      })
      expect(result.current.highlightedIndex).toBe(0)
    })
  })

  describe('Home e End', () => {
    it('deve ir para o primeiro item com Home', () => {
      const { result } = renderHook(() =>
        useMenuKeyboard({ itemCount: 5, onSelect: vi.fn(), initialIndex: 3 }),
      )

      act(() => {
        result.current.listProps.onKeyDown(createKeyEvent('Home'))
      })
      expect(result.current.highlightedIndex).toBe(0)
    })

    it('deve ir para o último item com End', () => {
      const { result } = renderHook(() =>
        useMenuKeyboard({ itemCount: 5, onSelect: vi.fn() }),
      )

      act(() => {
        result.current.listProps.onKeyDown(createKeyEvent('End'))
      })
      expect(result.current.highlightedIndex).toBe(4)
    })
  })

  describe('seleção e fechamento', () => {
    it('deve chamar onSelect com Enter quando um item está highlighted', () => {
      const onSelect = vi.fn()
      const { result } = renderHook(() =>
        useMenuKeyboard({ itemCount: 3, onSelect, initialIndex: 1 }),
      )

      act(() => {
        result.current.listProps.onKeyDown(createKeyEvent('Enter'))
      })
      expect(onSelect).toHaveBeenCalledWith(1)
    })

    it('deve chamar onSelect com Space quando um item está highlighted', () => {
      const onSelect = vi.fn()
      const { result } = renderHook(() =>
        useMenuKeyboard({ itemCount: 3, onSelect, initialIndex: 2 }),
      )

      act(() => {
        result.current.listProps.onKeyDown(createKeyEvent(' '))
      })
      expect(onSelect).toHaveBeenCalledWith(2)
    })

    it('não deve chamar onSelect se highlightedIndex é -1', () => {
      const onSelect = vi.fn()
      const { result } = renderHook(() =>
        useMenuKeyboard({ itemCount: 3, onSelect }),
      )

      act(() => {
        result.current.listProps.onKeyDown(createKeyEvent('Enter'))
      })
      expect(onSelect).not.toHaveBeenCalled()
    })

    it('deve chamar onClose ao pressionar Escape', () => {
      const onClose = vi.fn()
      const { result } = renderHook(() =>
        useMenuKeyboard({ itemCount: 3, onSelect: vi.fn(), onClose }),
      )

      act(() => {
        result.current.listProps.onKeyDown(createKeyEvent('Escape'))
      })
      expect(onClose).toHaveBeenCalledTimes(1)
    })

    it('não deve quebrar se Escape for pressionado sem onClose', () => {
      const { result } = renderHook(() =>
        useMenuKeyboard({ itemCount: 3, onSelect: vi.fn() }),
      )

      expect(() => {
        act(() => {
          result.current.listProps.onKeyDown(createKeyEvent('Escape'))
        })
      }).not.toThrow()
    })
  })

  describe('mouse interaction', () => {
    it('deve definir highlightedIndex no mouseEnter do item', () => {
      const { result } = renderHook(() =>
        useMenuKeyboard({ itemCount: 3, onSelect: vi.fn() }),
      )

      act(() => {
        result.current.getItemProps(2).onMouseEnter()
      })
      expect(result.current.highlightedIndex).toBe(2)
    })

    it('deve resetar highlightedIndex no mouseLeave do item', () => {
      const { result } = renderHook(() =>
        useMenuKeyboard({ itemCount: 3, onSelect: vi.fn(), initialIndex: 1 }),
      )

      act(() => {
        result.current.getItemProps(1).onMouseLeave()
      })
      expect(result.current.highlightedIndex).toBe(-1)
    })
  })

  describe('getItemProps', () => {
    it('deve retornar props de acessibilidade corretas', () => {
      const { result } = renderHook(() =>
        useMenuKeyboard({ itemCount: 3, onSelect: vi.fn(), initialIndex: 1 }),
      )

      const props0 = result.current.getItemProps(0)
      expect(props0.id).toBe('menu-item-0')
      expect(props0.role).toBe('menuitem')
      expect(props0['aria-selected']).toBe(false)

      const props1 = result.current.getItemProps(1)
      expect(props1['aria-selected']).toBe(true)
    })
  })

  describe('listProps', () => {
    it('deve retornar role menu e orientação correta', () => {
      const { result } = renderHook(() =>
        useMenuKeyboard({ itemCount: 3, onSelect: vi.fn() }),
      )

      expect(result.current.listProps.role).toBe('menu')
      expect(result.current.listProps['aria-orientation']).toBe('vertical')
    })

    it('deve refletir orientação horizontal', () => {
      const { result } = renderHook(() =>
        useMenuKeyboard({
          itemCount: 3,
          onSelect: vi.fn(),
          orientation: 'horizontal',
        }),
      )

      expect(result.current.listProps['aria-orientation']).toBe('horizontal')
    })
  })

  describe('reset', () => {
    it('deve voltar ao initialIndex ao chamar reset()', () => {
      const { result } = renderHook(() =>
        useMenuKeyboard({ itemCount: 3, onSelect: vi.fn(), initialIndex: 0 }),
      )

      act(() => {
        result.current.listProps.onKeyDown(createKeyEvent('ArrowDown'))
        result.current.listProps.onKeyDown(createKeyEvent('ArrowDown'))
      })

      act(() => {
        result.current.reset()
      })
      expect(result.current.highlightedIndex).toBe(0)
    })
  })

  describe('edge cases', () => {
    it('não deve processar teclas quando itemCount é 0', () => {
      const onSelect = vi.fn()
      const { result } = renderHook(() =>
        useMenuKeyboard({ itemCount: 0, onSelect }),
      )

      act(() => {
        result.current.listProps.onKeyDown(createKeyEvent('ArrowDown'))
      })
      expect(result.current.highlightedIndex).toBe(-1)
    })

    it('deve prevenir o comportamento padrão das teclas de navegação', () => {
      const { result } = renderHook(() =>
        useMenuKeyboard({ itemCount: 3, onSelect: vi.fn() }),
      )

      const event = createKeyEvent('ArrowDown')
      act(() => {
        result.current.listProps.onKeyDown(event)
      })
      expect(event.preventDefault).toHaveBeenCalled()
    })
  })
})

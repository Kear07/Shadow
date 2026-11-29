/** @vitest-environment happy-dom */
import { describe, it, expect, vi } from 'vitest'
import { renderHook } from '@testing-library/react'
import { useClickOutside } from '../useClickOutside'
import { useRef } from 'react'

function createContainer() {
  const container = document.createElement('div')
  container.setAttribute('data-testid', 'container')
  const child = document.createElement('span')
  child.textContent = 'inside'
  container.appendChild(child)
  document.body.appendChild(container)
  return { container, child }
}

function fireMouseDown(target: EventTarget) {
  const event = new MouseEvent('mousedown', { bubbles: true })
  target.dispatchEvent(event)
}

describe('useClickOutside', () => {
  it('deve chamar handler quando clicar fora do elemento', () => {
    const handler = vi.fn()
    const { container } = createContainer()
    const outside = document.createElement('div')
    document.body.appendChild(outside)

    renderHook(() => {
      const ref = useRef<HTMLDivElement>(container)
      useClickOutside(ref, handler)
    })

    fireMouseDown(outside)
    expect(handler).toHaveBeenCalledTimes(1)

    outside.remove()
    container.remove()
  })

  it('não deve chamar handler quando clicar dentro do elemento', () => {
    const handler = vi.fn()
    const { container, child } = createContainer()

    renderHook(() => {
      const ref = useRef<HTMLDivElement>(container)
      useClickOutside(ref, handler)
    })

    fireMouseDown(container)
    expect(handler).not.toHaveBeenCalled()

    fireMouseDown(child)
    expect(handler).not.toHaveBeenCalled()

    container.remove()
  })

  it('não deve chamar handler quando enabled=false', () => {
    const handler = vi.fn()
    const { container } = createContainer()
    const outside = document.createElement('div')
    document.body.appendChild(outside)

    renderHook(() => {
      const ref = useRef<HTMLDivElement>(container)
      useClickOutside(ref, handler, false)
    })

    fireMouseDown(outside)
    expect(handler).not.toHaveBeenCalled()

    outside.remove()
    container.remove()
  })

  it('deve usar a versão mais recente do handler (ref pattern)', () => {
    const { container } = createContainer()
    const outside = document.createElement('div')
    document.body.appendChild(outside)

    const handler1 = vi.fn()
    const handler2 = vi.fn()

    const { rerender } = renderHook(
      ({ handler }) => {
        const ref = useRef<HTMLDivElement>(container)
        useClickOutside(ref, handler)
      },
      { initialProps: { handler: handler1 } },
    )

    rerender({ handler: handler2 })

    fireMouseDown(outside)
    expect(handler1).not.toHaveBeenCalled()
    expect(handler2).toHaveBeenCalledTimes(1)

    outside.remove()
    container.remove()
  })

  it('não deve chamar handler quando ref.current é null', () => {
    const handler = vi.fn()
    const outside = document.createElement('div')
    document.body.appendChild(outside)

    renderHook(() => {
      const ref = useRef<HTMLDivElement>(null)
      useClickOutside(ref, handler)
    })

    fireMouseDown(outside)
    expect(handler).not.toHaveBeenCalled()

    outside.remove()
  })

  it('deve remover o listener no cleanup', () => {
    const handler = vi.fn()
    const { container } = createContainer()
    const outside = document.createElement('div')
    document.body.appendChild(outside)

    const { unmount } = renderHook(() => {
      const ref = useRef<HTMLDivElement>(container)
      useClickOutside(ref, handler)
    })

    unmount()

    fireMouseDown(outside)
    expect(handler).not.toHaveBeenCalled()

    outside.remove()
    container.remove()
  })
})

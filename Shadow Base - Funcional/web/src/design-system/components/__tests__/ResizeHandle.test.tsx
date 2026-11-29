/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import '@testing-library/jest-dom/vitest'
import { render, cleanup, fireEvent } from '@testing-library/react'
import { ResizeHandle } from '../ResizeHandle'

beforeEach(() => cleanup())

describe('ResizeHandle', () => {
  it('renderiza orientação horizontal por padrão', () => {
    const { container } = render(<ResizeHandle onMouseDown={() => {}} />)
    const handle = container.firstElementChild!
    expect(handle.className).toContain('cursor-row-resize')
    expect(handle.className).toContain('h-1.5')
  })

  it('renderiza orientação vertical', () => {
    const { container } = render(
      <ResizeHandle orientation="vertical" onMouseDown={() => {}} />,
    )
    const handle = container.firstElementChild!
    expect(handle.className).toContain('cursor-col-resize')
    expect(handle.className).toContain('w-1')
    expect(handle.className).toContain('h-full')
  })

  it('chama onMouseDown ao clicar', () => {
    const handleMouseDown = vi.fn()
    const { container } = render(<ResizeHandle onMouseDown={handleMouseDown} />)
    fireEvent.mouseDown(container.firstElementChild!)
    expect(handleMouseDown).toHaveBeenCalledTimes(1)
  })

  it('chama onMouseDown na orientação vertical', () => {
    const handleMouseDown = vi.fn()
    const { container } = render(
      <ResizeHandle orientation="vertical" onMouseDown={handleMouseDown} />,
    )
    fireEvent.mouseDown(container.firstElementChild!)
    expect(handleMouseDown).toHaveBeenCalledTimes(1)
  })

  it('aplica hover bg-primary/10 na orientação horizontal', () => {
    const { container } = render(<ResizeHandle onMouseDown={() => {}} />)
    const handle = container.firstElementChild!
    expect(handle.className).toContain('hover:bg-primary/10')
  })

  it('aplica hover bg-primary/20 na orientação vertical', () => {
    const { container } = render(
      <ResizeHandle orientation="vertical" onMouseDown={() => {}} />,
    )
    const handle = container.firstElementChild!
    expect(handle.className).toContain('hover:bg-primary/20')
  })

  it('horizontal renderiza indicador visual interno', () => {
    const { container } = render(<ResizeHandle onMouseDown={() => {}} />)
    const inner = container.firstElementChild!.firstElementChild!
    expect(inner.className).toContain('w-8')
    expect(inner.className).toContain('h-px')
    expect(inner.className).toContain('bg-border')
  })

  it('vertical não renderiza indicador visual interno', () => {
    const { container } = render(
      <ResizeHandle orientation="vertical" onMouseDown={() => {}} />,
    )
    expect(container.firstElementChild!.children.length).toBe(0)
  })

  it('aceita className customizado na horizontal', () => {
    const { container } = render(
      <ResizeHandle onMouseDown={() => {}} className="extra" />,
    )
    expect(container.firstElementChild!.className).toContain('extra')
  })

  it('aceita className customizado na vertical', () => {
    const { container } = render(
      <ResizeHandle orientation="vertical" onMouseDown={() => {}} className="extra" />,
    )
    expect(container.firstElementChild!.className).toContain('extra')
  })

  it('aplica transition-colors duration-fast', () => {
    const { container } = render(<ResizeHandle onMouseDown={() => {}} />)
    const handle = container.firstElementChild!
    expect(handle.className).toContain('transition-colors')
    expect(handle.className).toContain('duration-fast')
  })
})

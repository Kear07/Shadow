/** @vitest-environment happy-dom */
import { describe, it, expect, beforeEach } from 'vitest'
import '@testing-library/jest-dom/vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { PopoverSection } from '../PopoverSection'

beforeEach(() => cleanup())

describe('PopoverSection', () => {
  it('renderiza children', () => {
    render(
      <PopoverSection>
        <span>Item filho</span>
      </PopoverSection>,
    )
    expect(screen.getByText('Item filho')).toBeInTheDocument()
  })

  it('renderiza label quando fornecido', () => {
    render(
      <PopoverSection label="Categoria">
        <span>Item</span>
      </PopoverSection>,
    )
    const label = screen.getByText('Categoria')
    expect(label).toBeInTheDocument()
    expect(label.className).toContain('uppercase')
    expect(label.className).toContain('tracking-wider')
    expect(label.className).toContain('select-none')
  })

  it('não renderiza label quando não fornecido', () => {
    const { container } = render(
      <PopoverSection>
        <span>Item</span>
      </PopoverSection>,
    )
    const labels = container.querySelectorAll('.uppercase')
    expect(labels.length).toBe(0)
  })

  it('aplica divider quando ativado', () => {
    const { container } = render(
      <PopoverSection divider>
        <span>Item</span>
      </PopoverSection>,
    )
    const section = container.firstElementChild!
    expect(section.className).toContain('border-t')
    expect(section.className).toContain('border-border/50')
  })

  it('não aplica divider por padrão', () => {
    const { container } = render(
      <PopoverSection>
        <span>Item</span>
      </PopoverSection>,
    )
    const section = container.firstElementChild!
    expect(section.className).not.toContain('border-t')
  })

  it('aceita className customizado', () => {
    const { container } = render(
      <PopoverSection className="minha-classe">
        <span>Item</span>
      </PopoverSection>,
    )
    expect(container.firstElementChild!.className).toContain('minha-classe')
  })

  it('aplica classe base py-0.5', () => {
    const { container } = render(
      <PopoverSection>
        <span>Item</span>
      </PopoverSection>,
    )
    expect(container.firstElementChild!.className).toContain('py-0.5')
  })
})

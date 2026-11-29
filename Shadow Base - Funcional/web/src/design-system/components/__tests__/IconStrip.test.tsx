import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'

import { IconStrip } from '../IconStrip'

afterEach(cleanup)

describe('IconStrip', () => {
  it('renderiza nav com children', () => {
    render(<IconStrip><button type="button">Item</button></IconStrip>)
    expect(screen.getByRole('navigation')).toBeInTheDocument()
    expect(screen.getByText('Item')).toBeInTheDocument()
  })

  it('renderiza footer quando fornecido', () => {
    render(
      <IconStrip footer={<button type="button">Settings</button>}>
        <button type="button">Nav</button>
      </IconStrip>,
    )
    expect(screen.getByText('Settings')).toBeInTheDocument()
    expect(screen.getByText('Nav')).toBeInTheDocument()
  })

  it('não renderiza footer section quando não fornecido', () => {
    const { container } = render(
      <IconStrip><button type="button">Nav</button></IconStrip>,
    )
    // Only one child div (top section) inside nav, no mt-auto footer
    const nav = container.querySelector('nav')!
    const footerDiv = nav.querySelector('.mt-auto')
    expect(footerDiv).toBeNull()
  })

  it('aplica className customizado', () => {
    render(
      <IconStrip className="custom-class"><span>X</span></IconStrip>,
    )
    expect(screen.getByRole('navigation')).toHaveClass('custom-class')
  })

  it('tem largura fixa w-12', () => {
    render(<IconStrip><span>X</span></IconStrip>)
    expect(screen.getByRole('navigation')).toHaveClass('w-12')
  })
})

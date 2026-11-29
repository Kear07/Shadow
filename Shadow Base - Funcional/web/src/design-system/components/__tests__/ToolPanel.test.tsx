import { describe, it, expect, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'

import { ToolPanel } from '../ToolPanel'

afterEach(cleanup)

describe('ToolPanel', () => {
  it('renderiza children', () => {
    render(<ToolPanel><div>Step 1</div></ToolPanel>)
    expect(screen.getByText('Step 1')).toBeInTheDocument()
  })

  it('aplica border e rounded-md', () => {
    const { container } = render(<ToolPanel><div>S</div></ToolPanel>)
    const panel = container.firstElementChild as HTMLElement
    expect(panel).toHaveClass('rounded-md')
    expect(panel).toHaveClass('border')
  })

  it('aplica divide-y nos children internos', () => {
    const { container } = render(
      <ToolPanel>
        <div>A</div>
        <div>B</div>
      </ToolPanel>,
    )
    const inner = container.querySelector('.divide-y')
    expect(inner).toBeInTheDocument()
  })

  it('aceita className customizado', () => {
    const { container } = render(
      <ToolPanel className="extra"><div>X</div></ToolPanel>,
    )
    expect(container.firstElementChild).toHaveClass('extra')
  })
})

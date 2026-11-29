import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'

import { ToolStepRow } from '../ToolStepRow'

afterEach(cleanup)

describe('ToolStepRow', () => {
  it('renderiza label e status icon', () => {
    render(
      <ToolStepRow
        statusIcon={<span data-testid="status">ok</span>}
        label="Lendo arquivo"
      />,
    )
    expect(screen.getByText('Lendo arquivo')).toBeInTheDocument()
    expect(screen.getByTestId('status')).toBeInTheDocument()
  })

  it('renderiza category icon quando fornecido', () => {
    render(
      <ToolStepRow
        statusIcon={<span>ok</span>}
        categoryIcon={<span data-testid="cat">cat</span>}
        label="Step"
      />,
    )
    expect(screen.getByTestId('cat')).toBeInTheDocument()
  })

  it('renderiza chips quando fornecidos', () => {
    render(
      <ToolStepRow
        statusIcon={<span>ok</span>}
        label="Step"
        chips={<span>chip1</span>}
      />,
    )
    expect(screen.getByText('chip1')).toBeInTheDocument()
  })

  it('renderiza duration quando fornecido', () => {
    render(
      <ToolStepRow
        statusIcon={<span>ok</span>}
        label="Step"
        duration="1.2s"
      />,
    )
    expect(screen.getByText('1.2s')).toBeInTheDocument()
  })

  it('chama onToggle ao clicar no header', () => {
    const toggle = vi.fn()
    render(
      <ToolStepRow
        statusIcon={<span>ok</span>}
        label="Step"
        onToggle={toggle}
      />,
    )
    fireEvent.click(screen.getByRole('button'))
    expect(toggle).toHaveBeenCalledTimes(1)
  })

  it('mostra chevron rotacionado quando expandido', () => {
    const { container } = render(
      <ToolStepRow
        statusIcon={<span>ok</span>}
        label="Step"
        expanded
      >
        <div>Content</div>
      </ToolStepRow>,
    )
    const chevron = container.querySelector('.rotate-90')
    expect(chevron).toBeInTheDocument()
  })

  it('renderiza children quando fornecidos', () => {
    render(
      <ToolStepRow
        statusIcon={<span>ok</span>}
        label="Step"
        expanded
      >
        <div>Expanded Content</div>
      </ToolStepRow>,
    )
    expect(screen.getByText('Expanded Content')).toBeInTheDocument()
  })

  it('não renderiza children section quando sem children', () => {
    const { container } = render(
      <ToolStepRow
        statusIcon={<span>ok</span>}
        label="Step"
      />,
    )
    expect(container.querySelector('.collapsible-wrapper')).toBeNull()
  })

  it('define data-open baseado em expanded', () => {
    const { container, rerender } = render(
      <ToolStepRow statusIcon={<span>ok</span>} label="S" expanded={false}>
        <div>C</div>
      </ToolStepRow>,
    )
    expect(container.querySelector('[data-open="false"]')).toBeInTheDocument()

    rerender(
      <ToolStepRow statusIcon={<span>ok</span>} label="S" expanded>
        <div>C</div>
      </ToolStepRow>,
    )
    expect(container.querySelector('[data-open="true"]')).toBeInTheDocument()
  })
})

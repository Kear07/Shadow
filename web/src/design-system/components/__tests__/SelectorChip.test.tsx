/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import '@testing-library/jest-dom/vitest'
import React from 'react'
import type { LucideProps } from 'lucide-react'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { SelectorChip } from '../SelectorChip'

const FakeIcon = React.forwardRef<SVGSVGElement, LucideProps>((props, ref) => (
  <svg data-testid="fake-icon" {...props} ref={ref} />
))

beforeEach(() => cleanup())

describe('SelectorChip', () => {
  it('renderiza label', () => {
    render(<SelectorChip label="MCP" />)
    expect(screen.getByText('MCP')).toBeInTheDocument()
  })

  it('renderiza como button', () => {
    render(<SelectorChip label="Chip" />)
    const btn = screen.getByRole('button')
    expect(btn.tagName).toBe('BUTTON')
    expect(btn).toHaveAttribute('type', 'button')
  })

  it('chama onClick ao clicar', () => {
    const handleClick = vi.fn()
    render(<SelectorChip label="Clicável" onClick={handleClick} />)
    fireEvent.click(screen.getByRole('button'))
    expect(handleClick).toHaveBeenCalledTimes(1)
  })

  it('renderiza ícone Lucide via prop icon', () => {
    render(<SelectorChip label="Com Ícone" icon={FakeIcon} />)
    expect(screen.getByTestId('fake-icon')).toBeInTheDocument()
  })

  it('renderiza iconNode custom', () => {
    render(
      <SelectorChip
        label="Custom"
        iconNode={<span data-testid="custom-icon">🔌</span>}
      />,
    )
    expect(screen.getByTestId('custom-icon')).toBeInTheDocument()
  })

  it('mostra badge de contagem quando ativo e count > 0', () => {
    render(<SelectorChip label="Skills" count={3} />)
    expect(screen.getByText('3')).toBeInTheDocument()
  })

  it('não mostra badge quando count é 0', () => {
    render(<SelectorChip label="Skills" count={0} />)
    expect(screen.queryByText('0')).not.toBeInTheDocument()
  })

  it('fica ativo automaticamente quando count > 0', () => {
    render(<SelectorChip label="MCP" count={2} color="primary" />)
    const btn = screen.getByRole('button')
    expect(btn.className).toContain('text-primary')
    expect(btn.className).toContain('bg-primary/10')
  })

  it('fica inativo quando count é 0', () => {
    render(<SelectorChip label="MCP" count={0} color="primary" />)
    const btn = screen.getByRole('button')
    expect(btn.className).toContain('text-primary/40')
    expect(btn.className).toContain('bg-primary/5')
  })

  it('prop active força estado ativo independente de count', () => {
    render(<SelectorChip label="Forçado" active color="primary" />)
    const btn = screen.getByRole('button')
    expect(btn.className).toContain('bg-primary/10')
  })

  it('aplica cor warning', () => {
    render(<SelectorChip label="Warn" active color="warning" />)
    const btn = screen.getByRole('button')
    expect(btn.className).toContain('text-warning')
    expect(btn.className).toContain('bg-warning/10')
  })

  it('aplica cor info', () => {
    render(<SelectorChip label="Info" active color="info" />)
    const btn = screen.getByRole('button')
    expect(btn.className).toContain('text-info')
    expect(btn.className).toContain('bg-info/10')
  })

  it('aplica cor muted (padrão)', () => {
    render(<SelectorChip label="Muted" active />)
    const btn = screen.getByRole('button')
    expect(btn.className).toContain('text-foreground/80')
    expect(btn.className).toContain('bg-muted/30')
  })

  it('mostra chevron up por padrão', () => {
    render(<SelectorChip label="Chip" />)
    expect(screen.getByTestId('icon-chevron-up')).toBeInTheDocument()
  })

  it('mostra chevron down quando chevronDirection=down', () => {
    render(<SelectorChip label="Chip" chevronDirection="down" />)
    expect(screen.getByTestId('icon-chevron-down')).toBeInTheDocument()
  })

  it('esconde chevron quando showChevron=false', () => {
    render(<SelectorChip label="Sem chevron" showChevron={false} />)
    expect(screen.queryByTestId('icon-chevron-up')).not.toBeInTheDocument()
    expect(screen.queryByTestId('icon-chevron-down')).not.toBeInTheDocument()
  })

  it('aplica rotate-180 no chevron quando open', () => {
    render(<SelectorChip label="Aberto" open />)
    const chevron = screen.getByTestId('icon-chevron-up')
    expect(chevron.className).toContain('rotate-180')
  })

  it('não aplica rotate-180 quando fechado', () => {
    render(<SelectorChip label="Fechado" open={false} />)
    const chevron = screen.getByTestId('icon-chevron-up')
    expect(chevron.className).not.toContain('rotate-180')
  })

  it('aceita title', () => {
    render(<SelectorChip label="Chip" title="Tooltip" />)
    expect(screen.getByRole('button')).toHaveAttribute('title', 'Tooltip')
  })

  it('aceita data-testid', () => {
    render(<SelectorChip label="Chip" data-testid="meu-chip" />)
    expect(screen.getByTestId('meu-chip')).toBeInTheDocument()
  })

  it('aceita className customizado', () => {
    render(<SelectorChip label="Chip" className="extra" />)
    expect(screen.getByRole('button').className).toContain('extra')
  })

  it('aplica classes base (h-6 px-2 rounded-md text-xs)', () => {
    render(<SelectorChip label="Base" />)
    const btn = screen.getByRole('button')
    expect(btn.className).toContain('h-6')
    expect(btn.className).toContain('px-2')
    expect(btn.className).toContain('rounded-md')
    expect(btn.className).toContain('text-xs')
  })

  it('aceita ref via forwardRef', () => {
    const ref = { current: null as HTMLButtonElement | null }
    render(<SelectorChip label="Ref" ref={ref} />)
    expect(ref.current).toBeInstanceOf(HTMLButtonElement)
  })
})

/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import '@testing-library/jest-dom/vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { SelectionCard } from '../SelectionCard'

beforeEach(() => cleanup())

describe('SelectionCard', () => {
  it('renderiza children', () => {
    render(
      <SelectionCard selected={false} onClick={() => {}}>
        Markdown
      </SelectionCard>,
    )
    expect(screen.getByText('Markdown')).toBeInTheDocument()
  })

  it('renderiza como button', () => {
    render(
      <SelectionCard selected={false} onClick={() => {}}>
        Opção
      </SelectionCard>,
    )
    const btn = screen.getByRole('button')
    expect(btn.tagName).toBe('BUTTON')
    expect(btn).toHaveAttribute('type', 'button')
  })

  it('chama onClick ao clicar', () => {
    const handleClick = vi.fn()
    render(
      <SelectionCard selected={false} onClick={handleClick}>
        Opção
      </SelectionCard>,
    )
    fireEvent.click(screen.getByRole('button'))
    expect(handleClick).toHaveBeenCalledTimes(1)
  })

  it('aplica estilo selecionado (bg-primary/10 border-primary/30)', () => {
    render(
      <SelectionCard selected onClick={() => {}}>
        Selecionado
      </SelectionCard>,
    )
    const btn = screen.getByRole('button')
    expect(btn.className).toContain('bg-primary/10')
    expect(btn.className).toContain('border-primary/30')
    expect(btn.className).toContain('text-foreground')
  })

  it('aplica estilo não selecionado (border-border/50 text-muted-foreground)', () => {
    render(
      <SelectionCard selected={false} onClick={() => {}}>
        Normal
      </SelectionCard>,
    )
    const btn = screen.getByRole('button')
    expect(btn.className).toContain('border-border/50')
    expect(btn.className).toContain('text-muted-foreground')
  })

  it('desabilita o botão', () => {
    render(
      <SelectionCard selected={false} onClick={() => {}} disabled>
        Desabilitado
      </SelectionCard>,
    )
    expect(screen.getByRole('button')).toBeDisabled()
  })

  it('aplica estilo de disabled (opacity-50)', () => {
    render(
      <SelectionCard selected={false} onClick={() => {}} disabled>
        Desabilitado
      </SelectionCard>,
    )
    const btn = screen.getByRole('button')
    expect(btn.className).toContain('disabled:opacity-50')
  })

  it('aceita className customizado', () => {
    render(
      <SelectionCard selected={false} onClick={() => {}} className="extra">
        Custom
      </SelectionCard>,
    )
    expect(screen.getByRole('button').className).toContain('extra')
  })

  it('aplica classes base', () => {
    render(
      <SelectionCard selected={false} onClick={() => {}}>
        Base
      </SelectionCard>,
    )
    const btn = screen.getByRole('button')
    expect(btn.className).toContain('rounded-lg')
    expect(btn.className).toContain('border')
    expect(btn.className).toContain('text-sm')
    expect(btn.className).toContain('text-left')
  })

  it('renderiza children complexos', () => {
    render(
      <SelectionCard selected={false} onClick={() => {}}>
        <svg data-testid="icon" />
        <span>Formato</span>
      </SelectionCard>,
    )
    expect(screen.getByTestId('icon')).toBeInTheDocument()
    expect(screen.getByText('Formato')).toBeInTheDocument()
  })
})

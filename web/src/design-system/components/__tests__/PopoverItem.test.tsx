/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import '@testing-library/jest-dom/vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { PopoverItem } from '../PopoverItem'

beforeEach(() => cleanup())

describe('PopoverItem', () => {
  it('renderiza o label', () => {
    render(<PopoverItem label="Configurações" />)
    expect(screen.getByText('Configurações')).toBeInTheDocument()
  })

  it('renderiza como button com role menuitem por padrão', () => {
    render(<PopoverItem label="Item" />)
    const btn = screen.getByRole('menuitem')
    expect(btn.tagName).toBe('BUTTON')
    expect(btn).toHaveAttribute('type', 'button')
  })

  it('aceita role customizado', () => {
    render(<PopoverItem label="Opção" role="option" />)
    expect(screen.getByRole('option')).toBeInTheDocument()
  })

  it('chama onClick ao clicar', () => {
    const handleClick = vi.fn()
    render(<PopoverItem label="Ação" onClick={handleClick} />)
    fireEvent.click(screen.getByRole('menuitem'))
    expect(handleClick).toHaveBeenCalledTimes(1)
  })

  it('renderiza ícone quando fornecido', () => {
    render(
      <PopoverItem
        label="Com Ícone"
        icon={<svg data-testid="icon-svg" />}
      />,
    )
    expect(screen.getByTestId('icon-svg')).toBeInTheDocument()
  })

  it('renderiza descrição quando fornecida', () => {
    render(<PopoverItem label="Item" description="Detalhes adicionais" />)
    expect(screen.getByText('Detalhes adicionais')).toBeInTheDocument()
  })

  it('renderiza trailing slot', () => {
    render(
      <PopoverItem
        label="Item"
        trailing={<span data-testid="trailing">⌘K</span>}
      />,
    )
    expect(screen.getByTestId('trailing')).toBeInTheDocument()
  })

  it('aplica estilo selected (bg-primary/10)', () => {
    render(<PopoverItem label="Selecionado" selected />)
    const btn = screen.getByRole('menuitem')
    expect(btn.className).toContain('bg-primary/10')
    expect(btn).toHaveAttribute('aria-selected', 'true')
  })

  it('aplica estilo focused (bg-muted/60)', () => {
    render(<PopoverItem label="Focado" focused />)
    const btn = screen.getByRole('menuitem')
    expect(btn.className).toContain('bg-muted/60')
  })

  it('aplica variant destructive', () => {
    render(<PopoverItem label="Excluir" variant="destructive" />)
    const btn = screen.getByRole('menuitem')
    expect(btn.className).toContain('text-destructive')
    expect(btn.className).toContain('hover:bg-destructive/10')
  })

  it('aplica modo compact', () => {
    render(<PopoverItem label="Compacto" compact />)
    const btn = screen.getByRole('menuitem')
    expect(btn.className).toContain('text-xs')
    expect(btn.className).toContain('px-2')
    expect(btn.className).toContain('py-1')
  })

  it('aplica modo normal (não compact)', () => {
    render(<PopoverItem label="Normal" />)
    const btn = screen.getByRole('menuitem')
    expect(btn.className).toContain('text-sm')
    expect(btn.className).toContain('px-2.5')
  })

  it('desabilita o botão', () => {
    render(<PopoverItem label="Desabilitado" disabled />)
    const btn = screen.getByRole('menuitem')
    expect(btn).toBeDisabled()
    expect(btn).toHaveAttribute('aria-disabled', 'true')
  })

  it('não define aria-selected quando não selecionado', () => {
    render(<PopoverItem label="Normal" />)
    const btn = screen.getByRole('menuitem')
    expect(btn).not.toHaveAttribute('aria-selected')
  })

  it('aceita id para aria-activedescendant', () => {
    render(<PopoverItem label="Item" id="item-1" />)
    expect(screen.getByRole('menuitem')).toHaveAttribute('id', 'item-1')
  })

  it('aceita className customizado', () => {
    render(<PopoverItem label="Custom" className="extra" />)
    expect(screen.getByRole('menuitem').className).toContain('extra')
  })

  it('ícone selecionado aplica bg-primary/15 e text-primary', () => {
    render(
      <PopoverItem
        label="Sel"
        selected
        icon={<svg data-testid="icon-svg" />}
      />,
    )
    const iconWrapper = screen.getByTestId('icon-svg').parentElement!
    expect(iconWrapper.className).toContain('bg-primary/15')
    expect(iconWrapper.className).toContain('text-primary')
  })

  it('ícone destructive aplica text-destructive', () => {
    render(
      <PopoverItem
        label="Del"
        variant="destructive"
        icon={<svg data-testid="icon-svg" />}
      />,
    )
    const iconWrapper = screen.getByTestId('icon-svg').parentElement!
    expect(iconWrapper.className).toContain('text-destructive')
  })
})

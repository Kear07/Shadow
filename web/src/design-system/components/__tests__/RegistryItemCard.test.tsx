/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import '@testing-library/jest-dom/vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { RegistryItemCard } from '../RegistryItemCard'

beforeEach(() => cleanup())

describe('RegistryItemCard', () => {
  const baseProps = {
    icon: <span data-testid="item-icon">🔌</span>,
    title: 'Plugin X',
    enabled: true,
    onToggle: vi.fn(),
    expanded: false,
    onToggleExpand: vi.fn(),
  }

  it('renderiza título e ícone', () => {
    render(<RegistryItemCard {...baseProps} />)
    expect(screen.getByText('Plugin X')).toBeInTheDocument()
    expect(screen.getByTestId('item-icon')).toBeInTheDocument()
  })

  it('renderiza descrição quando fornecida', () => {
    render(<RegistryItemCard {...baseProps} description="Um plugin legal" />)
    expect(screen.getByText('Um plugin legal')).toBeInTheDocument()
  })

  it('renderiza badges quando fornecidos', () => {
    render(
      <RegistryItemCard
        {...baseProps}
        badges={<span data-testid="badge">v2.0</span>}
      />,
    )
    expect(screen.getByTestId('badge')).toBeInTheDocument()
  })

  it('mostra chevron right quando não expandido', () => {
    render(<RegistryItemCard {...baseProps} expanded={false} />)
    expect(screen.getByLabelText('Expandir')).toBeInTheDocument()
    expect(screen.getByTestId('icon-chevron-right')).toBeInTheDocument()
  })

  it('mostra chevron down quando expandido', () => {
    render(<RegistryItemCard {...baseProps} expanded />)
    expect(screen.getByLabelText('Recolher')).toBeInTheDocument()
    expect(screen.getByTestId('icon-chevron-down')).toBeInTheDocument()
  })

  it('chama onToggleExpand ao clicar no chevron', () => {
    const onToggleExpand = vi.fn()
    render(<RegistryItemCard {...baseProps} onToggleExpand={onToggleExpand} />)
    fireEvent.click(screen.getByLabelText('Expandir'))
    expect(onToggleExpand).toHaveBeenCalledTimes(1)
  })

  it('renderiza children quando expandido', () => {
    render(
      <RegistryItemCard {...baseProps} expanded>
        <div data-testid="expanded-content">Configurações</div>
      </RegistryItemCard>,
    )
    expect(screen.getByTestId('expanded-content')).toBeInTheDocument()
  })

  it('não renderiza children quando não expandido', () => {
    render(
      <RegistryItemCard {...baseProps} expanded={false}>
        <div data-testid="expanded-content">Configurações</div>
      </RegistryItemCard>,
    )
    expect(screen.queryByTestId('expanded-content')).not.toBeInTheDocument()
  })

  it('renderiza toggle (checkbox) para habilitar/desabilitar', () => {
    render(<RegistryItemCard {...baseProps} />)
    const toggle = screen.getByRole('checkbox')
    expect(toggle).toBeInTheDocument()
  })

  it('renderiza progress quando fornecido', () => {
    render(
      <RegistryItemCard
        {...baseProps}
        progress={<div data-testid="progress">Instalando...</div>}
      />,
    )
    expect(screen.getByTestId('progress')).toBeInTheDocument()
  })

  it('renderiza updateAction quando fornecido', () => {
    render(
      <RegistryItemCard
        {...baseProps}
        updateAction={<button data-testid="update-btn">Atualizar</button>}
      />,
    )
    expect(screen.getByTestId('update-btn')).toBeInTheDocument()
  })

  it('renderiza extraActions quando fornecido', () => {
    render(
      <RegistryItemCard
        {...baseProps}
        extraActions={<button data-testid="extra-btn">Abrir</button>}
      />,
    )
    expect(screen.getByTestId('extra-btn')).toBeInTheDocument()
  })

  it('aplica estilo habilitado (border-border bg-card)', () => {
    const { container } = render(<RegistryItemCard {...baseProps} enabled />)
    const card = container.firstElementChild!
    expect(card.className).toContain('border-border')
    expect(card.className).toContain('bg-card')
  })

  it('aplica estilo desabilitado (opacity-70)', () => {
    const { container } = render(
      <RegistryItemCard {...baseProps} enabled={false} />,
    )
    const card = container.firstElementChild!
    expect(card.className).toContain('opacity-70')
    expect(card.className).toContain('border-border/50')
  })

  it('aplica borda primary quando hasUpdate e enabled', () => {
    const { container } = render(
      <RegistryItemCard {...baseProps} enabled hasUpdate />,
    )
    const card = container.firstElementChild!
    expect(card.className).toContain('border-primary/30')
  })

  it('não aplica borda primary quando hasUpdate mas disabled', () => {
    const { container } = render(
      <RegistryItemCard {...baseProps} enabled={false} hasUpdate />,
    )
    const card = container.firstElementChild!
    expect(card.className).not.toContain('border-primary/30')
  })

  it('aceita className customizado', () => {
    const { container } = render(
      <RegistryItemCard {...baseProps} className="extra-class" />,
    )
    expect(container.firstElementChild!.className).toContain('extra-class')
  })
})

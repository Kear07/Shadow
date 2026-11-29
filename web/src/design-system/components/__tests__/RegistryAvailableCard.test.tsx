/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import '@testing-library/jest-dom/vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { RegistryAvailableCard } from '../RegistryAvailableCard'

beforeEach(() => cleanup())

describe('RegistryAvailableCard', () => {
  const baseProps = {
    icon: <span data-testid="card-icon">🔌</span>,
    title: 'Meu Plugin',
    action: <button>Instalar</button>,
  }

  it('renderiza título e ação', () => {
    render(<RegistryAvailableCard {...baseProps} />)
    expect(screen.getByText('Meu Plugin')).toBeInTheDocument()
    expect(screen.getByText('Instalar')).toBeInTheDocument()
  })

  it('renderiza ícone', () => {
    render(<RegistryAvailableCard {...baseProps} />)
    expect(screen.getByTestId('card-icon')).toBeInTheDocument()
  })

  it('renderiza descrição quando fornecida', () => {
    render(<RegistryAvailableCard {...baseProps} description="Descrição do plugin" />)
    expect(screen.getByText('Descrição do plugin')).toBeInTheDocument()
  })

  it('renderiza version com prefixo v', () => {
    render(<RegistryAvailableCard {...baseProps} version="1.2.3" />)
    expect(screen.getByText('v1.2.3')).toBeInTheDocument()
  })

  it('não renderiza versão quando não fornecida', () => {
    const { container } = render(<RegistryAvailableCard {...baseProps} />)
    expect(container.textContent).not.toContain('v')
  })

  it('renderiza badges quando fornecidos', () => {
    render(
      <RegistryAvailableCard
        {...baseProps}
        badges={<span data-testid="badge">Instalado</span>}
      />,
    )
    expect(screen.getByTestId('badge')).toBeInTheDocument()
  })

  it('renderiza metadata quando fornecido', () => {
    render(
      <RegistryAvailableCard
        {...baseProps}
        metadata={<span>Por PicPay</span>}
      />,
    )
    expect(screen.getByText('Por PicPay')).toBeInTheDocument()
  })

  it('renderiza progress quando fornecido', () => {
    render(
      <RegistryAvailableCard
        {...baseProps}
        progress={<div data-testid="progress-bar">50%</div>}
      />,
    )
    expect(screen.getByTestId('progress-bar')).toBeInTheDocument()
  })

  it('não mostra chevron quando não expandable', () => {
    render(<RegistryAvailableCard {...baseProps} />)
    expect(screen.queryByLabelText('Ver detalhes')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Recolher detalhes')).not.toBeInTheDocument()
  })

  it('mostra chevron right quando expandable e não expandido', () => {
    render(
      <RegistryAvailableCard
        {...baseProps}
        expandable
        expanded={false}
        onToggleExpand={() => {}}
      />,
    )
    expect(screen.getByLabelText('Ver detalhes')).toBeInTheDocument()
    expect(screen.getByTestId('icon-chevron-right')).toBeInTheDocument()
  })

  it('mostra chevron down quando expandido', () => {
    render(
      <RegistryAvailableCard
        {...baseProps}
        expandable
        expanded
        onToggleExpand={() => {}}
      />,
    )
    expect(screen.getByLabelText('Recolher detalhes')).toBeInTheDocument()
    expect(screen.getByTestId('icon-chevron-down')).toBeInTheDocument()
  })

  it('chama onToggleExpand ao clicar no chevron', () => {
    const onToggle = vi.fn()
    render(
      <RegistryAvailableCard
        {...baseProps}
        expandable
        expanded={false}
        onToggleExpand={onToggle}
      />,
    )
    fireEvent.click(screen.getByLabelText('Ver detalhes'))
    expect(onToggle).toHaveBeenCalledTimes(1)
  })

  it('renderiza details quando expandable e expanded', () => {
    render(
      <RegistryAvailableCard
        {...baseProps}
        expandable
        expanded
        onToggleExpand={() => {}}
        details={<div data-testid="details">Detalhes completos</div>}
      />,
    )
    expect(screen.getByTestId('details')).toBeInTheDocument()
  })

  it('não renderiza details quando expandable mas não expanded', () => {
    render(
      <RegistryAvailableCard
        {...baseProps}
        expandable
        expanded={false}
        onToggleExpand={() => {}}
        details={<div data-testid="details">Detalhes</div>}
      />,
    )
    expect(screen.queryByTestId('details')).not.toBeInTheDocument()
  })

  it('aceita className customizado', () => {
    const { container } = render(
      <RegistryAvailableCard {...baseProps} className="minha-classe" />,
    )
    expect(container.firstElementChild!.className).toContain('minha-classe')
  })

  it('aplica classes base de estilo', () => {
    const { container } = render(<RegistryAvailableCard {...baseProps} />)
    const card = container.firstElementChild!
    expect(card.className).toContain('border')
    expect(card.className).toContain('rounded-lg')
    expect(card.className).toContain('bg-card')
  })
})

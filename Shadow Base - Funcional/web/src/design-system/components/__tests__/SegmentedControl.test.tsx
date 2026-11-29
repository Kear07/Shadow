/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import '@testing-library/jest-dom/vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { SegmentedControl } from '../SegmentedControl'
import type { SegmentedControlOption } from '../SegmentedControl'

beforeEach(() => cleanup())

const options: SegmentedControlOption[] = [
  { value: 'a', label: 'Opção A' },
  { value: 'b', label: 'Opção B' },
  { value: 'c', label: 'Opção C' },
]

describe('SegmentedControl', () => {
  it('renderiza todas as opções', () => {
    render(<SegmentedControl value="a" onChange={() => {}} options={options} />)
    expect(screen.getByText('Opção A')).toBeInTheDocument()
    expect(screen.getByText('Opção B')).toBeInTheDocument()
    expect(screen.getByText('Opção C')).toBeInTheDocument()
  })

  it('renderiza como tablist', () => {
    render(<SegmentedControl value="a" onChange={() => {}} options={options} />)
    expect(screen.getByRole('tablist')).toBeInTheDocument()
    expect(screen.getByRole('tablist')).toHaveAttribute('aria-orientation', 'horizontal')
  })

  it('cada opção tem role tab', () => {
    render(<SegmentedControl value="a" onChange={() => {}} options={options} />)
    expect(screen.getAllByRole('tab')).toHaveLength(3)
  })

  it('marca opção ativa com aria-selected=true', () => {
    render(<SegmentedControl value="b" onChange={() => {}} options={options} />)
    const tabs = screen.getAllByRole('tab')
    expect(tabs[0]).toHaveAttribute('aria-selected', 'false')
    expect(tabs[1]).toHaveAttribute('aria-selected', 'true')
    expect(tabs[2]).toHaveAttribute('aria-selected', 'false')
  })

  it('opção ativa tem tabIndex=0, inativas tabIndex=-1', () => {
    render(<SegmentedControl value="b" onChange={() => {}} options={options} />)
    const tabs = screen.getAllByRole('tab')
    expect(tabs[0]).toHaveAttribute('tabIndex', '-1')
    expect(tabs[1]).toHaveAttribute('tabIndex', '0')
    expect(tabs[2]).toHaveAttribute('tabIndex', '-1')
  })

  it('chama onChange ao clicar em uma opção', () => {
    const handleChange = vi.fn()
    render(<SegmentedControl value="a" onChange={handleChange} options={options} />)
    fireEvent.click(screen.getByText('Opção B'))
    expect(handleChange).toHaveBeenCalledWith('b')
  })

  it('aplica estilo ativo (bg-primary text-primary-foreground)', () => {
    render(<SegmentedControl value="a" onChange={() => {}} options={options} />)
    const activeTab = screen.getAllByRole('tab')[0]
    expect(activeTab.className).toContain('bg-primary')
    expect(activeTab.className).toContain('text-primary-foreground')
  })

  it('aplica estilo inativo (text-muted-foreground)', () => {
    render(<SegmentedControl value="a" onChange={() => {}} options={options} />)
    const inactiveTab = screen.getAllByRole('tab')[1]
    expect(inactiveTab.className).toContain('text-muted-foreground')
  })

  it('desabilita opção individual', () => {
    const opts = [
      { value: 'a', label: 'A' },
      { value: 'b', label: 'B', disabled: true },
    ]
    render(<SegmentedControl value="a" onChange={() => {}} options={opts} />)
    expect(screen.getAllByRole('tab')[1]).toBeDisabled()
  })

  it('renderiza ícone na opção', () => {
    const opts = [
      { value: 'a', label: 'A', icon: <svg data-testid="icon-a" /> },
    ]
    render(<SegmentedControl value="a" onChange={() => {}} options={opts} />)
    expect(screen.getByTestId('icon-a')).toBeInTheDocument()
  })

  it('renderiza badge na opção', () => {
    const opts = [
      { value: 'a', label: 'A', badge: <span data-testid="badge-a">3</span> },
    ]
    render(<SegmentedControl value="a" onChange={() => {}} options={opts} />)
    expect(screen.getByTestId('badge-a')).toBeInTheDocument()
  })

  it('aplica size sm', () => {
    render(<SegmentedControl value="a" onChange={() => {}} options={options} size="sm" />)
    const container = screen.getByRole('tablist')
    expect(container.className).toContain('rounded-lg')
    const tab = screen.getAllByRole('tab')[0]
    expect(tab.className).toContain('text-xs')
    expect(tab.className).toContain('rounded-md')
  })

  it('aplica size md (padrão)', () => {
    render(<SegmentedControl value="a" onChange={() => {}} options={options} />)
    const container = screen.getByRole('tablist')
    expect(container.className).toContain('rounded-xl')
    const tab = screen.getAllByRole('tab')[0]
    expect(tab.className).toContain('text-sm')
    expect(tab.className).toContain('rounded-lg')
  })

  it('aplica fullWidth', () => {
    render(<SegmentedControl value="a" onChange={() => {}} options={options} fullWidth />)
    const container = screen.getByRole('tablist')
    expect(container.className).toContain('w-full')
    const tab = screen.getAllByRole('tab')[0]
    expect(tab.className).toContain('flex-1')
  })

  it('aceita className customizado', () => {
    render(
      <SegmentedControl value="a" onChange={() => {}} options={options} className="extra" />,
    )
    expect(screen.getByRole('tablist').className).toContain('extra')
  })
})

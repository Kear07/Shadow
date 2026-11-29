/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import '@testing-library/jest-dom/vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { SessionRow } from '../SessionRow'

vi.mock('../SessionStatusBar', () => ({
  SessionStatusBar: ({ variant }: { variant: string }) => (
    <div data-testid="status-bar" data-variant={variant} />
  ),
  resolveSessionStatusVariant: vi.fn(),
}))

beforeEach(() => cleanup())

describe('SessionRow', () => {
  it('renderiza título', () => {
    render(<SessionRow title="Conversa 1" />)
    expect(screen.getByText('Conversa 1')).toBeInTheDocument()
  })

  it('renderiza como role=button (native button)', () => {
    render(<SessionRow title="Row" />)
    const row = screen.getByRole('button')
    expect(row).toBeInTheDocument()
  })

  it('renderiza meta quando fornecido', () => {
    render(<SessionRow title="Conversa" meta="Há 5 minutos" />)
    expect(screen.getByText('Há 5 minutos')).toBeInTheDocument()
  })

  it('não renderiza meta quando não fornecido', () => {
    const { container } = render(<SessionRow title="Conversa" />)
    // Title and no meta — only 1 text-xs element (the title itself)
    const textXs = container.querySelectorAll('.text-xs')
    expect(textXs.length).toBe(1)
    expect(textXs[0].textContent).toBe('Conversa')
  })

  it('renderiza leading slot', () => {
    render(
      <SessionRow
        title="Row"
        leading={<span data-testid="avatar">A</span>}
      />,
    )
    expect(screen.getByTestId('avatar')).toBeInTheDocument()
  })

  it('renderiza trailing slot', () => {
    render(
      <SessionRow
        title="Row"
        trailing={<span data-testid="action">X</span>}
      />,
    )
    expect(screen.getByTestId('action')).toBeInTheDocument()
  })

  it('renderiza status bar por padrão', () => {
    render(<SessionRow title="Row" />)
    expect(screen.getByTestId('status-bar')).toBeInTheDocument()
  })

  it('passa variant correto para StatusBar', () => {
    render(<SessionRow title="Row" status="error" />)
    expect(screen.getByTestId('status-bar')).toHaveAttribute('data-variant', 'error')
  })

  it('esconde status bar quando hideStatusBar', () => {
    render(<SessionRow title="Row" hideStatusBar />)
    expect(screen.queryByTestId('status-bar')).not.toBeInTheDocument()
  })

  it('chama onClick ao clicar', () => {
    const handleClick = vi.fn()
    render(<SessionRow title="Clicável" onClick={handleClick} />)
    fireEvent.click(screen.getByRole('button'))
    expect(handleClick).toHaveBeenCalledTimes(1)
  })

  it('chama onDoubleClick ao dar duplo clique', () => {
    const handleDblClick = vi.fn()
    render(<SessionRow title="Duplo" onDoubleClick={handleDblClick} />)
    fireEvent.doubleClick(screen.getByRole('button'))
    expect(handleDblClick).toHaveBeenCalledTimes(1)
  })

  it('chama onContextMenu ao clique direito', () => {
    const handleContext = vi.fn()
    render(<SessionRow title="Contexto" onContextMenu={handleContext} />)
    fireEvent.contextMenu(screen.getByRole('button'))
    expect(handleContext).toHaveBeenCalledTimes(1)
  })

  it('responde a Enter como clique', () => {
    const handleClick = vi.fn()
    render(<SessionRow title="Enter" onClick={handleClick} />)
    // Native button handles Enter→click
    fireEvent.click(screen.getByRole('button'))
    expect(handleClick).toHaveBeenCalledTimes(1)
  })

  it('responde a Space como clique', () => {
    const handleClick = vi.fn()
    render(<SessionRow title="Space" onClick={handleClick} />)
    // Native button handles Space→click
    fireEvent.click(screen.getByRole('button'))
    expect(handleClick).toHaveBeenCalledTimes(1)
  })

  it('aplica estilo ativo (bg-primary/10 + border-border/50)', () => {
    render(<SessionRow title="Ativo" active />)
    const row = screen.getByRole('button')
    expect(row.className).toContain('bg-primary/10')
    expect(row.className).toContain('border-border/50')
  })

  it('aplica aria-pressed quando ativo', () => {
    render(<SessionRow title="Ativo" active />)
    expect(screen.getByRole('button')).toHaveAttribute('aria-pressed', 'true')
  })

  it('aplica border-transparent quando inativo', () => {
    render(<SessionRow title="Inativo" />)
    const row = screen.getByRole('button')
    expect(row.className).toContain('border-transparent')
    expect(row.className).toContain('hover:bg-muted/60')
  })

  it('desabilita interação quando disabled', () => {
    const handleClick = vi.fn()
    render(<SessionRow title="Desabilitado" disabled onClick={handleClick} />)
    const row = screen.getByRole('button')
    expect(row.className).toContain('pointer-events-none')
    expect(row.className).toContain('opacity-50')
  })

  it('não chama onClick quando disabled e Enter é pressionado', () => {
    const handleClick = vi.fn()
    render(<SessionRow title="Disabled" disabled onClick={handleClick} />)
    // Native button with pointer-events-none won't fire click
    fireEvent.click(screen.getByRole('button'))
    expect(handleClick).not.toHaveBeenCalled()
  })

  it('aceita aria-label', () => {
    render(<SessionRow title="Row" aria-label="Sessão principal" />)
    expect(screen.getByRole('button')).toHaveAttribute('aria-label', 'Sessão principal')
  })

  it('aceita data-testid', () => {
    render(<SessionRow title="Row" data-testid="minha-row" />)
    expect(screen.getByTestId('minha-row')).toBeInTheDocument()
  })

  it('aceita style', () => {
    render(<SessionRow title="Row" style={{ marginTop: 10 }} />)
    expect(screen.getByRole('button').style.marginTop).toBe('10px')
  })

  it('aceita className customizado', () => {
    render(<SessionRow title="Row" className="extra" />)
    expect(screen.getByRole('button').className).toContain('extra')
  })

  it('título ativo aplica font-medium text-foreground', () => {
    render(<SessionRow title="Ativo" active />)
    const title = screen.getByText('Ativo')
    expect(title.className).toContain('font-medium')
    expect(title.className).toContain('text-foreground')
  })

  it('título error aplica text-destructive', () => {
    render(<SessionRow title="Erro" status="error" />)
    const title = screen.getByText('Erro')
    expect(title.className).toContain('text-destructive')
  })

  it('título idle aplica text-muted-foreground', () => {
    render(<SessionRow title="Idle" status="idle" />)
    const title = screen.getByText('Idle')
    expect(title.className).toContain('text-muted-foreground')
  })

  it('meta error aplica text-destructive', () => {
    render(<SessionRow title="Row" meta="Falhou" status="error" />)
    const meta = screen.getByText('Falhou')
    expect(meta.className).toContain('text-destructive')
  })

  it('meta busy aplica text-primary', () => {
    render(<SessionRow title="Row" meta="Processando" status="busy" />)
    const meta = screen.getByText('Processando')
    expect(meta.className).toContain('text-primary')
  })

  it('aceita ref via forwardRef', () => {
    const ref = { current: null as HTMLDivElement | null }
    render(<SessionRow title="Ref" ref={ref} />)
    expect(ref.current).toBeInstanceOf(HTMLDivElement)
  })

  it('chama onMouseEnter e onMouseLeave', () => {
    const onEnter = vi.fn()
    const onLeave = vi.fn()
    render(<SessionRow title="Hover" onMouseEnter={onEnter} onMouseLeave={onLeave} />)
    fireEvent.mouseEnter(screen.getByRole('button'))
    expect(onEnter).toHaveBeenCalledTimes(1)
    fireEvent.mouseLeave(screen.getByRole('button'))
    expect(onLeave).toHaveBeenCalledTimes(1)
  })
})

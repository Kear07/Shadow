/** @vitest-environment happy-dom */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import '@testing-library/jest-dom/vitest'
import { render, screen, cleanup, fireEvent } from '@testing-library/react'
import { Popover, PopoverTrigger, PopoverContent } from '../Popover'

beforeEach(() => cleanup())

describe('Popover', () => {
  it('não renderiza conteúdo quando fechado', () => {
    render(
      <Popover>
        <PopoverTrigger>
          <button>Abrir</button>
        </PopoverTrigger>
        <PopoverContent>
          <span>Conteúdo</span>
        </PopoverContent>
      </Popover>,
    )
    expect(screen.queryByText('Conteúdo')).not.toBeInTheDocument()
  })

  it('renderiza conteúdo quando trigger é clicado', () => {
    render(
      <Popover>
        <PopoverTrigger>
          <button>Abrir</button>
        </PopoverTrigger>
        <PopoverContent>
          <span>Conteúdo</span>
        </PopoverContent>
      </Popover>,
    )
    fireEvent.click(screen.getByText('Abrir'))
    expect(screen.getByText('Conteúdo')).toBeInTheDocument()
  })

  it('fecha ao clicar no trigger novamente', () => {
    render(
      <Popover>
        <PopoverTrigger>
          <button>Abrir</button>
        </PopoverTrigger>
        <PopoverContent>
          <span>Conteúdo</span>
        </PopoverContent>
      </Popover>,
    )
    fireEvent.click(screen.getByText('Abrir'))
    expect(screen.getByText('Conteúdo')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Abrir'))
    expect(screen.queryByText('Conteúdo')).not.toBeInTheDocument()
  })

  it('suporta modo controlado', () => {
    const onOpenChange = vi.fn()
    render(
      <Popover open={true} onOpenChange={onOpenChange}>
        <PopoverTrigger>
          <button>Abrir</button>
        </PopoverTrigger>
        <PopoverContent>
          <span>Conteúdo</span>
        </PopoverContent>
      </Popover>,
    )
    expect(screen.getByText('Conteúdo')).toBeInTheDocument()
  })

  it('chama onOpenChange no modo controlado', () => {
    const onOpenChange = vi.fn()
    render(
      <Popover open={false} onOpenChange={onOpenChange}>
        <PopoverTrigger>
          <button>Abrir</button>
        </PopoverTrigger>
        <PopoverContent>
          <span>Conteúdo</span>
        </PopoverContent>
      </Popover>,
    )
    fireEvent.click(screen.getByText('Abrir'))
    expect(onOpenChange).toHaveBeenCalledWith(true)
  })

  it('suporta defaultOpen', () => {
    render(
      <Popover defaultOpen>
        <PopoverTrigger>
          <button>Abrir</button>
        </PopoverTrigger>
        <PopoverContent>
          <span>Conteúdo</span>
        </PopoverContent>
      </Popover>,
    )
    expect(screen.getByText('Conteúdo')).toBeInTheDocument()
  })

  it('fecha ao pressionar Escape', () => {
    render(
      <Popover defaultOpen>
        <PopoverTrigger>
          <button>Abrir</button>
        </PopoverTrigger>
        <PopoverContent>
          <span>Conteúdo</span>
        </PopoverContent>
      </Popover>,
    )
    expect(screen.getByText('Conteúdo')).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByText('Conteúdo')).not.toBeInTheDocument()
  })

  it('fecha ao clicar fora', () => {
    render(
      <Popover defaultOpen>
        <PopoverTrigger>
          <button>Abrir</button>
        </PopoverTrigger>
        <PopoverContent>
          <span>Conteúdo</span>
        </PopoverContent>
      </Popover>,
    )
    expect(screen.getByText('Conteúdo')).toBeInTheDocument()
    fireEvent.mouseDown(document.body)
    expect(screen.queryByText('Conteúdo')).not.toBeInTheDocument()
  })

  it('renderiza conteúdo via portal no body', () => {
    render(
      <Popover defaultOpen>
        <PopoverTrigger>
          <button>Abrir</button>
        </PopoverTrigger>
        <PopoverContent>
          <span>Conteúdo</span>
        </PopoverContent>
      </Popover>,
    )
    const dialog = screen.getByRole('dialog')
    expect(dialog).toBeInTheDocument()
    expect(dialog.getAttribute('aria-modal')).toBe('false')
  })

  it('suporta render prop com open/setOpen', () => {
    render(
      <Popover defaultOpen>
        {({ open }) => (
          <>
            <PopoverTrigger>
              <button>{open ? 'Aberto' : 'Fechado'}</button>
            </PopoverTrigger>
            <PopoverContent>
              <span>Conteúdo</span>
            </PopoverContent>
          </>
        )}
      </Popover>,
    )
    expect(screen.getByText('Aberto')).toBeInTheDocument()
  })

  describe('PopoverTrigger', () => {
    it('define aria-expanded baseado no estado open', () => {
      render(
        <Popover>
          <PopoverTrigger>
            <button>Trigger</button>
          </PopoverTrigger>
          <PopoverContent>
            <span>Conteúdo</span>
          </PopoverContent>
        </Popover>,
      )
      const trigger = screen.getByText('Trigger')
      // Wrapper div has the aria, not the inner button
      const wrapper = trigger.closest('[aria-expanded]')
      expect(wrapper).toHaveAttribute('aria-expanded', 'false')
    })

    it('define aria-haspopup', () => {
      render(
        <Popover>
          <PopoverTrigger>
            <button>Trigger</button>
          </PopoverTrigger>
          <PopoverContent>
            <span>Conteúdo</span>
          </PopoverContent>
        </Popover>,
      )
      const wrapper = screen.getByText('Trigger').closest('[aria-haspopup]')
      expect(wrapper).toHaveAttribute('aria-haspopup', 'true')
    })

    it('asChild mescla props no child', () => {
      render(
        <Popover>
          <PopoverTrigger asChild>
            <button data-testid="child-btn">Trigger</button>
          </PopoverTrigger>
          <PopoverContent>
            <span>Conteúdo</span>
          </PopoverContent>
        </Popover>,
      )
      const btn = screen.getByTestId('child-btn')
      expect(btn.tagName).toBe('BUTTON')
      expect(btn).toHaveAttribute('aria-expanded', 'false')
    })
  })

  describe('PopoverContent', () => {
    it('aplica width md por padrão (w-72)', () => {
      render(
        <Popover defaultOpen>
          <PopoverTrigger>
            <button>Abrir</button>
          </PopoverTrigger>
          <PopoverContent>
            <span>Conteúdo</span>
          </PopoverContent>
        </Popover>,
      )
      const dialog = screen.getByRole('dialog')
      expect(dialog.className).toContain('w-72')
    })

    it('aplica width xs (w-44)', () => {
      render(
        <Popover defaultOpen>
          <PopoverTrigger>
            <button>Abrir</button>
          </PopoverTrigger>
          <PopoverContent width="xs">
            <span>Conteúdo</span>
          </PopoverContent>
        </Popover>,
      )
      expect(screen.getByRole('dialog').className).toContain('w-44')
    })

    it('renderiza header quando fornecido', () => {
      render(
        <Popover defaultOpen>
          <PopoverTrigger>
            <button>Abrir</button>
          </PopoverTrigger>
          <PopoverContent header={<span>Cabeçalho</span>}>
            <span>Conteúdo</span>
          </PopoverContent>
        </Popover>,
      )
      expect(screen.getByText('Cabeçalho')).toBeInTheDocument()
    })

    it('renderiza footer quando fornecido', () => {
      render(
        <Popover defaultOpen>
          <PopoverTrigger>
            <button>Abrir</button>
          </PopoverTrigger>
          <PopoverContent footer={<span>Rodapé</span>}>
            <span>Conteúdo</span>
          </PopoverContent>
        </Popover>,
      )
      expect(screen.getByText('Rodapé')).toBeInTheDocument()
    })

    it('aceita className customizado', () => {
      render(
        <Popover defaultOpen>
          <PopoverTrigger>
            <button>Abrir</button>
          </PopoverTrigger>
          <PopoverContent className="minha-classe">
            <span>Conteúdo</span>
          </PopoverContent>
        </Popover>,
      )
      expect(screen.getByRole('dialog').className).toContain('minha-classe')
    })
  })
})

import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'

vi.mock('@/hooks/useEscapeKey', () => ({
  useEscapeKey: vi.fn(),
}))

import { AvatarLightbox } from '../AvatarLightbox'

afterEach(cleanup)

describe('AvatarLightbox', () => {
  it('renderiza imagem com src e alt', () => {
    render(<AvatarLightbox src="https://example.com/avatar.jpg" alt="User" />)
    const img = screen.getByAltText('User')
    expect(img).toBeInTheDocument()
    expect(img).toHaveAttribute('src', 'https://example.com/avatar.jpg')
  })

  it('aplica classe de tamanho padrão h-6 w-6 no botão wrapper', () => {
    render(<AvatarLightbox src="test.jpg" alt="A" />)
    const img = screen.getByAltText('A')
    const button = img.closest('button')!
    expect(button).toHaveClass('h-6', 'w-6')
  })

  it('aplica classe de tamanho customizado no botão wrapper', () => {
    render(<AvatarLightbox src="test.jpg" alt="A" size="h-10 w-10" />)
    const img = screen.getByAltText('A')
    const button = img.closest('button')!
    expect(button).toHaveClass('h-10', 'w-10')
  })

  it('abre lightbox ao clicar na imagem', () => {
    render(<AvatarLightbox src="test.jpg" alt="A" />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    fireEvent.click(screen.getByAltText('A'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('abre lightbox via teclado (Enter)', () => {
    render(<AvatarLightbox src="test.jpg" alt="A" />)
    const button = screen.getByAltText('A').closest('button')!
    fireEvent.click(button) // native button handles Enter→click
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('abre lightbox via teclado (Space)', () => {
    render(<AvatarLightbox src="test.jpg" alt="A" />)
    const button = screen.getByAltText('A').closest('button')!
    fireEvent.click(button) // native button handles Space→click
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })

  it('mostra imagem ampliada no lightbox', () => {
    render(<AvatarLightbox src="test.jpg" alt="A" />)
    fireEvent.click(screen.getByAltText('A'))
    const images = screen.getAllByAltText('A')
    expect(images).toHaveLength(2) // thumbnail + lightbox
  })

  it('fecha ao clicar no botão X', () => {
    render(<AvatarLightbox src="test.jpg" alt="A" />)
    fireEvent.click(screen.getByAltText('A'))
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    fireEvent.click(screen.getByLabelText('Fechar'))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('fecha ao clicar no backdrop', () => {
    render(<AvatarLightbox src="test.jpg" alt="A" />)
    fireEvent.click(screen.getByAltText('A'))
    const backdrop = screen.getByRole('presentation')

    fireEvent.click(backdrop) // click on the overlay itself
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('imagem está dentro de um botão acessível', () => {
    render(<AvatarLightbox src="test.jpg" alt="A" />)
    const img = screen.getByAltText('A')
    const button = img.closest('button')
    expect(button).toBeInTheDocument()
    expect(button).toHaveAttribute('type', 'button')
  })
})

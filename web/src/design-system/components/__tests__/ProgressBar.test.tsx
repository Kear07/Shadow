/** @vitest-environment happy-dom */
import { describe, it, expect, beforeEach } from 'vitest'
import '@testing-library/jest-dom/vitest'
import { render, screen, cleanup } from '@testing-library/react'
import { ProgressBar } from '../ProgressBar'

beforeEach(() => cleanup())

describe('ProgressBar', () => {
  it('renderiza com role progressbar', () => {
    render(<ProgressBar progress={50} />)
    expect(screen.getByRole('progressbar')).toBeInTheDocument()
  })

  it('define aria-valuenow com o progresso', () => {
    render(<ProgressBar progress={75} />)
    const bar = screen.getByRole('progressbar')
    expect(bar).toHaveAttribute('aria-valuenow', '75')
    expect(bar).toHaveAttribute('aria-valuemin', '0')
    expect(bar).toHaveAttribute('aria-valuemax', '100')
  })

  it('clampeia progresso para 0 quando negativo', () => {
    render(<ProgressBar progress={-10} />)
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0')
  })

  it('clampeia progresso para 100 quando excede', () => {
    render(<ProgressBar progress={150} />)
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100')
  })

  it('aplica width via style baseado no progresso', () => {
    render(<ProgressBar progress={42} />)
    const inner = screen.getByRole('progressbar').firstElementChild as HTMLElement
    expect(inner.style.width).toBe('42%')
  })

  it('usa size sm por padrão (h-1)', () => {
    render(<ProgressBar progress={50} />)
    expect(screen.getByRole('progressbar').className).toContain('h-1')
  })

  it('aplica size md (h-2)', () => {
    render(<ProgressBar progress={50} size="md" />)
    expect(screen.getByRole('progressbar').className).toContain('h-2')
  })

  it('aplica variant default (bg-primary)', () => {
    render(<ProgressBar progress={50} />)
    const inner = screen.getByRole('progressbar').firstElementChild as HTMLElement
    expect(inner.className).toContain('bg-primary')
  })

  it('aplica variant success', () => {
    render(<ProgressBar progress={50} variant="success" />)
    const inner = screen.getByRole('progressbar').firstElementChild as HTMLElement
    expect(inner.className).toContain('bg-success')
  })

  it('aplica variant warning', () => {
    render(<ProgressBar progress={50} variant="warning" />)
    const inner = screen.getByRole('progressbar').firstElementChild as HTMLElement
    expect(inner.className).toContain('bg-warning')
  })

  it('aplica variant destructive', () => {
    render(<ProgressBar progress={50} variant="destructive" />)
    const inner = screen.getByRole('progressbar').firstElementChild as HTMLElement
    expect(inner.className).toContain('bg-destructive')
  })

  it('aplica variant info', () => {
    render(<ProgressBar progress={50} variant="info" />)
    const inner = screen.getByRole('progressbar').firstElementChild as HTMLElement
    expect(inner.className).toContain('bg-info')
  })

  it('aplica variant purple', () => {
    render(<ProgressBar progress={50} variant="purple" />)
    const inner = screen.getByRole('progressbar').firstElementChild as HTMLElement
    expect(inner.className).toContain('bg-purple')
  })

  it('aplica animação pulse quando animated', () => {
    render(<ProgressBar progress={50} animated />)
    const inner = screen.getByRole('progressbar').firstElementChild as HTMLElement
    expect(inner.className).toContain('animate-pulse')
  })

  it('não aplica animate-pulse por padrão', () => {
    render(<ProgressBar progress={50} />)
    const inner = screen.getByRole('progressbar').firstElementChild as HTMLElement
    expect(inner.className).not.toContain('animate-pulse')
  })

  it('aceita className customizado', () => {
    render(<ProgressBar progress={50} className="extra" />)
    expect(screen.getByRole('progressbar').className).toContain('extra')
  })

  it('progress 0 resulta em width 0%', () => {
    render(<ProgressBar progress={0} />)
    const inner = screen.getByRole('progressbar').firstElementChild as HTMLElement
    expect(inner.style.width).toBe('0%')
  })

  it('progress 100 resulta em width 100%', () => {
    render(<ProgressBar progress={100} />)
    const inner = screen.getByRole('progressbar').firstElementChild as HTMLElement
    expect(inner.style.width).toBe('100%')
  })
})

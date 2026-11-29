/** @vitest-environment happy-dom */
import { describe, it, expect, beforeEach } from 'vitest'
import '@testing-library/jest-dom/vitest'
import { render, cleanup } from '@testing-library/react'
import { SessionStatusBar, resolveSessionStatusVariant } from '../SessionStatusBar'

beforeEach(() => cleanup())

describe('SessionStatusBar', () => {
  it('renderiza como div', () => {
    const { container } = render(<SessionStatusBar />)
    expect(container.firstElementChild!.tagName).toBe('DIV')
  })

  it('aplica aria-hidden=true', () => {
    const { container } = render(<SessionStatusBar />)
    expect(container.firstElementChild!).toHaveAttribute('aria-hidden', 'true')
  })

  it('aplica classes base (w-[3.5px], self-stretch, rounded-full)', () => {
    const { container } = render(<SessionStatusBar />)
    const bar = container.firstElementChild!
    expect(bar.className).toContain('w-[3.5px]')
    expect(bar.className).toContain('self-stretch')
    expect(bar.className).toContain('rounded-full')
  })

  it('aplica variant idle por padrão (bg-muted-foreground/20)', () => {
    const { container } = render(<SessionStatusBar />)
    const bar = container.firstElementChild!
    expect(bar.className).toContain('bg-muted-foreground/20')
  })

  it('aplica variant busy (bg-primary session-bar-busy)', () => {
    const { container } = render(<SessionStatusBar variant="busy" />)
    const bar = container.firstElementChild!
    expect(bar.className).toContain('bg-primary')
    expect(bar.className).toContain('session-bar-busy')
  })

  it('aplica variant error (bg-destructive)', () => {
    const { container } = render(<SessionStatusBar variant="error" />)
    const bar = container.firstElementChild!
    expect(bar.className).toContain('bg-destructive')
  })

  it('aplica variant question (bg-warning)', () => {
    const { container } = render(<SessionStatusBar variant="question" />)
    const bar = container.firstElementChild!
    expect(bar.className).toContain('bg-warning')
  })

  it('aplica variant active (bg-primary)', () => {
    const { container } = render(<SessionStatusBar variant="active" />)
    const bar = container.firstElementChild!
    expect(bar.className).toContain('bg-primary')
  })

  it('aplica variant unread (bg-success)', () => {
    const { container } = render(<SessionStatusBar variant="unread" />)
    const bar = container.firstElementChild!
    expect(bar.className).toContain('bg-success')
  })

  it('aceita className customizado', () => {
    const { container } = render(<SessionStatusBar className="extra" />)
    expect(container.firstElementChild!.className).toContain('extra')
  })

  it('aplica transition-colors duration-normal', () => {
    const { container } = render(<SessionStatusBar />)
    const bar = container.firstElementChild!
    expect(bar.className).toContain('transition-colors')
    expect(bar.className).toContain('duration-normal')
  })
})

describe('resolveSessionStatusVariant', () => {
  it('retorna error quando hasError', () => {
    expect(resolveSessionStatusVariant({ hasError: true })).toBe('error')
  })

  it('retorna question quando hasQuestion', () => {
    expect(resolveSessionStatusVariant({ hasQuestion: true })).toBe('question')
  })

  it('retorna busy quando isBusy', () => {
    expect(resolveSessionStatusVariant({ isBusy: true })).toBe('busy')
  })

  it('retorna active quando isActive', () => {
    expect(resolveSessionStatusVariant({ isActive: true })).toBe('active')
  })

  it('retorna unread quando hasUnread', () => {
    expect(resolveSessionStatusVariant({ hasUnread: true })).toBe('unread')
  })

  it('retorna idle quando nenhum flag ativo', () => {
    expect(resolveSessionStatusVariant({})).toBe('idle')
  })

  it('prioriza error sobre question', () => {
    expect(
      resolveSessionStatusVariant({ hasError: true, hasQuestion: true }),
    ).toBe('error')
  })

  it('prioriza question sobre busy', () => {
    expect(
      resolveSessionStatusVariant({ hasQuestion: true, isBusy: true }),
    ).toBe('question')
  })

  it('prioriza busy sobre active', () => {
    expect(
      resolveSessionStatusVariant({ isBusy: true, isActive: true }),
    ).toBe('busy')
  })

  it('prioriza active sobre unread', () => {
    expect(
      resolveSessionStatusVariant({ isActive: true, hasUnread: true }),
    ).toBe('active')
  })

  it('todos os flags ativos retorna error (maior prioridade)', () => {
    expect(
      resolveSessionStatusVariant({
        hasError: true,
        hasQuestion: true,
        isBusy: true,
        isActive: true,
        hasUnread: true,
      }),
    ).toBe('error')
  })
})

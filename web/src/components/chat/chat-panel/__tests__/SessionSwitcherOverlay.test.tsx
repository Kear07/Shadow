import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, within } from '@testing-library/react';

vi.mock('@/lib/utils', () => ({
  cn: (...args: any[]) => args.filter(Boolean).join(' '),
}));

import { SessionSwitcherOverlay } from '../SessionSwitcherOverlay';

interface SessionListItem {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  parentId?: string;
}

function makeSession(overrides: Partial<SessionListItem> & { id: string }): SessionListItem {
  return {
    title: '',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    ...overrides,
  };
}

const defaultProps = {
  activeSessionId: 'session-1',
  busySessionIds: [] as string[],
  unreadSessionIds: [] as string[],
};

afterEach(cleanup);

describe('SessionSwitcherOverlay', () => {
  it('deve retornar null quando há apenas 1 sessão root', () => {
    const sessions = [makeSession({ id: 'session-1', title: 'Sessão 1' })];
    const { container } = render(
      <SessionSwitcherOverlay {...defaultProps} sessions={sessions} />,
    );
    expect(container.innerHTML).toBe('');
  });

  it('deve retornar null quando todas sessões têm parentId', () => {
    const sessions = [
      makeSession({ id: 's1', title: 'Sub 1', parentId: 'parent-1' }),
      makeSession({ id: 's2', title: 'Sub 2', parentId: 'parent-1' }),
    ];
    const { container } = render(
      <SessionSwitcherOverlay {...defaultProps} sessions={sessions} />,
    );
    expect(container.innerHTML).toBe('');
  });

  it('deve renderizar overlay com múltiplas sessões root', () => {
    const sessions = [
      makeSession({ id: 's1', title: 'Sessão Alpha' }),
      makeSession({ id: 's2', title: 'Sessão Beta' }),
    ];
    render(<SessionSwitcherOverlay {...defaultProps} sessions={sessions} />);
    expect(screen.getByText('Sessão Alpha')).toBeInTheDocument();
    expect(screen.getByText('Sessão Beta')).toBeInTheDocument();
    expect(screen.getByText('Sessões')).toBeInTheDocument();
  });

  it('deve destacar sessão ativa com bg-primary/15', () => {
    const sessions = [
      makeSession({ id: 'active-1', title: 'Ativa' }),
      makeSession({ id: 'other-1', title: 'Outra' }),
    ];
    render(
      <SessionSwitcherOverlay
        {...defaultProps}
        activeSessionId="active-1"
        sessions={sessions}
      />,
    );
    // Walk up from the text to the row container with the class list
    const titleEl = screen.getByText('Ativa');
    const row = titleEl.closest('div[class*="rounded-lg"]')!;
    expect(row.className).toContain('bg-primary/15');
  });

  it('deve mostrar spinner para sessão busy', () => {
    const sessions = [
      makeSession({ id: 'busy-1', title: 'Rodando' }),
      makeSession({ id: 'idle-1', title: 'Idle' }),
    ];
    render(
      <SessionSwitcherOverlay
        {...defaultProps}
        busySessionIds={['busy-1']}
        sessions={sessions}
      />,
    );
    expect(screen.getByTestId('icon-loader2')).toBeInTheDocument();
  });

  it('deve mostrar indicador amber para sessão unread', () => {
    const sessions = [
      makeSession({ id: 'unread-1', title: 'Não lida' }),
      makeSession({ id: 'read-1', title: 'Lida' }),
    ];
    const { container } = render(
      <SessionSwitcherOverlay
        {...defaultProps}
        activeSessionId="read-1"
        unreadSessionIds={['unread-1']}
        sessions={sessions}
      />,
    );
    const amberDot = container.querySelector('.bg-warning');
    expect(amberDot).toBeInTheDocument();
  });

  it('deve mostrar título da sessão ou "Nova sessão" como fallback', () => {
    const sessions = [
      makeSession({ id: 's1', title: 'Com título' }),
      makeSession({ id: 's2', title: '' }),
    ];
    render(<SessionSwitcherOverlay {...defaultProps} sessions={sessions} />);
    expect(screen.getByText('Com título')).toBeInTheDocument();
    expect(screen.getByText('Nova sessão')).toBeInTheDocument();
  });

  it('deve mostrar dica de teclado ⌘[ ⌘]', () => {
    const sessions = [
      makeSession({ id: 's1', title: 'A' }),
      makeSession({ id: 's2', title: 'B' }),
    ];
    const { container } = render(
      <SessionSwitcherOverlay {...defaultProps} sessions={sessions} />,
    );
    const kbds = container.querySelectorAll('kbd');
    const kbdTexts = Array.from(kbds).map((k) => k.textContent);
    expect(kbdTexts).toContain('⌘[');
    expect(kbdTexts).toContain('⌘]');
    expect(screen.getByText('navegar')).toBeInTheDocument();
  });
});

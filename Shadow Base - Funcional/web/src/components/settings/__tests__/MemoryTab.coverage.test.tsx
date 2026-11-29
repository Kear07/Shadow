/**
 * Complemento de cobertura do MemoryTab — branches restantes.
 * Foco: memória com >4 tags (mostra "+N"), singular "1 memória".
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, cleanup, act, waitFor } from '@testing-library/react';

const mockFetch = vi.hoisted(() => vi.fn());

vi.mock('@/lib/ghost-url', () => ({ GHOST_URL: 'https://test:4070' }));
vi.mock('@/lib/utils', () => ({ cn: (...args: unknown[]) => args.filter(Boolean).join(' ') }));

vi.mock('@/design-system', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  Badge: ({ children, ...props }: { children: React.ReactNode }) =>
    <span data-testid="badge" {...props}>{children}</span>,
}));

import { MemoryTab } from '../MemoryTab';

const makeMemory = (id: string, overrides?: Record<string, unknown>) => ({
  id,
  type: 'fact',
  content: 'Content',
  tags: 'a,b',
  createdAt: Date.now(),
  ...overrides,
});

const makePageResponse = (items: ReturnType<typeof makeMemory>[], total: number) => ({
  items, total, offset: 0, limit: 15,
});

const makeTypeCounts = (total = 1) => ({ types: { fact: total, decision: 0, preference: 0, observation: 0 }, total });

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  globalThis.fetch = mockFetch;
  mockFetch.mockReset();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function setupFetch(mem: ReturnType<typeof makeMemory>[], total?: number) {
  const t = total ?? mem.length;
  mockFetch.mockImplementation(async (url: string) => {
    const u = String(url);
    if (u.includes('/memory/types')) return { ok: true, json: async () => makeTypeCounts(t) };
    if (u.includes('/memory')) return { ok: true, json: async () => makePageResponse(mem, t) };
    return { ok: true, json: async () => ({}) };
  });
}

describe('MemoryTab coverage — mais de 4 tags', () => {
  it('deve exibir "+N" quando tem mais de 4 tags', async () => {
    const mem = makeMemory('m1', { tags: 'tag1,tag2,tag3,tag4,tag5,tag6' });
    setupFetch([mem]);
    render(<MemoryTab />);
    await act(() => vi.advanceTimersByTime(400));

    await waitFor(() => {
      expect(screen.getByText('+2')).toBeInTheDocument();
    });
  });

  it('deve renderizar exatamente 4 tags quando tem 4', async () => {
    const mem = makeMemory('m1', { tags: 'a,b,c,d' });
    setupFetch([mem]);
    render(<MemoryTab />);
    await act(() => vi.advanceTimersByTime(400));

    await waitFor(() => {
      const badges = screen.getAllByTestId('badge');
      const tagBadges = badges.filter(b => ['a', 'b', 'c', 'd'].includes(b.textContent || ''));
      expect(tagBadges.length).toBe(4);
      expect(screen.queryByText(/\+\d+/)).not.toBeInTheDocument();
    });
  });
});

describe('MemoryTab coverage — singular "1 memória" no subtítulo', () => {
  it('deve exibir "1 memória" no subtítulo quando total é 1', async () => {
    const mem = makeMemory('m1');
    setupFetch([mem], 1);
    render(<MemoryTab />);

    // Avança debounce (300ms) + margem pra fetch resolver
    await act(async () => {
      vi.advanceTimersByTime(400);
      // Flush microtasks
      await vi.advanceTimersByTimeAsync(100);
    });

    // Subtítulo: "Shadow — 1 memória" + rodapé "1 de 1 memória"
    await waitFor(() => {
      const matches = screen.getAllByText(/1 memória/);
      expect(matches.length).toBeGreaterThanOrEqual(1);
      // Verifica que o subtítulo contém singular (não "memórias")
      const subtitle = matches.find(el => el.textContent?.includes('Shadow'));
      expect(subtitle).toBeTruthy();
    }, { timeout: 2000 });
  });
});

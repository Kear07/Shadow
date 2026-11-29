/**
 * Complemento de cobertura do NotificationsTabContent.
 * O teste existente já cobre ~66.7%. Foco: DisabledState sem disabledReason.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import React from 'react';

const configState = vi.hoisted(() => ({
  config: null as Record<string, unknown> | null,
}));

vi.mock('@/store/ghostConfigStore', () => {
  const store = Object.assign(
    (sel: (s: Record<string, unknown>) => unknown) => sel(configState),
    { getState: () => configState, setState: vi.fn(), subscribe: vi.fn() },
  );
  return { useGhostConfigStore: store };
});

vi.mock('@/lib/settings-events', () => ({ openSettings: vi.fn() }));
vi.mock('@/lib/utils', () => ({ cn: (...args: unknown[]) => args.filter(Boolean).join(' ') }));

const mockFetch = vi.fn();

const { NotificationsTabContent } = await import(
  '@/components/chat/session-sidebar/NotificationsTabContent'
);

beforeEach(() => {
  cleanup();
  vi.clearAllMocks();
  configState.config = { heartbeat: { enabled: false } };
  globalThis.fetch = mockFetch;
});

afterEach(() => cleanup());

describe('NotificationsTabContent coverage — DisabledState sem disabledReason', () => {
  it('deve renderizar disabled state sem banner quando disabledReason é null', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ enabled: false, disabledReason: null }),
    });
    render(React.createElement(NotificationsTabContent));

    await waitFor(() => {
      expect(screen.getByText('Heartbeat desativado')).toBeInTheDocument();
    });
    expect(screen.queryByText('Desligado automaticamente')).not.toBeInTheDocument();
  });

  it('deve renderizar disabled state quando fetch falha', async () => {
    mockFetch.mockRejectedValue(new Error('fail'));
    render(React.createElement(NotificationsTabContent));

    expect(screen.getByText('Heartbeat desativado')).toBeInTheDocument();
    // Sem banner de auto-disable
    await waitFor(() => {
      expect(screen.queryByText('Desligado automaticamente')).not.toBeInTheDocument();
    });
  });
});

describe('NotificationsTabContent coverage — heartbeat-refresh event', () => {
  it('deve refrescar ao receber evento heartbeat-refresh (enabled)', async () => {
    configState.config = { heartbeat: { enabled: true, interval: '30m', ackMaxChars: 300 } };
    mockFetch.mockImplementation((url: string) => {
      if (String(url).includes('/heartbeat/status')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ enabled: true, interval: '30m', checklist: [], config: { enabled: true, interval: '30m' } }) });
      }
      if (String(url).includes('/heartbeat/history')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
      }
      return Promise.resolve({ ok: false });
    });

    render(React.createElement(NotificationsTabContent));

    await waitFor(() => {
      expect(screen.getByText('Checklist')).toBeInTheDocument();
    });

    // Limpar calls e disparar refresh
    mockFetch.mockClear();
    mockFetch.mockImplementation((url: string) => {
      if (String(url).includes('/heartbeat/status')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve({ enabled: true, interval: '30m', checklist: [], config: { enabled: true, interval: '30m' } }) });
      }
      if (String(url).includes('/heartbeat/history')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve([]) });
      }
      return Promise.resolve({ ok: false });
    });

    globalThis.dispatchEvent(new Event('heartbeat-refresh'));

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalled();
    });
  });
});

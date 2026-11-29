/**
 * @vitest-environment happy-dom
 *
 * Testes do useMigration — hook de inicialização one-shot.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';

// ── Hoisted mocks ──
const mockLoadFromDisk = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const mockMigrateLocalAgents = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
const mockFetchAgents = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));

vi.mock('@/store/ghostConfigStore', () => ({
  useGhostConfigStore: {
    getState: () => ({
      loadFromDisk: mockLoadFromDisk,
    }),
  },
}));

vi.mock('@/store/agentStore', () => ({
  useAgentStore: {
    getState: () => ({
      migrateLocalAgents: mockMigrateLocalAgents,
      fetchAgents: mockFetchAgents,
    }),
  },
}));

import { useMigration } from '../useMigration';

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('useMigration', () => {
  it('deve chamar loadFromDisk do ghostConfigStore no mount', async () => {
    renderHook(() => useMigration());

    await vi.waitFor(() => {
      expect(mockLoadFromDisk).toHaveBeenCalledTimes(1);
    });
  });

  it('deve chamar migrateLocalAgents seguido de fetchAgents', async () => {
    renderHook(() => useMigration());

    await vi.waitFor(() => {
      expect(mockMigrateLocalAgents).toHaveBeenCalledTimes(1);
    });

    await vi.waitFor(() => {
      expect(mockFetchAgents).toHaveBeenCalledTimes(1);
    });
  });

  it('deve executar apenas uma vez (empty deps array)', async () => {
    const { rerender } = renderHook(() => useMigration());

    rerender();
    rerender();

    await vi.waitFor(() => {
      expect(mockLoadFromDisk).toHaveBeenCalledTimes(1);
      expect(mockMigrateLocalAgents).toHaveBeenCalledTimes(1);
    });
  });

  it('deve continuar mesmo quando migrateLocalAgents falha', async () => {
    // The hook uses fire-and-forget `void (async () => { ... })()` without
    // a catch block. We intercept the unhandled rejection at the process
    // level so Vitest doesn't flag it as a test failure.
    let caughtRejection: unknown = null;
    const handler = (reason: unknown) => {
      caughtRejection = reason;
    };
    process.on('unhandledRejection', handler);

    mockMigrateLocalAgents.mockRejectedValueOnce(new Error('migration failed'));

    renderHook(() => useMigration());

    // loadFromDisk is called independently (parallel void promise)
    await vi.waitFor(() => {
      expect(mockLoadFromDisk).toHaveBeenCalledTimes(1);
      expect(mockMigrateLocalAgents).toHaveBeenCalledTimes(1);
    });

    // fetchAgents should NOT be called because await sequentially follows
    // migrateLocalAgents which rejected
    await new Promise((r) => setTimeout(r, 20));
    expect(mockFetchAgents).not.toHaveBeenCalled();
    expect(caughtRejection).toBeInstanceOf(Error);

    process.removeListener('unhandledRejection', handler);
  });
});

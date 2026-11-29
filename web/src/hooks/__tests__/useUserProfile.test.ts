/**
 * @vitest-environment happy-dom
 *
 * Testes do useUserProfile — hook de perfil do usuário + helper getInitials.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, cleanup } from '@testing-library/react';

// ─── Reset do cache do módulo entre testes ────────────────────────────

// O hook usa cache no módulo — precisamos resetar entre testes.
// Importamos tudo via import dinâmico pra manter uma única instância do módulo.
let useUserProfile: typeof import('@/hooks/useUserProfile').useUserProfile;
let getInitials: typeof import('@/hooks/useUserProfile').getInitials;

beforeEach(async () => {
  vi.resetModules();
  vi.restoreAllMocks();
  const mod = await import('@/hooks/useUserProfile');
  useUserProfile = mod.useUserProfile;
  getInitials = mod.getInitials;
});

afterEach(cleanup);

// ─── getInitials ──────────────────────────────────────────────────────

describe('getInitials', () => {
  it('deve extrair iniciais de nome composto', () => {
    expect(getInitials('Luiz Schmidt')).toBe('LS');
  });

  it('deve extrair 2 chars de nome simples', () => {
    expect(getInitials('Luiz')).toBe('LU');
  });

  it('deve retornar "?" para string vazia', () => {
    expect(getInitials('')).toBe('?');
    expect(getInitials('  ')).toBe('?');
  });

  it('deve usar primeiro e último nome para 3+ partes', () => {
    expect(getInitials('João Carlos Silva')).toBe('JS');
  });

  it('deve uppercasear', () => {
    expect(getInitials('ana maria')).toBe('AM');
  });
});

// ─── useUserProfile hook ──────────────────────────────────────────────

describe('useUserProfile', () => {
  it('deve retornar null inicialmente e carregar perfil via fetch', async () => {
    const mockProfile = {
      name: 'Test User',
      email: 'test@example.com',
      username: 'testuser',
      os: 'darwin',
      arch: 'arm64',
      shell: '/bin/zsh',
      machine: 'Apple M3',
    };

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ complete: true, profile: mockProfile }),
    }));

    const { result } = renderHook(() => useUserProfile());

    await waitFor(() => {
      expect(result.current).toEqual(expect.objectContaining({
        name: 'Test User',
        email: 'test@example.com',
      }));
    });
  });

  it('deve retornar null quando fetch falha', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Network error')));

    const { result } = renderHook(() => useUserProfile());

    // Espera o fetch resolver e confirma que permanece null
    await waitFor(() => {
      expect(fetch).toHaveBeenCalled();
    });
    expect(result.current).toBeNull();
  });

  it('deve retornar null quando resposta não tem profile', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ complete: false }),
    }));

    const { result } = renderHook(() => useUserProfile());

    await waitFor(() => {
      expect(fetch).toHaveBeenCalled();
    });
    expect(result.current).toBeNull();
  });

  it('deve retornar null quando HTTP não ok', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false }));

    const { result } = renderHook(() => useUserProfile());

    await waitFor(() => {
      expect(fetch).toHaveBeenCalled();
    });
    expect(result.current).toBeNull();
  });
});

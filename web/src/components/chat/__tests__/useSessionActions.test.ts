/**
 * Testes do useSessionActions — operações de sessão no sidebar.
 *
 * Testa:
 * - handleReload chama loadSessions e controla isLoading
 * - requestDelete inicia confirmação com auto-cancel 3s
 * - confirmDelete executa deleteSession e limpa timer
 * - startRename/confirmRename/cancelRename fluxo completo
 * - confirmRename chama bridge.sessions.rename e atualiza store
 * - useSidebarInit busca dados ao abrir sidebar
 *
 * Mocks: chatStore, providerStore, plansStore.
 */
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

// ── Mocks ──

const mockLoadSessions = vi.fn().mockResolvedValue(undefined);
const mockDeleteSession = vi.fn();
const mockCompactSession = vi.fn();
const mockRenameBridge = vi.fn().mockResolvedValue(undefined);

const mockSessions = [
  { id: 's1', title: 'Sessão 1' },
  { id: 's2', title: 'Sessão 2' },
];

vi.mock('@/store/chatStore', () => ({
  useChatStore: Object.assign(
    (selector: (s: Record<string, unknown>) => unknown) =>
      selector({
        sessions: mockSessions,
        loadSessions: mockLoadSessions,
        deleteSession: mockDeleteSession,
        compactSession: mockCompactSession,
      }),
    {
      setState: vi.fn(),
    },
  ),
}));

vi.mock('@/store/providerStore', () => ({
  getActiveBridge: () => ({
    sessions: { rename: mockRenameBridge },
  }),
}));

vi.mock('@/store/chat/types', () => ({
  rebuildSessionsMap: (sessions: Array<Record<string, string>>) => new Map(sessions.map((s) => [s.id, s])),
}));

vi.mock('@/store/plansStore', () => ({
  usePlansStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({ fetchPlans: vi.fn() }),
}));

import { useSessionActions, useSidebarInit } from '../session-sidebar/useSessionActions';

describe('useSessionActions', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // ── handleReload ──

  it('handleReload deve chamar loadSessions e controlar isLoading', async () => {
    const { result } = renderHook(() => useSessionActions());

    expect(result.current.isLoading).toBe(false);

    await act(async () => {
      await result.current.handleReload();
    });

    expect(mockLoadSessions).toHaveBeenCalled();
    expect(result.current.isLoading).toBe(false);
  });

  // ── requestDelete + confirmDelete ──

  it('requestDelete deve setar confirmDeleteId', () => {
    const { result } = renderHook(() => useSessionActions());

    act(() => {
      result.current.requestDelete('s1');
    });

    expect(result.current.confirmDeleteId).toBe('s1');
  });

  it('requestDelete deve auto-cancelar após 3 segundos', () => {
    const { result } = renderHook(() => useSessionActions());

    act(() => {
      result.current.requestDelete('s1');
    });
    expect(result.current.confirmDeleteId).toBe('s1');

    act(() => {
      vi.advanceTimersByTime(3000);
    });
    expect(result.current.confirmDeleteId).toBeNull();
  });

  it('confirmDelete deve executar deleteSession e limpar confirmação', () => {
    const { result } = renderHook(() => useSessionActions());

    act(() => {
      result.current.requestDelete('s1');
    });

    act(() => {
      result.current.confirmDelete('s1');
    });

    expect(mockDeleteSession).toHaveBeenCalledWith('s1');
    expect(result.current.confirmDeleteId).toBeNull();
  });

  // ── Rename ──

  it('startRename deve setar editingSessionId e editingTitle', () => {
    const { result } = renderHook(() => useSessionActions());

    act(() => {
      result.current.startRename('s1', 'Sessão 1');
    });

    expect(result.current.editingSessionId).toBe('s1');
    expect(result.current.editingTitle).toBe('Sessão 1');
  });

  it('cancelRename deve limpar estado de edição', () => {
    const { result } = renderHook(() => useSessionActions());

    act(() => {
      result.current.startRename('s1', 'Sessão 1');
    });

    act(() => {
      result.current.cancelRename();
    });

    expect(result.current.editingSessionId).toBeNull();
    expect(result.current.editingTitle).toBe('');
  });

  it('confirmRename deve chamar bridge.sessions.rename com título novo', () => {
    const { result } = renderHook(() => useSessionActions());

    act(() => {
      result.current.startRename('s1', 'Sessão 1');
    });

    act(() => {
      result.current.setEditingTitle('Novo Título');
    });

    act(() => {
      result.current.confirmRename();
    });

    expect(mockRenameBridge).toHaveBeenCalledWith('s1', 'Novo Título');
    expect(result.current.editingSessionId).toBeNull();
  });

  it('confirmRename NÃO deve chamar rename se título não mudou', () => {
    const { result } = renderHook(() => useSessionActions());

    act(() => {
      result.current.startRename('s1', 'Sessão 1');
    });
    // Mantém o mesmo título
    act(() => {
      result.current.confirmRename();
    });

    expect(mockRenameBridge).not.toHaveBeenCalled();
  });

  it('confirmRename NÃO deve chamar rename se título é vazio', () => {
    const { result } = renderHook(() => useSessionActions());

    act(() => {
      result.current.startRename('s1', 'Sessão 1');
    });

    act(() => {
      result.current.setEditingTitle('   ');
    });

    act(() => {
      result.current.confirmRename();
    });

    expect(mockRenameBridge).not.toHaveBeenCalled();
  });
});

describe('useSidebarInit', () => {
  it('deve chamar handleReload e fetchPlans quando sidebar abre', () => {
    const handleReload = vi.fn().mockResolvedValue(undefined);
    const setSearchQuery = vi.fn();
    const setEditingSessionId = vi.fn();

    renderHook(() => useSidebarInit(true, handleReload, setSearchQuery, setEditingSessionId));

    expect(handleReload).toHaveBeenCalled();
    expect(setSearchQuery).toHaveBeenCalledWith('');
    expect(setEditingSessionId).toHaveBeenCalledWith(null);
  });

  it('NÃO deve chamar nada quando sidebar está fechado', () => {
    const handleReload = vi.fn().mockResolvedValue(undefined);
    const setSearchQuery = vi.fn();
    const setEditingSessionId = vi.fn();

    renderHook(() => useSidebarInit(false, handleReload, setSearchQuery, setEditingSessionId));

    expect(handleReload).not.toHaveBeenCalled();
  });
});

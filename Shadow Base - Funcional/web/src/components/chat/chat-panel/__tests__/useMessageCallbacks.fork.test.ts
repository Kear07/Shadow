/**
 * @vitest-environment happy-dom
 *
 * Testes focados em handleFork do hook useMessageCallbacks.
 *
 * Cenários cobertos:
 * - handleFork chama forkSession com o messageId correto
 * - handleFork está presente no retorno do hook
 * - handleFork é estável entre re-renders (memoizado)
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';

// ── vi.hoisted: mockForkSession disponível dentro da factory do vi.mock ──────
const { mockForkSession } = vi.hoisted(() => {
  return { mockForkSession: vi.fn() };
});

// ── Chat store mock (selector-based, inclui todos os campos usados pelo hook) ──
vi.mock('@/store/chatStore', () => ({
  useChatStore: (selector: (s: Record<string, unknown>) => unknown) =>
    selector({
      messages: [],
      activeSessionId: 'sess-1',
      setReplyingTo: vi.fn(),
      sendMessage: vi.fn(),
      updateMessage: vi.fn(),
      deleteMessage: vi.fn(),
      forkSession: mockForkSession,
    }),
}));

// ── Import após os mocks ──────────────────────────────────────────────────────
import { useMessageCallbacks } from '../useMessageCallbacks';

// ─────────────────────────────────────────────────────────────────────────────

describe('useMessageCallbacks — handleFork', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // ── Presença no retorno ───────────────────────────────────────────────────

  it('deve expor handleFork no retorno do hook', () => {
    const { result } = renderHook(() => useMessageCallbacks());
    expect(typeof result.current.handleFork).toBe('function');
  });

  // ── Comportamento principal ───────────────────────────────────────────────

  it('deve chamar forkSession com o messageId correto', () => {
    const { result } = renderHook(() => useMessageCallbacks());

    act(() => {
      result.current.handleFork('msg-123');
    });

    expect(mockForkSession).toHaveBeenCalledWith('msg-123');
    expect(mockForkSession).toHaveBeenCalledTimes(1);
  });

  it('deve encaminhar o messageId exato, sem modificar', () => {
    const { result } = renderHook(() => useMessageCallbacks());

    const msgId = 'msg-abc-456-xyz';

    act(() => {
      result.current.handleFork(msgId);
    });

    expect(mockForkSession).toHaveBeenCalledWith(msgId);
  });

  it('deve chamar forkSession uma vez por invocação', () => {
    const { result } = renderHook(() => useMessageCallbacks());

    act(() => {
      result.current.handleFork('msg-1');
      result.current.handleFork('msg-2');
      result.current.handleFork('msg-3');
    });

    expect(mockForkSession).toHaveBeenCalledTimes(3);
    expect(mockForkSession).toHaveBeenNthCalledWith(1, 'msg-1');
    expect(mockForkSession).toHaveBeenNthCalledWith(2, 'msg-2');
    expect(mockForkSession).toHaveBeenNthCalledWith(3, 'msg-3');
  });

  // ── Estabilidade (memoização) ─────────────────────────────────────────────

  it('handleFork é estável entre re-renders quando forkSession não mudou', () => {
    const { result, rerender } = renderHook(() => useMessageCallbacks());

    const firstRef = result.current.handleFork;

    rerender();

    expect(result.current.handleFork).toBe(firstRef);
  });
});

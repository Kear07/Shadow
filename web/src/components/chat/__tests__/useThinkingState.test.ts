/**
 * Testes do hook useThinkingState — gerencia timer de duração e copy do thinking.
 *
 * Cenários cobertos:
 * - finalDuration undefined enquanto isThinking=true
 * - finalDuration calculado quando isThinking transiciona true→false
 * - copied inicia false
 * - handleCopy copia conteúdo pro clipboard e seta copied=true
 * - copied volta pra false após ~2s (timer)
 * - handleCopy chama stopPropagation no event
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useThinkingState } from '../thinking/useThinkingState';

describe('useThinkingState', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Mock performance.now — retorna valor controlado
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    // Helper pra avançar performance.now junto com os timers
    (globalThis as unknown as Record<string, unknown>).__advancePerf = (ms: number) => { now += ms; };

    // Mock clipboard
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      writable: true,
      configurable: true,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  // ── Timer duration ──

  it('deve retornar finalDuration undefined enquanto isThinking=true', () => {
    const { result } = renderHook(() => useThinkingState('thinking...', true));
    expect(result.current.finalDuration).toBeUndefined();
  });

  it('deve calcular finalDuration quando isThinking muda de true → false', () => {
    const { result, rerender } = renderHook(
      ({ content, isThinking }) => useThinkingState(content, isThinking),
      { initialProps: { content: 'thinking...', isThinking: true } },
    );

    // Avança performance.now em 3000ms
    ((globalThis as unknown as Record<string, unknown>).__advancePerf as (ms: number) => void)(3000);

    // Transição thinking → done
    rerender({ content: 'thinking done', isThinking: false });

    expect(result.current.finalDuration).toBeGreaterThan(0);
    // Deve ser ~3000 (perf.now voltou 4000 - 1000 start)
    expect(result.current.finalDuration).toBe(3000);
  });

  it('NÃO deve recalcular finalDuration se isThinking já era false', () => {
    const { result, rerender } = renderHook(
      ({ content, isThinking }) => useThinkingState(content, isThinking),
      { initialProps: { content: 'done', isThinking: false } },
    );

    // Rerender sem mudar isThinking
    rerender({ content: 'done updated', isThinking: false });
    expect(result.current.finalDuration).toBeUndefined();
  });

  // ── Copy state ──

  it('deve iniciar com copied=false', () => {
    const { result } = renderHook(() => useThinkingState('text', false));
    expect(result.current.copied).toBe(false);
  });

  it('deve setar copied=true ao chamar handleCopy', async () => {
    const { result } = renderHook(() => useThinkingState('copiar isso', false));

    const mockEvent = { stopPropagation: vi.fn() } as unknown as React.MouseEvent;

    await act(async () => {
      await result.current.handleCopy(mockEvent);
    });

    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('copiar isso');
    expect(mockEvent.stopPropagation).toHaveBeenCalled();
    expect(result.current.copied).toBe(true);
  });

  it('deve resetar copied pra false após 2000ms', async () => {
    const { result } = renderHook(() => useThinkingState('copiar', false));

    const mockEvent = { stopPropagation: vi.fn() } as unknown as React.MouseEvent;

    await act(async () => {
      await result.current.handleCopy(mockEvent);
    });
    expect(result.current.copied).toBe(true);

    // Avança 2000ms — timeout do setCopied(false)
    act(() => { vi.advanceTimersByTime(2000); });
    expect(result.current.copied).toBe(false);
  });

  it('handleCopy não deve jogar erro se clipboard falhar', async () => {
    (navigator.clipboard.writeText as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new Error('denied'),
    );

    const { result } = renderHook(() => useThinkingState('text', false));
    const mockEvent = { stopPropagation: vi.fn() } as unknown as React.MouseEvent;

    // Não deve jogar — catch silencioso
    await act(async () => {
      await result.current.handleCopy(mockEvent);
    });

    // copied permanece false porque writeText falhou antes do setCopied
    expect(result.current.copied).toBe(false);
  });
});

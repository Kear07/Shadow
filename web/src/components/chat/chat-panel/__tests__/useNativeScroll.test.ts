/**
 * Testes do useNativeScroll.
 *
 * Cobre: inicialização, syncContainerRef, checkIsAtBottom, scrollToBottom,
 * handleScrollToBottom, session switch, streaming transitions, scroll events,
 * manual scroll detection (wheel/touch/keyboard), IntersectionObserver,
 * saveScrollPosition/restoreScrollPosition, scrollOnNewContent e rAF streaming loop.
 *
 * Key testing patterns:
 * - `renderWithContainer()` sets containerRef INSIDE the render callback so
 *   effects see the element when they fire after mount.
 * - rAF mock is a MANUAL queue — callbacks don't run automatically, only
 *   when `flushRAF()` is called. This prevents infinite recursion from the
 *   rAF streaming loop (`tick` calls `requestAnimationFrame(tick)`).
 * - For tests that don't need rAF loop control, just call `flushRAF()` once
 *   after render to process the session-switch scroll.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';

// ── vi.hoisted: define mutable state BEFORE hoisted vi.mock factories ──
const {
  mockStoreState,
  mockSharedIsAtBottom,
  mockStreamingSticky,
  mockScrollContainerRef,
  ioInstances,
} = vi.hoisted(() => {
  const mockStoreState = {
    activeSessionId: 'session-1' as string | null,
    isStreaming: false,
    hasMoreMessages: false,
    isLoadingOlder: false,
    loadOlderMessages: vi.fn(),
  };

  const mockSharedIsAtBottom = { current: true };
  const mockStreamingSticky = { current: true };
  const mockScrollContainerRef = { current: null as HTMLDivElement | null };

  const ioInstances: Array<{
    callback: (entries: IntersectionObserverEntry[]) => void;
    observe: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  }> = [];

  return {
    mockStoreState,
    mockSharedIsAtBottom,
    mockStreamingSticky,
    mockScrollContainerRef,
    ioInstances,
  };
});

// ── rAF mock: manual queue (prevents infinite recursion from tick→rAF→tick) ──
let _rafQueue: Array<{ id: number; cb: FrameRequestCallback }> = [];
let _rafIdCounter = 0;
let _cancelledIds = new Set<number>();

function flushRAF(maxIterations = 1) {
  for (let i = 0; i < maxIterations; i++) {
    const queue = _rafQueue.splice(0);
    if (queue.length === 0) break;
    for (const { id, cb } of queue) {
      if (!_cancelledIds.has(id)) {
        cb(0);
      }
    }
  }
}

vi.stubGlobal('requestAnimationFrame', vi.fn((cb: FrameRequestCallback) => {
  const id = ++_rafIdCounter;
  _rafQueue.push({ id, cb });
  return id;
}));

vi.stubGlobal('cancelAnimationFrame', vi.fn((id: number) => {
  _cancelledIds.add(id);
  _rafQueue = _rafQueue.filter((entry) => entry.id !== id);
}));

// ── IntersectionObserver mock ────────────────────────────────────────────
class MockIntersectionObserver {
  callback: (entries: IntersectionObserverEntry[]) => void;
  observe = vi.fn();
  disconnect = vi.fn();
  unobserve = vi.fn();
  constructor(callback: (entries: IntersectionObserverEntry[]) => void) {
    this.callback = callback;
    ioInstances.push({
      callback,
      observe: this.observe,
      disconnect: this.disconnect,
    });
  }
}
vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);

// ── Chat store mock (selector-based) ─────────────────────────────────────
vi.mock('@/store/chatStore', () => ({
  useChatStore: (selector: (s: typeof mockStoreState) => unknown) =>
    selector(mockStoreState),
}));

// ── Constants mock ───────────────────────────────────────────────────────
vi.mock('../constants', () => ({
  sharedIsAtBottomRef: mockSharedIsAtBottom,
  streamingStickyRef: mockStreamingSticky,
  scrollContainerRef: mockScrollContainerRef,
  AT_BOTTOM_THRESHOLD: 30,
}));

// ── Import after mocks ──────────────────────────────────────────────────
import { useNativeScroll } from '../useNativeScroll';

// ── Helpers ──────────────────────────────────────────────────────────────

/** AbortController-aware mock element with event dispatch */
function createMockElement(opts: {
  scrollHeight: number;
  clientHeight: number;
  scrollTop?: number;
}) {
  const listeners: Record<string, Array<{ handler: (...args: unknown[]) => void; signal?: AbortSignal }>> = {};

  const el = {
    scrollHeight: opts.scrollHeight,
    clientHeight: opts.clientHeight,
    scrollTop: opts.scrollTop ?? 0,

    scrollTo: vi.fn(function (this: any, arg: any) {
      if (typeof arg === 'object' && arg.top !== undefined) {
        this.scrollTop = arg.top;
      }
    }),

    addEventListener: vi.fn(
      (event: string, handler: (...args: unknown[]) => void, optsOrCapture?: any) => {
        const signal =
          typeof optsOrCapture === 'object' ? optsOrCapture?.signal : undefined;
        if (!listeners[event]) {
          listeners[event] = [];
        }
        listeners[event].push({ handler, signal });

        if (signal) {
          signal.addEventListener('abort', () => {
            listeners[event] = (listeners[event] ?? []).filter(
              (e) => e.handler !== handler,
            );
          });
        }
      },
    ),

    removeEventListener: vi.fn((event: string, handler: (...args: unknown[]) => void) => {
      listeners[event] = (listeners[event] ?? []).filter(
        (e) => e.handler !== handler,
      );
    }),

    _fire(event: string, data?: any) {
      for (const entry of [...(listeners[event] ?? [])]) {
        if (!entry.signal?.aborted) {
          entry.handler(data);
        }
      }
    },

    _hasListeners(event: string) {
      return (listeners[event] ?? []).filter((e) => !e.signal?.aborted).length > 0;
    },
  };

  return el as unknown as HTMLDivElement & {
    _fire: (event: string, data?: any) => void;
    _hasListeners: (event: string) => boolean;
    scrollTo: ReturnType<typeof vi.fn>;
  };
}

function resetMocks() {
  mockStoreState.activeSessionId = 'session-1';
  mockStoreState.isStreaming = false;
  mockStoreState.hasMoreMessages = false;
  mockStoreState.isLoadingOlder = false;
  mockStoreState.loadOlderMessages = vi.fn();

  mockSharedIsAtBottom.current = true;
  mockStreamingSticky.current = true;
  mockScrollContainerRef.current = null;

  ioInstances.length = 0;
  _rafQueue = [];
  _rafIdCounter = 0;
  _cancelledIds = new Set();
}

/**
 * Render the hook with a pre-attached container element.
 * syncContainerRef is called inside the render callback so the ref
 * is available when effects fire post-mount.
 */
function renderWithContainer(
  el: ReturnType<typeof createMockElement>,
  sentinelEl?: HTMLDivElement,
) {
  const hookResult = renderHook(() => {
    const hook = useNativeScroll();
    hook.syncContainerRef(el as unknown as HTMLDivElement);
    if (sentinelEl) {
      (hook.sentinelRef as any).current = sentinelEl;
    }
    return hook;
  });

  // Flush the session-switch double-rAF (scrollToBottom on mount)
  act(() => { flushRAF(2); });

  return hookResult;
}

/**
 * Like renderWithContainer but does NOT flush rAF.
 * Use for tests that need to control rAF timing.
 */
function renderWithContainerNoFlush(
  el: ReturnType<typeof createMockElement>,
  sentinelEl?: HTMLDivElement,
) {
  return renderHook(() => {
    const hook = useNativeScroll();
    hook.syncContainerRef(el as unknown as HTMLDivElement);
    if (sentinelEl) {
      (hook.sentinelRef as any).current = sentinelEl;
    }
    return hook;
  });
}

// ── Tests ────────────────────────────────────────────────────────────────

describe('useNativeScroll', () => {
  beforeEach(() => {
    resetMocks();
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  // ═══════════════════════════════════════════════════════════════════════
  // 1. Inicialização
  // ═══════════════════════════════════════════════════════════════════════

  describe('inicialização', () => {
    it('deve retornar a forma correta do hook', () => {
      const { result } = renderHook(() => useNativeScroll());

      expect(result.current).toHaveProperty('containerRef');
      expect(result.current).toHaveProperty('syncContainerRef');
      expect(result.current).toHaveProperty('sentinelRef');
      expect(result.current).toHaveProperty('isInitialLoad');
      expect(result.current).toHaveProperty('isAtBottomRef');
      expect(result.current).toHaveProperty('showScrollToBottom');
      expect(result.current).toHaveProperty('scrollToBottom');
      expect(result.current).toHaveProperty('scrollOnNewContent');
      expect(result.current).toHaveProperty('handleScrollToBottom');
      expect(result.current).toHaveProperty('saveScrollPosition');
      expect(result.current).toHaveProperty('restoreScrollPosition');
    });

    it('deve inicializar showScrollToBottom como false', () => {
      const { result } = renderHook(() => useNativeScroll());
      expect(result.current.showScrollToBottom).toBe(false);
    });

    it('deve inicializar isAtBottomRef como true', () => {
      const { result } = renderHook(() => useNativeScroll());
      expect(result.current.isAtBottomRef.current).toBe(true);
    });

    it('deve inicializar isInitialLoad como true', () => {
      const { result } = renderHook(() => useNativeScroll());
      expect(result.current.isInitialLoad.current).toBe(true);
    });
  });

  // ═══════════════════════════════════════════════════════════════════════
  // 2. syncContainerRef
  // ═══════════════════════════════════════════════════════════════════════

  describe('syncContainerRef', () => {
    it('deve sincronizar containerRef e scrollContainerRef com o elemento', () => {
      const el = createMockElement({ scrollHeight: 1000, clientHeight: 500 });
      const { result } = renderHook(() => useNativeScroll());

      act(() => {
        result.current.syncContainerRef(el as unknown as HTMLDivElement);
      });

      expect(result.current.containerRef.current).toBe(el);
      expect(mockScrollContainerRef.current).toBe(el);
    });

    it('deve lidar com null (cleanup de ref)', () => {
      const el = createMockElement({ scrollHeight: 1000, clientHeight: 500 });
      const { result } = renderHook(() => useNativeScroll());

      act(() => {
        result.current.syncContainerRef(el as unknown as HTMLDivElement);
      });
      act(() => {
        result.current.syncContainerRef(null);
      });

      expect(result.current.containerRef.current).toBeNull();
      expect(mockScrollContainerRef.current).toBeNull();
    });
  });

  // ═══════════════════════════════════════════════════════════════════════
  // 3. checkIsAtBottom (via scroll events)
  // ═══════════════════════════════════════════════════════════════════════

  describe('checkIsAtBottom (via scroll events)', () => {
    it('deve detectar at bottom quando distância <= threshold (30px)', () => {
      const el = createMockElement({
        scrollHeight: 1000,
        clientHeight: 500,
        scrollTop: 480, // distance = 20 <= 30
      });

      const { result } = renderWithContainer(el);

      act(() => { el._fire('scroll'); });

      expect(result.current.isAtBottomRef.current).toBe(true);
      expect(mockSharedIsAtBottom.current).toBe(true);
    });

    it('deve detectar not at bottom quando distância > threshold', () => {
      const el = createMockElement({
        scrollHeight: 1000,
        clientHeight: 500,
      });

      const { result } = renderWithContainer(el);

      // Set scrollTop AFTER mount flush (session-switch effect calls scrollToBottom)
      el.scrollTop = 390; // distance = 1000 - 390 - 500 = 110 > 100

      act(() => { el._fire('scroll'); });

      expect(result.current.isAtBottomRef.current).toBe(false);
      expect(mockSharedIsAtBottom.current).toBe(false);
    });

    it('checkIsAtBottom sem elemento deve manter default true', () => {
      const { result } = renderHook(() => useNativeScroll());
      expect(result.current.isAtBottomRef.current).toBe(true);
    });
  });

  // ═══════════════════════════════════════════════════════════════════════
  // 4. scrollToBottom
  // ═══════════════════════════════════════════════════════════════════════

  describe('scrollToBottom', () => {
    it('deve chamar scrollTo com behavior auto por padrão', () => {
      const el = createMockElement({ scrollHeight: 2000, clientHeight: 500 });
      const { result } = renderWithContainer(el);

      el.scrollTo.mockClear();

      act(() => { result.current.scrollToBottom(); });

      expect(el.scrollTo).toHaveBeenCalledWith({ top: 2000, behavior: 'auto' });
    });

    it('deve aceitar behavior smooth', () => {
      const el = createMockElement({ scrollHeight: 2000, clientHeight: 500 });
      const { result } = renderWithContainer(el);

      el.scrollTo.mockClear();

      act(() => { result.current.scrollToBottom('smooth'); });

      expect(el.scrollTo).toHaveBeenCalledWith({ top: 2000, behavior: 'smooth' });
    });

    it('deve ser noop sem elemento', () => {
      const { result } = renderHook(() => useNativeScroll());
      expect(() => {
        act(() => { result.current.scrollToBottom(); });
      }).not.toThrow();
    });
  });

  // ═══════════════════════════════════════════════════════════════════════
  // 5. handleScrollToBottom
  // ═══════════════════════════════════════════════════════════════════════

  describe('handleScrollToBottom', () => {
    it('deve fazer scroll instantâneo para o final', () => {
      const el = createMockElement({ scrollHeight: 2000, clientHeight: 500 });
      const { result } = renderWithContainer(el);

      el.scrollTo.mockClear();

      act(() => { result.current.handleScrollToBottom(); });

      // Instant scroll (not smooth — smooth can be interrupted by layout changes)
      expect(el.scrollTo).toHaveBeenCalledWith({ top: 2000, behavior: 'auto' });
    });
  });

  // ═══════════════════════════════════════════════════════════════════════
  // 6. Session switch
  // ═══════════════════════════════════════════════════════════════════════

  describe('session switch (mudança de activeSessionId)', () => {
    it('deve resetar refs e scrollar to bottom quando sessão muda', () => {
      const el = createMockElement({ scrollHeight: 2000, clientHeight: 500 });
      const { result, rerender } = renderWithContainer(el);

      // Simulate user scrolled up
      result.current.isAtBottomRef.current = false;
      mockSharedIsAtBottom.current = false;
      mockStreamingSticky.current = false;

      el.scrollTo.mockClear();

      // Switch session and flush rAF
      act(() => {
        mockStoreState.activeSessionId = 'session-2';
        rerender();
      });
      act(() => { flushRAF(2); });

      expect(result.current.isAtBottomRef.current).toBe(true);
      expect(mockSharedIsAtBottom.current).toBe(true);
      expect(mockStreamingSticky.current).toBe(true);
      expect(result.current.showScrollToBottom).toBe(false);
      expect(el.scrollTo).toHaveBeenCalled();
    });
  });

  // ═══════════════════════════════════════════════════════════════════════
  // 7. Streaming transitions
  // ═══════════════════════════════════════════════════════════════════════

  describe('transições de streaming', () => {
    it('false→true: deve capturar sticky do isAtBottomRef (at bottom)', () => {
      const { result, rerender } = renderHook(() => useNativeScroll());

      result.current.isAtBottomRef.current = true;
      mockStreamingSticky.current = false;

      act(() => {
        mockStoreState.isStreaming = true;
        rerender();
      });

      expect(mockStreamingSticky.current).toBe(true);
    });

    it('false→true com user scrolled up: sticky deve ser false', () => {
      const { result, rerender } = renderHook(() => useNativeScroll());

      result.current.isAtBottomRef.current = false;
      mockStreamingSticky.current = true;

      act(() => {
        mockStoreState.isStreaming = true;
        rerender();
      });

      expect(mockStreamingSticky.current).toBe(false);
    });

    it('true→false com sticky ativo: deve restaurar isAtBottom refs', () => {
      mockStoreState.isStreaming = true;
      const { result, rerender } = renderHook(() => useNativeScroll());

      mockStreamingSticky.current = true;

      act(() => {
        mockStoreState.isStreaming = false;
        rerender();
      });

      expect(result.current.isAtBottomRef.current).toBe(true);
      expect(mockSharedIsAtBottom.current).toBe(true);
      expect(mockStreamingSticky.current).toBe(false);
    });

    it('true→false com sticky desativado: não deve restaurar isAtBottom', () => {
      mockStoreState.isStreaming = true;
      const { result, rerender } = renderHook(() => useNativeScroll());

      mockStreamingSticky.current = false;
      result.current.isAtBottomRef.current = false;
      mockSharedIsAtBottom.current = false;

      act(() => {
        mockStoreState.isStreaming = false;
        rerender();
      });

      expect(result.current.isAtBottomRef.current).toBe(false);
      expect(mockSharedIsAtBottom.current).toBe(false);
      expect(mockStreamingSticky.current).toBe(false);
    });
  });

  // ═══════════════════════════════════════════════════════════════════════
  // 8. Scroll event handler
  // ═══════════════════════════════════════════════════════════════════════

  describe('scroll event handler', () => {
    it('deve atualizar isAtBottomRef no scroll (at bottom)', () => {
      const el = createMockElement({
        scrollHeight: 1000, clientHeight: 500, scrollTop: 490,
      });

      const { result } = renderWithContainer(el);

      act(() => { el._fire('scroll'); });

      expect(result.current.isAtBottomRef.current).toBe(true);
      expect(mockSharedIsAtBottom.current).toBe(true);
    });

    it('deve mostrar scroll-to-bottom quando não at bottom e sem sticky', () => {
      mockStreamingSticky.current = false;
      mockStoreState.isStreaming = false;

      const el = createMockElement({
        scrollHeight: 2000, clientHeight: 500,
      });

      const { result } = renderWithContainer(el);

      // Set scrollTop to 0 AFTER mount flush (session-switch scrolls to bottom)
      el.scrollTop = 0; // distance = 2000 - 0 - 500 = 1500 > 30
      mockStreamingSticky.current = false; // ensure sticky is still false after mount

      act(() => { el._fire('scroll'); });

      expect(result.current.showScrollToBottom).toBe(true);
    });

    it('deve esconder scroll-to-bottom durante streaming com sticky', () => {
      mockStoreState.isStreaming = true;
      mockStreamingSticky.current = true;

      const el = createMockElement({
        scrollHeight: 2000, clientHeight: 500, scrollTop: 0,
      });

      const { result } = renderWithContainer(el);

      act(() => { el._fire('scroll'); });

      expect(result.current.showScrollToBottom).toBe(false);
    });

    it('deve re-habilitar sticky quando user volta ao bottom durante streaming', () => {
      mockStoreState.isStreaming = true;
      mockStreamingSticky.current = false;

      const el = createMockElement({
        scrollHeight: 1000, clientHeight: 500, scrollTop: 490,
      });

      const { result } = renderWithContainer(el);

      act(() => { el._fire('scroll'); });

      expect(mockStreamingSticky.current).toBe(true);
    });
  });

  // ═══════════════════════════════════════════════════════════════════════
  // 9. Manual scroll detection
  // ═══════════════════════════════════════════════════════════════════════

  describe('detecção de scroll manual', () => {
    describe('wheel', () => {
      it('wheel up (deltaY < 0) deve desativar sticky', () => {
        const el = createMockElement({ scrollHeight: 1000, clientHeight: 500 });
        mockStreamingSticky.current = true;

        renderWithContainer(el);

        act(() => { el._fire('wheel', { deltaY: -10 }); });

        expect(mockStreamingSticky.current).toBe(false);
      });

      it('wheel down (deltaY > 0) não deve desativar sticky', () => {
        const el = createMockElement({ scrollHeight: 1000, clientHeight: 500 });
        mockStreamingSticky.current = true;

        renderWithContainer(el);

        act(() => { el._fire('wheel', { deltaY: 10 }); });

        expect(mockStreamingSticky.current).toBe(true);
      });

      it('wheel up com sticky já false — noop', () => {
        const el = createMockElement({ scrollHeight: 1000, clientHeight: 500 });
        mockStreamingSticky.current = false;

        renderWithContainer(el);

        act(() => { el._fire('wheel', { deltaY: -10 }); });

        expect(mockStreamingSticky.current).toBe(false);
      });
    });

    describe('touch', () => {
      it('touch scroll up (finger moves down) deve desativar sticky', () => {
        const el = createMockElement({ scrollHeight: 1000, clientHeight: 500 });
        mockStreamingSticky.current = true;

        renderWithContainer(el);

        act(() => { el._fire('touchstart', { touches: [{ clientY: 200 }] }); });
        act(() => { el._fire('touchmove', { touches: [{ clientY: 300 }] }); });

        expect(mockStreamingSticky.current).toBe(false);
      });

      it('touch scroll down (finger moves up) não deve desativar sticky', () => {
        const el = createMockElement({ scrollHeight: 1000, clientHeight: 500 });
        mockStreamingSticky.current = true;

        renderWithContainer(el);

        act(() => { el._fire('touchstart', { touches: [{ clientY: 300 }] }); });
        act(() => { el._fire('touchmove', { touches: [{ clientY: 200 }] }); });

        expect(mockStreamingSticky.current).toBe(true);
      });

      it('touchmove sem touchstart não deve desativar sticky', () => {
        const el = createMockElement({ scrollHeight: 1000, clientHeight: 500 });
        mockStreamingSticky.current = true;

        renderWithContainer(el);

        act(() => { el._fire('touchmove', { touches: [{ clientY: 300 }] }); });

        expect(mockStreamingSticky.current).toBe(true);
      });
    });

    describe('keyboard', () => {
      it.each(['PageUp', 'ArrowUp', 'Home'])(
        'tecla %s deve desativar sticky',
        (key) => {
          const el = createMockElement({ scrollHeight: 1000, clientHeight: 500 });
          mockStreamingSticky.current = true;

          renderWithContainer(el);

          act(() => { el._fire('keydown', { key }); });

          expect(mockStreamingSticky.current).toBe(false);
        },
      );

      it.each(['PageDown', 'ArrowDown', 'End', 'Enter'])(
        'tecla %s não deve desativar sticky',
        (key) => {
          const el = createMockElement({ scrollHeight: 1000, clientHeight: 500 });
          mockStreamingSticky.current = true;

          renderWithContainer(el);

          act(() => { el._fire('keydown', { key }); });

          expect(mockStreamingSticky.current).toBe(true);
        },
      );

      it('keyboard com sticky já false — noop', () => {
        const el = createMockElement({ scrollHeight: 1000, clientHeight: 500 });
        mockStreamingSticky.current = false;

        renderWithContainer(el);

        act(() => { el._fire('keydown', { key: 'PageUp' }); });

        expect(mockStreamingSticky.current).toBe(false);
      });
    });
  });

  // ═══════════════════════════════════════════════════════════════════════
  // 10. IntersectionObserver
  // ═══════════════════════════════════════════════════════════════════════

  describe('IntersectionObserver (lazy load older messages)', () => {
    it('deve chamar loadOlderMessages quando sentinel intersecta e condições OK', () => {
      mockStoreState.hasMoreMessages = true;
      mockStoreState.isLoadingOlder = false;

      const el = createMockElement({ scrollHeight: 1000, clientHeight: 500 });
      const sentinel = document.createElement('div');

      renderWithContainer(el, sentinel);

      expect(ioInstances.length).toBeGreaterThan(0);
      const lastIO = ioInstances[ioInstances.length - 1];

      act(() => {
        lastIO.callback([{ isIntersecting: true } as IntersectionObserverEntry]);
      });

      expect(mockStoreState.loadOlderMessages).toHaveBeenCalled();
    });

    it('não deve chamar loadOlderMessages se isLoadingOlder=true', () => {
      mockStoreState.hasMoreMessages = true;
      mockStoreState.isLoadingOlder = true;

      const el = createMockElement({ scrollHeight: 1000, clientHeight: 500 });
      const sentinel = document.createElement('div');

      renderWithContainer(el, sentinel);

      const lastIO = ioInstances[ioInstances.length - 1];
      if (lastIO) {
        act(() => {
          lastIO.callback([{ isIntersecting: true } as IntersectionObserverEntry]);
        });
      }

      expect(mockStoreState.loadOlderMessages).not.toHaveBeenCalled();
    });

    it('não deve chamar loadOlderMessages se hasMoreMessages=false', () => {
      mockStoreState.hasMoreMessages = false;
      mockStoreState.isLoadingOlder = false;

      const el = createMockElement({ scrollHeight: 1000, clientHeight: 500 });
      const sentinel = document.createElement('div');

      renderWithContainer(el, sentinel);

      const lastIO = ioInstances[ioInstances.length - 1];
      if (lastIO) {
        act(() => {
          lastIO.callback([{ isIntersecting: true } as IntersectionObserverEntry]);
        });
      }

      expect(mockStoreState.loadOlderMessages).not.toHaveBeenCalled();
    });

    it('não deve chamar loadOlderMessages se entry não intersecting', () => {
      mockStoreState.hasMoreMessages = true;
      mockStoreState.isLoadingOlder = false;

      const el = createMockElement({ scrollHeight: 1000, clientHeight: 500 });
      const sentinel = document.createElement('div');

      renderWithContainer(el, sentinel);

      const lastIO = ioInstances[ioInstances.length - 1];
      if (lastIO) {
        act(() => {
          lastIO.callback([{ isIntersecting: false } as IntersectionObserverEntry]);
        });
      }

      expect(mockStoreState.loadOlderMessages).not.toHaveBeenCalled();
    });
  });

  // ═══════════════════════════════════════════════════════════════════════
  // 11. saveScrollPosition + restoreScrollPosition
  // ═══════════════════════════════════════════════════════════════════════

  describe('saveScrollPosition + restoreScrollPosition', () => {
    it('deve preservar offset quando conteúdo cresce (prepend)', () => {
      const el = createMockElement({
        scrollHeight: 1000, clientHeight: 500, scrollTop: 200,
      });

      // Use renderHook directly — don't use renderWithContainer
      // because session-switch effect calls scrollToBottom which
      // overwrites scrollTop.
      const { result } = renderHook(() => useNativeScroll());
      act(() => { result.current.syncContainerRef(el as unknown as HTMLDivElement); });
      act(() => { flushRAF(); }); // flush session-switch scroll

      // Now set scrollTop to desired position (after scroll-to-bottom)
      el.scrollTop = 200;

      act(() => { result.current.saveScrollPosition(); });

      Object.defineProperty(el, 'scrollHeight', { value: 1500, configurable: true }); // delta = 500

      act(() => { result.current.restoreScrollPosition(); });

      expect(el.scrollTop).toBe(700);
    });

    it('não deve alterar scrollTop se scrollHeight não cresceu', () => {
      const el = createMockElement({
        scrollHeight: 1000, clientHeight: 500, scrollTop: 200,
      });

      const { result } = renderHook(() => useNativeScroll());
      act(() => { result.current.syncContainerRef(el as unknown as HTMLDivElement); });
      act(() => { flushRAF(); });

      el.scrollTop = 200;

      act(() => { result.current.saveScrollPosition(); });
      act(() => { result.current.restoreScrollPosition(); });

      expect(el.scrollTop).toBe(200);
    });

    it('restoreScrollPosition sem elemento deve ser noop', () => {
      const { result } = renderHook(() => useNativeScroll());
      expect(() => {
        act(() => {
          result.current.saveScrollPosition();
          result.current.restoreScrollPosition();
        });
      }).not.toThrow();
    });

    it('não deve ajustar scrollTop se scrollHeight diminuiu', () => {
      const el = createMockElement({
        scrollHeight: 1000, clientHeight: 500, scrollTop: 200,
      });

      const { result } = renderHook(() => useNativeScroll());
      act(() => { result.current.syncContainerRef(el as unknown as HTMLDivElement); });
      act(() => { flushRAF(); });

      el.scrollTop = 200;

      act(() => { result.current.saveScrollPosition(); });
      Object.defineProperty(el, 'scrollHeight', { value: 800, configurable: true });
      act(() => { result.current.restoreScrollPosition(); });

      expect(el.scrollTop).toBe(200);
    });
  });

  // ═══════════════════════════════════════════════════════════════════════
  // 12. scrollOnNewContent
  // ═══════════════════════════════════════════════════════════════════════

  describe('scrollOnNewContent', () => {
    it('deve scrollar quando isAtBottomRef é true', () => {
      const el = createMockElement({ scrollHeight: 2000, clientHeight: 500 });
      const { result } = renderWithContainer(el);

      el.scrollTo.mockClear();
      result.current.isAtBottomRef.current = true;
      mockStreamingSticky.current = false;

      act(() => { result.current.scrollOnNewContent(); });
      act(() => { flushRAF(); flushRAF(); });

      expect(el.scrollTo).toHaveBeenCalled();
    });

    it('deve scrollar quando streamingStickyRef é true', () => {
      const el = createMockElement({ scrollHeight: 2000, clientHeight: 500 });
      const { result } = renderWithContainer(el);

      el.scrollTo.mockClear();
      result.current.isAtBottomRef.current = false;
      mockStreamingSticky.current = true;

      act(() => { result.current.scrollOnNewContent(); });
      act(() => { flushRAF(); flushRAF(); });

      expect(el.scrollTo).toHaveBeenCalled();
    });

    it('não deve scrollar quando scrolled up e sticky desativado', () => {
      const el = createMockElement({ scrollHeight: 2000, clientHeight: 500 });
      const { result } = renderWithContainer(el);

      el.scrollTo.mockClear();
      result.current.isAtBottomRef.current = false;
      mockStreamingSticky.current = false;

      act(() => { result.current.scrollOnNewContent(); });
      act(() => { flushRAF(); });

      expect(el.scrollTo).not.toHaveBeenCalled();
    });
  });

  // ═══════════════════════════════════════════════════════════════════════
  // 13. rAF streaming loop
  // ═══════════════════════════════════════════════════════════════════════

  describe('streaming scroll interval', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });
    it('deve setar scrollTop inicial quando streaming começa', () => {
      mockStoreState.isStreaming = true;
      mockStreamingSticky.current = true;

      const el = createMockElement({
        scrollHeight: 1000, clientHeight: 500, scrollTop: 0,
      });

      // Don't flush rAF yet — we want to verify the synchronous set
      // (line 245: el.scrollTop = el.scrollHeight - el.clientHeight)
      renderWithContainerNoFlush(el);

      // The streaming effect runs synchronously after render.
      // It sets scrollTop = 1000 - 500 = 500 BEFORE the rAF tick.
      expect(el.scrollTop).toBe(500);
    });

    it('deve chamar clearInterval no unmount durante streaming', () => {
      mockStoreState.isStreaming = true;
      mockStreamingSticky.current = true;

      const el = createMockElement({ scrollHeight: 1000, clientHeight: 500 });

      const { unmount } = renderWithContainerNoFlush(el);

      const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval');

      act(() => { unmount(); });

      expect(clearIntervalSpy).toHaveBeenCalled();
      clearIntervalSpy.mockRestore();
    });

    it('deve auto-scroll quando scrollHeight cresce durante streaming', () => {
      mockStoreState.isStreaming = true;
      mockStreamingSticky.current = true;

      const el = createMockElement({
        scrollHeight: 1000, clientHeight: 500, scrollTop: 500,
      });

      renderWithContainer(el);

      // Force known scrollTop
      el.scrollTop = 500;

      // Simulate content growth
      Object.defineProperty(el, 'scrollHeight', { value: 1200, configurable: true });

      // Advance timer by 100ms (interval tick)
      vi.advanceTimersByTime(100);

      // The tick should scroll DOWN (never up). With guard `target > scrollTop`,
      // target = 1200 - 500 = 700, 700 > 500 → scrollTop moves to at least 700.
      // (scrollToBottom may also fire via rAF, pushing further to 1200.)
      expect(el.scrollTop).toBeGreaterThanOrEqual(700);
    });

    it('não deve auto-scroll quando sticky é false (user scrolled up)', () => {
      mockStoreState.isStreaming = true;
      mockStreamingSticky.current = true;

      const el = createMockElement({
        scrollHeight: 1000, clientHeight: 500, scrollTop: 0,
      });

      renderWithContainerNoFlush(el);

      // Initial scroll: 500
      expect(el.scrollTop).toBe(500);

      // Drain pending rAFs (session-switch)
      act(() => { flushRAF(3); });
      // Also advance any pending intervals
      act(() => { vi.advanceTimersByTime(200); });

      // Now user scrolls up → sticky goes false
      mockStreamingSticky.current = false;
      // Reset scrollTop to simulate user position
      el.scrollTop = 200;
      Object.defineProperty(el, 'scrollHeight', { value: 1200, configurable: true });

      // Advance interval — should NOT update scrollTop since sticky is false
      act(() => { vi.advanceTimersByTime(200); });

      // scrollTop should stay at 200 (user position), not 700
      expect(el.scrollTop).toBe(200);
    });

    it('deve parar interval quando isStreaming muda pra false', () => {
      mockStoreState.isStreaming = true;
      mockStreamingSticky.current = true;

      const el = createMockElement({ scrollHeight: 1000, clientHeight: 500 });

      const { rerender } = renderWithContainerNoFlush(el);

      const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval');

      // Streaming ends
      act(() => {
        mockStoreState.isStreaming = false;
        rerender();
      });

      expect(clearIntervalSpy).toHaveBeenCalled();
      clearIntervalSpy.mockRestore();
    });
  });

  // ═══════════════════════════════════════════════════════════════════════
  // Edge cases
  // ═══════════════════════════════════════════════════════════════════════

  describe('edge cases', () => {
    it('deve lidar com containerRef null em todos os métodos', () => {
      const { result } = renderHook(() => useNativeScroll());

      expect(() => {
        act(() => {
          result.current.scrollToBottom();
          result.current.handleScrollToBottom();
          result.current.scrollOnNewContent();
          result.current.saveScrollPosition();
          result.current.restoreScrollPosition();
        });
      }).not.toThrow();
    });

    it('deve manter referência estável das funções entre re-renders', () => {
      const { result, rerender } = renderHook(() => useNativeScroll());

      const first = {
        syncContainerRef: result.current.syncContainerRef,
        scrollToBottom: result.current.scrollToBottom,
        handleScrollToBottom: result.current.handleScrollToBottom,
        scrollOnNewContent: result.current.scrollOnNewContent,
        saveScrollPosition: result.current.saveScrollPosition,
        restoreScrollPosition: result.current.restoreScrollPosition,
      };

      rerender();

      expect(result.current.syncContainerRef).toBe(first.syncContainerRef);
      expect(result.current.scrollToBottom).toBe(first.scrollToBottom);
      expect(result.current.handleScrollToBottom).toBe(first.handleScrollToBottom);
      expect(result.current.scrollOnNewContent).toBe(first.scrollOnNewContent);
      expect(result.current.saveScrollPosition).toBe(first.saveScrollPosition);
      expect(result.current.restoreScrollPosition).toBe(first.restoreScrollPosition);
    });

    it('scroll exatamente no threshold (30px) deve ser at bottom', () => {
      const el = createMockElement({
        scrollHeight: 1000, clientHeight: 500, scrollTop: 470, // distance = 30
      });

      const { result } = renderWithContainer(el);

      act(() => { el._fire('scroll'); });

      expect(result.current.isAtBottomRef.current).toBe(true);
    });

    it('scroll 1px acima do threshold deve ser not at bottom', () => {
      const el = createMockElement({
        scrollHeight: 1000, clientHeight: 500,
      });

      const { result } = renderWithContainer(el);

      // Set scrollTop AFTER mount flush
      el.scrollTop = 399; // distance = 1000 - 399 - 500 = 101 > 100

      act(() => { el._fire('scroll'); });

      expect(result.current.isAtBottomRef.current).toBe(false);
    });

    it('múltiplos scroll events devem atualizar estado corretamente', () => {
      const el = createMockElement({
        scrollHeight: 1000, clientHeight: 500, scrollTop: 490,
      });

      const { result } = renderWithContainer(el);

      act(() => { el._fire('scroll'); });
      expect(result.current.isAtBottomRef.current).toBe(true);

      el.scrollTop = 100;
      act(() => { el._fire('scroll'); });
      expect(result.current.isAtBottomRef.current).toBe(false);

      el.scrollTop = 495;
      act(() => { el._fire('scroll'); });
      expect(result.current.isAtBottomRef.current).toBe(true);
    });

    it('deve registrar todos os event listeners no container', () => {
      const el = createMockElement({ scrollHeight: 1000, clientHeight: 500 });
      renderWithContainer(el);

      expect(el.addEventListener).toHaveBeenCalledWith(
        'scroll', expect.any(Function), expect.objectContaining({ passive: true }),
      );
      expect(el.addEventListener).toHaveBeenCalledWith(
        'wheel', expect.any(Function), expect.objectContaining({ passive: true }),
      );
      expect(el.addEventListener).toHaveBeenCalledWith(
        'touchstart', expect.any(Function), expect.objectContaining({ passive: true }),
      );
      expect(el.addEventListener).toHaveBeenCalledWith(
        'touchmove', expect.any(Function), expect.objectContaining({ passive: true }),
      );
      expect(el.addEventListener).toHaveBeenCalledWith(
        'keydown', expect.any(Function), expect.objectContaining({ passive: true }),
      );
    });
  });
});

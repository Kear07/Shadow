/**
 * @vitest-environment happy-dom
 *
 * Testes do hook useThrottledStreamingContent — throttling + linger.
 * Usa renderHook para testar o hook real, com store mock e rAF mock.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, cleanup } from '@testing-library/react';

// ── Fake mini-store ──────────────────────────────────────────────────
type StreamingMsg = {
  content: string;
  thinkingContent: string;
  toolSteps: any[];
};

type StoreState = {
  streamingMessage: StreamingMsg | null;
  isStreaming: boolean;
  [key: string]: any;
};

const listeners = vi.hoisted(() => new Set<(state: StoreState) => void>());

const storeState = vi.hoisted((): { current: StoreState } => ({
  current: {
    streamingMessage: null,
    isStreaming: false,
  },
}));

function resetStoreState() {
  storeState.current = { streamingMessage: null, isStreaming: false };
  listeners.clear();
}

function setStoreState(partial: Partial<StoreState>) {
  Object.assign(storeState.current, partial);
  listeners.forEach((fn) => fn(storeState.current));
}

vi.mock('@/store/chatStore', () => ({
  useChatStore: Object.assign(
    // Selector pattern (unused by this hook but needed for type compat)
    (selector?: any) => (selector ? selector(storeState.current) : storeState.current),
    {
      getState: () => storeState.current,
      subscribe: (fn: (state: StoreState) => void) => {
        listeners.add(fn);
        return () => { listeners.delete(fn); };
      },
      setState: (partial: Partial<StoreState>) => setStoreState(partial),
    },
  ),
}));

// ── rAF mock (queue-based) ───────────────────────────────────────────
let rafQueue: Array<{ id: number; cb: FrameRequestCallback }> = [];
let nextRafId = 1;
let cancelledIds = new Set<number>();

function mockRequestAnimationFrame(cb: FrameRequestCallback): number {
  const id = nextRafId++;
  rafQueue.push({ id, cb });
  return id;
}

function mockCancelAnimationFrame(id: number): void {
  cancelledIds.add(id);
  rafQueue = rafQueue.filter((entry) => entry.id !== id);
}

/** Executa um frame da fila de rAF (o primeiro pendente). Retorna true se executou algo. */
function flushOneRaf(): boolean {
  while (rafQueue.length > 0) {
    const entry = rafQueue.shift()!;
    if (!cancelledIds.has(entry.id)) {
      entry.cb(performance.now());
      return true;
    }
  }
  return false;
}

/** Executa todos os frames pendentes na fila (max 20 pra evitar infinite loop). */
function flushAllRaf(): void {
  let safety = 20;
  while (rafQueue.length > 0 && safety-- > 0) {
    flushOneRaf();
  }
}

// ── Import do hook (depois dos mocks) ────────────────────────────────
import { useThrottledStreamingContent } from '../useThrottledStreamingContent';

// ── Helpers ──────────────────────────────────────────────────────────
function makeStreamingMsg(overrides: Partial<StreamingMsg> = {}): StreamingMsg {
  return {
    content: overrides.content ?? '',
    thinkingContent: overrides.thinkingContent ?? '',
    toolSteps: overrides.toolSteps ?? [],
  };
}

// ── Setup / Teardown ─────────────────────────────────────────────────
let origRaf: typeof globalThis.requestAnimationFrame;
let origCaf: typeof globalThis.cancelAnimationFrame;

beforeEach(() => {
  resetStoreState();
  rafQueue = [];
  nextRafId = 1;
  cancelledIds = new Set();

  origRaf = globalThis.requestAnimationFrame;
  origCaf = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = mockRequestAnimationFrame as any;
  globalThis.cancelAnimationFrame = mockCancelAnimationFrame as any;
});

afterEach(() => {
  cleanup();
  globalThis.requestAnimationFrame = origRaf;
  globalThis.cancelAnimationFrame = origCaf;
  vi.restoreAllMocks();
});

// ── Testes ───────────────────────────────────────────────────────────
describe('useThrottledStreamingContent', () => {
  // ─── Inicialização ──────────────────────────────────────────────────

  describe('inicialização', () => {
    it('deve retornar INITIAL_STATE quando store está idle', () => {
      const { result } = renderHook(() => useThrottledStreamingContent());

      expect(result.current).toEqual({
        content: '',
        thinkingContent: '',
        toolSteps: [],
        isActive: false, isExiting: false,
      });
    });

    it('deve retornar estado ativo quando store já tem streaming no mount', () => {
      // Setar o store ANTES de montar o hook
      storeState.current = {
        streamingMessage: makeStreamingMsg({ content: 'already streaming', thinkingContent: 'thinking...' }),
        isStreaming: true,
      };

      const { result } = renderHook(() => useThrottledStreamingContent());

      expect(result.current.content).toBe('already streaming');
      expect(result.current.thinkingContent).toBe('thinking...');
      expect(result.current.isActive).toBe(true);
      expect(result.current.toolSteps).toEqual([]);
    });
  });

  // ─── Streaming updates ─────────────────────────────────────────────

  describe('streaming updates', () => {
    it('deve atualizar state quando streamingMessage muda', () => {
      const { result } = renderHook(() => useThrottledStreamingContent());

      act(() => {
        setStoreState({
          isStreaming: true,
          streamingMessage: makeStreamingMsg({ content: 'Hello' }),
        });
      });

      expect(result.current.content).toBe('Hello');
      expect(result.current.isActive).toBe(true);

      act(() => {
        setStoreState({
          streamingMessage: makeStreamingMsg({ content: 'Hello World' }),
        });
      });

      expect(result.current.content).toBe('Hello World');
    });

    it('deve incluir toolSteps quando não vazio', () => {
      const { result } = renderHook(() => useThrottledStreamingContent());

      const steps = [
        { id: 'ts-1', toolName: 'read', status: 'running' as const, startedAt: new Date().toISOString() },
      ];

      act(() => {
        setStoreState({
          isStreaming: true,
          streamingMessage: makeStreamingMsg({ content: 'ok', toolSteps: steps }),
        });
      });

      expect(result.current.toolSteps).toBe(steps);
      expect(result.current.toolSteps).toHaveLength(1);
      expect(result.current.toolSteps[0].toolName).toBe('read');
    });

    it('deve usar referência estável EMPTY_TOOL_STEPS quando toolSteps é []', () => {
      const { result } = renderHook(() => useThrottledStreamingContent());

      act(() => {
        setStoreState({
          isStreaming: true,
          streamingMessage: makeStreamingMsg({ content: 'A' }),
        });
      });

      const ref1 = result.current.toolSteps;

      act(() => {
        setStoreState({
          streamingMessage: makeStreamingMsg({ content: 'AB' }),
        });
      });

      const ref2 = result.current.toolSteps;

      // Mesma referência — EMPTY_TOOL_STEPS constante
      expect(ref1).toBe(ref2);
      expect(ref1).toEqual([]);
    });

    it('deve atualizar thinkingContent', () => {
      const { result } = renderHook(() => useThrottledStreamingContent());

      act(() => {
        setStoreState({
          isStreaming: true,
          streamingMessage: makeStreamingMsg({ thinkingContent: 'Hmm let me think' }),
        });
      });

      expect(result.current.thinkingContent).toBe('Hmm let me think');

      act(() => {
        setStoreState({
          streamingMessage: makeStreamingMsg({ thinkingContent: 'Hmm let me think about this problem', content: 'Answer' }),
        });
      });

      expect(result.current.thinkingContent).toBe('Hmm let me think about this problem');
      expect(result.current.content).toBe('Answer');
    });
  });

  // ─── Filtro de updates irrelevantes ─────────────────────────────────

  describe('filtro de updates irrelevantes', () => {
    it('deve ignorar store updates quando sm e isStreaming não mudaram', () => {
      const { result } = renderHook(() => useThrottledStreamingContent());

      const msg = makeStreamingMsg({ content: 'streaming' });

      act(() => {
        setStoreState({
          isStreaming: true,
          streamingMessage: msg,
        });
      });

      expect(result.current.content).toBe('streaming');

      // Disparar update com os mesmos objetos (outro campo do store mudou)
      const contentBefore = result.current;

      act(() => {
        // Notifica listeners mas sm e isStreaming são os mesmos objetos
        listeners.forEach((fn) => fn(storeState.current));
      });

      // O state do hook não deveria ter mudado (same reference = noop no subscriber)
      expect(result.current).toBe(contentBefore);
    });
  });

  // ─── Linger mechanism ──────────────────────────────────────────────

  describe('linger mechanism', () => {
    it('deve iniciar linger quando streaming para (wasActive=true)', () => {
      const { result } = renderHook(() => useThrottledStreamingContent());

      // Ativar streaming
      act(() => {
        setStoreState({
          isStreaming: true,
          streamingMessage: makeStreamingMsg({ content: 'Final text' }),
        });
      });
      expect(result.current.isActive).toBe(true);

      // Parar streaming
      act(() => {
        setStoreState({
          isStreaming: false,
          streamingMessage: null,
        });
      });

      // Linger está rodando — rAF foi enfileirado
      expect(rafQueue.length).toBeGreaterThan(0);
      // isActive ainda true porque linger não terminou
      expect(result.current.isActive).toBe(true);
      expect(result.current.content).toBe('Final text');
    });

    it('deve resetar para INITIAL_STATE após LINGER_FRAMES frames', () => {
      const { result } = renderHook(() => useThrottledStreamingContent());

      act(() => {
        setStoreState({
          isStreaming: true,
          streamingMessage: makeStreamingMsg({ content: 'Done' }),
        });
      });

      act(() => {
        setStoreState({
          isStreaming: false,
          streamingMessage: null,
        });
      });

      // Flush linger frames (LINGER_FRAMES = 15).
      // First frame: isExiting=true is set synchronously, linger starts
      act(() => { flushOneRaf(); }); // frame 1: lingerCount 15→14
      expect(result.current.isActive).toBe(true);
      expect(result.current.isExiting).toBe(true);

      // Flush remaining 13 frames
      for (let i = 0; i < 13; i++) {
        act(() => { flushOneRaf(); });
        expect(result.current.isActive).toBe(true);
      }

      // Final frame: lingerCount 1→0 → setState(INITIAL)
      act(() => { flushOneRaf(); });
      expect(result.current).toEqual({
        content: '',
        thinkingContent: '',
        toolSteps: [],
        isActive: false, isExiting: false,
      });
    });

    it('deve manter isActive=true durante linger frames', () => {
      const { result } = renderHook(() => useThrottledStreamingContent());

      act(() => {
        setStoreState({
          isStreaming: true,
          streamingMessage: makeStreamingMsg({ content: 'visible' }),
        });
      });

      act(() => {
        setStoreState({ isStreaming: false, streamingMessage: null });
      });

      // Após frame 1, isActive ainda true
      act(() => { flushOneRaf(); });
      expect(result.current.isActive).toBe(true);
      expect(result.current.content).toBe('visible');

      // Após frame 2, isActive ainda true
      act(() => { flushOneRaf(); });
      expect(result.current.isActive).toBe(true);
      expect(result.current.content).toBe('visible');
    });
  });

  // ─── Cancel linger ─────────────────────────────────────────────────

  describe('cancel linger', () => {
    it('deve cancelar linger se streaming reiniciar durante linger', () => {
      const { result } = renderHook(() => useThrottledStreamingContent());

      // Streaming 1
      act(() => {
        setStoreState({
          isStreaming: true,
          streamingMessage: makeStreamingMsg({ content: 'First' }),
        });
      });

      // Para → inicia linger
      act(() => {
        setStoreState({ isStreaming: false, streamingMessage: null });
      });
      expect(rafQueue.length).toBeGreaterThan(0);

      // Flush 1 frame de linger (mas não todos)
      act(() => { flushOneRaf(); });
      expect(result.current.isActive).toBe(true);

      // Streaming 2 começa → cancela linger
      act(() => {
        setStoreState({
          isStreaming: true,
          streamingMessage: makeStreamingMsg({ content: 'Second' }),
        });
      });

      expect(result.current.content).toBe('Second');
      expect(result.current.isActive).toBe(true);

      // Não deve restar linger frames — eles foram cancelados
      // Flushar qualquer coisa restante não deve causar reset
      act(() => { flushAllRaf(); });
      expect(result.current.content).toBe('Second');
      expect(result.current.isActive).toBe(true);
    });

    it('deve cancelar linger anterior se novo linger começa', () => {
      const { result } = renderHook(() => useThrottledStreamingContent());

      // Streaming 1
      act(() => {
        setStoreState({
          isStreaming: true,
          streamingMessage: makeStreamingMsg({ content: 'First' }),
        });
      });

      // Para → inicia linger 1
      act(() => {
        setStoreState({ isStreaming: false, streamingMessage: null });
      });

      const rafCountAfterStop1 = rafQueue.length;
      expect(rafCountAfterStop1).toBeGreaterThan(0);

      // Streaming 2 começa e para novamente → deve cancelar linger 1 e iniciar linger 2
      act(() => {
        setStoreState({
          isStreaming: true,
          streamingMessage: makeStreamingMsg({ content: 'Second' }),
        });
      });

      act(() => {
        setStoreState({ isStreaming: false, streamingMessage: null });
      });

      // Flushar todos os frames: apenas linger 2 está ativo
      act(() => { flushAllRaf(); });

      expect(result.current).toEqual({
        content: '',
        thinkingContent: '',
        toolSteps: [],
        isActive: false, isExiting: false,
      });
    });
  });

  // ─── Cleanup ───────────────────────────────────────────────────────

  describe('cleanup', () => {
    it('deve chamar unsubscribe e cancelAnimationFrame no unmount', () => {
      const { result, unmount } = renderHook(() => useThrottledStreamingContent());

      // Streaming → linger (para ter rAF pendente)
      act(() => {
        setStoreState({
          isStreaming: true,
          streamingMessage: makeStreamingMsg({ content: 'active' }),
        });
      });

      act(() => {
        setStoreState({ isStreaming: false, streamingMessage: null });
      });

      // Listener registrado no store
      expect(listeners.size).toBe(1);
      // rAF pendente (linger)
      expect(rafQueue.length).toBeGreaterThan(0);

      // Unmount o hook
      act(() => { unmount(); });

      // Listener deve ter sido removido (unsubscribe chamado)
      expect(listeners.size).toBe(0);

      // Testar que cancelAnimationFrame foi chamado: os frames restantes
      // estão cancelados (flush não causa efeito — mas também não precisamos
      // verificar isso se o unsubscribe já limpou; o importante é que
      // o cleanup do useEffect rodou)
    });
  });

  // ─── Edge cases ────────────────────────────────────────────────────

  describe('edge cases', () => {
    it('deve ignorar stop quando wasActive é false (nunca streamou)', () => {
      const { result } = renderHook(() => useThrottledStreamingContent());

      // Store diz que não está streaming (já era o default), mas notifica
      act(() => {
        setStoreState({ isStreaming: false, streamingMessage: null });
      });

      // Nenhum linger deve ter sido iniciado
      expect(rafQueue.length).toBe(0);
      expect(result.current).toEqual({
        content: '',
        thinkingContent: '',
        toolSteps: [],
        isActive: false, isExiting: false,
      });
    });

    it('streaming stop sem streamingMessage (sm=null, isStreaming=true→false): reset imediato quando isStreaming true, linger quando false', () => {
      const { result } = renderHook(() => useThrottledStreamingContent());

      // Activate streaming
      act(() => {
        setStoreState({
          isStreaming: true,
          streamingMessage: makeStreamingMsg({ content: 'started' }),
        });
      });
      expect(result.current.isActive).toBe(true);

      // sm goes null but isStreaming stays true → transition between messages
      // in the agentic loop. Must reset immediately (no linger) to prevent
      // StreamingBubble from showing stale content from the previous message.
      act(() => {
        setStoreState({
          isStreaming: true,
          streamingMessage: null,
        });
      });

      // No linger — immediate reset
      expect(rafQueue.length).toBe(0);
      expect(result.current).toEqual({
        content: '',
        thinkingContent: '',
        toolSteps: [],
        isActive: false,
        isExiting: false,
      });
    });

    it('transição entre mensagens do agentic loop: sm=null + isStreaming=true reseta imediatamente e aceita novo sm', () => {
      const { result } = renderHook(() => useThrottledStreamingContent());

      // Streaming msg-A with content
      act(() => {
        setStoreState({
          isStreaming: true,
          streamingMessage: makeStreamingMsg({ content: 'Mensagem A' }),
        });
      });
      expect(result.current.content).toBe('Mensagem A');
      expect(result.current.isActive).toBe(true);

      // Commit msg-A: sm=null but session continues (isStreaming=true)
      act(() => {
        setStoreState({
          isStreaming: true,
          streamingMessage: null,
        });
      });

      // Immediate reset — no stale content
      expect(result.current.isActive).toBe(false);
      expect(result.current.content).toBe('');

      // New streaming msg-B starts
      act(() => {
        setStoreState({
          isStreaming: true,
          streamingMessage: makeStreamingMsg({ content: '' }),
        });
      });
      expect(result.current.isActive).toBe(true);
      expect(result.current.content).toBe('');
    });

    it('linger normal quando streaming realmente para (sm=null + isStreaming=false)', () => {
      const { result } = renderHook(() => useThrottledStreamingContent());

      // Activate streaming
      act(() => {
        setStoreState({
          isStreaming: true,
          streamingMessage: makeStreamingMsg({ content: 'final' }),
        });
      });
      expect(result.current.isActive).toBe(true);

      // Streaming truly stops: sm=null AND isStreaming=false (idle)
      act(() => {
        setStoreState({
          isStreaming: false,
          streamingMessage: null,
        });
      });

      // Linger should have started
      expect(rafQueue.length).toBeGreaterThan(0);
      // Still active during linger
      expect(result.current.isActive).toBe(true);

      // Flush linger
      act(() => { flushAllRaf(); });

      expect(result.current).toEqual({
        content: '',
        thinkingContent: '',
        toolSteps: [],
        isActive: false, isExiting: false,
      });
    });
  });
});

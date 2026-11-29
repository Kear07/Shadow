/**
 * Hook que fornece conteúdo de streaming throttled.
 *
 * Problema que resolve:
 * Cada token SSE (~50-200/s) cria um novo objeto `streamingMessage` no store,
 * causando re-render de TODOS os subscribers (Footer, StreamingBubble, etc.).
 * ReactMarkdown re-parseia o markdown inteiro a cada token, MutationObserver
 * re-anima nós existentes, e o sanitizeStreamContent roda regex pesada.
 *
 * Solução:
 * Subscreve ao store fora do React via `useChatStore.subscribe()`.
 * Como streaming-actions já faz rAF batching (set() roda no máximo 1x/frame),
 * o subscriber também é chamado no máximo 1x/frame — então fazemos setState
 * **síncrono** no subscriber, eliminando o frame extra de delay que o rAF#2
 * anterior causava.
 *
 * Resultado: o React re-render acontece no MESMO frame que o store update,
 * e o useLayoutEffect no StreamingListItem faz autoscroll ANTES do paint.
 * Pipeline: token SSE → rAF#1 → set() → subscriber → setState → render
 *           → useLayoutEffect → autoscroll → paint (tudo no mesmo frame).
 *
 * Phase 3 — Linger:
 * Quando streaming para (idle commit), o Footer desmontaria a streaming
 * bubble antes de Virtuoso renderizar os items commitados — causando um
 * flash branco. Para evitar isso, o hook "lingera" o último snapshot por
 * LINGER_FRAMES frames extras (rAF), mantendo a bubble visível enquanto
 * Virtuoso mede e renderiza os novos items. Após o linger, isActive vai
 * pra false e o Footer desmonta a bubble suavemente.
 */
import { useState, useEffect, useRef } from "react";
import { useChatStore } from "@/store/chatStore";
import type { ToolStep } from "@shadow/shared";

interface ThrottledStreamingContent {
  /** Conteúdo de texto acumulado */
  content: string;
  /** Conteúdo de pensamento (thinking/reasoning) */
  thinkingContent: string;
  /** Tool steps ativos */
  toolSteps: ToolStep[];
  /** Se há streaming ativo (inclui linger/exit period) */
  isActive: boolean;
  /** Se está na fase de saída (fade-out) — true durante o linger period */
  isExiting: boolean;
}

const EMPTY_TOOL_STEPS: ToolStep[] = [];

const INITIAL_STATE: ThrottledStreamingContent = {
  content: "",
  thinkingContent: "",
  toolSteps: EMPTY_TOOL_STEPS,
  isActive: false,
  isExiting: false,
};

/**
 * Quantos frames extras manter a bubble visível após streaming parar.
 * 15 frames (~250ms @60fps) dá tempo pro fade-out CSS (200ms) + margem
 * pra React renderizar os items commitados sem flash branco.
 */
const LINGER_FRAMES = 15;

/** Build a ThrottledStreamingContent snapshot from the current streaming message. */
function buildStreamingSnapshot(sm: { content: string; thinkingContent: string; toolSteps: ToolStep[] }): ThrottledStreamingContent {
  return {
    content: sm.content,
    thinkingContent: sm.thinkingContent,
    toolSteps: sm.toolSteps.length > 0 ? sm.toolSteps : EMPTY_TOOL_STEPS,
    isActive: true,
    isExiting: false,
  };
}

/**
 * Retorna conteúdo de streaming com no máximo ~60fps de update.
 * O throttle é feito pelo rAF do streaming-actions — aqui fazemos
 * setState síncrono pra cortar 1 frame de latência no pipeline.
 *
 * Quando streaming para, mantém o último snapshot por LINGER_FRAMES
 * frames extras para evitar flash na transição Footer→Items.
 */
export function useThrottledStreamingContent(): ThrottledStreamingContent {
  const [state, setState] = useState<ThrottledStreamingContent>(INITIAL_STATE);
  const lingerRafRef = useRef<number | null>(null);
  // Último snapshot pra checar transição active→inactive
  const wasActiveRef = useRef(false);

  useEffect(() => {
    // Ler estado inicial
    const sm = useChatStore.getState().streamingMessage;
    const isStreaming = useChatStore.getState().isStreaming;
    if (sm && isStreaming) {
      wasActiveRef.current = true;
      setState(buildStreamingSnapshot(sm));
    }

    // Contador de frames do linger (module-level pro subscriber)
    let lingerCount = 0;

    const cancelLinger = () => {
      if (lingerRafRef.current !== null) {
        cancelAnimationFrame(lingerRafRef.current);
        lingerRafRef.current = null;
      }
    };

    // Snapshot anterior pra filtrar notificações irrelevantes.
    // Zustand 5 subscribe() sem middleware dispara em cada set() do store —
    // sem essa guarda, updates em campos não-relacionados (messages, sessions, etc.)
    // causariam setState desnecessário e re-renders espúrios.
    let prevSm = useChatStore.getState().streamingMessage;
    let prevIsStreaming = useChatStore.getState().isStreaming;

    const unsubscribe = useChatStore.subscribe((store) => {
      const sm = store.streamingMessage;
      const isStreaming = store.isStreaming;

      // Early-return: se streamingMessage e isStreaming não mudaram,
      // ignorar — provavelmente foi update de outro campo do chatStore.
      if (sm === prevSm && isStreaming === prevIsStreaming) return;
      prevSm = sm;
      prevIsStreaming = isStreaming;

      if (!sm || !isStreaming) {
        // Streaming parou — iniciar linger period com fade-out
        if (!wasActiveRef.current) return;
        wasActiveRef.current = false;

        // Transition between messages in agentic loop — reset immediately
        if (!sm && isStreaming) {
          cancelLinger();
          lingerCount = 0;
          setState(INITIAL_STATE);
          return;
        }

        // Cancelar linger anterior se houver
        cancelLinger();

        // Mark as exiting immediately — triggers CSS fade-out
        setState((prev) => prev.isActive ? { ...prev, isExiting: true } : prev);

        lingerCount = LINGER_FRAMES;
        const countdownFrame = () => {
          lingerCount--;
          if (lingerCount <= 0) {
            lingerRafRef.current = null;
            setState(INITIAL_STATE);
          } else {
            lingerRafRef.current = requestAnimationFrame(countdownFrame);
          }
        };
        lingerRafRef.current = requestAnimationFrame(countdownFrame);
        return;
      }

      // Streaming (re)iniciou — cancelar linger se houver
      if (lingerCount > 0) {
        lingerCount = 0;
        cancelLinger();
      }

      wasActiveRef.current = true;

      // setState síncrono — streaming-actions já throttle a 1x/frame via rAF,
      // então este subscriber é chamado no máximo 1x/frame. Sem rAF extra.
      setState(buildStreamingSnapshot(sm));
    });

    return () => {
      unsubscribe();
      lingerCount = 0;
      if (lingerRafRef.current !== null) {
        cancelAnimationFrame(lingerRafRef.current);
      }
    };
  }, []);

  return state;
}

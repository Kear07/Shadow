"use client";

import { useEffect, useRef, useState, memo } from "react";
import { cn } from "@/lib/utils";
import { MarkdownLazyLight as MarkdownRenderer, MarkdownLazyLightStreaming as MarkdownRendererStreaming } from "@/components/MarkdownLazy";
import { Brain, ChevronRight } from "lucide-react";
import { ThinkingTimer } from "./ThinkingTimer";
import { useThinkingState } from "./useThinkingState";
import { ThinkingExpandableContent } from "./ThinkingExpandableContent";
import { useCollapse } from "../CollapseContext";

/**
 * Adaptive throttle for thinking content — same strategy as StreamingText.
 * Without this, every SSE token triggers a full remend re-parse (O(n) per token).
 */
function getThrottleMs(len: number): number {
  if (len < 2000) return 60;
  if (len < 5000) return 100;
  if (len < 10000) return 150;
  return 250;
}

interface ThinkingVisibleProps {
  /** Conteúdo de thinking (cresce durante o streaming) */
  content: string;
  /** Se o thinking está sendo transmitido em tempo real */
  isThinking: boolean;
  /** Se a mensagem inteira foi concluída (idle) */
  isDone: boolean;
  /** ID da mensagem para estado de collapse persistente */
  messageId?: string;
  /** Duração do LLM em ms reportada pelo servidor (fallback para mensagens históricas) */
  serverDurationMs?: number;
}

/**
 * Modo de thinking visível — exibe conteúdo de raciocínio em tempo real durante o streaming.
 *
 * Durante o streaming:
 *   - Conteúdo expandido com borda de destaque roxa
 *   - Texto crescendo em tempo real + cursor de digitação
 *   - Ícone de cérebro pulsando, timer contando
 *
 * Após o streaming:
 *   - Auto-colapsa após 4s (dá tempo ao usuário de ver o conteúdo)
 *   - Header compacto "Pensou por Xs"
 *   - Clique para re-expandir e ler o conteúdo completo
 *   - Botão de copiar ao hover
 *
 * Visualmente DISTINTO de ThinkingHidden, que não mostra nada durante o streaming.
 */
export const ThinkingVisible = memo(function ThinkingVisible({
  content,
  isThinking,
  isDone,
  messageId,
  serverDurationMs,
}: ThinkingVisibleProps) {
  const { finalDuration: localDuration } = useThinkingState(content, isThinking);
  const finalDuration = localDuration ?? serverDurationMs;

  // ── Throttle — prevent remend O(n) re-parse on every SSE token ──
  const [throttledContent, setThrottledContent] = useState(content);
  const lastThrottleRef = useRef(0);
  const throttleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestContentRef = useRef(content);
  latestContentRef.current = content;

  useEffect(() => {
    if (!isThinking) {
      if (throttleTimerRef.current) { clearTimeout(throttleTimerRef.current); throttleTimerRef.current = null; }
      setThrottledContent(content);
      return;
    }
    const ms = getThrottleMs(content.length);
    const now = performance.now();
    const elapsed = now - lastThrottleRef.current;
    if (elapsed >= ms) {
      lastThrottleRef.current = now;
      setThrottledContent(content);
    } else if (!throttleTimerRef.current) {
      throttleTimerRef.current = setTimeout(() => {
        throttleTimerRef.current = null;
        lastThrottleRef.current = performance.now();
        setThrottledContent(latestContentRef.current);
      }, ms - elapsed);
    }
  }, [content, isThinking]);

  useEffect(() => () => { if (throttleTimerRef.current) clearTimeout(throttleTimerRef.current); }, []);

  // ── Auto-scroll interno do thinking (gold standard pattern) ──────────
  const thinkingScrollRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const isFollowingRef = useRef(true);

  // IntersectionObserver: detecta se sentinel está visível (= at bottom)
  useEffect(() => {
    const sentinel = sentinelRef.current;
    const container = thinkingScrollRef.current;
    if (!sentinel || !container) return;

    const observer = new IntersectionObserver(
      ([entry]) => { isFollowingRef.current = entry.isIntersecting; },
      { root: container, threshold: 0 },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [isThinking]);

  // Auto-scroll quando conteúdo throttled muda
  useEffect(() => {
    if (!isThinking || !isFollowingRef.current) return;
    const el = thinkingScrollRef.current;
    if (!el) return;
    const id = requestAnimationFrame(() => { el.scrollTop = el.scrollHeight; });
    return () => cancelAnimationFrame(id);
  }, [isThinking, throttledContent]);

  // Reset follow mode quando thinking inicia
  useEffect(() => {
    if (isThinking) isFollowingRef.current = true;
  }, [isThinking]);

  // thinkingMode="visible" → o usuário quer ver o raciocínio.
  // Default expandido sempre. Se o usuário colapsar manualmente, o CollapseMap
  // persiste essa decisão e respeita nas re-montagens.
  const defaultExpanded = true;
  const [isExpanded, , setIsExpanded] = useCollapse(
    messageId ? `${messageId}:thinking` : undefined,
    defaultExpanded,
  );

  // Garantir que expande quando streaming começa
  useEffect(() => {
    if (isThinking) {
      setIsExpanded(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isThinking]);

  if (!content) return null;

  const handleToggle = () => {
    if (!isThinking) setIsExpanded(!isExpanded);
  };

  // ── Durante o streaming: conteúdo expandido com estilo de destaque ──────────
  if (isThinking) {
    return (
      <div className="thinking-visible-streaming">
        {/* Header — não clicável durante streaming (sempre expandido) */}
        <div className="flex items-center gap-1.5 text-xs text-purple">
          <Brain className="h-3.5 w-3.5 shrink-0 text-purple/80" />
          <span className="font-mono font-medium">Pensando</span>
          <ThinkingTimer isActive finalDurationMs={undefined} />
          <span className="inline-flex gap-0.5 ml-0.5">
            <span className="h-1 w-1 rounded-full bg-purple/70" />
            <span className="h-1 w-1 rounded-full bg-purple/50" />
            <span className="h-1 w-1 rounded-full bg-purple/30" />
          </span>
        </div>

        {/* Conteúdo de streaming */}
        <div
          ref={thinkingScrollRef}
          className="pl-4 py-1 border-l border-purple/30 max-h-[300px] overflow-y-auto"
        >
          <div className="text-xs text-muted-foreground/60 leading-relaxed">
            <MarkdownRendererStreaming content={throttledContent} className="text-xs" isAnimating />
          </div>
          <span className="inline-block w-1 h-3 bg-purple/40 ml-0.5 align-text-bottom rounded-sm" />
          <div ref={sentinelRef} className="h-px" />
        </div>
      </div>
    );
  }

  // ── Após o streaming: colapsável com header compacto ────────────────
  return (
    <div>
      {/* Header toggle */}
      <button // ds-guardrail-ignore
        type="button"
        onClick={handleToggle}
        className="flex items-center gap-1.5 text-xs text-muted-foreground/60 hover:text-muted-foreground transition-colors"
      >
        <ChevronRight className={cn("h-3.5 w-3.5 shrink-0 transition-transform duration-100", isExpanded && "rotate-90")} />
        <Brain className="h-3.5 w-3.5 shrink-0" />
        <span className="font-mono">Pensou por</span>
        <ThinkingTimer isActive={false} finalDurationMs={finalDuration} />
      </button>

      {/* Conteúdo expansível — componente compartilhado */}
      <ThinkingExpandableContent
        content={content}
        isExpanded={isExpanded}
      />
    </div>
  );
});

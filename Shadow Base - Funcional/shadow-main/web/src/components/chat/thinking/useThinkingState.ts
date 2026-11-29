"use client";

import { useState, useEffect, useRef, useCallback } from "react";

/**
 * Hook compartilhado entre ThinkingVisible e ThinkingHidden.
 *
 * Gerencia:
 * - Rastreio de duração do thinking (start → stop)
 * - Copy to clipboard do conteúdo
 *
 * Extraído pra eliminar duplicação (~30 linhas idênticas nos 2 componentes).
 */
export function useThinkingState(content: string, isThinking: boolean) {
  // ── Timer: marca início, captura duração final quando isThinking → false ──
  const thinkingStartRef = useRef<number>(performance.now());
  const [finalDuration, setFinalDuration] = useState<number | undefined>(undefined);
  const wasThinkingRef = useRef(isThinking);

  useEffect(() => {
    if (wasThinkingRef.current && !isThinking) {
      const duration = performance.now() - thinkingStartRef.current;
      setFinalDuration(duration);
    }
    wasThinkingRef.current = isThinking;
  }, [isThinking]);

  // ── Copy: estado + handler ──
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const handleCopy = useCallback(async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch { /* silent */ }
  }, [content]);

  return { finalDuration, copied, handleCopy };
}

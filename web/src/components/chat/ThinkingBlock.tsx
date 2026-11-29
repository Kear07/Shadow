"use client";

import { memo } from "react";
import { useSettingsStore } from "@/store/settingsStore";
import { ThinkingVisible } from "./thinking/ThinkingVisible";
import { ThinkingHidden } from "./thinking/ThinkingHidden";

// ─── Props ──────────────────────────────────────────────────────────

interface ThinkingBlockProps {
  /** Conteúdo de thinking/reasoning do modelo */
  content: string;
  /** Se o thinking ainda está em andamento (streaming) */
  isStreaming?: boolean;
  /** Se a mensagem inteira terminou (idle) — default false */
  isDone?: boolean;
  /** Message ID for persistent collapse state */
  messageId?: string;
  /** Server-reported LLM duration in ms (fallback for historical messages) */
  durationMs?: number;
}

// ─── Unified component (routes to visible/hidden or nothing) ─────────

/**
 * Unified thinking block controlled by two settings:
 *
 *   showReasoning (toggle "Exibir raciocínio"):
 *     - false → don't render anything
 *     - true  → render based on thinkingMode
 *
 *   thinkingMode:
 *     - "visible" → ThinkingVisible (expanded by default, user collapses manually)
 *     - "hidden"  → ThinkingHidden  (compact "Pensou por Xs", expandable on click)
 */
export const ThinkingBlock = memo(function ThinkingBlock({
  content,
  isStreaming = false,
  isDone = false,
  messageId,
  durationMs,
}: ThinkingBlockProps) {
  const showReasoning = useSettingsStore((s) => s.showReasoning);
  const thinkingMode = useSettingsStore((s) => s.thinkingMode);

  if (!content || !showReasoning) return null;

  if (thinkingMode === "visible") {
    return (
      <div data-testid="thinking-block">
        <ThinkingVisible
          content={content}
          isThinking={isStreaming}
          isDone={isDone}
          messageId={messageId}
          serverDurationMs={durationMs}
        />
      </div>
    );
  }

  return (
    <div data-testid="thinking-block">
      <ThinkingHidden
        content={content}
        isThinking={isStreaming}
        isDone={isDone}
        messageId={messageId}
        serverDurationMs={durationMs}
      />
    </div>
  );
});

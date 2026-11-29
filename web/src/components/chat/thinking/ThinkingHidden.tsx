"use client";

import { memo } from "react";
import { cn } from "@/lib/utils";
import { Brain, ChevronRight } from "lucide-react";
import { Spinner } from "@/design-system";
import { ThinkingTimer } from "./ThinkingTimer";
import { useThinkingState } from "./useThinkingState";
import { ThinkingExpandableContent } from "./ThinkingExpandableContent";
import { useCollapse } from "../CollapseContext";

interface ThinkingHiddenProps {
  content: string;
  isThinking: boolean;
  isDone: boolean;
  messageId?: string;
  serverDurationMs?: number;
}

export const ThinkingHidden = memo(function ThinkingHidden({
  content,
  isThinking,
  isDone,
  messageId,
  serverDurationMs,
}: ThinkingHiddenProps) {
  const { finalDuration: localDuration } = useThinkingState(content, isThinking);
  const finalDuration = localDuration ?? serverDurationMs;
  const [isExpanded, toggleExpanded] = useCollapse(messageId ? `${messageId}:thinking-hidden` : undefined);

  if (!content) return null;

  // Durante streaming: indicador mínimo
  if (isThinking) {
    return (
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground/50">
        <Spinner size={12} className="shrink-0 text-muted-foreground/40" />
        <span className="font-mono">Pensando...</span>
        <ThinkingTimer isActive finalDurationMs={undefined} />
      </div>
    );
  }

  // Pós-streaming: toggle pra expandir
  return (
    <div>
      <button // ds-guardrail-ignore
        type="button"
        onClick={toggleExpanded}
        className="flex items-center gap-1.5 text-xs text-muted-foreground/60 hover:text-muted-foreground transition-colors"
      >
        <ChevronRight className={cn("h-3.5 w-3.5 shrink-0 transition-transform duration-100", isExpanded && "rotate-90")} />
        <Brain className="h-3.5 w-3.5 shrink-0" />
        <span className="font-mono">Pensou por</span>
        <ThinkingTimer isActive={false} finalDurationMs={finalDuration} />
      </button>
      <ThinkingExpandableContent content={content} isExpanded={isExpanded} />
    </div>
  );
});

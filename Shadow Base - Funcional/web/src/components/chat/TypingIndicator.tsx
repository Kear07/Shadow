"use client";

import { Bot } from "lucide-react";
import { ProcessingPill } from "./ProcessingPill";

interface TypingIndicatorProps {
  pendingCount: number;
}

/**
 * Indicador de processamento exibido quando o assistente está trabalhando.
 * Avatar + ProcessingPill com cordas vibrando.
 */
export function TypingIndicator({ pendingCount }: Readonly<TypingIndicatorProps>) {
  return (
    <div className="flex items-center gap-2 max-w-[85%]">
      {/* Avatar com anel pulsante */}
      <div className="h-6 w-6 rounded-full flex items-center justify-center shrink-0 bg-muted relative">
        <Bot className="h-3 w-3 text-muted-foreground" />
        <span className="absolute inset-0 rounded-full border-2 border-primary/30" />
      </div>

      <ProcessingPill
        label={pendingCount > 1 ? `Pensando (${pendingCount} na fila)` : "Pensando"}
      />
    </div>
  );
}

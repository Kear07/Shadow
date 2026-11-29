"use client";

import { memo } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/design-system";
import { ArrowUp, ArrowRight, Send, Square } from "lucide-react";
import type { QuestionWizardState } from "./QuestionWizard";

type SendButtonVariant = "send" | "stop" | "question-next" | "question-last";

interface SendButtonProps {
  variant: SendButtonVariant;
  disabled: boolean;
  onClick: () => void;
  queueCount: number;
  isQuestionMode: boolean;
  showStopButton: boolean;
}

function resolveVariant(
  isQuestionMode: boolean,
  questionState: QuestionWizardState | null,
  showStopButton: boolean,
): SendButtonVariant {
  if (isQuestionMode) {
    return questionState?.isLast ? "question-last" : "question-next";
  }
  return showStopButton ? "stop" : "send";
}

export { resolveVariant as resolveSendButtonVariant };

export const SendButton = memo(function SendButton({
  variant,
  disabled,
  onClick,
  queueCount,
  isQuestionMode,
  showStopButton,
}: SendButtonProps) {
  const isStop = variant === "stop";

  const title = (() => {
    switch (variant) {
      case "question-last":
        return "Enviar resposta";
      case "question-next":
        return "Próxima etapa";
      case "stop":
        return queueCount > 0 ? "Parar (ver opções)" : "Parar";
      case "send":
        return "Enviar";
    }
  })();

  /* ── Stop: botão nativo sem abstração do Button (evita conflito de classes) ── */
  if (isStop) {
    return (
      <div className="relative shrink-0">
        <button // ds-guardrail-ignore
          type="button"
          data-testid="chat-send-btn"
          onClick={onClick}
          title={title}
          className={cn(
            "inline-flex items-center justify-center",
            "h-7 w-7 rounded-lg cursor-pointer",
            "bg-muted-foreground/90 text-primary-foreground",
            "hover:bg-muted-foreground/70",
            "active:scale-95",
            "transition-all duration-150",
            "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
          )}
        >
          <Square className="h-3 w-3 fill-current" />
        </button>

        {queueCount > 0 && (
          <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-[16px] flex items-center justify-center text-xs font-bold rounded-full bg-warning text-warning-foreground leading-none px-0.5">
            {queueCount}
          </span>
        )}
      </div>
    );
  }

  /* ── Send / Question: usa Button DS ── */
  const icon = (() => {
    switch (variant) {
      case "question-last":
        return <Send className="h-3.5 w-3.5" />;
      case "question-next":
        return <ArrowRight className="h-3.5 w-3.5" />;
      case "send":
        return <ArrowUp className="h-4 w-4" strokeWidth={2.5} />;
    }
  })();

  return (
    <div className="relative shrink-0">
      <Button
        data-testid="chat-send-btn"
        variant="default"
        size="icon"
        onClick={onClick}
        disabled={disabled}
        className={cn(
          "h-7 w-7 rounded-lg",
          disabled && "bg-muted/40 text-muted-foreground/30 cursor-not-allowed",
        )}
        title={title}
      >
        {icon}
      </Button>
    </div>
  );
});

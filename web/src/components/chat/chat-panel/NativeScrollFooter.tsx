import { memo, useCallback } from "react";
import { useChatStore, EMPTY_QUEUE, PENDING_QUEUE_KEY } from "@/store/chatStore";
import { QueuedMessageBubble } from "../QueuedMessageBubble";
import { TypingIndicator } from "../TypingIndicator";

/**
 * NativeScrollFooter — mensagens enfileiradas + indicador de digitação.
 *
 * NOTA: O QuestionWizard foi movido para o ChatInput (área do compositor) pra destaque visual.
 * Este footer cuida apenas de mensagens enfileiradas e do indicador de digitação.
 *
 * Simplificado do ChatVirtuosoFooter: sem workarounds de auto-scroll porque
 * este componente vive dentro do scroll container. Quando o conteúdo cresce,
 * o ResizeObserver do container (em useNativeScroll) cuida do scroll.
 */
export const NativeScrollFooter = memo(function NativeScrollFooter() {
  const pendingCount = useChatStore((s) => s.pendingCount);
  const isStreaming = useChatStore((s) => s.isStreaming);
  const activeSessionId = useChatStore((s) => s.activeSessionId);
  const removeFromQueue = useChatStore((s) => s.removeFromQueue);

  const activeQueue = useChatStore((s) => {
    const key = s.activeSessionId ?? PENDING_QUEUE_KEY;
    return s.messageQueues[key] ?? EMPTY_QUEUE;
  });

  const isProcessing = pendingCount > 0;

  const handleRemoveFromQueue = useCallback(
    (messageId: string) => {
      const sessionId = activeSessionId ?? PENDING_QUEUE_KEY;
      removeFromQueue(sessionId, messageId);
    },
    [activeSessionId, removeFromQueue],
  );

  const hasContent = activeQueue.length > 0 || (isProcessing && !isStreaming);

  return (
    <div className={hasContent ? "pb-6 px-4" : "pb-5 px-4"}>
      {/* Mensagens enfileiradas (aguardando envio) */}
      {activeQueue.length > 0 && (
        <div className="space-y-2 pb-3">
          {activeQueue.map((qm, idx) => (
            <QueuedMessageBubble
              key={qm.id}
              message={qm}
              position={idx + 1}
              onRemove={handleRemoveFromQueue}
            />
          ))}
        </div>
      )}

      {/* Indicador de processamento */}
      {isProcessing && !isStreaming && (
        <div className="pb-3">
          <TypingIndicator pendingCount={pendingCount} />
        </div>
      )}
    </div>
  );
});

NativeScrollFooter.displayName = "NativeScrollFooter";

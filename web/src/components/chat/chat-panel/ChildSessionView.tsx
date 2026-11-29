import type { ChatMessage, ChildSessionInfo } from "@shadow/shared";
import { MessageBubble, AvatarLightbox } from "../MessageBubble";
import { Bot } from "lucide-react";
import { Spinner } from "@/design-system";

interface ChildSessionViewProps {
  viewingChildSessionId: string;
  childViewMessages: ChatMessage[];
  childViewLoading: boolean;
  activeAgentAvatar?: string;
  onDeleteMessage: (sessionId: string, messageId: string) => void;
}

/**
 * View de sessão filha (sub-agent) — não virtualizada (tipicamente poucas msgs).
 */
export function ChildSessionView({
  viewingChildSessionId,
  childViewMessages,
  childViewLoading,
  activeAgentAvatar,
  onDeleteMessage,
}: Readonly<ChildSessionViewProps>) {
  return (
    <div className="h-full overflow-auto px-4 py-4 pb-6" key={viewingChildSessionId}>
      <div className="animate-chat-area-enter space-y-4">
        {childViewLoading && (
          <div className="flex flex-col items-center justify-center h-full gap-3">
            <Spinner size={24} className="text-primary" />
            <span className="text-xs text-muted-foreground/70">Carregando execução...</span>
          </div>
        )}
        {!childViewLoading && childViewMessages.length === 0 && (
          <div className="flex flex-col items-center justify-center h-full text-center px-6">
            <div className="h-12 w-12 rounded-full bg-primary/10 flex items-center justify-center mb-3 overflow-hidden">
              {activeAgentAvatar ? (
                <AvatarLightbox src={activeAgentAvatar} alt="Agent" size="h-12 w-12" />
              ) : (
                <Bot className="h-6 w-6 text-primary" />
              )}
            </div>
            <h2 className="text-sm font-semibold text-foreground mb-1">Sub-agent</h2>
            <p className="text-xs text-muted-foreground max-w-xs leading-relaxed">
              Nenhuma mensagem ainda. A execução pode estar em andamento.
            </p>
          </div>
        )}
        {!childViewLoading && childViewMessages.length > 0 && (
          childViewMessages.filter((msg) => msg.role !== "system" && !msg.isStreaming).map((msg) => (
            <div key={msg.id} id={`child-msg-${msg.id}`} className="animate-message-enter">
              <MessageBubble
                role={msg.role as "user" | "assistant"}
                content={msg.content}
                timestamp={msg.timestamp}
                toolSteps={msg.toolSteps}
                thinkingContent={msg.thinkingContent}
                messageId={msg.id}
                onDelete={(mid) => onDeleteMessage(viewingChildSessionId, mid)}
                agentAvatar={activeAgentAvatar}
              />
            </div>
          ))
        )}
      </div>
    </div>
  );
}

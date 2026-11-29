import { useChatStore } from "@/store/chatStore";
import { Spinner } from "@/design-system";

/**
 * NativeScrollHeader — spinner de loading para mensagens antigas ou indicador de início.
 *
 * Renderizado dentro do NativeScrollChat, acima das mensagens.
 * O IntersectionObserver sentinel é separado (no useNativeScroll).
 */
export function NativeScrollHeader() {
  const isLoadingOlder = useChatStore((s) => s.isLoadingOlder);
  const hasMoreMessages = useChatStore((s) => s.hasMoreMessages);
  const hasMessages = useChatStore((s) => s.messages.length > 0);

  return (
    <div className="flex justify-center py-3 px-4">
      <NativeScrollHeaderContent isLoadingOlder={isLoadingOlder} hasMoreMessages={hasMoreMessages} hasMessages={hasMessages} />
    </div>
  );
}

function NativeScrollHeaderContent({ isLoadingOlder, hasMoreMessages, hasMessages }: Readonly<{
  isLoadingOlder: boolean; hasMoreMessages: boolean; hasMessages: boolean;
}>) {
  if (isLoadingOlder) {
    return (
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Spinner size={14} />
        <span>Carregando mensagens anteriores…</span>
      </div>
    );
  }
  if (hasMoreMessages) return <div className="h-1" />;
  if (hasMessages) return <div className="text-xs text-muted-foreground/50 select-none">Início da conversa</div>;
  return null;
}

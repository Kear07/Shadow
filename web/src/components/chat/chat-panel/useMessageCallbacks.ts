import { useCallback } from "react";
import { useChatStore } from "@/store/chatStore";
import type { ReplyReference, FileAttachment } from "@shadow/shared";

/**
 * Stable callback handlers for message interactions.
 *
 * Extracted to avoid repeating useCallback boilerplate in the main component
 * and to isolate dependency arrays.
 */
export function useMessageCallbacks() {
  const activeSessionId = useChatStore((s) => s.activeSessionId);
  const setReplyingTo = useChatStore((s) => s.setReplyingTo);
  const sendMessage = useChatStore((s) => s.sendMessage);
  const updateMessage = useChatStore((s) => s.updateMessage);
  const deleteMessage = useChatStore((s) => s.deleteMessage);
  const forkSession = useChatStore((s) => s.forkSession);

  // Reply handler — sets the message being replied to.
  const handleReply = useCallback(
    (ref: ReplyReference) => {
      setReplyingTo(ref);
    },
    [setReplyingTo],
  );

  // Stable callback to clear reply reference.
  const handleClearReply = useCallback(() => setReplyingTo(null), [setReplyingTo]);

  // Callback to toggle bookmark on a message.
  // Reads messages via getState() — avoids closing over the array, keeping the callback
  // stable and preventing re-renders on NativeScrollChat (memo) when messages change.
  const handleBookmark = useCallback((messageId: string) => {
    const msg = useChatStore.getState().messages.find((m) => m.id === messageId);
    if (msg) {
      updateMessage(messageId, { bookmarked: !msg.bookmarked });
    }
  }, [updateMessage]);

  // Callback to regenerate an assistant response.
  // Reads messages via getState() — stable regardless of intermediate commits.
  const handleRegenerate = useCallback((messageId: string) => {
    const msgs = useChatStore.getState().messages;
    const msgIndex = msgs.findIndex((m) => m.id === messageId);
    if (msgIndex < 0) return;
    for (let i = msgIndex - 1; i >= 0; i--) {
      if (msgs[i].role === 'user') {
        void sendMessage(msgs[i].content);
        return;
      }
    }
  }, [sendMessage]);

  // Callback to delete a message from the session.
  const handleDeleteMessage = useCallback((messageId: string) => {
    if (!activeSessionId) return;
    void deleteMessage(activeSessionId, messageId);
  }, [activeSessionId, deleteMessage]);

  // Callback to fork the conversation from an assistant message.
  const handleFork = useCallback((messageId: string) => {
    void forkSession(messageId);
  }, [forkSession]);

  // Stable callback to send a message.
  const handleSendMessage = useCallback(
    (content: string, attachments?: FileAttachment[]) => { void sendMessage(content, attachments); },
    [sendMessage],
  );

  // Callback to retry after an auth error has been resolved.
  // Finds the last user message before the error and resends it.
  // Reads messages via getState() — stable regardless of intermediate commits.
  const handleAuthRetry = useCallback((messageId: string) => {
    const msgs = useChatStore.getState().messages;
    const msgIndex = msgs.findIndex((m) => m.id === messageId);
    if (msgIndex < 0) return;
    for (let i = msgIndex - 1; i >= 0; i--) {
      if (msgs[i].role === 'user') {
        void sendMessage(msgs[i].content);
        return;
      }
    }
  }, [sendMessage]);

  return {
    handleReply,
    handleClearReply,
    handleBookmark,
    handleRegenerate,
    handleDeleteMessage,
    handleFork,
    handleSendMessage,
    handleAuthRetry,
  };
}

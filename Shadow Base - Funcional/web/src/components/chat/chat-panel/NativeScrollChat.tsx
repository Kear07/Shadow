import { memo, useCallback, useEffect, useMemo, useRef } from "react";
import { cn } from "@/lib/utils";
import { IconButton } from "@/design-system";
import { useChatStore } from "@/store/chatStore";
import { useAgentStore } from "@/store/agentStore";
import { getAgentAvatarFromAgent } from "@/lib/agentAvatars";
import { useFlagsStore } from "@/store/flagsStore";
import { FLAGS } from "@/lib/flag-keys";
import { MessageBubble } from "../MessageBubble";
import { StreamingListItem } from "./StreamingListItem";
import { NativeScrollHeader } from "./NativeScrollHeader";
import { NativeScrollFooter } from "./NativeScrollFooter";
import { CompactionDivider } from "./CompactionDivider";
import { useNativeScroll } from "./useNativeScroll";
import { useDisplayItems } from "./useDisplayItems";
import type { DisplayItem } from "./constants";
import type { ToolStep, FileAttachment, ReplyReference } from "@shadow/shared";

/** Resolve the onRetry callback for a message based on its error state. */
function resolveRetryHandler(
  msg: { errorCategory?: string; errorDetail?: string; id: string },
  getRetryAuthHandler: (id: string) => () => void,
  handleRetryContinue: () => void,
): (() => void) | undefined {
  if (msg.errorCategory === "auth_resolved") return getRetryAuthHandler(msg.id);
  if (msg.errorDetail || (msg.errorCategory && msg.errorCategory !== "auth" && msg.errorCategory !== "not_configured")) return handleRetryContinue;
  return undefined;
}

interface NativeScrollChatProps {
  /** Callbacks from ChatPanel */
  handleReply: (ref: ReplyReference) => void;
  handleBookmark: (messageId: string) => void;
  handleRegenerate: (messageId: string) => void;
  handleFork: (messageId: string) => void;
  handleDeleteMessage: (messageId: string) => void;
  handleAuthRetry: (messageId: string) => void;
  /** Store-derived values */
  compactionDividerIndex: number;
  showTimestamps: boolean;
  activeAgentAvatar: string | undefined;
  /** Agent info for hover popover */
  activeAgentInfo?: import("@/design-system").AgentInfo;
  isInitialLoadDone: boolean;
  /** Display name for assistant messages (agent name or "Shadow") */
  agentDisplayName?: string;
  /** User's first name for user messages */
  userName?: string;
  /** User's SSO avatar URL */
  userAvatarUrl?: string;
}

/**
 * NativeScrollChat — scrollable chat message list using native DOM scroll.
 *
 * Replaces react-virtuoso with a simple overflow-y:auto container.
 * Benefits:
 * - Zero scroll glitches during streaming (no async autoscrollToBottom)
 * - Simpler code (no firstItemIndex, followOutput, atBottomStateChange)
 * - Native scroll position preservation on prepend (via saveScrollPosition)
 * - ResizeObserver for auto-scroll during streaming
 *
 * Structure:
 *   <scroll-container ref={syncContainerRef}>
 *     <sentinel ref={sentinelRef} />     ← IntersectionObserver for lazy load
 *     <NativeScrollHeader />              ← loading spinner / "Início da conversa"
 *     {displayItems.map(renderItem)}      ← messages, tool-groups, streaming
 *     <NativeScrollFooter />              ← queue, questions, typing
 *   </scroll-container>
 */
export const NativeScrollChat = memo(function NativeScrollChat({
  handleReply,
  handleBookmark,
  handleRegenerate,
  handleFork,
  handleDeleteMessage,
  handleAuthRetry,
  compactionDividerIndex,
  showTimestamps,
  activeAgentAvatar,
  activeAgentInfo,
  isInitialLoadDone,
  agentDisplayName,
  userName,
  userAvatarUrl,
}: NativeScrollChatProps) {
  const { displayItems } = useDisplayItems();
  const isForkEnabled = useFlagsStore((s) => s.isEnabled(FLAGS.FORK_SESSION.key));

  const {
    syncContainerRef,
    sentinelRef,
    isInitialLoad,
    showScrollToBottom,
    scrollToBottom,
    scrollOnNewContent,
    handleScrollToBottom,
    saveScrollPosition,
    restoreScrollPosition,
  } = useNativeScroll();

  // Sync external isInitialLoadDone
  useEffect(() => {
    if (isInitialLoadDone) {
      isInitialLoad.current = false;
      // Scroll to bottom after initial load completes
      requestAnimationFrame(() => scrollToBottom());
    }
  }, [isInitialLoadDone, isInitialLoad, scrollToBottom]);

  // ── Auto-scroll when displayItems change (new message, streaming sentinel added) ──
  const prevDisplayItemsLengthRef = useRef(displayItems.length);
  useEffect(() => {
    if (displayItems.length > prevDisplayItemsLengthRef.current) {
      scrollOnNewContent();
    }
    prevDisplayItemsLengthRef.current = displayItems.length;
  }, [displayItems.length, scrollOnNewContent]);

  // ── Store selectors ──
  // NOTE: childSessions/navigateToChild use manual subscription to avoid
  // re-rendering the entire message list when sub-agents update.
  // childSessions is an object — new reference on every update — but we
  // only need it inside renderItem callbacks (via ref).
  // NOTE: answerQuestion/rejectQuestion removed — questions now handled in ChatInput
  const sendMessage = useChatStore((s) => s.sendMessage);
  const isStreaming = useChatStore((s) => s.isStreaming);
  const isLoadingOlder = useChatStore((s) => s.isLoadingOlder);

  // Refs for stable renderItem
  const showTimestampsRef = useRef(showTimestamps);
  showTimestampsRef.current = showTimestamps;
  const handleAuthRetryRef = useRef(handleAuthRetry);
  handleAuthRetryRef.current = handleAuthRetry;
  const childSessionsRef = useRef(useChatStore.getState().childSessions);
  const navigateToChildRef = useRef(useChatStore.getState().navigateToChild);
  const activeAgentAvatarRef = useRef(activeAgentAvatar);
  activeAgentAvatarRef.current = activeAgentAvatar;

  // Per-message agent resolution for NitroApps multi-agent chat
  const agents = useAgentStore((s) => s.agents);
  const agentsRef = useRef(agents);
  agentsRef.current = agents;


  const resolveMessageAgent = useCallback((msg: { agentId?: string; agentName?: string }) => {
    // Message has explicit agentId (per-message attribution from SSE)
    if (msg.agentId) {
      const agent = agentsRef.current.find(a => a.id === msg.agentId);
      if (agent) return { avatar: getAgentAvatarFromAgent(agent), name: agent.name };
      return { avatar: activeAgentAvatarRef.current, name: msg.agentName || agentDisplayName };
    }
    // No agentId — use session default (historical messages before multi-agent)
    return { avatar: activeAgentAvatarRef.current, name: agentDisplayName };
  }, [agentDisplayName]);
  const activeAgentInfoRef = useRef(activeAgentInfo);
  activeAgentInfoRef.current = activeAgentInfo;

  // Keep childSessions/navigateToChild refs in sync without causing re-renders
  useEffect(() => {
    return useChatStore.subscribe((s) => {
      childSessionsRef.current = s.childSessions;
      navigateToChildRef.current = s.navigateToChild;
    });
  }, []);

  // Callbacks estáveis para onRetry — evita recriar lambdas em cada render do renderItem
  const retryAuthCacheRef = useRef(new Map<string, () => void>());
  const handleRetryAuthResolved = useCallback(
    (msgId: string) => handleAuthRetryRef.current(msgId),
    [],
  );
  /** Retorna callback estável por msg.id (cacheado em Map, evita .bind() no render) */
  const getRetryAuthHandler = useCallback((msgId: string) => {
    let handler = retryAuthCacheRef.current.get(msgId);
    if (!handler) {
      handler = () => handleRetryAuthResolved(msgId);
      retryAuthCacheRef.current.set(msgId, handler);
    }
    return handler;
  }, [handleRetryAuthResolved]);
  const handleRetryContinue = useCallback(
    () => { void sendMessage("continua de onde parou", undefined, { silent: true }); },
    [sendMessage],
  );

  /** IDs de mensagens já renderizadas — usadas para animar apenas as novas */
  const seenMessageIdsRef = useRef<Set<string>>(new Set());

  /**
   * Track streaming → committed transition.
   * When streaming ends, the committed message replaces the streaming sentinel.
   * That message was already visible as a StreamingBubble — it should NOT get
   * an entrance animation (fade/slide). We track this by setting wasStreamingRef
   * to true on streaming end, and consuming it on the next render.
   */
  const wasStreamingRef = useRef(false);
  const prevIsStreamingRef2 = useRef(isStreaming);
  if (!isStreaming && prevIsStreamingRef2.current) {
    // Streaming just ended — next render's new messages are "committed from streaming"
    wasStreamingRef.current = true;
  }
  prevIsStreamingRef2.current = isStreaming;

  // Scroll position preservation when loading older messages
  const prevIsLoadingOlderRef = useRef(false);
  useEffect(() => {
    if (isLoadingOlder && !prevIsLoadingOlderRef.current) {
      saveScrollPosition();
    }
    if (!isLoadingOlder && prevIsLoadingOlderRef.current) {
      restoreScrollPosition();
    }
    prevIsLoadingOlderRef.current = isLoadingOlder;
  }, [isLoadingOlder, saveScrollPosition, restoreScrollPosition]);

  /** Extract the role of a display item (for consecutive-message detection) */
  const getItemRole = (item: DisplayItem): "user" | "assistant" | null => {
    if (item.type === "streaming") return "assistant";
    if (item.type === "tool-group") return "assistant";
    return item.msg.role as "user" | "assistant";
  };

  const computeKey = useCallback((item: DisplayItem): string => {
    if (item.type === "streaming") return "__streaming__";
    if (item.type === "tool-group") return item.msgs.map((m) => m.id).join("+");
    return item.msg.id;
  }, []);

  // Capture and consume wasStreamingRef once per render pass.
  // When true, assistant messages appearing in this render are "committed from streaming"
  // and should NOT play entrance animations (they were already visible as StreamingBubble).
  const skipAssistantAnimation = wasStreamingRef.current;
  if (skipAssistantAnimation) {
    wasStreamingRef.current = false;
  }

  /** Render a tool-group display item */
  const renderToolGroup = (
    item: DisplayItem & { type: "tool-group" },
    key: string, spacingClass: string, showDivider: boolean, compactedClass: string | undefined,
    isFirstInGroup: boolean, isLastInGroup: boolean,
    newItemIndex: { value: number }, STAGGER_CLASSES: (string | undefined)[],
  ) => {
    const mergedSteps: ToolStep[] = [];
    const thinkingParts: string[] = [];
    for (const m of item.msgs) {
      if (m.toolSteps) mergedSteps.push(...m.toolSteps);
      if (m.thinkingContent) thinkingParts.push(m.thinkingContent);
    }
    const groupId = key;
    const isNew = !seenMessageIdsRef.current.has(groupId) && isInitialLoadDone && !skipAssistantAnimation;
    seenMessageIdsRef.current.add(groupId);
    const staggerClass = isNew ? STAGGER_CLASSES[Math.min(newItemIndex.value++, STAGGER_CLASSES.length - 1)] : undefined;
    return (
      <div key={key} className={cn(spacingClass, "px-2")}>
        {showDivider && <CompactionDivider />}
        <div id={`msg-${item.msgs[0].id}`} className={cn(isNew ? "animate-message-enter" : undefined, staggerClass, compactedClass)}>
          <MessageBubble
            role="assistant" content=""
            toolSteps={mergedSteps}
            thinkingContent={thinkingParts.length > 0 ? thinkingParts.join("\n\n") : undefined}
            messageId={item.msgs[0].id}
            onReply={handleReply} onDelete={handleDeleteMessage}
            childSessions={childSessionsRef.current} onNavigateToChild={navigateToChildRef.current}
            hideAvatar={!isLastInGroup} showSenderName={isFirstInGroup}
            agentAvatar={resolveMessageAgent(item.msgs[0]).avatar}
            agentInfo={activeAgentInfoRef.current}
            senderName={resolveMessageAgent(item.msgs[0]).name}
            isLastTodoMessage={false}
          />
        </div>
      </div>
    );
  };

  /** Resolve animation class for a new message */
  const resolveAnimClass = (isNew: boolean, isUser: boolean): string | undefined => {
    if (!isNew) return undefined;
    return isUser ? "animate-message-enter-user" : "animate-message-enter";
  };

  /** Render a single "message" display item */
  const renderMessageItem = (
    item: DisplayItem & { type: "message" },
    key: string, spacingClass: string, showDivider: boolean, compactedClass: string | undefined,
    isFirstInGroup: boolean, isLastInGroup: boolean,
    newItemIndex: { value: number }, STAGGER_CLASSES: (string | undefined)[],
  ) => {
    const msg = item.msg;
    const isAssistant = msg.role === "assistant";
    const isNew = !seenMessageIdsRef.current.has(msg.id)
      && isInitialLoadDone
      && !(isAssistant && skipAssistantAnimation);
    seenMessageIdsRef.current.add(msg.id);
    const isUser = !isAssistant;
    const animClass = resolveAnimClass(isNew, isUser);
    const staggerClass = isNew ? STAGGER_CLASSES[Math.min(newItemIndex.value++, STAGGER_CLASSES.length - 1)] : undefined;
    return (
      <div key={key} className={cn("chat-message-item", spacingClass, "px-2")}>
        {showDivider && <CompactionDivider />}
        <div id={`msg-${msg.id}`} className={cn(animClass, staggerClass, compactedClass)}>
          <MessageBubble
            role={msg.role as "user" | "assistant"}
            content={msg.content}
            timestamp={msg.timestamp}
            quickActions={msg.quickActions}
            toolSteps={item.mergedToolSteps || msg.toolSteps}
            thinkingContent={item.mergedThinking || msg.thinkingContent}
            replyTo={msg.replyTo}
            messageId={msg.id}
            onReply={handleReply}
            bookmarked={msg.bookmarked}
            onBookmark={handleBookmark}
            onRegenerate={msg.role === 'assistant' ? handleRegenerate : undefined}
            onFork={isForkEnabled && msg.role === 'assistant' ? handleFork : undefined}
            onDelete={handleDeleteMessage}
            childSessions={childSessionsRef.current}
            onNavigateToChild={navigateToChildRef.current}
            attachments={msg.attachments}
            hideAvatar={!isLastInGroup}
            showSenderName={isFirstInGroup}
            agentAvatar={isAssistant ? resolveMessageAgent(msg).avatar : userAvatarUrl}
            agentInfo={isAssistant ? activeAgentInfoRef.current : undefined}
            senderName={msg.role === "user" ? userName : resolveMessageAgent(msg).name}
            isLastTodoMessage={false}
            errorCategory={msg.errorCategory}
            errorDetail={msg.errorDetail}
            metadata={msg.role === "assistant" ? {
              modelId: msg.modelId, providerId: msg.providerId, durationMs: msg.durationMs,
              ttftMs: msg.ttftMs, interTokenLatencyMs: msg.interTokenLatencyMs,
              workingDirectory: msg.workingDirectory, tokens: msg.tokens, cost: msg.cost,
            } : undefined}
            onRetry={resolveRetryHandler(msg, getRetryAuthHandler, handleRetryContinue)}
          />
        </div>
      </div>
    );
  };

  return (
    <div className="h-full relative">
      {/* Scrollable container */}
      <div
        ref={syncContainerRef}
        className="h-full overflow-y-auto overflow-x-hidden"
      >
        {/* Sentinel for IntersectionObserver (lazy load trigger) */}
        <div ref={sentinelRef} style={{ height: 1 }} aria-hidden="true" />

        {/* Header */}
        <NativeScrollHeader />

        {/* Message items */}
        {(() => {
          // Stagger counter — tracks how many new items appeared in this render
          // to apply incremental animation-delay (cascade effect).
          let newItemIndex = 0;
          const STAGGER_CLASSES = [
            undefined,                    // 0: no delay
            "animate-message-enter-d1",   // 1: 80ms
            "animate-message-enter-d2",   // 2: 160ms
            "animate-message-enter-d3",   // 3: 240ms
            "animate-message-enter-d4",   // 4: 320ms
          ];

          return displayItems.map((item, idx) => {
          const key = computeKey(item);

          // Consecutive detection (needed by all item types including streaming)
          const currentRole = getItemRole(item);
          const prevItem = idx > 0 ? displayItems[idx - 1] : null;
          const prevRole = prevItem ? getItemRole(prevItem) : null;
          // Avatar visibility: show avatar only on the LAST message in a consecutive group.
          // Look-ahead: if the NEXT item has the same role, this is NOT the last → hide avatar.
          const nextItem = idx < displayItems.length - 1 ? displayItems[idx + 1] : null;
          const nextRole = nextItem ? getItemRole(nextItem) : null;
          const nextIsStreaming = nextItem?.type === "streaming";
          // Avatar: show on the last message before a role change OR before streaming
          // (streaming has its own avatar, so the preceding message should also show one)
          const isLastInGroup = currentRole !== null && (currentRole !== nextRole || nextIsStreaming);
          const isFirstInGroup = currentRole !== null && currentRole !== prevRole;

          // Spacing between messages:
          // - Same role: pb-0.5 (2px — tight group)
          // Spacing between messages:
          // Based on whether THIS item and the NEXT have different roles.
          // - Same role next: mb-1 (4px — tight group)
          // - Role change next: mb-3 (12px — visual separation between turns)
          const isNextDifferentRole = nextRole !== null && currentRole !== nextRole;
          const spacingClass = isNextDifferentRole ? "mb-3" : "mb-1";

          if (item.type === "streaming") {
            return (
              <StreamingListItem key={key} className={cn(spacingClass, "px-2")} />
            );
          }

          const isCompacted = item.type === "message"
            ? !!item.msg.compacted
            : item.msgs.every((m) => m.compacted);
          const showDivider = idx === compactionDividerIndex;
          const compactedClass = isCompacted ? "chat-compacted" : undefined;

          if (item.type === "tool-group") {
            const newItemCounter = { value: newItemIndex };
            const result = renderToolGroup(item, key, spacingClass, showDivider, compactedClass, isFirstInGroup, isLastInGroup, newItemCounter, STAGGER_CLASSES);
            newItemIndex = newItemCounter.value;
            return result;
          }

          // type === "message"
          const msgCounter = { value: newItemIndex };
          const result = renderMessageItem(item, key, spacingClass, showDivider, compactedClass, isFirstInGroup, isLastInGroup, msgCounter, STAGGER_CLASSES);
          newItemIndex = msgCounter.value;
          return result;
        });
        })()}

        {/* Footer */}
        <NativeScrollFooter />
      </div>

      {/* Scroll to bottom button — visible when user scrolls up.
          During streaming, only shows if user explicitly scrolled up
          (sticky=false), which is already handled by useNativeScroll. */}
      {showScrollToBottom && displayItems.length > 0 && (
        <IconButton
          onClick={handleScrollToBottom}
          className={cn(
            "absolute bottom-4 left-1/2 -translate-x-1/2 z-10",
            "h-8 w-8 rounded-full",
            "bg-background ds-elevated",
            "text-muted-foreground hover:text-foreground hover:bg-accent",
            "transition-[color,background-color,opacity,transform] duration-150 ease-out",
            "animate-in fade-in slide-in-from-bottom-2",
          )}
          title="Ir para o final"
          aria-label="Ir para o final"
        >
          <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14"/><path d="m19 12-7 7-7-7"/></svg>
        </IconButton>
      )}
    </div>
  );
});

NativeScrollChat.displayName = "NativeScrollChat";

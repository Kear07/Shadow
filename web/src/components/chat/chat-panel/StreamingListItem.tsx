import { useMemo, useCallback, useRef, useEffect } from "react";
import { useChatStore } from "@/store/chatStore";
import { useAgentStore } from "@/store/agentStore";
import { useThrottledStreamingContent } from "@/hooks/useThrottledStreamingContent";
import { getAgentAvatarFromAgent } from "@/lib/agentAvatars";
import { StreamingBubble } from "../StreamingBubble";
import { cn } from "@/lib/utils";


/**
 * StreamingListItem — renders the StreamingBubble as a list item.
 * Uses useThrottledStreamingContent for rAF-throttled updates (~60fps).
 *
 * This is a separate component so the hook call is valid (hooks at top level)
 * and re-renders from streaming tokens are isolated to this item only,
 * not cascading to the entire ChatPanel or other list items.
 *
 * Owns its wrapper div with spacing classes so that on exit, the entire
 * row (spacing + bubble) collapses together via CSS grid 0fr transition.
 *
 * Scroll during streaming is handled by the rAF loop in useNativeScroll —
 * when this component grows, the loop detects scrollHeight change and scrolls
 * to the bottom if streamingStickyRef is active.
 */
export function StreamingListItem({ className }: Readonly<{ className?: string }>) {
  const streaming = useThrottledStreamingContent();
  const abortCurrentSession = useChatStore((s) => s.abortCurrentSession);

  // Resolve agent avatar for the active session
  const activeAgentConfig = useChatStore((s) => {
    if (!s.activeSessionId) return undefined;
    return s.sessionsMap.get(s.activeSessionId)?.agentConfig;
  });
  // Subscribe to agent store reactively so avatar updates when agents change
  const streamingGetAgentForSession = useAgentStore((s) => s.getAgentForSession);
  const { avatar: streamingAgentAvatar, displayName: agentDisplayName } = useMemo(() => {
    if (!activeAgentConfig) return { avatar: undefined, displayName: "Shadow" };
    const agent = streamingGetAgentForSession(activeAgentConfig);
    if (agent) return { avatar: getAgentAvatarFromAgent(agent), displayName: agent.name ?? "Shadow" };
    try {
      const config = JSON.parse(activeAgentConfig);
      return { avatar: config.avatar ?? undefined, displayName: config.name ?? "Shadow" };
    } catch { /* ignore */ }
    return { avatar: undefined, displayName: "Shadow" };
  }, [activeAgentConfig, streamingGetAgentForSession]);

  const streamingToolSteps = streaming.isActive && streaming.toolSteps.length > 0
    ? streaming.toolSteps
    : undefined;

  // Child sessions + navigateToChild via ref — prevents re-renders when
  // child sessions update during invoke/task streaming. The StreamingBubble
  // reads the latest value via ref when needed (e.g. onClick).
  const childSessionsRef = useRef(useChatStore.getState().childSessions);
  const navigateToChildRef = useRef(useChatStore.getState().navigateToChild);
  useEffect(() => {
    return useChatStore.subscribe((s) => {
      childSessionsRef.current = s.childSessions;
      navigateToChildRef.current = s.navigateToChild;
    });
  }, []);
  const handleNavigateToChild = useCallback(
    (childSessionId: string) => {
      void navigateToChildRef.current?.(childSessionId);
    },
    [],
  );



  if (!streaming.isActive) {
    return null;
  }

  return (
    <div className={cn(className, streaming.isExiting && "streaming-exit")}>
      <StreamingBubble
        content={streaming.content}
        thinkingContent={streaming.thinkingContent}
        toolSteps={streamingToolSteps}
        onAbort={abortCurrentSession}
        agentAvatar={streamingAgentAvatar}
        senderName={agentDisplayName}
        childSessions={childSessionsRef.current}
        onNavigateToChild={handleNavigateToChild}
      />
    </div>
  );
}

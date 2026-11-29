/**
 * chat-panel/ — decomposed ChatPanel components, hooks, and constants.
 *
 * The main ChatPanel.tsx imports from here to keep it as a thin orchestrator.
 */
export { sharedIsAtBottomRef, streamingStickyRef, scrollContainerRef } from "./constants";
export type { DisplayItem } from "./constants";
export { CompactionDivider } from "./CompactionDivider";
export { NativeScrollChat } from "./NativeScrollChat";
export { NativeScrollHeader } from "./NativeScrollHeader";
export { NativeScrollFooter } from "./NativeScrollFooter";
export { StreamingListItem } from "./StreamingListItem";
export { ChatHeader } from "./ChatHeader";
export { ContextBar } from "./ContextBar";
export { ChannelHeader } from "./ChannelHeader";
export { ChildSessionView } from "./ChildSessionView";
export { SessionSwitcherOverlay } from "./SessionSwitcherOverlay";
export { useKeyboardShortcuts } from "./useKeyboardShortcuts";
export { useDisplayItems } from "./useDisplayItems";
export { useNativeScroll } from "./useNativeScroll";
export { useMessageCallbacks } from "./useMessageCallbacks";

import { useMemo } from "react";
import { useChatStore } from "@/store/chatStore";
import { hasTodoWriteStep } from "../ToolDetails";
import { deriveAnsweredQuestions } from "@/lib/question-utils";
import type { ChatMessage, ToolStep } from "@shadow/shared";
import type { DisplayItem } from "./constants";

/** Checks if a message has any visible content. */
function hasVisibleContent(msg: ChatMessage): boolean {
  return (
    (!!msg.content && msg.content.trim().length > 0) ||
    (!!msg.toolSteps && msg.toolSteps.length > 0) ||
    (!!msg.thinkingContent && msg.thinkingContent.trim().length > 0) ||
    !!msg.errorDetail
  );
}

/** Check if a message is a tool-only assistant message (no text, no answered questions). */
function isToolOnlyMessage(msg: ChatMessage): boolean {
  return (
    msg.role === "assistant" &&
    !!msg.toolSteps &&
    msg.toolSteps.length > 0 &&
    !msg.content.trim() &&
    deriveAnsweredQuestions(msg.toolSteps).length === 0
  );
}

/** Merge a tool group's steps/thinking into a message and produce a DisplayItem. */
function mergeToolGroupIntoMessage(group: ChatMessage[], msg: ChatMessage): DisplayItem {
  const prependedSteps: ToolStep[] = [];
  const thinkingParts: string[] = [];
  for (const m of group) {
    if (m.toolSteps) prependedSteps.push(...m.toolSteps);
    if (m.thinkingContent) thinkingParts.push(m.thinkingContent);
  }
  if (msg.toolSteps) prependedSteps.push(...msg.toolSteps);
  if (msg.thinkingContent) thinkingParts.push(msg.thinkingContent);
  const mergedThinking = thinkingParts.length > 0 ? thinkingParts.join("\n\n") : undefined;
  return { type: "message", msg, mergedToolSteps: prependedSteps, mergedThinking };
}

/** Check if a DisplayItem contains a todowrite step, returning the relevant message ID. */
function getTodoMessageId(item: DisplayItem): string | null {
  if (item.type === "streaming") return null;
  if (item.type === "tool-group") {
    for (const m of item.msgs) {
      if (hasTodoWriteStep(m.toolSteps)) return item.msgs[0].id;
    }
    return null;
  }
  const steps = item.mergedToolSteps || item.msg.toolSteps;
  return hasTodoWriteStep(steps) ? item.msg.id : null;
}

/** Finds the ID of the last message containing a todowrite step. */
function findLastTodoMessageId(items: DisplayItem[]): string | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const id = getTodoMessageId(items[i]);
    if (id) return id;
  }
  return null;
}

/**
 * Build grouped display items from visible messages.
 * Extracted to reduce cognitive complexity of the useMemo inside useDisplayItems.
 */
function buildDisplayItems(visibleMessages: ChatMessage[], isStreaming: boolean): DisplayItem[] {
  const items: DisplayItem[] = [];
  let toolGroup: ChatMessage[] | null = null;

  const flushToolGroup = () => {
    if (!toolGroup) return;
    if (toolGroup.length === 1) {
      items.push({ type: "message", msg: toolGroup[0] });
    } else {
      items.push({ type: "tool-group", msgs: toolGroup });
    }
    toolGroup = null;
  };

  for (const msg of visibleMessages) {
    if (isToolOnlyMessage(msg)) {
      if (!toolGroup) toolGroup = [];
      toolGroup.push(msg);
      continue;
    }
    if (toolGroup && msg.role === "assistant") {
      items.push(mergeToolGroupIntoMessage(toolGroup, msg));
      toolGroup = null;
      continue;
    }
    flushToolGroup();
    items.push({ type: "message", msg });
  }
  flushToolGroup();

  if (isStreaming) {
    items.push({ type: "streaming" });
  }

  return items;
}

/** Find the compaction divider index in display items. */
function findCompactionDividerIndex(displayItems: DisplayItem[]): number {
  const isItemCompacted = (item: DisplayItem) => {
    if (item.type === "message") return !!item.msg.compacted;
    if (item.type === "streaming") return false;
    return item.msgs.every((m) => m.compacted);
  };
  let hasCompacted = false;
  for (let i = 0; i < displayItems.length; i++) {
    if (isItemCompacted(displayItems[i])) {
      hasCompacted = true;
    } else if (hasCompacted) {
      return i;
    }
  }
  return -1;
}

/** Filter visible messages: exclude system, streaming, empty, and deduplicate by ID. */
function filterVisibleMessages(messages: ChatMessage[]): ChatMessage[] {
  const seen = new Set<string>();
  return messages.filter((msg) => {
    if (msg.role === "system" || msg.isStreaming) return false;
    if (seen.has(msg.id)) return false;
    if (!hasVisibleContent(msg)) return false;
    seen.add(msg.id);
    return true;
  });
}

/**
 * Derives all display-related computed data from chat messages.
 *
 * Returns:
 * - visibleMessages: filtered/deduped messages
 * - displayItems: grouped items for Virtuoso (messages, tool-groups, streaming sentinel)
 * - compactionDividerIndex: where to show the compaction divider
 * - lastTodoMessageId: ID of the last message with todowrite steps
 * - toolCallCount: total tool calls in the session
 * - lastUserMessage: content of the last user message (for retry)
 */
export function useDisplayItems() {
  const messages = useChatStore((s) => s.messages);
  const isStreaming = useChatStore((s) => s.isStreaming);

  // Filtrar mensagens visíveis (sem system, sem streaming, sem vazias) e deduplicar por ID
  const visibleMessages = useMemo(() => filterVisibleMessages(messages), [messages]);

  // Conteúdo da última mensagem do usuário — usado para retry/regenerate no ChatInput
  const lastUserMessage = useMemo(() => {
    for (let i = visibleMessages.length - 1; i >= 0; i--) {
      if (visibleMessages[i].role === 'user') return visibleMessages[i].content;
    }
    return undefined;
  }, [visibleMessages]);

  // Histórico de mensagens do usuário (mais recente primeiro) — usado para ↑/↓ no ChatInput
  const userMessageHistory = useMemo(() => {
    const history: string[] = [];
    for (let i = visibleMessages.length - 1; i >= 0; i--) {
      if (visibleMessages[i].role === 'user' && visibleMessages[i].content.trim()) {
        history.push(visibleMessages[i].content);
      }
    }
    return history;
  }, [visibleMessages]);

  const displayItems = useMemo(() => buildDisplayItems(visibleMessages, isStreaming), [visibleMessages, isStreaming]);

  // Índice do separador de compactação
  const compactionDividerIndex = useMemo(() => findCompactionDividerIndex(displayItems), [displayItems]);

  // ID da última mensagem com todowrite
  const lastTodoMessageId = useMemo(() => findLastTodoMessageId(displayItems), [displayItems]);

  // Total tool calls in the session
  const toolCallCount = useMemo(() => {
    let count = 0;
    for (const msg of messages) {
      if (msg.toolSteps) count += msg.toolSteps.length;
    }
    return count;
  }, [messages]);

  return {
    visibleMessages,
    displayItems,
    compactionDividerIndex,
    lastTodoMessageId,
    toolCallCount,
    lastUserMessage,
    userMessageHistory,
  };
}

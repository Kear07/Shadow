/**
 * Constantes compartilhadas e refs module-level do sistema ChatPanel.
 *
 * Essas refs são compartilhadas entre ChatPanel, NativeScrollChat,
 * StreamingListItem e NativeScrollFooter pra permitir scroll control
 * sem prop drilling ou context.
 */
import type { ChatMessage, ToolStep } from "@shadow/shared";

/**
 * Ref pro container de scroll nativo.
 * Usado pelo StreamingListItem e NativeScrollFooter pra scrollar
 * até o fundo quando necessário.
 */
export const scrollContainerRef: { current: HTMLDivElement | null } = { current: null };

/**
 * Ref compartilhada que indica se o user está "at bottom" do scroll.
 * Atualizada pelo scroll event listener no useNativeScroll.
 */
export const sharedIsAtBottomRef: { current: boolean } = { current: true };

/**
 * Sticky scroll durante streaming.
 *
 * Problema: quando a streaming bubble cresce, o user pode não estar mais
 * "at bottom" tecnicamente (scrollHeight cresceu). Isso faria o auto-scroll
 * parar, mesmo que o user não tenha scrollado pra cima.
 *
 * streamingStickyRef é true quando:
 * - O streaming começa e o user estava at bottom (intenção de seguir)
 * - Mantém true durante o streaming inteiro, independente do isAtBottom
 *
 * Vira false quando:
 * - O user scrolla pra cima manualmente (wheel/touch/keyboard)
 * - O streaming para (reset no useNativeScroll)
 *
 * Usado pelo auto-scroll (ResizeObserver no useNativeScroll) como critério
 * DURANTE streaming (substitui sharedIsAtBottomRef nesse contexto).
 */
export const streamingStickyRef: { current: boolean } = { current: true };

/**
 * Item de exibição — pode ser uma mensagem individual (opcionalmente com tools
 * mesclados de mensagens anteriores) ou um grupo de mensagens tool-only
 * consecutivas do assistant.
 */
export type DisplayItem =
  | { type: "message"; msg: ChatMessage; mergedToolSteps?: ToolStep[]; mergedThinking?: string }
  | { type: "tool-group"; msgs: ChatMessage[] }
  | { type: "streaming" };

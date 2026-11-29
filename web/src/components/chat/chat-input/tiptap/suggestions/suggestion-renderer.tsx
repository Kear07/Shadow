"use client";

import { createRoot, type Root } from "react-dom/client";
import type {
  SuggestionOptions,
  SuggestionProps,
  SuggestionKeyDownProps,
} from "@tiptap/suggestion";
import {
  SuggestionList,
  type SuggestionListHandle,
  type SuggestionPopupItem,
} from "./SuggestionList";

/** Exit animation duration — must match animate-popover-out in animations.css */
const EXIT_DURATION = 100;

/**
 * Position the suggestion popup ABOVE the editor area.
 */
function positionPopup(
  container: HTMLDivElement,
  editorEl: HTMLElement | null,
  cursorRect: DOMRect | null,
): void {
  if (!editorEl && !cursorRect) return;

  container.style.position = "fixed";
  container.style.top = "auto";

  const anchor = editorEl
    ? editorEl.getBoundingClientRect()
    : cursorRect!;

  container.style.bottom = `${window.innerHeight - anchor.top + 4}px`;
  container.style.left = `${anchor.left}px`;
}

/**
 * Handle to refresh items in an open suggestion popup.
 */
export interface SuggestionRendererHandle {
  refresh: () => void;
  isOpen: () => boolean;
}

/**
 * Creates a Suggestion renderer with enter/exit animations.
 *
 * - Enter: container gets `animate-popover-in` class on mount
 * - Exit: container gets `animate-popover-out` class, cleanup after EXIT_DURATION ms
 * - All animation classes come from design-system/animations.css
 */
export function createSuggestionRenderer(
  getItems: (query: string) => SuggestionPopupItem[],
  options?: { browsable?: boolean },
): {
  render: SuggestionOptions<SuggestionPopupItem>["render"];
  handle: SuggestionRendererHandle;
} {
  let root: Root | null = null;
  let container: HTMLDivElement | null = null;
  let listRef: SuggestionListHandle | null = null;
  let editorEl: HTMLElement | null = null;
  let lastCommand: ((item: any) => void) | null = null;
  let lastQuery = "";
  let exitTimer: ReturnType<typeof setTimeout> | null = null;

  function cleanup() {
    if (exitTimer) { clearTimeout(exitTimer); exitTimer = null; }
    if (root) { root.unmount(); root = null; }
    if (container) { container.remove(); container = null; }
    listRef = null;
    editorEl = null;
    lastCommand = null;
    lastQuery = "";
  }

  /** Trigger exit animation, then cleanup after duration */
  function animateOut() {
    if (!container) { cleanup(); return; }

    // Apply exit animation class
    container.classList.remove("animate-popover-in");
    container.classList.add("animate-popover-out");

    // Delayed cleanup — let the animation finish
    exitTimer = setTimeout(cleanup, EXIT_DURATION);
  }

  function renderList(
    items: SuggestionPopupItem[],
    command: (item: any) => void,
    query: string,
  ) {
    lastCommand = command;
    root?.render(
      <SuggestionList
        ref={(r) => { listRef = r; }}
        items={items}
        command={(item) => command(item as any)}
        query={query}
        browsable={options?.browsable}
      />,
    );
  }

  const handle: SuggestionRendererHandle = {
    refresh() {
      if (!root || !lastCommand) return;
      const freshItems = getItems(lastQuery);
      renderList(freshItems, lastCommand, lastQuery);
    },
    isOpen() {
      return root !== null;
    },
  };

  return {
    handle,
    render: () => ({
      onStart(props: SuggestionProps<SuggestionPopupItem>) {
        // Cancel any pending exit animation from a previous popup
        if (exitTimer) { clearTimeout(exitTimer); exitTimer = null; }
        // Clean up stale state if re-opening quickly
        if (root) cleanup();

        editorEl = props.editor.view.dom;
        lastQuery = props.query;

        container = document.createElement("div");
        container.className = "tiptap-suggestion-popup animate-popover-in";
        container.style.zIndex = "30";
        document.body.appendChild(container);
        root = createRoot(container);

        renderList(props.items, props.command, props.query);

        requestAnimationFrame(() => {
          if (container) {
            positionPopup(container, editorEl, props.clientRect?.() ?? null);
          }
        });
      },

      onUpdate(props: SuggestionProps<SuggestionPopupItem>) {
        lastQuery = props.query;
        renderList(props.items, props.command, props.query);

        requestAnimationFrame(() => {
          if (container) {
            positionPopup(container, editorEl, props.clientRect?.() ?? null);
          }
        });
      },

      onKeyDown(props: SuggestionKeyDownProps) {
        if (props.event.key === "Escape") {
          animateOut();
          return true;
        }
        return listRef?.onKeyDown(props) ?? false;
      },

      onExit() {
        animateOut();
      },
    }),
  };
}

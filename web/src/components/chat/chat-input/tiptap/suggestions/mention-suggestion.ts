import type { SuggestionOptions } from "@tiptap/suggestion";
import type { MentionSuggestionItem } from "../hooks/useMentionItems";
import type { MentionKind } from "../extensions/mention-node";
import { createSuggestionRenderer, type SuggestionRendererHandle } from "./suggestion-renderer";

/**
 * Creates the Suggestion config for @ mentions (agents + tools).
 *
 * Returns both the suggestion config and a renderer handle for refreshing
 * items when async data (MCP tools) loads while the popup is open.
 *
 * @param filterItems — filter function from useMentionItems()
 */
export function createMentionSuggestion(
  filterItems: (query: string) => MentionSuggestionItem[],
): Omit<SuggestionOptions<MentionSuggestionItem>, "editor"> & {
  rendererHandle: SuggestionRendererHandle;
} {
  const { render, handle } = createSuggestionRenderer(
    (query) => filterItems(query) as any[],
  );

  return {
    items: ({ query }) => filterItems(query),

    command: ({ editor, range, props }) => {
      editor
        .chain()
        .focus()
        .insertContentAt(range, [
          {
            type: "chatMention",
            attrs: {
              id: props.id,
              label: props.label,
              kind: props.kind as MentionKind,
            },
          },
          { type: "text", text: " " },
        ])
        .run();
    },

    render,
    rendererHandle: handle,
  };
}

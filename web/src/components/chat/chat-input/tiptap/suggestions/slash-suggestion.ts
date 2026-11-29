import type { SuggestionOptions } from "@tiptap/suggestion";
import type { SlashSuggestionItem } from "../hooks/useSlashItems";
import type { MentionKind } from "../extensions/mention-node";
import { createSuggestionRenderer, type SuggestionRendererHandle } from "./suggestion-renderer";

/**
 * Creates the Tiptap Suggestion config for "/" slash commands.
 *
 * Handles three command types:
 * 1. Quick prompts — insert prompt text directly (replace trigger range)
 * 2. Hint items — trigger side-effects (e.g., open directory selector)
 * 3. Mentions (skill, mcp, file, folder) — insert chatMention node
 *
 * Returns both the suggestion config and a renderer handle for refreshing
 * items when async data (MCP servers, files) loads while the popup is open.
 */
export function createSlashSuggestion(
  filterItems: (query: string) => SlashSuggestionItem[],
  onHintSelect?: (hintId: string) => void,
): Omit<SuggestionOptions<SlashSuggestionItem>, "editor"> & {
  rendererHandle: SuggestionRendererHandle;
} {
  const { render, handle } = createSuggestionRenderer(
    (query) => filterItems(query) as any[],
    { browsable: true },
  );

  return {
    items: ({ query }) => filterItems(query),
    command: ({ editor, range, props }) => {
      const item = props as unknown as SlashSuggestionItem;

      // Quick prompts: replace trigger with prompt text
      if (item.kind === "quick-prompt" && item.promptText) {
        editor
          .chain()
          .focus()
          .deleteRange(range)
          .insertContent(item.promptText)
          .run();
        return;
      }

      // Hint items: trigger side-effect (e.g., open directory dialog)
      if (item.kind === "hint") {
        editor.chain().focus().deleteRange(range).run();
        onHintSelect?.(item.id);
        return;
      }

      // All other items: insert as chatMention node
      editor
        .chain()
        .focus()
        .insertContentAt(range, [
          {
            type: "chatMention",
            attrs: {
              id: item.id,
              label: item.label,
              kind: item.kind as MentionKind,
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

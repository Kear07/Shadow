import { Extension } from "@tiptap/core";
import { MentionPluginKey, SlashPluginKey } from "./mention-node";

/**
 * Check if any suggestion popup (@ or /) is currently active.
 */
function isSuggestionActive(editor: { state: any }): boolean {
  try {
    const mentionState = MentionPluginKey.getState(editor.state);
    if (mentionState?.active) return true;
    const slashState = SlashPluginKey.getState(editor.state);
    if (slashState?.active) return true;
  } catch { /* PluginKey may not exist — graceful fallback */ }
  return false;
}

/** Regex matching code fence at end of text (``` or ~~~, optionally followed by a language) */
const CODE_FENCE_RE = /(?:^|\n)(`{3}|~{3})([a-z]*)$/;

/**
 * Check if the current line ends with a code fence pattern.
 * This handles both:
 * - ``` at the start of a standalone paragraph
 * - ``` on a new line within a paragraph (after Shift+Enter / hardBreak)
 *
 * Returns the language hint (may be empty string) or null if no match.
 */
function getCodeFencePending(editor: { state: { selection: any } }): string | null {
  try {
    const { $from } = editor.state.selection;

    // Get ALL text before cursor, including across hardBreaks.
    // ProseMirror textBetween with \n as block separator gives us newlines.
    const textBefore = $from.parent.textBetween(0, $from.parentOffset, undefined, "\n");
    const match = CODE_FENCE_RE.exec(textBefore);
    if (match) return match[2] || "";
  } catch { /* PluginKey may not exist — graceful fallback */ }
  return null;
}

/**
 * Keyboard shortcuts for the chat editor.
 *
 * All keys defer to the Suggestion plugin when a popup is open.
 *
 * History navigation (ArrowUp/Down):
 *   The callbacks return boolean — true means "I handled it", false means
 *   "let ProseMirror handle it normally". This is critical because after
 *   the first ArrowUp, the editor has content (the history message), so
 *   editor.isEmpty is false. We can't use isEmpty as a gate — the callback
 *   itself knows about historyIndex and decides.
 */
export const SubmitShortcut = Extension.create<{
  onSubmit: () => void;
  onEscape?: () => void;
  onHistoryUp?: () => boolean;
  onHistoryDown?: () => boolean;
  extraShortcuts?: Record<string, () => boolean>;
}>({
  name: "submitShortcut",
  priority: 1000,

  addKeyboardShortcuts() {
    const shortcuts: Record<string, () => boolean> = {
      Enter: () => {
        if (isSuggestionActive(this.editor)) return false;
        if (this.editor.isActive("codeBlock")) return false;

        // ``` or ~~~(lang) + Enter → create code block
        // The Tiptap inputRule only triggers on Space, not Enter.
        // We handle Enter explicitly: clear fence text, convert to codeBlock.
        const lang = getCodeFencePending(this.editor);
        if (lang !== null) {
          // If fence is on its own paragraph (no other content), convert it.
          // If fence is after a hardBreak within content, split first.
          const { $from } = this.editor.state.selection;
          const fullText = $from.parent.textBetween(0, $from.parentOffset, undefined, "\n");
          const lastNewline = fullText.lastIndexOf("\n");
          const isStandalone = lastNewline === -1;

          if (isStandalone) {
            // Simple case: paragraph only contains ```
            this.editor
              .chain()
              .command(({ tr, state }) => {
                const { $from: f } = state.selection;
                tr.delete(f.start(), f.pos);
                return true;
              })
              .setCodeBlock(lang ? { language: lang } : undefined)
              .run();
          } else {
            // Fence after content + hardBreak: delete the fence line,
            // then insert a code block after the current paragraph.
            const fenceStart = $from.pos - (fullText.length - lastNewline);
            this.editor
              .chain()
              .command(({ tr }) => {
                // Delete from the newline before ``` to cursor
                tr.delete(fenceStart, $from.pos);
                return true;
              })
              .run();
            // Insert code block after current node
            this.editor.commands.createParagraphNear();
            this.editor.commands.setCodeBlock(lang ? { language: lang } : undefined);
          }
          return true;
        }

        this.options.onSubmit();
        return true;
      },
    };

    if (this.options.onEscape) {
      const onEscape = this.options.onEscape;
      shortcuts["Escape"] = () => {
        if (isSuggestionActive(this.editor)) return false;
        onEscape();
        return true;
      };
    }

    if (this.options.onHistoryUp) {
      const onHistoryUp = this.options.onHistoryUp;
      shortcuts["ArrowUp"] = () => {
        if (isSuggestionActive(this.editor)) return false;
        // Callback decides — it knows about historyIndex and editor emptiness
        return onHistoryUp();
      };
    }

    if (this.options.onHistoryDown) {
      const onHistoryDown = this.options.onHistoryDown;
      shortcuts["ArrowDown"] = () => {
        if (isSuggestionActive(this.editor)) return false;
        return onHistoryDown();
      };
    }

    if (this.options.extraShortcuts) {
      Object.assign(shortcuts, this.options.extraShortcuts);
    }

    return shortcuts;
  },
});

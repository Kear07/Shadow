import { Extension } from "@tiptap/core";

/**
 * Regex matching a closing fence line inside a code block.
 * Matches ``` or ~~~ (with optional trailing whitespace) at the start of a line.
 */
const CLOSING_FENCE_RE = /^(`{3}|~{3})\s*$/;

/**
 * Extension that improves code block UX:
 *
 * 1. **Closing fence** — ``` + Enter inside code block → exit the block
 *    (muscle memory from raw markdown editing)
 *
 * 2. **Tab indentation** — Tab inside code block inserts 2 spaces
 *    (instead of moving focus to next element)
 *
 * 3. **Backspace on empty** — Backspace in empty code block → convert to paragraph
 *    (easy way to undo accidental code block creation)
 *
 * Priority 1001 — must run before SubmitShortcut (1000) so it can
 * intercept Enter inside code blocks before the submit check.
 */
export const CodeBlockExit = Extension.create({
  name: "codeBlockExit",
  priority: 1001,

  addKeyboardShortcuts() {
    return {
      Enter: () => {
        if (!this.editor.isActive("codeBlock")) return false;

        const { state } = this.editor;
        const { $from } = state.selection;

        // Get the text of the current line within the code block
        const lineStart = $from.start();
        const textBefore = state.doc.textBetween(lineStart, $from.pos);
        const textAfter = state.doc.textBetween(
          $from.pos,
          $from.end(),
        );
        const fullLine = textBefore + textAfter;

        // Check if the current line is a closing fence
        if (!CLOSING_FENCE_RE.test(fullLine)) return false;

        // Remove the fence line and exit the code block.
        // Strategy: delete the fence text, then use the exitCode command
        // which creates a paragraph after the code block.
        this.editor
          .chain()
          .command(({ tr }) => {
            // Delete the fence line content
            tr.delete(lineStart, $from.end());
            return true;
          })
          .exitCode()
          .run();

        return true;
      },

      // Tab inside code block → insert 2 spaces (not change focus)
      Tab: () => {
        if (!this.editor.isActive("codeBlock")) return false;
        this.editor.commands.insertContent("  ");
        return true;
      },

      // Shift+Tab inside code block → remove 2 leading spaces (dedent)
      "Shift-Tab": () => {
        if (!this.editor.isActive("codeBlock")) return false;

        const { state } = this.editor;
        const { $from } = state.selection;
        const lineStart = $from.start();
        const textBefore = state.doc.textBetween(lineStart, $from.pos);

        // Find start of current line within the code block text
        const lastNewline = textBefore.lastIndexOf("\n");
        const lineContentStart = lastNewline === -1 ? lineStart : lineStart + lastNewline + 1;
        const afterLineStart = state.doc.textBetween(lineContentStart, $from.end());

        // Remove up to 2 leading spaces
        let spacesToRemove = 0;
        for (let i = 0; i < Math.min(2, afterLineStart.length); i++) {
          if (afterLineStart[i] === " ") spacesToRemove++;
          else break;
        }

        if (spacesToRemove > 0) {
          this.editor.chain().command(({ tr }) => {
            tr.delete(lineContentStart, lineContentStart + spacesToRemove);
            return true;
          }).run();
        }

        return true;
      },

      // Backspace in empty code block → convert to paragraph
      Backspace: () => {
        if (!this.editor.isActive("codeBlock")) return false;

        const { state } = this.editor;
        const { $from } = state.selection;
        const node = $from.parent;

        // Only convert if the code block is completely empty
        if (node.textContent.length > 0) return false;

        this.editor.commands.toggleCodeBlock();
        return true;
      },
    };
  },
});

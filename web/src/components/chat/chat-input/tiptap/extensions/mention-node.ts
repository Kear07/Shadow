import { mergeAttributes, Node } from "@tiptap/core";
import { ReactNodeViewRenderer } from "@tiptap/react";
import { PluginKey } from "@tiptap/pm/state";
import type { Node as PmNode } from "@tiptap/pm/model";
import Suggestion, { type SuggestionOptions } from "@tiptap/suggestion";
import { MentionChipView } from "./MentionChipView";

/**
 * Mention types supported in the chat input.
 */
export type MentionKind = "agent" | "skill" | "mcp" | "tool" | "file" | "folder";

export interface ChatMentionAttrs {
  id: string;
  label: string;
  kind: MentionKind;
}

/**
 * Serialize a mention node to its text representation.
 * Extracted as a pure function for testability.
 */
export function serializeMention(attrs: { kind?: string; id?: string; label?: string }): string {
  const kind = attrs.kind || "agent";
  const id = attrs.id || "";
  const label = attrs.label || id || "";
  let value: string;
  if (kind === "skill" && id.startsWith("skill:")) {
    value = id.slice(6);
  } else if (kind === "mcp" && id.startsWith("mcp:")) {
    value = id.slice(4);
  } else if (kind === "tool" && id.startsWith("tool:")) {
    value = id.slice(5);
  } else if ((kind === "file" || kind === "folder") && id.startsWith(`${kind}:`)) {
    value = id.slice(kind.length + 1);
    if (value.includes(" ")) value = `"${value}"`;
  } else {
    value = label.includes(" ") ? `"${label}"` : label;
  }
  return `@${kind}:${value}`;
}

/**
 * Format a mention for plain text (renderText).
 */
export function formatMentionText(attrs: { kind?: string; label?: string; id?: string }): string {
  const kind = attrs.kind || "agent";
  const label = attrs.label || attrs.id;
  const formatted = label?.includes(" ") ? `"${label}"` : label;
  return `@${kind}:${formatted}`;
}

export const MentionPluginKey = new PluginKey("chatMention");
export const SlashPluginKey = new PluginKey("chatSlash");

/**
 * Custom Mention node for the chat editor.
 *
 * Rendered with the same visual style as mention chips in the chat bubble
 * (MarkdownRenderer) — inline-flex, colored bg, prefix character.
 * Hover shows a tooltip with the mention kind (or agent role for agents).
 *
 * Uses ReactNodeViewRenderer for the tooltip (needs agentStore access).
 */
export const ChatMentionNode = Node.create<{
  mentionSuggestion: Omit<SuggestionOptions, "editor">;
  slashSuggestion: Omit<SuggestionOptions, "editor">;
}>({
  name: "chatMention",
  group: "inline",
  inline: true,
  selectable: false,
  atom: true,

  addAttributes() {
    return {
      id: { default: null, parseHTML: (el) => el.getAttribute("data-id") },
      label: { default: null, parseHTML: (el) => el.getAttribute("data-label") },
      kind: { default: "agent", parseHTML: (el) => el.getAttribute("data-kind") },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-type="chatMention"]' }];
  },

  // renderHTML is used for SSR/clipboard — the NodeView handles live rendering
  renderHTML({ node, HTMLAttributes }) {
    const kind = (node.attrs.kind as MentionKind) || "agent";
    const label = node.attrs.label || node.attrs.id || "";
    return [
      "span",
      mergeAttributes(HTMLAttributes, {
        "data-type": "chatMention",
        "data-id": node.attrs.id,
        "data-label": label,
        "data-kind": kind,
        class: "mention-chip",
        contenteditable: "false",
      }),
      label,
    ];
  },

  renderText({ node }: { node: PmNode }): string {
    return formatMentionText(node.attrs as Record<string, string>);
  },

  addStorage() {
    return {
      markdown: {
        serialize(state: { write: (s: string) => void }, node: { attrs: Record<string, string> }) {
          state.write(serializeMention(node.attrs));
        },
        parse: {},
      },
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(MentionChipView, { as: "span" });
  },

  addKeyboardShortcuts() {
    return {
      Backspace: () =>
        this.editor.commands.command(({ tr, state }) => {
          let isMention = false;
          const { selection } = state;
          const { empty, anchor } = selection;
          if (!empty) return false;
          state.doc.nodesBetween(anchor - 1, anchor, (node, pos) => {
            if (node.type.name === this.name) {
              isMention = true;
              tr.insertText("", pos, pos + node.nodeSize);
              return false;
            }
          });
          return isMention;
        }),
    };
  },

  addProseMirrorPlugins() {
    const plugins: ReturnType<typeof Suggestion>[] = [];
    if (this.options.mentionSuggestion) {
      plugins.push(
        Suggestion({
          editor: this.editor,
          ...this.options.mentionSuggestion,
          pluginKey: MentionPluginKey,
          char: "@",
          allowSpaces: true,
        }),
      );
    }
    if (this.options.slashSuggestion) {
      plugins.push(
        Suggestion({
          editor: this.editor,
          ...this.options.slashSuggestion,
          pluginKey: SlashPluginKey,
          char: "/",
          allowSpaces: true,
        }),
      );
    }
    return plugins;
  },
});

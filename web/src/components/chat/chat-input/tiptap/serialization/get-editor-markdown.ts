/**
 * Extract markdown from the Tiptap editor with reliable mention serialization.
 *
 * ALWAYS rebuilds mentions from the ProseMirror doc (source of truth),
 * never trusting tiptap-markdown's serialization which may produce
 * [chatMention] placeholders or broken partial mentions.
 *
 * Serialization format per kind:
 * - @agent:Name or @agent:"Name With Spaces"  — uses label (display name)
 * - @skill:slug                                — uses slug from id (load_skill expects slug)
 * - @mcp:key                                   — uses key from id
 * - @tool:serverKey/toolName                   — uses id directly
 * - @file:path, @folder:path                  — uses label (path)
 *
 * Also strips backslash-newlines that tiptap-markdown generates for hardBreaks.
 */
 
export function getEditorMarkdown(editor: any): string {
  const storage = editor.storage as Record<string, any>;
  let md: string = (storage?.markdown?.getMarkdown?.() as string) ?? "";

  // Strip backslash hard-breaks (tiptap-markdown serializes hardBreak as \\\n)
  md = md.replaceAll('\\\n', "\n");

  // Strip escaped backticks — tiptap-markdown escapes ` as \` in text,
  // but we want raw markdown (the LLM and bubble renderer expect unescaped)
  md = md.replaceAll('\\`', "`");

  // Collect all mentions from the ProseMirror doc (source of truth)
  const mentions: Array<{ kind: string; id: string; label: string }> = [];
  editor.state.doc.descendants((node: any) => {
    if (node.type.name === "chatMention") {
      mentions.push({
        kind: node.attrs.kind || "agent",
        id: node.attrs.id || "",
        label: node.attrs.label || node.attrs.id || "",
      });
    }
  });

  if (mentions.length === 0) return md;

  // Build the correct serialized form for each mention
  const serialized = mentions.map(({ kind, id, label }) => {
    const value = formatMentionValue(kind, id, label);
    return `@${kind}:${value}`;
  });

  // Replace whatever tiptap-markdown produced for mentions.
  let mentionIdx = 0;
  const MENTION_TYPES = "agent|skill|mcp|tool|file|folder";
  const mentionOutputRe = new RegExp(
    `\\[chatMention\\]|@(?:${MENTION_TYPES}):(?:"[^"]*"|[^\\s,;)\\]]+)`,
    "g",
  );

  md = md.replaceAll(mentionOutputRe, () => {
    return serialized[mentionIdx++] ?? "";
  });

  return md;
}

/**
 * Format the mention value for serialization.
 *
 * Skills and MCP servers use the slug/key (from id) because the ghost-server
 * load_skill tool expects slug, and the system prompt catalogs skills as
 * `- Name (slug)`. Agents use the display name (label) because the system
 * prompt lists agents by name in <available-agents>.
 */
function formatMentionValue(kind: string, id: string, label: string): string {
  switch (kind) {
    case "skill": {
      // id = "skill:slug-name" → extract slug
      const slug = id.startsWith("skill:") ? id.slice(6) : label;
      return slug;
    }
    case "mcp": {
      // id = "mcp:server-key" → extract key
      const key = id.startsWith("mcp:") ? id.slice(4) : label;
      return key;
    }
    case "tool": {
      // id = "tool:serverKey/toolName" → extract serverKey/toolName
      const toolPath = id.startsWith("tool:") ? id.slice(5) : label;
      return toolPath;
    }
    case "file":
    case "folder": {
      // id = "file:path" or "folder:path" → extract path
      const prefixLen = kind.length + 1; // "file:" or "folder:"
      const path = id.startsWith(`${kind}:`) ? id.slice(prefixLen) : label;
      return path.includes(" ") ? `"${path}"` : path;
    }
    case "agent":
    default: {
      // Agents use display name — the system prompt's <available-agents>
      // lists them by name. Quote if has spaces.
      return label.includes(" ") ? `"${label}"` : label;
    }
  }
}

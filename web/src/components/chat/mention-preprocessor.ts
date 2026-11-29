/**
 * Pre-processor that converts @mentions in user messages to <mention> HTML tags
 * before Streamdown renders them. Works with Streamdown's allowedTags + components.
 *
 * Supported mention patterns:
 *   @agent:"Agent Name"  → <mention type="agent">Agent Name</mention>   (quoted — spaces)
 *   @agent:simple-name   → <mention type="agent">simple-name</mention>  (unquoted — no spaces)
 *   @skill:skill-slug    → <mention type="skill">skill-slug</mention>
 *   @mcp:server-key      → <mention type="mcp">server-key</mention>
 *   @tool:tool-name      → <mention type="tool">tool-name</mention>
 *   @file:path/to/file   → <mention type="file">path/to/file</mention>
 *   @folder:path/to/dir  → <mention type="folder">path/to/dir</mention>
 *
 * The Tiptap editor serializes labels with spaces using quotes:
 *   @agent:"Shadow" — the regex captures the quoted content.
 * Labels without spaces are unquoted: @skill:web-perf
 */

const MENTION_TYPES = "agent|skill|mcp|tool|file|folder";

// Match both quoted and unquoted mention values:
//   @type:"value with spaces"   → group 1 = type, group 2 = quoted value (with quotes)
//   @type:value-no-spaces       → group 1 = type, group 3 = unquoted value
const MENTION_RE = new RegExp(
  `@(${MENTION_TYPES}):(?:"([^"]+)"|([^\\s,;)\\]]+))`,
  "g",
);

/**
 * Replaces @type:value mentions with <mention type="type">value</mention> HTML.
 * Safe to call on any string — no-op if no mentions found.
 */
export function preprocessMentions(markdown: string): string {
  return markdown.replaceAll(
    MENTION_RE,
    (_match, type: string, quoted: string | undefined, unquoted: string | undefined) => {
      const value = (quoted || unquoted || "").trim();
      return `<mention type="${type}">${value}</mention>`;
    },
  );
}

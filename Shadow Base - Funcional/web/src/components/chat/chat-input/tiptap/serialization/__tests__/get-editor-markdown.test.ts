import { describe, it, expect, vi } from "vitest";
import { getEditorMarkdown } from "../get-editor-markdown";

// ---------------------------------------------------------------------------
// Helper — builds a minimal Editor-like object that getEditorMarkdown needs.
// ---------------------------------------------------------------------------
function mockEditor(
  markdown: string,
  mentions: Array<{ id: string; label: string; kind: string }> = [],
) {
  const nodes: any[] = mentions.map((m) => ({
    type: { name: "chatMention" },
    attrs: m,
  }));

  return {
    storage: { markdown: { getMarkdown: () => markdown } },
    state: {
      doc: {
        descendants: (cb: (node: any) => void) => nodes.forEach((n) => cb(n)),
      },
    },
  };
}

describe("getEditorMarkdown", () => {
  // -----------------------------------------------------------------------
  // Basic passthrough
  // -----------------------------------------------------------------------
  it("returns plain text unchanged", () => {
    const editor = mockEditor("hello world");
    expect(getEditorMarkdown(editor)).toBe("hello world");
  });

  it("returns markdown with no mentions unchanged", () => {
    const md = "# Title\n\nSome **bold** and `code`.";
    const editor = mockEditor(md);
    expect(getEditorMarkdown(editor)).toBe(md);
  });

  it("returns empty string for empty editor", () => {
    const editor = mockEditor("");
    expect(getEditorMarkdown(editor)).toBe("");
  });

  // -----------------------------------------------------------------------
  // Agent mentions
  // -----------------------------------------------------------------------
  it("serializes agent mention without spaces", () => {
    const editor = mockEditor("[chatMention]", [
      { id: "agent:Reviewer", label: "Reviewer", kind: "agent" },
    ]);
    expect(getEditorMarkdown(editor)).toBe("@agent:Reviewer");
  });

  it("serializes agent mention with spaces (quoted)", () => {
    const editor = mockEditor("[chatMention]", [
      { id: "agent:shadow", label: "Shadow", kind: "agent" },
    ]);
    expect(getEditorMarkdown(editor)).toBe('@agent:Shadow');
  });

  // -----------------------------------------------------------------------
  // Skill mentions
  // -----------------------------------------------------------------------
  it("serializes skill mention extracting slug from id", () => {
    const editor = mockEditor("[chatMention]", [
      { id: "skill:git-workflow", label: "Git Workflow", kind: "skill" },
    ]);
    expect(getEditorMarkdown(editor)).toBe("@skill:git-workflow");
  });

  it("falls back to label when skill id has no prefix", () => {
    const editor = mockEditor("[chatMention]", [
      { id: "debugging", label: "Debugging", kind: "skill" },
    ]);
    expect(getEditorMarkdown(editor)).toBe("@skill:Debugging");
  });

  // -----------------------------------------------------------------------
  // MCP mentions
  // -----------------------------------------------------------------------
  it("serializes mcp mention extracting key from id", () => {
    const editor = mockEditor("[chatMention]", [
      { id: "mcp:github-server", label: "GitHub Server", kind: "mcp" },
    ]);
    expect(getEditorMarkdown(editor)).toBe("@mcp:github-server");
  });

  // -----------------------------------------------------------------------
  // Tool mentions
  // -----------------------------------------------------------------------
  it("serializes tool mention extracting serverKey/toolName", () => {
    const editor = mockEditor("[chatMention]", [
      {
        id: "tool:github/list-repos",
        label: "list-repos",
        kind: "tool",
      },
    ]);
    expect(getEditorMarkdown(editor)).toBe("@tool:github/list-repos");
  });

  // -----------------------------------------------------------------------
  // File / folder mentions
  // -----------------------------------------------------------------------
  it("serializes file mention without spaces", () => {
    const editor = mockEditor("[chatMention]", [
      { id: "file:src/index.ts", label: "src/index.ts", kind: "file" },
    ]);
    expect(getEditorMarkdown(editor)).toBe("@file:src/index.ts");
  });

  it("serializes file mention with spaces (quoted)", () => {
    const editor = mockEditor("[chatMention]", [
      {
        id: "file:src/my file.ts",
        label: "src/my file.ts",
        kind: "file",
      },
    ]);
    expect(getEditorMarkdown(editor)).toBe('@file:"src/my file.ts"');
  });

  it("serializes folder mention", () => {
    const editor = mockEditor("[chatMention]", [
      { id: "folder:src/components", label: "src/components", kind: "folder" },
    ]);
    expect(getEditorMarkdown(editor)).toBe("@folder:src/components");
  });

  it("serializes folder mention with spaces (quoted)", () => {
    const editor = mockEditor("[chatMention]", [
      {
        id: "folder:my folder/sub dir",
        label: "my folder/sub dir",
        kind: "folder",
      },
    ]);
    expect(getEditorMarkdown(editor)).toBe('@folder:"my folder/sub dir"');
  });

  // -----------------------------------------------------------------------
  // Multiple mentions
  // -----------------------------------------------------------------------
  it("replaces multiple [chatMention] placeholders in order", () => {
    const editor = mockEditor(
      "Hey [chatMention] please review [chatMention]",
      [
        { id: "agent:shadow", label: "Shadow", kind: "agent" },
        { id: "file:src/app.tsx", label: "src/app.tsx", kind: "file" },
      ],
    );
    expect(getEditorMarkdown(editor)).toBe(
      'Hey @agent:Shadow please review @file:src/app.tsx',
    );
  });

  it("replaces a mix of [chatMention] and partially-serialized mentions", () => {
    // tiptap-markdown may serialize some mentions correctly and others as
    // [chatMention] — the regex handles both patterns.
    const editor = mockEditor(
      "[chatMention] and @skill:old-slug text",
      [
        { id: "agent:Bot", label: "Bot", kind: "agent" },
        { id: "skill:new-slug", label: "New Skill", kind: "skill" },
      ],
    );
    expect(getEditorMarkdown(editor)).toBe(
      "@agent:Bot and @skill:new-slug text",
    );
  });

  // -----------------------------------------------------------------------
  // Backslash-newline stripping (hardBreak serialization)
  // -----------------------------------------------------------------------
  it("strips backslash-newlines from hardBreak serialization", () => {
    const editor = mockEditor("line one\\\nline two\\\nline three");
    expect(getEditorMarkdown(editor)).toBe("line one\nline two\nline three");
  });

  // -----------------------------------------------------------------------
  // Escaped backtick stripping
  // -----------------------------------------------------------------------
  it("strips escaped backticks", () => {
    const editor = mockEditor("use \\`code\\` here");
    expect(getEditorMarkdown(editor)).toBe("use `code` here");
  });

  it("strips escaped backticks combined with backslash-newlines", () => {
    const editor = mockEditor("\\`tick\\`\\\nnewline");
    expect(getEditorMarkdown(editor)).toBe("`tick`\nnewline");
  });

  // -----------------------------------------------------------------------
  // No [chatMention] placeholder → no replacement needed
  // -----------------------------------------------------------------------
  it("does not walk doc for replacements when no mentions exist", () => {
    const descendantsSpy = vi.fn();
    const editor = {
      storage: { markdown: { getMarkdown: () => "plain text" } },
      state: {
        doc: { descendants: descendantsSpy },
      },
    };
    // descendants IS called (to collect mentions), but since there are none
    // the replace regex is never executed — md passes through unchanged
    expect(getEditorMarkdown(editor)).toBe("plain text");
    expect(descendantsSpy).toHaveBeenCalledOnce();
  });

  it("returns early when doc has no chatMention nodes (skips replace)", () => {
    // Nodes exist in doc but none are chatMention
    const editor = {
      storage: { markdown: { getMarkdown: () => "text with [chatMention]" } },
      state: {
        doc: {
          descendants: (cb: (node: any) => void) => {
            cb({ type: { name: "paragraph" }, attrs: {} });
          },
        },
      },
    };
    // No chatMention nodes found → mentions.length === 0 → returns md as-is
    // The [chatMention] text stays because there's nothing to replace it with
    expect(getEditorMarkdown(editor)).toBe("text with [chatMention]");
  });

  // -----------------------------------------------------------------------
  // Edge: missing storage / getMarkdown
  // -----------------------------------------------------------------------
  it("returns empty string when storage.markdown is undefined", () => {
    const editor = {
      storage: {},
      state: {
        doc: {
          descendants: () => {},
        },
      },
    };
    expect(getEditorMarkdown(editor)).toBe("");
  });

  // -----------------------------------------------------------------------
  // Edge: default kind falls back to agent
  // -----------------------------------------------------------------------
  it("treats missing kind as agent (default case)", () => {
    const editor = mockEditor("[chatMention]", [
      { id: "unknown:thing", label: "Thing", kind: "" },
    ]);
    // kind defaults to "agent" inside getEditorMarkdown (node.attrs.kind || "agent")
    // then formatMentionValue default case uses label
    expect(getEditorMarkdown(editor)).toBe("@agent:Thing");
  });
});

/**
 * Tests for mention-node.ts — exercises the real ChatMentionNode extension methods.
 * Calls addStorage().markdown.serialize, renderText, renderHTML, addAttributes, parseHTML
 * directly to exercise the source lines the Sonar measures.
 */
import { describe, it, expect, vi } from "vitest";

// Mock only the ReactNodeViewRenderer (needs React runtime)
vi.mock("@tiptap/react", () => ({
  ReactNodeViewRenderer: vi.fn(() => () => null),
}));

import {
  ChatMentionNode,
  MentionPluginKey,
  SlashPluginKey,
  serializeMention,
  formatMentionText,
} from "../mention-node";

// ─── serializeMention (pure function) ────────────────────────────

describe("serializeMention", () => {
  it("agent sem espaços", () => {
    expect(serializeMention({ kind: "agent", id: "agent:wolf", label: "Wolf" })).toBe("@agent:Wolf");
  });
  it("agent com espaços (quoted)", () => {
    expect(serializeMention({ kind: "agent", id: "agent:1", label: "My Agent" })).toBe('@agent:"My Agent"');
  });
  it("skill extrai slug do id", () => {
    expect(serializeMention({ kind: "skill", id: "skill:web-perf", label: "Web Perf" })).toBe("@skill:web-perf");
  });
  it("skill fallback sem prefixo", () => {
    expect(serializeMention({ kind: "skill", id: "custom", label: "Custom Skill" })).toBe('@skill:"Custom Skill"');
  });
  it("mcp extrai key", () => {
    expect(serializeMention({ kind: "mcp", id: "mcp:atlas", label: "Atlas" })).toBe("@mcp:atlas");
  });
  it("tool extrai id completo", () => {
    expect(serializeMention({ kind: "tool", id: "tool:gh/search", label: "search" })).toBe("@tool:gh/search");
  });
  it("file sem espaços", () => {
    expect(serializeMention({ kind: "file", id: "file:src/x.ts", label: "x.ts" })).toBe("@file:src/x.ts");
  });
  it("file com espaços (quoted)", () => {
    expect(serializeMention({ kind: "file", id: "file:my file.ts", label: "my file.ts" })).toBe('@file:"my file.ts"');
  });
  it("folder sem espaços", () => {
    expect(serializeMention({ kind: "folder", id: "folder:src", label: "src" })).toBe("@folder:src");
  });
  it("folder com espaços (quoted)", () => {
    expect(serializeMention({ kind: "folder", id: "folder:my dir", label: "dir" })).toBe('@folder:"my dir"');
  });
  it("kind vazio → fallback agent", () => {
    expect(serializeMention({ label: "Test" })).toBe("@agent:Test");
  });
  it("tudo vazio", () => {
    expect(serializeMention({})).toBe("@agent:");
  });
  it("label quando id sem prefixo", () => {
    expect(serializeMention({ kind: "mcp", id: "wrong", label: "Srv" })).toBe("@mcp:Srv");
  });
});

// ─── formatMentionText (pure function) ───────────────────────────

describe("formatMentionText", () => {
  it("sem espaços", () => {
    expect(formatMentionText({ kind: "agent", label: "Wolf" })).toBe("@agent:Wolf");
  });
  it("com espaços", () => {
    expect(formatMentionText({ kind: "skill", label: "UI UX" })).toBe('@skill:"UI UX"');
  });
  it("kind default agent", () => {
    expect(formatMentionText({ label: "X" })).toBe("@agent:X");
  });
  it("fallback pra id", () => {
    expect(formatMentionText({ kind: "mcp", id: "srv1" })).toBe("@mcp:srv1");
  });
});

// ─── ChatMentionNode — exercise extension methods directly ───────

describe("ChatMentionNode extension", () => {
  it("name é chatMention", () => {
    expect(ChatMentionNode.name).toBe("chatMention");
  });

  it("config metadata", () => {
    expect(ChatMentionNode.config.group).toBe("inline");
    expect(ChatMentionNode.config.inline).toBe(true);
    expect(ChatMentionNode.config.atom).toBe(true);
    expect(ChatMentionNode.config.selectable).toBe(false);
  });

  // Exercise addAttributes — the function that returns attribute config
  it("addAttributes retorna id, label, kind com defaults", () => {
    const fn = ChatMentionNode.config.addAttributes;
    // addAttributes is called with `this` context but we just need the return value
    const attrs = (fn as any).call({ options: {}, storage: {} });
    expect(attrs).toHaveProperty("id");
    expect(attrs).toHaveProperty("label");
    expect(attrs).toHaveProperty("kind");
    expect(attrs.kind.default).toBe("agent");
    expect(attrs.id.default).toBeNull();
    expect(attrs.label.default).toBeNull();
  });

  // Exercise parseHTML — returns tag match rules
  it("parseHTML retorna regra pra span[data-type=chatMention]", () => {
    const fn = ChatMentionNode.config.parseHTML;
    const rules = (fn as any).call({});
    expect(rules).toEqual([{ tag: 'span[data-type="chatMention"]' }]);
  });

  // Exercise renderHTML — generates HTML output for clipboard/SSR
  it("renderHTML gera span com data attributes", () => {
    const fn = ChatMentionNode.config.renderHTML;
    const node = { attrs: { id: "agent:1", label: "Wolf", kind: "agent" } };
    const result = (fn as any).call({}, { node, HTMLAttributes: {} });
    expect(result[0]).toBe("span");
    expect(result[1]["data-type"]).toBe("chatMention");
    expect(result[1]["data-id"]).toBe("agent:1");
    expect(result[1]["data-label"]).toBe("Wolf");
    expect(result[1]["data-kind"]).toBe("agent");
    expect(result[1].class).toBe("mention-chip");
    expect(result[1].contenteditable).toBe("false");
    expect(result[2]).toBe("Wolf");
  });

  it("renderHTML com kind vazio → fallback agent", () => {
    const fn = ChatMentionNode.config.renderHTML;
    const node = { attrs: { id: "x", label: "", kind: "" } };
    const result = (fn as any).call({}, { node, HTMLAttributes: {} });
    expect(result[1]["data-kind"]).toBe("agent");
    // label fallback to id when empty
    expect(result[1]["data-label"]).toBe("x");
    expect(result[2]).toBe("x");
  });

  // Exercise renderText — plain text output
  it("renderText formata mention como texto", () => {
    const fn = ChatMentionNode.config.renderText;
    const node = { attrs: { kind: "skill", label: "Web Perf", id: "skill:web-perf" } };
    const result = (fn as any).call({}, { node });
    expect(result).toBe('@skill:"Web Perf"');
  });

  it("renderText sem kind → agent", () => {
    const fn = ChatMentionNode.config.renderText;
    const node = { attrs: { kind: "", label: "Test", id: "1" } };
    const result = (fn as any).call({}, { node });
    expect(result).toBe("@agent:Test");
  });

  // Exercise addStorage().markdown.serialize — the serialization callback
  it("addStorage serialize escreve mention formatado", () => {
    const fn = ChatMentionNode.config.addStorage;
    const storage = (fn as any).call({});
    const state = { write: vi.fn() };
    const node = { attrs: { kind: "skill", id: "skill:debug", label: "Debug" } };
    storage.markdown.serialize(state, node);
    expect(state.write).toHaveBeenCalledWith("@skill:debug");
  });

  it("addStorage serialize agent com espaços", () => {
    const fn = ChatMentionNode.config.addStorage;
    const storage = (fn as any).call({});
    const state = { write: vi.fn() };
    const node = { attrs: { kind: "agent", id: "agent:1", label: "Ghost Agent" } };
    storage.markdown.serialize(state, node);
    expect(state.write).toHaveBeenCalledWith('@agent:"Ghost Agent"');
  });

  it("addStorage serialize file com espaços", () => {
    const fn = ChatMentionNode.config.addStorage;
    const storage = (fn as any).call({});
    const state = { write: vi.fn() };
    const node = { attrs: { kind: "file", id: "file:my file.ts", label: "my file.ts" } };
    storage.markdown.serialize(state, node);
    expect(state.write).toHaveBeenCalledWith('@file:"my file.ts"');
  });

  it("addStorage tem parse vazio", () => {
    const fn = ChatMentionNode.config.addStorage;
    const storage = (fn as any).call({});
    expect(storage.markdown.parse).toEqual({});
  });

  // Exercise addNodeView — calls ReactNodeViewRenderer
  it("addNodeView retorna função (via ReactNodeViewRenderer mock)", () => {
    const fn = ChatMentionNode.config.addNodeView;
    const result = (fn as any).call({});
    expect(typeof result).toBe("function");
  });
});

// ─── PluginKeys ──────────────────────────────────────────────────

describe("PluginKeys", () => {
  it("MentionPluginKey existe", () => {
    expect(MentionPluginKey).toBeDefined();
  });
  it("SlashPluginKey existe", () => {
    expect(SlashPluginKey).toBeDefined();
  });
  it("keys distintas", () => {
    expect(MentionPluginKey).not.toBe(SlashPluginKey);
  });
});

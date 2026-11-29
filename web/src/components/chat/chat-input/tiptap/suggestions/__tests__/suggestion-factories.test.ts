
/**
 * Tests for suggestion factory functions:
 * - createSuggestionRenderer — creates renderer config + handle
 * - createSlashSuggestion — "/" slash commands config
 * - createMentionSuggestion — "@" mention config
 *
 * These are pure factory functions (NOT React components).
 * They return config objects consumed by Tiptap's Suggestion plugin.
 *
 * @vitest-environment happy-dom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ─── Mocks ──────────────────────────────────────────────────────────

// Mock SuggestionList — factories import it but we don't need the real component
vi.mock("../SuggestionList", () => ({
  SuggestionList: vi.fn(),
}));

// Mock react-dom/client — createRoot is called inside the renderer
const mockUnmount = vi.fn();
const mockRender = vi.fn();
const mockCreateRoot = vi.fn(() => ({
  render: mockRender,
  unmount: mockUnmount,
}));
vi.mock("react-dom/client", () => ({
  createRoot: (...args: unknown[]) => (mockCreateRoot as (...a: unknown[]) => unknown)(...args),
}));

import { createSuggestionRenderer } from "../suggestion-renderer";
import { createSlashSuggestion } from "../slash-suggestion";
import { createMentionSuggestion } from "../mention-suggestion";

// ─── Helpers ────────────────────────────────────────────────────────

function mockEditorChain() {
  const chain: any = {};
  chain.focus = vi.fn().mockReturnValue(chain);
  chain.deleteRange = vi.fn().mockReturnValue(chain);
  chain.insertContent = vi.fn().mockReturnValue(chain);
  chain.insertContentAt = vi.fn().mockReturnValue(chain);
  chain.run = vi.fn();
  return { chain: () => chain, _chain: chain };
}

function makeSuggestionProps(overrides: Record<string, any> = {}) {
  return {
    editor: {
      view: { dom: document.createElement("div") },
      ...overrides.editor,
      chain: overrides.editor?.chain ?? (() => mockEditorChain().chain()),
    },
    query: overrides.query ?? "",
    items: overrides.items ?? [],
    command: overrides.command ?? vi.fn(),
    clientRect: overrides.clientRect ?? (() => null),
    range: overrides.range ?? { from: 0, to: 1 },
    ...overrides,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  mockCreateRoot.mockClear();
  mockRender.mockClear();
  mockUnmount.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

// ─── createSuggestionRenderer ───────────────────────────────────────

describe("createSuggestionRenderer", () => {
  it("handle.isOpen() returns false initially", () => {
    const getItems = vi.fn(() => []);
    const { handle } = createSuggestionRenderer(getItems);

    expect(handle.isOpen()).toBe(false);
  });

  it("handle.refresh() is a no-op when closed", () => {
    const getItems = vi.fn(() => []);
    const { handle } = createSuggestionRenderer(getItems);

    // Should not throw and should not call getItems
    handle.refresh();
    expect(getItems).not.toHaveBeenCalled();
  });

  it("render() returns an object with lifecycle callbacks", () => {
    const getItems = vi.fn(() => []);
    const { render } = createSuggestionRenderer(getItems);

    const lifecycle = render!();
    expect(lifecycle).toHaveProperty("onStart");
    expect(lifecycle).toHaveProperty("onUpdate");
    expect(lifecycle).toHaveProperty("onKeyDown");
    expect(lifecycle).toHaveProperty("onExit");
    expect(typeof lifecycle.onStart).toBe("function");
    expect(typeof lifecycle.onUpdate).toBe("function");
    expect(typeof lifecycle.onKeyDown).toBe("function");
    expect(typeof lifecycle.onExit).toBe("function");
  });

  it("handle.isOpen() returns true after onStart", () => {
    const getItems = vi.fn(() => []);
    const { render, handle } = createSuggestionRenderer(getItems);

    const lifecycle = render!();
    lifecycle.onStart!(makeSuggestionProps() as any);

    expect(handle.isOpen()).toBe(true);
  });

  it("handle.isOpen() returns false after onExit", () => {
    const getItems = vi.fn(() => []);
    const { render, handle } = createSuggestionRenderer(getItems);

    const lifecycle = render!();
    lifecycle.onStart!(makeSuggestionProps() as any);
    expect(handle.isOpen()).toBe(true);

    lifecycle.onExit!(null as any);
    vi.advanceTimersByTime(150); // wait for EXIT_DURATION (100ms)
    expect(handle.isOpen()).toBe(false);
  });

  it("handle.refresh() calls getItems and re-renders when open", () => {
    const getItems = vi.fn(() => [{ id: "x", label: "X", kind: "skill" as const, section: "skills" as const }]);
    const { render, handle } = createSuggestionRenderer(getItems);

    const lifecycle = render!();
    lifecycle.onStart!(makeSuggestionProps({ query: "test" }) as any);

    getItems.mockClear();
    handle.refresh();

    expect(getItems).toHaveBeenCalledWith("test");
    // render called once on onStart, once on refresh
    expect(mockRender).toHaveBeenCalledTimes(2);
  });

  it("onKeyDown with Escape cleans up and returns true", () => {
    const getItems = vi.fn(() => []);
    const { render, handle } = createSuggestionRenderer(getItems);

    const lifecycle = render!();
    lifecycle.onStart!(makeSuggestionProps() as any);
    expect(handle.isOpen()).toBe(true);

    const result = lifecycle.onKeyDown!({
      event: new KeyboardEvent("keydown", { key: "Escape" }),
    } as any);

    expect(result).toBe(true);
    vi.advanceTimersByTime(150); // wait for EXIT_DURATION (100ms)
    expect(handle.isOpen()).toBe(false);
  });

  it("onKeyDown with non-Escape returns false when no listRef", () => {
    const getItems = vi.fn(() => []);
    const { render } = createSuggestionRenderer(getItems);

    const lifecycle = render!();
    lifecycle.onStart!(makeSuggestionProps() as any);

    const result = lifecycle.onKeyDown!({
      event: new KeyboardEvent("keydown", { key: "ArrowDown" }),
    } as any);

    // listRef is null (SuggestionList ref callback not fired in test), so falls back to false
    expect(result).toBe(false);
  });

  it("onUpdate re-renders with new props", () => {
    const getItems = vi.fn(() => []);
    const { render } = createSuggestionRenderer(getItems);

    const lifecycle = render!();
    lifecycle.onStart!(makeSuggestionProps({ query: "" }) as any);
    mockRender.mockClear();

    lifecycle.onUpdate!(makeSuggestionProps({ query: "abc" }) as any);
    expect(mockRender).toHaveBeenCalledTimes(1);
  });
});

// ─── createSlashSuggestion ──────────────────────────────────────────

describe("createSlashSuggestion", () => {
  it("items() delegates to filterItems", () => {
    const filterItems = vi.fn(() => [
      { id: "s1", label: "Skill 1", kind: "skill" as const, section: "skills" as const },
    ]);
    const suggestion = createSlashSuggestion(filterItems);

    const result = suggestion.items!({ query: "ski", editor: {} as any });
    expect(filterItems).toHaveBeenCalledWith("ski");
    expect(result).toHaveLength(1);
    expect((result as any[])[0].id).toBe("s1");
  });

  it("command: quick-prompt inserts promptText", () => {
    const filterItems = vi.fn(() => []);
    const suggestion = createSlashSuggestion(filterItems);
    const { chain, _chain } = mockEditorChain();

    suggestion.command!({
      editor: { chain } as any,
      range: { from: 0, to: 5 },
      props: {
        id: "qp1",
        label: "My Prompt",
        kind: "quick-prompt",
        promptText: "Hello world",
        section: "quick-prompts",
      } as any,
    });

    expect(_chain.focus).toHaveBeenCalled();
    expect(_chain.deleteRange).toHaveBeenCalledWith({ from: 0, to: 5 });
    expect(_chain.insertContent).toHaveBeenCalledWith("Hello world");
    expect(_chain.run).toHaveBeenCalled();
    // Should NOT call insertContentAt (that's for mentions)
    expect(_chain.insertContentAt).not.toHaveBeenCalled();
  });

  it("command: hint calls onHintSelect and deletes range", () => {
    const filterItems = vi.fn(() => []);
    const onHintSelect = vi.fn();
    const suggestion = createSlashSuggestion(filterItems, onHintSelect);
    const { chain, _chain } = mockEditorChain();

    suggestion.command!({
      editor: { chain } as any,
      range: { from: 0, to: 3 },
      props: {
        id: "no-directory",
        label: "Set dir",
        kind: "hint",
        section: "files",
      } as any,
    });

    expect(_chain.focus).toHaveBeenCalled();
    expect(_chain.deleteRange).toHaveBeenCalledWith({ from: 0, to: 3 });
    expect(_chain.run).toHaveBeenCalled();
    expect(onHintSelect).toHaveBeenCalledWith("no-directory");
    expect(_chain.insertContent).not.toHaveBeenCalled();
    expect(_chain.insertContentAt).not.toHaveBeenCalled();
  });

  it("command: mention inserts chatMention node", () => {
    const filterItems = vi.fn(() => []);
    const suggestion = createSlashSuggestion(filterItems);
    const { chain, _chain } = mockEditorChain();

    suggestion.command!({
      editor: { chain } as any,
      range: { from: 0, to: 7 },
      props: {
        id: "sk1",
        label: "My Skill",
        kind: "skill",
        section: "skills",
      } as any,
    });

    expect(_chain.focus).toHaveBeenCalled();
    expect(_chain.insertContentAt).toHaveBeenCalledWith(
      { from: 0, to: 7 },
      [
        {
          type: "chatMention",
          attrs: { id: "sk1", label: "My Skill", kind: "skill" },
        },
        { type: "text", text: " " },
      ],
    );
    expect(_chain.run).toHaveBeenCalled();
    // Should NOT call deleteRange or insertContent (those are for quick-prompt/hint)
    expect(_chain.deleteRange).not.toHaveBeenCalled();
    expect(_chain.insertContent).not.toHaveBeenCalled();
  });

  it("has rendererHandle", () => {
    const filterItems = vi.fn(() => []);
    const suggestion = createSlashSuggestion(filterItems);

    expect(suggestion.rendererHandle).toBeDefined();
    expect(typeof suggestion.rendererHandle.isOpen).toBe("function");
    expect(typeof suggestion.rendererHandle.refresh).toBe("function");
  });

  it("has render function", () => {
    const filterItems = vi.fn(() => []);
    const suggestion = createSlashSuggestion(filterItems);

    expect(typeof suggestion.render).toBe("function");
  });

  it("command: hint without onHintSelect still works (no-op)", () => {
    const filterItems = vi.fn(() => []);
    // No onHintSelect provided
    const suggestion = createSlashSuggestion(filterItems);
    const { chain, _chain } = mockEditorChain();

    // Should not throw
    suggestion.command!({
      editor: { chain } as any,
      range: { from: 0, to: 3 },
      props: {
        id: "no-directory",
        label: "Set dir",
        kind: "hint",
        section: "files",
      } as any,
    });

    expect(_chain.focus).toHaveBeenCalled();
    expect(_chain.deleteRange).toHaveBeenCalledWith({ from: 0, to: 3 });
    expect(_chain.run).toHaveBeenCalled();
  });

  it("command: quick-prompt without promptText falls through to mention", () => {
    const filterItems = vi.fn(() => []);
    const suggestion = createSlashSuggestion(filterItems);
    const { chain, _chain } = mockEditorChain();

    suggestion.command!({
      editor: { chain } as any,
      range: { from: 0, to: 5 },
      props: {
        id: "qp-broken",
        label: "Bad Prompt",
        kind: "quick-prompt",
        // No promptText — condition `item.kind === "quick-prompt" && item.promptText` is false
        section: "quick-prompts",
      } as any,
    });

    // Falls through to the chatMention path
    expect(_chain.insertContentAt).toHaveBeenCalledWith(
      { from: 0, to: 5 },
      [
        {
          type: "chatMention",
          attrs: { id: "qp-broken", label: "Bad Prompt", kind: "quick-prompt" },
        },
        { type: "text", text: " " },
      ],
    );
    expect(_chain.run).toHaveBeenCalled();
  });

  it("items returns empty array when filterItems returns empty", () => {
    const filterItems = vi.fn(() => []);
    const suggestion = createSlashSuggestion(filterItems);

    const result = suggestion.items!({ query: "nonexistent", editor: {} as any });
    expect(result).toEqual([]);
    expect(filterItems).toHaveBeenCalledWith("nonexistent");
  });
});

// ─── createMentionSuggestion ────────────────────────────────────────

describe("createMentionSuggestion", () => {
  it("items() delegates to filterItems", () => {
    const filterItems = vi.fn(() => [
      { id: "ag1", label: "Agent One", kind: "agent" as const, section: "agents" as const },
    ]);
    const suggestion = createMentionSuggestion(filterItems);

    const result = suggestion.items!({ query: "one", editor: {} as any });
    expect(filterItems).toHaveBeenCalledWith("one");
    expect(result).toHaveLength(1);
    expect((result as any[])[0].id).toBe("ag1");
  });

  it("command inserts chatMention node", () => {
    const filterItems = vi.fn(() => []);
    const suggestion = createMentionSuggestion(filterItems);
    const { chain, _chain } = mockEditorChain();

    suggestion.command!({
      editor: { chain } as any,
      range: { from: 5, to: 12 },
      props: {
        id: "ag1",
        label: "Agent X",
        kind: "agent",
        section: "agents",
      } as any,
    });

    expect(_chain.focus).toHaveBeenCalled();
    expect(_chain.insertContentAt).toHaveBeenCalledWith(
      { from: 5, to: 12 },
      [
        {
          type: "chatMention",
          attrs: { id: "ag1", label: "Agent X", kind: "agent" },
        },
        { type: "text", text: " " },
      ],
    );
    expect(_chain.run).toHaveBeenCalled();
  });

  it("has rendererHandle", () => {
    const filterItems = vi.fn(() => []);
    const suggestion = createMentionSuggestion(filterItems);

    expect(suggestion.rendererHandle).toBeDefined();
    expect(typeof suggestion.rendererHandle.isOpen).toBe("function");
    expect(typeof suggestion.rendererHandle.refresh).toBe("function");
  });

  it("has render function", () => {
    const filterItems = vi.fn(() => []);
    const suggestion = createMentionSuggestion(filterItems);

    expect(typeof suggestion.render).toBe("function");
  });

  it("items returns empty array when filterItems returns empty", () => {
    const filterItems = vi.fn(() => []);
    const suggestion = createMentionSuggestion(filterItems);

    const result = suggestion.items!({ query: "xyz", editor: {} as any });
    expect(result).toEqual([]);
    expect(filterItems).toHaveBeenCalledWith("xyz");
  });

  it("command inserts tool mention correctly", () => {
    const filterItems = vi.fn(() => []);
    const suggestion = createMentionSuggestion(filterItems);
    const { chain, _chain } = mockEditorChain();

    suggestion.command!({
      editor: { chain } as any,
      range: { from: 0, to: 8 },
      props: {
        id: "tool-abc",
        label: "My Tool",
        kind: "tool",
        section: "tools",
      } as any,
    });

    expect(_chain.insertContentAt).toHaveBeenCalledWith(
      { from: 0, to: 8 },
      [
        {
          type: "chatMention",
          attrs: { id: "tool-abc", label: "My Tool", kind: "tool" },
        },
        { type: "text", text: " " },
      ],
    );
    expect(_chain.run).toHaveBeenCalled();
  });

  it("items passes empty query to filterItems", () => {
    const filterItems = vi.fn(() => [
      { id: "ag1", label: "A", kind: "agent" as const, section: "agents" as const },
      { id: "ag2", label: "B", kind: "agent" as const, section: "agents" as const },
    ]);
    const suggestion = createMentionSuggestion(filterItems);

    const result = suggestion.items!({ query: "", editor: {} as any });
    expect(filterItems).toHaveBeenCalledWith("");
    expect(result).toHaveLength(2);
  });
});

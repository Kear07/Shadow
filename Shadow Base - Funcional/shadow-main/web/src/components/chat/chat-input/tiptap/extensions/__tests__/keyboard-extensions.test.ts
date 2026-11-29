/**
 * Tests for SubmitShortcut and CodeBlockExit Tiptap extensions.
 *
 * These are keyboard-shortcut extensions — we test:
 * - Extension metadata (name, priority)
 * - Keyboard shortcut registration (which keys are bound)
 * - Internal helper logic (isSuggestionActive, getCodeFencePending)
 *   tested indirectly through the Enter handler with mocked editors
 * - CodeBlockExit closing fence detection
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { SubmitShortcut } from "../submit-shortcut";
import { CodeBlockExit } from "../code-block-exit";

// ─── Mock mention-node PluginKeys ──────────────────────────────────────────

const mockMentionGetState = vi.fn().mockReturnValue(null);
const mockSlashGetState = vi.fn().mockReturnValue(null);

vi.mock("../mention-node", () => ({
  MentionPluginKey: { getState: (...args: any[]) => mockMentionGetState(...args) },
  SlashPluginKey: { getState: (...args: any[]) => mockSlashGetState(...args) },
  ChatMentionNode: {},
  ChatSlashNode: {},
}));

// ─── Helpers ───────────────────────────────────────────────────────────────

/**
 * Creates a configured extension instance and extracts its keyboard shortcuts.
 * Tiptap extensions are factories — we need to configure + instantiate to
 * access addKeyboardShortcuts().
 */
function getShortcuts(
  extension: any,
  options: Record<string, any> = {},
  editorOverride?: any,
) {
  const configured = extension.configure(options);

  // Tiptap stores the config; we need to call addKeyboardShortcuts
  // with the right `this` context.
  const addKeyboardShortcuts =
    configured.config?.addKeyboardShortcuts ??
    configured.options?.addKeyboardShortcuts;

  if (!addKeyboardShortcuts) {
    throw new Error("Extension has no addKeyboardShortcuts");
  }

  const defaultEditor = {
    state: { selection: { $from: { parent: { textBetween: () => "" } } } },
    isActive: () => false,
  };

  const context = {
    editor: editorOverride ?? defaultEditor,
    options: { ...configured.options, ...options },
  };

  return addKeyboardShortcuts.call(context);
}

/**
 * Builds a mock editor that simulates ProseMirror state for code fence detection.
 * `textBeforeCursor` is what $from.parent.textBetween(0, parentOffset) returns.
 */
function mockEditorForCodeFence(
  textBeforeCursor: string,
  opts: { isInCodeBlock?: boolean; isActive?: (name: string) => boolean } = {},
) {
  return {
    state: {
      selection: {
        $from: {
          parent: {
            textBetween: (_start: number, _end: number, _blockSep: any, _leafText: any) =>
              textBeforeCursor,
          },
          parentOffset: textBeforeCursor.length,
          start: () => 0,
          pos: textBeforeCursor.length,
          end: () => textBeforeCursor.length,
        },
      },
      doc: {
        textBetween: () => "",
      },
    },
    isActive: opts.isActive ?? ((name: string) => name === "codeBlock" && !!opts.isInCodeBlock),
    chain: () => {
      const chained: any = {};
      chained.command = () => chained;
      chained.setCodeBlock = () => chained;
      chained.exitCode = () => chained;
      chained.run = () => true;
      return chained;
    },
    commands: {
      createParagraphNear: vi.fn(),
      setCodeBlock: vi.fn(),
    },
  };
}

/**
 * Builds a mock editor for CodeBlockExit tests.
 * `fullLineText` is the entire line content in the code block.
 */
function mockEditorForCodeBlockExit(fullLineText: string, isInCodeBlock = true) {
  const lineStart = 0;
  const cursorPos = fullLineText.length;

  return {
    state: {
      selection: {
        $from: {
          start: () => lineStart,
          pos: cursorPos,
          end: () => cursorPos,
          parent: { textContent: fullLineText },
        },
      },
      doc: {
        textBetween: (from: number, to: number) => {
          // textBefore: lineStart → $from.pos
          if (from === lineStart && to === cursorPos) return fullLineText;
          // textAfter: $from.pos → $from.end()
          return "";
        },
      },
    },
    isActive: (name: string) => name === "codeBlock" && isInCodeBlock,
    chain: () => {
      const chained: any = {};
      chained.command = (fn: any) => { fn?.({ tr: { delete: vi.fn() } }); return chained; };
      chained.exitCode = () => chained;
      chained.run = () => true;
      return chained;
    },
    commands: {
      insertContent: vi.fn(),
      toggleCodeBlock: vi.fn(),
    },
  };
}

// ─── Tests ─────────────────────────────────────────────────────────────────

describe("SubmitShortcut", () => {
  beforeEach(() => {
    mockMentionGetState.mockReturnValue(null);
    mockSlashGetState.mockReturnValue(null);
  });

  describe("extension metadata", () => {
    it("has name 'submitShortcut'", () => {
      expect(SubmitShortcut.name).toBe("submitShortcut");
    });

    it("has priority 1000", () => {
      const configured = SubmitShortcut.configure({
        onSubmit: () => {},
      });
      expect((configured.config as any).priority).toBe(1000);
    });
  });

  describe("keyboard shortcut registration", () => {
    it("always registers Enter", () => {
      const shortcuts = getShortcuts(SubmitShortcut, { onSubmit: vi.fn() });
      expect(shortcuts).toHaveProperty("Enter");
    });

    it("registers Escape when onEscape is provided", () => {
      const shortcuts = getShortcuts(SubmitShortcut, {
        onSubmit: vi.fn(),
        onEscape: vi.fn(),
      });
      expect(shortcuts).toHaveProperty("Escape");
    });

    it("does NOT register Escape when onEscape is omitted", () => {
      const shortcuts = getShortcuts(SubmitShortcut, { onSubmit: vi.fn() });
      expect(shortcuts).not.toHaveProperty("Escape");
    });

    it("registers ArrowUp/ArrowDown when history callbacks are provided", () => {
      const shortcuts = getShortcuts(SubmitShortcut, {
        onSubmit: vi.fn(),
        onHistoryUp: vi.fn().mockReturnValue(true),
        onHistoryDown: vi.fn().mockReturnValue(true),
      });
      expect(shortcuts).toHaveProperty("ArrowUp");
      expect(shortcuts).toHaveProperty("ArrowDown");
    });

    it("does NOT register ArrowUp/ArrowDown when history callbacks are omitted", () => {
      const shortcuts = getShortcuts(SubmitShortcut, { onSubmit: vi.fn() });
      expect(shortcuts).not.toHaveProperty("ArrowUp");
      expect(shortcuts).not.toHaveProperty("ArrowDown");
    });

    it("merges extraShortcuts into the result", () => {
      const shortcuts = getShortcuts(SubmitShortcut, {
        onSubmit: vi.fn(),
        extraShortcuts: { "Mod-k": () => true },
      });
      expect(shortcuts).toHaveProperty("Mod-k");
    });
  });

  describe("isSuggestionActive — defers to popup when active", () => {
    it("Enter defers (returns false) when mention popup is active", () => {
      mockMentionGetState.mockReturnValue({ active: true });
      const onSubmit = vi.fn();
      const editor = mockEditorForCodeFence("");
      const shortcuts = getShortcuts(SubmitShortcut, { onSubmit }, editor);

      const result = shortcuts.Enter();
      expect(result).toBe(false);
      expect(onSubmit).not.toHaveBeenCalled();
    });

    it("Enter defers (returns false) when slash popup is active", () => {
      mockSlashGetState.mockReturnValue({ active: true });
      const onSubmit = vi.fn();
      const editor = mockEditorForCodeFence("");
      const shortcuts = getShortcuts(SubmitShortcut, { onSubmit }, editor);

      const result = shortcuts.Enter();
      expect(result).toBe(false);
      expect(onSubmit).not.toHaveBeenCalled();
    });

    it("Enter does NOT defer when no popup is active", () => {
      const onSubmit = vi.fn();
      const editor = mockEditorForCodeFence("");
      const shortcuts = getShortcuts(SubmitShortcut, { onSubmit }, editor);

      shortcuts.Enter();
      expect(onSubmit).toHaveBeenCalledOnce();
    });

    it("Escape defers when suggestion is active", () => {
      mockMentionGetState.mockReturnValue({ active: true });
      const onEscape = vi.fn();
      const editor = mockEditorForCodeFence("");
      const shortcuts = getShortcuts(SubmitShortcut, { onSubmit: vi.fn(), onEscape }, editor);

      const result = shortcuts.Escape();
      expect(result).toBe(false);
      expect(onEscape).not.toHaveBeenCalled();
    });

    it("ArrowUp defers when suggestion is active", () => {
      mockSlashGetState.mockReturnValue({ active: true });
      const onHistoryUp = vi.fn().mockReturnValue(true);
      const editor = mockEditorForCodeFence("");
      const shortcuts = getShortcuts(
        SubmitShortcut,
        { onSubmit: vi.fn(), onHistoryUp },
        editor,
      );

      const result = shortcuts.ArrowUp();
      expect(result).toBe(false);
      expect(onHistoryUp).not.toHaveBeenCalled();
    });

    it("ArrowDown defers when suggestion is active", () => {
      mockMentionGetState.mockReturnValue({ active: true });
      const onHistoryDown = vi.fn().mockReturnValue(false);
      const editor = mockEditorForCodeFence("");
      const shortcuts = getShortcuts(
        SubmitShortcut,
        { onSubmit: vi.fn(), onHistoryDown },
        editor,
      );

      const result = shortcuts.ArrowDown();
      expect(result).toBe(false);
      expect(onHistoryDown).not.toHaveBeenCalled();
    });

    it("handles PluginKey.getState throwing (graceful fallback)", () => {
      mockMentionGetState.mockImplementation(() => {
        throw new Error("PluginKey not registered");
      });
      mockSlashGetState.mockImplementation(() => {
        throw new Error("PluginKey not registered");
      });

      const onSubmit = vi.fn();
      const editor = mockEditorForCodeFence("");
      const shortcuts = getShortcuts(SubmitShortcut, { onSubmit }, editor);

      // Should NOT defer — treat as no popup active
      shortcuts.Enter();
      expect(onSubmit).toHaveBeenCalledOnce();
    });
  });

  describe("getCodeFencePending — code fence detection via Enter handler", () => {
    it("detects ``` as a code fence and does NOT call onSubmit", () => {
      const onSubmit = vi.fn();
      const editor = mockEditorForCodeFence("```");
      const shortcuts = getShortcuts(SubmitShortcut, { onSubmit }, editor);

      const result = shortcuts.Enter();
      expect(result).toBe(true);
      expect(onSubmit).not.toHaveBeenCalled();
    });

    it("detects ~~~ as a code fence", () => {
      const onSubmit = vi.fn();
      const editor = mockEditorForCodeFence("~~~");
      const shortcuts = getShortcuts(SubmitShortcut, { onSubmit }, editor);

      const result = shortcuts.Enter();
      expect(result).toBe(true);
      expect(onSubmit).not.toHaveBeenCalled();
    });

    it("detects ```typescript with a language hint", () => {
      const onSubmit = vi.fn();
      const editor = mockEditorForCodeFence("```typescript");
      const shortcuts = getShortcuts(SubmitShortcut, { onSubmit }, editor);

      const result = shortcuts.Enter();
      expect(result).toBe(true);
      expect(onSubmit).not.toHaveBeenCalled();
    });

    it("detects ``` after a hardBreak (newline in textBefore)", () => {
      const onSubmit = vi.fn();
      const editor = mockEditorForCodeFence("some text\n```");
      const shortcuts = getShortcuts(SubmitShortcut, { onSubmit }, editor);

      const result = shortcuts.Enter();
      expect(result).toBe(true);
      expect(onSubmit).not.toHaveBeenCalled();
    });

    it("does NOT treat `` (two backticks) as a code fence — calls onSubmit", () => {
      const onSubmit = vi.fn();
      const editor = mockEditorForCodeFence("``");
      const shortcuts = getShortcuts(SubmitShortcut, { onSubmit }, editor);

      shortcuts.Enter();
      expect(onSubmit).toHaveBeenCalledOnce();
    });

    it("does NOT treat ```` (four backticks) as a code fence — calls onSubmit", () => {
      const onSubmit = vi.fn();
      const editor = mockEditorForCodeFence("````");
      const shortcuts = getShortcuts(SubmitShortcut, { onSubmit }, editor);

      shortcuts.Enter();
      expect(onSubmit).toHaveBeenCalledOnce();
    });

    it("does NOT treat ```UPPER as a code fence (uppercase lang)", () => {
      const onSubmit = vi.fn();
      const editor = mockEditorForCodeFence("```PYTHON");
      const shortcuts = getShortcuts(SubmitShortcut, { onSubmit }, editor);

      shortcuts.Enter();
      expect(onSubmit).toHaveBeenCalledOnce();
    });

    it("does NOT match fence with trailing text like ```js hello", () => {
      const onSubmit = vi.fn();
      const editor = mockEditorForCodeFence("```js hello");
      const shortcuts = getShortcuts(SubmitShortcut, { onSubmit }, editor);

      shortcuts.Enter();
      expect(onSubmit).toHaveBeenCalledOnce();
    });

    it("calls onSubmit for normal text", () => {
      const onSubmit = vi.fn();
      const editor = mockEditorForCodeFence("hello world");
      const shortcuts = getShortcuts(SubmitShortcut, { onSubmit }, editor);

      shortcuts.Enter();
      expect(onSubmit).toHaveBeenCalledOnce();
    });

    it("defers Enter when inside a codeBlock (isActive('codeBlock') is true)", () => {
      const onSubmit = vi.fn();
      const editor = mockEditorForCodeFence("some code", { isInCodeBlock: true });
      const shortcuts = getShortcuts(SubmitShortcut, { onSubmit }, editor);

      const result = shortcuts.Enter();
      expect(result).toBe(false);
      expect(onSubmit).not.toHaveBeenCalled();
    });
  });

  describe("onSubmit / onHistoryUp / onHistoryDown passthrough", () => {
    it("Enter calls onSubmit and returns true for plain text", () => {
      const onSubmit = vi.fn();
      const editor = mockEditorForCodeFence("");
      const shortcuts = getShortcuts(SubmitShortcut, { onSubmit }, editor);

      const result = shortcuts.Enter();
      expect(result).toBe(true);
      expect(onSubmit).toHaveBeenCalledOnce();
    });

    it("ArrowUp returns whatever onHistoryUp returns", () => {
      const onHistoryUp = vi.fn().mockReturnValue(false);
      const editor = mockEditorForCodeFence("");
      const shortcuts = getShortcuts(
        SubmitShortcut,
        { onSubmit: vi.fn(), onHistoryUp },
        editor,
      );

      expect(shortcuts.ArrowUp()).toBe(false);
      onHistoryUp.mockReturnValue(true);
      expect(shortcuts.ArrowUp()).toBe(true);
    });

    it("Escape calls onEscape and returns true", () => {
      const onEscape = vi.fn();
      const editor = mockEditorForCodeFence("");
      const shortcuts = getShortcuts(
        SubmitShortcut,
        { onSubmit: vi.fn(), onEscape },
        editor,
      );

      const result = shortcuts.Escape();
      expect(result).toBe(true);
      expect(onEscape).toHaveBeenCalledOnce();
    });
  });
});

describe("CodeBlockExit", () => {
  describe("extension metadata", () => {
    it("has name 'codeBlockExit'", () => {
      expect(CodeBlockExit.name).toBe("codeBlockExit");
    });

    it("has priority 1001 (higher than SubmitShortcut)", () => {
      const configured = CodeBlockExit.configure();
      expect((configured.config as any).priority).toBe(1001);
    });

    it("priority is strictly greater than SubmitShortcut priority", () => {
      const submit = SubmitShortcut.configure({ onSubmit: () => {} });
      const codeExit = CodeBlockExit.configure();
      expect((codeExit.config as any).priority).toBeGreaterThan(
        (submit.config as any).priority,
      );
    });
  });

  describe("keyboard shortcut registration", () => {
    it("registers Enter, Tab, Shift-Tab, and Backspace", () => {
      const shortcuts = getShortcuts(CodeBlockExit, {});
      const keys = Object.keys(shortcuts);
      expect(keys).toEqual(["Enter", "Tab", "Shift-Tab", "Backspace"]);
    });
  });

  describe("closing fence detection", () => {
    it("returns false when NOT inside a code block", () => {
      const editor = mockEditorForCodeBlockExit("```", false);
      const shortcuts = getShortcuts(CodeBlockExit, {}, editor);

      expect(shortcuts.Enter()).toBe(false);
    });

    it("detects ``` inside a code block and exits (returns true)", () => {
      const editor = mockEditorForCodeBlockExit("```", true);
      const shortcuts = getShortcuts(CodeBlockExit, {}, editor);

      expect(shortcuts.Enter()).toBe(true);
    });

    it("detects ~~~ inside a code block and exits (returns true)", () => {
      const editor = mockEditorForCodeBlockExit("~~~", true);
      const shortcuts = getShortcuts(CodeBlockExit, {}, editor);

      expect(shortcuts.Enter()).toBe(true);
    });

    it("detects ``` with trailing whitespace", () => {
      const editor = mockEditorForCodeBlockExit("```  ", true);
      const shortcuts = getShortcuts(CodeBlockExit, {}, editor);

      expect(shortcuts.Enter()).toBe(true);
    });

    it("does NOT match ```js (language after fence) — not a closing fence", () => {
      const editor = mockEditorForCodeBlockExit("```js", true);
      const shortcuts = getShortcuts(CodeBlockExit, {}, editor);

      expect(shortcuts.Enter()).toBe(false);
    });

    it("does NOT match regular code inside a code block", () => {
      const editor = mockEditorForCodeBlockExit("const x = 1;", true);
      const shortcuts = getShortcuts(CodeBlockExit, {}, editor);

      expect(shortcuts.Enter()).toBe(false);
    });

    it("does NOT match `` (two backticks) as a closing fence", () => {
      const editor = mockEditorForCodeBlockExit("``", true);
      const shortcuts = getShortcuts(CodeBlockExit, {}, editor);

      expect(shortcuts.Enter()).toBe(false);
    });

    it("does NOT match ```` (four backticks) as a closing fence", () => {
      const editor = mockEditorForCodeBlockExit("````", true);
      const shortcuts = getShortcuts(CodeBlockExit, {}, editor);

      expect(shortcuts.Enter()).toBe(false);
    });
  });

  describe("Tab indentation", () => {
    it("inserts 2 spaces inside code block", () => {
      const editor = mockEditorForCodeBlockExit("const x = 1;", true);
      const shortcuts = getShortcuts(CodeBlockExit, {}, editor);

      const result = shortcuts.Tab();
      expect(result).toBe(true);
      expect(editor.commands.insertContent).toHaveBeenCalledWith("  ");
    });

    it("returns false when NOT inside a code block", () => {
      const editor = mockEditorForCodeBlockExit("text", false);
      const shortcuts = getShortcuts(CodeBlockExit, {}, editor);

      expect(shortcuts.Tab()).toBe(false);
    });
  });

  describe("Shift-Tab dedent", () => {
    it("returns false when NOT inside a code block", () => {
      const editor = mockEditorForCodeBlockExit("text", false);
      const shortcuts = getShortcuts(CodeBlockExit, {}, editor);

      expect(shortcuts["Shift-Tab"]()).toBe(false);
    });

    it("returns true when inside a code block (handled)", () => {
      const editor = mockEditorForCodeBlockExit("  code", true);
      const shortcuts = getShortcuts(CodeBlockExit, {}, editor);

      expect(shortcuts["Shift-Tab"]()).toBe(true);
    });
  });

  describe("Backspace on empty code block", () => {
    it("converts empty code block to paragraph", () => {
      const editor = mockEditorForCodeBlockExit("", true);
      const shortcuts = getShortcuts(CodeBlockExit, {}, editor);

      const result = shortcuts.Backspace();
      expect(result).toBe(true);
      expect(editor.commands.toggleCodeBlock).toHaveBeenCalled();
    });

    it("returns false when code block has content", () => {
      const editor = mockEditorForCodeBlockExit("const x = 1;", true);
      const shortcuts = getShortcuts(CodeBlockExit, {}, editor);

      expect(shortcuts.Backspace()).toBe(false);
    });

    it("returns false when NOT inside a code block", () => {
      const editor = mockEditorForCodeBlockExit("", false);
      const shortcuts = getShortcuts(CodeBlockExit, {}, editor);

      expect(shortcuts.Backspace()).toBe(false);
    });
  });
});

describe("CODE_FENCE_RE (opening) vs CLOSING_FENCE_RE — behavioral differences", () => {
  it("opening fence allows language hint (```js), closing does not", () => {
    const onSubmit = vi.fn();

    // Opening fence: ```js → detected, no submit
    const editorOpen = mockEditorForCodeFence("```js");
    const openShortcuts = getShortcuts(SubmitShortcut, { onSubmit }, editorOpen);
    openShortcuts.Enter();
    expect(onSubmit).not.toHaveBeenCalled();

    // Closing fence: ```js inside codeBlock → NOT detected, fallthrough
    const editorClose = mockEditorForCodeBlockExit("```js", true);
    const closeShortcuts = getShortcuts(CodeBlockExit, {}, editorClose);
    expect(closeShortcuts.Enter()).toBe(false);
  });

  it("both detect plain ``` without language hint", () => {
    const onSubmit = vi.fn();

    const editorOpen = mockEditorForCodeFence("```");
    const openShortcuts = getShortcuts(SubmitShortcut, { onSubmit }, editorOpen);
    const openResult = openShortcuts.Enter();
    expect(openResult).toBe(true);
    expect(onSubmit).not.toHaveBeenCalled();

    const editorClose = mockEditorForCodeBlockExit("```", true);
    const closeShortcuts = getShortcuts(CodeBlockExit, {}, editorClose);
    expect(closeShortcuts.Enter()).toBe(true);
  });
});

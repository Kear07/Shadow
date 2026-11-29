// @vitest-environment happy-dom

/**
 * TiptapChatEditor — React behavior tests with fully mocked Tiptap runtime.
 *
 * Strategy: mock ALL Tiptap/ProseMirror dependencies so we can test:
 * - Rendering (EditorContent, className, maxHeight)
 * - Imperative handle (focus, clear, isEmpty, getMarkdown, setMarkdown)
 * - Prop effects (readOnly → setEditable, value sync → setContent)
 * - Callback wiring (onUpdate, onBlur)
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";
import { createRef } from "react";

// ─── Mock editor instance ─────────────────────────────────────────
const mockEditor = {
  commands: {
    focus: vi.fn(),
    setContent: vi.fn(),
    clearContent: vi.fn(),
  },
  isEmpty: false,
  setEditable: vi.fn(),
  on: vi.fn(),
  off: vi.fn(),
  destroy: vi.fn(),
  view: { dom: document.createElement("div") },
  storage: { markdown: { getMarkdown: vi.fn(() => "") } },
  state: { doc: { descendants: vi.fn() } },
};

// Capture the config passed to useEditor so we can invoke onUpdate/onBlur
let capturedEditorConfig: Record<string, any> = {};

vi.mock("@tiptap/react", () => ({
  useEditor: vi.fn((config: any) => {
    capturedEditorConfig = config;
    return mockEditor;
  }),
  EditorContent: ({ editor, className }: any) => (
    <div data-testid="editor-content" data-classname={className} />
  ),
}));

vi.mock("@tiptap/starter-kit", () => ({
  default: { configure: vi.fn(() => ({})) },
}));
vi.mock("@tiptap/extension-placeholder", () => ({
  default: { configure: vi.fn(() => ({})) },
}));
vi.mock("tiptap-markdown", () => ({
  Markdown: { configure: vi.fn(() => ({})) },
}));
vi.mock("../extensions/mention-node", () => ({
  ChatMentionNode: { configure: vi.fn(() => ({})) },
}));
vi.mock("../extensions/submit-shortcut", () => ({
  SubmitShortcut: { configure: vi.fn(() => ({})) },
}));
vi.mock("../extensions/code-block-exit", () => ({
  CodeBlockExit: {},
}));
vi.mock("../hooks/useMentionItems", () => ({
  useMentionItems: () => ({ filterItems: vi.fn(() => []), dataVersion: {} }),
}));
vi.mock("../hooks/useSlashItems", () => ({
  useSlashItems: () => ({ filterItems: vi.fn(() => []), dataVersion: {} }),
}));
vi.mock("../suggestions/mention-suggestion", () => ({
  createMentionSuggestion: vi.fn(() => ({
    rendererHandle: { refresh: vi.fn(), isOpen: () => false },
  })),
}));
vi.mock("../suggestions/slash-suggestion", () => ({
  createSlashSuggestion: vi.fn(() => ({
    rendererHandle: { refresh: vi.fn(), isOpen: () => false },
  })),
}));

const getEditorMarkdownMock = vi.fn(() => "mocked markdown");
vi.mock("../serialization/get-editor-markdown", () => ({
  getEditorMarkdown: (...args: unknown[]) => (getEditorMarkdownMock as (...a: unknown[]) => unknown)(...args),
}));

// ─── Import after mocks ──────────────────────────────────────────
import {
  TiptapChatEditor,
  type TiptapChatEditorHandle,
} from "../TiptapChatEditor";

// ─── Helpers ─────────────────────────────────────────────────────
function renderEditor(
  props: Partial<React.ComponentProps<typeof TiptapChatEditor>> = {},
) {
  const ref = createRef<TiptapChatEditorHandle>();
  const defaultProps = {
    value: "",
    onChange: vi.fn(),
    onSubmit: vi.fn(),
  };
  const result = render(
    <TiptapChatEditor ref={ref} {...defaultProps} {...props} />,
  );
  return { ref, result, ...defaultProps };
}

// ─── Tests ───────────────────────────────────────────────────────
describe("TiptapChatEditor", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEditor.isEmpty = false;
    getEditorMarkdownMock.mockReturnValue("mocked markdown");
  });

  afterEach(cleanup);

  // ── Rendering ────────────────────────────────────────────────

  it("renders EditorContent", () => {
    renderEditor();
    expect(screen.getByTestId("editor-content")).toBeInTheDocument();
  });

  it("applies maxHeight style (200px)", () => {
    const { result } = renderEditor();
    const wrapper = result.container.firstElementChild as HTMLElement;
    expect(wrapper.style.maxHeight).toBe("200px");
  });

  it("applies className prop to wrapper", () => {
    const { result } = renderEditor({ className: "custom-class" });
    const wrapper = result.container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain("custom-class");
  });

  it("always includes base classes on wrapper", () => {
    const { result } = renderEditor();
    const wrapper = result.container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain("w-full");
    expect(wrapper.className).toContain("overflow-y-auto");
  });

  // ── Imperative handle: focus ─────────────────────────────────

  it("focus() calls editor.commands.focus()", () => {
    const { ref } = renderEditor();
    act(() => ref.current!.focus());
    expect(mockEditor.commands.focus).toHaveBeenCalledOnce();
  });

  // ── Imperative handle: clear ─────────────────────────────────

  it("clear() calls editor.commands.clearContent()", () => {
    const { ref } = renderEditor();
    act(() => ref.current!.clear());
    expect(mockEditor.commands.clearContent).toHaveBeenCalledOnce();
  });

  // ── Imperative handle: isEmpty ───────────────────────────────

  it("isEmpty() returns editor.isEmpty when false", () => {
    mockEditor.isEmpty = false;
    const { ref } = renderEditor();
    expect(ref.current!.isEmpty()).toBe(false);
  });

  it("isEmpty() returns editor.isEmpty when true", () => {
    mockEditor.isEmpty = true;
    const { ref } = renderEditor();
    expect(ref.current!.isEmpty()).toBe(true);
  });

  // ── Imperative handle: getMarkdown ───────────────────────────

  it("getMarkdown() calls getEditorMarkdown with the editor", () => {
    getEditorMarkdownMock.mockReturnValue("hello world");
    const { ref } = renderEditor();
    const md = ref.current!.getMarkdown();
    expect(md).toBe("hello world");
    expect(getEditorMarkdownMock).toHaveBeenCalledWith(mockEditor);
  });

  // ── Imperative handle: setMarkdown ───────────────────────────

  it("setMarkdown() calls editor.commands.setContent with the markdown", () => {
    const { ref } = renderEditor();
    act(() => ref.current!.setMarkdown("# Title"));
    expect(mockEditor.commands.setContent).toHaveBeenCalledWith("# Title");
  });

  // ── readOnly prop ────────────────────────────────────────────

  it("syncs readOnly=true by calling setEditable(false)", () => {
    renderEditor({ readOnly: true });
    expect(mockEditor.setEditable).toHaveBeenCalledWith(false);
  });

  it("syncs readOnly=false by calling setEditable(true)", () => {
    renderEditor({ readOnly: false });
    expect(mockEditor.setEditable).toHaveBeenCalledWith(true);
  });

  // ── Value sync ───────────────────────────────────────────────

  it("sets editor content when value prop differs from editor markdown", () => {
    getEditorMarkdownMock.mockReturnValue("");
    renderEditor({ value: "new content" });
    expect(mockEditor.commands.setContent).toHaveBeenCalledWith("new content");
  });

  it("skips setContent when value matches editor markdown", () => {
    getEditorMarkdownMock.mockReturnValue("same");
    renderEditor({ value: "same" });
    expect(mockEditor.commands.setContent).not.toHaveBeenCalled();
  });

  // ── useEditor config ────────────────────────────────────────

  it("passes immediatelyRender: false to useEditor", () => {
    renderEditor();
    expect(capturedEditorConfig.immediatelyRender).toBe(false);
  });

  it("passes editable based on readOnly prop", () => {
    renderEditor({ readOnly: true });
    expect(capturedEditorConfig.editable).toBe(false);
  });

  // ── onUpdate callback ───────────────────────────────────────

  it("onUpdate calls onChange with editor markdown", () => {
    const onChange = vi.fn();
    getEditorMarkdownMock.mockReturnValue("updated text");
    renderEditor({ onChange });

    // Simulate Tiptap calling onUpdate
    act(() => {
      capturedEditorConfig.onUpdate({ editor: mockEditor });
    });

    expect(onChange).toHaveBeenCalledWith("updated text");
  });

  // ── onBlur callback ─────────────────────────────────────────

  it("onBlur from useEditor config calls onBlur prop", () => {
    const onBlur = vi.fn();
    renderEditor({ onBlur });

    act(() => {
      capturedEditorConfig.onBlur();
    });

    expect(onBlur).toHaveBeenCalledOnce();
  });

  // ── handlePaste — file paste ────────────────────────────────

  it("handlePaste calls onFilePaste when clipboard has files", () => {
    const onFilePaste = vi.fn();
    renderEditor({ onFilePaste });

    const files = [new File([""], "test.png", { type: "image/png" })];
    const event = { clipboardData: { files } };

    const result = capturedEditorConfig.editorProps.handlePaste(null, event);
    expect(result).toBe(true);
    expect(onFilePaste).toHaveBeenCalledWith(files);
  });

  it("handlePaste returns false when no files (lets tiptap handle text)", () => {
    renderEditor();

    const event = { clipboardData: { files: [] } };
    const result = capturedEditorConfig.editorProps.handlePaste(null, event);
    expect(result).toBe(false);
  });

  it("handlePaste returns false when clipboardData is null", () => {
    renderEditor();

    const event = { clipboardData: null };
    const result = capturedEditorConfig.editorProps.handlePaste(null, event);
    expect(result).toBe(false);
  });

  // ── handleKeyDown — Cmd+Shift+V (paste formatted) ──────────

  it("handleKeyDown intercepts Cmd+Shift+V", () => {
    renderEditor();

    const event = {
      metaKey: true,
      shiftKey: true,
      key: "v",
      ctrlKey: false,
      preventDefault: vi.fn(),
    };

    const result = capturedEditorConfig.editorProps.handleKeyDown(null, event);
    expect(result).toBe(true);
    expect(event.preventDefault).toHaveBeenCalled();
  });

  it("handleKeyDown intercepts Ctrl+Shift+V", () => {
    renderEditor();

    const event = {
      metaKey: false,
      shiftKey: true,
      key: "v",
      ctrlKey: true,
      preventDefault: vi.fn(),
    };

    const result = capturedEditorConfig.editorProps.handleKeyDown(null, event);
    expect(result).toBe(true);
    expect(event.preventDefault).toHaveBeenCalled();
  });

  it("handleKeyDown returns false for non-Shift+V combos", () => {
    renderEditor();

    const event = {
      metaKey: true,
      shiftKey: false,
      key: "v",
      ctrlKey: false,
      preventDefault: vi.fn(),
    };

    const result = capturedEditorConfig.editorProps.handleKeyDown(null, event);
    expect(result).toBe(false);
    expect(event.preventDefault).not.toHaveBeenCalled();
  });

  it("handleKeyDown returns false for Shift+other key", () => {
    renderEditor();

    const event = {
      metaKey: true,
      shiftKey: true,
      key: "c",
      ctrlKey: false,
      preventDefault: vi.fn(),
    };

    const result = capturedEditorConfig.editorProps.handleKeyDown(null, event);
    expect(result).toBe(false);
  });
});

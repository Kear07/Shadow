"use client";

import {
  useEffect,
  useImperativeHandle,
  useRef,
  forwardRef,
  useState,
} from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import { Markdown } from "tiptap-markdown";
import { cn } from "@/lib/utils";

import { ChatMentionNode } from "./extensions/mention-node";
import { SubmitShortcut } from "./extensions/submit-shortcut";
import { CodeBlockExit } from "./extensions/code-block-exit";
import { useMentionItems } from "./hooks/useMentionItems";
import { useSlashItems } from "./hooks/useSlashItems";
import { createMentionSuggestion } from "./suggestions/mention-suggestion";
import { createSlashSuggestion } from "./suggestions/slash-suggestion";
import { getEditorMarkdown } from "./serialization/get-editor-markdown";

/** Max height before the editor scrolls (px) */
const EDITOR_MAX_HEIGHT = 200;

/** Handle exposed to parent via ref */
export interface TiptapChatEditorHandle {
  focus: () => void;
  getMarkdown: () => string;
  setMarkdown: (md: string) => void;
  clear: () => void;
  isEmpty: () => boolean;
}

interface TiptapChatEditorProps {
  /** Current markdown content (controlled) */
  value: string;
  /** Called on every content change with markdown string */
  onChange: (markdown: string) => void;
  /** Called on Enter (without Shift) — typically sends the message */
  onSubmit: () => void;
  /** Placeholder text */
  placeholder?: string;
  /** Read-only mode */
  readOnly?: boolean;
  /** Additional class names */
  className?: string;
  /** Called on blur */
  onBlur?: () => void;
  /** Called on paste with files */
  onFilePaste?: (files: FileList) => void;
  /** Called on Escape key */
  onEscape?: () => void;
  /** Called on ArrowUp — returns true if handled (history), false to let ProseMirror handle */
  onHistoryUp?: () => boolean;
  /** Called on ArrowDown — returns true if handled (history), false to let ProseMirror handle */
  onHistoryDown?: () => boolean;
  /** Custom keyboard shortcuts: Tiptap key format → handler */
  keyboardShortcuts?: Record<string, () => boolean>;
  /** Called when a hint item is selected (e.g., "Open working directory") */
  onHintSelect?: (hintId: string) => void;
}

/**
 * Tiptap-based WYSIWYG markdown editor for the chat input.
 *
 * IMPORTANT: useEditor creates extensions once — they capture the initial
 * closure. All callbacks (onSubmit, onEscape, etc.) are stored in refs
 * so the extension always calls the latest version, not a stale one.
 */
export const TiptapChatEditor = forwardRef<
  TiptapChatEditorHandle,
  TiptapChatEditorProps
>(function TiptapChatEditor(
  {
    value,
    onChange,
    onSubmit,
    placeholder,
    readOnly = false,
    className,
    onBlur,
    onFilePaste,
    onEscape,
    onHistoryUp,
    onHistoryDown,
    keyboardShortcuts,
    onHintSelect,
  },
  ref,
) {
  const isSettingRef = useRef(false);

  // ─── Callback refs ─────────────────────────────────────────────
  // useEditor creates extensions once. If we pass callbacks directly
  // to configure(), they're captured in the initial closure and go stale.
  // Refs always point to the latest callback.
  const onSubmitRef = useRef(onSubmit);
  onSubmitRef.current = onSubmit;
  const onEscapeRef = useRef(onEscape);
  onEscapeRef.current = onEscape;
  const onHistoryUpRef = useRef(onHistoryUp);
  onHistoryUpRef.current = onHistoryUp;
  const onHistoryDownRef = useRef(onHistoryDown);
  onHistoryDownRef.current = onHistoryDown;
  const onBlurRef = useRef(onBlur);
  onBlurRef.current = onBlur;
  const onFilePasteRef = useRef(onFilePaste);
  onFilePasteRef.current = onFilePaste;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const hintSelectRef = useRef(onHintSelect);
  hintSelectRef.current = onHintSelect;

  // Data hooks for suggestion popups — refs for stable closures
  const { filterItems: filterMentionItems, dataVersion: mentionDataVersion } = useMentionItems();
  const { filterItems: filterSlashItems, dataVersion: slashDataVersion } = useSlashItems();
  const mentionFilterRef = useRef(filterMentionItems);
  mentionFilterRef.current = filterMentionItems;
  const slashFilterRef = useRef(filterSlashItems);
  slashFilterRef.current = filterSlashItems;

  // Suggestion configs — created once, use refs internally for fresh data
  const [mentionSuggestion] = useState(() =>
    createMentionSuggestion((q) => mentionFilterRef.current(q)),
  );
  const [slashSuggestion] = useState(() =>
    createSlashSuggestion(
      (q) => slashFilterRef.current(q),
      (hintId) => hintSelectRef.current?.(hintId),
    ),
  );

  // Refresh open popups when async data arrives (MCP servers, files, tools).
  // The Suggestion plugin only calls items() on keystroke — if data loads
  // while the popup is open, it would show stale results without this.
  const isFirstSlashRender = useRef(true);
  useEffect(() => {
    if (isFirstSlashRender.current) { isFirstSlashRender.current = false; return; }
    slashSuggestion.rendererHandle.refresh();
  }, [slashDataVersion, slashSuggestion.rendererHandle]);

  const isFirstMentionRender = useRef(true);
  useEffect(() => {
    if (isFirstMentionRender.current) { isFirstMentionRender.current = false; return; }
    mentionSuggestion.rendererHandle.refresh();
  }, [mentionDataVersion, mentionSuggestion.rendererHandle]);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        horizontalRule: false,
        codeBlock: {
          HTMLAttributes: {
            class: "bg-muted rounded-md p-2 font-mono text-sm my-1",
          },
        },
      }),
      Placeholder.configure({
        placeholder: placeholder || "Mensagem...",
        emptyEditorClass: "is-editor-empty",
      }),
      Markdown.configure({
        html: false,
        breaks: true,
        transformCopiedText: true,
        transformPastedText: false, // paste insere texto literal — Cmd+Shift+V pra paste formatado
      }),
      ChatMentionNode.configure({
        mentionSuggestion,
        slashSuggestion,
      }),
      // Closing fence (```) inside code block → exit the block
      CodeBlockExit,
      // Callbacks via refs — never stale
      SubmitShortcut.configure({
        onSubmit: () => onSubmitRef.current(),
        onEscape: () => onEscapeRef.current?.(),
        onHistoryUp: () => onHistoryUpRef.current?.() ?? false,
        onHistoryDown: () => onHistoryDownRef.current?.() ?? false,
        extraShortcuts: keyboardShortcuts,
      }),
    ],
    editorProps: {
      attributes: {
        class: cn(
          "outline-none min-h-[1.75rem] text-sm leading-relaxed",
          "[&_h1]:text-[1.1em] [&_h1]:font-bold [&_h1]:mt-1 [&_h1]:mb-0.5",
          "[&_h2]:text-[1.05em] [&_h2]:font-bold [&_h2]:mt-1 [&_h2]:mb-0.5",
          "[&_h3]:text-[1em] [&_h3]:font-semibold [&_h3]:mt-0.5 [&_h3]:mb-0.5",
          "[&_p]:mb-1 [&_p:last-child]:mb-0 [&_p:first-child]:mt-0",
          "[&_ul]:pl-4 [&_ul]:mb-1 [&_ol]:pl-4 [&_ol]:mb-1 [&_ul]:list-disc [&_ol]:list-decimal",
          "[&_li]:mb-0",
          "[&_blockquote]:border-l-2 [&_blockquote]:border-primary/40 [&_blockquote]:pl-3 [&_blockquote]:italic [&_blockquote]:text-muted-foreground",
          "[&_code]:px-1 [&_code]:py-0.5 [&_code]:rounded [&_code]:bg-muted [&_code]:text-[0.875em] [&_code]:font-mono",
        ),
      },
      handlePaste: (_view, event) => {
        const files = event.clipboardData?.files;
        if (files && files.length > 0) {
          onFilePasteRef.current?.(files);
          return true;
        }
        return false;
      },
      handleKeyDown: (_view, event) => {
        // Cmd+Shift+V (Mac) / Ctrl+Shift+V (Win) → paste with markdown formatting
        if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key === "v") {
          event.preventDefault();
          navigator.clipboard.readText().then((text) => {
            if (!text || !editor) return;
            // Use tiptap-markdown to parse and insert formatted content
            const mdStorage = editor.storage as Record<string, any>;
            if (mdStorage?.markdown?.parse) {
              const parsed = mdStorage.markdown.parse(text);
              if (parsed) {
                editor.commands.insertContent(parsed);
                return;
              }
            }
            // Fallback: insert as plain text if parsing fails
            editor.commands.insertContent(text);
          }).catch(() => {
            // Clipboard API not available — silently ignore
          });
          return true;
        }
        return false;
      },
    },
    editable: !readOnly,
    immediatelyRender: false,
    onUpdate: ({ editor: ed }) => {
      if (isSettingRef.current) return;
      onChangeRef.current(getEditorMarkdown(ed));
    },
    onBlur: () => onBlurRef.current?.(),
  });

  // Sync external value → editor (controlled component pattern)
  useEffect(() => {
    if (!editor) return;
    const currentMd = getEditorMarkdown(editor);
    if (currentMd !== value) {
      isSettingRef.current = true;
      editor.commands.setContent(value);
      isSettingRef.current = false;
    }
  }, [editor, value]);

  // Sync readOnly state
  useEffect(() => {
    if (editor) editor.setEditable(!readOnly);
  }, [editor, readOnly]);

  // Imperative handle for parent (ChatInput)
  useImperativeHandle(ref, () => ({
    focus: () => editor?.commands.focus(),
    getMarkdown: () => {
      if (!editor) return "";
      return getEditorMarkdown(editor);
    },
    setMarkdown: (md: string) => {
      if (!editor) return;
      isSettingRef.current = true;
      editor.commands.setContent(md);
      isSettingRef.current = false;
    },
    clear: () => {
      if (!editor) return;
      isSettingRef.current = true;
      editor.commands.clearContent();
      isSettingRef.current = false;
    },
    isEmpty: () => editor?.isEmpty ?? true,
  }));

  return (
    <div
      className={cn("w-full overflow-y-auto", className)}
      style={{ maxHeight: `${EDITOR_MAX_HEIGHT}px` }}
    >
      <EditorContent
        editor={editor}
        className="w-full [&_.ProseMirror]:outline-none"
      />
    </div>
  );
});

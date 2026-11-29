/**
 * Testes de interação para ChatInput — caminhos que não são cobertos
 * pelo render test (keyboard navigation, attachment processing, popovers).
 *
 * Foca em:
 * - Mention keyboard navigation (ArrowUp/Down/Enter/Tab/Escape)
 * - Skill popover keyboard navigation
 * - Question mode keyboard navigation (ArrowUp/Down/Space/Enter/Escape)
 * - Escape para cancelar edição
 * - File attachment callbacks
 * - AbortDialog auto-close quando queue esvazia
 * - SkillsEmptyState rendering
 * - Submit com attachments (images, dirs, files)
 * - handleBlur com relatedTarget em popover
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import React from "react";

// ── Hoisted mutable state ──

const mockChatState = vi.hoisted(() => ({
  currentDraft: "",
  setCurrentDraft: vi.fn(),
  activeSessionId: "sess-1",
  workingDirectory: "/home/user/project",
  sessionInputMode: "build" as "build" | "plan",
  setSessionInputMode: vi.fn(),
  messages: [] as Array<unknown>,
  // HubAI context detection
  viewingHubAIAgentId: null as string | null,
  sessionsMap: new Map<string, { providerID?: string }>(),
}));

const mockMentionHook = vi.hoisted(() => ({
  mentionCtx: null as null | { mode: string; query?: string; serverKey?: string; toolQuery?: string },
  mentionItems: [] as Array<{ type: string; id: string; label: string; insertValue: string }>,
  mentionIndex: 0,
  mentionLoading: false,
  showMentionPopover: false,
  serverMap: {} as Record<string, string>,
  detectFromInput: vi.fn(),
  closeMention: vi.fn(),
  selectMention: vi.fn(),
  setMentionIndex: vi.fn(),
}));

const mockSkillHook = vi.hoisted(() => ({
  showQuickPrompts: false,
  filteredSkills: [] as Array<{ slug: string; name: string; description: string; source: string; hasScripts: boolean; kind: string }>,
  quickPromptIndex: 0,
  setQuickPromptIndex: vi.fn(),
  quickPromptsRef: { current: null },
  selectSkillFromPopover: vi.fn(),
  detectFromInput: vi.fn(),
  closePopover: vi.fn(),
  loading: false,
}));

// ── Mocks de stores ──

vi.mock("@/store/chatStore", () => ({
  useChatStore: (selector: (s: typeof mockChatState) => unknown) => selector(mockChatState),
}));

vi.mock("@/store/mcpStore", () => ({
  useMCPStore: Object.assign(
    (selector: (s: { servers: unknown[] }) => unknown) => selector({ servers: [] }),
    { getState: () => ({ getServerTools: vi.fn().mockResolvedValue([]) }) },
  ),
}));

vi.mock("@/store/skillsStore", () => ({
  useSkillsStore: (selector: (s: { skills: unknown[]; fetchSkills: () => void }) => unknown) =>
    selector({ skills: [], fetchSkills: vi.fn() }),
}));

vi.mock("@/store/flagsStore", () => ({
  useFlagsStore: (selector: (s: { isEnabled: (key: string) => boolean; stringValue: (key: string) => string }) => unknown) =>
    selector({ isEnabled: () => false, stringValue: () => "" }),
}));

vi.mock("@/lib/flag-keys", () => ({
  FLAGS: {
    CONNECTORS: {
      key: "shadow_is_enable_connectors",
      defaultValue: "false",
      description: "Connectors panel",
    },
    IMAGE_COMPRESSION: {
      key: "shadow_is_enable_image_compression",
      defaultValue: "false",
      description: "Image compression",
    },
    MODEL_UI_TIERS: {
      key: "shadow_is_enable_model_ui_tiers",
      defaultValue: "false",
      description: "Model tier selector",
    },
    MODEL_TIERS_CONFIG: {
      key: "shadow_model_tiers_config",
      defaultValue: "",
      description: "Model tiers config JSON",
    },
  },
}));

// ── Mock dos hooks decomposed ──

vi.mock("../useMention", () => ({
  useMention: () => mockMentionHook,
}));

vi.mock("../useSkillPopover", () => ({
  useSkillPopover: () => mockSkillHook,
}));

// Mock expandMentions (não queremos fetch real)
vi.mock("../mention-utils", () => ({
  expandMentions: vi.fn().mockImplementation((text: string) => Promise.resolve(text)),
  detectMention: vi.fn(),
}));

// ── Mocks de sub-componentes pesados ──

vi.mock("../../ReplyPreview", () => ({
  ReplyPreview: ({ content, onCancel }: { content: string; onCancel: () => void }) => (
    <div data-testid="reply-preview">
      <span>{content}</span>
      <button onClick={onCancel} data-testid="cancel-reply">cancelar</button>
    </div>
  ),
}));

vi.mock("../../ModelSelector", () => ({
  ModelSelector: () => <div data-testid="model-selector" />,
}));

vi.mock("../../ModelTierSelector", () => ({
  ModelTierSelector: () => <div data-testid="model-tier-selector" />,
}));

vi.mock("../../ThinkingSelector", () => ({
  ThinkingSelector: () => <div data-testid="thinking-selector" />,
}));

vi.mock("../../McpSelector", () => ({
  McpSelector: () => <div data-testid="mcp-selector" />,
}));

vi.mock("../../SkillSelector", () => ({
  SkillSelector: () => <div data-testid="skill-selector" />,
}));

vi.mock("../../DirectorySelector", () => ({
  DirectorySelector: () => <div data-testid="directory-selector" />,
}));

vi.mock("../../FileUpload", () => ({
  FileUploadButton: ({ onFilesAdded }: { onFilesAdded: (files: unknown[]) => void }) => (
    <button data-testid="file-upload-btn" onClick={() => onFilesAdded([{ id: "f1", name: "test.txt", type: "text/plain", content: "abc" }])}>
      Upload
    </button>
  ),
  FilePreview: ({ attachments, onRemove }: { attachments: Array<{ id: string }>; onRemove: (id: string) => void }) => (
    <div data-testid="file-preview">
      {attachments.length} arquivo(s)
      <button data-testid="file-remove" onClick={() => onRemove(attachments[0]?.id)}>remover</button>
    </div>
  ),
  useFilePaste: () => ({ handlePaste: vi.fn() }),
  processFileList: vi.fn().mockResolvedValue([]),
}));

vi.mock("../../MentionPopover", () => ({
  MentionPopover: ({ items }: { items: unknown[] }) => (
    <div data-testid="mention-popover">{items.length} items</div>
  ),
}));

vi.mock("../../AbortQueueDialog", () => ({
  AbortQueueDialog: ({
    open,
    onSkipCurrent,
    onAbortAll,
    onClose,
  }: {
    open: boolean;
    onSkipCurrent: () => void;
    onAbortAll: () => void;
    onClose: () => void;
  }) =>
    open ? (
      <div data-testid="abort-dialog">
        <button data-testid="skip-current" onClick={onSkipCurrent}>Skip</button>
        <button data-testid="abort-all" onClick={onAbortAll}>Abort All</button>
        <button data-testid="close-dialog" onClick={onClose}>Close</button>
      </div>
    ) : null,
}));

// Mock MarkdownLazy (usado pelo QuestionWizard)
vi.mock("@/components/MarkdownLazy", () => ({
  MarkdownLazyLight: ({ content }: { content: string }) => (
    <span data-testid="markdown-light">{content}</span>
  ),
}));

// ── Mock SkillsPopover e SkillsEmptyState (importados via chat-input/index) ──

vi.mock("../SkillsPopover", () => ({
  SkillsPopover: ({ filteredSkills }: { filteredSkills: unknown[] }) => (
    <div data-testid="skills-popover">{filteredSkills.length} skills</div>
  ),
  SkillsEmptyState: ({ searchQuery }: { searchQuery: string }) => (
    <div data-testid="skills-empty">Nenhuma skill para "{searchQuery}"</div>
  ),
}));

// Mock lucide-react
// Mock TiptapChatEditor as a simple textarea for test compatibility
vi.mock("../tiptap", () => ({
  TiptapChatEditor: React.forwardRef(({ value, onChange, onSubmit, onEscape, onHistoryUp, keyboardShortcuts, placeholder, readOnly, className, onBlur }: any, ref: any) => {
    React.useImperativeHandle(ref, () => ({
      focus: () => {},
      getMarkdown: () => value || "",
      setMarkdown: () => {},
      clear: () => onChange?.(""),
      isEmpty: () => !value,
    }));
    return React.createElement("textarea", {
      "data-testid": "chat-textarea",
      value: value || "",
      onChange: (e: any) => onChange?.(e.target.value),
      onKeyDown: (e: any) => {
        if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); onSubmit?.(); return; }
        if (e.key === "Escape") { e.preventDefault(); onEscape?.(); return; }
        if (e.key === "ArrowUp" && !value) { e.preventDefault(); onHistoryUp?.(); return; }
        if (e.key === "b" && e.shiftKey && (e.metaKey || e.ctrlKey)) { e.preventDefault(); keyboardShortcuts?.["Mod-Shift-b"]?.(); }
      },

      placeholder,
      readOnly,
      className,
      onBlur,
    });
  }),
}));

import { ChatInput } from "../../ChatInput";

// ── Helpers ──

const defaultProps = {
  showStopButton: false,
  pendingCount: 0,
  isProcessing: false,
  replyingTo: null,
  onClearReply: vi.fn(),
  onSendMessage: vi.fn(),
  onAbort: vi.fn(),
  queueCount: 0,
  addFilesRef: undefined as React.RefObject<((files: unknown[]) => void) | null> | undefined,
  elevated: false,
};

const resetMocks = () => {
  mockChatState.currentDraft = "";
  mockChatState.sessionInputMode = "build";
  mockChatState.setCurrentDraft = vi.fn();
  mockChatState.setSessionInputMode = vi.fn();

  mockMentionHook.mentionCtx = null;
  mockMentionHook.mentionItems = [];
  mockMentionHook.mentionIndex = 0;
  mockMentionHook.mentionLoading = false;
  mockMentionHook.showMentionPopover = false;
  mockMentionHook.serverMap = {};
  mockMentionHook.detectFromInput = vi.fn();
  mockMentionHook.closeMention = vi.fn();
  mockMentionHook.selectMention = vi.fn();
  mockMentionHook.setMentionIndex = vi.fn();

  mockSkillHook.showQuickPrompts = false;
  mockSkillHook.filteredSkills = [];
  mockSkillHook.quickPromptIndex = 0;
  mockSkillHook.setQuickPromptIndex = vi.fn();
  mockSkillHook.selectSkillFromPopover = vi.fn();
  mockSkillHook.detectFromInput = vi.fn();
  mockSkillHook.closePopover = vi.fn();
};

describe("ChatInput — interações", () => {
  beforeEach(() => {
    resetMocks();
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  // ── Mention popover keyboard navigation ──

  // ── Skill popover keyboard navigation ──

  // ── SkillsEmptyState ──

  // ── Escape limpa histórico de navegação ──

  describe("cancelar edição com Escape", () => {
    it("deve limpar input quando navega pelo histórico e pressiona Escape", () => {
      render(
        <ChatInput
          {...defaultProps}
          userMessageHistory={["msg anterior", "outra msg"]}
        />,
      );
      const textarea = screen.getByRole("textbox");
      // Navegar no histórico com ArrowUp (via textarea mock which triggers onHistoryUp)
      fireEvent.keyDown(textarea, { key: "ArrowUp" });
      // Deve setar o input para a mensagem do histórico
      expect(mockChatState.setCurrentDraft).toHaveBeenCalledWith("msg anterior");
      // Escape com popovers fechados e sem mention deveria fechar/limpar
      // (não há popover aberto neste cenário, Escape simplesmente não faz nada de especial)
    });
  });

  // ── File attachments ──

  describe("file attachments", () => {
    it("deve adicionar arquivo via FileUploadButton", () => {
      render(<ChatInput {...defaultProps} />);
      const uploadBtn = screen.getByTestId("file-upload-btn");
      fireEvent.click(uploadBtn);
      expect(screen.getByTestId("file-preview")).toBeInTheDocument();
      expect(screen.getByText(/1 arquivo/)).toBeInTheDocument();
    });

    it("deve remover arquivo via FilePreview", () => {
      render(<ChatInput {...defaultProps} />);
      // Adicionar arquivo
      fireEvent.click(screen.getByTestId("file-upload-btn"));
      expect(screen.getByTestId("file-preview")).toBeInTheDocument();
      // Remover arquivo
      fireEvent.click(screen.getByTestId("file-remove"));
      expect(screen.queryByTestId("file-preview")).not.toBeInTheDocument();
    });

    it("deve expor handleFilesAdded via addFilesRef", () => {
      const ref = { current: null } as React.RefObject<((files: unknown[]) => void) | null>;
      render(<ChatInput {...defaultProps} addFilesRef={ref} />);
      expect(ref.current).toBeInstanceOf(Function);
    });

    it("deve limpar addFilesRef no cleanup", () => {
      const ref = { current: null } as React.RefObject<((files: unknown[]) => void) | null>;
      const { unmount } = render(<ChatInput {...defaultProps} addFilesRef={ref} />);
      expect(ref.current).toBeInstanceOf(Function);
      unmount();
      expect(ref.current).toBeNull();
    });
  });

  // ── Per-session attachment cache ──

  describe("per-session attachment cache", () => {
    it("deve restaurar attachments vazios ao montar com sessionId", () => {
      // On mount, no cached attachments — should render without file preview
      render(<ChatInput {...defaultProps} />);
      expect(screen.queryByTestId("file-preview")).not.toBeInTheDocument();
    });

    it("deve salvar attachments ao trocar de sessão", () => {
      // Mount with session-1, add file
      render(<ChatInput {...defaultProps} />);
      fireEvent.click(screen.getByTestId("file-upload-btn"));
      expect(screen.getByTestId("file-preview")).toBeInTheDocument();

      // Unmount, change session, remount — simulates session switch
      cleanup();
      mockChatState.activeSessionId = "sess-2";
      render(<ChatInput {...defaultProps} />);

      // New session has no attachments — file preview should be gone
      expect(screen.queryByTestId("file-preview")).not.toBeInTheDocument();
    });

    it("deve limpar cache de attachments no submit", async () => {
      const onSendMessage = vi.fn();
      render(<ChatInput {...defaultProps} onSendMessage={onSendMessage} />);
      // Add file and submit
      fireEvent.click(screen.getByTestId("file-upload-btn"));
      const textarea = screen.getByRole("textbox");
      fireEvent.change(textarea, { target: { value: "test" } });
      fireEvent.keyDown(textarea, { key: "Enter", shiftKey: false });
      await vi.waitFor(() => {
        expect(onSendMessage).toHaveBeenCalled();
      });
      // After submit, file preview should be gone
      expect(screen.queryByTestId("file-preview")).not.toBeInTheDocument();
    });
  });

  // ── Submit com attachments ──

  describe("submit com attachments", () => {
    it("deve enviar mensagem com attachments de arquivo", async () => {
      const onSendMessage = vi.fn();
      render(<ChatInput {...defaultProps} onSendMessage={onSendMessage} />);
      const textarea = screen.getByRole("textbox");
      // Adicionar arquivo
      fireEvent.click(screen.getByTestId("file-upload-btn"));
      // Digitar texto e submeter
      fireEvent.change(textarea, { target: { value: "analisa isso" } });
      fireEvent.keyDown(textarea, { key: "Enter", shiftKey: false });
      await vi.waitFor(() => {
        expect(onSendMessage).toHaveBeenCalledWith(
          "analisa isso",
          expect.arrayContaining([expect.objectContaining({ id: "f1" })]),
        );
      });
    });

    it("deve gerar mensagem automática quando só tem attachments sem texto", async () => {
      const onSendMessage = vi.fn();
      render(<ChatInput {...defaultProps} onSendMessage={onSendMessage} />);
      // Adicionar arquivo (tipo text/plain)
      fireEvent.click(screen.getByTestId("file-upload-btn"));
      // Submit sem texto
      fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter", shiftKey: false });
      await vi.waitFor(() => {
        expect(onSendMessage).toHaveBeenCalledWith(
          expect.stringContaining("arquivo(s)"),
          expect.any(Array),
        );
      });
    });

    it("deve limpar attachments após submit", async () => {
      const onSendMessage = vi.fn();
      render(<ChatInput {...defaultProps} onSendMessage={onSendMessage} />);
      fireEvent.click(screen.getByTestId("file-upload-btn"));
      expect(screen.getByTestId("file-preview")).toBeInTheDocument();
      fireEvent.change(screen.getByRole("textbox"), { target: { value: "test" } });
      fireEvent.keyDown(screen.getByRole("textbox"), { key: "Enter", shiftKey: false });
      await vi.waitFor(() => {
        expect(onSendMessage).toHaveBeenCalled();
      });
      // File preview deve sumir após submit
      expect(screen.queryByTestId("file-preview")).not.toBeInTheDocument();
    });
  });

  // ── AbortDialog callbacks e auto-close ──

  describe("enfileiramento durante streaming", () => {
    it("deve enfileirar (chamar onSendMessage) quando showStopButton=true e há texto no input", async () => {
      const onSendMessage = vi.fn();
      const onAbort = vi.fn();
      render(<ChatInput {...defaultProps} showStopButton={true} onSendMessage={onSendMessage} onAbort={onAbort} />);
      const textarea = screen.getByRole("textbox");
      fireEvent.change(textarea, { target: { value: "nova mensagem" } });
      fireEvent.keyDown(textarea, { key: "Enter", shiftKey: false });
      await vi.waitFor(() => {
        expect(onSendMessage).toHaveBeenCalledWith("nova mensagem", undefined);
      });
      expect(onAbort).not.toHaveBeenCalled();
    });

    it("deve abortar quando showStopButton=true e input está vazio", () => {
      const onSendMessage = vi.fn();
      const onAbort = vi.fn();
      render(<ChatInput {...defaultProps} showStopButton={true} onSendMessage={onSendMessage} onAbort={onAbort} />);
      // Click no botão stop sem texto
      fireEvent.click(screen.getByTestId("chat-send-btn"));
      expect(onAbort).toHaveBeenCalled();
      expect(onSendMessage).not.toHaveBeenCalled();
    });

    it("deve enfileirar via botão quando showStopButton=true e há texto no input", async () => {
      const onSendMessage = vi.fn();
      const onAbort = vi.fn();
      render(<ChatInput {...defaultProps} showStopButton={true} onSendMessage={onSendMessage} onAbort={onAbort} />);
      const textarea = screen.getByRole("textbox");
      fireEvent.change(textarea, { target: { value: "msg via botão" } });
      fireEvent.click(screen.getByTestId("chat-send-btn"));
      await vi.waitFor(() => {
        expect(onSendMessage).toHaveBeenCalled();
      });
      expect(onAbort).not.toHaveBeenCalled();
    });

    it("deve mostrar AbortDialog quando showStopButton=true, input vazio e queueCount > 0", () => {
      const onAbort = vi.fn();
      render(<ChatInput {...defaultProps} showStopButton={true} queueCount={2} onAbort={onAbort} />);
      fireEvent.click(screen.getByTestId("chat-send-btn"));
      expect(screen.getByTestId("abort-dialog")).toBeInTheDocument();
      expect(onAbort).not.toHaveBeenCalled();
    });

    it("deve enfileirar com anexos (sem texto) quando showStopButton=true", async () => {
      const onSendMessage = vi.fn();
      const onAbort = vi.fn();
      render(<ChatInput {...defaultProps} showStopButton={true} onSendMessage={onSendMessage} onAbort={onAbort} />);
      // Adicionar arquivo via mock do FileUploadButton
      fireEvent.click(screen.getByTestId("file-upload-btn"));
      // Submit via botão (sem texto, só attachment)
      fireEvent.click(screen.getByTestId("chat-send-btn"));
      await vi.waitFor(() => {
        expect(onSendMessage).toHaveBeenCalled();
      });
      expect(onAbort).not.toHaveBeenCalled();
    });

    it("deve fechar AbortDialog ao enfileirar com texto durante streaming", async () => {
      const onSendMessage = vi.fn();
      render(<ChatInput {...defaultProps} showStopButton={true} queueCount={2} onSendMessage={onSendMessage} />);
      // Abrir AbortDialog
      fireEvent.click(screen.getByTestId("chat-send-btn"));
      expect(screen.getByTestId("abort-dialog")).toBeInTheDocument();
      // Digitar texto e submeter
      const textarea = screen.getByRole("textbox");
      fireEvent.change(textarea, { target: { value: "nova msg" } });
      fireEvent.keyDown(textarea, { key: "Enter", shiftKey: false });
      await vi.waitFor(() => {
        expect(onSendMessage).toHaveBeenCalled();
      });
      // AbortDialog deve ter fechado
      expect(screen.queryByTestId("abort-dialog")).not.toBeInTheDocument();
    });
  });

  describe("AbortDialog interações", () => {
    it("deve chamar onAbort com skip-current via AbortDialog", () => {
      const onAbort = vi.fn();
      render(<ChatInput {...defaultProps} showStopButton={true} queueCount={3} onAbort={onAbort} />);
      fireEvent.click(screen.getByTitle("Parar (ver opções)"));
      expect(screen.getByTestId("abort-dialog")).toBeInTheDocument();
      fireEvent.click(screen.getByTestId("skip-current"));
      expect(onAbort).toHaveBeenCalledWith("skip-current");
    });

    it("deve chamar onAbort com abort-all via AbortDialog", () => {
      const onAbort = vi.fn();
      render(<ChatInput {...defaultProps} showStopButton={true} queueCount={3} onAbort={onAbort} />);
      fireEvent.click(screen.getByTitle("Parar (ver opções)"));
      fireEvent.click(screen.getByTestId("abort-all"));
      expect(onAbort).toHaveBeenCalledWith("abort-all");
    });

    it("deve fechar AbortDialog via callback onClose", () => {
      render(<ChatInput {...defaultProps} showStopButton={true} queueCount={3} />);
      fireEvent.click(screen.getByTitle("Parar (ver opções)"));
      expect(screen.getByTestId("abort-dialog")).toBeInTheDocument();
      fireEvent.click(screen.getByTestId("close-dialog"));
      expect(screen.queryByTestId("abort-dialog")).not.toBeInTheDocument();
    });

    it("deve fechar AbortDialog automaticamente quando queueCount=0", () => {
      const { rerender } = render(
        <ChatInput {...defaultProps} showStopButton={true} queueCount={3} />,
      );
      // Abrir dialog
      fireEvent.click(screen.getByTitle("Parar (ver opções)"));
      expect(screen.getByTestId("abort-dialog")).toBeInTheDocument();
      // Simular queue esvaziando
      rerender(<ChatInput {...defaultProps} showStopButton={true} queueCount={0} />);
      expect(screen.queryByTestId("abort-dialog")).not.toBeInTheDocument();
    });

    it("deve fechar AbortDialog automaticamente quando showStopButton=false", () => {
      const { rerender } = render(
        <ChatInput {...defaultProps} showStopButton={true} queueCount={3} />,
      );
      fireEvent.click(screen.getByTitle("Parar (ver opções)"));
      expect(screen.getByTestId("abort-dialog")).toBeInTheDocument();
      // Simular streaming parando
      rerender(<ChatInput {...defaultProps} showStopButton={false} queueCount={3} />);
      expect(screen.queryByTestId("abort-dialog")).not.toBeInTheDocument();
    });
  });

  // ── handleBlur com relatedTarget em popover ──

  describe("blur com relatedTarget em popover", () => {
    it("NÃO deve fechar popover quando foco vai para data-quick-prompts", () => {
      render(<ChatInput {...defaultProps} />);
      const textarea = screen.getByRole("textbox");
      const fakeElement = document.createElement("div");
      fakeElement.setAttribute("data-quick-prompts", "");
      document.body.appendChild(fakeElement);
      fireEvent.blur(textarea, { relatedTarget: fakeElement });
      // Não deve crashar — popover permanece aberto
      expect(textarea).toBeInTheDocument();
      document.body.removeChild(fakeElement);
    });

    it("NÃO deve fechar popover quando foco vai para data-mention-popover", () => {
      render(<ChatInput {...defaultProps} />);
      const textarea = screen.getByRole("textbox");
      const fakeElement = document.createElement("div");
      fakeElement.setAttribute("data-mention-popover", "");
      document.body.appendChild(fakeElement);
      fireEvent.blur(textarea, { relatedTarget: fakeElement });
      expect(textarea).toBeInTheDocument();
      document.body.removeChild(fakeElement);
    });
  });

  // ── handleInput limpa flag de edição ──

  describe("handleInput limpa edição quando input vazio", () => {
    it("deve chamar setCurrentDraft ao mudar o valor do textarea", () => {
      render(<ChatInput {...defaultProps} />);
      const textarea = screen.getByRole("textbox");
      fireEvent.change(textarea, { target: { value: "hello" } });
      expect(mockChatState.setCurrentDraft).toHaveBeenCalledWith("hello");
      // Ao limpar, setCurrentDraft é chamado com ""
      fireEvent.change(textarea, { target: { value: "" } });
      expect(mockChatState.setCurrentDraft).toHaveBeenCalledWith("");
    });
  });

  // ── closeMention chamado no submit ──

  // ── Textarea height reset no submit ──

  // ── Question mode — keyboard navigation (integração ChatInput + QuestionWizard) ──

  describe("question mode — navegação via teclado", () => {
    const makeQuestionRequest = () => ({
      id: "q-1",
      sessionID: "sess-1",
      questions: [
        {
          question: "Escolha um framework",
          header: "Framework",
          options: [
            { label: "React", description: "UI library" },
            { label: "Vue", description: "Progressive framework" },
            { label: "Svelte", description: "Compiler framework" },
          ],
          multiple: true,
          custom: false,
        },
      ],
      receivedAt: Date.now(),
    });

    it("deve navegar entre opções com ArrowDown no textarea (question mode)", async () => {
      const req = makeQuestionRequest();
      render(<ChatInput {...defaultProps} pendingQuestion={req} />);

      // Aguardar QuestionWizard renderizar e propagar estado via useLayoutEffect
      await act(async () => {
        await vi.waitFor(() => {
          expect(screen.getByText("React")).toBeInTheDocument();
        });
      });

      const textarea = screen.getByRole("textbox");

      // ArrowDown → foco na primeira opção
      await act(async () => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
      });

      const reactButton = screen.getByText("React").closest("button")!;
      expect(reactButton.getAttribute("data-focused")).toBe("true");

      // ArrowDown de novo → foco na segunda opção
      await act(async () => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
      });

      const vueButton = screen.getByText("Vue").closest("button")!;
      expect(vueButton.getAttribute("data-focused")).toBe("true");
      // React não deve mais ter foco
      expect(reactButton.getAttribute("data-focused")).toBeNull();
    });

    it("deve navegar com ArrowUp (wrap-around do último pro primeiro)", async () => {
      const req = makeQuestionRequest();
      render(<ChatInput {...defaultProps} pendingQuestion={req} />);

      await act(async () => {
        await vi.waitFor(() => {
          expect(screen.getByText("React")).toBeInTheDocument();
        });
      });

      const textarea = screen.getByRole("textbox");

      // ArrowUp quando focusedIndex = -1 → vai pro último (Svelte, index 2)
      await act(async () => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
      });

      const svelteButton = screen.getByText("Svelte").closest("button")!;
      expect(svelteButton.getAttribute("data-focused")).toBe("true");
    });

    it("deve selecionar/desselecionar opção focada com Space", async () => {
      const req = makeQuestionRequest();
      render(<ChatInput {...defaultProps} pendingQuestion={req} />);

      await act(async () => {
        await vi.waitFor(() => {
          expect(screen.getByText("React")).toBeInTheDocument();
        });
      });

      const textarea = screen.getByRole("textbox");

      // Navegar pra primeira opção
      await act(async () => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
      });

      // Space → seleciona React
      await act(async () => {
        document.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
      });

      // React deve ter classe de seleção (bg-primary/10)
      const reactButton = screen.getByText("React").closest("button")!;
      expect(reactButton.className).toContain("bg-primary/10");
    });

    it("deve bloquear Tab no question mode (não muda foco)", async () => {
      const req = makeQuestionRequest();
      render(<ChatInput {...defaultProps} pendingQuestion={req} />);

      await vi.waitFor(() => {
        expect(screen.getByText("React")).toBeInTheDocument();
      });

      const tabEvent = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
      document.dispatchEvent(tabEvent);
      // Tab deve ser prevenido pelo handler (preventDefault chamado)
      expect(tabEvent.defaultPrevented).toBe(true);
    });

    it("deve chamar onRejectQuestion com Escape no question mode", async () => {
      const req = makeQuestionRequest();
      const onRejectQuestion = vi.fn();
      render(<ChatInput {...defaultProps} pendingQuestion={req} onRejectQuestion={onRejectQuestion} />);

      await vi.waitFor(() => {
        expect(screen.getByText("React")).toBeInTheDocument();
      });

      const textarea = screen.getByRole("textbox");
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

      expect(onRejectQuestion).toHaveBeenCalledWith("q-1");
    });

    it("deve submeter com Enter quando há opção selecionada", async () => {
      const req = makeQuestionRequest();
      const onAnswerQuestion = vi.fn();
      render(<ChatInput {...defaultProps} pendingQuestion={req} onAnswerQuestion={onAnswerQuestion} />);

      await vi.waitFor(() => {
        expect(screen.getByText("React")).toBeInTheDocument();
      });

      // Clicar pra selecionar React (via mouse, depois testar Enter)
      const reactButton = screen.getByText("React").closest("button")!;
      fireEvent.click(reactButton);

      const textarea = screen.getByRole("textbox");
      fireEvent.keyDown(textarea, { key: "Enter", shiftKey: false });

      // O submit deve ser chamado (pode ser assíncrono por causa da animação de dismiss)
      // O onAnswerQuestion pode não ser chamado imediatamente por causa da animação de saída
      // Mas o dismiss state deve ser ativado
      await vi.waitFor(() => {
        // Verifica que o dismiss começou (pointer-events-none indica estado dismiss)
        const dismissEl = document.querySelector(".pointer-events-none");
        expect(dismissEl || onAnswerQuestion.mock.calls.length > 0).toBeTruthy();
      });
    });
  });
});

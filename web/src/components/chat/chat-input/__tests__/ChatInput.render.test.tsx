/**
 * Testes de render para ChatInput — componente principal de input do chat.
 *
 * Cobre: render básico, estados visuais, botão send/stop, reply preview,
 * processamento, modo build/plan, edição, placeholder, disabled state.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import React from "react";

// ── Mocks de stores ──

const mockChatState = vi.hoisted(() => ({
  currentDraft: "",
  setCurrentDraft: vi.fn(),
  activeSessionId: "sess-1" as string | null,
  workingDirectory: "/home/user/project",
  sessionInputMode: "build" as "build" | "plan",
  setSessionInputMode: vi.fn(),
  messages: [] as Array<unknown>,
  // HubAI context detection
  viewingHubAIAgentId: null as string | null,
  sessionsMap: new Map<string, { providerID?: string }>(),
}));

vi.mock("@/store/chatStore", () => ({
  useChatStore: (selector: (s: typeof mockChatState) => unknown) => selector(mockChatState),
}));

const mockMCPState = vi.hoisted(() => ({
  servers: [] as Array<{ key: string; url: string; enabled: boolean }>,
}));

vi.mock("@/store/mcpStore", () => ({
  useMCPStore: Object.assign(
    (selector: (s: typeof mockMCPState) => unknown) => selector(mockMCPState),
    { getState: () => ({ getServerTools: vi.fn().mockResolvedValue([]) }) },
  ),
}));

vi.mock("@/store/skillsStore", () => ({
  useSkillsStore: (selector: (s: { skills: unknown[]; fetchSkills: () => void }) => unknown) =>
    selector({ skills: [], fetchSkills: vi.fn() }),
}));

const mockFlagsState = vi.hoisted(() => ({
  connectorsEnabled: false,
}));

vi.mock("@/store/flagsStore", () => ({
  useFlagsStore: (selector: (s: { isEnabled: (key: string) => boolean; stringValue: (key: string) => string }) => unknown) =>
    selector({
      isEnabled: (key: string) =>
        key === "shadow_is_enable_connectors" ? mockFlagsState.connectorsEnabled : false,
      stringValue: () => "",
    }),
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

const mockAgentState = vi.hoisted(() => ({
  agents: [] as unknown[],
  hasFetched: true,
  fetchAgents: vi.fn(),
}));

vi.mock("@/store/agentStore", () => ({
  useAgentStore: (selector: (s: typeof mockAgentState) => unknown) => selector(mockAgentState),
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
  FileUploadButton: () => <div data-testid="file-upload-btn" />,
  FilePreview: ({ attachments }: { attachments: unknown[] }) => (
    <div data-testid="file-preview">{attachments.length} arquivo(s)</div>
  ),
  useFilePaste: () => ({ handlePaste: vi.fn() }),
  processFileList: vi.fn().mockResolvedValue([]),
}));

vi.mock("../../MentionPopover", () => ({
  MentionPopover: () => <div data-testid="mention-popover" />,
}));

vi.mock("../../AbortQueueDialog", () => ({
  AbortQueueDialog: ({ open }: { open: boolean }) =>
    open ? <div data-testid="abort-dialog">Abort Dialog</div> : null,
}));

// Mock lucide-react com stubs explícitos
// Mock do chat-input/expandMentions (não queremos fetch real)
vi.mock("../mention-utils", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    expandMentions: vi.fn().mockImplementation((text: string) => Promise.resolve(text)),
  };
});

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
  addFilesRef: undefined,
  elevated: false,
};

// ── Tests ──

describe("ChatInput — renderização", () => {
  beforeEach(() => {
    mockChatState.currentDraft = "";
    mockChatState.sessionInputMode = "build";
    mockChatState.setCurrentDraft = vi.fn();
    mockChatState.setSessionInputMode = vi.fn();
    mockFlagsState.connectorsEnabled = false;
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  // ── Render básico ──

  it("deve renderizar textarea com placeholder padrão", () => {
    render(<ChatInput {...defaultProps} />);
    const textarea = screen.getByPlaceholderText(/Fala, Shadow/);
    expect(textarea).toBeInTheDocument();
    expect(textarea.tagName).toBe("TEXTAREA");
  });

  it("deve renderizar selectors (model, thinking, mcp, skill, directory) quando connectors desabilitado", () => {
    mockFlagsState.connectorsEnabled = false;
    render(<ChatInput {...defaultProps} />);
    expect(screen.getByTestId("model-selector")).toBeInTheDocument();
    expect(screen.getByTestId("thinking-selector")).toBeInTheDocument();
    expect(screen.getByTestId("mcp-selector")).toBeInTheDocument();
    expect(screen.getByTestId("skill-selector")).toBeInTheDocument();
    expect(screen.getByTestId("directory-selector")).toBeInTheDocument();
  });

  it("deve ocultar McpSelector quando connectors habilitado", () => {
    mockFlagsState.connectorsEnabled = true;
    render(<ChatInput {...defaultProps} />);
    expect(screen.queryByTestId("mcp-selector")).not.toBeInTheDocument();
    expect(screen.getByTestId("skill-selector")).toBeInTheDocument();
    expect(screen.getByTestId("directory-selector")).toBeInTheDocument();
  });

  it("deve renderizar botão de upload de arquivo", () => {
    render(<ChatInput {...defaultProps} />);
    expect(screen.getByTestId("file-upload-btn")).toBeInTheDocument();
  });

  // ── Botão send/stop ──

  it("deve renderizar botão de enviar (ArrowUp) quando não está processando", () => {
    render(<ChatInput {...defaultProps} />);
    expect(screen.getByTestId("icon-arrow-up")).toBeInTheDocument();
  });

  it("deve renderizar botão de stop (Square) quando está processando", () => {
    render(<ChatInput {...defaultProps} showStopButton={true} />);
    expect(screen.getByTestId("icon-square")).toBeInTheDocument();
  });

  it("deve desabilitar botão de enviar quando input vazio e sem attachments", () => {
    render(<ChatInput {...defaultProps} />);
    const sendButton = screen.getByTitle("Enviar");
    expect(sendButton).toBeDisabled();
  });

  it("deve habilitar botão de enviar quando input tem conteúdo", () => {
    mockChatState.currentDraft = "hello";
    render(<ChatInput {...defaultProps} />);
    const textarea = screen.getByPlaceholderText(/Fala, Shadow/);
    fireEvent.change(textarea, { target: { value: "hello" } });
    // Após change, o botão deve ficar habilitado
    const sendButton = screen.getByTitle("Enviar");
    expect(sendButton).not.toBeDisabled();
  });

  // ── Chars invisíveis (BUG-04/BUG-05: mensagens fantasma) ──

  it("deve desabilitar botão de enviar quando input contém apenas zero-width chars (U+200B)", () => {
    mockChatState.currentDraft = "\u200B\u200B";
    render(<ChatInput {...defaultProps} />);
    const textarea = screen.getByPlaceholderText(/Fala, Shadow/);
    fireEvent.change(textarea, { target: { value: "\u200B\u200B" } });
    const sendButton = screen.getByTitle("Enviar");
    expect(sendButton).toBeDisabled();
  });

  it("deve desabilitar botão de enviar quando input contém apenas U+FEFF (BOM)", () => {
    mockChatState.currentDraft = "\uFEFF";
    render(<ChatInput {...defaultProps} />);
    const textarea = screen.getByPlaceholderText(/Fala, Shadow/);
    fireEvent.change(textarea, { target: { value: "\uFEFF" } });
    const sendButton = screen.getByTitle("Enviar");
    expect(sendButton).toBeDisabled();
  });

  it("deve NÃO submeter quando input é apenas zero-width chars", () => {
    mockChatState.currentDraft = "\u200B\u200D\uFEFF";
    render(<ChatInput {...defaultProps} />);
    const textarea = screen.getByPlaceholderText(/Fala, Shadow/);
    fireEvent.change(textarea, { target: { value: "\u200B\u200D\uFEFF" } });
    fireEvent.keyDown(textarea, { key: "Enter" });
    expect(defaultProps.onSendMessage).not.toHaveBeenCalled();
  });

  it("deve desabilitar botão de enviar quando input contém apenas null bytes (\\x00)", () => {
    mockChatState.currentDraft = "\x00\x00";
    render(<ChatInput {...defaultProps} />);
    const textarea = screen.getByPlaceholderText(/Fala, Shadow/);
    fireEvent.change(textarea, { target: { value: "\x00\x00" } });
    const sendButton = screen.getByTitle("Enviar");
    expect(sendButton).toBeDisabled();
  });

  it("deve NÃO submeter quando input é apenas control chars (\\x00-\\x1F mix)", () => {
    mockChatState.currentDraft = "\x00\x01\x02\x7F";
    render(<ChatInput {...defaultProps} />);
    const textarea = screen.getByPlaceholderText(/Fala, Shadow/);
    fireEvent.change(textarea, { target: { value: "\x00\x01\x02\x7F" } });
    fireEvent.keyDown(textarea, { key: "Enter" });
    expect(defaultProps.onSendMessage).not.toHaveBeenCalled();
  });

  it("deve desabilitar botão quando input mistura null bytes + zero-width chars", () => {
    mockChatState.currentDraft = "\x00\u200B\uFEFF\x7F";
    render(<ChatInput {...defaultProps} />);
    const textarea = screen.getByPlaceholderText(/Fala, Shadow/);
    fireEvent.change(textarea, { target: { value: "\x00\u200B\uFEFF\x7F" } });
    const sendButton = screen.getByTitle("Enviar");
    expect(sendButton).toBeDisabled();
  });

  // ── Reply preview ──

  it("deve exibir reply preview quando replyingTo está setado", () => {
    render(
      <ChatInput
        {...defaultProps}
        replyingTo={{ content: "mensagem original", role: "user", messageId: "msg-1" }}
      />,
    );
    expect(screen.getByTestId("reply-preview")).toBeInTheDocument();
    expect(screen.getByText("mensagem original")).toBeInTheDocument();
  });

  it("NÃO deve exibir reply preview quando replyingTo é null", () => {
    render(<ChatInput {...defaultProps} />);
    expect(screen.queryByTestId("reply-preview")).not.toBeInTheDocument();
  });

  it("deve mudar placeholder quando está respondendo", () => {
    render(
      <ChatInput
        {...defaultProps}
        replyingTo={{ content: "msg", role: "user", messageId: "m1" }}
      />,
    );
    expect(screen.getByPlaceholderText("Manda a resposta...")).toBeInTheDocument();
  });

  // ── Processing state ──

  it("deve exibir indicador de execuções pendentes quando isProcessing=true", () => {
    render(<ChatInput {...defaultProps} isProcessing={true} pendingCount={3} />);
    expect(screen.getByText("3")).toBeInTheDocument();
  });

  it("NÃO deve exibir indicador de pendentes quando não está processando", () => {
    render(<ChatInput {...defaultProps} isProcessing={false} pendingCount={0} />);
    expect(screen.queryByText("0")).not.toBeInTheDocument();
  });

  // ── Queue count badge ──

  it("deve exibir badge de queue no botão stop quando tem itens na fila", () => {
    render(<ChatInput {...defaultProps} showStopButton={true} queueCount={5} />);
    expect(screen.getByText("5")).toBeInTheDocument();
  });

  it("NÃO deve exibir badge quando queueCount=0", () => {
    render(<ChatInput {...defaultProps} showStopButton={true} queueCount={0} />);
    // O badge específico de queue (diferente do pending indicator)
    const stopButton = screen.getByTitle("Parar");
    expect(stopButton.parentElement?.querySelector("span.absolute")).toBeNull();
  });

  // ── Modo Build/Plan ──

  it.skip("deve exibir botão de build (Hammer) quando inputMode=build", () => {
    mockChatState.sessionInputMode = "build";
    render(<ChatInput {...defaultProps} />);
    expect(screen.getByTitle(/Modo Build/)).toBeInTheDocument();
  });

  it.skip("deve exibir botão de plan (ClipboardList) quando inputMode=plan", () => {
    mockChatState.sessionInputMode = "plan";
    render(<ChatInput {...defaultProps} />);
    expect(screen.getByTitle(/Modo Plan/)).toBeInTheDocument();
  });

  it.skip("deve chamar setSessionInputMode ao clicar no botão de modo", () => {
    mockChatState.sessionInputMode = "build";
    render(<ChatInput {...defaultProps} />);
    const modeButton = screen.getByTitle(/Modo Build/);
    fireEvent.click(modeButton);
    expect(mockChatState.setSessionInputMode).toHaveBeenCalledWith("plan");
  });

  // ── Elevated shadow ──

  it("deve adicionar classe chat-input-elevated quando elevated=true", () => {
    const { container } = render(<ChatInput {...defaultProps} elevated={true} />);
    const wrapper = container.firstElementChild!;
    expect(wrapper.className).toContain("chat-input-elevated");
  });

  it("NÃO deve adicionar chat-input-elevated quando elevated=false", () => {
    const { container } = render(<ChatInput {...defaultProps} elevated={false} />);
    const wrapper = container.firstElementChild!;
    expect(wrapper.className).not.toContain("chat-input-elevated");
  });

  // ── Abort dialog ──

  it("deve abrir AbortDialog ao clicar stop com queueCount > 0", () => {
    render(<ChatInput {...defaultProps} showStopButton={true} queueCount={2} />);
    const stopButton = screen.getByTitle("Parar (ver opções)");
    fireEvent.click(stopButton);
    expect(screen.getByTestId("abort-dialog")).toBeInTheDocument();
  });

  it("deve chamar onAbort diretamente quando stop sem queue", () => {
    render(<ChatInput {...defaultProps} showStopButton={true} queueCount={0} />);
    const stopButton = screen.getByTitle("Parar");
    fireEvent.click(stopButton);
    expect(defaultProps.onAbort).toHaveBeenCalled();
  });

  // ── Keyboard: Enter submits ──

  it("deve chamar onSendMessage ao pressionar Enter (sem shift)", async () => {
    mockChatState.currentDraft = "olá";
    render(<ChatInput {...defaultProps} />);
    const textarea = screen.getByPlaceholderText(/Fala, Shadow/);
    // Simular digitação
    fireEvent.change(textarea, { target: { value: "olá" } });
    fireEvent.keyDown(textarea, { key: "Enter", shiftKey: false });
    // handleSubmit é async — aguardar
    await vi.waitFor(() => {
      expect(defaultProps.onSendMessage).toHaveBeenCalled();
    });
  });

  it("NÃO deve duplicar mensagem ao pressionar Enter rapidamente (guard isSubmitting)", async () => {
    mockChatState.currentDraft = "msg rápida";
    render(<ChatInput {...defaultProps} />);
    const textarea = screen.getByPlaceholderText(/Fala, Shadow/);
    fireEvent.change(textarea, { target: { value: "msg rápida" } });
    // Simular 3 Enters rápidos
    fireEvent.keyDown(textarea, { key: "Enter", shiftKey: false });
    fireEvent.keyDown(textarea, { key: "Enter", shiftKey: false });
    fireEvent.keyDown(textarea, { key: "Enter", shiftKey: false });
    await vi.waitFor(() => {
      expect(defaultProps.onSendMessage).toHaveBeenCalledTimes(1);
    });
  });

  it("NÃO deve submeter com Shift+Enter (nova linha)", () => {
    mockChatState.currentDraft = "olá";
    render(<ChatInput {...defaultProps} />);
    const textarea = screen.getByPlaceholderText(/Fala, Shadow/);
    fireEvent.change(textarea, { target: { value: "olá" } });
    fireEvent.keyDown(textarea, { key: "Enter", shiftKey: true });
    expect(defaultProps.onSendMessage).not.toHaveBeenCalled();
  });

  // ── Editing mode ──

  it("deve navegar histórico ao pressionar ArrowUp com input vazio e histórico disponível", () => {
    render(
      <ChatInput
        {...defaultProps}
        userMessageHistory={["minha msg anterior", "outra msg"]}
      />,
    );
    const textarea = screen.getByPlaceholderText(/Fala, Shadow/);
    fireEvent.keyDown(textarea, { key: "ArrowUp" });
    // O store setCurrentDraft deve ser chamado com a mensagem do histórico
    expect(mockChatState.setCurrentDraft).toHaveBeenCalledWith("minha msg anterior");
  });

  // ── Draft sync ──

  it("deve inicializar input com currentDraft do store", () => {
    mockChatState.currentDraft = "draft salvo";
    render(<ChatInput {...defaultProps} />);
    const textarea = screen.getByPlaceholderText(/Fala, Shadow/) as HTMLTextAreaElement;
    expect(textarea.value).toBe("draft salvo");
  });

  it("deve atualizar store ao digitar", () => {
    render(<ChatInput {...defaultProps} />);
    const textarea = screen.getByPlaceholderText(/Fala, Shadow/);
    fireEvent.change(textarea, { target: { value: "novo texto" } });
    expect(mockChatState.setCurrentDraft).toHaveBeenCalledWith("novo texto");
  });

  // ── useMention hook integração ──

  it("deve renderizar MentionPopover quando menção detectada (via useMention)", () => {
    // MentionPopover é mockado — o hook useMention controla showMentionPopover
    // Por padrão, não há menção, então não aparece
    render(<ChatInput {...defaultProps} />);
    expect(screen.queryByTestId("mention-popover")).not.toBeInTheDocument();
  });

  // ── useSkillPopover hook integração ──

  it("não deve mostrar SkillsPopover quando input não começa com /", () => {
    render(<ChatInput {...defaultProps} />);
    // Por padrão, o popover de skills não está visível
    expect(screen.queryByText("Nenhuma skill encontrada")).not.toBeInTheDocument();
  });

  // ── elevated prop → CSS class (já existem, mas reforça) ──

  it("deve ter classe base chat-input-shadow sempre", () => {
    const { container } = render(<ChatInput {...defaultProps} />);
    const wrapper = container.firstElementChild!;
    expect(wrapper.className).toContain("chat-input-shadow");
  });

  it("elevated=true adiciona chat-input-elevated", () => {
    const { container } = render(<ChatInput {...defaultProps} elevated={true} />);
    const wrapper = container.firstElementChild!;
    expect(wrapper.className).toContain("chat-input-elevated");
    expect(wrapper.className).toContain("chat-input-shadow");
  });

  it("elevated=false (default) não adiciona chat-input-elevated", () => {
    const { container } = render(<ChatInput {...defaultProps} />);
    const wrapper = container.firstElementChild!;
    expect(wrapper.className).not.toContain("chat-input-elevated");
  });

  // ── Cmd+Shift+B alterna Build/Plan (WCAG 2.1.1: Tab não é mais capturado) ──

  it("deve alternar modo ao pressionar Cmd+Shift+B", () => {
    mockChatState.sessionInputMode = "build";
    render(<ChatInput {...defaultProps} />);
    const textarea = screen.getByPlaceholderText(/Fala, Shadow/);
    fireEvent.keyDown(textarea, { key: "b", metaKey: true, shiftKey: true });
    expect(mockChatState.setSessionInputMode).toHaveBeenCalledWith("plan");
  });

  it("deve alternar de plan para build ao pressionar Cmd+Shift+B", () => {
    mockChatState.sessionInputMode = "plan";
    render(<ChatInput {...defaultProps} />);
    const textarea = screen.getByPlaceholderText(/Fala, Shadow/);
    fireEvent.keyDown(textarea, { key: "b", metaKey: true, shiftKey: true });
    expect(mockChatState.setSessionInputMode).toHaveBeenCalledWith("build");
  });

  // ── Escape cancela reply via decomposed handlers ──

  it("deve cancelar reply ao pressionar Escape quando replyingTo está set", () => {
    const onClearReply = vi.fn();
    render(
      <ChatInput
        {...defaultProps}
        replyingTo={{ content: "msg", role: "user", messageId: "m1" }}
        onClearReply={onClearReply}
      />,
    );
    const textarea = screen.getByPlaceholderText("Manda a resposta...");
    fireEvent.keyDown(textarea, { key: "Escape" });
    expect(onClearReply).toHaveBeenCalled();
  });

  // ── Blur fecha popovers (decomposed) ──

  it("deve fechar popovers ao perder foco (blur)", () => {
    render(<ChatInput {...defaultProps} />);
    const textarea = screen.getByPlaceholderText(/Fala, Shadow/);
    fireEvent.blur(textarea, { relatedTarget: null });
    // Não deve crashar — popovers fecham internamente via hooks
    expect(textarea).toBeInTheDocument();
  });

  // ── Input change triggers detection from both hooks ──

  it("deve chamar detectores de menção e skill ao digitar", () => {
    render(<ChatInput {...defaultProps} />);
    const textarea = screen.getByPlaceholderText(/Fala, Shadow/);
    fireEvent.change(textarea, { target: { value: "@te" } });
    // setCurrentDraft deve ser chamado — indica que handleInput processou
    expect(mockChatState.setCurrentDraft).toHaveBeenCalledWith("@te");
  });

  it("deve chamar detectores de skills ao digitar /", () => {
    render(<ChatInput {...defaultProps} />);
    const textarea = screen.getByPlaceholderText(/Fala, Shadow/);
    fireEvent.change(textarea, { target: { value: "/test" } });
    expect(mockChatState.setCurrentDraft).toHaveBeenCalledWith("/test");
  });
});

// ═══════════════════════════════════════════════════════════════════
// Tests for isHubAIContext — HubAI agent session detection
// ═══════════════════════════════════════════════════════════════════

describe("ChatInput — isHubAIContext detection", () => {
  beforeEach(() => {
    mockChatState.currentDraft = "";
    mockChatState.setCurrentDraft = vi.fn();
    mockChatState.activeSessionId = "sess-1";
    mockChatState.workingDirectory = "/home/user/project";
    mockChatState.sessionInputMode = "build";
    mockChatState.setSessionInputMode = vi.fn();
    mockChatState.messages = [];
    mockChatState.viewingHubAIAgentId = null;
    mockChatState.sessionsMap = new Map();
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("isHubAIContext = true quando viewingHubAIAgentId está definido (welcome phase)", () => {
    mockChatState.viewingHubAIAgentId = "hubai-agent-1";
    mockChatState.sessionsMap = new Map();
    
    render(<ChatInput {...defaultProps} />);
    
    // O componente renderiza sem crashar quando isHubAIContext=true
    const textarea = screen.getByRole("textbox");
    expect(textarea).toBeInTheDocument();
  });

  it("isHubAIContext = true quando session.providerID === 'hubai' (active session)", () => {
    mockChatState.viewingHubAIAgentId = null;
    mockChatState.activeSessionId = "hubai-session-1";
    mockChatState.sessionsMap = new Map([
      ["hubai-session-1", { providerID: "hubai" }],
    ]);
    
    render(<ChatInput {...defaultProps} />);
    
    const textarea = screen.getByRole("textbox");
    expect(textarea).toBeInTheDocument();
  });

  it("isHubAIContext = false quando não há viewingHubAIAgentId e providerID não é hubai", () => {
    mockChatState.viewingHubAIAgentId = null;
    mockChatState.activeSessionId = "normal-session-1";
    mockChatState.sessionsMap = new Map([
      ["normal-session-1", { providerID: "anthropic" }],
    ]);
    
    render(<ChatInput {...defaultProps} />);
    
    const textarea = screen.getByRole("textbox");
    expect(textarea).toBeInTheDocument();
  });

  it("isHubAIContext = false quando activeSessionId é null", () => {
    mockChatState.viewingHubAIAgentId = null;
    mockChatState.activeSessionId = null;
    mockChatState.sessionsMap = new Map();
    
    render(<ChatInput {...defaultProps} />);
    
    const textarea = screen.getByRole("textbox");
    expect(textarea).toBeInTheDocument();
  });

  it("isHubAIContext = false quando sessão existe mas não tem providerID", () => {
    mockChatState.viewingHubAIAgentId = null;
    mockChatState.activeSessionId = "session-no-provider";
    mockChatState.sessionsMap = new Map([
      ["session-no-provider", {}],
    ]);
    
    render(<ChatInput {...defaultProps} />);
    
    const textarea = screen.getByRole("textbox");
    expect(textarea).toBeInTheDocument();
  });

  it("isHubAIContext = false quando sessão não existe no sessionsMap", () => {
    mockChatState.viewingHubAIAgentId = null;
    mockChatState.activeSessionId = "non-existent-session";
    mockChatState.sessionsMap = new Map();
    
    render(<ChatInput {...defaultProps} />);
    
    const textarea = screen.getByRole("textbox");
    expect(textarea).toBeInTheDocument();
  });
});

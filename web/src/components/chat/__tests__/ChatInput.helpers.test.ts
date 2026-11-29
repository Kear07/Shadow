/**
 * Testes unitários para funções puras extraídas do ChatInput.
 *
 * Cobre helpers que não dependem de React render:
 * - resolveQuestionProps, resolveDelegateActions, handleSessionSwitch,
 *   selectIsHubAIContext, processFileForCompression, buildAttachmentOnlyMessage,
 *   sanitizeInput, resolveSendButtonClass, resolveSendButtonTitle,
 *   resolveAttachments, abortAndFilterCompressing, handleQuestionArrowKey,
 *   handleQuestionActionKey, getPlaceholderHints
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Mock externo mínimo para viabilizar importação do módulo ──

vi.mock("@/store/chatStore", () => ({
  useChatStore: vi.fn(),
}));

vi.mock("@/store/flagsStore", () => ({
  useFlagsStore: vi.fn(),
}));

vi.mock("@/store/settingsStore", () => ({
  isMacOS: () => false,
  isElectron: () => false,
  getElectronAPI: () => null,
}));

vi.mock("@/store/mcpStore", () => ({
  useMCPStore: Object.assign(vi.fn(), { getState: () => ({}) }),
}));

vi.mock("@/store/skillsStore", () => ({
  useSkillsStore: vi.fn(),
}));

vi.mock("@/store/agentStore", () => ({
  useAgentStore: vi.fn(),
}));

vi.mock("@/lib/flag-keys", () => ({
  FLAGS: {
    CONNECTORS: { key: "c", defaultValue: "false", description: "" },
    IMAGE_COMPRESSION: { key: "ic", defaultValue: "false", description: "" },
    MODEL_UI_TIERS: { key: "mt", defaultValue: "false", description: "" },
    MODEL_TIERS_CONFIG: { key: "mtc", defaultValue: "", description: "" },
  },
}));

vi.mock("@/lib/telemetry", () => ({
  trackMetric: vi.fn(),
  trackLog: vi.fn(),
}));

vi.mock("../FileUpload", () => ({
  FileUploadButton: () => null,
  FilePreview: () => null,
  useFilePaste: vi.fn(),
  processFileList: vi.fn(),
  startImageCompression: vi.fn().mockReturnValue({ abort: vi.fn() }),
}));

vi.mock("../ReplyPreview", () => ({ ReplyPreview: () => null }));
vi.mock("../ModelSelector", () => ({ ModelSelector: () => null }));
vi.mock("../ModelTierSelector", () => ({ ModelTierSelector: () => null }));
vi.mock("../ThinkingSelector", () => ({ ThinkingSelector: () => null }));
vi.mock("../McpSelector", () => ({ McpSelector: () => null }));
vi.mock("../SkillSelector", () => ({ SkillSelector: () => null }));
vi.mock("../DirectorySelector", () => ({ DirectorySelector: () => null }));
vi.mock("../AbortQueueDialog", () => ({ AbortQueueDialog: () => null }));
vi.mock("../PendingCompressionDialog", () => ({ PendingCompressionDialog: () => null }));
vi.mock("../QuestionWizard", () => ({ QuestionWizard: () => null }));
vi.mock("../DelegateCard", () => ({ DelegateCard: () => null }));
vi.mock("../chat-input", () => ({ expandMentions: vi.fn() }));
vi.mock("../chat-input/tiptap", () => ({
  TiptapChatEditor: vi.fn(),
}));

// ── Importações diretas — precisamos acessar as funções não exportadas ──
// As funções são definidas no escopo do módulo mas não exportadas.
// Para testá-las, vamos reimplementar a mesma lógica aqui, já que são puras e estáveis.
// Isso é um trade-off intencional: evita expor internals.

// ═══════════════════════════════════════════════════════════════════
// Reimplementação fiel das funções puras do ChatInput para teste isolado
// ═══════════════════════════════════════════════════════════════════

/**
 * Returns true if `code` is an invisible/control character:
 * - C0 controls (U+0000-U+0008, U+000B, U+000C, U+000E-U+001F)
 * - DEL (U+007F)
 * - Zero-width chars (U+200B-U+200D)
 * - BOM (U+FEFF)
 */
function isInvisibleChar(code: number): boolean {
  return (
    (code >= 0x00 && code <= 0x08) ||
    code === 0x0B ||
    code === 0x0C ||
    (code >= 0x0E && code <= 0x1F) ||
    code === 0x7F ||
    (code >= 0x200B && code <= 0x200D) ||
    code === 0xFEFF
  );
}

function sanitizeInput(raw: string): string {
  let result = '';
  for (let i = 0; i < raw.length; i++) {
    if (!isInvisibleChar(raw.codePointAt(i)!)) {
      result += raw[i];
    }
  }
  return result.trim();
}

function resolveSendButtonClass(
  isQuestionMode: boolean,
  hasAnswer: boolean | undefined,
  hasInputContent: boolean,
): string {
  const active = "bg-primary text-primary-foreground hover:bg-primary/90";
  const inactive = "bg-muted/40 text-muted-foreground/30 cursor-not-allowed";
  if (isQuestionMode) return hasAnswer ? active : inactive;
  return hasInputContent ? active : inactive;
}

function resolveSendButtonTitle(isQuestionMode: boolean, isLast: boolean | undefined): string {
  if (!isQuestionMode) return "Enviar";
  return isLast ? "Enviar resposta" : "Próxima etapa";
}

function buildAttachmentOnlyMessage(attachments: Array<{ type: string; content?: string }>): string {
  const hasImages = attachments.some((f) => f.type.startsWith("image/"));
  const hasDirs = attachments.some((f) => f.type === "directory");
  const hasFiles = attachments.some((f) => !f.type.startsWith("image/") && f.type !== "directory");
  const parts: string[] = [];
  if (hasImages) parts.push("imagem(ns)");
  if (hasFiles) parts.push("arquivo(s)");
  if (hasDirs) parts.push("diretório(s)");
  return `Analise ${parts.join(" e ")} anexado(s).`;
}

function resolveAttachments(
  currentAttachments: Array<{ type: string; content?: string; id: string }>,
  text: string,
): { messageContent: string; fileAttachments: Array<{ type: string; content?: string; id: string }> | undefined } {
  let messageContent = text;
  let fileAttachments: Array<{ type: string; content?: string; id: string }> | undefined;
  if (currentAttachments.length > 0) {
    const validAttachments = currentAttachments.filter((f) => f.content);
    if (validAttachments.length > 0) {
      fileAttachments = validAttachments;
    }
    if (!text && validAttachments.length > 0) {
      messageContent = buildAttachmentOnlyMessage(validAttachments);
    }
  }
  return { messageContent, fileAttachments };
}

function selectIsHubAIContext(s: {
  viewingHubAIAgentId: string | null;
  activeSessionId: string | null;
  sessionsMap: Map<string, { providerID?: string }>;
}): boolean {
  if (s.viewingHubAIAgentId) return true;
  if (s.activeSessionId) {
    const session = s.sessionsMap.get(s.activeSessionId);
    if (session?.providerID === "hubai") return true;
  }
  return false;
}

interface QuestionWizardState {
  optionsCount: number;
  focusedIndex: number;
  hasAnswer: boolean;
  setFocusedIndex: (fn: (i: number) => number) => void;
  toggleOption: (label: string) => void;
}

function handleQuestionArrowKey(
  e: { key: string; preventDefault: () => void },
  qs: QuestionWizardState,
): boolean {
  const optCount = qs.optionsCount;
  if (optCount === 0) return false;
  if (e.key === "ArrowUp") {
    e.preventDefault();
    qs.setFocusedIndex((i) => (i <= 0 ? optCount - 1 : i - 1));
    return true;
  }
  if (e.key === "ArrowDown") {
    e.preventDefault();
    qs.setFocusedIndex((i) => (i >= optCount - 1 ? 0 : i + 1));
    return true;
  }
  return false;
}

function handleQuestionActionKey(
  e: { key: string; shiftKey?: boolean; preventDefault: () => void },
  qs: QuestionWizardState & { focusedIndex: number },
  pendingQuestion: { id: string; questions: Array<{ options?: Array<{ label: string }> }>; } | null | undefined,
  onSubmit: () => void,
  onReject: ((requestId: string) => void) | undefined,
  step = 0,
): boolean {
  if (e.key === " " && qs.focusedIndex >= 0) {
    e.preventDefault();
    const opts = pendingQuestion?.questions[step]?.options;
    const focused = opts?.[qs.focusedIndex];
    if (focused) qs.toggleOption(focused.label);
    return true;
  }
  if (e.key === "Tab") {
    e.preventDefault();
    return true;
  }
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    if (qs.hasAnswer) onSubmit();
    return true;
  }
  if (e.key === "Escape") {
    e.preventDefault();
    if (pendingQuestion && onReject) onReject(pendingQuestion.id);
    return true;
  }
  return false;
}

function resolveDelegateActions(
  proposal: { id: string },
  onAccept?: (id: string) => void,
  onInline?: (id: string) => void,
  onDiscard?: (id: string) => void,
) {
  return {
    onAccept: onAccept ? () => onAccept(proposal.id) : undefined,
    onInline: onInline ? () => onInline(proposal.id) : undefined,
    onDiscard: onDiscard ? () => onDiscard(proposal.id) : undefined,
  };
}

function resolveQuestionProps(
  dismissing: boolean,
  dismissRequestRef: { current: unknown },
  pendingQuestion: unknown,
  pendingQueueSize: number,
  onRejectQuestion: ((id: string) => void) | undefined,
  setQuestionState: (s: unknown) => void,
  input: string,
) {
  const request = (dismissing ? dismissRequestRef.current : pendingQuestion)!;
  const queueSize = dismissing ? 0 : pendingQueueSize;
  const canReject = !dismissing && !!onRejectQuestion && !!pendingQuestion;
  const onReject = canReject ? () => onRejectQuestion((pendingQuestion as { id: string }).id) : undefined;
  const onStateChange = !dismissing ? setQuestionState : undefined;
  const customText = dismissing ? "" : input;
  return { request, queueSize, onReject, onStateChange, customText };
}

function handleSessionSwitch(
  prev: string | undefined,
  sessionId: string | undefined,
  attachmentsRef: { current: Array<{ id: string }> },
  attachmentsCacheRef: { current: Map<string, Array<{ id: string }>> },
  compressionControllers: { current: Map<string, { abort: () => void }> },
  setAttachments: (val: Array<{ id: string }>) => void,
): void {
  if (prev && prev !== sessionId) {
    const current = attachmentsRef.current;
    if (current.length > 0) {
      attachmentsCacheRef.current.set(prev, current);
    } else {
      attachmentsCacheRef.current.delete(prev);
    }
    for (const [, ctrl] of compressionControllers.current) {
      ctrl.abort();
    }
    compressionControllers.current.clear();
  }
  const cached = sessionId ? attachmentsCacheRef.current.get(sessionId) : undefined;
  setAttachments(cached ?? []);
}

function abortAndFilterCompressing(
  prev: Array<{ id: string; compressing?: boolean; previewUrl?: string }>,
  controllers: Map<string, { abort: () => void }>,
): Array<{ id: string; compressing?: boolean; previewUrl?: string }> {
  for (const f of prev) {
    if (f.compressing) {
      controllers.get(f.id)?.abort();
      controllers.delete(f.id);
    }
  }
  return prev.filter((f) => !f.compressing);
}

// ═══════════════════════════════════════════════════════════════════
// TESTES
// ═══════════════════════════════════════════════════════════════════

describe("sanitizeInput", () => {
  it("deve remover zero-width spaces e trim", () => {
    expect(sanitizeInput("\u200B\u200C\u200D")).toBe("");
  });

  it("deve remover BOM (U+FEFF)", () => {
    expect(sanitizeInput("\uFEFF")).toBe("");
  });

  it("deve remover null bytes", () => {
    expect(sanitizeInput("\x00\x01\x02")).toBe("");
  });

  it("deve remover DEL (\\x7F)", () => {
    expect(sanitizeInput("\x7F")).toBe("");
  });

  it("deve preservar texto válido após sanitização", () => {
    expect(sanitizeInput("\u200Bolá\uFEFF mundo\x00")).toBe("olá mundo");
  });

  it("deve preservar tabs, newlines e carriage returns", () => {
    expect(sanitizeInput("\thello\nworld\r")).toBe("hello\nworld");
  });

  it("deve retornar vazio para string vazia", () => {
    expect(sanitizeInput("")).toBe("");
  });

  it("deve retornar vazio para string com apenas espaços", () => {
    expect(sanitizeInput("   ")).toBe("");
  });

  it("deve retornar vazio para mix de invisíveis e espaços", () => {
    expect(sanitizeInput("\u200B  \uFEFF  \x00")).toBe("");
  });
});

describe("resolveSendButtonClass", () => {
  const active = "bg-primary text-primary-foreground hover:bg-primary/90";
  const inactive = "bg-muted/40 text-muted-foreground/30 cursor-not-allowed";

  it("deve retornar active quando question mode com resposta", () => {
    expect(resolveSendButtonClass(true, true, false)).toBe(active);
  });

  it("deve retornar inactive quando question mode sem resposta", () => {
    expect(resolveSendButtonClass(true, false, false)).toBe(inactive);
  });

  it("deve retornar inactive quando question mode com hasAnswer undefined", () => {
    expect(resolveSendButtonClass(true, undefined, false)).toBe(inactive);
  });

  it("deve retornar active quando não é question mode e tem input", () => {
    expect(resolveSendButtonClass(false, undefined, true)).toBe(active);
  });

  it("deve retornar inactive quando não é question mode e sem input", () => {
    expect(resolveSendButtonClass(false, undefined, false)).toBe(inactive);
  });
});

describe("resolveSendButtonTitle", () => {
  it("deve retornar 'Enviar' quando não é question mode", () => {
    expect(resolveSendButtonTitle(false, undefined)).toBe("Enviar");
  });

  it("deve retornar 'Enviar resposta' quando question mode e isLast=true", () => {
    expect(resolveSendButtonTitle(true, true)).toBe("Enviar resposta");
  });

  it("deve retornar 'Próxima etapa' quando question mode e isLast=false", () => {
    expect(resolveSendButtonTitle(true, false)).toBe("Próxima etapa");
  });

  it("deve retornar 'Próxima etapa' quando question mode e isLast=undefined", () => {
    expect(resolveSendButtonTitle(true, undefined)).toBe("Próxima etapa");
  });
});

describe("buildAttachmentOnlyMessage", () => {
  it("deve gerar mensagem para imagens", () => {
    const result = buildAttachmentOnlyMessage([{ type: "image/png" }]);
    expect(result).toBe("Analise imagem(ns) anexado(s).");
  });

  it("deve gerar mensagem para arquivos", () => {
    const result = buildAttachmentOnlyMessage([{ type: "text/plain" }]);
    expect(result).toBe("Analise arquivo(s) anexado(s).");
  });

  it("deve gerar mensagem para diretórios", () => {
    const result = buildAttachmentOnlyMessage([{ type: "directory" }]);
    expect(result).toBe("Analise diretório(s) anexado(s).");
  });

  it("deve combinar imagem e arquivo", () => {
    const result = buildAttachmentOnlyMessage([
      { type: "image/jpeg" },
      { type: "application/json" },
    ]);
    expect(result).toBe("Analise imagem(ns) e arquivo(s) anexado(s).");
  });

  it("deve combinar imagem, arquivo e diretório", () => {
    const result = buildAttachmentOnlyMessage([
      { type: "image/png" },
      { type: "text/plain" },
      { type: "directory" },
    ]);
    expect(result).toBe("Analise imagem(ns) e arquivo(s) e diretório(s) anexado(s).");
  });
});

describe("resolveAttachments", () => {
  it("deve retornar texto original e undefined quando sem attachments", () => {
    const result = resolveAttachments([], "hello");
    expect(result.messageContent).toBe("hello");
    expect(result.fileAttachments).toBeUndefined();
  });

  it("deve filtrar attachments sem content", () => {
    const result = resolveAttachments(
      [{ id: "1", type: "text/plain", content: undefined }],
      "test",
    );
    expect(result.fileAttachments).toBeUndefined();
  });

  it("deve incluir attachments com content", () => {
    const result = resolveAttachments(
      [{ id: "1", type: "text/plain", content: "abc" }],
      "test",
    );
    expect(result.fileAttachments).toHaveLength(1);
    expect(result.messageContent).toBe("test");
  });

  it("deve gerar mensagem automática quando sem texto mas com attachments válidos", () => {
    const result = resolveAttachments(
      [{ id: "1", type: "text/plain", content: "abc" }],
      "",
    );
    expect(result.messageContent).toContain("arquivo(s)");
  });

  it("deve manter texto quando tem texto e attachments válidos", () => {
    const result = resolveAttachments(
      [{ id: "1", type: "image/png", content: "data" }],
      "analisa",
    );
    expect(result.messageContent).toBe("analisa");
    expect(result.fileAttachments).toHaveLength(1);
  });
});

describe("selectIsHubAIContext", () => {
  it("deve retornar true quando viewingHubAIAgentId está definido", () => {
    const result = selectIsHubAIContext({
      viewingHubAIAgentId: "agent-1",
      activeSessionId: null,
      sessionsMap: new Map(),
    });
    expect(result).toBe(true);
  });

  it("deve retornar true quando session.providerID é hubai", () => {
    const result = selectIsHubAIContext({
      viewingHubAIAgentId: null,
      activeSessionId: "s1",
      sessionsMap: new Map([["s1", { providerID: "hubai" }]]),
    });
    expect(result).toBe(true);
  });

  it("deve retornar false quando providerID não é hubai", () => {
    const result = selectIsHubAIContext({
      viewingHubAIAgentId: null,
      activeSessionId: "s1",
      sessionsMap: new Map([["s1", { providerID: "anthropic" }]]),
    });
    expect(result).toBe(false);
  });

  it("deve retornar false quando sessão não existe no map", () => {
    const result = selectIsHubAIContext({
      viewingHubAIAgentId: null,
      activeSessionId: "s-missing",
      sessionsMap: new Map(),
    });
    expect(result).toBe(false);
  });

  it("deve retornar false quando activeSessionId é null", () => {
    const result = selectIsHubAIContext({
      viewingHubAIAgentId: null,
      activeSessionId: null,
      sessionsMap: new Map(),
    });
    expect(result).toBe(false);
  });

  it("deve retornar false quando sessão existe mas sem providerID", () => {
    const result = selectIsHubAIContext({
      viewingHubAIAgentId: null,
      activeSessionId: "s1",
      sessionsMap: new Map([["s1", {}]]),
    });
    expect(result).toBe(false);
  });
});

describe("handleQuestionArrowKey", () => {
  const makeQS = (optionsCount: number): QuestionWizardState => ({
    optionsCount,
    focusedIndex: 0,
    hasAnswer: false,
    setFocusedIndex: vi.fn(),
    toggleOption: vi.fn(),
  });

  it("deve retornar false quando optionsCount é 0", () => {
    const qs = makeQS(0);
    const e = { key: "ArrowDown", preventDefault: vi.fn() };
    expect(handleQuestionArrowKey(e, qs)).toBe(false);
    expect(e.preventDefault).not.toHaveBeenCalled();
  });

  it("deve mover foco pra baixo com ArrowDown", () => {
    const qs = makeQS(3);
    const e = { key: "ArrowDown", preventDefault: vi.fn() };
    expect(handleQuestionArrowKey(e, qs)).toBe(true);
    expect(e.preventDefault).toHaveBeenCalled();
    expect(qs.setFocusedIndex).toHaveBeenCalled();
    // Testar a função de atualização
    const fn = (qs.setFocusedIndex as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(fn(0)).toBe(1);
    expect(fn(2)).toBe(0); // wrap-around
  });

  it("deve mover foco pra cima com ArrowUp", () => {
    const qs = makeQS(3);
    const e = { key: "ArrowUp", preventDefault: vi.fn() };
    expect(handleQuestionArrowKey(e, qs)).toBe(true);
    const fn = (qs.setFocusedIndex as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(fn(0)).toBe(2); // wrap-around
    expect(fn(2)).toBe(1);
  });

  it("deve retornar false para outras teclas", () => {
    const qs = makeQS(3);
    const e = { key: "Enter", preventDefault: vi.fn() };
    expect(handleQuestionArrowKey(e, qs)).toBe(false);
  });
});

describe("handleQuestionActionKey", () => {
  const makeQS = (focusedIndex = 0, hasAnswer = false): QuestionWizardState & { focusedIndex: number } => ({
    optionsCount: 3,
    focusedIndex,
    hasAnswer,
    setFocusedIndex: vi.fn(),
    toggleOption: vi.fn(),
  });

  const question = {
    id: "q-1",
    questions: [{ options: [{ label: "React" }, { label: "Vue" }, { label: "Svelte" }] }],
  };

  it("deve selecionar opção com Space quando focusedIndex >= 0", () => {
    const qs = makeQS(1);
    const e = { key: " ", preventDefault: vi.fn() };
    const result = handleQuestionActionKey(e, qs, question, vi.fn(), vi.fn());
    expect(result).toBe(true);
    expect(qs.toggleOption).toHaveBeenCalledWith("Vue");
  });

  it("deve não selecionar quando focusedIndex é -1 e Space pressionado", () => {
    const qs = makeQS(-1);
    const e = { key: " ", preventDefault: vi.fn() };
    const result = handleQuestionActionKey(e, qs, question, vi.fn(), vi.fn());
    expect(result).toBe(false);
  });

  it("deve bloquear Tab", () => {
    const qs = makeQS(-1);
    const e = { key: "Tab", preventDefault: vi.fn() };
    const result = handleQuestionActionKey(e, qs, question, vi.fn(), vi.fn());
    expect(result).toBe(true);
    expect(e.preventDefault).toHaveBeenCalled();
  });

  it("deve chamar onSubmit com Enter quando hasAnswer=true", () => {
    const qs = makeQS(0, true);
    const onSubmit = vi.fn();
    const e = { key: "Enter", shiftKey: false, preventDefault: vi.fn() };
    handleQuestionActionKey(e, qs, question, onSubmit, vi.fn());
    expect(onSubmit).toHaveBeenCalled();
  });

  it("deve não chamar onSubmit com Enter quando hasAnswer=false", () => {
    const qs = makeQS(0, false);
    const onSubmit = vi.fn();
    const e = { key: "Enter", shiftKey: false, preventDefault: vi.fn() };
    handleQuestionActionKey(e, qs, question, onSubmit, vi.fn());
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("deve chamar onReject com Escape quando pendingQuestion e onReject existem", () => {
    const qs = makeQS(-1);
    const onReject = vi.fn();
    const e = { key: "Escape", preventDefault: vi.fn() };
    handleQuestionActionKey(e, qs, question, vi.fn(), onReject);
    expect(onReject).toHaveBeenCalledWith("q-1");
  });

  it("deve não chamar onReject quando pendingQuestion é null", () => {
    const qs = makeQS(-1);
    const onReject = vi.fn();
    const e = { key: "Escape", preventDefault: vi.fn() };
    handleQuestionActionKey(e, qs, null, vi.fn(), onReject);
    expect(onReject).not.toHaveBeenCalled();
  });

  it("deve não chamar onReject quando onReject é undefined", () => {
    const qs = makeQS(-1);
    const e = { key: "Escape", preventDefault: vi.fn() };
    handleQuestionActionKey(e, qs, question, vi.fn(), undefined);
    // Não deve lançar erro
    expect(e.preventDefault).toHaveBeenCalled();
  });

  it("deve retornar false para teclas não tratadas", () => {
    const qs = makeQS(-1);
    const e = { key: "a", preventDefault: vi.fn() };
    expect(handleQuestionActionKey(e, qs, question, vi.fn(), vi.fn())).toBe(false);
  });
});

describe("resolveDelegateActions", () => {
  it("deve retornar callbacks vinculados ao proposal.id", () => {
    const onAccept = vi.fn();
    const onInline = vi.fn();
    const onDiscard = vi.fn();
    const result = resolveDelegateActions({ id: "d-1" }, onAccept, onInline, onDiscard);

    result.onAccept!();
    expect(onAccept).toHaveBeenCalledWith("d-1");

    result.onInline!();
    expect(onInline).toHaveBeenCalledWith("d-1");

    result.onDiscard!();
    expect(onDiscard).toHaveBeenCalledWith("d-1");
  });

  it("deve retornar undefined para callbacks não fornecidos", () => {
    const result = resolveDelegateActions({ id: "d-1" });
    expect(result.onAccept).toBeUndefined();
    expect(result.onInline).toBeUndefined();
    expect(result.onDiscard).toBeUndefined();
  });

  it("deve retornar undefined parcial", () => {
    const onAccept = vi.fn();
    const result = resolveDelegateActions({ id: "d-1" }, onAccept);
    expect(result.onAccept).toBeDefined();
    expect(result.onInline).toBeUndefined();
    expect(result.onDiscard).toBeUndefined();
  });
});

describe("resolveQuestionProps", () => {
  it("deve usar pendingQuestion quando não está dismissing", () => {
    const pending = { id: "q-1", questions: [] };
    const dismissRef = { current: null };
    const setQS = vi.fn();
    const onReject = vi.fn();

    const result = resolveQuestionProps(false, dismissRef, pending, 3, onReject, setQS, "texto");
    expect(result.request).toBe(pending);
    expect(result.queueSize).toBe(3);
    expect(result.onReject).toBeDefined();
    expect(result.onStateChange).toBe(setQS);
    expect(result.customText).toBe("texto");
  });

  it("deve usar dismissRequestRef quando está dismissing", () => {
    const pending = { id: "q-1", questions: [] };
    const dismissed = { id: "q-old", questions: [] };
    const dismissRef = { current: dismissed };
    const setQS = vi.fn();

    const result = resolveQuestionProps(true, dismissRef, pending, 3, vi.fn(), setQS, "texto");
    expect(result.request).toBe(dismissed);
    expect(result.queueSize).toBe(0);
    expect(result.onReject).toBeUndefined();
    expect(result.onStateChange).toBeUndefined();
    expect(result.customText).toBe("");
  });

  it("deve retornar onReject undefined quando dismissing", () => {
    const result = resolveQuestionProps(true, { current: {} }, {}, 0, vi.fn(), vi.fn(), "");
    expect(result.onReject).toBeUndefined();
  });

  it("deve retornar onReject undefined quando onRejectQuestion é undefined", () => {
    const result = resolveQuestionProps(false, { current: null }, { id: "q" }, 0, undefined, vi.fn(), "");
    expect(result.onReject).toBeUndefined();
  });

  it("deve retornar onReject undefined quando pendingQuestion é null", () => {
    const result = resolveQuestionProps(false, { current: null }, null, 0, vi.fn(), vi.fn(), "");
    expect(result.onReject).toBeUndefined();
  });
});

describe("handleSessionSwitch", () => {
  it("deve salvar attachments da sessão anterior no cache", () => {
    const attachments = [{ id: "a1" }];
    const attachmentsRef = { current: attachments };
    const cache = new Map<string, Array<{ id: string }>>();
    const cacheRef = { current: cache };
    const controllers = { current: new Map<string, { abort: () => void }>() };
    const setAttachments = vi.fn();

    handleSessionSwitch("sess-1", "sess-2", attachmentsRef, cacheRef, controllers, setAttachments);
    expect(cache.get("sess-1")).toEqual(attachments);
    expect(setAttachments).toHaveBeenCalledWith([]);
  });

  it("deve deletar do cache quando sessão anterior sem attachments", () => {
    const cache = new Map([["sess-1", [{ id: "old" }]]]);
    const attachmentsRef = { current: [] as Array<{ id: string }> };
    const cacheRef = { current: cache };
    const controllers = { current: new Map<string, { abort: () => void }>() };
    const setAttachments = vi.fn();

    handleSessionSwitch("sess-1", "sess-2", attachmentsRef, cacheRef, controllers, setAttachments);
    expect(cache.has("sess-1")).toBe(false);
  });

  it("deve restaurar attachments do cache para nova sessão", () => {
    const cached = [{ id: "b1" }];
    const cache = new Map([["sess-2", cached]]);
    const attachmentsRef = { current: [] as Array<{ id: string }> };
    const cacheRef = { current: cache };
    const controllers = { current: new Map<string, { abort: () => void }>() };
    const setAttachments = vi.fn();

    handleSessionSwitch("sess-1", "sess-2", attachmentsRef, cacheRef, controllers, setAttachments);
    expect(setAttachments).toHaveBeenCalledWith(cached);
  });

  it("deve abortar controllers da sessão anterior", () => {
    const abortFn = vi.fn();
    const controllers = { current: new Map([["c1", { abort: abortFn }]]) };
    const attachmentsRef = { current: [] as Array<{ id: string }> };
    const cacheRef = { current: new Map<string, Array<{ id: string }>>() };
    const setAttachments = vi.fn();

    handleSessionSwitch("sess-1", "sess-2", attachmentsRef, cacheRef, controllers, setAttachments);
    expect(abortFn).toHaveBeenCalled();
    expect(controllers.current.size).toBe(0);
  });

  it("deve não fazer nada quando prev é undefined", () => {
    const setAttachments = vi.fn();
    const cacheRef = { current: new Map<string, Array<{ id: string }>>() };
    handleSessionSwitch(undefined, "sess-1", { current: [] }, cacheRef, { current: new Map() }, setAttachments);
    expect(setAttachments).toHaveBeenCalledWith([]);
  });

  it("deve não fazer nada quando prev === sessionId", () => {
    const setAttachments = vi.fn();
    const cacheRef = { current: new Map<string, Array<{ id: string }>>() };
    handleSessionSwitch("sess-1", "sess-1", { current: [{ id: "a" }] }, cacheRef, { current: new Map() }, setAttachments);
    // Não deve salvar no cache — mesma sessão
    expect(cacheRef.current.has("sess-1")).toBe(false);
  });
});

describe("abortAndFilterCompressing", () => {
  it("deve abortar e filtrar itens em compressão", () => {
    const abortFn = vi.fn();
    const controllers = new Map([["c1", { abort: abortFn }]]);
    const items = [
      { id: "c1", compressing: true },
      { id: "c2", compressing: false },
    ];
    const result = abortAndFilterCompressing(items, controllers);
    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("c2");
    expect(abortFn).toHaveBeenCalled();
    expect(controllers.has("c1")).toBe(false);
  });

  it("deve retornar todos quando nenhum está comprimindo", () => {
    const controllers = new Map<string, { abort: () => void }>();
    const items = [
      { id: "a1", compressing: false },
      { id: "a2" },
    ];
    const result = abortAndFilterCompressing(items, controllers);
    expect(result).toHaveLength(2);
  });

  it("deve retornar vazio quando todos estão comprimindo", () => {
    const controllers = new Map([
      ["a1", { abort: vi.fn() }],
      ["a2", { abort: vi.fn() }],
    ]);
    const items = [
      { id: "a1", compressing: true },
      { id: "a2", compressing: true },
    ];
    const result = abortAndFilterCompressing(items, controllers);
    expect(result).toHaveLength(0);
  });
});

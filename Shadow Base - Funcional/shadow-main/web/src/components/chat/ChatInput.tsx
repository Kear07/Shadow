"use client";

import { useState, useRef, useCallback, useEffect, useMemo, memo } from "react";
import { cn } from "@/lib/utils";
import { IconButton, ChatInputShell, ChatInputBar } from "@/design-system";
import { useChatStore } from "@/store/chatStore";
import { useFlagsStore } from "@/store/flagsStore";
import { FLAGS } from "@/lib/flag-keys";
import { isMacOS, isElectron, getElectronAPI } from "@/store/settingsStore";
import { ReplyPreview } from "./ReplyPreview";
import { ModelSelector } from "./ModelSelector";
import { ModelTierSelector } from "./ModelTierSelector";
import { ThinkingSelector } from "./ThinkingSelector";
import { McpSelector } from "./McpSelector";
import { SkillSelector } from "./SkillSelector";
import { DirectorySelector } from "./DirectorySelector";
import { FileUploadButton, FilePreview, useFilePaste, processFileList, startImageCompression } from "./FileUpload";
import { AbortQueueDialog } from "./AbortQueueDialog";
import { PendingCompressionDialog } from "./PendingCompressionDialog";
import { QuestionWizard, type QuestionWizardState } from "./QuestionWizard";
import { DelegateCard } from "./DelegateCard";
import type { FileAttachment, ReplyReference, QuestionRequest, DelegateProposal } from "@shadow/shared";
import {
  ArrowUp,
  ArrowRight,
  Send,
  Square,
  Hammer,
  ClipboardList,
} from "lucide-react";

// Sub-módulos decompostos
import { expandMentions } from "./chat-input";
import { TiptapChatEditor, type TiptapChatEditorHandle } from "./chat-input/tiptap";
import { trackMetric, trackLog } from "@/lib/telemetry";

// ─── Constantes ─────────────────────────────────────────────────

/** Limite de caracteres no input — evita freeze em regex/reflow com texto gigante (~25k tokens) */
const MAX_INPUT_LENGTH = 100_000;

// ─── Extracted sub-components (reduce cognitive complexity of ChatInput JSX) ──

/** Selectors bar rendered above the input (MCP, Skills, Directory, Model, Thinking) */
function SelectorsBar({ isConnectorsEnabled, isModelTiersEnabled, hasTierConfig }: Readonly<{
  isConnectorsEnabled: boolean; isModelTiersEnabled: boolean; hasTierConfig: boolean;
}>) {
  return (
    <div className="mb-1 flex flex-wrap items-center gap-1.5">
      {!isConnectorsEnabled && <McpSelector />}
      <SkillSelector />
      <DirectorySelector />
      <div className="flex-1 min-w-[2rem]" />
      <div className="flex items-center gap-1.5">
        <ThinkingSelector />
        {isModelTiersEnabled && hasTierConfig ? <ModelTierSelector /> : <ModelSelector />}
      </div>
    </div>
  );
}

/** Resolves the send button class name based on current mode */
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

/** Resolves the send button icon based on current mode */
function SendButtonIcon({ isQuestionMode, isLast }: Readonly<{ isQuestionMode: boolean; isLast: boolean | undefined }>) {
  if (!isQuestionMode) return <ArrowUp className="h-4 w-4" strokeWidth={2.5} />;
  return isLast ? <Send className="h-3.5 w-3.5" /> : <ArrowRight className="h-3.5 w-3.5" />;
}

/** Resolves the send button title */
function resolveSendButtonTitle(isQuestionMode: boolean, isLast: boolean | undefined): string {
  if (!isQuestionMode) return "Enviar";
  return isLast ? "Enviar resposta" : "Próxima etapa";
}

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

/** Sanitiza input removendo chars invisíveis antes do trim */
function sanitizeInput(raw: string): string {
  let result = '';
  for (let i = 0; i < raw.length; i++) {
    if (!isInvisibleChar(raw.codePointAt(i) ?? 0)) {
      result += raw[i];
    }
  }
  return result.trim();
}

/** Label do modifier key (⌘ no Mac, Ctrl+ no resto) — reutilizado em placeholders e tooltips */
const MOD_LABEL = typeof window !== "undefined" && isMacOS() ? "⌘" : "Ctrl+";

/** Build a default message when the user sends only attachments (no text). */
function buildAttachmentOnlyMessage(attachments: FileAttachment[]): string {
  const hasImages = attachments.some((f) => f.type.startsWith("image/"));
  const hasDirs = attachments.some((f) => f.type === "directory");
  const hasFiles = attachments.some((f) => !f.type.startsWith("image/") && f.type !== "directory");
  const parts: string[] = [];
  if (hasImages) parts.push("imagem(ns)");
  if (hasFiles) parts.push("arquivo(s)");
  if (hasDirs) parts.push("diretório(s)");
  return `Analise ${parts.join(" e ")} anexado(s).`;
}

/** Dicas rotativas de placeholder para discoverability */
function getPlaceholderHints(): string[] {
  return [
    "Mensagem... (/ para skills, @ para agentes)",
    `Mensagem... (${MOD_LABEL}K para ações rápidas)`,
    "Mensagem... (↑ para navegar no histórico)",
  ];
}
const PLACEHOLDER_DEFAULT = "Fala, Shadow...";
const PLACEHOLDER_REPLY = "Manda a resposta...";

/** Resolve input placeholder based on context */
function resolvePlaceholder(replyingTo: ReplyReference | null, hasMessages: boolean, hints: string[], index: number): string {
  if (replyingTo) return PLACEHOLDER_REPLY;
  if (hasMessages) return hints[index];
  return PLACEHOLDER_DEFAULT;
}

/** Handle hint selection (directory picker) outside the component to reduce complexity. */
async function selectDirectoryViaHint(
  setWorkingDirectory: (dir: string, branch: string | null, isWorktree: boolean) => void,
): Promise<void> {
  if (!isElectron()) {
    const dir =
      typeof window.prompt === "function"
        ? window.prompt("Caminho do diretório de trabalho:")
        : null;
    if (dir) setWorkingDirectory(dir, null, false);
    return;
  }

  const api = getElectronAPI();
  if (!api?.selectDirectory) return;
  const selected = await api.selectDirectory();
  if (!selected) return;
  let branch: string | null = null;
  let isWorktree = false;
  if (api.getGitInfo) {
    const info = await api.getGitInfo(selected);
    branch = info.branch;
    isWorktree = info.isWorktree;
  }
  setWorkingDirectory(selected, branch, isWorktree);
}

/** Resolve attachment processing from raw attachments — pure helper. */
function resolveAttachments(
  currentAttachments: FileAttachment[],
  text: string,
): { messageContent: string; fileAttachments: FileAttachment[] | undefined } {
  let messageContent = text;
  let fileAttachments: FileAttachment[] | undefined;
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

/** Build/Plan mode toggle button — extracted to reduce ChatInput complexity. */
function InputModeToggle({ inputMode, setInputMode, isQuestionMode }: Readonly<{
  inputMode: string; setInputMode: (mode: 'build' | 'plan') => void;
  isQuestionMode: boolean;
}>) {
  if (isQuestionMode) return null;
  return (
    <IconButton
      data-testid="chat-mode-toggle"
      onClick={() => {
        const newMode = inputMode === "build" ? "plan" : "build";
        setInputMode(newMode);
        trackMetric("chat.input_mode_toggled", "count", 1, { new_mode: newMode, trigger: "button" });
      }}
      className={cn(
        "shrink-0 h-7 w-7 rounded-lg",
        inputMode === "build"
          ? "text-warning bg-warning/10 hover:bg-warning/20"
          : "text-success bg-success/10 hover:bg-success/20",
      )}
      title={
        inputMode === "build"
          ? `Modo Build — executa diretamente (${MOD_LABEL}Shift+B para alternar)`
          : `Modo Plan — somente leitura, sem execução (${MOD_LABEL}Shift+B para alternar)`
      }
    >
      {inputMode === "build" ? (
        <Hammer className="h-3.5 w-3.5" />
      ) : (
        <ClipboardList className="h-3.5 w-3.5" />
      )}
    </IconButton>
  );
}

/** Stop/Send button — extracted to reduce ChatInput complexity. */
function StopSendButton({ showStopButton, isQuestionMode, handleStopOrSend, sendButtonDisabled, queueCount, input, attachments, questionState }: Readonly<{
  showStopButton: boolean; isQuestionMode: boolean; handleStopOrSend: () => void;
  sendButtonDisabled: boolean; queueCount: number; input: string;
  attachments: FileAttachment[]; questionState: QuestionWizardState | null;
}>) {
  return (
    <div className="relative shrink-0">
      {showStopButton && !isQuestionMode ? (
        <button // ds-guardrail-ignore
          type="button"
          data-testid="chat-send-btn"
          onClick={handleStopOrSend}
          className="inline-flex items-center justify-center h-7 w-7 rounded-xl cursor-pointer bg-destructive text-primary-foreground hover:brightness-110 hover:shadow-sm active:scale-95 transition-all duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          title={queueCount > 0 ? "Parar (ver opções)" : "Parar"}
        >
          <Square className="h-3 w-3 fill-current" />
        </button>
      ) : (
        <IconButton
          data-testid="chat-send-btn"
          onClick={handleStopOrSend}
          disabled={sendButtonDisabled}
          className={cn(
            "h-7 w-7 rounded-xl",
            resolveSendButtonClass(
              isQuestionMode,
              questionState?.hasAnswer,
              !!sanitizeInput(input) || attachments.length > 0,
            ),
          )}
          title={resolveSendButtonTitle(isQuestionMode, questionState?.isLast)}
        >
          <SendButtonIcon isQuestionMode={isQuestionMode} isLast={questionState?.isLast} />
        </IconButton>
      )}
      {!isQuestionMode && showStopButton && queueCount > 0 && (
        <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-[16px] flex items-center justify-center text-xs font-bold rounded-full bg-warning text-warning-foreground leading-none px-0.5">
          {queueCount}
        </span>
      )}
    </div>
  );
}

/** Abort all in-flight compressions and remove compressing attachments. Returns non-compressing. */
function abortAndFilterCompressing(
  prev: FileAttachment[],
  controllers: Map<string, AbortController>,
): FileAttachment[] {
  let abortedCount = 0;
  for (const f of prev) {
    if (f.compressing) {
      controllers.get(f.id)?.abort();
      controllers.delete(f.id);
      if (f.previewUrl) URL.revokeObjectURL(f.previewUrl);
      abortedCount++;
    }
  }
  if (abortedCount > 0) {
    trackMetric("image.compression_aborted", "count", abortedCount);
  }
  return prev.filter((f) => !f.compressing);
}

/** Save outgoing session attachments and restore incoming session attachments. */
function handleSessionSwitch(
  prev: string | undefined,
  sessionId: string | undefined,
  attachmentsRef: React.RefObject<FileAttachment[]>,
  attachmentsCacheRef: React.RefObject<Map<string, FileAttachment[]>>,
  compressionControllers: React.RefObject<Map<string, AbortController>>,
  setAttachments: React.Dispatch<React.SetStateAction<FileAttachment[]>>,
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

/** Resolve QuestionWizard props from overlay state. */
function resolveQuestionProps(
  dismissing: boolean,
  dismissRequestRef: React.RefObject<QuestionRequest | null>,
  pendingQuestion: QuestionRequest | null | undefined,
  pendingQueueSize: number,
  onRejectQuestion: ((id: string) => void) | undefined,
  setQuestionState: (s: QuestionWizardState | null) => void,
  input: string,
) {
  const request = (dismissing ? dismissRequestRef.current : pendingQuestion)!;
  const queueSize = dismissing ? 0 : pendingQueueSize;
  const canReject = !dismissing && !!onRejectQuestion && !!pendingQuestion;
  const onReject = canReject ? () => onRejectQuestion(pendingQuestion.id) : undefined;
  const onStateChange = !dismissing ? setQuestionState : undefined;
  const customText = dismissing ? "" : input;
  return { request, queueSize, onReject, onStateChange, customText };
}

/** Resolve DelegateCard action callbacks. */
function resolveDelegateActions(
  proposal: DelegateProposal,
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

/** Question wizard + delegate card overlay — extracted for complexity. */
function OverlayCards({ pendingQuestion, dismissingQuestion, dismissRequestRef, pendingQueueSize, onRejectQuestion, setQuestionState, input, handleDismissEnd, pendingDelegate, onAcceptDelegate, onInlineDelegate, onDiscardDelegate }: Readonly<{
  pendingQuestion?: QuestionRequest | null; dismissingQuestion: boolean;
  dismissRequestRef: React.RefObject<QuestionRequest | null>; pendingQueueSize: number;
  onRejectQuestion?: (id: string) => void; setQuestionState: (s: QuestionWizardState | null) => void;
  input: string; handleDismissEnd: () => void;
  pendingDelegate?: DelegateProposal | null;
  onAcceptDelegate?: (id: string) => void; onInlineDelegate?: (id: string) => void; onDiscardDelegate?: (id: string) => void;
}>) {
  const showWizard = !!pendingQuestion || dismissingQuestion;
  const showDelegate = !!pendingDelegate && !pendingQuestion && !dismissingQuestion;

  return (
    <>
      {showWizard && (() => {
        const q = resolveQuestionProps(dismissingQuestion, dismissRequestRef, pendingQuestion, pendingQueueSize, onRejectQuestion, setQuestionState, input);
        return (
          <QuestionWizard
            request={q.request} queueSize={q.queueSize} onReject={q.onReject}
            onStateChange={q.onStateChange} customText={q.customText}
            dismissing={dismissingQuestion} onDismissEnd={handleDismissEnd}
          />
        );
      })()}
      {showDelegate && (() => {
        const d = resolveDelegateActions(pendingDelegate, onAcceptDelegate, onInlineDelegate, onDiscardDelegate);
        return <DelegateCard proposal={pendingDelegate} onAccept={d.onAccept} onInline={d.onInline} onDiscard={d.onDiscard} />;
      })()}
    </>
  );
}

/** Reply, file preview, and selectors area above the input — extracted for complexity. */
function InputPreviews({ replyingTo, isQuestionMode, onClearReply, attachments, handleFileRemove, isConnectorsEnabled, isModelTiersEnabled, hasTierConfig }: Readonly<{
  replyingTo: ReplyReference | null; isQuestionMode: boolean; onClearReply: () => void;
  attachments: FileAttachment[]; handleFileRemove: (id: string) => void;
  isConnectorsEnabled: boolean; isModelTiersEnabled: boolean; hasTierConfig: boolean;
}>) {
  return (
    <>
      {replyingTo && !isQuestionMode && (
        <div className="mb-2">
          <ReplyPreview content={replyingTo.content} role={replyingTo.role} onCancel={onClearReply} />
        </div>
      )}
      {attachments.length > 0 && !isQuestionMode && (
        <div className="mb-2">
          <FilePreview attachments={attachments} onRemove={handleFileRemove} />
        </div>
      )}
      {!isQuestionMode && (
        <SelectorsBar isConnectorsEnabled={isConnectorsEnabled} isModelTiersEnabled={isModelTiersEnabled} hasTierConfig={hasTierConfig} />
      )}
    </>
  );
}

/** Handle arrow key navigation in question mode options. Returns true if handled. */
function handleQuestionArrowKey(
  e: KeyboardEvent,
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

/** Handle space/tab/enter/escape in question mode. Returns true if handled. */
function handleQuestionActionKey(
  e: KeyboardEvent,
  qs: QuestionWizardState,
  pendingQuestion: QuestionRequest | null | undefined,
  onSubmit: () => void,
  onReject: ((requestId: string) => void) | undefined,
): boolean {
  if (e.key === " " && qs.focusedIndex >= 0) {
    e.preventDefault();
    const opts = pendingQuestion?.questions[qs.step]?.options;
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

// ─── Props ────────────────────────────────────────────────────────

interface ChatInputProps {
  /** Indica se o modelo está processando (streaming ou pending) */
  showStopButton: boolean;
  pendingCount: number;
  isProcessing: boolean;
  /** Referência da mensagem sendo respondida */
  replyingTo: ReplyReference | null;
  /** Callback para limpar reply */
  onClearReply: () => void;
  /** Callback para enviar mensagem */
  onSendMessage: (content: string, attachments?: FileAttachment[]) => void;
  /** Callback para abortar execução (com modo: 'abort-all' | 'skip-current') */
  onAbort: (mode?: 'abort-all' | 'skip-current') => void;
  /** Histórico de mensagens do usuário, mais recente primeiro (para ↑/↓ no input vazio) */
  userMessageHistory?: string[];
  /** Quantidade de mensagens na fila da sessão ativa */
  queueCount?: number;
  /** Ref callback: ChatPanel seta pra poder injetar files externamente */
  addFilesRef?: React.RefObject<((files: FileAttachment[]) => void) | null>;
  /** Ref callback: ChatPanel seta pra poder focar input e inserir texto (command palette, etc.) */
  inputActionsRef?: React.RefObject<ChatInputActions | null>;
  /** Quando true, exibe sombra sutil no topo indicando conteúdo scrollado abaixo */
  elevated?: boolean;
  /** Pergunta pendente — renderizada acima do input em question mode */
  pendingQuestion?: QuestionRequest | null;
  /** Quantidade total de perguntas pendentes na fila (para "1 de N") */
  pendingQueueSize?: number;
  /** Callback quando o usuário responde uma pergunta */
  onAnswerQuestion?: (requestId: string, answers: string[][]) => void;
  /** Callback quando o usuário rejeita uma pergunta */
  onRejectQuestion?: (requestId: string) => void;
  /** Proposta de delegação pendente — renderizada acima do input */
  pendingDelegate?: DelegateProposal | null;
  /** Callback quando o usuário aceita delegação (background) */
  onAcceptDelegate?: (requestId: string) => void;
  /** Callback quando o usuário escolhe inline (síncrono) */
  onInlineDelegate?: (requestId: string) => void;
  /** Callback quando o usuário descarta delegação */
  onDiscardDelegate?: (requestId: string) => void;
}

/** Actions expostas pelo ChatInput para controle externo (command palette, etc.) */
export interface ChatInputActions {
  /** Foca o input e opcionalmente insere um prefixo (ex: "@", "/") */
  focusAndInsert: (prefix?: string) => void;
}

/** Process a file for eager image compression, returning the (possibly modified) attachment. */
function processFileForCompression(
  f: FileAttachment,
  updateAttachment: (id: string, updates: Partial<FileAttachment>) => void,
  controllers: Map<string, AbortController>,
): FileAttachment {
  if (!f.type.startsWith("image/") || !f.content) return f;
  const controller = startImageCompression(f, f.content, updateAttachment);
  controllers.set(f.id, controller);
  return { ...f, compressing: true };
}

/**
 * Componente de input isolado.
 * Mantém o estado de digitação (input text, attachments, textarea height) localmente
 * para evitar que cada tecla cause re-render do ChatPanel e de toda a árvore de mensagens.
 */
export const ChatInput = memo(function ChatInput({
  showStopButton,
  pendingCount,
  isProcessing,
  replyingTo,
  onClearReply,
  onSendMessage,
  onAbort,
  userMessageHistory = [],
  queueCount = 0,
  addFilesRef,
  inputActionsRef,
  elevated = false,
  pendingQuestion,
  pendingQueueSize = 0,
  onAnswerQuestion,
  onRejectQuestion,
  pendingDelegate,
  onAcceptDelegate,
  onInlineDelegate,
  onDiscardDelegate,
}: ChatInputProps) {
  // ─── Draft per-session: inicializar do store, sincronizar de volta ──
  const currentDraft = useChatStore((s) => s.currentDraft);
  const setCurrentDraft = useChatStore((s) => s.setCurrentDraft);
  const [input, setInputLocal] = useState(currentDraft);
  const [attachments, setAttachments] = useState<FileAttachment[]>([]);
  const [showAbortDialog, setShowAbortDialog] = useState(false);
  const [showCompressionDialog, setShowCompressionDialog] = useState(false);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const historyNavRef = useRef(false); // protege contra onChange resetando historyIndex
  const isSubmittingRef = useRef(false); // guard contra submits duplicados (Enter rápido + async)
  const inputRef = useRef<TiptapChatEditorHandle>(null);

  // Map of in-flight compression AbortControllers keyed by attachment id.
  // Kept outside FileAttachment to avoid storing non-serializable objects
  // in the shared type (which may be persisted/stringified).
  const compressionControllers = useRef(new Map<string, AbortController>());

  // ─── Per-session attachment cache ─────────────────────────────────
  // Attachments are ephemeral (blob URLs, data-urls) — too heavy for
  // localStorage. We keep them in a Map in memory so they survive
  // session switches but not app restarts (acceptable).
  const attachmentsCacheRef = useRef(new Map<string, FileAttachment[]>());
  const attachmentsRef = useRef<FileAttachment[]>([]);
  attachmentsRef.current = attachments;
  const prevSessionIdRef = useRef<string | undefined>(undefined);

  // ─── Question mode state ─────────────────────────────────────────
  const [questionState, setQuestionState] = useState<QuestionWizardState | null>(null);
  const isQuestionMode = !!pendingQuestion;
  /** Controla a animação de saída do wizard antes de disparar o submit real */
  const [dismissingQuestion, setDismissingQuestion] = useState(false);
  /** Armazena resultado do advance enquanto a animação de saída roda */
  const dismissResultRef = useRef<{ requestId: string; result: string[][] } | null>(null);
  /** Snapshot do request durante animação de saída (evita perder referência quando store limpa) */
  const dismissRequestRef = useRef<QuestionRequest | null>(null);

  // ─── Feature flags ────────────────────────────────────────────────
  const isConnectorsEnabled = useFlagsStore((s) => s.isEnabled(FLAGS.CONNECTORS.key));
  const isModelTiersEnabled = useFlagsStore((s) => s.isEnabled(FLAGS.MODEL_UI_TIERS.key));
  const hasTierConfig = useFlagsStore((s) => {
    const v = s.stringValue(FLAGS.MODEL_TIERS_CONFIG.key);
    return !!v && v !== '[]';
  });

  // Limpa estado do wizard quando a pergunta desaparece
  useEffect(() => {
    if (!pendingQuestion) {
      setQuestionState(null);
      setDismissingQuestion(false);
      dismissResultRef.current = null;
      dismissRequestRef.current = null;
    } else {
      // Pergunta chegou — focar textarea pra garantir que keyDown funciona
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [pendingQuestion]);

  // Wrapper: atualiza local state + store imediatamente (store é barato, sem debounce)
  const setInput = useCallback((value: string) => {
    setInputLocal(value);
    setCurrentDraft(value);
  }, [setCurrentDraft]);

  // Ref estável para setInput — evita stale closures em callbacks com deps []
  const setInputRef = useRef(setInput);
  useEffect(() => { setInputRef.current = setInput; }, [setInput]);

  // Quando a sessão troca, o store atualiza currentDraft → sincronizar para o local
  useEffect(() => {
    setInputLocal(currentDraft);
    setHistoryIndex(-1);
  }, [currentDraft]);

  // ─── Auto-focus on session/agent switch ────────────────────────────
  const activeSessionId = useChatStore((s) => s.activeSessionId);
  const viewingAgentId = useChatStore((s) => s.viewingAgentId);

  useEffect(() => {
    const frameId = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frameId);
  }, [activeSessionId, viewingAgentId]);

  // Fechar AbortDialog automaticamente quando a fila esvazia ou o streaming para
  useEffect(() => {
    if (!showAbortDialog) return;
    if (queueCount === 0 || !showStopButton) {
      setShowAbortDialog(false);
    }
  }, [queueCount, showStopButton, showAbortDialog]);

  // Callbacks estáveis para AbortQueueDialog
  const closeAbortDialog = useCallback(() => setShowAbortDialog(false), []);
  const handleSkipCurrent = useCallback(() => onAbort('skip-current'), [onAbort]);
  const handleAbortAll = useCallback(() => onAbort('abort-all'), [onAbort]);

  // Callbacks estáveis para PendingCompressionDialog
  const closeCompressionDialog = useCallback(() => setShowCompressionDialog(false), []);
  // Ref for handleSubmit — allows handleSendWithoutPending (declared before handleSubmit)
  // to call it without a circular dependency or stale closure.
  const handleSubmitRef = useRef<(() => Promise<void>) | undefined>(undefined);
  const handleSendWithoutPending = useCallback(() => {
    setAttachments((prev) => abortAndFilterCompressing(prev, compressionControllers.current));
    setShowCompressionDialog(false);
    // Re-trigger submit after state update settles (next tick)
    requestAnimationFrame(() => {
      handleSubmitRef.current?.()?.catch(() => {});
    });
  }, []);

  // Session ID ativo (para cache de arquivos por sessão)
  const sessionId = useChatStore((s) => s.activeSessionId) ?? undefined;
  const hasMessages = useChatStore((s) => s.messages.length > 0);

  // ─── Save/restore attachments on session switch ────────────────
  useEffect(() => {
    const prev = prevSessionIdRef.current;
    prevSessionIdRef.current = sessionId;
    handleSessionSwitch(prev, sessionId, attachmentsRef, attachmentsCacheRef, compressionControllers, setAttachments);
  }, [sessionId]);

  // Detect if current context is a HubAI agent session (remote execution — hide local selectors)

  // Feature flag: compressão eager de imagens
  const imageCompressionEnabled = useFlagsStore((s) => s.isEnabled(FLAGS.IMAGE_COMPRESSION.key));

  // Diretório de trabalho atual (para busca de arquivos)
  const workingDirectory = useChatStore((s) => s.workingDirectory);
  const setWorkingDirectory = useChatStore((s) => s.setWorkingDirectory);

  // Handler for hint items from the slash popup (e.g., "Open working directory")
  const handleHintSelect = useCallback(async (hintId: string) => {
    if (hintId !== "hint:no-directory" && hintId !== "hint:change-directory") return;
    await selectDirectoryViaHint(setWorkingDirectory);
  }, [setWorkingDirectory]);

  // Nomes de skills conhecidas (para highlight de mentions no backdrop)

  // Modo de input (build/plan) — per-session via chatStore
  const inputMode = useChatStore((s) => s.sessionInputMode);
  const setInputMode = useChatStore((s) => s.setSessionInputMode);

  // ─── Rotating placeholder ─────────────────────────────────────────
  const [placeholderIndex, setPlaceholderIndex] = useState(0);
  const placeholderHints = useMemo(() => getPlaceholderHints(), []);

  useEffect(() => {
    if (replyingTo || !hasMessages) return;
    const interval = setInterval(() => {
      setPlaceholderIndex((i) => (i + 1) % placeholderHints.length);
    }, 8000);
    return () => clearInterval(interval);
  }, [replyingTo, hasMessages, placeholderHints]);

  const placeholder = resolvePlaceholder(replyingTo, hasMessages, placeholderHints, placeholderIndex);

  // ─── Decomposed hooks ─────────────────────────────────────────

  // Mention/skill popups handled by TiptapChatEditor internally

  // ─── Handlers de arquivos anexados ───────────────────────────────

  /** Update a single attachment by id (used by compression callback) */
  const updateAttachment = useCallback((id: string, updates: Partial<FileAttachment>) => {
    setAttachments((prev) => prev.map((f) => f.id === id ? { ...f, ...updates } : f));
  }, []);

  const handleFilesAdded = useCallback((files: FileAttachment[]) => {
    const processed = imageCompressionEnabled
      ? files.map((f) => processFileForCompression(f, updateAttachment, compressionControllers.current))
      : files;
    setAttachments((prev) => [...prev, ...processed]);
  }, [imageCompressionEnabled, updateAttachment]);

  const handleFileRemove = useCallback((id: string) => {
    setAttachments((prev) => {
      const target = prev.find((f) => f.id === id);
      // Abort pending compression if still running
      compressionControllers.current.get(id)?.abort();
      compressionControllers.current.delete(id);
      // Revoke blob URL to prevent memory leak
      if (target?.previewUrl) {
        URL.revokeObjectURL(target.previewUrl);
      }
      return prev.filter((f) => f.id !== id);
    });
  }, []);

  // Hook de paste — mantém referência para cleanup; o Tiptap lida com paste via onFilePaste
  useFilePaste(handleFilesAdded, sessionId);

  // Expor handleFilesAdded pra o ChatPanel poder injetar files do drop zone
  useEffect(() => {
    if (!addFilesRef) return;
    addFilesRef.current = handleFilesAdded;
    return () => { addFilesRef.current = null; };
  }, [addFilesRef, handleFilesAdded]);

  // Expor inputActions pra o ChatPanel (command palette, etc.)
  useEffect(() => {
    if (!inputActionsRef) return;
    inputActionsRef.current = {
      focusAndInsert: (prefix?: string) => {
        requestAnimationFrame(() => {
          if (!inputRef.current) return;
          if (prefix) inputRef.current.setMarkdown(prefix);
          inputRef.current.focus();
        });
      },
    };
    return () => { inputActionsRef.current = null; };
  }, [inputActionsRef]);

  // ─── Submit ───────────────────────────────────────────────────────

  /** Validates submit preconditions. Returns 'blocked' | 'compression' | 'ok'. */
  const validateSubmit = useCallback((): 'blocked' | 'compression' | 'ok' => {
    if (isSubmittingRef.current) { trackMetric("chat.duplicate_submit_blocked"); return 'blocked'; }
    const text = sanitizeInput(input);
    if (!text && input.length > 0 && attachments.length === 0) { trackLog("chat.invisible_input_blocked", "WARN", { original_length: String(input.length) }); return 'blocked'; }
    if (!text && attachments.length === 0) return 'blocked';
    if (attachments.some((f) => f.compressing)) return 'compression';
    return 'ok';
  }, [input, attachments]);

  const handleSubmit = useCallback(async () => {
    const validation = validateSubmit();
    if (validation === 'blocked') return;
    if (validation === 'compression') { setShowCompressionDialog(true); return; }

    const text = sanitizeInput(input);

    // Lock imediato — impede submits duplicados enquanto expandMentions é async
    isSubmittingRef.current = true;

    // Capturar e limpar estado ANTES do await (sincrono)
    const currentAttachments = [...attachments];
    setInputRef.current("");
    setAttachments([]);
    setHistoryIndex(-1);
    // Clear cached attachments for this session — already submitted
    if (sessionId) attachmentsCacheRef.current.delete(sessionId);
    inputRef.current?.clear();

    try {
      const { messageContent: resolvedContent, fileAttachments } = resolveAttachments(currentAttachments, text);
      let messageContent = resolvedContent;

      // Expandir @file/@folder antes de enviar (demais mentions passam direto pro LLM)
      messageContent = await expandMentions(messageContent, workingDirectory, {}, fetch);

      const hasMentions = /@\w/.test(messageContent);
      trackMetric("chat.message_sent", "count", 1, {
        input_mode: inputMode,
        has_mentions: String(hasMentions),
        has_attachments: String(currentAttachments.length > 0),
      });

      onSendMessage(messageContent, fileAttachments);
    } finally {
      isSubmittingRef.current = false;
    }
  }, [input, attachments, onSendMessage, workingDirectory, inputMode, sessionId, validateSubmit]);

  // Keep handleSubmitRef in sync for handleSendWithoutPending
  handleSubmitRef.current = handleSubmit;

  // ─── Question submit ──────────────────────────────────────────────

  const handleQuestionSubmit = useCallback(() => {
    if (!questionState || !pendingQuestion || dismissingQuestion) return;
    const result = questionState.advance();
    if (result !== null) {
      // Guardar resultado e snapshot do request, iniciar animação de saída
      dismissResultRef.current = { requestId: pendingQuestion.id, result };
      dismissRequestRef.current = pendingQuestion;
      setDismissingQuestion(true);
      setInputRef.current("");
    } else {
      // Apenas avançou step, limpa textarea
      setInputRef.current("");
    }
  }, [questionState, pendingQuestion, dismissingQuestion]);

  /** Chamado quando a animação de saída do wizard termina */
  const handleDismissEnd = useCallback(() => {
    const pending = dismissResultRef.current;
    if (pending) {
      onAnswerQuestion?.(pending.requestId, pending.result);
      dismissResultRef.current = null;
    }
    setDismissingQuestion(false);
  }, [onAnswerQuestion]);

  // ─── Global keyboard listener para Question Mode ─────────────────────
  // O textarea pode perder o foco — usar listener no document garante que
  // setas/space/enter funcionam independente de qual elemento tem foco.
  const questionStateRef = useRef(questionState);
  questionStateRef.current = questionState;
  const pendingQuestionRef = useRef(pendingQuestion);
  pendingQuestionRef.current = pendingQuestion;
  const handleQuestionSubmitRef = useRef(handleQuestionSubmit);
  handleQuestionSubmitRef.current = handleQuestionSubmit;
  const onRejectQuestionRef = useRef(onRejectQuestion);
  onRejectQuestionRef.current = onRejectQuestion;

  useEffect(() => {
    if (!isQuestionMode) return;

    const handler = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;

      if (dismissingQuestion) {
        e.preventDefault();
        return;
      }

      const qs = questionStateRef.current;
      if (!qs) return;

      if (handleQuestionArrowKey(e, qs)) return;
      handleQuestionActionKey(
        e, qs,
        pendingQuestionRef.current,
        () => handleQuestionSubmitRef.current(),
        onRejectQuestionRef.current,
      );
    };

    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [isQuestionMode, dismissingQuestion]);

  // Callback estável para o botão send/stop
  const handleStopOrSend = useCallback(() => {
    if (isQuestionMode) { handleQuestionSubmit(); return; }
    if (!showStopButton) { void handleSubmit(); return; }
    const hasInput = !!sanitizeInput(input) || attachments.length > 0;
    if (hasInput) { setShowAbortDialog(false); void handleSubmit(); return; }
    if (queueCount > 0) { setShowAbortDialog(true); return; }
    onAbort();
  }, [isQuestionMode, handleQuestionSubmit, showStopButton, input, attachments.length, queueCount, onAbort, handleSubmit]);

  // ─── Keyboard handling ────────────────────────────────────────────

  // ─── Popover key handlers (extraídos para reduzir complexidade cognitiva) ──

  /** Trata teclas quando o popover de @mention está aberto. Retorna true se consumiu o evento. */

  // ─── Input change ─────────────────────────────────────────────────

  // ─── Send button logic ────────────────────────────────────────────
  const hasContent = !!sanitizeInput(input) || attachments.length > 0;
  const sendButtonDisabled = dismissingQuestion
    || (isQuestionMode && !questionState?.hasAnswer)
    || (!isQuestionMode && !showStopButton && !hasContent);

  // ─── TiptapChatEditor callbacks (extracted to reduce inline complexity) ──
  const handleEditorChange = useCallback((md: string) => {
    const value = md.length > MAX_INPUT_LENGTH ? md.slice(0, MAX_INPUT_LENGTH) : md;
    setInputRef.current(value);
    if (!historyNavRef.current) setHistoryIndex(-1);
    else historyNavRef.current = false;
  }, []);

  const handleEditorSubmit = useCallback(() => { handleStopOrSend(); }, [handleStopOrSend]);

  const handleEditorEscape = useCallback(() => {
    if (replyingTo) { onClearReply(); return; }
    if (historyIndex >= 0) { setHistoryIndex(-1); setInputRef.current(""); }
  }, [replyingTo, onClearReply, historyIndex]);

  const handleEditorHistoryUp = useCallback(() => {
    const isEmpty = !sanitizeInput(input);
    const isBrowsing = historyIndex >= 0;
    if (userMessageHistory.length > 0 && (isEmpty || isBrowsing)) {
      const nextIdx = Math.min(historyIndex + 1, userMessageHistory.length - 1);
      setHistoryIndex(nextIdx);
      historyNavRef.current = true;
      setInputRef.current(userMessageHistory[nextIdx]);
      return true;
    }
    return false;
  }, [input, historyIndex, userMessageHistory]);

  const handleEditorHistoryDown = useCallback(() => {
    if (historyIndex < 0) return false;
    const nextIdx = historyIndex - 1;
    if (nextIdx < 0) {
      setHistoryIndex(-1);
      historyNavRef.current = true;
      setInputRef.current("");
    } else {
      setHistoryIndex(nextIdx);
      historyNavRef.current = true;
      setInputRef.current(userMessageHistory[nextIdx]);
    }
    return true;
  }, [historyIndex, userMessageHistory]);

  const handleEditorFilePaste = useCallback(async (files: FileList) => {
    const processed = await processFileList(files);
    if (processed.length > 0) handleFilesAdded(processed);
  }, [handleFilesAdded]);

  let editorPlaceholder = placeholder;
  if (isQuestionMode) {
    editorPlaceholder = questionState?.allowsCustom === false
      ? "Selecione uma opção acima"
      : "Digite uma resposta personalizada...";
  }

  const editorKeyboardShortcuts = useMemo(() => ({
    "Mod-Shift-b": () => {
      const newMode = inputMode === "build" ? "plan" : "build";
      setInputMode(newMode);
      trackMetric("chat.input_mode_toggled", "count", 1, { new_mode: newMode, trigger: "shortcut_input" });
      return true;
    },
  }), [inputMode, setInputMode]);

  return (
    <div
      data-testid="chat-input-wrapper"
      className={cn(
        "shrink-0 relative chat-input-shadow",
        elevated && "chat-input-elevated",
      )}
    >
      {/* ── Conteúdo do input — no flow normal do flex ── */}
      <div className="relative px-2.5 pb-2.5 pt-1">

        <InputPreviews
          replyingTo={replyingTo} isQuestionMode={isQuestionMode} onClearReply={onClearReply}
          attachments={attachments} handleFileRemove={handleFileRemove}
          isConnectorsEnabled={isConnectorsEnabled} isModelTiersEnabled={isModelTiersEnabled} hasTierConfig={hasTierConfig}
        />

        {/* Container relativo para posicionar os popovers */}
        <div className="relative">
          {/* Mention and skill popovers are handled by TiptapChatEditor internally */}

          {/* ─── Input area (unificado com QuestionWizard) ───────────── */}
          <div
            className={cn(
              "bubble-input flex flex-col overflow-hidden transition-[box-shadow,border-color] duration-150",
              "rounded-xl",
              showStopButton && !isQuestionMode && "input-processing-glow",
            )}
          >
            {/* ─── QuestionWizard + DelegateCard ──── */}
            <OverlayCards
              pendingQuestion={pendingQuestion} dismissingQuestion={dismissingQuestion}
              dismissRequestRef={dismissRequestRef} pendingQueueSize={pendingQueueSize}
              onRejectQuestion={onRejectQuestion} setQuestionState={setQuestionState}
              input={input} handleDismissEnd={handleDismissEnd}
              pendingDelegate={pendingDelegate}
              onAcceptDelegate={onAcceptDelegate} onInlineDelegate={onInlineDelegate} onDiscardDelegate={onDiscardDelegate}
            />

            {/* ─── Textarea + ações ────────────────────────────────────── */}
            <div className={cn(
              "px-3 py-2.5 shrink-0",
              (isQuestionMode || dismissingQuestion) && "border-t border-border/40",
            )}>

              <div className="flex items-end gap-2">
                {/* Toggle Build/Plan — oculto no modo pergunta e no contexto HubAI */}

                {/* WYSIWYG Markdown editor with @ mentions and / commands */}
                <TiptapChatEditor
                  ref={inputRef}
                  value={input}
                  onChange={handleEditorChange}
                  onSubmit={handleEditorSubmit}
                  onEscape={handleEditorEscape}
                  onHistoryUp={handleEditorHistoryUp}
                  onHistoryDown={handleEditorHistoryDown}
                  onFilePaste={handleEditorFilePaste}
                  placeholder={editorPlaceholder}
                  readOnly={isQuestionMode && questionState?.allowsCustom === false}
                  className="flex-1 px-1"
                  keyboardShortcuts={editorKeyboardShortcuts}
                  onHintSelect={handleHintSelect}
                />

                {/* Indicador de execuções pendentes — oculto no modo pergunta */}
                {isProcessing && !isQuestionMode && (
                  <div className="flex items-center gap-1.5 shrink-0 h-7">
                    <div className="h-2 w-2 rounded-full bg-warning animate-pulse" />
                    <span className="text-xs text-muted-foreground font-medium">
                      {pendingCount}
                    </span>
                  </div>
                )}

                {/* Botão de anexar arquivo — oculto no modo pergunta */}
                {!isQuestionMode && (
                  <div className="shrink-0">
                    <FileUploadButton onFilesAdded={handleFilesAdded} sessionId={sessionId} />
                  </div>
                )}

                {/* Botão send/stop dentro do input */}
                <StopSendButton
                  showStopButton={showStopButton} isQuestionMode={isQuestionMode}
                  handleStopOrSend={handleStopOrSend} sendButtonDisabled={sendButtonDisabled}
                  queueCount={queueCount} input={input} attachments={attachments}
                  questionState={questionState}
                />
              </div>
            </div>{/* fim: px-3.5 py-2 (textarea area) */}
          </div>{/* fim: bubble-input */}
        </div>{/* fim: relative (popover container) */}

        {/* Abort Queue Dialog — fora do bubble-input (overflow-hidden)
          para não ser clipado. Posicionado relativo ao chat-input-wrapper. */}
        <AbortQueueDialog
          open={showAbortDialog}
          queueCount={queueCount}
          onSkipCurrent={handleSkipCurrent}
          onAbortAll={handleAbortAll}
          onClose={closeAbortDialog}
        />

        {/* Pending Compression Dialog — shown when user tries to send while images compress */}
        <PendingCompressionDialog
          open={showCompressionDialog}
          pendingCount={attachments.filter((f) => f.compressing).length}
          onWait={closeCompressionDialog}
          onSendWithout={handleSendWithoutPending}
          onClose={closeCompressionDialog}
        />

      </div>{/* fim: conteúdo do input */}
    </div>
  );
});

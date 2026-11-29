"use client";

import { useMemo, useState, useCallback, useRef, memo, useEffect } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { formatTimestamp } from "@/lib/utils";
import { useSettingsStore, type ElectronWindow } from "@/store/settingsStore";
import { MarkdownLazy as MarkdownRenderer } from "@/components/MarkdownLazy";
import { QuickActionButtons } from "./QuickActionButtons";
import { ThinkingBlock } from "./ThinkingBlock";
import { ToolPills, ToolExpandedPanel, CollapsedToolSummary, InlineTodoSummary, InlinePlanSummary, hasPlanStep } from "./ToolDetails";
import { AgentsPanel } from "./SubAgentCard";
import { PluginSuggestionCard } from "./PluginSuggestionCard";
import { SkillSuggestionCard } from "./SkillSuggestionCard";
import { useCollapse } from "./CollapseContext";
import { ChatErrorBoundary } from "./ChatErrorBoundary";
import { AuthErrorBanner, type AuthBannerVariant } from "./AuthErrorBanner";
import { QuestionChoice } from "./QuestionChoice";
import { WidgetReveal } from "./WidgetReveal";
import { formatErrorDetail } from "./utils";
import { useSuggestions, type PluginSuggestionData, type SkillSuggestionData } from "./useSuggestions";
import { deriveAnsweredQuestions } from "@/lib/question-utils";
import { MessageMetadata } from "./MessageMetadata";
import type { ChatQuickAction, ToolStep, ReplyReference, QuestionRequest, ChildSessionInfo, FileAttachment } from "@shadow/shared";
import { Bot, User, Reply, RefreshCw, X, AlertTriangle } from "lucide-react";
import { IconButton, Button, ChatBubble, ChatAvatar, Skeleton, type AgentInfo } from "@/design-system";
import { FloatingActions } from "./FloatingActions";
import { useEscapeKey } from "@/hooks/useEscapeKey";
import { sanitizeStreamContent, normalizeToolName, normalizeUserNewlines, normalizeAssistantNewlines } from "./utils";
import { useFlagsStore } from "@/store/flagsStore";
import { FLAGS } from "@/lib/flag-keys";

/**
 * Avatar clicável com lightbox — mostra o avatar do agente em tamanho maior.
 * Usa createPortal pra renderizar overlay no document.body, fora de stacking contexts.
 * Fecha via clique fora, botão X, ou Escape (padrão do codebase).
 */
export function AvatarLightbox({ src, alt, size = "h-6 w-6" }: Readonly<{ src: string; alt: string; size?: string }>) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  useEscapeKey(close, open);
  return (
    <>
      {/* ds-guardrail-ignore — raw button required for a11y: wraps non-interactive <img> */}
      <button
        type="button"
        className={cn(size, "p-0 border-0 bg-transparent cursor-pointer hover:opacity-80 transition-opacity")}
        onClick={(e) => { e.stopPropagation(); setOpen(true); }}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); setOpen(true); } }}
      >
        <img
          src={src}
          alt={alt}
          className={cn(size, "object-cover")}
        />
      </button>
      {open && createPortal(
        <div
          role="presentation"
          className="fixed inset-0 z-50 flex items-center justify-center bg-overlay animate-in fade-in duration-150"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              close();
            }
          }}
          onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); close(); } }}
        >
          <div role="dialog" aria-modal="true" className="relative animate-in zoom-in-90 duration-150">
            <img
              src={src}
              alt={alt}
              className="w-48 h-48 rounded-xl object-cover shadow-2xl ring-4 ring-border/20"
            />
            <IconButton
              aria-label="Fechar"
              onClick={close}
              size="sm"
              className="absolute -top-2 -right-2 rounded-full bg-background/90"
            >
              <X className="h-3.5 w-3.5" />
            </IconButton>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

/**
 * Componente para renderizar imagem a partir de um FileAttachment.
 * Se tiver previewUrl (blob URL / data URL), usa direto.
 * Se tiver apenas content como file path, lê via IPC do Electron.
 */
function AttachmentImage({ att, className }: Readonly<{ att: FileAttachment; className?: string }>) {
  const [src, setSrc] = useState<string | null>(att.previewUrl ?? null);
  const [loading, setLoading] = useState(!att.previewUrl);

  useEffect(() => {
    let cancelled = false;

    // Se já tem preview, ok
    if (att.previewUrl) {
      setSrc(att.previewUrl);
      setLoading(false);
      return () => { cancelled = true; };
    }
    // Se content é data URL, usar direto
    if (att.content && att.content.startsWith("data:")) {
      setSrc(att.content);
      setLoading(false);
      return () => { cancelled = true; };
    }
    // Se content parece ser um file path, ler via Electron IPC
    if (att.content && !att.content.startsWith("data:") && !att.content.startsWith("http")) {
      const api = (typeof window !== "undefined" ? (window as ElectronWindow).electronAPI : null);
      if (api?.readImageAsDataUrl) {
        setLoading(true);
        api.readImageAsDataUrl(att.content)
          .then((dataUrl) => {
            if (cancelled) return;
            if (dataUrl) setSrc(dataUrl);
            setLoading(false);
          })
          .catch(() => {
            if (cancelled) return;
            setLoading(false);
          });
      } else {
        // Sem Electron API (browser puro) — encerrar loading, fallback pra null
        setSrc(null);
        setLoading(false);
      }
    } else if (!att.previewUrl && !(att.content && att.content.startsWith("data:"))) {
      // Nenhum conteúdo válido — encerrar loading
      setLoading(false);
    }

    return () => { cancelled = true; };
  }, [att.previewUrl, att.content]);

  if (loading) {
    return (
      <Skeleton className={cn("rounded-xl w-[200px] h-[140px]", className)} />
    );
  }

  if (!src) return null;

  return (
    <img
      src={src}
      alt={att.name}
      className={className}
    />
  );
}

interface MessageBubbleProps {
  role: "user" | "assistant";
  content: string;
  timestamp?: string;
  quickActions?: ChatQuickAction[];
  toolSteps?: ToolStep[];
  thinkingContent?: string;
  replyTo?: ReplyReference;
  /** ID da mensagem — necessário para reply estável */
  messageId?: string;
  /** Callback para responder a esta mensagem (recebe ReplyReference completo com messageId) */
  onReply?: (ref: ReplyReference) => void;
  /** Estado atual de favorito da mensagem */
  bookmarked?: boolean;
  /** Callback para alternar favorito (recebe messageId) */
  onBookmark?: (messageId: string) => void;
  /** Callback para regenerar resposta (apenas assistant, recebe messageId) */
  onRegenerate?: (messageId: string) => void;
  /** Callback para derivar conversa a partir desta mensagem (apenas assistant, recebe messageId) */
  onFork?: (messageId: string) => void;
  /** Callback para deletar mensagem (recebe messageId) */
  onDelete?: (messageId: string) => void;
  /** Mapa de sessões filhas para exibir live status nos steps do tipo task */
  childSessions?: Record<string, ChildSessionInfo>;
  /** Callback para navegar para a view de uma sessão filha */
  onNavigateToChild?: (childSessionId: string) => void;
  /** Anexos de imagem da mensagem (exibidos acima do texto) */
  attachments?: FileAttachment[];
  /** Ocultar avatar — para mensagens consecutivas do mesmo role */
  hideAvatar?: boolean;
  /** Avatar image path for agent sessions (replaces Bot icon) */
  agentAvatar?: string;
  /** Sender display name — agent name for assistant, user name for user */
  senderName?: string;
  /** Show sender name above the bubble (first message in a multi-message group) */
  showSenderName?: boolean;
  /** Agent info for hover popover on avatar */
  agentInfo?: AgentInfo;
  /** Indica se esta é a última mensagem com todowrite na conversa */
  isLastTodoMessage?: boolean;
  /** Categoria do erro (quando a mensagem contém um erro) — usado pra renderizar banners especiais */
  errorCategory?: string;
  /** Detalhe técnico do erro (exibido colapsado) */
  errorDetail?: string;
  /** Callback for retry button on resolved auth banner */
  onRetry?: () => void;
  /** Per-message metadata from server (model, tokens, cost, directory) */
  metadata?: {
    modelId?: string;
    providerId?: string;
    durationMs?: number;
    ttftMs?: number;
    interTokenLatencyMs?: number;
    workingDirectory?: string;
    tokens?: { input: number; output: number; reasoning: number; total: number; cache?: { read: number; write: number } };
    cost?: number;
  };
}

/** Determine the auth banner variant from errorCategory */
function resolveAuthBannerVariant(errorCategory: string): AuthBannerVariant {
  if (errorCategory === "auth_resolved") return "resolved";
  if (errorCategory === "not_configured") return "not_configured";
  return "expired";
}

/** Check if errorCategory is an auth-related type */
function isAuthError(errorCategory?: string): boolean {
  return errorCategory === "auth" || errorCategory === "not_configured" || errorCategory === "auth_resolved";
}

/** Renders the error banners (auth + generic) inside an assistant bubble */
function BubbleErrorSection({ errorCategory, errorDetail, onRetry }: Readonly<{
  errorCategory?: string; errorDetail?: string; onRetry?: () => void;
}>) {
  return (
    <>
      {isAuthError(errorCategory) && (
        <AuthErrorBanner
          variant={resolveAuthBannerVariant(errorCategory!)}
          onRetry={errorCategory === "auth_resolved" ? onRetry : undefined}
        />
      )}
      {(errorDetail || onRetry) && !isAuthError(errorCategory) && (
        <div className="error-banner mt-3 rounded-lg border border-destructive/20 bg-destructive/5 overflow-hidden">
          <div className="flex items-center gap-2.5 px-3 py-2.5">
            <AlertTriangle className="h-4 w-4 text-destructive/70 shrink-0" />
            <div className="flex-1 text-xs text-destructive/80">
              O Shadow encontrou um problema{onRetry ? ". Clique para tentar continuar." : "."}
            </div>
            {onRetry && (
              <Button
                type="button"
                onClick={onRetry}
                variant="ghost"
                size="sm"
                className="flex items-center gap-1.5 rounded-md bg-destructive/10 px-3 py-1.5 text-xs font-medium text-destructive hover:bg-destructive/20 transition-colors cursor-pointer shrink-0"
              >
                <RefreshCw className="h-3 w-3" />
                Tentar novamente
              </Button>
            )}
          </div>
          {errorDetail && (
            <details className="error-details group">
              <summary className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-muted-foreground/60 hover:text-muted-foreground/80 cursor-pointer select-none border-t border-destructive/10 transition-colors">
                <svg className="h-3 w-3 transition-transform group-open:rotate-90" viewBox="0 0 16 16" fill="currentColor"><path d="M6.22 3.22a.75.75 0 0 1 1.06 0l4.25 4.25a.75.75 0 0 1 0 1.06l-4.25 4.25a.75.75 0 0 1-1.06-1.06L9.94 8 6.22 4.28a.75.75 0 0 1 0-1.06Z"/></svg>
                Detalhes do erro
              </summary>
              <pre className="px-3 pb-2.5 pt-1 text-xs leading-relaxed text-muted-foreground/50 whitespace-pre-wrap break-all font-mono overflow-x-auto max-h-32 overflow-y-auto">{formatErrorDetail(errorDetail)}</pre>
            </details>
          )}
        </div>
      )}
    </>
  );
}

/** Renders the tools section inside an assistant bubble (pills + expanded panel) */
function BubbleToolsSection({ toolSteps, showReasoning, toolsExpanded, toggleToolsExpanded, summaryExpanded, toggleSummaryExpanded, thinkingContent, childSessions, onNavigateToChild }: Readonly<{
  toolSteps: ToolStep[]; showReasoning: boolean;
  toolsExpanded: boolean; toggleToolsExpanded: () => void;
  summaryExpanded: boolean; toggleSummaryExpanded: () => void;
  thinkingContent?: string;
  childSessions?: Record<string, ChildSessionInfo>; onNavigateToChild?: (id: string) => void;
}>) {
  return (
    <>
      {showReasoning ? (
        <ToolPills steps={toolSteps} isExpanded={toolsExpanded} onToggle={toggleToolsExpanded} />
      ) : (
        <CollapsedToolSummary
          toolSteps={toolSteps}
          hasThinking={!!thinkingContent}
          isExpanded={summaryExpanded}
          onToggle={toggleSummaryExpanded}
        />
      )}
      <div className="collapsible-wrapper" data-open={showReasoning ? toolsExpanded : summaryExpanded}>
        <div className="collapsible-inner">
          <ChatErrorBoundary context="tool-details">
            <ToolExpandedPanel steps={toolSteps} childSessions={childSessions} onNavigateToChild={onNavigateToChild} />
          </ChatErrorBoundary>
        </div>
      </div>
    </>
  );
}

/** Renders content below the bubble: todos, sub-agents, plans, suggestions, questions, metadata */
function PostBubbleContent({ hasTools, toolSteps, isLastTodoMessage, hasSubAgents, childSessions, onNavigateToChild, pluginSuggestions, skillSuggestions, answeredQuestions, isUser, metadata, messageId }: Readonly<{
  hasTools: boolean; toolSteps?: ToolStep[]; isLastTodoMessage: boolean;
  hasSubAgents: boolean; childSessions?: Record<string, ChildSessionInfo>;
  onNavigateToChild?: (id: string) => void;
  pluginSuggestions: PluginSuggestionData[];
  skillSuggestions: SkillSuggestionData[];
  answeredQuestions: Array<{ stepId: string; questionsWithAnswers: Array<{ question: string; selectedAnswers: string[] }> }>;
  isUser: boolean; metadata?: MessageBubbleProps['metadata']; messageId?: string;
}>) {
  return (
    <>
      {hasTools && toolSteps && (
        <InlineTodoSummary toolSteps={toolSteps} isLastTodoMessage={isLastTodoMessage} />
      )}
      {hasSubAgents && toolSteps && (
        <AgentsPanel toolSteps={toolSteps} childSessions={childSessions} onNavigateToChild={onNavigateToChild} />
      )}
      {hasTools && toolSteps && hasPlanStep(toolSteps) && (
        <InlinePlanSummary toolSteps={toolSteps} />
      )}
      {pluginSuggestions.length > 0 && (
        <div className="mt-1.5 space-y-1.5">
          {pluginSuggestions.map((data) => (
            <PluginSuggestionCard key={data.pluginId} data={data} />
          ))}
        </div>
      )}
      {skillSuggestions.length > 0 && (
        <div className="mt-1.5 space-y-1.5">
          {skillSuggestions.map((data) => (
            <SkillSuggestionCard key={data.skillId} data={data} />
          ))}
        </div>
      )}
      {!isUser && answeredQuestions.length > 0 && (
        <div className="mt-1.5 space-y-1">
          {answeredQuestions.map((aq) => (
            <div key={aq.stepId} className="border border-border/30 rounded-lg overflow-hidden">
              {aq.questionsWithAnswers.map((qa, qi) => (
                <QuestionChoice
                  key={`${aq.stepId}-${qi}`}
                  question={qa.question}
                  options={qa.selectedAnswers.map((a) => ({ label: a, description: "" }))}
                  answered={true}
                  selectedAnswers={qa.selectedAnswers}
                  onSubmit={() => {}}
                />
              ))}
            </div>
          ))}
        </div>
      )}
      {!isUser && metadata && (
        <div className="flex items-center gap-1 mt-0.5 flex-wrap">
          <MessageMetadata messageId={messageId} metadata={metadata} />
        </div>
      )}
    </>
  );
}

/** Renders the reply reference above the bubble */
function ReplyReferenceBlock({ replyTo }: Readonly<{ replyTo?: ReplyReference }>) {
  if (!replyTo) return null;
  return (
    <div className="flex items-center gap-1.5 mb-1 ml-1 text-xs text-muted-foreground">
      <Reply className="h-2.5 w-2.5" />
      <span className="font-medium">
        {replyTo.role === "user" ? "Você" : "Shadow"}:
      </span>
      <span className="truncate max-w-[200px]">
        {replyTo.content.slice(0, 80)}
      </span>
    </div>
  );
}

/** Renders attachment previews above the bubble */
function AttachmentsBlock({ attachments, isUser }: Readonly<{ attachments?: FileAttachment[]; isUser: boolean }>) {
  if (!attachments || attachments.length === 0) return null;
  return (
    <div className={cn(
      "flex flex-wrap gap-2 mb-2",
      isUser ? "justify-end" : "justify-start",
    )}>
      {attachments.map((att) => {
        if (att.type.startsWith("image/")) {
          return (
            <AttachmentImage
              key={att.id}
              att={att}
              className="max-w-[280px] max-h-[200px] rounded-xl border border-border/20 object-contain bg-muted/20"
            />
          );
        }
        return (
          <span
            key={att.id}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-muted/30 border border-border/30 text-xs text-foreground/80"
          >
            {att.name}
          </span>
        );
      })}
    </div>
  );
}

/** Renders the assistant bubble with thinking, tools, response, errors, and actions */
function AssistantBubbleContent({ show, hideAvatar, handleDoubleClick, handleTouchEnd, showSenderName, senderName, hasThinking, thinkingContent, messageId, metadata, hasTools, toolSteps, showReasoning, toolsExpanded, toggleToolsExpanded, summaryExpanded, toggleSummaryExpanded, childSessions, onNavigateToChild, hasTextContent, displayContent, errorCategory, errorDetail, onRetry, quickActions, showTimestamps, timestamp, confirmingDelete, handleCopy, copied, onReply, triggerReply, onRegenerate, onFork, onDelete, handleDeleteClick, handleConfirmDelete, handleCancelDelete }: Readonly<{
  show: boolean; hideAvatar: boolean;
  handleDoubleClick: () => void; handleTouchEnd: () => void;
  showSenderName: boolean; senderName?: string;
  hasThinking: string | false | undefined; thinkingContent?: string; messageId?: string;
  metadata?: MessageBubbleProps['metadata'];
  hasTools: false | number | undefined; toolSteps?: ToolStep[];
  showReasoning: boolean; toolsExpanded: boolean; toggleToolsExpanded: () => void;
  summaryExpanded: boolean; toggleSummaryExpanded: () => void;
  childSessions?: Record<string, ChildSessionInfo>; onNavigateToChild?: (id: string) => void;
  hasTextContent: boolean; displayContent: string;
  errorCategory?: string; errorDetail?: string; onRetry?: () => void;
  quickActions?: ChatQuickAction[];
  showTimestamps: boolean; timestamp?: string;
  confirmingDelete: boolean; handleCopy: () => void; copied: boolean;
  onReply?: (ref: ReplyReference) => void; triggerReply: () => void;
  onRegenerate?: (id: string) => void; onFork?: (id: string) => void;
  onDelete?: (id: string) => void; handleDeleteClick: () => void;
  handleConfirmDelete: () => void; handleCancelDelete: () => void;
}>) {
  if (!show) return null;
  return (
    <ChatBubble
      variant="assistant"
      isLastInGroup={!hideAvatar}
      onDoubleClick={handleDoubleClick}
      onTouchEnd={handleTouchEnd}
    >
      {showSenderName && senderName && (
        <span className="block text-sm font-bold text-primary mb-1 truncate">
          {senderName}
        </span>
      )}

      <div className="streaming-section" data-visible={!!hasThinking}>
        <div className="streaming-section-inner">
          {hasThinking && (
            <ThinkingBlock
              content={thinkingContent!}
              isDone
              messageId={messageId}
              durationMs={metadata?.durationMs}
            />
          )}
        </div>
      </div>

      <div className="streaming-section" data-visible={!!(hasThinking && hasTools)}>
        <div className="streaming-section-inner">
          <div className="border-t border-foreground/8 my-1" />
        </div>
      </div>

      <div className="streaming-section" data-visible={!!hasTools}>
        <div className="streaming-section-inner">
          {hasTools && (
            <BubbleToolsSection
              toolSteps={toolSteps!}
              showReasoning={showReasoning}
              toolsExpanded={toolsExpanded}
              toggleToolsExpanded={toggleToolsExpanded}
              summaryExpanded={summaryExpanded}
              toggleSummaryExpanded={toggleSummaryExpanded}
              thinkingContent={thinkingContent}
              childSessions={childSessions}
              onNavigateToChild={onNavigateToChild}
            />
          )}
        </div>
      </div>

      <div className="streaming-section" data-visible={!!((hasThinking || hasTools) && hasTextContent)}>
        <div className="streaming-section-inner">
          <div className="border-t border-foreground/8 my-1" />
        </div>
      </div>

      <div className="streaming-section" data-visible={!!hasTextContent}>
        <div className="streaming-section-inner">
          {hasTextContent && (
            <ChatErrorBoundary context="markdown-content">
              <MarkdownRenderer content={displayContent} />
            </ChatErrorBoundary>
          )}
        </div>
      </div>

      {(isAuthError(errorCategory) || errorDetail || onRetry) && (
        <BubbleErrorSection errorCategory={errorCategory} errorDetail={errorDetail} onRetry={onRetry} />
      )}

      {quickActions && <QuickActionButtons quickActions={quickActions} />}

      {showTimestamps && timestamp && (
        <span className="bubble-time">{formatTimestamp(timestamp)}</span>
      )}

      <FloatingActions
        confirmingDelete={confirmingDelete}
        onCopy={handleCopy}
        copied={copied}
        onReply={onReply ? triggerReply : undefined}
        onRegenerate={onRegenerate && messageId ? () => onRegenerate(messageId) : undefined}
        onFork={onFork && messageId ? () => onFork(messageId) : undefined}
        onDelete={onDelete && messageId ? handleDeleteClick : undefined}
        onConfirmDelete={handleConfirmDelete}
        onCancelDelete={handleCancelDelete}
      />
    </ChatBubble>
  );
}

/** Renders the user bubble with content, timestamp, and actions */
function UserBubbleContent({ show, hideAvatar, handleDoubleClick, handleTouchEnd, displayContent, showTimestamps, timestamp, confirmingDelete, handleCopy, copied, onReply, triggerReply, onDelete, messageId, handleDeleteClick, handleConfirmDelete, handleCancelDelete }: Readonly<{
  show: boolean; hideAvatar: boolean;
  handleDoubleClick: () => void; handleTouchEnd: () => void;
  displayContent: string; showTimestamps: boolean; timestamp?: string;
  confirmingDelete: boolean; handleCopy: () => void; copied: boolean;
  onReply?: (ref: ReplyReference) => void; triggerReply: () => void;
  onDelete?: (id: string) => void; messageId?: string;
  handleDeleteClick: () => void; handleConfirmDelete: () => void; handleCancelDelete: () => void;
}>) {
  if (!show) return null;
  return (
    <ChatBubble
      variant="user"
      isLastInGroup={!hideAvatar}
      onDoubleClick={handleDoubleClick}
      onTouchEnd={handleTouchEnd}
    >
      <MarkdownRenderer content={displayContent} />
      {showTimestamps && timestamp && (
        <span className="bubble-time">{formatTimestamp(timestamp)}</span>
      )}
      <FloatingActions
        confirmingDelete={confirmingDelete}
        onCopy={handleCopy}
        copied={copied}
        onReply={onReply ? triggerReply : undefined}
        onDelete={onDelete && messageId ? handleDeleteClick : undefined}
        onConfirmDelete={handleConfirmDelete}
        onCancelDelete={handleCancelDelete}
      />
    </ChatBubble>
  );
}

/**
 * Renderiza uma bolha de mensagem individual (usuário ou assistente).
 * Estilo Liquid Glass com avatar acima da bolha.
 * Envolvido com React.memo para evitar re-renders quando outras mensagens mudam.
 *
 * Layout 3 camadas (assistant, progressive disclosure via showReasoning):
 *   1. [Avatar] [ToolPills]                             ← se showReasoning
 *      [ThinkingBlock]                                  ← respeita thinkingMode (visible/hidden)
 *      [ToolExpandedPanel]                              ← se showReasoning e tools expandidos
 *   2. [Bolha com texto]                                ← sempre visível (se tem conteúdo)
 */
export const MessageBubble = memo(function MessageBubble({
  role,
  content,
  timestamp,
  quickActions,
  toolSteps,
  thinkingContent,
  replyTo,
  messageId,
  onReply,
  bookmarked,
  onBookmark,
  onRegenerate,
  onFork,
  childSessions,
  onNavigateToChild,
  attachments,
  hideAvatar = false,
  agentAvatar,
  senderName,
  showSenderName = false,
  agentInfo,
  onDelete,
  isLastTodoMessage = false,
  errorCategory,
  errorDetail,
  onRetry,
  metadata,
}: MessageBubbleProps) {
  const isUser = role === "user";
  const showTimestamps = useSettingsStore((s) => s.showTimestamps);
  const showReasoning = useSettingsStore((s) => s.showReasoning);
  const [copied, setCopied] = useState(false);
  const [toolsExpanded, toggleToolsExpanded] = useCollapse(messageId ? `${messageId}:tools` : undefined);
  const [summaryExpanded, toggleSummaryExpanded] = useCollapse(messageId ? `${messageId}:summary` : undefined);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const lastTapRef = useRef<number>(0);

  const displayContent = useMemo(
    () => (isUser ? normalizeUserNewlines(content) : normalizeAssistantNewlines(sanitizeStreamContent(content))),
    [content, isUser],
  );

  // Verificar se tem conteúdo de texto para exibir na bolha
  const hasTextContent = displayContent.trim().length > 0;
  const hasTools = !isUser && toolSteps ? toolSteps.length : false;
  const hasThinking = !isUser && thinkingContent && showReasoning ? thinkingContent : false;

  // Check if message has invoke steps for separate SubAgentCard rendering (flag-gated)
  const isInvokeEnabled = useFlagsStore((s) => s.isEnabled(FLAGS.INVOKE_AGENT.key));

  const hasSubAgents = useMemo(() => {
    if (!isInvokeEnabled) return false;
    if (!toolSteps || toolSteps.length === 0) return false;
    return toolSteps.some((s) => {
      const name = normalizeToolName(s.toolName);
      return name === "invoke";
    });
  }, [toolSteps, isInvokeEnabled]);

  // Extrair sugestões de plugin/skill dos tool steps (cards standalone)
  const { pluginSuggestions, skillSuggestions } = useSuggestions(toolSteps);

  // Derivar perguntas respondidas dos tool steps (persistidos no backend)
  const answeredQuestions = useMemo(
    () => deriveAnsweredQuestions(toolSteps),
    [toolSteps],
  );

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Silencioso
    }
  }, [content]);

  const triggerReply = useCallback(() => {
    if (onReply) {
      onReply({
        messageId: messageId || "",
        content: content.slice(0, 200),
        role,
      });
    }
  }, [onReply, content, role, messageId]);

  const handleDoubleClick = useCallback(() => {
    triggerReply();
  }, [triggerReply]);

  const handleTouchEnd = useCallback(() => {
    const now = Date.now();
    if (now - lastTapRef.current < 350) {
      triggerReply();
      lastTapRef.current = 0;
    } else {
      lastTapRef.current = now;
    }
  }, [triggerReply]);

  const handleDeleteClick = useCallback(() => {
    setConfirmingDelete(true);
  }, []);

  const handleConfirmDelete = useCallback(() => {
    if (onDelete && messageId) {
      onDelete(messageId);
    }
    setConfirmingDelete(false);
  }, [onDelete, messageId]);

  const handleCancelDelete = useCallback(() => {
    setConfirmingDelete(false);
  }, []);

  // A bolha unificada aparece para assistant quando tem qualquer conteúdo processável
  // ou quando é uma mensagem de erro (errorDetail/errorCategory) — mesmo sem texto parcial
  const hasError = !!(errorDetail || (errorCategory && errorCategory !== "auth_resolved"));
  const showAssistantBubble = !isUser && !!(hasThinking || hasTools || hasTextContent || hasError);

  return (
    <div
      data-testid={`message-${isUser ? 'user' : 'assistant'}`}
      className={cn(
        "message-bubble-container flex max-w-[92%] min-w-0 group gap-1.5 items-end",
        isUser && "ml-auto flex-row-reverse",
      )}
    >
      {/* Avatar lateral — só visível na última mensagem do grupo (alinhado ao bottom) */}
      {!hideAvatar ? (
        <ChatAvatar
          variant={isUser ? 'user' : 'assistant'}
          src={agentAvatar}
          name={senderName}
          agentInfo={agentInfo}
          className="mb-0.5 shrink-0"
        />
      ) : (
        /* Spacer invisível pra manter alinhamento das bolhas quando sem avatar */
        <div className="w-8 shrink-0" />
      )}

      {/* Conteúdo */}
      <div className={cn("min-w-0", isUser ? "w-fit max-w-full ml-auto" : "w-fit max-w-full")}>
        {/* Referência de reply */}
        <ReplyReferenceBlock replyTo={replyTo} />

        {/* Anexos: imagens como preview, outros como chip com nome */}
        <AttachmentsBlock attachments={attachments} isUser={isUser} />

        {/* ── Bolha unificada assistant ── */}
        <AssistantBubbleContent
          show={showAssistantBubble}
          hideAvatar={hideAvatar}
          handleDoubleClick={handleDoubleClick}
          handleTouchEnd={handleTouchEnd}
          showSenderName={showSenderName}
          senderName={senderName}
          hasThinking={hasThinking}
          thinkingContent={thinkingContent}
          messageId={messageId}
          metadata={metadata}
          hasTools={hasTools}
          toolSteps={toolSteps}
          showReasoning={showReasoning}
          toolsExpanded={toolsExpanded}
          toggleToolsExpanded={toggleToolsExpanded}
          summaryExpanded={summaryExpanded}
          toggleSummaryExpanded={toggleSummaryExpanded}
          childSessions={childSessions}
          onNavigateToChild={onNavigateToChild}
          hasTextContent={hasTextContent}
          displayContent={displayContent}
          errorCategory={errorCategory}
          errorDetail={errorDetail}
          onRetry={onRetry}
          quickActions={quickActions}
          showTimestamps={showTimestamps}
          timestamp={timestamp}
          confirmingDelete={confirmingDelete}
          handleCopy={handleCopy}
          copied={copied}
          onReply={onReply}
          triggerReply={triggerReply}
          onRegenerate={onRegenerate}
          onFork={onFork}
          onDelete={onDelete}
          handleDeleteClick={handleDeleteClick}
          handleConfirmDelete={handleConfirmDelete}
          handleCancelDelete={handleCancelDelete}
        />

        {/* User bubble — simples, sem thinking/tools */}
        <UserBubbleContent
          show={isUser && hasTextContent}
          hideAvatar={hideAvatar}
          handleDoubleClick={handleDoubleClick}
          handleTouchEnd={handleTouchEnd}
          displayContent={displayContent}
          showTimestamps={showTimestamps}
          timestamp={timestamp}
          confirmingDelete={confirmingDelete}
          handleCopy={handleCopy}
          copied={copied}
          onReply={onReply}
          triggerReply={triggerReply}
          onDelete={onDelete}
          messageId={messageId}
          handleDeleteClick={handleDeleteClick}
          handleConfirmDelete={handleConfirmDelete}
          handleCancelDelete={handleCancelDelete}
        />

        {/* Post-bubble content: todos, sub-agents, plans, suggestions, questions, metadata */}
        <PostBubbleContent
          hasTools={!!hasTools}
          toolSteps={toolSteps}
          isLastTodoMessage={isLastTodoMessage}
          hasSubAgents={hasSubAgents}
          childSessions={childSessions}
          onNavigateToChild={onNavigateToChild}
          pluginSuggestions={pluginSuggestions}
          skillSuggestions={skillSuggestions}
          answeredQuestions={answeredQuestions}
          isUser={isUser}
          metadata={metadata}
          messageId={messageId}
        />
      </div>
    </div>
  );
}, (prev, next) => {
  // Comparação custom — ignora callbacks (refs estáveis via Zustand/useCallback)
  // para evitar re-renders desnecessários quando o parent re-renderiza
  return (
    prev.role === next.role &&
    prev.content === next.content &&
    prev.timestamp === next.timestamp &&
    prev.messageId === next.messageId &&
    prev.toolSteps === next.toolSteps &&
    prev.thinkingContent === next.thinkingContent &&
    prev.quickActions === next.quickActions &&
    prev.replyTo === next.replyTo &&
    prev.bookmarked === next.bookmarked &&
    prev.hideAvatar === next.hideAvatar &&
    prev.agentAvatar === next.agentAvatar &&
    prev.agentInfo === next.agentInfo &&
    prev.senderName === next.senderName &&
    prev.showSenderName === next.showSenderName &&
    prev.isLastTodoMessage === next.isLastTodoMessage &&
    prev.childSessions === next.childSessions &&
    prev.errorCategory === next.errorCategory &&
    prev.errorDetail === next.errorDetail &&
    prev.metadata?.modelId === next.metadata?.modelId &&
    prev.metadata?.providerId === next.metadata?.providerId &&
    prev.metadata?.durationMs === next.metadata?.durationMs &&
    prev.metadata?.ttftMs === next.metadata?.ttftMs &&
    prev.metadata?.interTokenLatencyMs === next.metadata?.interTokenLatencyMs &&
    prev.metadata?.workingDirectory === next.metadata?.workingDirectory &&
    prev.metadata?.tokens === next.metadata?.tokens &&
    prev.metadata?.cost === next.metadata?.cost &&
    prev.onRetry === next.onRetry
  );
});

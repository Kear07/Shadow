"use client";

import { useMemo, memo } from "react";
import { Divider, Tooltip, ChatAvatar } from "@/design-system";
import { StreamingText } from "./StreamingText";
import { ProcessingStrings } from "./ProcessingPill";
import { useSettingsStore } from "@/store/settingsStore";
import { ThinkingBlock } from "./ThinkingBlock";
import { ToolPills, ToolExpandedPanel, CollapsedToolSummary, InlineTodoSummary, InlinePlanSummary, hasPlanStep } from "./ToolDetails";
import { AgentsPanel } from "./SubAgentCard";
import { PluginSuggestionCard } from "./PluginSuggestionCard";
import { SkillSuggestionCard } from "./SkillSuggestionCard";
import { ChatErrorBoundary } from "./ChatErrorBoundary";
import { sanitizeStreamContent, normalizeToolName, normalizeAssistantNewlines } from "./utils";
import { useCollapse } from "./CollapseContext";
import { useFlagsStore } from "@/store/flagsStore";
import { FLAGS } from "@/lib/flag-keys";
import { useSuggestions } from "./useSuggestions";
import type { ToolStep, ChildSessionInfo } from "@shadow/shared";

interface StreamingBubbleProps {
  content: string;
  thinkingContent?: string;
  toolSteps?: ToolStep[];
  /** Callback para abortar a execução atual */
  onAbort?: () => void;
  /** Avatar image path for agent sessions (replaces Bot icon) */
  agentAvatar?: string;
  /** Nome do agente ativo para exibir ao lado do avatar */
  senderName?: string;
  /** Child sessions keyed by sessionId — for InvokeStepContent/TaskStepContent */
  childSessions?: Record<string, ChildSessionInfo>;
  /** Navigate to a child session */
  onNavigateToChild?: (childSessionId: string) => void;
}

/**
 * Bolha de mensagem em streaming — Liquid Glass unificada.
 *
 * Tudo dentro de uma única bolha, em sequência:
 *   1. [Thinking]  — collapsible (ThinkingBlock)
 *   2. [Tools]     — collapsible (ToolPills/CollapsedToolSummary + ToolExpandedPanel)
 *   3. [Response]  — StreamingText com dots
 *
 * Cada seção separada por divider sutil.
 */
export const StreamingBubble = memo(function StreamingBubble({
  content,
  thinkingContent,
  toolSteps,
  onAbort,
  agentAvatar,
  senderName,
  childSessions,
  onNavigateToChild,
}: StreamingBubbleProps) {
  const processedContent = useMemo(() => normalizeAssistantNewlines(sanitizeStreamContent(content)), [content]);

  const showReasoning = useSettingsStore((s) => s.showReasoning);
  const [toolsExpanded, toggleToolsExpanded] = useCollapse("__streaming__:tools");
  const [summaryExpanded, toggleSummaryExpanded] = useCollapse("__streaming__:summary");

  // ── Flags de exibição ──────────────────────────────────────────────
  const isThinking = !!thinkingContent && !processedContent;
  const hasTools = !!(toolSteps && toolSteps.length > 0);
  const hasContent = !!processedContent;
  const hasThinking = !!thinkingContent && showReasoning;

  // Sugestões de plugin/skill dos tool steps (cards standalone)
  const { pluginSuggestions, skillSuggestions } = useSuggestions(toolSteps);

  // Check if message has sub-agent steps (invoke/task) for separate rendering
  const isInvokeEnabled = useFlagsStore((s) => s.isEnabled(FLAGS.INVOKE_AGENT.key));

  const hasSubAgents = useMemo(() => {
    if (!isInvokeEnabled) return false;
    if (!toolSteps || toolSteps.length === 0) return false;
    return toolSteps.some((s) => {
      const name = normalizeToolName(s.toolName);
      return name === "invoke";
    });
  }, [toolSteps, isInvokeEnabled]);

  // Indicador "Pensando" — quando não tem nenhum conteúdo visual ainda
  const hasVisualIndicator = hasTools || hasThinking;
  const showPensando = !processedContent && !hasVisualIndicator;

  // A bolha aparece quando tem qualquer conteúdo
  const showBubble = hasThinking || hasTools || hasContent;

  return (
    <div className="message-bubble-container flex max-w-[92%] min-w-0 group gap-1.5 items-end" data-testid="streaming-bubble">
      {/* Avatar lateral — sempre visível durante streaming */}
      <ChatAvatar
        variant="assistant"
        src={agentAvatar}
        name={senderName}
        className="mb-0.5 shrink-0"
      />

      {/* Conteúdo */}
      <div className="min-w-0 flex-1">
        {/* Processing indicator — quando não tem conteúdo visual ainda */}
        {showPensando && (
          <div className="flex items-center gap-2 mb-1.5">
            <ProcessingStrings />
          </div>
        )}

      {/* ── Bolha unificada: thinking → tools → response ─────────────── */}
      {/* The bubble is always mounted once streaming starts (showBubble guard).
          Internal sections use CSS grid 0fr→1fr transitions for smooth
          height changes as content arrives/leaves — no layout jumps. */}
      {showBubble && (
        <div className="min-w-0 w-fit max-w-full">
          <div className="bubble rounded-xl rounded-bl-sm px-3 py-2 text-sm leading-relaxed overflow-hidden streaming-bubble-grow">

            {/* 1. Thinking — grows in when thinking arrives */}
            <div className="streaming-section" data-visible={hasThinking}>
              <div className="streaming-section-inner">
                {hasThinking && (
                  <ThinkingBlock
                    content={thinkingContent}
                    isStreaming={isThinking}
                    messageId="__streaming__"
                  />
                )}
              </div>
            </div>

            {/* Divider: thinking → tools */}
            <div className="streaming-section" data-visible={hasThinking && hasTools}>
              <div className="streaming-section-inner">
                <Divider className="my-1.5 bg-muted-foreground/10" />
              </div>
            </div>

            {/* 2. Tools — dentro da bolha, collapsible */}
            <div className="streaming-section" data-visible={hasTools}>
              <div className="streaming-section-inner">
                {hasTools && (
                  <>
                    {/* showReasoning ON: ToolPills detalhado */}
                    {showReasoning ? (
                      <ToolPills
                        steps={toolSteps}
                        isExpanded={toolsExpanded}
                        onToggle={toggleToolsExpanded}
                        onAbort={onAbort}
                      />
                    ) : (
                      <CollapsedToolSummary
                        toolSteps={toolSteps}
                        hasThinking={hasThinking}
                        isExpanded={summaryExpanded}
                        onToggle={toggleSummaryExpanded}
                        onAbort={onAbort}
                      />
                    )}

                    {/* Tool steps expandidos */}
                    <div
                      className="collapsible-wrapper"
                      data-open={showReasoning ? toolsExpanded : summaryExpanded}
                    >
                      <div className="collapsible-inner">
                        <ChatErrorBoundary context="tool-details">
                          <ToolExpandedPanel steps={toolSteps} childSessions={childSessions} onNavigateToChild={onNavigateToChild} />
                        </ChatErrorBoundary>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* Divider: tools/thinking → response */}
            <div className="streaming-section" data-visible={(hasThinking || hasTools) && hasContent}>
              <div className="streaming-section-inner">
                <Divider className="my-1.5 bg-muted-foreground/10" />
              </div>
            </div>

            {/* 3. Response — caret piscante do Streamdown substitui os dots */}
            <div className="streaming-section" data-visible={hasContent}>
              <div className="streaming-section-inner">
                {hasContent && (
                  <StreamingText content={processedContent} isAnimating />
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TodoList summary — sempre visível durante streaming (é sempre a última) */}
      {hasTools && toolSteps && (
        <InlineTodoSummary toolSteps={toolSteps} isLastTodoMessage={true} />
      )}

      {/* Sub-agents — timeline cards OUTSIDE the bubble, like prototype */}
      {hasSubAgents && toolSteps && (
        <AgentsPanel
          toolSteps={toolSteps}
          childSessions={childSessions}
          onNavigateToChild={onNavigateToChild}
        />
      )}

      {/* Plan summary — shows clickable plan chips during streaming */}
      {hasTools && toolSteps && hasPlanStep(toolSteps) && (
        <InlinePlanSummary toolSteps={toolSteps} />
      )}

      {/* Plugin suggestion cards — rendered below the message bubble */}
      {pluginSuggestions.length > 0 && (
        <div className="mt-1.5 space-y-1.5">
          {pluginSuggestions.map((data) => (
            <PluginSuggestionCard key={data.pluginId} data={data} />
          ))}
        </div>
      )}

      {/* Skill suggestion cards — rendered below the message bubble */}
      {skillSuggestions.length > 0 && (
        <div className="mt-1.5 space-y-1.5">
          {skillSuggestions.map((data) => (
            <SkillSuggestionCard key={data.skillId} data={data} />
          ))}
        </div>
      )}

      </div>{/* end min-w-0 flex-1 content wrapper */}
    </div>
  );
});

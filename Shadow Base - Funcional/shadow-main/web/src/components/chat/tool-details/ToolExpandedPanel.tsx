"use client";

import { useState, useEffect, useMemo, memo } from "react";
import { cn } from "@/lib/utils";
import type { ToolStep, ChildSessionInfo } from "@shadow/shared";
import { normalizeToolName, getToolSource } from "../utils";
import {
  TODO_TOOL_NAMES,
  EDIT_TOOL_NAMES,
  WRITE_TOOL_NAMES,
  SEARCH_TOOL_NAMES,
  PLAN_TOOL_NAMES,
  MEMORY_TOOL_NAMES,
  SUGGEST_PLUGIN_TOOL_NAMES,
  SUGGEST_SKILL_TOOL_NAMES,
  BASH_TOOL_NAMES,
  VIEW_TOOL_NAMES,
  WEB_FETCH_TOOL_NAMES,
  INTENT_TOOL_NAMES,
  SQL_TOOL_NAMES,
  AGENT_TOOL_NAMES,
  SOURCE_CATEGORY_ICONS,
  VARIANT_ICON_COLORS,
} from "./constants";
import { SourceChip } from "./SourceChip";
import { isTaskTool, isInvokeTool, getShortLabel, getStepDescription } from "./helpers";
import { useFlagsStore } from "@/store/flagsStore";
import { FLAGS } from "@/lib/flag-keys";
import { TaskStepContent } from "./TaskStepContent";
import { InvokeStepContent } from "./InvokeStepContent";
import { QuestionStepContent } from "./QuestionStepContent";
import { TodoWriteStepContent } from "./TodoWriteStepContent";
import { FileEditStepContent } from "./FileEditStepContent";
import { FileWriteStepContent } from "./FileWriteStepContent";
import { SearchStepContent } from "./SearchStepContent";
import { PlanStepContent } from "./PlanStepContent";
import { MemoryStepContent } from "./MemoryStepContent";
import { SuggestPluginStepContent } from "./SuggestPluginStepContent";
import { SuggestSkillStepContent } from "./SuggestSkillStepContent";
import { GenericStepContent } from "./GenericStepContent";
import { BashStepContent } from "./BashStepContent";
import { ViewStepContent } from "./ViewStepContent";
import { WebFetchStepContent } from "./WebFetchStepContent";
import { IntentStepContent } from "./IntentStepContent";
import { SQLStepContent } from "./SQLStepContent";
import { AgentStepContent } from "./AgentStepContent";
import {
  CheckCircle2,
  XCircle,
  CircleDot,
  Clock,
} from "lucide-react";
import { ToolPanel, ToolStepRow } from "@/design-system";

// ─── Status icon/color lookup (avoids nested ternaries) ────────────────

const STATUS_ICON_MAP = {
  completed: CheckCircle2,
  error: XCircle,
} as const;
const DEFAULT_STATUS_ICON = CircleDot;

const STATUS_COLOR_MAP: Record<string, string> = {
  completed: "text-success",
  error: "text-destructive",
};
const DEFAULT_STATUS_COLOR = "text-warning";

// ─── Tool name → Content component lookup ──────────────────────────────

type ToolNameSet = ReadonlySet<string>;
type ContentEntry = { check: ToolNameSet; Component: React.ComponentType<{ step: ToolStep }> };

const TOOL_CONTENT_LIST: ContentEntry[] = [
  { check: TODO_TOOL_NAMES, Component: TodoWriteStepContent },
  { check: EDIT_TOOL_NAMES, Component: FileEditStepContent },
  { check: WRITE_TOOL_NAMES, Component: FileWriteStepContent },
  { check: SEARCH_TOOL_NAMES, Component: SearchStepContent },
  { check: PLAN_TOOL_NAMES, Component: PlanStepContent },
  { check: MEMORY_TOOL_NAMES, Component: MemoryStepContent },
  { check: SUGGEST_PLUGIN_TOOL_NAMES, Component: SuggestPluginStepContent },
  { check: SUGGEST_SKILL_TOOL_NAMES, Component: SuggestSkillStepContent },
  { check: BASH_TOOL_NAMES, Component: BashStepContent },
  { check: VIEW_TOOL_NAMES, Component: ViewStepContent },
  { check: WEB_FETCH_TOOL_NAMES, Component: WebFetchStepContent },
  { check: INTENT_TOOL_NAMES, Component: IntentStepContent },
  { check: SQL_TOOL_NAMES, Component: SQLStepContent },
  { check: AGENT_TOOL_NAMES, Component: AgentStepContent },
];

const QUESTION_TOOL_NAME = "question";

/** Resolve the content component for a tool step by its normalized name. */
function resolveStepContentComponent(name: string): React.ComponentType<{ step: ToolStep }> {
  if (name === QUESTION_TOOL_NAME) return QuestionStepContent;
  for (const { check, Component } of TOOL_CONTENT_LIST) {
    if (check.has(name)) return Component;
  }
  return GenericStepContent;
}

// ─── Duration formatting helper ─────────────────────────────────────

function formatStepDuration(startedAt?: string, completedAt?: string): string {
  if (!startedAt || !completedAt) return "";
  const ms = new Date(completedAt).getTime() - new Date(startedAt).getTime();
  if (ms < 0 || ms >= 600000) return "";
  return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
}

// ─── Category icon helper ───────────────────────────────────────────

function renderCategoryIcon(source: ReturnType<typeof getToolSource>): React.JSX.Element | undefined {
  if (!source?.category) return undefined;
  const CategoryIcon = SOURCE_CATEGORY_ICONS[source.category];
  if (!CategoryIcon) return undefined;
  return <CategoryIcon className={cn("h-2.5 w-2.5", VARIANT_ICON_COLORS[source.variant])} />;
}

/**
 * Renders the inner content for a single tool step, handling task/invoke
 * (which need child session props) separately from generic tool steps.
 */
function StepContentRenderer({
  step,
  childSessions,
  resolveChildSession,
  onNavigateToChild,
}: Readonly<{
  step: ToolStep;
  childSessions?: Record<string, ChildSessionInfo>;
  resolveChildSession: (step: ToolStep) => ChildSessionInfo | undefined;
  onNavigateToChild?: (childSessionId: string) => void;
}>) {
  if (isInvokeTool(step)) {
    return (
      <InvokeStepContent
        step={step}
        childSessionInfo={step.childSessionId ? childSessions?.[step.childSessionId] : undefined}
        onNavigate={onNavigateToChild}
      />
    );
  }
  if (isTaskTool(step)) {
    return (
      <TaskStepContent
        step={step}
        childSessionInfo={resolveChildSession(step)}
        onNavigate={onNavigateToChild}
      />
    );
  }
  const ContentComponent = resolveStepContentComponent(normalizeToolName(step.toolName));
  return <ContentComponent step={step} />;
}

/**
 * Painel expandido de tool steps — renderizado entre a linha do avatar e a bolha.
 * Cada step é colapsável individualmente.
 * Por padrão, apenas steps em execução (running) ficam expandidos.
 */
export const ToolExpandedPanel = memo(function ToolExpandedPanel({
  steps,
  childSessions,
  onNavigateToChild,
}: {
  steps: ToolStep[];
  /** Mapa de sessões filhas para exibir live status nos steps do tipo task */
  childSessions?: Record<string, ChildSessionInfo>;
  /** Callback para navegar para a view de uma sessão filha */
  onNavigateToChild?: (childSessionId: string) => void;
}) {
  // Build a reverse lookup to match ToolStep → ChildSession.
  // Primary: match by toolCallId (emitted in both SSE events for direct linkage).
  // Fallback: match by description (only when unambiguous — single candidate).
  const resolveChildSession = useMemo(() => {
    if (!childSessions) return (_step: ToolStep) => undefined as ChildSessionInfo | undefined;

    // Index child sessions by toolCallId for O(1) lookup
    const byToolCallId = new Map<string, ChildSessionInfo>();
    // Index by description — store arrays to detect ambiguity
    const byDescription = new Map<string, ChildSessionInfo[]>();
    for (const cs of Object.values(childSessions)) {
      if (cs.toolCallId) byToolCallId.set(cs.toolCallId, cs);
      if (cs.description) {
        const list = byDescription.get(cs.description) || [];
        list.push(cs);
        byDescription.set(cs.description, list);
      }
    }

    return (step: ToolStep): ChildSessionInfo | undefined => {
      // Prefer explicit session link
      if (step.childSessionId) return childSessions[step.childSessionId];

      // Primary: match by toolCallId (LLM's tool_call_id shared between both SSE events)
      if (step.toolCallId && byToolCallId.has(step.toolCallId)) {
        return byToolCallId.get(step.toolCallId);
      }

      // Fallback: match by description only when exactly one candidate (no ambiguity)
      const args = step.args;
      const desc = args?.description as string | undefined;
      if (desc) {
        const candidates = byDescription.get(desc);
        if (candidates?.length === 1) return candidates[0];
      }

      return undefined;
    };
  }, [childSessions]);

  // Filter out invoke steps when flag is ON — they render in AgentsPanel.
  // Task steps always stay here in the normal tool panel.
  const isInvokeEnabled = useFlagsStore((s) => s.isEnabled(FLAGS.INVOKE_AGENT.key));
  const filteredSteps = useMemo(
    () => isInvokeEnabled ? steps.filter((s) => !isInvokeTool(s)) : steps,
    [steps, isInvokeEnabled],
  );

  // Inicializa com apenas os steps running expandidos
  const [expandedSteps, setExpandedSteps] = useState<Set<string>>(
    () => new Set(filteredSteps.filter((s) => s.status === "running").map((s) => s.id)),
  );

  // Quando novos steps aparecem (streaming), expandir apenas se estiverem running.
  // Quando um step muda de running para completed/error, colapsar automaticamente.
  useEffect(() => {
    setExpandedSteps((prev) => {
      const next = new Set<string>();

      for (const s of filteredSteps) {
        if (s.status === "running" || prev.has(s.id)) {
          next.add(s.id);
        }
      }

      return next;
    });
  }, [filteredSteps]);

  const toggleStep = (stepId: string) => {
    setExpandedSteps((prev) => {
      const next = new Set(prev);
      if (next.has(stepId)) {
        next.delete(stepId);
      } else {
        next.add(stepId);
      }
      return next;
    });
  };

  // If all steps were filtered out (all invoke/task), don't render the panel
  if (filteredSteps.length === 0) return null;

  return (
    <ToolPanel>
      {filteredSteps.map((step) => {
          const isExpanded = expandedSteps.has(step.id);
          const description = getStepDescription(step);
          const source = getToolSource(step.toolName, step.metadata);
          const StatusIcon = STATUS_ICON_MAP[step.status as keyof typeof STATUS_ICON_MAP] ?? DEFAULT_STATUS_ICON;
          const statusColor = STATUS_COLOR_MAP[step.status] ?? DEFAULT_STATUS_COLOR;
          const duration = formatStepDuration(step.startedAt, step.completedAt);

          return (
            <ToolStepRow
              key={step.id}
              statusIcon={<StatusIcon className={cn("h-2.5 w-2.5", statusColor)} />}
              categoryIcon={renderCategoryIcon(source)}
              label={description || getShortLabel(step)}
              chips={<SourceChip source={source} hideIcon />}
              duration={duration || undefined}
              durationIcon={duration ? <Clock className="h-2 w-2" /> : undefined}
              expanded={isExpanded}
              onToggle={() => toggleStep(step.id)}
            >
              <StepContentRenderer
                step={step}
                childSessions={childSessions}
                resolveChildSession={resolveChildSession}
                onNavigateToChild={onNavigateToChild}
              />
            </ToolStepRow>
          );
        })}
    </ToolPanel>
  );
});

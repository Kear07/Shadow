/**
 * tool-details/ barrel — re-exports all public API from the ToolDetails decomposition.
 *
 * Consumers should import from here (or from the parent ToolDetails.tsx re-export).
 */

// ── Constants ────────────────────────────────────────────────────────
export {
  READABLE_TOOL_NAMES,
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
  SOURCE_CHIP_STYLES,
  SOURCE_CATEGORY_ICONS,
  VARIANT_ICON_COLORS,
} from "./constants";

// ── Shared helpers ───────────────────────────────────────────────────
export {
  extractFileName,
  extractRelativePath,
  truncateCode,
  isTaskTool,
  getShortLabel,
  getStepDescription,
} from "./helpers";

// ── Atomic components ────────────────────────────────────────────────
export { SourceChip } from "./SourceChip";

// ── Step content components ──────────────────────────────────────────
export { TaskStepContent } from "./TaskStepContent";
export { QuestionStepContent } from "./QuestionStepContent";
export { TodoWriteStepContent } from "./TodoWriteStepContent";
export { FileEditStepContent } from "./FileEditStepContent";
export { FileWriteStepContent } from "./FileWriteStepContent";
export { SearchStepContent } from "./SearchStepContent";
export { PlanStepContent } from "./PlanStepContent";
export { MemoryStepContent } from "./MemoryStepContent";
export { SuggestPluginStepContent } from "./SuggestPluginStepContent";
export { SuggestSkillStepContent } from "./SuggestSkillStepContent";
export { GenericStepContent } from "./GenericStepContent";
export { BashStepContent } from "./BashStepContent";
export { ViewStepContent } from "./ViewStepContent";
export { WebFetchStepContent } from "./WebFetchStepContent";
export { IntentStepContent } from "./IntentStepContent";
export { SQLStepContent } from "./SQLStepContent";
export { AgentStepContent } from "./AgentStepContent";

// ── Composite components (public API — used by MessageBubble, StreamingBubble, ChatPanel) ──
export { CollapsedToolSummary } from "./CollapsedToolSummary";
export { ToolPills } from "./ToolPills";
export { ToolExpandedPanel } from "./ToolExpandedPanel";
export { InlineTodoSummary, hasTodoWriteStep } from "./InlineTodoSummary";
export { InlinePlanSummary, hasPlanStep } from "./InlinePlanSummary";

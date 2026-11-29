/**
 * ToolDetails.tsx — thin re-export facade.
 *
 * All implementation has moved to ./tool-details/.
 * This file exists for backward compatibility so existing imports
 * from "./ToolDetails" continue to work without changes.
 */

export {
  // Composite components used by MessageBubble, StreamingBubble
  CollapsedToolSummary,
  ToolPills,
  ToolExpandedPanel,
  InlineTodoSummary,
  hasTodoWriteStep,
  InlinePlanSummary,
  hasPlanStep,
  // Constants re-exported for ChatPanel and tests
  TODO_TOOL_NAMES,
} from "./tool-details";

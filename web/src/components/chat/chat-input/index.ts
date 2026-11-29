/**
 * Re-exports do módulo chat-input.
 *
 * @module chat-input
 */

// Funções puras de parsing/expansão de mentions
export { detectMention, expandMentions } from "./mention-utils";
export type { MentionContext } from "./mention-utils";

// Hook de @mention (agents only)
export { useMention } from "./useMention";
export type { UseMentionOptions, UseMentionReturn } from "./useMention";

// Hook de skills popover (/ — universal: skills, MCP, files, prompts)
export { useSkillPopover } from "./useSkillPopover";
export type { SkillItem, SkillItemKind, SkillSection, UseSkillPopoverOptions, UseSkillPopoverReturn } from "./useSkillPopover";

// Componentes do popover de skills
export { SkillsPopover, SkillsEmptyState } from "./SkillsPopover";

import type { ToolSource } from "../utils";
import {
  Terminal,
  Zap,
  Globe,
  Plug,
  Brain,
  Bot,
  HelpCircle,
  Crosshair,
  Database,
  Eye,
} from "lucide-react";

// Nomes de ferramentas que têm conteúdo legível (mostrar como markdown)
export const READABLE_TOOL_NAMES = new Set(["read", "read_file", "fetch", "webfetch", "web_fetch", "fetch_url"]);

// Nomes de ferramentas de task list (todowrite)
export const TODO_TOOL_NAMES = new Set(["todowrite", "todo_write", "todo"]);

// Nomes de ferramentas de edição de arquivo
export const EDIT_TOOL_NAMES = new Set(["edit", "edit_file"]);

// Nomes de ferramentas de escrita/criação de arquivo
export const WRITE_TOOL_NAMES = new Set(["write", "write_file", "create_file", "create"]);

// Nomes de ferramentas de busca (glob/grep)
export const SEARCH_TOOL_NAMES = new Set(["glob", "grep", "search", "search_files", "find_files"]);

// Nomes de ferramentas de planos/specs
export const PLAN_TOOL_NAMES = new Set(["plans"]);

// Nomes de ferramentas de memória persistente
export const MEMORY_TOOL_NAMES = new Set(["memory_save", "memory_search", "memory_list"]);

// Nomes de ferramentas de sugestão de plugin
export const SUGGEST_PLUGIN_TOOL_NAMES = new Set(["suggest_plugin"]);

// Nomes de ferramentas de sugestão de skill
export const SUGGEST_SKILL_TOOL_NAMES = new Set(["suggest_skill"]);

// ── Copilot CLI tool groups ─────────────────────────────────────────

// Terminal/bash tools (CLI's shell execution)
export const BASH_TOOL_NAMES = new Set([
  "bash", "write_bash", "read_bash", "stop_bash", "list_bash",
]);

// File viewer tools (CLI reads file content)
export const VIEW_TOOL_NAMES = new Set(["view"]);

// Web fetch tools (CLI fetches URLs)
export const WEB_FETCH_TOOL_NAMES = new Set([
  "web_fetch", "webfetch", "fetch", "fetch_url",
]);

// Intent reporting (CLI internal — shows what the agent plans to do)
export const INTENT_TOOL_NAMES = new Set(["report_intent"]);

// SQL tools (CLI executes queries)
export const SQL_TOOL_NAMES = new Set(["sql"]);

// Agent tools (CLI reads/lists agents)
export const AGENT_TOOL_NAMES = new Set(["read_agent", "list_agents"]);

/** Mapping from ToolSource variant to Tailwind classes (semantic tokens) */
export const SOURCE_CHIP_STYLES: Record<ToolSource["variant"], string> = {
  zinc: "bg-muted/50 text-muted-foreground border-border",
  blue: "bg-info/10 text-info border-info/20",
  purple: "bg-purple/10 text-purple border-purple/20",
  amber: "bg-warning/10 text-warning border-warning/20",
  emerald: "bg-success/10 text-success border-success/20",
};

/** Ícone por categoria de ToolSource */
export const SOURCE_CATEGORY_ICONS: Record<NonNullable<ToolSource["category"]>, React.ComponentType<{ className?: string }>> = {
  terminal: Terminal,
  skill: Zap,
  browser: Globe,
  mcp: Plug,
  memory: Brain,
  subagent: Bot,
  question: HelpCircle,
  intent: Crosshair,
  sql: Database,
  viewer: Eye,
};

/** Cor do ícone por variante (semantic tokens) */
export const VARIANT_ICON_COLORS: Record<ToolSource["variant"], string> = {
  zinc: "text-muted-foreground",
  blue: "text-info",
  purple: "text-purple",
  amber: "text-warning",
  emerald: "text-success",
};


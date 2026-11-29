/**
 * Helpers mínimos de localStorage para dados de sessão que o ghost-server não gerencia.
 *
 * O ghost-server é a fonte de verdade para sessões (lista, mensagens, títulos).
 * Estes helpers guardam apenas estado client-side:
 *   - lastActiveSessionId: qual sessão restaurar ao abrir o app
 *   - drafts: rascunhos de mensagem por sessão (texto sendo digitado)
 *   - directories: diretório de trabalho associado a cada sessão
 */

/**
 * Special key used as session ID for per-session blocklists (MCP, skills)
 * before a real session is created. When the first message is sent and a
 * session is created, pending data is migrated to the real session ID.
 */
export const PENDING_SESSION_KEY = '__pending__';

const KEYS = {
  lastSession: 'shadow-last-session',
  drafts: 'shadow-drafts',
  directories: 'shadow-session-dirs',
  inputModes: 'shadow-session-input-modes',
  thinkingBudgets: 'shadow-session-thinking-budgets',
  mcpDisabled: 'shadow-session-mcp-disabled',
  skillsDisabled: 'shadow-session-skills-disabled',
  contextUsage: 'shadow-session-context-usage',
} as const;

// ─── Last Active Session ─────────────────────────────────────────

export function getLastActiveSessionId(): string | null {
  try {
    return localStorage.getItem(KEYS.lastSession);
  } catch {
    return null;
  }
}

export function setLastActiveSessionId(id: string | null): void {
  try {
    if (id) {
      localStorage.setItem(KEYS.lastSession, id);
    } else {
      localStorage.removeItem(KEYS.lastSession);
    }
  } catch {
    // localStorage indisponível (SSR, private browsing) — ignorar
  }
}

// ─── Drafts ──────────────────────────────────────────────────────

function readDrafts(): Record<string, string> {
  try {
    const raw = localStorage.getItem(KEYS.drafts);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeDrafts(drafts: Record<string, string>): void {
  try {
    const nonEmpty = Object.fromEntries(
      Object.entries(drafts).filter(([, v]) => v.trim()),
    );
    if (Object.keys(nonEmpty).length === 0) {
      localStorage.removeItem(KEYS.drafts);
    } else {
      localStorage.setItem(KEYS.drafts, JSON.stringify(nonEmpty));
    }
  } catch {
    // intentionally ignored — localStorage unavailable (SSR, private browsing)
  }
}

export function getDraft(sessionId: string): string {
  return readDrafts()[sessionId] ?? '';
}

export function saveDraft(sessionId: string, draft: string): void {
  const drafts = readDrafts();
  const trimmed = draft.trim();
  // Não persistir triggers de popover como draft (/, @)
  if (trimmed && trimmed !== '/' && trimmed !== '@') {
    drafts[sessionId] = draft;
  } else {
    delete drafts[sessionId];
  }
  writeDrafts(drafts);
}

export function clearDraft(sessionId: string): void {
  const drafts = readDrafts();
  delete drafts[sessionId];
  writeDrafts(drafts);
}

// ─── Directories ─────────────────────────────────────────────────

interface SessionDirInfo {
  workingDirectory: string;
  gitBranch?: string;
  isWorktree?: boolean;
}

function readDirectories(): Record<string, SessionDirInfo> {
  try {
    const raw = localStorage.getItem(KEYS.directories);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeDirectories(dirs: Record<string, SessionDirInfo>): void {
  try {
    if (Object.keys(dirs).length === 0) {
      localStorage.removeItem(KEYS.directories);
    } else {
      localStorage.setItem(KEYS.directories, JSON.stringify(dirs));
    }
  } catch {
    // intentionally ignored — localStorage unavailable (SSR, private browsing)
  }
}

export function getSessionDirectory(sessionId: string): SessionDirInfo | undefined {
  return readDirectories()[sessionId];
}

export function setSessionDirectory(
  sessionId: string,
  workingDirectory: string,
  gitBranch: string | null,
  isWorktree?: boolean,
): void {
  const dirs = readDirectories();
  if (workingDirectory) {
    dirs[sessionId] = {
      workingDirectory,
      gitBranch: gitBranch ?? undefined,
      isWorktree: isWorktree ?? undefined,
    };
  } else {
    delete dirs[sessionId];
  }
  writeDirectories(dirs);
}

export function removeSessionDirectory(sessionId: string): void {
  const dirs = readDirectories();
  delete dirs[sessionId];
  writeDirectories(dirs);
}

// ─── Input Modes ─────────────────────────────────────────────────

type InputMode = 'build' | 'plan';

function readInputModes(): Record<string, InputMode> {
  try {
    const raw = localStorage.getItem(KEYS.inputModes);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeInputModes(modes: Record<string, InputMode>): void {
  try {
    if (Object.keys(modes).length === 0) {
      localStorage.removeItem(KEYS.inputModes);
    } else {
      localStorage.setItem(KEYS.inputModes, JSON.stringify(modes));
    }
  } catch {
    // intentionally ignored — localStorage unavailable (SSR, private browsing)
  }
}

export function getSessionInputMode(sessionId: string): InputMode | undefined {
  const value = readInputModes()[sessionId];
  // Validar: localStorage pode conter dados corrompidos
  if (value === 'build' || value === 'plan') return value;
  return undefined;
}

export function setSessionInputMode(sessionId: string, mode: InputMode): void {
  const modes = readInputModes();
  modes[sessionId] = mode;
  writeInputModes(modes);
}

export function removeSessionInputMode(sessionId: string): void {
  const modes = readInputModes();
  delete modes[sessionId];
  writeInputModes(modes);
}

// ─── Thinking Budget ─────────────────────────────────────────────

type ThinkingBudgetValue = 'off' | 'low' | 'medium' | 'high';

const VALID_THINKING_BUDGETS = new Set<string>(['off', 'low', 'medium', 'high']);

function readThinkingBudgets(): Record<string, ThinkingBudgetValue> {
  try {
    const raw = localStorage.getItem(KEYS.thinkingBudgets);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeThinkingBudgets(budgets: Record<string, ThinkingBudgetValue>): void {
  try {
    if (Object.keys(budgets).length === 0) {
      localStorage.removeItem(KEYS.thinkingBudgets);
    } else {
      localStorage.setItem(KEYS.thinkingBudgets, JSON.stringify(budgets));
    }
  } catch {
    // intentionally ignored — localStorage unavailable (SSR, private browsing)
  }
}

export function getSessionThinkingBudget(sessionId: string): ThinkingBudgetValue | undefined {
  const value = readThinkingBudgets()[sessionId];
  // Validate: localStorage may contain corrupted data
  if (value && VALID_THINKING_BUDGETS.has(value)) return value;
  return undefined;
}

export function setSessionThinkingBudget(sessionId: string, budget: ThinkingBudgetValue): void {
  const budgets = readThinkingBudgets();
  budgets[sessionId] = budget;
  writeThinkingBudgets(budgets);
}

export function removeSessionThinkingBudget(sessionId: string): void {
  const budgets = readThinkingBudgets();
  delete budgets[sessionId];
  writeThinkingBudgets(budgets);
}

// ─── Per-Session Blocklist Change Notification ──────────────────

/** Event name fired (same-tab) when a per-session blocklist is modified. */
export const SESSION_BLOCKLIST_CHANGED = "session-blocklist-changed";

/** Dispatches a same-tab custom event so UI components can re-read blocklists. */
function notifyBlocklistChange(kind: "mcp" | "skills", sessionId: string): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(SESSION_BLOCKLIST_CHANGED, { detail: { kind, sessionId } }));
  }
}

// ─── MCP Disabled Per-Session ────────────────────────────────────

function readMcpDisabled(): Record<string, string[]> {
  try {
    const raw = localStorage.getItem(KEYS.mcpDisabled);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeMcpDisabled(map: Record<string, string[]>): void {
  try {
    // Remove entries with empty arrays
    const nonEmpty = Object.fromEntries(
      Object.entries(map).filter(([, v]) => Array.isArray(v) && v.length > 0),
    );
    if (Object.keys(nonEmpty).length === 0) {
      localStorage.removeItem(KEYS.mcpDisabled);
    } else {
      localStorage.setItem(KEYS.mcpDisabled, JSON.stringify(nonEmpty));
    }
  } catch {
    // intentionally ignored — localStorage unavailable (SSR, private browsing)
  }
}

/** Returns the list of MCP server keys disabled for this session (empty = all enabled). */
export function getSessionDisabledMcpServers(sessionId: string): string[] {
  const list = readMcpDisabled()[sessionId];
  return Array.isArray(list) ? list : [];
}

/** Overwrites the disabled MCP server keys for this session. */
export function setSessionDisabledMcpServers(sessionId: string, keys: string[]): void {
  const map = readMcpDisabled();
  if (keys.length > 0) {
    map[sessionId] = keys;
  } else {
    delete map[sessionId];
  }
  writeMcpDisabled(map);
  notifyBlocklistChange("mcp", sessionId);
}

/** Toggles a single MCP server key in the session blocklist (add if absent, remove if present). */
export function toggleSessionMcpServer(sessionId: string, serverKey: string): void {
  const current = getSessionDisabledMcpServers(sessionId);
  const idx = current.indexOf(serverKey);
  if (idx >= 0) {
    current.splice(idx, 1);
  } else {
    current.push(serverKey);
  }
  setSessionDisabledMcpServers(sessionId, current);
}

export function removeSessionDisabledMcpServers(sessionId: string): void {
  const map = readMcpDisabled();
  delete map[sessionId];
  writeMcpDisabled(map);
}

// ─── Skills Disabled Per-Session ─────────────────────────────────

function readSkillsDisabled(): Record<string, string[]> {
  try {
    const raw = localStorage.getItem(KEYS.skillsDisabled);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeSkillsDisabled(map: Record<string, string[]>): void {
  try {
    // Remove entries with empty arrays
    const nonEmpty = Object.fromEntries(
      Object.entries(map).filter(([, v]) => Array.isArray(v) && v.length > 0),
    );
    if (Object.keys(nonEmpty).length === 0) {
      localStorage.removeItem(KEYS.skillsDisabled);
    } else {
      localStorage.setItem(KEYS.skillsDisabled, JSON.stringify(nonEmpty));
    }
  } catch {
    // intentionally ignored — localStorage unavailable (SSR, private browsing)
  }
}

/** Returns the list of skill unique IDs disabled for this session (empty = all enabled). */
export function getSessionDisabledSkills(sessionId: string): string[] {
  const list = readSkillsDisabled()[sessionId];
  return Array.isArray(list) ? list : [];
}

/** Overwrites the disabled skill unique IDs for this session. */
export function setSessionDisabledSkills(sessionId: string, uniqueIds: string[]): void {
  const map = readSkillsDisabled();
  if (uniqueIds.length > 0) {
    map[sessionId] = uniqueIds;
  } else {
    delete map[sessionId];
  }
  writeSkillsDisabled(map);
  notifyBlocklistChange("skills", sessionId);
}

/** Toggles a single skill unique ID in the session blocklist (add if absent, remove if present). */
export function toggleSessionSkill(sessionId: string, uniqueId: string): void {
  const current = getSessionDisabledSkills(sessionId);
  const idx = current.indexOf(uniqueId);
  if (idx >= 0) {
    current.splice(idx, 1);
  } else {
    current.push(uniqueId);
  }
  setSessionDisabledSkills(sessionId, current);
}

export function removeSessionDisabledSkills(sessionId: string): void {
  const map = readSkillsDisabled();
  delete map[sessionId];
  writeSkillsDisabled(map);
}

// ─── Context Usage ──────────────────────────────────────────────

interface ContextUsageInfo {
  estimatedTokens: number;
  contextLimit: number;
  usage: number;
  messageCount: number;
  breakdown?: {
    conversation: number;
    system: number;
    toolDefs: number;
  };
  model?: string;
}

function readContextUsage(): Record<string, ContextUsageInfo> {
  try {
    const raw = localStorage.getItem(KEYS.contextUsage);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeContextUsage(map: Record<string, ContextUsageInfo>): void {
  try {
    if (Object.keys(map).length === 0) {
      localStorage.removeItem(KEYS.contextUsage);
    } else {
      localStorage.setItem(KEYS.contextUsage, JSON.stringify(map));
    }
  } catch {
    // intentionally ignored — localStorage unavailable (SSR, private browsing)
  }
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function normalizeContextUsageInfo(value: unknown): ContextUsageInfo | null {
  if (!value || typeof value !== 'object') return null;
  const { estimatedTokens, contextLimit, usage, messageCount } = value as Partial<ContextUsageInfo>;
  if (
    !isFiniteNumber(estimatedTokens) ||
    !isFiniteNumber(contextLimit) ||
    !isFiniteNumber(usage) ||
    !isFiniteNumber(messageCount)
  ) {
    return null;
  }
  return {
    ...(value as ContextUsageInfo),
    usage: Math.min(1, Math.max(0, usage)),
  };
}

export function getSessionContextUsage(sessionId: string): ContextUsageInfo | null {
  const stored = readContextUsage()[sessionId];
  return normalizeContextUsageInfo(stored);
}

export function setSessionContextUsage(sessionId: string, info: ContextUsageInfo): void {
  const map = readContextUsage();
  map[sessionId] = info;
  writeContextUsage(map);
}

export function removeSessionContextUsage(sessionId: string): void {
  const map = readContextUsage();
  delete map[sessionId];
  writeContextUsage(map);
}

// ─── Cleanup ─────────────────────────────────────────────────────

/**
 * Remove dados locais de uma sessão deletada.
 */
export function cleanupSessionData(sessionId: string): void {
  clearDraft(sessionId);
  removeSessionDirectory(sessionId);
  removeSessionInputMode(sessionId);
  removeSessionThinkingBudget(sessionId);
  removeSessionDisabledMcpServers(sessionId);
  removeSessionDisabledSkills(sessionId);
  removeSessionContextUsage(sessionId);
}

/**
 * Quick Prompts — prompts rápidos configuráveis pelo usuário.
 * Persistidos no localStorage, consumidos pelo popover "/" (useSkillPopover) e pela QuickPromptsTab.
 */

export interface QuickPrompt {
  id: string;
  label: string;
  prompt: string;
}

const STORAGE_KEY = "shadow-quick-prompts";

/** Valida se o valor parseado tem o shape correto */
function isValidQuickPromptArray(value: unknown): value is QuickPrompt[] {
  return (
    Array.isArray(value) &&
    value.every(
      (p) =>
        typeof p === "object" &&
        p !== null &&
        typeof (p as Record<string, unknown>).id === "string" &&
        typeof (p as Record<string, unknown>).label === "string" &&
        typeof (p as Record<string, unknown>).prompt === "string",
    )
  );
}

/** Carrega prompts do localStorage. Retorna array vazio se não houver dados válidos. */
export function loadQuickPrompts(): QuickPrompt[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!isValidQuickPromptArray(parsed)) return [];
    return parsed;
  } catch {
    return [];
  }
}

/** Salva prompts no localStorage. */
export function saveQuickPrompts(prompts: QuickPrompt[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(prompts));
  } catch {
    // localStorage indisponível
  }
}

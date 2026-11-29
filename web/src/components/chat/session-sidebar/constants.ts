/** Largura da icon strip vertical L1 (px) */
export const ICON_STRIP_WIDTH = 48;

/** Largura mínima do painel de conteúdo L2 (px) — sem a icon strip */
export const CONTENT_PANEL_MIN_WIDTH = 252;

/** Limites de largura da sidebar (px) — inclui a icon strip de 48px */
export const SIDEBAR_MIN_WIDTH = 300;
export const SIDEBAR_MAX_WIDTH = 448;
export const SIDEBAR_DEFAULT_WIDTH = 304;

/** Limites de altura da lista de sessões (fração da viewport, 0-1) */
export const LIST_MIN_HEIGHT_VH = 0.2; // 20vh
export const LIST_MAX_HEIGHT_VH = 0.85; // 85vh
export const LIST_DEFAULT_HEIGHT_VH = 0.6; // 60vh

/** Chaves no localStorage para persistir dimensões */
export const SIDEBAR_WIDTH_KEY = "sidebar-width";
export const LIST_HEIGHT_KEY = "sidebar-list-height-vh";

/** How long (ms) completed sub-agents stay visible in the sidebar before fading out */
export const SUBAGENT_EXPIRE_MS = 5 * 60 * 1000; // 5 minutes

/** Lê largura persistida ou retorna o default */
export function getSavedWidth(): number {
  if (typeof window === "undefined") return SIDEBAR_DEFAULT_WIDTH;
  const saved = localStorage.getItem(SIDEBAR_WIDTH_KEY);
  if (!saved) return SIDEBAR_DEFAULT_WIDTH;
  const n = Number(saved);
  if (Number.isNaN(n) || n < SIDEBAR_MIN_WIDTH || n > SIDEBAR_MAX_WIDTH) return SIDEBAR_DEFAULT_WIDTH;
  return n;
}

/** Lê altura persistida (fração vh) ou retorna o default */
export function getSavedListHeight(): number {
  if (typeof window === "undefined") return LIST_DEFAULT_HEIGHT_VH;
  const saved = localStorage.getItem(LIST_HEIGHT_KEY);
  if (!saved) return LIST_DEFAULT_HEIGHT_VH;
  const n = Number(saved);
  if (Number.isNaN(n) || n < LIST_MIN_HEIGHT_VH || n > LIST_MAX_HEIGHT_VH) return LIST_DEFAULT_HEIGHT_VH;
  return n;
}

/** Plan status styles — used by PlansTabContent */
export const PLAN_STATUS_CONFIG: Record<
  string,
  { dot: string; bg: string; text: string; label: string; order: number }
> = {
  active: { dot: "bg-success", bg: "bg-success/20", text: "text-success", label: "Ativos", order: 0 },
  draft: { dot: "bg-warning", bg: "bg-warning/20", text: "text-warning", label: "Rascunhos", order: 1 },
  done: { dot: "bg-info", bg: "bg-info/20", text: "text-info", label: "Concluídos", order: 2 },
  archived: { dot: "bg-muted-foreground/50", bg: "bg-muted/30", text: "text-muted-foreground", label: "Arquivados", order: 3 },
};

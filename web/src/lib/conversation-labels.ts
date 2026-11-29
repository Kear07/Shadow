/**
 * Conditional UI labels for the Sessões → Conversas rename.
 *
 * When CONVERSATIONS_MULTI_AGENT flag is ON, returns "conversa/conversas".
 * When OFF, returns legacy "sessão/sessões".
 *
 * Pure functions — no hooks, safe to call anywhere.
 */

export interface ConversationLabels {
  readonly tabLabel: string;
  readonly singular: string;
  readonly plural: string;
  readonly newLabel: string;
  readonly searchPlaceholder: string;
  readonly renameLabel: string;
  readonly compactLabel: string;
  readonly deleteLabel: string;
  readonly compactedSuccess: string;
  readonly compactedFail: string;
  readonly compactedError: string;
  readonly summaryTitle: string;
  readonly currentLabel: string;
  readonly count: (n: number) => string;
  readonly emptyLabel: string;
  readonly emptySearchLabel: string;
}

const LEGACY_LABELS: ConversationLabels = {
  tabLabel: "Sessões",
  singular: "sessão",
  plural: "sessões",
  newLabel: "Nova sessão",
  searchPlaceholder: "Buscar sessões...",
  renameLabel: "Renomear sessão",
  compactLabel: "Compactar sessão",
  deleteLabel: "Deletar sessão",
  compactedSuccess: "Sessão compactada!",
  compactedFail: "Falha ao compactar sessão",
  compactedError: "Erro ao compactar sessão",
  summaryTitle: "Resumo da sessão",
  currentLabel: "Sessão atual",
  count: (n) => `${n} ${n === 1 ? "sessão" : "sessões"}`,
  emptyLabel: "Nenhuma sessão encontrada.",
  emptySearchLabel: "Nenhuma sessão encontrada para esta busca.",
};

const NEW_LABELS: ConversationLabels = {
  tabLabel: "Conversas",
  singular: "conversa",
  plural: "conversas",
  newLabel: "Nova conversa",
  searchPlaceholder: "Buscar conversas...",
  renameLabel: "Renomear conversa",
  compactLabel: "Compactar conversa",
  deleteLabel: "Deletar conversa",
  compactedSuccess: "Conversa compactada!",
  compactedFail: "Falha ao compactar conversa",
  compactedError: "Erro ao compactar conversa",
  summaryTitle: "Resumo da conversa",
  currentLabel: "Conversa atual",
  count: (n) => `${n} ${n === 1 ? "conversa" : "conversas"}`,
  emptyLabel: "Nenhuma conversa encontrada.",
  emptySearchLabel: "Nenhuma conversa encontrada para esta busca.",
};

export function getConversationLabels(flagEnabled: boolean): ConversationLabels {
  return flagEnabled ? NEW_LABELS : LEGACY_LABELS;
}

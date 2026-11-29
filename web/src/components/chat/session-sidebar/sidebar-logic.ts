/**
 * Lógica de negócio pura da SessionSidebar.
 *
 * Extraída pra viabilizar testes unitários sem render de componente.
 */

/** Tabs disponíveis na sidebar */
export type SidebarTab = "agents" | "sessions" | "plans" | "notifications";

/**
 * Determina se o badge de notificação deve ser exibido num ícone do L1.
 *
 * Regra:
 * - "plans": badge quando tem planos e a tab ativa NÃO é "plans"
 * - "notifications": badge quando tem unread e a tab ativa NÃO é "notifications"
 */
export function shouldShowBadge(
  tabKey: SidebarTab,
  plansCount: number,
  activeTab: SidebarTab,
  notificationsUnread?: number,
): boolean {
  if (tabKey === "plans") {
    return plansCount > 0 && activeTab !== "plans";
  }
  if (tabKey === "notifications") {
    return (notificationsUnread ?? 0) > 0 && activeTab !== "notifications";
  }
  return false;
}

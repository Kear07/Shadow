import { cn } from "@/lib/utils";
import type { SessionListItem } from "@shadow/shared";
import { SectionHeader, Spinner, StatusDot } from "@/design-system";

interface SessionSwitcherOverlayProps {
  sessions: SessionListItem[];
  activeSessionId: string | null;
  busySessionIds: string[];
  unreadSessionIds: string[];
}

/**
 * Session Switcher Overlay — estilo Cmd+Tab.
 * Aparece ao usar Cmd+[/] quando a sidebar está fechada.
 */
export function SessionSwitcherOverlay({
  sessions,
  activeSessionId,
  busySessionIds,
  unreadSessionIds,
}: Readonly<SessionSwitcherOverlayProps>) {
  const rootSessions = sessions.filter((s) => !s.parentId);
  if (rootSessions.length <= 1) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pointer-events-none" style={{ paddingTop: "15vh" }}>
      <div className="bg-popover rounded-lg ds-popover overflow-hidden pointer-events-auto w-72 max-h-[60vh] flex flex-col">
        {/* Cabeçalho */}
        <div className="border-b border-border">
          <SectionHeader size="sm" className="px-3 py-2">Sessões</SectionHeader>
        </div>
        {/* Lista de sessões (apenas principais, sem sub-agents) */}
        <div className="overflow-y-auto flex-1 py-1">
          {rootSessions.map((session) => {
            const isActive = session.id === activeSessionId;
            const isBusy = busySessionIds.includes(session.id);
            const hasUnread = unreadSessionIds?.includes(session.id);
            // Tempo relativo simples
            const now = Date.now();
            const diff = now - session.createdAt;
            const mins = Math.floor(diff / 60000);
            const hours = Math.floor(diff / 3600000);
            const days = Math.floor(diff / 86400000);
            let relTime: string;
            if (days > 0) relTime = `${days}d atrás`;
            else if (hours > 0) relTime = `${hours}h atrás`;
            else if (mins > 0) relTime = `${mins}min atrás`;
            else relTime = "agora";

            return (
              <div
                key={session.id}
                className={cn(
                  "flex items-center gap-2.5 px-3 py-2 mx-1 rounded-lg transition-colors",
                  isActive
                    ? "bg-primary/15 text-foreground"
                    : "text-muted-foreground hover:bg-muted/40 hover:text-foreground",
                )}
              >
                {/* Indicador de status */}
                <div className="flex-shrink-0 relative">
                  {isBusy ? (
                    <Spinner size={14} className="text-primary" />
                  ) : (
                    <div className={cn(
                      "h-1.5 w-1.5 rounded-full",
                      isActive && "bg-primary",
                      !isActive && hasUnread && "bg-warning",
                      !isActive && !hasUnread && "bg-muted-foreground/30"
                    )} />
                  )}
                </div>
                {/* Título */}
                <span className="text-xs font-medium flex-1 truncate">
                  {session.title || "Nova sessão"}
                </span>
                {/* Tempo relativo */}
                <span className="text-xs text-muted-foreground/60 flex-shrink-0">{relTime}</span>
              </div>
            );
          })}
        </div>
        {/* Dica de teclado */}
        <div className="px-3 py-1.5 border-t border-border flex gap-3">
          <span className="text-xs text-muted-foreground/50 flex items-center gap-1">
            <kbd className="font-mono bg-muted/50 rounded px-1 text-xs">⌘[</kbd>{" "}
            <kbd className="font-mono bg-muted/50 rounded px-1 text-xs">⌘]</kbd>{" "}
            navegar
          </span>
          <span className="text-xs text-muted-foreground/50">soltar ⌘ para fechar</span>
        </div>
      </div>
    </div>
  );
}

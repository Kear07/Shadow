"use client";

import { Info, X } from "lucide-react";
import { IconButton } from "@/design-system";

interface SystemNotificationProps {
  notifications: { id: string; content: string; createdAt: string }[];
  onDismiss: (id: string) => void;
}

/**
 * Notificações do sistema exibidas no topo da área de mensagens.
 */
export function SystemNotification({ notifications, onDismiss }: Readonly<SystemNotificationProps>) {
  if (notifications.length === 0) return null;

  return (
    <div className="sticky top-0 z-10 flex flex-col gap-1.5 pb-2">
      {notifications.map((n) => (
        <div
          key={n.id}
          className="flex items-center gap-2 px-3 py-2 rounded-lg bg-info/10 border border-info/20 animate-[slide-in-from-right_0.3s_ease-out]"
        >
          <Info className="h-3.5 w-3.5 text-info shrink-0" />
          <span className="flex-1 text-xs text-foreground/80 leading-relaxed">{n.content}</span>
          <IconButton
            onClick={() => onDismiss(n.id)}
            variant="ghost"
            size="xs"
            className="shrink-0 p-0.5 rounded hover:bg-muted/50 text-muted-foreground hover:text-foreground"
          >
            <X className="h-3 w-3" />
          </IconButton>
        </div>
      ))}
    </div>
  );
}

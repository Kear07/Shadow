"use client";

import { ExternalLink } from "lucide-react";
import { Button } from "@/design-system";
import type { ChatQuickAction } from "@shadow/shared";

interface QuickActionButtonsProps {
  quickActions: ChatQuickAction[];
}

/**
 * Botões de ação rápida que aparecem após a mensagem do assistente.
 * No chat standalone, apenas ações que abrem URLs externas são suportadas.
 * Ações de tipo "open_task" foram removidas (pertencem ao orquestrador).
 */
export function QuickActionButtons({ quickActions }: Readonly<QuickActionButtonsProps>) {
  if (!quickActions || quickActions.length === 0) return null;

  // Filtrar apenas ações suportadas no chat standalone
  const supportedActions = quickActions.filter(
    (action) => action.type === "open_pr" || action.type === "open_url",
  );

  if (supportedActions.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-2 mt-2.5">
      {supportedActions.map((action, i) => {
        if (action.url) {
          return (
            <Button
              key={`action-${action.type}-${i}`}
              variant="outline"
              size="sm"
              onClick={() => window.open(action.url, "_blank", "noopener,noreferrer")}
              className="gap-1.5 rounded-lg bg-background/60"
            >
              <ExternalLink className="h-3 w-3" />
              {action.label}
            </Button>
          );
        }
        return null;
      })}
    </div>
  );
}

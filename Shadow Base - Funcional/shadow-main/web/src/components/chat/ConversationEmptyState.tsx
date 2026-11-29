"use client";

import { useMemo, useCallback } from "react";
import { cn } from "@/lib/utils";
import { useChatStore } from "@/store/chatStore";
import { Button } from "@/design-system";
import { MessageSquare, Code, FileText, Lightbulb, Search, Bug } from "lucide-react";

/**
 * ConversationEmptyState — shown when a new conversation has no messages.
 *
 * Displays a Shadow-branded intro with rotating suggestion cards.
 * No greeting text — just utility.
 */

interface Suggestion {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  prompt: string;
}

const SUGGESTIONS: Suggestion[] = [
  { icon: Code, label: "Revisar um trecho de código", prompt: "Revise este código e sugira melhorias:" },
  { icon: Bug, label: "Investigar um bug", prompt: "Investigue este bug e proponha uma correção:" },
  { icon: FileText, label: "Documentar uma função", prompt: "Documente esta função com exemplos de uso:" },
  { icon: Lightbulb, label: "Explicar um conceito", prompt: "Explique de forma simples como funciona:" },
  { icon: Search, label: "Buscar no código", prompt: "Encontre no código onde está implementado:" },
  { icon: MessageSquare, label: "Redigir uma mensagem", prompt: "Me ajude a redigir uma mensagem sobre:" },
];

const CARDS_TO_SHOW = 4;

export function ConversationEmptyState() {
  const sendMessage = useChatStore((s) => s.sendMessage);

  const visibleSuggestions = useMemo(() => {
    const shuffled = [...SUGGESTIONS].sort(() => Math.random() - 0.5);
    return shuffled.slice(0, CARDS_TO_SHOW);
  }, []);

  const handleSuggestion = useCallback((prompt: string) => {
    void sendMessage(prompt);
  }, [sendMessage]);

  return (
    <div className="flex flex-col items-center justify-center h-full px-6 gap-8 animate-in fade-in duration-300">
      <div className="flex flex-col items-center gap-3">
        <div className={cn("w-12 h-12 rounded-xl flex items-center justify-center", "bg-primary/10 text-primary")}>
          {/* Shadow diamond icon */}
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" className="w-7 h-7">
            <path d="M12 2l10 10-10 10L2 12z" />
          </svg>
        </div>
        <p className="text-sm text-muted-foreground text-center max-w-xs">
          Comece uma conversa ou use <kbd className="px-1.5 py-0.5 rounded bg-muted text-xs font-mono">@agente</kbd> para chamar um especialista.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2 w-full max-w-md">
        {visibleSuggestions.map((s) => {
          const Icon = s.icon;
          return (
            <Button
              key={s.label}
              variant="outline"
              onClick={() => handleSuggestion(s.prompt)}
              className={cn(
                "flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-left h-auto",
                "bg-surface-subtle/30",
                "hover:bg-muted/50 hover:border-primary/20",
                "transition-colors duration-150 cursor-pointer group",
              )}
            >
              <Icon className="h-4 w-4 text-muted-foreground/60 group-hover:text-primary shrink-0 transition-colors" />
              <span className="text-xs text-muted-foreground group-hover:text-foreground transition-colors leading-tight">
                {s.label}
              </span>
            </Button>
          );
        })}
      </div>
    </div>
  );
}

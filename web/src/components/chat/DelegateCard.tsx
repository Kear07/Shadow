"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import { cn } from "@/lib/utils";
import { Rocket, ArrowRight, X } from "lucide-react";
import { getAgentAvatarFromAgent } from "@/lib/agentAvatars";
import type { DelegateProposal } from "@shadow/shared";
import { Button } from "@/design-system";

/** Timeout visual de 2 minutos — match com server-side. */
const DELEGATE_TIMEOUT_MS = 2 * 60 * 1000;

interface DelegateCardProps {
  /** Proposta de delegação pendente */
  proposal: DelegateProposal;
  /** Aceitar: agente roda em background */
  onAccept?: () => void;
  /** Executar aqui: executa síncrono na conversa atual */
  onInline?: () => void;
  /** Descartar: cancela a proposta */
  onDiscard?: () => void;
  /** Quando true, aplica animação de saída */
  dismissing?: boolean;
  /** Chamado quando a animação de saída termina */
  onDismissEnd?: () => void;
}

/**
 * Card de proposta de delegação — exibido no ChatInput quando um agente
 * propõe delegar uma tarefa para outro agente especialista.
 *
 * Mostra: avatar, nome, cargo, descrição, razão, e 3 botões de ação.
 */
export function DelegateCard({
  proposal,
  onAccept,
  onInline,
  onDiscard,
  dismissing = false,
  onDismissEnd,
}: Readonly<DelegateCardProps>) {
  const { agent } = proposal;

  // Resolve avatar: avatar url > role-based lookup > emoji fallback
  const avatarUrl = useMemo(() => {
    if (agent.avatar) return agent.avatar;
    if (agent.role) return getAgentAvatarFromAgent({ role: agent.role });
    return null;
  }, [agent.avatar, agent.role]);

  // ── Timeout countdown bar ────────────────────────────────────────
  const [timeLeft, setTimeLeft] = useState(100);
  const timeoutFiredRef = useRef(false);
  const onDiscardRef = useRef(onDiscard);
  onDiscardRef.current = onDiscard;

  useEffect(() => {
    const start = proposal.receivedAt ?? Date.now();
    timeoutFiredRef.current = false;
    setTimeLeft(100);

    const interval = setInterval(() => {
      const elapsed = Date.now() - start;
      const pct = Math.max(0, 100 - (elapsed / DELEGATE_TIMEOUT_MS) * 100);
      setTimeLeft(pct);
      if (pct <= 0 && !timeoutFiredRef.current) {
        timeoutFiredRef.current = true;
        clearInterval(interval);
        onDiscardRef.current?.();
      }
    }, 250);

    return () => clearInterval(interval);
  }, [proposal.id, proposal.receivedAt]);

  const getTimeoutBarColor = (t: number) => {
    if (t > 40) return "bg-primary";
    if (t > 15) return "bg-warning";
    return "bg-destructive";
  };
  const timeoutBarColor = getTimeoutBarColor(timeLeft);

  return (
    <div
      className={cn(
        "grid",
        dismissing ? "qw-exit" : "qw-enter",
        dismissing && "pointer-events-none",
      )}
      onAnimationEnd={() => {
        if (dismissing) onDismissEnd?.();
      }}
    >
      <div className="min-h-0 overflow-hidden flex flex-col max-h-[50vh]">
        {/* Timeout bar */}
        <div className="h-[2px] bg-border/20 shrink-0">
          <div
            className={cn("h-full transition-colors duration-500", timeoutBarColor)}
            style={{ width: `${timeLeft}%` }}
          />
        </div>

        {/* Header — "Proposta de delegação" + fechar */}
        <div className="flex items-center gap-2 px-3 py-2 bg-primary/[0.04] shrink-0">
          <div className="h-2 w-2 rounded-full bg-primary animate-pulse shrink-0" />
          <span className="text-xs font-medium text-muted-foreground">
            Proposta de delegação
          </span>
          <div className="ml-auto">
            {onDiscard && (
              <Button
                onMouseDown={(e) => e.preventDefault()}
                onClick={onDiscard}
                variant="ghost"
                size="sm"
                className="flex items-center gap-1 px-2 py-0.5 rounded-md border border-border/50 text-xs font-medium text-muted-foreground hover:text-destructive hover:border-destructive/40 hover:bg-destructive/10 h-auto"
                aria-label="Descartar delegação"
              >
                Descartar
                <X className="h-3 w-3" />
              </Button>
            )}
          </div>
        </div>

        {/* Content area */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 py-2.5 space-y-3">
          {/* Agent identity row */}
          <div className="flex items-center gap-3">
            {/* Avatar */}
            <div className="h-10 w-10 shrink-0 rounded-full overflow-hidden bg-muted/30 flex items-center justify-center">
              {avatarUrl ? (
                <img src={avatarUrl} alt={agent.name} className="h-full w-full object-cover" />
              ) : (
                <span className="text-lg">{agent.emoji}</span>
              )}
            </div>
            {/* Name + role */}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-foreground truncate">
                  {agent.emoji} {agent.name}
                </span>
              </div>
              {agent.role && (
                <span className="text-xs text-muted-foreground/60 truncate block">
                  {agent.role}
                </span>
              )}
            </div>
          </div>

          {/* Task description */}
          <div className="space-y-1.5">
            <div className="flex items-start gap-2">
              <span className="text-xs text-muted-foreground/40 shrink-0 mt-0.5">📋</span>
              <p className="text-sm text-foreground leading-relaxed">
                {proposal.description}
              </p>
            </div>

            {/* Reason — why delegate */}
            {proposal.reason && (
              <div className="flex items-start gap-2">
                <span className="text-xs text-muted-foreground/40 shrink-0 mt-0.5">💬</span>
                <p className="text-xs text-muted-foreground/70 leading-relaxed italic">
                  &quot;{proposal.reason}&quot;
                </p>
              </div>
            )}
          </div>

          {/* Action buttons */}
          <div className="flex items-center gap-2 pt-1">
            {/* Accept — green: delegate to background */}
            {onAccept && (
              <Button
                onMouseDown={(e) => e.preventDefault()}
                onClick={onAccept}
                variant="ghost"
                size="sm"
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium",
                  "bg-success/15 text-success hover:bg-success/25 border border-success/20 h-auto",
                )}
              >
                <Rocket className="h-3.5 w-3.5" />
                Delegar
              </Button>
            )}

            {/* Executar aqui — primary: run synchronously in current chat */}
            {onInline && (
              <Button
                onMouseDown={(e) => e.preventDefault()}
                onClick={onInline}
                variant="ghost"
                size="sm"
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium",
                  "bg-primary/15 text-primary hover:bg-primary/25 border border-primary/20 h-auto",
                )}
              >
                <ArrowRight className="h-3.5 w-3.5" />
                Executar aqui
              </Button>
            )}

            {/* Discard — subtle ghost */}
            {onDiscard && (
              <Button
                onMouseDown={(e) => e.preventDefault()}
                onClick={onDiscard}
                variant="ghost"
                size="sm"
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium",
                  "text-muted-foreground/60 hover:text-destructive hover:bg-destructive/10 border border-transparent hover:border-destructive/20 h-auto",
                )}
              >
                <X className="h-3.5 w-3.5" />
                Descartar
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

"use client";

import { useEffect } from "react";
import { cn } from "@/lib/utils";
import { ChevronRight, ArrowLeft, Bot, CircleDot } from "lucide-react";
import type { ChildSessionInfo } from "@shadow/shared";
import { Button } from "@/design-system";

interface SubAgentBreadcrumbProps {
  /** Título da sessão pai */
  parentTitle: string;
  /** Informações da sessão filha atual */
  childInfo?: ChildSessionInfo;
  /** Callback para voltar à sessão pai */
  onBack: () => void;
}

/** Resolve the sub-agent icon (avatar > emoji > default bot) */
function SubAgentIcon({ childInfo }: Readonly<{ childInfo?: ChildSessionInfo }>) {
  if (childInfo?.agentAvatar) {
    return (
      <img src={childInfo.agentAvatar} alt={childInfo.agentName || "Agent"} className="h-3.5 w-3.5 rounded-full object-cover shrink-0" title={childInfo.agentName} />
    );
  }
  if (childInfo?.agentEmoji) {
    return <span className="text-xs shrink-0" title={childInfo.agentName}>{childInfo.agentEmoji}</span>;
  }
  return <Bot className="h-3 w-3 text-primary/60 shrink-0" />;
}

/** Resolve the sub-agent status badge */
function SubAgentStatus({ isRunning, isCompleted, isError }: Readonly<{ isRunning: boolean; isCompleted: boolean; isError: boolean }>) {
  if (isRunning) {
    return (
      <>
        <CircleDot className="h-3 w-3 text-primary" />
        <span className="text-xs text-primary/70 font-medium">Executando</span>
      </>
    );
  }
  if (isCompleted) {
    return (
      <span className={cn("text-xs font-medium px-1.5 py-0.5 rounded-full", "bg-success/10 text-success/80")}>Concluído</span>
    );
  }
  if (isError) {
    return (
      <span className={cn("text-xs font-medium px-1.5 py-0.5 rounded-full", "bg-destructive/10 text-destructive/80")}>Erro</span>
    );
  }
  return null;
}

/**
 * Barra de navegação breadcrumb para a view de sessão filha (sub-agent).
 * Exibe: [← Voltar] [Pai] › [Sub-agent: descrição] com status live.
 * Fecha ao pressionar Escape.
 */
export function SubAgentBreadcrumb({ parentTitle, childInfo, onBack }: Readonly<SubAgentBreadcrumbProps>) {
  // Fechar com Escape
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onBack();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onBack]);

  const isRunning = childInfo?.status === "running";
  const isCompleted = childInfo?.status === "completed" || childInfo?.status === "idle";
  const isError = childInfo?.status === "error";

  return (
    <div data-testid="sub-agent-breadcrumb" className="flex items-center gap-1.5 px-3 h-[36px] border-b border-border/60 bg-background/70 backdrop-blur-sm shrink-0 animate-fade-in">
      {/* Botão voltar */}
      <Button
        onClick={onBack}
        variant="ghost"
        size="sm"
        className="flex items-center gap-1 p-1 -ml-0.5 rounded-md hover:bg-muted text-muted-foreground hover:text-foreground shrink-0 h-auto"
        data-testid="breadcrumb-back-btn"
        title="Voltar (Esc)"
        aria-label="Voltar para sessão pai"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        <span className="text-xs font-medium">Voltar</span>
      </Button>

      {/* Separador visual */}
      <span className="text-border/60 shrink-0">·</span>

      {/* Breadcrumb: pai › filho */}
      <div className="flex items-center gap-1 min-w-0 flex-1">
        {/* Sessão pai */}
        <span
          className="text-xs text-muted-foreground/60 truncate max-w-[100px] shrink-0"
          title={parentTitle}
        >
          {parentTitle || "Sessão"}
        </span>

        <ChevronRight className="h-3 w-3 text-border/60 shrink-0" />

        {/* Ícone sub-agent — use agent avatar/emoji if available */}
        <SubAgentIcon childInfo={childInfo} />

        {/* Descrição do sub-agent */}
        <span
          className="text-xs font-medium text-foreground/80 truncate"
          title={childInfo?.description}
        >
          {childInfo?.agentName
            ? `${childInfo.agentName}: ${childInfo?.description || "Sub-agent"}`
            : childInfo?.description || childInfo?.agent || "Sub-agent"}
        </span>
      </div>

      {/* Status live à direita */}
      <div className="flex items-center gap-1.5 shrink-0">
        <SubAgentStatus isRunning={isRunning} isCompleted={isCompleted} isError={isError} />

        {/* Contadores */}
        {childInfo && (childInfo.messageCount > 0 || childInfo.toolCount > 0) && (
          <span className="text-xs text-muted-foreground/40">
            {childInfo.messageCount > 0 && (
              <span>{childInfo.messageCount}msg</span>
            )}
            {childInfo.messageCount > 0 && childInfo.toolCount > 0 && (
              <span className="mx-0.5">·</span>
            )}
            {childInfo.toolCount > 0 && (
              <span>{childInfo.toolCount}tools</span>
            )}
          </span>
        )}
      </div>
    </div>
  );
}

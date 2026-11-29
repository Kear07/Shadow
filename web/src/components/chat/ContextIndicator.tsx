"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { useChatStore } from "@/store/chatStore";
import { Database, Minimize2, Check, X } from "lucide-react";
import { Button, TextDivider } from "@/design-system";

/**
 * ContextIndicator — barrinha compacta de uso de contexto.
 *
 * Mostra o percentual de contexto usado na sessão ativa.
 * Cores variam de verde a vermelho conforme o uso.
 * Click abre popover com detalhes e botão de compactar.
 *
 * O popover é renderizado via portal para evitar problemas de
 * z-index e overflow com a área de scroll das mensagens.
 */
export function ContextIndicator() {
  const contextUsage = useChatStore((s) => s.contextUsage);
  const compactSession = useChatStore((s) => s.compactSession);
  const activeSessionId = useChatStore((s) => s.activeSessionId);
  const [open, setOpen] = useState(false);
  const [compacting, setCompacting] = useState(false);
  const [feedback, setFeedback] = useState<"success" | "error" | null>(null);
  const [popoverPos, setPopoverPos] = useState<{ top: number; right: number } | null>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const feedbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Calcular posição do popover relativa ao trigger
  const updatePosition = useCallback(() => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    setPopoverPos({
      top: rect.bottom + 6,
      right: window.innerWidth - rect.right,
    });
  }, []);

  // Atualizar posição quando abre e no resize
  useEffect(() => {
    if (!open) return;
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, updatePosition]);

  // Fechar popover ao clicar fora
  useEffect(() => {
    if (!open) return;
    function handleClick(e: MouseEvent) {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(e.target as Node) &&
        triggerRef.current &&
        !triggerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [open]);

  // Fechar ao trocar de sessão
  useEffect(() => {
    setOpen(false);
    setFeedback(null);
  }, [activeSessionId]);

  // Cleanup timer
  useEffect(() => {
    return () => {
      if (feedbackTimer.current) clearTimeout(feedbackTimer.current);
    };
  }, []);

  if (!contextUsage) return null;

  const pct = Math.round(contextUsage.usage * 100);
  const tokens = contextUsage.estimatedTokens;
  const limit = contextUsage.contextLimit;

  // Cor baseada no percentual
  const getColor = () => {
    if (pct >= 90) return { bar: "bg-destructive", text: "text-destructive", ring: "ring-destructive/20" };
    if (pct >= 75) return { bar: "bg-warning", text: "text-warning", ring: "ring-warning/20" };
    if (pct >= 50) return { bar: "bg-warning", text: "text-warning", ring: "ring-warning/20" };
    return { bar: "bg-success", text: "text-success", ring: "ring-success/20" };
  };

  const color = getColor();

  const formatTokens = (n: number) => {
    if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
    return String(n);
  };

  const handleCompact = async () => {
    if (!activeSessionId || compacting) return;
    setCompacting(true);
    setFeedback(null);
    if (feedbackTimer.current) clearTimeout(feedbackTimer.current);
    try {
      const success = await compactSession(activeSessionId);
      setFeedback(success ? "success" : "error");
    } catch {
      setFeedback("error");
    } finally {
      setCompacting(false);
      feedbackTimer.current = setTimeout(() => setFeedback(null), 3000);
    }
  };

  const buttonLabel = () => {
    if (compacting) return "Compactando...";
    if (feedback === "success") return "Compactado!";
    if (feedback === "error") return "Falha ao compactar";
    return "Compactar sessão";
  };

  const ButtonIcon = () => {
    if (feedback === "success") return <Check className="h-3 w-3" />;
    if (feedback === "error") return <X className="h-3 w-3" />;
    return <Minimize2 className="h-3 w-3" />;
  };

  const popover = open && popoverPos
    ? createPortal(
        <div
          ref={popoverRef}
          className={cn(
            "fixed z-30",
            "w-[220px] rounded-lg border border-border",
            "bg-background/95 shadow-lg",
            "p-3 space-y-3",
            "animate-in fade-in-0 zoom-in-95 duration-150",
          )}
          style={{
            top: popoverPos.top,
            right: popoverPos.right,
          }}
        >
          {/* Header */}
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-foreground">
              Uso de Contexto
            </span>
            <span className={cn("text-xs font-bold tabular-nums", color.text)}>
              {pct}%
            </span>
          </div>

          {/* Progress bar grande */}
          <div className="w-full h-[6px] rounded-full bg-muted-foreground/15 overflow-hidden">
            <div
              className={cn("h-full rounded-full transition-[width] duration-500", color.bar)}
              style={{ width: `${Math.min(pct, 100)}%` }}
            />
          </div>

          {/* Detalhes */}
          <div className="space-y-1">
            {contextUsage.breakdown ? (
              <>
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>Conversa</span>
                  <span className="tabular-nums font-medium text-foreground">
                    {formatTokens(contextUsage.breakdown.conversation)}
                  </span>
                </div>
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>System prompt</span>
                  <span className="tabular-nums font-medium text-foreground">
                    {formatTokens(contextUsage.breakdown.system)}
                  </span>
                </div>
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>Definições de tools</span>
                  <span className="tabular-nums font-medium text-foreground">
                    {formatTokens(contextUsage.breakdown.toolDefs)}
                  </span>
                </div>
                <TextDivider className="my-1" />
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>Total</span>
                  <span className="tabular-nums font-medium text-foreground">
                    {formatTokens(tokens)}
                  </span>
                </div>
              </>
            ) : (
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>Tokens estimados</span>
                <span className="tabular-nums font-medium text-foreground">
                  {formatTokens(tokens)}
                </span>
              </div>
            )}
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>Limite do modelo</span>
              <span className="tabular-nums font-medium text-foreground">
                {formatTokens(limit)}
              </span>
            </div>
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>Mensagens</span>
              <span className="tabular-nums font-medium text-foreground">
                {contextUsage.messageCount}
              </span>
            </div>
            {contextUsage.model && (
              <div className="flex justify-between text-xs text-muted-foreground">
                <span>Modelo</span>
                <span className="tabular-nums font-medium text-foreground truncate max-w-[120px]">
                  {contextUsage.model}
                </span>
              </div>
            )}
          </div>

          {/* Aviso quando alto */}
          {pct >= 75 && (
            <div className={cn(
              "text-xs leading-tight rounded-md px-2 py-1.5",
              pct >= 90
                ? "bg-destructive/10 text-destructive"
                : "bg-warning/10 text-warning",
            )}>
              {pct >= 90
                ? "Contexto quase cheio. Compacte para evitar erros de truncação."
                : "Contexto ficando grande. Considere compactar."}
            </div>
          )}

          {/* Botão compactar */}
          <Button
            variant="outline"
            size="sm"
            onClick={handleCompact}
            disabled={compacting}
            className={cn(
              "w-full flex items-center justify-center gap-1.5",
              "text-xs font-medium",
              "rounded-md px-2 py-1.5 h-auto",
              "text-muted-foreground",
              "disabled:cursor-not-allowed",
              compacting && "animate-pulse opacity-70",
              !compacting && !feedback && "hover:bg-muted hover:text-foreground",
              feedback === "success" && "border-success/30 bg-success/10 text-success",
              feedback === "error" && "border-destructive/30 bg-destructive/10 text-destructive",
            )}
          >
            <ButtonIcon />
            {buttonLabel()}
          </Button>
        </div>,
        document.body,
      )
    : null;

  return (
    <span className="relative flex items-center">
      {/* Trigger — pill compacta */}
      <Button
        ref={triggerRef}
        variant="ghost"
        size="sm"
        onClick={() => setOpen((v) => !v)}
        className={cn(
          "flex items-center gap-1.5 text-xs text-muted-foreground h-auto",
          "hover:text-foreground cursor-pointer",
          "rounded-sm px-1 py-0.5",
          open && "text-foreground bg-muted/50",
        )}
        title={`Contexto: ${pct}% usado (${formatTokens(tokens)} / ${formatTokens(limit)} tokens)`}
      >
        <Database className="h-3 w-3 shrink-0" />
        {/* Mini progress bar */}
        <div className="w-[32px] h-[4px] rounded-full bg-muted-foreground/20 overflow-hidden">
          <div
            className={cn("h-full rounded-full transition-[width] duration-500", color.bar)}
            style={{ width: `${Math.min(pct, 100)}%` }}
          />
        </div>
        <span className={cn("tabular-nums font-medium", pct >= 75 && color.text)}>
          {pct}%
        </span>
      </Button>

      {popover}
    </span>
  );
}

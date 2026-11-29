"use client";

import { useState, useEffect, useCallback } from "react";
import { cn } from "@/lib/utils";
import { ArrowDown } from "lucide-react";
import { IconButton } from "@/design-system";

interface ScrollToBottomProps {
  /** Referência ao container de scroll */
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  /** Classe CSS adicional */
  className?: string;
}

/**
 * Botão flutuante que aparece quando o usuário scrollou para cima.
 * Clique para rolar suavemente até o final da lista de mensagens.
 * Usa CSS transition (data-visible) ao invés de mount/unmount para fade suave.
 */
export function ScrollToBottom({ scrollContainerRef, className }: Readonly<ScrollToBottomProps>) {
  const [isVisible, setIsVisible] = useState(false);

  // Detectar se o usuário está longe do fundo
  const checkScroll = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    const distanceFromBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight;
    // Mostrar o botão se estiver a mais de 100px do fundo
    setIsVisible(distanceFromBottom > 100);
  }, [scrollContainerRef]);

  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;

    container.addEventListener("scroll", checkScroll, { passive: true });
    // Checar posição inicial
    checkScroll();

    return () => container.removeEventListener("scroll", checkScroll);
  }, [scrollContainerRef, checkScroll]);

  const scrollToBottom = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    container.scrollTo({
      top: container.scrollHeight,
      behavior: "smooth",
    });
  }, [scrollContainerRef]);

  return (
    <IconButton
      data-testid="scroll-to-bottom"
      onClick={scrollToBottom}
      data-visible={isVisible}
      variant="ghost"
      size="lg"
      className={cn(
        "absolute bottom-4 left-1/2 z-10",
        "h-8 w-8 rounded-full",
        "bg-muted border border-border shadow-lg",
        "text-muted-foreground hover:text-foreground hover:bg-accent",
        "scroll-to-bottom-btn",
        className,
      )}
      title="Ir para o final"
      aria-label="Ir para o final"
      aria-hidden={!isVisible}
      tabIndex={isVisible ? 0 : -1}
    >
      <ArrowDown className="h-4 w-4" />
    </IconButton>
  );
}

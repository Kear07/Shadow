"use client";

import { useState, useEffect } from "react";
import {
  Brain,
  Wand2,
  Cpu,
  Zap,
  Cog,
  FlaskConical,
  Sparkles,
  AlertTriangle,
  RefreshCw,
  X,
} from "lucide-react";
import { Button, Skeleton } from "@/design-system";

// ── Static data — hoisted outside (rendering-hoist-jsx) ──

const LOADING_PHRASES = [
  { text: "Ensinando artimanhas...", icon: Wand2 },
  { text: "Calibrando neurônios artificiais...", icon: Brain },
  { text: "Consultando os oráculos digitais...", icon: FlaskConical },
  { text: "Compilando sabedoria...", icon: Cpu },
  { text: "Invocando inteligência artificial...", icon: Brain },
  { text: "Não, IA não 'só copia da internet'...", icon: Sparkles },
  { text: "Prometendo não dominar o mundo...", icon: Zap },
  { text: "Fingindo que sabe o que faz...", icon: Cog },
  { text: "Terceirizando pra outra IA...", icon: FlaskConical },
  { text: "Lendo Stack Overflow disfarçadamente...", icon: Brain },
  { text: "Ajustando o ego artificial...", icon: Wand2 },
  { text: "Perguntando pro ChatGPT como ser original...", icon: Sparkles },
  { text: "Rezando pra não dar timeout...", icon: Cpu },
  { text: "Treinando com dados de bom humor...", icon: Zap },
  { text: "Quase lá, só mais um truque...", icon: Wand2 },
] as const;

interface AgentGenerationLoaderProps {
  error?: string | null;
  onRetry?: () => void;
  onCancel?: () => void;
}

/**
 * Animated loading + error state for AI agent generation.
 *
 * Extracted from AgentCreationForm for SRP.
 * Pure presentational — no store subscriptions.
 */
export function AgentGenerationLoader({
  error,
  onRetry,
  onCancel,
}: Readonly<AgentGenerationLoaderProps>) {
  const [phraseIndex, setPhraseIndex] = useState(() => {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0] % LOADING_PHRASES.length;
  });
  const [dots, setDots] = useState("");

  useEffect(() => {
    if (error) return;
    const timer = setInterval(() => {
      setPhraseIndex((prev) => {
        let next: number;
        const buf = new Uint32Array(1);
        do {
          crypto.getRandomValues(buf);
          next = buf[0] % LOADING_PHRASES.length;
        } while (next === prev && LOADING_PHRASES.length > 1);
        return next;
      });
    }, 2400);
    return () => clearInterval(timer);
  }, [error]);

  useEffect(() => {
    if (error) return;
    const timer = setInterval(() => {
      setDots((d) => (d.length >= 3 ? "" : d + "."));
    }, 500);
    return () => clearInterval(timer);
  }, [error]);

  const { text, icon: Icon } = LOADING_PHRASES[phraseIndex];

  // ── Error state ──
  if (error) {
    return (
      <div className="flex flex-col items-center justify-center h-full px-6 animate-chat-area-enter">
        <div className="w-full max-w-sm -mt-16 flex flex-col items-center gap-6">
          {/* Error orb */}
          <div className="relative flex items-center justify-center w-24 h-24">
            <div className="absolute inset-2 rounded-full border-2 border-destructive/30 animate-pulse" />
            <div className="relative w-14 h-14 rounded-full bg-gradient-to-br from-destructive/60 to-destructive/30 flex items-center justify-center shadow-lg shadow-destructive/20">
              <AlertTriangle className="h-6 w-6 text-destructive-foreground" />
            </div>
          </div>

          {/* Error message */}
          <div className="text-center space-y-2">
            <p className="text-sm font-medium text-foreground/90">
              Não foi possível gerar o agente
            </p>
            <p className="text-xs text-muted-foreground/70 max-w-xs leading-relaxed">
              {error}
            </p>
          </div>

          {/* Action buttons */}
          <div className="flex items-center gap-3">
            {onRetry && (
              <Button onClick={onRetry} size="sm" className="gap-2 rounded-xl shadow-sm">
                <RefreshCw className="h-3.5 w-3.5" />
                Tentar novamente
              </Button>
            )}
            {onCancel && (
              <Button
                onClick={onCancel}
                variant="secondary"
                size="sm"
                className="gap-2 rounded-xl"
              >
                <X className="h-3.5 w-3.5" />
                Cancelar
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ── Loading state ──
  return (
    <div className="flex flex-col items-center justify-center h-full px-6 animate-chat-area-enter">
      <div className="w-full max-w-sm -mt-16 flex flex-col items-center gap-8">
        {/* Animated orb */}
        <div className="relative flex items-center justify-center w-24 h-24">
          <div
            className="absolute inset-0 rounded-full bg-primary/20 animate-ping"
            style={{ animationDuration: "2s" }}
          />
          <div className="absolute inset-2 rounded-full border-2 border-primary/30 animate-pulse" />
          <div className="relative w-14 h-14 rounded-full bg-gradient-to-br from-primary/80 to-primary/40 flex items-center justify-center shadow-lg shadow-primary/20">
            <Icon
              key={phraseIndex}
              className="h-6 w-6 text-primary-foreground animate-[fade-in_0.3s_ease-out]"
            />
          </div>
        </div>

        {/* Text */}
        <div className="text-center space-y-2">
          <p
            key={phraseIndex}
            className="text-sm font-medium text-foreground/90 animate-[fade-in_0.3s_ease-out]"
          >
            {text}
          </p>
          <p className="text-xs text-muted-foreground/60 tabular-nums">
            Gerando agente com IA{dots}
          </p>
        </div>

        {/* Subtle skeleton hint */}
        <div className="w-full space-y-3 opacity-30">
          <div className="flex items-center gap-3">
            <Skeleton className="w-10 h-10 rounded-full" />
            <div className="flex-1 space-y-1.5">
              <Skeleton className="h-3 w-28" />
              <Skeleton className="h-2.5 w-20" />
            </div>
          </div>
          <Skeleton className="h-2.5 w-full" />
          <Skeleton className="h-2.5 w-3/4" />
        </div>
      </div>
    </div>
  );
}

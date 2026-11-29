"use client";

import { useState, useEffect, useLayoutEffect, useCallback, useRef } from "react";
import { cn } from "@/lib/utils";
import {
  Check,
  ArrowLeft,
  ArrowRight,
  X,
} from "lucide-react";
import { Button, IconButton } from "@/design-system";
import { MarkdownLazyLight } from "@/components/MarkdownLazy";
import type { QuestionRequest } from "@shadow/shared";
import { QUESTION_TIMEOUT_MS } from "@/store/chat/question-actions";

/** Barra visual de timeout + auto-rejeição — usa a constante compartilhada. */
const VISUAL_TIMEOUT_MS = QUESTION_TIMEOUT_MS;

interface QuestionWizardProps {
  /** Request de pergunta completo com todas as etapas */
  request: QuestionRequest;
  /** Total de perguntas na fila (inclui a atual). Quando > 1, exibe indicador "1 de N". */
  queueSize?: number;
  /** Chamado quando o usuário pula/rejeita */
  onReject?: () => void;
  /**
   * Chamado sempre que as seleções mudam (opções + custom text allowed).
   * O ChatInput usa isso pra saber o estado do wizard e montar o submit.
   */
  onStateChange?: (state: QuestionWizardState) => void;
  /** Texto livre digitado no textarea do ChatInput */
  customText?: string;
  /** Quando true, aplica animação de saída (slide down) */
  dismissing?: boolean;
  /** Chamado quando a animação de saída termina */
  onDismissEnd?: () => void;
}

export interface QuestionWizardState {
  /** Índice da etapa atual */
  step: number;
  /** Total de etapas */
  totalSteps: number;
  /** Se é a última etapa */
  isLast: boolean;
  /** Respostas selecionadas por etapa */
  answers: string[][];
  /** Se a etapa atual tem pelo menos uma resposta (opção ou custom) */
  hasAnswer: boolean;
  /** Se a pergunta permite texto custom */
  allowsCustom: boolean;
  /** Callback pra avançar/submeter (chamado pelo ChatInput no Enter/Send) */
  advance: () => string[][] | null;
  /** Contagem de seleções na etapa atual */
  selectionCount: number;
  /** Índice da opção com foco via teclado (-1 = nenhuma) */
  focusedIndex: number;
  /** Setter do focusedIndex — usado pelo ChatInput no Arrow Up/Down */
  setFocusedIndex: React.Dispatch<React.SetStateAction<number>>;
  /** Toggle da opção — usado pelo ChatInput no Space */
  toggleOption: (label: string) => void;
  /** Total de opções da etapa atual */
  optionsCount: number;
}

/**
 * Wizard de perguntas multi-etapas — display-only.
 * Renderiza header, opções e navegação de steps.
 * O submit é feito pelo ChatInput (textarea principal + botão enviar).
 */
export function QuestionWizard({ request, queueSize = 1, onReject, onStateChange, customText = "", dismissing = false, onDismissEnd }: Readonly<QuestionWizardProps>) {
  const { questions } = request;
  const totalSteps = questions.length;

  const [step, setStep] = useState(0);
  /** Respostas acumuladas — um array de strings por etapa */
  const [answers, setAnswers] = useState<string[][]>(() => questions.map(() => []));
  /** Índice da opção com foco via teclado (-1 = nenhuma) */
  const [focusedIndex, setFocusedIndex] = useState(-1);
  /** Refs dos botões de opção para scroll-into-view */
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // Reseta estado do wizard quando o request muda (nova pergunta da fila)
  const prevRequestId = useRef(request.id);
  useEffect(() => {
    if (prevRequestId.current !== request.id) {
      prevRequestId.current = request.id;
      setStep(0);
      setAnswers(questions.map(() => []));
      setFocusedIndex(-1);
    }
  }, [request.id, questions]);

  const current = questions[step];
  const isLast = step === totalSteps - 1;
  const isFirst = step === 0;
  const stepAnswers = answers[step];
  const selectionCount = stepAnswers.length + (customText.trim() ? 1 : 0);
  const hasAnswer = stepAnswers.length > 0 || customText.trim().length > 0;

  const toggleOption = useCallback((label: string) => {
    setAnswers((prev) => {
      const next = [...prev];
      const cur = new Set(next[step]);
      if (current.multiple) {
        if (cur.has(label)) cur.delete(label);
        else cur.add(label);
      } else {
        cur.clear();
        cur.add(label);
      }
      next[step] = [...cur];
      return next;
    });
  }, [step, current.multiple]);

  /**
   * Avança pra próxima etapa ou retorna respostas finais pra submit.
   * Retorna null se avançou (não é submit), ou string[][] se é o último step.
   */
  const advance = useCallback((): string[][] | null => {
    const final = [...stepAnswers];
    if (current.custom !== false && customText.trim()) {
      final.push(customText.trim());
    }
    const updated = [...answers];
    updated[step] = final;
    setAnswers(updated);

    if (isLast) {
      return updated;
    } else {
      setStep((s) => s + 1);
      setFocusedIndex(-1);
      return null;
    }
  }, [stepAnswers, current.custom, customText, answers, step, isLast]);

  // Notificar ChatInput do estado atual — useLayoutEffect garante que o
  // questionState está disponível no ChatInput antes de qualquer keyDown
  // (evita timing issue se o user pressionar tecla antes do useEffect)
  useLayoutEffect(() => {
    onStateChange?.({
      step,
      totalSteps,
      isLast,
      answers,
      hasAnswer,
      allowsCustom: current.custom !== false,
      advance,
      selectionCount,
      focusedIndex,
      setFocusedIndex,
      toggleOption,
      optionsCount: current.options.length,
    });
  }, [step, totalSteps, isLast, answers, hasAnswer, current.custom, advance, selectionCount, focusedIndex, toggleOption, onStateChange, current.options.length]);

  // Scroll-into-view quando o foco muda via teclado
  useEffect(() => {
    if (focusedIndex >= 0 && optionRefs.current[focusedIndex]) {
      optionRefs.current[focusedIndex]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [focusedIndex]);

  // ── Timeout countdown bar ────────────────────────────────────────
  const [timeLeft, setTimeLeft] = useState(100); // porcentagem 0-100
  const timeoutFiredRef = useRef(false);
  // Ref estável pro callback — evita reiniciar o timer quando onReject muda de referência
  const onRejectRef = useRef(onReject);
  onRejectRef.current = onReject;

  useEffect(() => {
    const start = request.receivedAt ?? Date.now();
    timeoutFiredRef.current = false;
    setTimeLeft(100);

    const interval = setInterval(() => {
      const elapsed = Date.now() - start;
      const pct = Math.max(0, 100 - (elapsed / VISUAL_TIMEOUT_MS) * 100);
      setTimeLeft(pct);
      if (pct <= 0 && !timeoutFiredRef.current) {
        // Barra zerou — auto-rejeitar
        timeoutFiredRef.current = true;
        clearInterval(interval);
        onRejectRef.current?.();
      }
    }, 250);

    return () => clearInterval(interval);
  }, [request.id, request.receivedAt]);

  /** Cor muda de primary → warning → destructive conforme o tempo acaba */
  const getTimeoutBarColor = (t: number) => {
    if (t > 40) return "bg-primary";
    if (t > 15) return "bg-warning";
    return "bg-destructive";
  };
  const timeoutBarColor = getTimeoutBarColor(timeLeft);

  // ── Animação expand/collapse via CSS @keyframes ──────────────────────
  //
  // Usa grid-template-rows (0fr ↔ 1fr) pra animar a altura sem medir nada
  // em JS. O filho direto do grid tem min-h-0 + overflow-hidden pra colapsar.
  // @keyframes são mais confiáveis que transitions pra animações de mount
  // porque o browser resolve from/to automaticamente.
  //
  // Durações:
  //   - Enter: 250ms ease-out
  //   - Exit:  250ms ease-in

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
      {/* min-h-0 + overflow-hidden = filho colapsa pra 0fr no grid animation.
          flex column + max-h-[50vh] = conteúdo nunca ultrapassa metade da tela. */}
      <div className="min-h-0 overflow-hidden flex flex-col max-h-[50vh]">
        {/* Barra de countdown do timeout — sempre visível */}
        <div className="h-[2px] bg-border/20 shrink-0">
          <div
            className={cn("h-full transition-colors duration-500", timeoutBarColor)}
            style={{ width: `${timeLeft}%` }}
          />
        </div>

        {/* Cabeçalho — dot de status + label + contador de step + badge da fila + fechar */}
        <div className="flex items-center gap-2 px-3 py-2 bg-primary/[0.04] shrink-0">
          <div className="h-2 w-2 rounded-full bg-primary animate-pulse shrink-0" />
          <span className="text-sm font-medium text-muted-foreground">
            Pergunta pendente
          </span>
          {totalSteps > 1 && (
            <span className="text-sm text-muted-foreground tabular-nums">
              {step + 1}/{totalSteps}
            </span>
          )}
          {/* Badge da fila — visível quando há múltiplas perguntas pendentes */}
          {queueSize > 1 && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-primary/10 text-xs font-medium text-primary tabular-nums">
              +{queueSize - 1} na fila
            </span>
          )}

          <div className="ml-auto flex items-center gap-1">
            {/* Voltar — a partir da segunda etapa */}
            {!isFirst && (
              <IconButton
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setStep((s) => s - 1)}
                size="xs"
                variant="ghost"
                className="p-0.5 rounded text-muted-foreground/60 hover:text-muted-foreground"
                aria-label="Voltar etapa"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
              </IconButton>
            )}
            {/* Próximo step (não submit — submit é pelo textarea) */}
            {!isLast && (
              <IconButton
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  const result = advance();
                  if (result !== null) {
                    // não deveria acontecer já que !isLast, mas defensivo
                  }
                }}
                disabled={!hasAnswer}
                size="xs"
                variant="ghost"
                className={cn(
                  "p-0.5 rounded",
                  hasAnswer
                    ? "text-muted-foreground/60 hover:text-muted-foreground"
                    : "text-muted-foreground/20 cursor-not-allowed",
                )}
                aria-label="Próxima etapa"
              >
                <ArrowRight className="h-3.5 w-3.5" />
              </IconButton>
            )}
            {onReject && (
              <Button
                variant="ghost"
                onMouseDown={(e) => e.preventDefault()}
                onClick={onReject}
                className="flex items-center gap-1 px-2 py-0.5 rounded-md border border-border/50 text-xs font-medium text-muted-foreground hover:text-destructive hover:border-destructive/40 hover:bg-destructive/10 h-auto"
                aria-label="Pular pergunta"
              >
                Pular
                <X className="h-3 w-3" />
              </Button>
            )}
          </div>
        </div>

        {/* Step progress bar — apenas para multi-etapas */}
        {totalSteps > 1 && (
          <div className="h-[2px] bg-border/30 shrink-0">
            <div
              className="h-full bg-primary transition-[width] duration-300 ease-out"
              style={{ width: `${((step + 1) / totalSteps) * 100}%` }}
            />
          </div>
        )}

        {/* Área scrollável — pergunta + opções fluem juntas; scroll aparece
            quando o conteúdo excede o espaço disponível (max-h-[50vh] do pai). */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
          {/* Pergunta — renderiza markdown leve (bold, listas, quebras de linha). */}
          <div className="px-3 pt-2 pb-1.5">
            <MarkdownLazyLight
              content={current.question}
              className="text-base text-foreground leading-relaxed [&>*:first-child]:mt-0 [&>*:last-child]:mb-0"
            />
          </div>

          {/* Opções */}
          {current.options.length > 0 && (
            <div className="px-2 pb-2">
              {current.options.map((option, optIdx) => {
                const isSelected = stepAnswers.includes(option.label);
                const isFocused = focusedIndex === optIdx;
                return (
                  <Button
                    key={`${optIdx}-${option.label}`}
                    ref={(el) => { optionRefs.current[optIdx] = el; }}
                    variant="ghost"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => toggleOption(option.label)}
                    tabIndex={-1}
                    data-focused={isFocused || undefined}
                    className={cn(
                      "w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-left h-auto font-normal",
                      "hover:bg-muted/40",
                      isSelected && "bg-primary/10",
                      isFocused && "ring-2 ring-primary bg-muted/40",
                    )}
                  >
                    <div
                      className={cn(
                        "h-4 w-4 shrink-0 border-[1.5px] flex items-center justify-center transition-colors",
                        current.multiple ? "rounded" : "rounded-full",
                        isSelected ? "bg-primary border-primary" : "border-muted-foreground/50",
                      )}
                    >
                      {isSelected && <Check className="h-2.5 w-2.5 text-primary-foreground" />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <span className="text-sm text-foreground">{option.label}</span>
                      {option.description && (
                        <p className="text-sm text-muted-foreground mt-0.5 leading-snug">
                          {option.description}
                        </p>
                      )}
                    </div>
                  </Button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

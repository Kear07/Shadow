"use client";

import { useState, useId } from "react";
import { cn } from "@/lib/utils";
import { Check, HelpCircle, ChevronDown } from "lucide-react";
import { MarkdownLazyLight } from "@/components/MarkdownLazy";
import { Button, Input } from "@/design-system";
import type { QuestionOption } from "@shadow/shared";

/** Máximo de badges inline antes de "+N mais" */
const MAX_INLINE_BADGES = 3;

interface QuestionChoiceProps {
  /** Pergunta exibida ao usuário */
  question: string;
  /** Opções disponíveis */
  options: QuestionOption[];
  /** Se permite selecionar múltiplas opções */
  multiple?: boolean;
  /** Se permite resposta customizada */
  allowCustom?: boolean;
  /** Callback quando o usuário seleciona e confirma */
  onSubmit: (selected: string[]) => void;
  /** Callback quando o usuário rejeita a pergunta */
  onReject?: () => void;
  /** Se a pergunta já foi respondida */
  answered?: boolean;
  /** Respostas selecionadas (se já respondida) */
  selectedAnswers?: string[];
}

/**
 * Componente de escolha múltipla/pergunta interativa.
 * Exibido quando o modelo faz uma pergunta com opções ao usuário.
 *
 * Quando `answered=true`, exibe um badge compacto mostrando a resposta,
 * com dropdown para ver detalhes completos.
 * Quando `answered=false`, exibe as opções completas para seleção.
 */
export function QuestionChoice({
  question,
  options,
  multiple = false,
  allowCustom = false,
  onSubmit,
  onReject,
  answered = false,
  selectedAnswers = [],
}: Readonly<QuestionChoiceProps>) {
  const detailsId = useId();
  const [selected, setSelected] = useState<Set<string>>(new Set(selectedAnswers));
  const [customText, setCustomText] = useState("");
  const [expanded, setExpanded] = useState(false);

  const toggleOption = (label: string) => {
    if (answered) return;
    setSelected((prev) => {
      const next = new Set(prev);
      if (multiple) {
        if (next.has(label)) next.delete(label);
        else next.add(label);
      } else {
        next.clear();
        next.add(label);
      }
      return next;
    });
  };

  const handleSubmit = () => {
    const answers = [...selected];
    if (allowCustom && customText.trim()) {
      answers.push(customText.trim());
    }
    if (answers.length > 0) {
      onSubmit(answers);
    }
  };

  // Estado respondido — badge compacto com dropdown expansível
  if (answered) {
    const visibleBadges = selectedAnswers.slice(0, MAX_INLINE_BADGES);
    const extraCount = selectedAnswers.length - MAX_INLINE_BADGES;

    return (
      <div className="rounded-md bg-primary/5 border border-border/20 overflow-hidden">
        {/* Header clicável */}
        <Button
          variant="ghost"
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          aria-expanded={expanded}
          aria-controls={detailsId}
          className="w-full flex items-center gap-2 px-2.5 py-1.5 hover:bg-primary/10 cursor-pointer h-auto rounded-none font-normal"
        >
          <Check className="h-3 w-3 text-success shrink-0" />
          <span className="text-sm text-muted-foreground truncate flex-1 text-left">
            {question}
          </span>
          <div className="flex items-center gap-1 shrink-0">
            {visibleBadges.map((answer) => (
              <span
                key={answer}
                className="inline-flex items-center px-1.5 py-0.5 rounded text-xs font-medium bg-primary/10 text-primary border border-primary/20 max-w-[150px] truncate"
              >
                {answer}
              </span>
            ))}
            {extraCount > 0 && (
              <span className="text-xs text-muted-foreground whitespace-nowrap">
                +{extraCount} mais
              </span>
            )}
          </div>
          <ChevronDown
            className={cn(
              "h-3 w-3 text-muted-foreground/50 shrink-0 transition-transform duration-150",
              expanded && "rotate-180",
            )}
          />
        </Button>

        {/* Dropdown com detalhes */}
        {expanded && (
          <div
            id={`qc-details-${question.slice(0, 20).replaceAll(/\s+/g, "-")}`}
            className="border-t border-border/20 px-2.5 py-2 space-y-1.5"
          >
            <MarkdownLazyLight
              content={question}
              className="text-xs text-foreground/80 leading-relaxed [&>*:first-child]:mt-0 [&>*:last-child]:mb-0"
            />
            <div className="flex flex-wrap gap-1">
              {selectedAnswers.map((answer) => (
                <span
                  key={answer}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-primary/10 text-primary border border-primary/20"
                >
                  <Check className="h-2.5 w-2.5 shrink-0" />
                  {answer}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="mt-2 border border-border/40 rounded-lg overflow-hidden">
      {/* Pergunta */}
      <div className="flex items-start gap-2 px-3 py-2.5 bg-primary/5 border-b border-border/30">
        <HelpCircle className="h-4 w-4 text-primary shrink-0 mt-0.5" />
        <MarkdownLazyLight
          content={question}
          className="text-base text-foreground leading-relaxed [&>*:first-child]:mt-0 [&>*:last-child]:mb-0"
        />
      </div>

      {/* Opções */}
      <div className="p-2 space-y-1">
        {options.map((option) => {
          const isSelected = selected.has(option.label);
          return (
            <Button
              key={option.label}
              variant="ghost"
              onClick={() => toggleOption(option.label)}
              className={cn(
                "w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-left h-auto font-normal",
                "hover:bg-muted/40",
                isSelected && "bg-primary/10 border border-primary/20",
              )}
            >
              <div
                className={cn(
                  "h-4 w-4 rounded shrink-0 border flex items-center justify-center transition-colors",
                  multiple ? "rounded" : "rounded-full",
                  isSelected
                    ? "bg-primary border-primary"
                    : "border-border",
                )}
              >
                {isSelected && <Check className="h-3 w-3 text-primary-foreground" />}
              </div>
              <div className="flex-1 min-w-0">
                <span className="text-base text-foreground">{option.label}</span>
                {option.description && (
                  <p className="text-sm text-muted-foreground mt-0.5 leading-relaxed">{option.description}</p>
                )}
              </div>
            </Button>
          );
        })}
      </div>

      {/* Input customizado */}
      {allowCustom && (
        <div className="px-2.5 pb-2">
          <Input
            type="text"
            value={customText}
            onChange={(e) => setCustomText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (selected.size > 0 || customText.trim())) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder="Ou digite sua resposta..."
            className="w-full text-base px-3 py-2 rounded-md border-border bg-muted/30 placeholder:text-muted-foreground focus:ring-1 focus:ring-primary/30 h-auto"
          />
        </div>
      )}

      {/* Botões confirmar / pular */}
      <div className="px-2.5 pb-2.5 flex gap-2">
        {onReject && (
          <Button
            variant="secondary"
            onClick={onReject}
            className="flex-1 py-2.5 rounded-md text-base font-medium h-auto"
          >
            Pular
          </Button>
        )}
        <Button
          onClick={handleSubmit}
          disabled={selected.size === 0 && !customText.trim()}
          className={cn(
            "flex-1 py-2.5 rounded-md text-base font-medium h-auto",
            selected.size > 0 || customText.trim()
              ? "bg-primary text-primary-foreground hover:bg-primary/90"
              : "bg-muted text-muted-foreground cursor-not-allowed",
          )}
        >
          Confirmar
        </Button>
      </div>
    </div>
  );
}

"use client";

import { cn } from "@/lib/utils";
import { parseQuestions, parseAnswers } from "@/lib/question-utils";
import type { ToolStep } from "@shadow/shared";
import { HelpCircle } from "lucide-react";

/**
 * Renderiza o conteúdo expandido de um step de ferramenta "question".
 */
export function QuestionStepContent({ step }: Readonly<{ step: ToolStep }>) {
  const questions = parseQuestions(step.args);
  const answers = parseAnswers(step.result);

  if (questions.length === 0) return null;

  return (
    <div className="space-y-1.5">
      {questions.map((q, idx) => (
        <div key={`question-${idx}`} className="space-y-1.5">
          <div className="flex items-start gap-2">
            <HelpCircle className="h-3 w-3 text-info shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-medium text-foreground leading-snug">
                {q.question || q.header || "Pergunta"}
              </p>
              {q.header && q.question && q.header !== q.question && (
                <p className="text-xs text-muted-foreground mt-0.5">{q.header}</p>
              )}
            </div>
          </div>

          {Array.isArray(q.options) && q.options.length > 0 && (
            <div className="ml-5 space-y-1">
              {q.options.map((opt, optIdx) => {
                const isSelected = answers[idx]?.includes(opt.label);
                return (
                  <div
                    key={optIdx}
                    className={cn(
                      "flex items-start gap-2 px-1.5 py-0.5 rounded text-xs",
                      isSelected && "bg-primary/10",
                    )}
                  >
                    <span className={cn(
                      "shrink-0 mt-0.5",
                      isSelected ? "text-primary font-semibold" : "text-muted-foreground",
                    )}>
                      {isSelected ? "✓" : "○"}
                    </span>
                    <div>
                      <span className={cn(
                        isSelected ? "text-foreground font-medium" : "text-muted-foreground",
                      )}>
                        {opt.label}
                      </span>
                      {opt.description && (
                        <span className="text-muted-foreground/70 ml-1">
                          — {opt.description}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {answers[idx] && answers[idx].length > 0 && (
            <div className="ml-5">
              {answers[idx].filter(a => !q.options?.some(o => o.label === a)).map((customAnswer, aIdx) => (
                <div key={aIdx} className="flex items-center gap-1.5 text-xs">
                  <span className="text-primary font-semibold">✓</span>
                  <span className="text-foreground">{customAnswer}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

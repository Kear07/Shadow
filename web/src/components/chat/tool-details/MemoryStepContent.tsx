"use client";

import { useMemo } from "react";
import { ToolResultToggle, ToolErrorBlock } from "@/design-system";
import type { ToolStep } from "@shadow/shared";
import { normalizeToolName } from "../utils";
import {
  CheckCircle2,
  Search,
  Sparkles,
  Tag,
} from "lucide-react";

/**
 * Renderiza resultado de `memory_save`, `memory_search`, `memory_list` como cards visuais.
 */
export function MemoryStepContent({ step }: Readonly<{ step: ToolStep }>) {
  const args = step.args;

  const name = normalizeToolName(step.toolName);
  const isSave = name === "memory_save";
  const isSearch = name === "memory_search";
  const isList = name === "memory_list";

  // Para memory_save: mostrar o que foi salvo
  const savedContent = isSave ? (args?.content as string) : null;
  const savedType = isSave ? (args?.type as string) || "observation" : null;
  const searchQuery = isSearch && typeof args?.query === "string" ? args.query : null;
  const savedTags = isSave ? (args?.tags as string) : null;

  // Para memory_search/list: tentar parsear resultados do result
  const memories = useMemo(() => {
    if ((!isSearch && !isList) || !step.result) return null;
    try {
      const parsed = JSON.parse(step.result);
      if (Array.isArray(parsed)) return parsed as Record<string, unknown>[];
    } catch { /* ignore */ }
    // Pode ser um formato tipo "Found N memories:\n- ..."
    return null;
  }, [isSearch, isList, step.result]);

  const memoryTypeEmoji: Record<string, string> = {
    fact: "📋",
    decision: "⚖️",
    preference: "⭐",
    observation: "👁️",
  };

  return (
    <div className="space-y-1.5">
      {/* memory_save: card do que foi salvo */}
      {isSave && savedContent && (
        <div className="rounded border border-foreground/8 bg-background/50 overflow-hidden">
          <div className="px-2 py-1.5 flex items-start gap-2">
            <Sparkles className="h-3 w-3 text-warning/60 shrink-0 mt-0.5" />
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <span className="text-xs font-medium text-foreground/80">
                  Memória salva
                </span>
                {savedType && (
                  <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold leading-none bg-warning/10 text-warning">
                    {memoryTypeEmoji[savedType] || "📝"} {savedType}
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {savedContent}
              </p>
              {savedTags && (
                <div className="flex items-center gap-1 mt-1.5 flex-wrap">
                  <Tag className="h-2.5 w-2.5 text-muted-foreground/40 shrink-0" />
                  {savedTags.split(",").map((t) => t.trim()).filter(Boolean).map((tag) => (
                    <span key={tag} className="text-xs text-muted-foreground/60 bg-muted/50 rounded px-1.5 py-0.5 font-mono">
                      {tag}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* memory_search: query + resultados */}
      {isSearch && (
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <Search className="h-3 w-3 text-info/60 shrink-0" />
            <span className="text-xs text-foreground/80 font-medium">Busca na memória</span>
            {searchQuery && (
              <code className="text-xs text-info/70 font-mono bg-info/5 px-1.5 py-0.5 rounded">
                {searchQuery}
              </code>
            )}
          </div>
        </div>
      )}

      {/* memory_list: header */}
      {isList && (
        <div className="flex items-center gap-2">
          <Sparkles className="h-3 w-3 text-warning/60 shrink-0" />
          <span className="text-xs text-foreground/80 font-medium">Memórias recentes</span>
        </div>
      )}

      {/* Lista de memórias (search/list) */}
      {memories && memories.length > 0 && (
        <div className="space-y-1">
          {memories.slice(0, 10).map((m, i) => (
            <div key={`memory-${i}`} className="flex items-start gap-2 px-2 py-1.5 rounded border border-foreground/6 bg-background/30">
              <span className="text-xs shrink-0 mt-0.5">
                {memoryTypeEmoji[(m.type as string)] || "📝"}
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-xs text-foreground/80 leading-relaxed">
                  {(m.content as string) || JSON.stringify(m)}
                </p>
                {typeof m.tags === "string" && m.tags && (
                  <div className="flex items-center gap-1 mt-0.5 flex-wrap">
                    {m.tags.split(",").map(t => t.trim()).filter(Boolean).map((tag) => (
                      <span key={tag} className="text-xs text-muted-foreground/50 bg-muted/30 rounded px-1 py-px font-mono">
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}
          {memories.length > 10 && (
            <span className="text-xs text-muted-foreground/50 px-2">
              +{memories.length - 10} memórias
            </span>
          )}
        </div>
      )}

      {/* Resultado genérico se não deu pra parsear */}
      {(isSearch || isList) && !memories && step.result && (
        <ToolResultToggle
          size={step.result.length > 100 ? `${(step.result.length / 1024).toFixed(1)}KB` : `${step.result.length} chars`}
        >
          <pre className="border-l-2 border-border pl-2.5 text-muted-foreground overflow-x-auto max-h-48 font-mono text-xs whitespace-pre-wrap">
            {step.result.length > 2000 ? step.result.slice(0, 2000) + "\n... (truncado)" : step.result}
          </pre>
        </ToolResultToggle>
      )}

      {/* Confirmação simples pra memory_save se result é curto */}
      {isSave && step.result && step.result.length < 200 && (
        <div className="flex items-center gap-1.5 text-xs">
          <CheckCircle2 className="h-2.5 w-2.5 text-success shrink-0" />
          <span className="text-success/80">{step.result}</span>
        </div>
      )}

      {/* Erro */}
      {step.error && (
        <ToolErrorBlock>{step.error}</ToolErrorBlock>
      )}
    </div>
  );
}

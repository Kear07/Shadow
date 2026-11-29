"use client";

import { useState, useMemo } from "react";
import { cn } from "@/lib/utils";
import { Button, ToolErrorBlock } from "@/design-system";
import type { ToolStep } from "@shadow/shared";
import { normalizeToolName } from "../utils";
import { extractFileName, extractRelativePath } from "./helpers";
import {
  Search,
  FileText,
} from "lucide-react";

/**
 * Renderiza conteúdo de ferramentas de busca (glob/grep).
 * Layout flat: pattern + filtros + lista de resultados direta (sem painel aninhado).
 */
export function SearchStepContent({ step }: Readonly<{ step: ToolStep }>) {
  const [showAll, setShowAll] = useState(false);
  const args = step.args;
  const pattern = (args?.pattern) as string | undefined;
  const include = (args?.include) as string | undefined;
  const searchPath = (args?.path) as string | undefined;

  const isGlob = normalizeToolName(step.toolName) === "glob" || normalizeToolName(step.toolName) === "find_files";

  // Parsear resultado — separar header informativo de linhas de resultado
  const parsed = useMemo(() => {
    if (!step.result) return { header: null, lines: [] as string[] };
    const rawLines = step.result.replaceAll('\r\n', "\n").split("\n").filter((l) => l.trim());

    // Grep retorna "Found N matches" como primeira linha — separar
    const headerMatch = /^Found \d+ match/i.exec(rawLines[0] ?? "");
    const header = headerMatch ? rawLines[0] : null;
    const lines = header ? rawLines.slice(1) : rawLines;

    return { header, lines };
  }, [step.result]);

  // Para grep, separar linhas de arquivo (paths) de linhas de match (Line X: ...)
  // Para glob, tudo é path de arquivo
  const INITIAL_SHOW = 15;
  const visibleLines = showAll ? parsed.lines : parsed.lines.slice(0, INITIAL_SHOW);
  const hasMore = parsed.lines.length > INITIAL_SHOW;

  // Detectar se uma linha é path de arquivo ou match de conteúdo
  const isFilePath = (line: string) => line.startsWith("/") || line.startsWith("./") || line.includes(":");
  const isLineMatch = (line: string) => /^\s*Line \d+:/.test(line);

  return (
    <div className="space-y-1.5">
      {/* Pattern + filtros */}
      <div className="flex items-center gap-1.5 flex-wrap">
        <Search className="h-3 w-3 text-info/60 shrink-0" />
        {pattern && (
          <code className="text-xs text-info/80 font-mono bg-info/5 px-1.5 py-0.5 rounded">
            {pattern}
          </code>
        )}
        {include && (
          <span className="text-xs text-muted-foreground/60">
            em <code className="font-mono">{include}</code>
          </span>
        )}
        {searchPath && (
          <span className="text-xs text-muted-foreground/50 truncate" title={searchPath}>
            {extractRelativePath(searchPath)}
          </span>
        )}
      </div>

      {/* Header informativo (ex: "Found 12 matches") + contagem */}
      {step.result && (
        <div className="text-xs text-muted-foreground/60">
          {parsed.header || (
            <span>
              {parsed.lines.length}{" "}
              {(() => {
                if (isGlob) return parsed.lines.length === 1 ? "arquivo" : "arquivos";
                return parsed.lines.length === 1 ? "resultado" : "resultados";
              })()}
            </span>
          )}
        </div>
      )}

      {/* Lista flat de resultados — sem container extra */}
      {visibleLines.length > 0 && (
        <div className="max-h-52 overflow-y-auto -mx-0.5">
          {visibleLines.map((line, i) => {
            const isMatch = isLineMatch(line);
            const isFile = !isMatch && isFilePath(line);
            return (
              <div
                key={`search-line-${i}`}
                className={cn(
                  "flex items-start gap-1.5 px-1 py-px text-xs font-mono min-w-0",
                  isFile && "text-foreground/70 mt-0.5",
                  isMatch && "text-muted-foreground/70 pl-3",
                  !isFile && !isMatch && "text-muted-foreground/60",
                )}
              >
                {isFile && <FileText className="h-2.5 w-2.5 text-muted-foreground/30 shrink-0 mt-0.5" />}
                {isMatch && <span className="text-primary/40 shrink-0 select-none">{/Line \d+/.exec(line)?.[0]}</span>}
                <span className="truncate">
                  {(() => {
                    if (isMatch) return line.replace(/^\s*Line \d+:\s*/, "");
                    if (isFile) return extractFileName(line);
                    return line;
                  })()}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Ver mais/menos */}
      {hasMore && (
        <Button
          variant="ghost"
          onClick={() => setShowAll(!showAll)}
          className="text-xs text-primary/70 hover:text-primary h-auto p-0"
        >
          {showAll ? "ver menos" : `+ ${parsed.lines.length - INITIAL_SHOW} resultados`}
        </Button>
      )}

      {/* Erro */}
      {step.error && (
        <ToolErrorBlock>{step.error}</ToolErrorBlock>
      )}
    </div>
  );
}

"use client";

import { cn } from "@/lib/utils";
import { MarkdownLazyLight as MarkdownRenderer } from "@/components/MarkdownLazy";

function escapeBareAtMentions(text: string): string {
  return text.replaceAll(/@(?!(?:agent|skill|mcp|tool|file|folder):)/g, "\u200B@");
}

interface ThinkingExpandableContentProps {
  content: string;
  isExpanded: boolean;
}

/**
 * Conteúdo expansível do thinking — compartilhado entre ThinkingVisible e ThinkingHidden.
 * Grid animado + markdown.
 */
export function ThinkingExpandableContent({
  content,
  isExpanded,
}: Readonly<ThinkingExpandableContentProps>) {
  return (
    <div
      className={cn(
        "grid transition-[grid-template-rows] duration-150 ease-out",
        isExpanded ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
      )}
    >
      <div className="overflow-hidden">
        <div className="pl-4 py-1 border-l border-muted-foreground/15 max-h-[300px] overflow-y-auto">
          <div className="text-xs text-muted-foreground/60 leading-relaxed">
            <MarkdownRenderer content={escapeBareAtMentions(content)} className="text-xs" />
          </div>
        </div>
      </div>
    </div>
  );
}

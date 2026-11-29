"use client";

import { useMemo } from "react";
import { Streamdown } from "streamdown";
import { code } from "@streamdown/code";
import { math } from "@streamdown/math";
import { mermaid } from "@streamdown/mermaid";
// katex CSS is imported in layout.tsx to avoid Turbopack chunk loading issues with next/dynamic
import type { Components, ControlsConfig, LinkSafetyConfig, BundledTheme } from "streamdown";
import { preprocessMentions } from "./chat/mention-preprocessor";

/**
 * Streamdown animated config — shared between response and thinking renderers.
 *
 * fadeIn: opacity 0 → opacity 1. 100% compositor (GPU), no layout thrashing.
 * stagger: 0 — all new words in a batch animate together (no cascading delay).
 *   This prevents the "animation on line above AND below" artifact that happens
 *   when stagger > 0 and a token batch spans two visual lines.
 * duration: 80ms — short enough to finish before the next token batch (~50-300ms
 *   from StreamingText throttle), avoiding overlapping animations.
 *
 * Words already rendered get duration=0 automatically (Streamdown tracks
 * prevContentLength). When isAnimating=false the animated prop is omitted
 * entirely — zero extra spans in DOM for committed messages.
 */
const STREAMING_ANIMATED = {
  animation: "fadeIn" as const,
  duration: 80,
  easing: "ease-out",
  stagger: 0,
};

/**
 * Plugins — code (Shiki syntax highlighting), math (KaTeX), mermaid (diagrams).
 * Module-level const for stable reference (avoids breaking Streamdown's React.memo).
 */
const plugins = { code, math, mermaid };

/**
 * Light plugins — math only (KaTeX). No Shiki/mermaid to keep bundle small
 * for thinking blocks and previews where code highlighting is rare.
 */
const pluginsLight = { math };

/**
 * Controls granulares — desabilita botões que não usamos pra reduzir DOM nodes
 * e event listeners. Copy é o essencial; download de code/table é raro em chat.
 */
const controls: ControlsConfig = {
  code: { copy: true, download: false },
  table: { copy: true, download: false },
};

/**
 * Link safety desabilitado — contexto de chat interno, links são gerados
 * pelo LLM e já tratados (incomplete-link → span). Modal de confirmação
 * seria friction desnecessária pro usuário.
 */
const linkSafety: LinkSafetyConfig = { enabled: false };

/**
 * Custom HTML tags — <mention type="agent|skill|mcp|tool|file|folder">
 * Rendered as colored inline chips. Pre-processed from @type:value syntax
 * by preprocessMentions() before reaching Streamdown.
 */
const allowedTags: Record<string, string[]> = {
  mention: ["type"],
};

/** Color mapping for mention chips by type — no border, subtle bg */
const MENTION_COLORS: Record<string, string> = {
  agent: "bg-primary/12 text-primary",
  skill: "bg-purple/12 text-purple",
  mcp: "bg-info/12 text-info",
  tool: "bg-info/12 text-info",
  file: "bg-warning/10 text-warning",
  folder: "bg-warning/10 text-warning",
};

/** Prefix character per mention type — consistent with editor chips */
const MENTION_PREFIX: Record<string, string> = {
  agent: "@",
  skill: "/",
  mcp: "/",
  tool: "@",
  file: "/",
  folder: "/",
};

/**
 * Shiki dual-theme — stable reference to avoid breaking Streamdown's React.memo.
 * The memo comparator uses `===` on shikiTheme, so inline arrays would cause
 * re-renders on every parent update.
 */
const SHIKI_THEME: [BundledTheme, BundledTheme] = ["github-dark", "github-light"];

/**
 * Classe aplicada ao root wrapper do Streamdown — sobrescreve o space-y-4
 * padrão (16px entre blocos) por space-y-1.5 (6px), adequado para chat
 * compacto. O twMerge interno do Streamdown resolve o conflito corretamente.
 */
const CHAT_ROOT_CLASS = "space-y-1.5";

/**
 * Componentes customizados para o contexto de chat.
 *
 * O Streamdown vem prestyled para docs/blog (headings text-3xl, spacing mt-6).
 * Para mensagens de chat (base 13px, bolhas compactas), precisamos:
 * - Headings com tamanhos relativos ao contexto (em, não rem/px fixo)
 * - Spacing mais apertado (mb-1.5 em vez de mb-2)
 * - Listas com pl-4 (não pl-6) para não desperdiçar espaço horizontal
 * - TODOS os 6 níveis de heading overrided (h4-h6 defaults são text-lg/base/sm)
 *
 * Mantemos defaults do Streamdown para:
 * - strong, em, del, sup, sub — idênticos ao que queremos
 * - table, thead, tbody, tr, th, td — defaults incluem copy built-in
 * - code blocks — Shiki + copy + lang label
 */
const components: Components = {
  // ── Headings — tamanhos relativos ao chat (em) ──
  // Streamdown defaults são para docs/blog (text-3xl, mt-6). Em chat com base
  // 13px, usamos escala proporcional: h1=1.1em, h2=1.05em, h3-h6=1em.
  // Todos os 6 níveis overrided pra evitar leak dos defaults gigantes.
  //
  // Nota: `node` e `className` são desestruturados e descartados intencionalmente.
  // `className` contém os defaults do Streamdown (text-3xl etc) que não queremos.
  // `node` é usado pelo Streamdown pra memoization mas não precisamos expor no DOM.
  // `...props` preserva atributos HTML do rehype pipeline (id, dir, etc).
  h1: ({ children, node, className, ...props }) => (
    <h1 data-streamdown="heading-1" className="text-[1.1em] font-bold mt-3 mb-1.5 first:mt-0" {...props}>{children}</h1>
  ),
  h2: ({ children, node, className, ...props }) => (
    <h2 data-streamdown="heading-2" className="text-[1.05em] font-bold mt-2.5 mb-1 first:mt-0" {...props}>{children}</h2>
  ),
  h3: ({ children, node, className, ...props }) => (
    <h3 data-streamdown="heading-3" className="text-[1em] font-semibold mt-2 mb-1 first:mt-0" {...props}>{children}</h3>
  ),
  h4: ({ children, node, className, ...props }) => (
    <h4 data-streamdown="heading-4" className="text-[1em] font-semibold mt-2 mb-1 first:mt-0" {...props}>{children}</h4>
  ),
  h5: ({ children, node, className, ...props }) => (
    <h5 data-streamdown="heading-5" className="text-[1em] font-medium mt-1.5 mb-0.5 first:mt-0" {...props}>{children}</h5>
  ),
  h6: ({ children, node, className, ...props }) => (
    <h6 data-streamdown="heading-6" className="text-[1em] font-medium mt-1.5 mb-0.5 first:mt-0 text-muted-foreground" {...props}>{children}</h6>
  ),

  // ── Parágrafos — spacing compacto pra chat ──
  p: ({ children, node, className, ...props }) => (
    <p className="mb-1.5 last:mb-0 leading-relaxed" {...props}>{children}</p>
  ),

  // ── Listas — pl-4 (Streamdown default é pl-6 que desperdiça espaço no chat) ──
  ul: ({ children, node, className, ...props }) => (
    <ul data-streamdown="unordered-list" className="list-disc pl-4 mb-1.5 last:mb-0 space-y-0.5" {...props}>{children}</ul>
  ),
  ol: ({ children, node, className, ...props }) => (
    <ol data-streamdown="ordered-list" className="list-decimal pl-4 mb-1.5 last:mb-0 space-y-0.5" {...props}>{children}</ol>
  ),
  li: ({ children, node, className, ...props }) => (
    <li data-streamdown="list-item" className="leading-relaxed [&>p]:inline" {...props}>{children}</li>
  ),

  // ── Código inline — usa nosso token bg-muted ──
  inlineCode: ({ children, node, className, ...props }) => (
    <code
      data-streamdown="inline-code"
      className="px-1 py-0.5 rounded bg-muted text-[0.875em] font-mono"
      {...props}
    >
      {children}
    </code>
  ),

  // ── Blockquote — border-primary (nosso), não muted-foreground ──
  blockquote: ({ children, node, className, ...props }) => (
    <blockquote
      data-streamdown="blockquote"
      className="border-l-2 border-primary/50 pl-3 my-1.5 text-muted-foreground italic"
      {...props}
    >
      {children}
    </blockquote>
  ),

  // ── Links — trata links incompletos durante streaming (remend) ──
  // O Streamdown/remend gera href="streamdown:incomplete-link" pra links que
  // ainda não fecharam. Renderizamos como <span> estilizado pra evitar link
  // clicável que não leva a nada. Links completos abrem em nova aba.
  a: ({ href, children, node, className, ...props }) => {
    if (href === "streamdown:incomplete-link") {
      return (
        <span data-streamdown="link" className="text-primary font-medium">
          {children}
        </span>
      );
    }
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        data-streamdown="link"
        className="text-primary underline underline-offset-2 hover:text-primary/80 transition-colors font-medium wrap-anywhere"
        {...props}
      >
        {children}
      </a>
    );
  },

  // ── HR — margem menor em chat ──
  hr: ({ node, ...props }) => (
    <hr data-streamdown="horizontal-rule" className="border-border/50 my-2" {...props} />
  ),

  // ── Imagens — maxHeight pra não explodir o chat ──
  img: ({ src, alt, node, className, ...props }) => (
    <img
      src={src}
      alt={alt ?? ""}
      data-streamdown="image"
      className="max-w-full rounded-lg my-2 border border-border/20 object-contain"
      style={{ maxHeight: "400px" }}
      {...props}
    />
  ),

  // ── Mentions — @type:value chips ──
  mention: ({ type, children }: { type?: string; children?: React.ReactNode; [key: string]: unknown }) => {
    const t = (type as string) || "agent";
    const colors = MENTION_COLORS[t] || MENTION_COLORS.agent;
    const prefix = MENTION_PREFIX[t] || "@";
    // Inside user bubble (.bubble-user), the primary bg makes same-color
    // chips invisible. Use a contrasting style: white text on dark bg.
    // The CSS class .bubble-user [data-streamdown="mention"] overrides colors.
    return (
      <span
        data-streamdown="mention"
        data-mention-type={t}
        className={`mention-bubble-chip inline-flex items-center gap-0.5 px-1.5 rounded text-[0.8125em] font-medium ${colors} align-baseline whitespace-nowrap`}
      >
        <span className="mention-bubble-prefix opacity-50 font-normal">{prefix}</span>
        {children}
      </span>
    );
  },
};

interface MarkdownRendererProps {
  content: string;
  className?: string;
}

/**
 * Renderer de markdown para mensagens commitadas (não-streaming).
 *
 * Usa Streamdown com mode="static" — sem animações, sem parsing de markdown
 * incompleto. Syntax highlighting via Shiki (@streamdown/code).
 * Streamdown faz block-level memoization internamente — sem memo() externo.
 *
 * O className é passado direto ao root <div> do Streamdown (twMerge interno
 * resolve conflitos). CHAT_ROOT_CLASS override o space-y-4 padrão.
 */
export function MarkdownRenderer({ content, className }: Readonly<MarkdownRendererProps>) {
  const processed = useMemo(() => preprocessMentions(content), [content]);
  return (
    <Streamdown
      mode="static"
      className={className ? `${CHAT_ROOT_CLASS} ${className}` : CHAT_ROOT_CLASS}
      components={components}
      plugins={plugins}
      controls={controls}
      linkSafety={linkSafety}
      allowedTags={allowedTags}
      shikiTheme={SHIKI_THEME}
      lineNumbers={false}
    >
      {processed}
    </Streamdown>
  );
}

/**
 * Streaming renderer — full plugins (code + math + mermaid).
 *
 * Performance-critical path. Key optimizations:
 * - animated: fadeIn 80ms per-word, stagger 0 (compositor-only, no layout)
 * - animated omitted when isAnimating=false (zero extra <span> in DOM)
 * - parseIncompleteMarkdown: remend auto-completes bold, italic, code, links
 * - caret="circle": visual streaming indicator (●)
 * - All config objects are module-level const (stable refs for React.memo)
 * - Streamdown internally memoizes each markdown block individually
 * - lineNumbers disabled (no CSS counter pseudo-elements per line)
 *
 * isAnimating controls: caret visibility, copy button disable, animate plugin.
 */
export function MarkdownRendererStreaming({
  content,
  className,
  isAnimating = true,
}: MarkdownRendererProps & { isAnimating?: boolean }) {
  const processed = useMemo(() => preprocessMentions(content), [content]);
  return (
    <Streamdown
      mode="streaming"
      className={className ? `${CHAT_ROOT_CLASS} ${className}` : CHAT_ROOT_CLASS}
      parseIncompleteMarkdown
      normalizeHtmlIndentation
      isAnimating={isAnimating}
      {...(isAnimating ? { animated: STREAMING_ANIMATED } : undefined)}
      caret="circle"
      components={components}
      plugins={plugins}
      controls={controls}
      linkSafety={linkSafety}
      allowedTags={allowedTags}
      shikiTheme={SHIKI_THEME}
      lineNumbers={false}
    >
      {processed}
    </Streamdown>
  );
}

/**
 * Light static — math only (KaTeX). No Shiki/mermaid for thinking blocks and previews.
 */
export function MarkdownRendererLight({ content, className }: Readonly<MarkdownRendererProps>) {
  const processed = useMemo(() => preprocessMentions(content), [content]);
  return (
    <Streamdown
      mode="static"
      className={className ? `${CHAT_ROOT_CLASS} ${className}` : CHAT_ROOT_CLASS}
      components={components}
      plugins={pluginsLight}
      controls={controls}
      linkSafety={linkSafety}
      allowedTags={allowedTags}
    >
      {processed}
    </Streamdown>
  );
}

/**
 * Light streaming — thinking blocks durante streaming.
 * Math (KaTeX) incluído, sem Shiki/mermaid.
 * Sem caret (thinking tem seu próprio cursor estático).
 */
export function MarkdownRendererLightStreaming({
  content,
  className,
  isAnimating = true,
}: MarkdownRendererProps & { isAnimating?: boolean }) {
  const processed = useMemo(() => preprocessMentions(content), [content]);
  return (
    <Streamdown
      mode="streaming"
      className={className ? `${CHAT_ROOT_CLASS} ${className}` : CHAT_ROOT_CLASS}
      parseIncompleteMarkdown
      normalizeHtmlIndentation
      isAnimating={isAnimating}
      {...(isAnimating ? { animated: STREAMING_ANIMATED } : undefined)}
      components={components}
      plugins={pluginsLight}
      controls={controls}
      linkSafety={linkSafety}
      allowedTags={allowedTags}
    >
      {processed}
    </Streamdown>
  );
}

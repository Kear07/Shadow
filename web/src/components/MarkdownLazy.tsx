"use client";

import dynamic from "next/dynamic";

/**
 * Lazy-loaded MarkdownRenderer (Streamdown, mode=static).
 * Loads streamdown + @streamdown/code only when needed.
 */
const LazyMarkdownRenderer = dynamic(
  () => import("./MarkdownRenderer").then((mod) => ({ default: mod.MarkdownRenderer })),
  {
    ssr: false,
    loading: ({ error }) => {
      if (error) return <div className="text-destructive text-xs">Erro ao carregar renderizador</div>;
      return null;
    },
  },
);

/**
 * Lazy-loaded MarkdownRendererStreaming (Streamdown, mode=streaming).
 * Includes animated, caret, parseIncompleteMarkdown.
 */
const LazyMarkdownRendererStreaming = dynamic(
  () => import("./MarkdownRenderer").then((mod) => ({ default: mod.MarkdownRendererStreaming })),
  {
    ssr: false,
    loading: ({ error }) => {
      if (error) return <div className="text-destructive text-xs">Erro ao carregar renderizador</div>;
      return null;
    },
  },
);

/**
 * Lazy-loaded MarkdownRendererLight (Streamdown, mode=static, no Shiki).
 * For thinking blocks and previews.
 */
const LazyMarkdownRendererLight = dynamic(
  () => import("./MarkdownRenderer").then((mod) => ({ default: mod.MarkdownRendererLight })),
  {
    ssr: false,
    loading: ({ error }) => {
      if (error) return <div className="text-destructive text-xs">Erro ao carregar renderizador</div>;
      return null;
    },
  },
);

/**
 * Lazy-loaded MarkdownRendererLightStreaming (Streamdown, mode=streaming, no Shiki).
 * For thinking blocks during streaming — with fadeIn animation.
 */
const LazyMarkdownRendererLightStreaming = dynamic(
  () => import("./MarkdownRenderer").then((mod) => ({ default: mod.MarkdownRendererLightStreaming })),
  {
    ssr: false,
    loading: ({ error }) => {
      if (error) return <div className="text-destructive text-xs">Erro ao carregar renderizador</div>;
      return null;
    },
  },
);

interface MarkdownRendererProps {
  content: string;
  className?: string;
}

interface StreamingRendererProps extends MarkdownRendererProps {
  /** Se streaming está ativo — controla animação, caret e copy-button disable */
  isAnimating?: boolean;
}

/**
 * Mensagens commitadas — Streamdown mode=static + Shiki syntax highlighting.
 * Sem memo() — Streamdown já memoiza internamente.
 */
export function MarkdownLazy({ content, className }: Readonly<MarkdownRendererProps>) {
  return <LazyMarkdownRenderer content={content} className={className} />;
}

/**
 * Streaming ativo — Streamdown mode=streaming + animated + caret.
 * Sem memo() — Streamdown já memoiza internamente.
 */
export function MarkdownLazyStreaming({ content, className, isAnimating }: Readonly<StreamingRendererProps>) {
  return <LazyMarkdownRendererStreaming content={content} className={className} isAnimating={isAnimating} />;
}

/**
 * Thinking blocks e previews — Streamdown mode=static, sem Shiki.
 * Sem memo() — Streamdown já memoiza internamente.
 */
export function MarkdownLazyLight({ content, className }: Readonly<MarkdownRendererProps>) {
  return <LazyMarkdownRendererLight content={content} className={className} />;
}

/**
 * Thinking blocks durante streaming — Streamdown mode=streaming, sem Shiki, com animated.
 * Sem memo() — Streamdown já memoiza internamente.
 */
export function MarkdownLazyLightStreaming({ content, className, isAnimating }: Readonly<StreamingRendererProps>) {
  return <LazyMarkdownRendererLightStreaming content={content} className={className} isAnimating={isAnimating} />;
}

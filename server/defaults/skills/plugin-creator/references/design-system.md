# Design System — Shadow Plugin UI

## Stack

- **React 19** — componentes funcionais + hooks
- **Tailwind CSS v4** — utility-first, tokens via `@theme`
- **Vite 6** — build + HMR
- **vite-plugin-singlefile** — output single-file `dist/index.html`

## Tokens do Design System

Tokens extraídos do globals.css do Shadow. Dark é default; light via classe `.light` no `<html>`.

### styles.css completo

```css
@import "tailwindcss";

@theme {
  /* ─── Surfaces ─── */
  --color-background: #141418;
  --color-foreground: #fafafa;
  --color-card: #1a1a1e;
  --color-card-foreground: #fafafa;
  --color-popover: #141418;
  --color-popover-foreground: #fafafa;

  /* ─── Brand ─── */
  --color-primary: #059669;
  --color-primary-foreground: #fafafa;
  --color-secondary: #22222c;
  --color-secondary-foreground: #fafafa;

  /* ─── Muted / Accent ─── */
  --color-muted: #1e1e22;
  --color-muted-foreground: #a1a1aa;
  --color-accent: #27272a;
  --color-accent-foreground: #fafafa;

  /* ─── Semantic ─── */
  --color-destructive: #ef4444;
  --color-destructive-foreground: #fafafa;
  --color-success: #22c55e;
  --color-warning: #f59e0b;
  --color-info: #3b82f6;

  /* ─── Borders / Inputs ─── */
  --color-border: #27272a;
  --color-input: #27272a;
  --color-ring: #059669;

  /* ─── Typography ─── */
  --font-sans: ui-sans-serif, system-ui, -apple-system, sans-serif;
  --font-mono: ui-monospace, "SF Mono", "Cascadia Code", "Fira Code", monospace;

  /* ─── Radii ─── */
  --radius-sm: 0.375rem;
  --radius-md: 0.5rem;
  --radius-lg: 0.75rem;
}

/* ─── Light Mode ─── */
.light {
  --color-background: #fdfdfe;
  --color-foreground: #111827;
  --color-card: #ffffff;
  --color-card-foreground: #111827;
  --color-popover: #fdfdfe;
  --color-popover-foreground: #111827;
  --color-primary: #047857;
  --color-primary-foreground: #ffffff;
  --color-secondary: #eceef2;
  --color-secondary-foreground: #111827;
  --color-muted: #f1f5f9;
  --color-muted-foreground: #6b7280;
  --color-accent: #e5e7eb;
  --color-accent-foreground: #111827;
  --color-destructive: #dc2626;
  --color-destructive-foreground: #ffffff;
  --color-border: #e5e7eb;
  --color-input: #e5e7eb;
  --color-ring: #047857;
  --color-success: #16a34a;
  --color-warning: #d97706;
  --color-info: #2563eb;
}

/* ─── Base (same specificity as Tailwind preflight) ─── */
@layer base {
  body {
    font-family: var(--font-sans);
    background-color: var(--color-background);
    color: var(--color-foreground);
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
  }
}

/* ─── Scrollbar ─── */
::-webkit-scrollbar { width: 5px; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb { background: transparent; border-radius: 9999px; }
.overflow-y-auto:hover::-webkit-scrollbar-thumb { background: var(--color-border); }

/* ─── Animations ─── */
@keyframes fade-in {
  from { opacity: 0; transform: translateY(4px); }
  to { opacity: 1; transform: translateY(0); }
}
@keyframes slide-in {
  from { opacity: 0; transform: translateX(-6px); }
  to { opacity: 1; transform: translateX(0); }
}
@keyframes pulse-dot {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.5; }
}
.animate-fade-in { animation: fade-in 0.2s ease-out both; }
.animate-slide-in { animation: slide-in 0.15s ease-out both; }

/* ─── Reduced motion ─── */
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
  }
}
```

## Como Usar os Tokens

Use diretamente como classes Tailwind:

```tsx
// Surfaces
<div className="bg-background text-foreground">        // Fundo principal
<div className="bg-card text-card-foreground">          // Cards
<div className="bg-muted text-muted-foreground">        // Áreas atenuadas
<div className="bg-secondary text-secondary-foreground"> // Secundário

// Brand
<button className="bg-primary text-primary-foreground">  // Botão primário
<span className="text-primary">                          // Texto destacado

// Semantic
<span className="text-destructive">Erro</span>
<span className="text-success">OK</span>
<span className="text-warning">Atenção</span>
<span className="text-info">Info</span>

// Borders
<div className="border border-border">
<input className="border border-input">
<div className="ring-2 ring-ring">                       // Focus ring

// Typography
<p className="font-sans">Texto normal</p>
<code className="font-mono">Código</code>

// Radius
<div className="rounded-sm">   // 6px
<div className="rounded-md">   // 8px
<div className="rounded-lg">   // 12px
```

## CSS Cascade Layers — ARMADILHA CRÍTICA

No Tailwind v4, o CSS é organizado em `@layer` (base, components, utilities). A spec CSS Cascade Layers define que:

> Regras **fora** de qualquer `@layer` têm prioridade **MAIOR** que regras dentro de `@layer`.

Isso significa que:

```css
/* ❌ ERRADO — isso anula p-3, px-4, gap-4, etc. do Tailwind */
* { margin: 0; padding: 0; }
body { padding: 0; }

/* ✅ CORRETO — dentro de @layer base, Tailwind utilities vencem */
@layer base {
  body { margin: 0; font-family: var(--font-sans); }
}
```

Se o espaçamento do Tailwind não funciona (tudo colado), verifique se há CSS solto fora de `@layer`.

## Tema Dark/Light

- **Dark é default** — os tokens em `@theme` são os valores dark
- **Light via `.light`** — classe `.light` no `<html>` sobrescreve os tokens
- **NÃO usar `data-theme`** — o host Shadow usa classe `.light`, não `data-theme="light"`
- O host pode enviar `"system"` como tema — resolver via `matchMedia("prefers-color-scheme: light")`

## Toolbar

A toolbar da sidebar DEVE ter `h-[45px]` pra alinhar com a topbar do Shadow:
- A topbar do Shadow tem 44px
- O iframe do plugin tem 1px de borda superior
- Total: 45px de altura

```tsx
<div className="flex items-center justify-between px-3 h-[45px] border-b border-border bg-background">
  {/* conteúdo da toolbar */}
</div>
```

## Ícones

- Usar SVG inline (sem libs externas como lucide-react, heroicons)
- ViewBox: `0 0 16 16`
- Tamanho: `w-4 h-4` (16x16px)
- Cor: `currentColor` (herda do texto)
- **NÃO usar emojis como ícones**

Exemplo:

```tsx
function PlugIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor"
         strokeWidth="1.5" strokeLinecap="round" className={className}>
      <path d="M6 2v3M10 2v3M4 5h8a1 1 0 011 1v2a5 5 0 01-10 0V6a1 1 0 011-1zM8 13v2" />
    </svg>
  );
}
```

## Build da UI

O Vite gera um único `dist/index.html` com CSS + JS inline:

```typescript
// vite.config.ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  root: 'ui',
  plugins: [react(), tailwindcss(), viteSingleFile()],
  build: { outDir: '../dist', emptyOutDir: true },
});
```

O host serve `dist/index.html` via `http://localhost:{wolfPort}/plugins/{id}/static/dist/index.html` num iframe.

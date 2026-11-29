---
name: "CSS/HTML Expert"
description: >
  CSS e HTML modernos. Flexbox vs Grid (decision tree), specificity e cascade,
  responsive design (clamp, container queries, media queries), animações performáticas
  (transform/opacity vs layout), variáveis CSS, pseudo-elements, debugging visual,
  Tailwind patterns, acessibilidade HTML semântico. Anti-patterns: CSS global que vaza,
  !important, z-index war, magic numbers.
  Triggers: css, html, estilo, layout, flexbox, grid, responsivo, animação, tailwind, classe.
metadata:
  author: wolf
  version: "1.0.0"
  category: development
  tags: css,html,frontend,layout,responsive,tailwind
  keywords: css,html,flexbox,grid,responsive,animation,tailwind,layout,style
---

# CSS/HTML Expert

## Flexbox vs Grid — Decision Tree

```
Precisa de layout em UMA direção (row OU column)?
  └─ Flexbox

Precisa de layout em DUAS direções (rows E columns)?
  └─ Grid

Lista de items com wrap?
  └─ Flexbox (flex-wrap)

Dashboard / layout com áreas nomeadas?
  └─ Grid (grid-template-areas)

Centralizar um elemento?
  └─ Flexbox (3 linhas) ou Grid (2 linhas)

Alinhamento complexo dentro de um container?
  └─ Flexbox

Layout de página inteira (header, sidebar, main, footer)?
  └─ Grid
```

### Flexbox — patterns essenciais

```css
/* Centralizar */
.center {
  display: flex;
  align-items: center;
  justify-content: center;
}

/* Spacer — empurrar último item pra direita */
.nav {
  display: flex;
  gap: 1rem;
}
.nav .spacer { margin-left: auto; }

/* Wrap responsivo sem media query */
.cards {
  display: flex;
  flex-wrap: wrap;
  gap: 1rem;
}
.card {
  flex: 1 1 300px; /* grow, shrink, min-width */
}
```

### Grid — patterns essenciais

```css
/* Responsivo sem media query */
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 1.5rem;
}

/* Layout de página */
.layout {
  display: grid;
  grid-template:
    "header header" auto
    "sidebar main" 1fr
    "footer footer" auto
    / 250px 1fr;
  min-height: 100vh;
}
.header  { grid-area: header; }
.sidebar { grid-area: sidebar; }
.main    { grid-area: main; }
.footer  { grid-area: footer; }

/* Centralizar com Grid (2 linhas) */
.center {
  display: grid;
  place-items: center;
}
```

## Specificity (por que o estilo não aplica)

```
Prioridade (maior → menor):
1. !important                    (evitar sempre)
2. Inline style (style="...")    (evitar)
3. #id                           (1,0,0)
4. .classe, [attr], :pseudo      (0,1,0)
5. elemento, ::pseudo-element    (0,0,1)
6. * (universal)                 (0,0,0)

Exemplos:
  p              → 0,0,1
  .card          → 0,1,0
  .card p        → 0,1,1
  #header .nav a → 1,1,1
  .card.active   → 0,2,0 (vence .card sozinho)
```

**Regras:**
- Nunca usar `!important` exceto pra sobrescrever libs terceiras (e com comentário explicando)
- Preferir classes a IDs pra styling
- Se um estilo não aplica: abrir DevTools → Styles → ver o que está sobrescrevendo
- Especificidade igual → último declarado vence (cascade)

## Responsive Design

### Mobile-first
```css
/* Base = mobile */
.container { padding: 1rem; }

/* Tablet+ */
@media (min-width: 768px) {
  .container { padding: 2rem; }
}

/* Desktop+ */
@media (min-width: 1024px) {
  .container { max-width: 1200px; margin: 0 auto; }
}
```

### clamp() — responsivo sem media query
```css
/* font-size: mínimo 1rem, ideal 2.5vw, máximo 2rem */
h1 { font-size: clamp(1rem, 2.5vw, 2rem); }

/* padding responsivo */
.section { padding: clamp(1rem, 5vw, 4rem); }

/* gap responsivo */
.grid { gap: clamp(0.5rem, 2vw, 1.5rem); }
```

### Container Queries (moderno)
```css
.card-container { container-type: inline-size; }

@container (min-width: 400px) {
  .card { flex-direction: row; }
}
@container (max-width: 399px) {
  .card { flex-direction: column; }
}
```

## Animações Performáticas

### Propriedades baratas (GPU-accelerated)
```
✅ Animáveis sem layout recalc:
  transform (translate, scale, rotate)
  opacity
  filter

❌ Causam layout recalc (caras):
  width, height, top, left, margin, padding
  font-size, border-width
```

```css
/* ✅ BOM — GPU-accelerated */
.card {
  transition: transform 0.2s ease, opacity 0.2s ease;
}
.card:hover {
  transform: translateY(-4px);
  opacity: 0.95;
}

/* ❌ RUIM — causa layout recalc */
.card:hover {
  margin-top: -4px; /* reflow! */
  height: 104%;     /* reflow! */
}

/* Fade-in on scroll (com IntersectionObserver) */
.fade-up {
  opacity: 0;
  transform: translateY(20px);
  transition: opacity 0.4s ease, transform 0.4s ease;
}
.fade-up.visible {
  opacity: 1;
  transform: translateY(0);
}
```

### Keyframes
```css
@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.5; }
}
.loading { animation: pulse 2s ease-in-out infinite; }

/* Stagger children */
.item { animation: fadeIn 0.3s ease forwards; opacity: 0; }
.item:nth-child(1) { animation-delay: 0.0s; }
.item:nth-child(2) { animation-delay: 0.1s; }
.item:nth-child(3) { animation-delay: 0.2s; }
```

### `prefers-reduced-motion`
```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
  }
}
```

## Variáveis CSS

```css
:root {
  --color-primary: #3b82f6;
  --color-bg: #ffffff;
  --color-text: #1a1a1a;
  --radius: 8px;
  --shadow-sm: 0 1px 2px rgba(0,0,0,0.05);
  --shadow-md: 0 4px 6px rgba(0,0,0,0.1);
  --font-sans: 'Inter', system-ui, sans-serif;
  --transition: 150ms ease;
}

/* Dark mode */
.dark {
  --color-bg: #0a0a0a;
  --color-text: #f0f0f0;
}

/* Uso */
.card {
  background: var(--color-bg);
  border-radius: var(--radius);
  box-shadow: var(--shadow-sm);
  transition: box-shadow var(--transition);
}
.card:hover {
  box-shadow: var(--shadow-md);
}
```

## HTML Semântico

```html
<!-- ❌ div soup -->
<div class="header">
  <div class="nav">
    <div class="link">Home</div>
  </div>
</div>

<!-- ✅ semântico -->
<header>
  <nav aria-label="Principal">
    <a href="/">Home</a>
  </nav>
</header>

<main>
  <article>
    <h1>Título</h1>
    <p>Conteúdo</p>
  </article>
  <aside>Sidebar</aside>
</main>

<footer>
  <p>&copy; 2024</p>
</footer>
```

**Elementos semânticos:**

| Elemento | Quando usar |
|----------|------------|
| `<header>` | Cabeçalho da página ou seção |
| `<nav>` | Navegação principal |
| `<main>` | Conteúdo principal (1 por página) |
| `<article>` | Conteúdo independente (post, card) |
| `<section>` | Agrupamento temático com heading |
| `<aside>` | Conteúdo lateral/complementar |
| `<footer>` | Rodapé da página ou seção |
| `<figure>` | Imagem/diagrama com caption |
| `<dialog>` | Modal nativo (showModal()) |
| `<details>` | Accordion nativo |

## Debugging Visual (DevTools)

```
1. Elements → Styles: ver regras aplicadas, riscadas = sobrescritas
2. Elements → Computed: valores finais, box model visual
3. Elements → Layout: visualizar Grid e Flexbox overlays
4. Ctrl+Shift+C: inspecionar elemento direto
5. Toggle classes: checkbox ao lado de cada classe
6. Force state: :hover, :focus, :active (right-click no element)
7. Coverage (Ctrl+Shift+P → Coverage): CSS não utilizado
```

## Tailwind Patterns

```html
<!-- Responsivo -->
<div class="p-4 md:p-8 lg:p-12">
<div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">

<!-- Dark mode -->
<div class="bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100">

<!-- Hover/Focus states -->
<button class="bg-blue-500 hover:bg-blue-600 focus:ring-2 focus:ring-blue-300
  active:bg-blue-700 transition-colors">

<!-- Group hover (parent hover afeta children) -->
<div class="group">
  <p class="group-hover:text-blue-500">Texto muda no hover do parent</p>
</div>

<!-- Container queries (Tailwind v3.4+) -->
<div class="@container">
  <div class="@lg:flex-row flex-col">
```

**Regras Tailwind:**
- Nunca misturar Tailwind + CSS custom pro mesmo elemento (confuso)
- Classes longas? Extrair componente, não `@apply` (derrota o propósito)
- `@apply` só em globals inevitáveis (typography de markdown, por ex)

## Anti-patterns

| Anti-pattern | Problema | Fix |
|-------------|----------|-----|
| CSS global sem escopo | Vaza pra outros componentes | CSS Modules, scoped classes, Tailwind |
| `!important` | Impossível sobrescrever depois | Aumentar especificidade com classe extra |
| z-index: 99999 | z-index war | Definir escala: `--z-dropdown: 100; --z-modal: 200; --z-toast: 300` |
| Magic numbers (`margin: 37px`) | Sem significado, quebra fácil | Variáveis CSS ou escala de spacing |
| Animar width/height | Recalc de layout (lento) | Usar transform: scale() |
| `position: absolute` sem container relative | Posiciona relativo ao viewport | Sempre ter parent com `position: relative` |
| Media queries com px fixo do dispositivo | Quebra em tamanhos intermediários | Breakpoints baseados em conteúdo |
| `float` pra layout | 2005 chamou | Flexbox ou Grid |
| `display: none` pra acessibilidade | Esconde de screen readers também | `visually-hidden` class (clip-path) |
| Seletores muito específicos | Difícil manutenção | Classes BEM ou utility classes |

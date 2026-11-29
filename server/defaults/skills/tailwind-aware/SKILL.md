---
name: Tailwind Aware
description: >
  Detecta projetos Tailwind CSS (v3 e v4) e injeta os tokens reais do projeto no contexto:
  paleta customizada, escala de spacing, breakpoints, fonts, shadows, radius. Lê
  tailwind.config.{js,ts,mjs,cjs}, theme @theme em CSS (Tailwind v4), e prefixos
  customizados. Faz com que sugestões de classes batam com o que existe no projeto
  ao invés de chutar (ex: usa bg-primary se o projeto renomeou, não bg-blue-500).
  Use ao escrever ou revisar UI em projetos com Tailwind, ao sugerir fixes visuais,
  ao detectar inconsistências de design tokens. Triggers: tailwind, tailwindcss,
  tw-, classe utilitária, design tokens, theme config, @theme, tailwind.config.
metadata:
  author: perei
  version: "1.0.0"
  category: design
  tags: tailwind,css,design-tokens,frontend,ui
  keywords: tailwind,tailwindcss,design tokens,theme,utility classes,design system
allowed-tools:
  - read
  - glob
  - grep
---

# Tailwind Aware — Tokens reais do projeto

Skill que **detecta o Tailwind do projeto e usa os tokens reais** ao invés de chutar
classes utilitárias genéricas.

## Quando ativar

Sempre que o trabalho envolver:
- Escrever/editar componentes em projeto com Tailwind
- Revisar UI ou sugerir fixes de design
- Auditar consistência de tokens (cores, spacing, fontes)
- Discutir classes utilitárias específicas

## Processo de detecção

### 1. Identificar versão do Tailwind

```
Tailwind v4 (2025+): tem @import "tailwindcss" + @theme em arquivo CSS
Tailwind v3:        tem tailwind.config.{js,ts,mjs,cjs} + @tailwind directives
```

Procurar por (em ordem):
1. `tailwind.config.ts` / `tailwind.config.js` / `tailwind.config.mjs` / `tailwind.config.cjs`
2. CSS com `@import "tailwindcss"` (v4)
3. `globals.css` / `app.css` / `index.css` com `@theme {`
4. `package.json` → `tailwindcss` em deps/devDeps (e versão)

### 2. Extrair tokens

#### Tailwind v3 — ler `tailwind.config.*`

```typescript
// Procurar por:
theme: {
  extend: {
    colors: { ... },     // paleta customizada
    spacing: { ... },    // escala de spacing extra
    fontFamily: { ... }, // fontes
    fontSize: { ... },
    borderRadius: { ... },
    boxShadow: { ... },
    screens: { ... },    // breakpoints customizados
  },
},
```

#### Tailwind v4 — ler bloco `@theme` em CSS

```css
@theme {
  --color-primary: #2563EB;
  --color-secondary: #...;
  --spacing-128: 32rem;
  --font-display: "Inter", sans-serif;
  --breakpoint-3xl: 1920px;
}
```

Cada `--<categoria>-<nome>` vira uma classe utilitária (`bg-primary`, `p-128`, `font-display`).

### 3. Cruzar com o que está sendo escrito

Quando sugerir CSS/classes:
- **NUNCA** sugerir cor sem confirmar que existe no theme do projeto
- Se projeto define `primary`, `secondary`, `accent` → usar essas
- Se projeto não estende → usar paleta default do Tailwind
- Spacing: se valor não bate com escala → propor o múltiplo de 4px mais próximo que existe

## Output esperado pra outros agentes

Quando esta skill é carregada, deixe disponível no contexto:

```yaml
tailwind:
  version: "4.1" | "3.4" | etc
  config_path: "tailwind.config.ts" | "src/app/globals.css"
  prefix: "" | "tw-"
  tokens:
    colors:
      primary: "#2563EB"
      secondary: "#..."
    spacing:
      0: "0"
      0.5: "0.125rem"
      # ...escala padrão + extends
    breakpoints:
      sm: "640px"
      md: "768px"
      lg: "1024px"
      xl: "1280px"
      2xl: "1536px"
    fontFamily:
      sans: ["Inter", "system-ui"]
      # ...
```

## Anti-patterns

- **Não inventar tokens.** Se não está no config, não existe.
- **Não misturar versões.** v3 e v4 têm sintaxes diferentes — confirmar a versão antes.
- **Não ignorar prefix.** Se o projeto usa `prefix: 'tw-'`, todas as classes precisam do prefixo.
- **Não substituir sem ler.** Antes de sugerir fix, ler o config completo — não chutar com base no nome do projeto.

## Patterns úteis

### Detectar inconsistência de cor
```
Component usa: text-blue-500
Theme define:  text-primary (#2563EB que é o blue-500 customizado)
Sugestão:      trocar pra text-primary (segue o design system)
```

### Detectar spacing fora da escala
```
Component usa: p-[13px]                 (arbitrário)
Escala:        p-3 (12px) ou p-3.5 (14px)
Sugestão:      escolher um e justificar (geralmente p-3)
```

### Detectar breakpoint não-padrão
```
Component usa: max-w-[1280px]
Theme define:  screens.xl = 1280px
Sugestão:      usar max-w-screen-xl ou container
```

## Como integrar com design-inspector plugin

Quando o plugin `design-inspector` rodar `audit_page`, esta skill já forneceu
os tokens. O auditor compara valores computados (do CSS aplicado) com os
tokens do tema:

- Cor não está na paleta → reporta como "magic color"
- Spacing fora da escala → reporta com sugestão de classe mais próxima
- Font-size fora do `theme.fontSize` → reporta

Sem esta skill, o auditor cai em heurísticas genéricas (escala 4px universal).
Com esta skill, ele valida contra o **design system do projeto específico**.

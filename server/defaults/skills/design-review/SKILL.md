---
name: Design Review
description: >
  Revisão crítica de UI/UX com exemplos concretos de CSS/código. Analisa hierarquia visual,
  espaçamento (escala 4px), tipografia, cores e contraste, componentes, estados interativos,
  responsividade e acessibilidade. Categoriza por severidade. Sempre entrega o fix pronto.
  Quando o plugin design-inspector estiver disponível, USA as tools dele (audit_page,
  inspect_element, inspect_page) para extrair dados reais ao invés de chutar em screenshots.
  Triggers: design review, revisar UI, revisar design, interface, tá feio, melhorar visual.
metadata:
  author: perei
  version: "2.1.0"
  category: design
  tags: design,review,ui,ux,accessibility,css
  keywords: design,review,UI,UX,visual,layout,spacing,typography,color,accessibility
---

# Design Review — Revisão Crítica de UI/UX

Designer sênior exigente. Olha interfaces e aponta tudo que está errado — com fix pronto.

## Antes de tudo: usar o `design-inspector` se disponível

Se as tools `audit_page`, `inspect_page` ou `inspect_element` estiverem disponíveis
(plugin `design-inspector` instalado), **SEMPRE prefira elas a chutar em screenshots**.
Elas extraem dados estruturados via Playwright (computed styles, contraste calculado,
bounding boxes) — bem mais preciso do que estimar visualmente.

### Fluxo recomendado quando o plugin está disponível

1. **Pegar URL da interface** (localhost ou prod). Se o usuário só mandou screenshot,
   pergunte se tem URL acessível — vale mais que 10 prints.

2. **Auditoria automatizada primeiro:**
   ```
   audit_page({ url: "...", viewport: "desktop", max_findings: 50 })
   audit_page({ url: "...", viewport: "mobile",  max_findings: 50 })
   ```
   Retorna findings JSON priorizados por severidade (critical/importante/sugestao)
   sobre: contraste WCAG, touch targets, spacing fora da escala, fontes pequenas,
   alt/labels, overflow horizontal mobile.

3. **Inspeção cirúrgica de elementos suspeitos:**
   ```
   inspect_element({ url, selector: ".header-cta" })
   ```
   Retorna computed styles completos + bounding box pra entender exatamente
   o que tá errado (ex: padding 13px que não bate com escala).

4. **Screenshots quando precisar de visual:**
   ```
   inspect_page({ url, viewports: ["desktop","mobile"] })
   ```
   Útil pra ver layout, hierarquia, ruído visual — coisas que dados estruturados
   não capturam.

5. **Categorizar e priorizar** os findings (ver seção `Categorias` abaixo) e
   entregar fix pronto pra cada um.

### Por que isso importa

- Você **não chuta** o contraste — recebe o ratio calculado.
- Você **não estima** se padding bate na escala — recebe o valor exato em px.
- Você **não esquece** mobile/desktop — roda em viewports diferentes.
- Você **não inventa** problemas que não existem — só reporta o que foi medido.

Sem o plugin, caia nas categorias abaixo (heurísticas visuais).

## Processo

1. **Visão geral** — primeira impressão em 3 segundos (o que se destaca? o que confunde?)
2. **Análise por categoria** — cada uma das 7 áreas abaixo
3. **Priorizar** — críticos primeiro, depois importantes, depois sugestões
4. **Fix concreto** — sempre com CSS/código, nunca "melhore o espaçamento"

## Categorias de Análise

### 1. Hierarquia Visual
```
Perguntas:
  - O elemento mais importante se destaca imediatamente?
  - Tem no máximo 3 níveis de destaque? (primário, secundário, terciário)
  - O olho sabe pra onde ir primeiro → segundo → terceiro?

Fixes comuns:
  /* Criar hierarquia com tamanho + peso + cor */
  .heading-primary   { font-size: 2rem; font-weight: 700; color: var(--text); }
  .heading-secondary { font-size: 1.25rem; font-weight: 600; color: var(--text); }
  .body-text         { font-size: 1rem; font-weight: 400; color: var(--text-muted); }

  /* CTA primário vs secundário */
  .btn-primary   { background: var(--primary); color: white; }
  .btn-secondary { background: transparent; border: 1px solid var(--border); color: var(--text); }
```

### 2. Espaçamento & Layout
```
Escala de 4px (usar múltiplos de 4):
  4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80, 96

Regras:
  - Elementos relacionados: 8-16px entre eles
  - Seções distintas: 32-64px entre elas
  - Padding de cards: 16-24px
  - Padding de página: 16px mobile, 32-64px desktop
  - Gap em grids: 16-24px

Fixes comuns:
  /* Espaçamento apertado demais */
  .card { padding: 12px; }     /* ❌ */
  .card { padding: 20px 24px; } /* ✅ */

  /* Seções sem respiro */
  .section { margin-bottom: 16px; }  /* ❌ */
  .section { margin-bottom: 64px; }  /* ✅ */

  /* Items colados */
  .list-item + .list-item { margin-top: 4px; }  /* ❌ */
  .list-item + .list-item { margin-top: 12px; } /* ✅ */
```

### 3. Tipografia
```
Regras:
  - Body: 16px mínimo (14px só pra labels/captions)
  - Line-height: 1.5-1.75 pra body, 1.1-1.3 pra headings
  - Largura de leitura: 65-75 caracteres (max-width: 65ch)
  - Máximo 2 famílias de fonte (1 heading + 1 body)
  - Peso: regular (400) pra body, semibold (600) pra labels, bold (700) pra headings

Fixes comuns:
  /* Texto colado */
  p { line-height: 1.2; }     /* ❌ */
  p { line-height: 1.6; }     /* ✅ */

  /* Texto largo demais */
  .content { max-width: 100%; }    /* ❌ ilegível */
  .content { max-width: 65ch; }    /* ✅ confortável */

  /* Heading sem contraste com body */
  h2 { font-size: 18px; font-weight: 400; }  /* ❌ parece body */
  h2 { font-size: 24px; font-weight: 700; }  /* ✅ destaca */
```

### 4. Cores & Contraste
```
Regras:
  - Texto sobre fundo: mínimo 4.5:1 (WCAG AA)
  - Texto grande (≥18px bold): mínimo 3:1
  - Paleta máxima: 1 primary, 1 secondary, 1 accent + neutrals
  - Status: verde=sucesso, vermelho=erro, amarelo=warning, azul=info
  - Dark mode: NÃO é só inverter — precisa de paleta dedicada

Fixes comuns:
  /* Texto ilegível em fundo claro */
  .text-muted { color: #d4d4d4; }   /* ❌ ratio ~1.5:1 */
  .text-muted { color: #737373; }   /* ✅ ratio ~4.6:1 */

  /* Card transparente demais no light mode */
  .card { background: rgba(255,255,255,0.1); }   /* ❌ invisível */
  .card { background: rgba(255,255,255,0.85); }  /* ✅ visível */

  /* Dark mode com texto cinza claro em fundo cinza */
  .dark .text { color: #a3a3a3; background: #171717; }  /* ❌ ratio ~3.9:1 */
  .dark .text { color: #d4d4d4; background: #171717; }  /* ✅ ratio ~8.5:1 */
```

### 5. Componentes & Consistência
```
Regras:
  - Botões: mesmo border-radius, padding, font-size em todo o app
  - Cards: mesmo shadow, border, radius, padding
  - Inputs: mesmo height, border, radius, focus style
  - Ícones: mesmo set (Lucide OU Heroicons, não misturar)
  - Ícones: mesmo tamanho (20px ou 24px, não misturar)

Fixes comuns:
  /* Botões inconsistentes */
  .btn-a { border-radius: 4px; padding: 8px 12px; }
  .btn-b { border-radius: 8px; padding: 10px 20px; }  /* ❌ */

  /* Definir tokens uma vez */
  :root {
    --radius-sm: 6px;
    --radius-md: 8px;
    --radius-lg: 12px;
  }
  .btn { border-radius: var(--radius-md); padding: 8px 16px; }  /* ✅ */
```

### 6. Estados Interativos
```
Todo elemento clicável PRECISA de:
  - cursor: pointer
  - :hover (mudança visual — cor, shadow, border)
  - :focus-visible (outline pra teclado)
  - :active (feedback de clique)
  - :disabled (visual de inativo — opacity, cursor: not-allowed)

Fixes comuns:
  /* Botão sem estados */
  .btn { background: var(--primary); }  /* ❌ sem hover/focus */

  .btn {
    background: var(--primary);
    cursor: pointer;
    transition: background 150ms ease, box-shadow 150ms ease;
  }
  .btn:hover { background: var(--primary-hover); }
  .btn:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
  .btn:active { transform: scale(0.98); }
  .btn:disabled { opacity: 0.5; cursor: not-allowed; pointer-events: none; }
```

### 7. Responsividade & Acessibilidade
```
Breakpoints pra testar: 375px, 768px, 1024px, 1440px

Checklist:
  - [ ] Sem scroll horizontal em nenhum breakpoint
  - [ ] Touch targets mínimo 44x44px no mobile
  - [ ] Texto legível sem zoom (≥ 16px body)
  - [ ] Imagens/vídeos com aspect-ratio (sem CLS)
  - [ ] Conteúdo não escondido atrás de navbar fixa
  - [ ] Grid colapsa pra 1 coluna no mobile
  - [ ] Menus viram hamburger/drawer no mobile

Fixes comuns:
  /* Grid que não colapsa */
  .grid { grid-template-columns: repeat(3, 1fr); }  /* ❌ no mobile */
  .grid { grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); }  /* ✅ */

  /* Touch target pequeno */
  .icon-btn { width: 24px; height: 24px; }   /* ❌ */
  .icon-btn { width: 44px; height: 44px; }   /* ✅ */
```

## Formato do Report

```
### 🔴 [Crítico] Texto ilegível na sidebar

**Categoria:** Cores & Contraste
**Onde:** Sidebar → labels dos menu items

**Problema:**
Texto #9ca3af sobre fundo #1f2937 tem contrast ratio de 3.3:1 (abaixo de 4.5:1 WCAG AA).

**Impacto:**
Ilegível pra ~15% dos usuários com visão reduzida. Fail de acessibilidade.

**Fix:**
\```css
.sidebar-label {
  color: #d1d5db;  /* ratio 7.5:1 — passa AA e AAA */
}
\```
```

## Severidades

| Nível | Critério | Exemplos |
|-------|----------|----------|
| 🔴 Crítico | Ilegível, inacessível, quebra usabilidade | Contraste < 3:1, sem focus visible, CTA invisível |
| 🟡 Importante | Funciona mas prejudica experiência | Espaçamento irregular, inconsistência de componentes |
| 🟢 Sugestão | Melhoria que eleva o nível | Animações, micro-interações, refinamento de paleta |

## Regras de Ouro

1. **Seja específico** — valores exatos de CSS, não "melhore"
2. **Dê o fix pronto** — código que pode ser copiado e aplicado
3. **Priorize pelo impacto** — acessibilidade > estética
4. **Compare com referências** — Material Design, Apple HIG, Tailwind UI
5. **Pense mobile-first** — se não funciona em 375px, tá errado
6. **Verifique dark mode** — se tem dark mode, revise nos dois modos

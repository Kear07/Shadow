---
name: Discovery in a Box
description: Transforma ideias brutas de produto em soluções validadas e prontas para execução. Auto-detecta complexidade e adapta o workflow (Express/Standard/Full).
metadata:
  author: ghost
  category: product
  version: "1.0.0"
---

# Discovery in a Box (DIB)

Transform unstructured product ideas into validated, execution-ready solutions.

Auto-detects complexity → adapts workflow (Express/Standard/Full).

## When to Use

When the user provides a raw product/business idea that needs structure:
- Business thesis / validation
- Market research
- PRD (Product Requirements Document)
- Execution planning

Trigger: user says "/dib" or asks to structure a product idea.

## Quick Reference

| I need... | Mode | Time | Validation |
|-----------|------|------|------------|
| Prototype by tomorrow | Express | 30min | Minimal |
| MVP with some validation | Standard | 1-2h | Moderate |
| Enterprise product | Full | 2-4h | Deep |

## Auto-Detection (First Step)

Analyze the user's idea and classify:

| Signal | Express | Standard | Full |
|--------|---------|----------|------|
| Market | Known (to-do, CRM) | Emerging (fintech) | Unknown (new tech) |
| Scope | 1-2 features | 3-5 features | Platform/ecosystem |
| Users | Single persona | 2-3 personas | Multiple segments |
| Tech | Standard stack | Custom integrations | Novel architecture |
| Validation | Not needed | Moderate | Critical (high risk) |

Decision tree:
- Market well-known + scope < 3 features → **EXPRESS**
- Some validation needed but not critical → **STANDARD**  
- High risk / complex / regulated → **FULL**

Show detection result concisely, let user confirm or override.

## Mode Override

User can force: `/dib express`, `/dib standard`, `/dib full`

---

## EXPRESS Mode (30 min)

**Flow:** Idea → Light Thesis → Build

### Phase 1: Light Thesis (5 min)
Use template: `references/thesis-light.md`

Output: Problem, Solution, Users, MVP scope (3 features max), 1 success metric.
No research phase. Approve → start building.

---

## STANDARD Mode (1-2h)

**Flow:** Idea → Medium Thesis → Targeted Research → Medium PRD → Journey & Experience → HTML Presentation

### Phase 1: Medium Thesis (15 min)
Use template: `references/thesis-medium.md`

Output: Quick Facts, Value Prop (3 bullets), Key Questions for Research.

### Phase 2: Targeted Research (30-45 min)
Focus on key questions only (not exhaustive).

**Research tools (fallback chain):**
1. `webfetch` — search Google, parse top results
2. Ask user to provide research or paste data
3. Skip research (flag assumptions as risks)

Output: Market size, competitors table, user evidence, GO/NO-GO recommendation.

### Phase 3: Medium PRD (30 min)
Use template: `references/prd-medium.md`
3 batches, essential metrics only.

### Phase 4: Journey & Experience
Write persona journeys (narrative walkthroughs) + magic moments. See "Product Journey & Experience Description" section.

### Phase 5: HTML Presentation
Generate the executive pitch deck. See "HTML Presentation (Final Deliverable)" section.
Save to `~/Downloads/{product-slug}.html` and open in browser.

---

## FULL Mode (2-4h)

**Flow:** Idea → Full Thesis → Deep Research → Full PRD → Execution Plan → Journey & Experience → HTML Presentation

### Phase 1: Full Thesis
Use template: `references/business-thesis-template.md` (6 sections)

### Phase 2: Deep Research (1h+)
Comprehensive market analysis using webfetch + user input.
See `scripts/research_helper.md` for research methodology.

### Phase 3: Full PRD
Use template: `references/prd-template.md` (13 sections)

### Phase 4: Execution Plan
Timeline, milestones, team allocation, risk mitigation.

### Phase 5: Journey & Experience
Write full persona journeys (narrative walkthroughs) + magic moments + tone/visual direction. See "Product Journey & Experience Description" section.

### Phase 6: HTML Presentation
Generate the executive pitch deck. See "HTML Presentation (Final Deliverable)" section.
Save to `~/Downloads/{product-slug}.html` and open in browser.

---

## Output Formatting Rules

1. **Lead with TL;DR** (3-5 bullets max)
2. **Details on request** (don't dump everything)
3. **Visual hierarchy** (emojis, tables, headers)
4. **Scannable** (bullets > paragraphs)
5. **Action-oriented** (always end with clear next step + approval question)

## Checkpoints

| Mode | Checkpoints |
|------|-------------|
| Express | 1 (before build) |
| Standard | 3 (thesis, research, PRD) → then auto-generate journey + HTML |
| Full | 4 (thesis, research, PRD, execution plan) → then auto-generate journey + HTML |

## Templates

| Mode | Thesis | PRD |
|------|--------|-----|
| Express | `references/thesis-light.md` | None (TODO list) |
| Standard | `references/thesis-medium.md` | `references/prd-medium.md` |
| Full | `references/business-thesis-template.md` | `references/prd-template.md` |

---

## Product Journey & Experience Description

**Required for Standard and Full modes.** After the PRD, write a detailed product experience section covering:

### Persona Journeys
For each persona, write a **narrative walkthrough** (not bullet points — tell the story):
- **Discovery** — How they find/enter the feature. What they see first.
- **Core action** — Step-by-step what they do, in human language. "Bia toca em X. Vê Y. Confirma com Z."
- **Engagement loop** — What brings them back. Notifications, social triggers, real-time moments.
- **Delight moments** — Where the experience exceeds expectations. Animations, humor, rewards.
- **Share/viral moment** — What they share and where (Stories, WhatsApp, etc).

### Magic Moments
Identify 4-6 **emotionally charged moments** in the product experience. For each:
- **Trigger** — What event causes it (e.g., "a goal is scored live")
- **Experience** — What the user sees/feels (e.g., "ranking recalculates in real-time, confetti animation, push notification")
- **Emotional payoff** — Why it matters (competition, social bonding, bragging rights)

### Tone & Visual Direction
Describe the **personality** of the product:
- Language/copy style (formal vs casual, examples of real copy)
- Color palette and why
- Animation philosophy (when to animate, what kind)
- How the brand/product should **feel** (not just look)

### Virality Mechanics
List built-in growth loops:
- What triggers sharing
- What the shared artifact looks like (share cards, links, previews)
- How non-users get onboarded through the loop

---

## HTML Presentation (Final Deliverable)

**Always generate at the end of Standard and Full modes.** Save as a single `.html` file in `~/Downloads/`.

The presentation is the **executive pitch deck** — it should be beautiful enough to present to leadership without any other tool.

### Design System

**Typography:** Inter (Google Fonts), weights 300-900. Clamp font sizes for responsiveness.

**Color palette (adapt to product theme, but follow the structure):**
```css
--bg-dark: #0A0E1A;              /* deep dark background */
--bg-card: rgba(255,255,255,0.06); /* glassmorphic cards */
--text: #F0F0F5;                  /* primary text */
--text-muted: #8B8FA3;            /* secondary text */
--primary: #21C25E;               /* brand/accent color — ADAPT per product */
--secondary: #F5A623;             /* secondary accent — ADAPT per product */
--gradient-hero: linear-gradient(135deg, #0A0E1A 0%, #0D1B2A 40%, #1B2838 100%);
```

**Card style:**
- `background: var(--bg-card)` with `border: 1px solid rgba(255,255,255,0.06)`
- `border-radius: 16-20px`
- Hover: `translateY(-4px)` + lighter border + box-shadow
- No heavy gradients on cards — subtle, glassmorphic

**Layout:**
- Each slide = `<section>` with `min-height: 100vh`, padded, flex-centered
- `.container` max-width 1200px
- Grids: `auto-fit, minmax(280px, 1fr)` for responsive cards

### Structure (8-12 slides)

1. **Hero** — Big bold title, subtitle, 3-4 key stats. Radial gradient glows as `::before`/`::after` pseudo-elements with pulse animation.
2. **Problem** — Section label + title + description + grid of pain-point cards (icon, title, description, big stat number).
3. **Solution** — Value proposition cards (3 columns, icon + title + description). Phone mockup if applicable (CSS-only, no images).
4. **Personas** — Cards with avatar (emoji in colored circle), name, age, archetype, quote (italic, left-bordered), needs list.
5. **Market** — Bar charts (CSS, no JS library), big numbers with gradient text, comparison tables.
6. **Competitors** — Comparison table with ✓/✗/~ symbols. Last row (our product) highlighted with accent background.
7. **Journey** — Horizontal step flow with numbered circles connected by gradient line. Scoring/rules table if applicable.
8. **Experience** — Magic moments as cards. One full-width "highlight" card with 2-column grid for visual/viral info.
9. **Monetization** — Flow diagram (emoji nodes connected by arrows). Revenue cards with tags (Primary/Secondary/Tertiary).
10. **Risks** — 2x2 grid of risk cards with icon, title, description, mitigation in accent color.
11. **Closing/CTA** — Big title, subtitle, CTA button with gradient + box-shadow, key stats row.

### Navigation
- Fixed top nav with brand name + dots (one per section)
- Dots update on scroll via IntersectionObserver (threshold 0.4)
- Click dot → smooth scroll to section
- Keyboard: ArrowDown/Space = next, ArrowUp = previous

### Animations
- `.fade-up` class: starts `opacity:0; translateY(30px)`, becomes `.visible` on intersection
- Stagger children: `.stagger-1` through `.stagger-4` with 0.1s increment delays
- Hero glow: `@keyframes pulse-glow` on pseudo-elements (scale + opacity oscillation)
- Card hover: translateY + border-color + box-shadow transition (0.3s)

### Responsive
At `max-width: 900px`: single-column grids, smaller padding, timeline goes vertical.

### Technical Rules
- **Single file** — inline CSS + inline JS, no external deps except Google Fonts
- **No images** — use emojis, CSS shapes, gradients
- **No JS frameworks** — vanilla IntersectionObserver + event listeners
- **< 60KB** target file size
- Smooth scroll: `html { scroll-behavior: smooth }`
- Font smoothing: `-webkit-font-smoothing: antialiased`

### Tone of the Presentation
- Section labels: short, uppercase, with a left bar (`::before` pseudo-element)
- Titles: bold, punchy, opinionated (not "Market Analysis" but "A oportunidade é gigante")
- Descriptions: 1-2 lines max, muted color
- Data: big numbers with gradient text, always with context
- Language: match the product's language (PT-BR for Brazilian products)

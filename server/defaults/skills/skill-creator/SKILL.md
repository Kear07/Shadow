---
name: Skill Creator
description: >
  Cria, atualiza e revisa skills do Shadow. Inclui estrutura de SKILL.md
  (frontmatter, body, references), regras de escrita da description para ativação
  via lazy loading, padrões de progressive disclosure e anti-patterns.
  Use quando o usuário quiser criar uma skill, revisar qualidade de skill existente,
  ou entender como funciona o sistema de skills do Shadow.
activation: auto
metadata:
  author: Shadow
  version: "3.1.0"
  category: shadow
  tags: skills,creation,workflow,best-practices,authoring
---

# Skill Creator

Skills are modular packages that extend the agent with specialized knowledge, workflows, and tools.

## How Lazy Loading Works

The model sees a **lightweight catalog** in the system prompt — one line per skill:

```
- Skill Name (`slug`) — description text here
```

The `description` field is the **only content the model reads** to decide activation. If it's vague, the skill is invisible.

When activated, the model calls `load_skill` with the slug. The full SKILL.md body is returned as a tool result. References inside are loaded on demand via `read`.

Three levels: **catalog** (description only) → **body** (on `load_skill`) → **references** (on `read`).

## Skill Structure

```
skill-name/
├── SKILL.md              # Required — frontmatter + instructions
├── scripts/              # Optional — executable code (Python/Bash/etc.)
├── references/           # Optional — docs loaded on demand
└── assets/               # Optional — files used in output (templates, images)
```

Naming: lowercase, hyphens only, verb-led when possible (e.g. `request-code-review`).

## Creation Workflow

### 0. Check if it already exists

Skills are published at [github.com/Kear07/shadow-skills](https://github.com/Kear07/shadow-skills). Before creating a new one, check if there's already a skill that covers your use case. If one exists but needs adjustments, prefer contributing to it — make small changes, talk to the author, and open a PR.

### 1. Identify the gap

Ask: "What would the user say?" and "What does the agent not already know?"

If the answer to the second question is "not much" — you probably don't need a skill.

If the skill looks more like a **persona with its own workflow, tone, or decision-making style** — recommend creating an Agent instead. Skills inject knowledge; agents have identity and autonomy. Don't insist if the user still wants a skill.

### 2. Plan contents

| Resource | When to create |
|----------|---------------|
| **Scripts** | Deterministic operations the model rewrites badly or inconsistently |
| **References** | Domain knowledge the model should consult, not memorize |
| **Assets** | Files used in output (templates, boilerplate, images) |

### 3. Create the folder

```bash
mkdir -p skills/<skill-name>
```

Add `scripts/`, `references/`, `assets/` only if needed.

### 4. Write SKILL.md

Start with the description (most critical part), then the body. See rules below.

### 5. Validate and PR

Run validation before submitting. The script is bundled in this skill at `scripts/validate.sh`:

```bash
./scripts/validate.sh <skill-dir>
```

**Quality gate — verify before declaring the skill ready:**

- [ ] `description` is written for the LLM, not for humans — would the model know when to activate?
- [ ] Every word in the description adds information the skill name doesn't already convey
- [ ] `metadata` contains `author`, `version`, `category` (required) and `tags` (recommended) — not at top level
- [ ] Body doesn't repeat what the description already says
- [ ] Body only teaches what the model doesn't already know (except Shadow conventions)
- [ ] If the skill has `references/`, each one is linked from the body with a clear "when to read" hint
- [ ] `validate.sh` passes with 0 errors

## Publishing

Skills are shared via [github.com/Kear07/shadow-skills](https://github.com/Kear07/shadow-skills). To publish:

1. Open a PR to the repo
2. Get at least one approval and pass all checks
3. Once merged, the skill becomes available in the catalog for all Shadow users

If you prefer to keep the skill private, install it locally — it works the same way but won't appear in the shared catalog.

## Frontmatter Rules

```yaml
---
name: "Human-Readable Name"
description: >
  What it does + when to use it. Written for the LLM, not humans.
  This is the ONLY thing the model sees to decide activation.
activation: auto
metadata:
  author: Shadow
  version: "1.0.0"
  category: development
  tags: comma,separated,tags
allowed-tools:
  - "bash"
---
```

### Top-level fields

| Field | Required | Purpose |
|-------|----------|---------|
| `name` | Yes | Human-readable name shown in catalog |
| `description` | Yes | **Activation trigger.** The single line the LLM reads to decide whether to load this skill. |
| `activation` | No | Always `auto` in the current version. The field exists to support future activation modes. |
| `allowed-tools` | No | Tool whitelist — declares which tools the skill expects to use (e.g. `bash`, `read`). Omit to allow all tools. Useful as documentation of skill dependencies. |

### Metadata fields

Everything else goes inside `metadata`:

| Field | Purpose |
|-------|---------|
| `author` | Creator (person or team slug) |
| `version` | Semantic version |
| `category` | Groups skills in the SkillSelector UI. Use one of the standard values below. `shadow` is reserved for native Shadow skills. |
| `tags` | Comma-separated. Used for filtering and search, not shown to the model. |

#### Standard categories

| Value | Label (UI) | Use for |
|-------|-----------|---------|
| `development` | Desenvolvimento | Code, frameworks, architecture, tooling |
| `data` | Dados | Queries, pipelines, analytics, Databricks |
| `security` | Segurança | AppSec, vulnerabilities, threat modeling |
| `devops` | DevOps | CI/CD, infra, monitoring, observability |
| `testing` | Testes | Unit tests, integration tests, TDD |
| `qa` | QA | E2E testing, test management, evidence collection |
| `design` | Design | UI/UX, design systems, accessibility |
| `product` | Produto | Discovery, roadmap, metrics, product management |
| `productivity` | Produtividade | Workflows, reports, automation, boards |
| `support` | Suporte | Playbooks, troubleshooting, incident support |
| `documentation` | Documentação | Technical writing, docs generation |
| `shadow` | Shadow | Reserved — native Shadow skills (skill-creator, plugin-creator) |

New categories can be added, but prefer reusing existing ones for consistency in the UI.

### Writing the description — THE MOST CRITICAL PART

The description is collapsed into a **single line** in the catalog (all whitespace normalized). Line breaks in the YAML are for readability — the final output is one continuous line.

**Use folded scalar (`>`)** for readability in the YAML source.

**Aim for 40–80 words.** This is a guideline, not a hard limit. The real criterion: does every word add information the model wouldn't have from the skill name alone? Under 40 risks being too vague. Over 80 starts polluting the catalog.

**Structure:**

1. **What it does** — 1-2 sentences, verbs first
2. **When to use it** — specific scenarios
3. **Delegation** — what's handled by other skills (if applicable)
4. **Activation vocabulary** — words/phrases the user would say that aren't obvious from the name

#### Good vs. Bad

```yaml
# GOOD — security domain, specific, action verbs
description: >
  Análise de segurança com mentalidade ofensiva. Identifica vulnerabilidades
  OWASP Top 10, classifica por risco e sugere mitigações. Use para code review
  de segurança, threat modeling e análise de dependências.

# GOOD — data domain, clear scenarios and delegation
description: >
  Consulta e análise de dados no Databricks. Conecta via OAuth, seleciona
  warehouse, executa queries SQL com tagging e validações. Troubleshooting
  de PERMISSION_DENIED e armadilhas de schema. Visualização delegada para
  @skill:data-analytics.

# BAD — vague, model can't distinguish from general knowledge
description: "Helps with security stuff"

# BAD — too long, enumerates everything
description: >
  Executa testes de API REST automatizados com coleta de evidências completas
  incluindo PDFs com request/response payload e assertions inteligentes.
  Cobre smoke testing, happy path testing, cenários negativos, contrato HTTP,
  resiliência, segurança OWASP Top 10, performance ISO 25010 e contract testing
  usando Joi e JSON Schema. Gera PDFs por cenário incluindo payload completo...
```

## Body Rules

### Token discipline

The context window is shared with the conversation, tools, memories, and other skills. Every paragraph competes for space.

Default assumption: **the agent is already competent.** Only teach what it doesn't know. Exception: Shadow-specific conventions (frontmatter structure, field placement, lazy loading behavior) must always be explicit — the model has no prior knowledge of proprietary platform rules.

Test each section: "If I delete this, does the agent produce worse output?" If no — delete it. If the section documents a Shadow convention — keep it regardless.

### Degrees of freedom

| Freedom | When | Example |
|---------|------|---------|
| High (text) | Multiple valid approaches | "Review for common issues" |
| Medium (pseudocode) | Preferred pattern exists | "Run `scripts/check.py <file>`" |
| Low (exact script) | Fragile/error-prone operations | "Run `scripts/deploy.sh` exactly as shown" |

### Progressive disclosure

- Keep body **under 500 lines**
- Move reference material to `references/` — linked from SKILL.md with a clear description of **when** to read it
- No duplicated info between SKILL.md and references — pick one location

For skills that need `references/` or `scripts/`, consult [references/patterns.md](references/patterns.md) for folder organization patterns. Skip for simple single-file skills.

### Language

Descriptions should be in Portuguese — that's what Shadow users type, and the model matches against it. Body can be in English or Portuguese, but be consistent within a single skill. Most Shadow skills use Portuguese descriptions and English body instructions.

## What NOT to Include

| Don't | Why |
|-------|-----|
| README.md, CHANGELOG.md alongside SKILL.md | SKILL.md is the only doc the system reads |
| Info the agent already knows (git basics, Python syntax) | Wastes tokens, the model knows this |
| "When to use this skill" in the body | Belongs in the `description` field |
| `category`, `tags`, `version`, `author` at top level | These go inside `metadata` |
| Deeply nested references (references linking to other references) | One level deep from SKILL.md max |
| Description over 80 words | Aim for 40–80 — the real test is whether every word adds information the name doesn't |
| Obvious vocabulary that repeats what the description already says | The model reads the whole line — redundancy wastes tokens |

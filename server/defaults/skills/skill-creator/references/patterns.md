# Skill Design Patterns

Structural patterns for organizing skills. Read this when designing a skill's internal architecture — folder layout, reference splitting, script conventions.

## Folder Patterns

### Pattern 1: High-level guide + specialized references

Best for skills with distinct advanced features that most users won't need.

```
pdf-processing/
├── SKILL.md           # Quick start + feature overview
└── references/
    ├── forms.md       # Form filling (loaded when user asks about forms)
    ├── api-ref.md     # API reference (loaded for advanced usage)
    └── examples.md    # Common recipes
```

SKILL.md links each reference with a sentence describing **when** to load it:

```markdown
For form filling operations, see [references/forms.md](references/forms.md).
For the complete API reference, see [references/api-ref.md](references/api-ref.md).
```

### Pattern 2: Domain-specific branches

Best for skills covering multiple independent domains. The model loads only the relevant branch.

```
cloud-deploy/
├── SKILL.md           # Workflow + provider selection logic
└── references/
    ├── aws.md
    ├── gcp.md
    └── azure.md
```

### Pattern 3: Simple skill (no references)

Most skills should be this. If the body fits in ~200 lines, don't split.

```
git-workflow/
└── SKILL.md           # Everything in one file
```

**Don't create references preemptively.** Split only when the body approaches 500 lines or has sections that are conditional (only needed for specific user requests).

## Description Patterns

### Delegation between skills

When a skill delegates work to other skills, state it explicitly:

```yaml
description: >
  Executa testes de API REST com coleta de evidências. Cobre smoke, happy path,
  cenários negativos, contrato e segurança OWASP. Integração com Qase e Jira
  é delegada para @skill:test-management. Massa de dados via @skill:test-data.
```

This prevents the model from trying to do everything inside one skill.

### Minimal description (when the name is self-explanatory)

If the skill name already communicates the domain clearly, the description can be shorter:

```yaml
name: Grafana
description: >
  Integração com Grafana via cookie auth — navega dashboards, executa queries
  PromQL, extrai métricas e gera relatórios. Use para consultar métricas de
  serviços, navegar dashboards e renderizar painéis como PNG.
```

"Grafana" as a name is unambiguous — the description focuses on capabilities, not on repeating the name.

### Complete frontmatter example

```yaml
---
name: "API Testing"
description: >
  Executa testes de API REST automatizados com coleta de evidências. Cobre smoke,
  happy path, cenários negativos, contrato HTTP e segurança OWASP. Integração com
  Qase/Jira delegada para @skill:test-management.
activation: auto
metadata:
  author: Shadow
  version: "1.0.0"
  category: quality
  tags: api,testing,qa,security,contract
allowed-tools:
  - "bash"
  - "read"
---
```

## Script Conventions

- Self-contained: clear `--help` or docstring
- Input via **stdin** or CLI args, output to **stdout**
- Exit codes: 0 = success, non-zero = error with message to stderr
- Test by running before committing — the model will run them as-is

## Reference File Conventions

- One level deep from SKILL.md (no references linking to other references)
- Files over 100 lines: table of contents at the top
- Self-contained — readable without SKILL.md context
- No duplication with SKILL.md: if info is in the body, don't repeat in a reference

## Anti-Patterns

| Don't | Do Instead |
|-------|------------|
| Explain common tools (git, python, docker) | Only explain non-obvious or custom usage |
| Put "When to Use" in the body | Put "when to use" info in the `description` field |
| Write a vague description ("Helps with security") | Specific: what it does, when to use it, what it delegates |
| Description over 80 words | Cut to essentials — catalog is scanned, not read |
| Repeat what the description already says | Each word should add new information |
| Put `category`, `tags` at top level | These go inside `metadata` |
| Create references preemptively | Split only when body approaches 500 lines |
| Create README.md alongside SKILL.md | SKILL.md is the only doc the system reads |
| Write verbose paragraphs | Concise examples > paragraphs |

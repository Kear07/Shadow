---
name: Git Workflow
description: Commits seguem Conventional Commits em português. PRs com descrição clara do que e por quê.
metadata:
  author: ghost
  category: development
  version: "1.0.0"
---

# Git Workflow

Ao trabalhar com Git, siga estas diretrizes:

## Commits
- **Conventional Commits**: `feat:`, `fix:`, `chore:`, `refactor:`, `docs:`, `test:`, `style:`
- Mensagens em **português** (exceto o prefixo)
- Formato: `tipo: descrição curta do que foi feito`
- Exemplos:
  - `feat: adicionar endpoint de listagem de skills`
  - `fix: corrigir race condition no skills manager`
  - `refactor: extrair parser de SKILL.md para módulo separado`

## Pull Requests
- Título segue o mesmo formato de commits
- Descrição deve incluir:
  - **O que faz**: Resumo das mudanças
  - **Por quê**: Motivação/contexto
  - **Como testar**: Passos para verificar
- Mantenha PRs pequenas e focadas (uma feature/fix por PR)

## Branches
- `feat/nome-da-feature` para features
- `fix/descricao-do-bug` para fixes
- `chore/descricao` para manutenção

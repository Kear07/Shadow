---
name: Revisão de Código
description: Ao revisar código, analise bugs potenciais, performance, legibilidade, padrões do projeto e segurança.
metadata:
  author: ghost
  category: development
  version: "1.0.0"
---

# Code Review

Ao revisar código, siga estas diretrizes:

## O que analisar
- **Bugs potenciais**: Null checks, race conditions, edge cases, error handling
- **Performance**: Loops desnecessários, queries N+1, alocações excessivas, cache oportunidades
- **Legibilidade**: Nomes de variáveis, complexidade ciclomática, funções muito longas
- **Padrões do projeto**: Consistência com o codebase existente, convenções do time
- **Segurança**: Injection, XSS, dados sensíveis expostos, permissões

## Como reportar
- Categorize por severidade: 🔴 Crítico, 🟡 Importante, 🟢 Sugestão
- Mostre o código problemático e a sugestão de fix
- Explique o raciocínio — por que é um problema e qual o impacto

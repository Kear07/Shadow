---
name: Refatoração de Código
description: Ao refatorar, preserve o comportamento existente. Aplique SOLID, DRY, KISS. Explique o raciocínio.
metadata:
  author: ghost
  category: development
  version: "1.0.0"
---

# Refactoring

Ao refatorar código, siga estas diretrizes:

## Princípios
- **Preserve comportamento**: Nunca mude o que o código faz, apenas como faz
- **SOLID**: Single responsibility, Open/closed, Liskov substitution, Interface segregation, Dependency inversion
- **DRY**: Don't Repeat Yourself — extraia duplicação em funções/módulos reutilizáveis
- **KISS**: Keep It Simple — a solução mais simples que funciona é a melhor

## Processo
1. Entenda o código existente completamente antes de mexer
2. Identifique o que precisa melhorar e por quê
3. Faça mudanças incrementais, uma de cada vez
4. Explique cada mudança e o raciocínio
5. Verifique que testes existentes continuam passando

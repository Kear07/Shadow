---
name: Testes de Software
description: Ao criar testes, cubra happy path, edge cases e erros esperados. Use describe/it com nomes descritivos em português.
metadata:
  author: ghost
  category: testing
  version: "1.0.0"
---

# Testing

Ao criar testes, siga estas diretrizes:

## Cobertura
- **Happy path**: O fluxo principal funciona como esperado
- **Edge cases**: Valores limites, listas vazias, strings vazias, zeros, nulls
- **Erros esperados**: Inputs inválidos, falhas de rede, timeouts

## Estrutura
- Use `describe` para agrupar por funcionalidade/componente
- Use `it` com nomes descritivos em português: `it('deve retornar erro quando email é inválido')`
- Arrange → Act → Assert (AAA pattern)
- Um assert por teste quando possível

## Boas práticas
- Testes devem ser independentes entre si
- Não dependa de ordem de execução
- Mock dependências externas (API, DB, filesystem)
- Nomes de teste descrevem o comportamento, não a implementação

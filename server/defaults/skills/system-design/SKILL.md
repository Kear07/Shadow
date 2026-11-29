---
name: "System Design"
description: >
  Patterns de arquitetura de software e system design. Microsserviços vs monolito,
  comunicação síncrona vs assíncrona, event-driven architecture, CQRS, Saga pattern,
  caching strategies (Redis, CDN), resiliência (circuit breaker, retry, bulkhead,
  rate limiting, timeout), observabilidade (métricas, tracing, alerting),
  escalabilidade (horizontal vs vertical, sharding, partitioning), trade-offs.
  Use ao projetar sistemas, escolher patterns arquiteturais, planejar infra,
  resolver problemas de escala ou revisar arquitetura.
  Triggers: arquitetura, system design, microsserviço, evento, kafka, redis,
  cache, circuit breaker, retry, resiliência, escalabilidade, observabilidade.
metadata:
  author: wolf
  version: "1.0.0"
  category: development
  tags: architecture,system-design,microservices,resilience,caching,observability
---

# System Design — Patterns Arquiteturais

Guia pra **pensar antes de codar**. Trade-offs explícitos, não soluções universais.

---

## Decision Framework — Monolito vs Microsserviços

| Critério | Monolito | Microsserviços |
|----------|----------|----------------|
| Time < 5 devs | ✅ Preferir | ❌ Overhead operacional |
| Time > 15 devs | ❌ Conflitos de merge, deploy coupling | ✅ Autonomia de times |
| Domínio mal entendido | ✅ Refatorar é mais fácil | ❌ Fronteiras erradas = distributed monolith |
| Escala desigual | ❌ Escala tudo junto | ✅ Escalar só o que precisa |
| Latência crítica | ✅ Chamadas in-process | ❌ Network hops adicionam latência |
| Disponibilidade parcial | ❌ Cai tudo junto | ✅ Degradação graceful |

**Regra:** Comece monolito, extraia microsserviços quando a **dor** justificar a complexidade. "Se você não consegue construir um monolito bem estruturado, o que te faz pensar que microsserviços vão ajudar?"

---

## Comunicação

### Síncrona (HTTP/gRPC)

```
Serviço A ──HTTP──▶ Serviço B ──HTTP──▶ Serviço C
                                          │
          ◀──────────────────────────────┘
          (A espera B esperar C)
```

| Quando usar | Quando evitar |
|------------|---------------|
| Resposta necessária pra continuar | Operações fire-and-forget |
| Latência baixa (< 100ms) | Chain longa (A→B→C→D) |
| Query/leitura simples | Operações custosas/demoradas |

**Riscos:**
- **Cascading failure:** se C cai, B trava, A trava → tudo cai
- **Latência acumulada:** cada hop adiciona latência
- **Coupling temporal:** todos precisam estar up ao mesmo tempo

### Assíncrona (Mensageria)

```
Serviço A ──publish──▶ [Kafka/SQS/RabbitMQ] ──consume──▶ Serviço B
           (retorna imediato)                              (processa quando puder)
```

| Quando usar | Quando evitar |
|------------|---------------|
| Operação demorada | Resposta imediata necessária |
| Desacoplamento temporal | Query simples |
| Fan-out (1 evento → N consumers) | Transação precisa ser atômica |
| Spike protection (buffer) | Debugging precisa ser simples |

### Event-Driven Architecture

**Evento vs Comando:**

| | Evento | Comando |
|--|--------|---------|
| Semântica | "Algo aconteceu" | "Faça algo" |
| Naming | Past tense: `OrderCreated` | Imperative: `CreateOrder` |
| Coupling | Produtor não sabe quem consome | Produtor sabe o destino |
| Fan-out | Sim (N consumers) | Não (1 consumer) |

**Padrões de eventos:**

```
# Event Notification (magro — ID + tipo)
{ "type": "order.created", "orderId": "abc123", "timestamp": "..." }
# Consumer faz GET /orders/abc123 pra detalhes

# Event-Carried State Transfer (gordo — dados completos)
{ "type": "order.created", "order": { "id": "abc123", "items": [...], "total": 150 } }
# Consumer não precisa chamar o produtor
```

Gordo = menos acoplamento runtime, mais dados no evento
Magro = evento menor, dados sempre frescos (consulta na hora)

---

## Patterns Arquiteturais

### CQRS (Command Query Responsibility Segregation)

```
Commands (Write) ──▶ Write Model ──▶ [PostgreSQL]
                                         │ (evento)
                                         ▼
Queries (Read)  ──▶ Read Model  ◀── [Elasticsearch/Redis]
```

**Quando usar:** Read/write têm requisitos muito diferentes (ex: write simples mas read precisa de full-text search, aggregations, ou performance extrema).

**Quando NÃO usar:** CRUD simples onde read e write model são iguais.

### Saga Pattern (transações distribuídas)

```
# Choreography (eventos)
OrderService ──OrderCreated──▶ PaymentService ──PaymentProcessed──▶ ShippingService
                                    │ (se falhar)
                               PaymentFailed──▶ OrderService ──▶ cancel order

# Orchestration (coordenador)
SagaOrchestrator
  ├── 1. createOrder()     → OK
  ├── 2. processPayment()  → OK
  ├── 3. reserveStock()    → FAIL
  │      ├── compensate: refundPayment()
  │      └── compensate: cancelOrder()
```

| | Choreography | Orchestration |
|--|-------------|---------------|
| Acoplamento | Baixo | Médio (orquestrador conhece todos) |
| Complexidade | Cresce exponencialmente com steps | Linear |
| Debugging | Difícil (eventos espalhados) | Fácil (estado centralizado) |
| Quando | 2-3 steps simples | 4+ steps, compensações complexas |

---

## Caching

### Estratégias

| Padrão | Fluxo | Use Case |
|--------|-------|----------|
| **Cache-Aside** | App lê cache → miss → lê DB → escreve cache | Padrão geral, controle total |
| **Read-Through** | Cache lê DB automaticamente | Quando cache lib suporta (Caffeine) |
| **Write-Through** | App escreve cache + DB sincronamente | Consistência forte |
| **Write-Behind** | App escreve cache → cache escreve DB async | Performance de escrita |

### Cache Invalidation (o problema mais difícil)

```
# TTL-based (mais simples, eventual consistency)
cache.set("user:123", userData, ttl=300)  # 5 min

# Event-based (mais consistente)
# Ao atualizar user → publicar UserUpdated → consumer invalida cache
on_event("user.updated", lambda e: cache.delete(f"user:{e.id}"))

# Versioned keys (zero downtime migrations)
cache.set("user:v2:123", newFormat)  # nova versão
# App lê v2 → se miss, lê v1 → migra → escreve v2
```

**Regras:**
- Cache hit rate < 80%? Repense a estratégia (ou o TTL)
- Sempre ter fallback pro banco — cache é **otimização**, não fonte de verdade
- Thundering herd: usar lock/singleflight pra evitar N requests simultâneos ao DB no miss
- Dogpile: refresh async antes do TTL expirar (probabilistic early expiration)

### Redis Patterns

```
# ✅ Distributed Lock (Redlock)
SET resource_lock unique_value NX EX 30
# NX = só se não existir, EX = TTL 30s

# ✅ Rate Limiting (sliding window)
ZADD rate:user:123 <timestamp> <request_id>
ZRANGEBYSCORE rate:user:123 <now-window> <now>
# Se count > limit → reject

# ✅ Pub/Sub pra invalidação cross-instance
PUBLISH cache:invalidate "user:123"
```

---

## Resiliência

### Circuit Breaker

```
         CLOSED ──(failures > threshold)──▶ OPEN
           ▲                                  │
           │                            (timeout)
           │                                  │
           └──(success)── HALF-OPEN ◀────────┘
                          (allow 1 request)
```

| Config | Valor típico | Razão |
|--------|-------------|-------|
| Failure threshold | 5 falhas em 60s | Não abrir por 1 erro isolado |
| Open duration | 30s | Dar tempo pro dependente se recuperar |
| Half-open probes | 1 request | Testar se voltou |
| Failure definition | 5xx, timeout, connection refused | Não contar 4xx (client error) |

### Retry

```
# ✅ Exponential backoff com jitter
delay = min(base * 2^attempt + random(0, base), maxDelay)

# Attempt 1: ~100ms
# Attempt 2: ~200ms + jitter
# Attempt 3: ~400ms + jitter
# Max: 3 tentativas, maxDelay 5s
```

**Regras:**
- Retry SOMENTE em erros transientes (timeout, 503, connection reset)
- NUNCA retry em 400, 401, 403, 404, 409 (erro do client, vai falhar de novo)
- NUNCA retry sem backoff (vai piorar o problema)
- NUNCA retry operações não-idempotentes sem idempotency key
- Jitter é obrigatório (sem jitter = thundering herd sincronizado)

### Bulkhead

Isolamento de recursos pra evitar que uma dependência lenta consuma todos os threads/connections:

```
# Sem bulkhead: pool compartilhado
[Thread Pool: 100 threads]
  → Service A (normal): usa 20
  → Service B (lento): usa 80 → TODOS os threads travados → nada funciona

# Com bulkhead: pools isolados
[Pool A: 50 threads] → Service A (normal): usa 20 (30 livres)
[Pool B: 50 threads] → Service B (lento): usa 50 → só B travado, A continua
```

### Timeout

| Camada | Timeout | Razão |
|--------|---------|-------|
| HTTP client | 5s connection, 30s read | Não travar esperando forever |
| Database query | 30s | Query lenta = bug, fail fast |
| Circuit breaker | 60s open state | Recovery time |
| Kafka consumer | 300s max.poll.interval | Rebalance se travar |
| Total request | 60s (gateway level) | UX: usuário não espera mais |

**Regra:** Toda chamada externa DEVE ter timeout. Sem timeout = bug.

### Rate Limiting

| Algoritmo | Como funciona | Trade-off |
|-----------|--------------|-----------|
| Fixed Window | N requests por minuto | Burst na borda da janela |
| Sliding Window | Window deslizante | Mais justo, mais complexo |
| Token Bucket | Tokens repostos por segundo | Permite burst controlado |
| Leaky Bucket | Queue com drain rate fixo | Smooth, sem burst |

---

## Observabilidade

### Três Pilares

| Pilar | O que responde | Ferramenta típica |
|-------|---------------|-------------------|
| **Métricas** | "Algo está errado?" | Prometheus + Grafana |
| **Logs** | "O que aconteceu?" | ELK, Loki, CloudWatch |
| **Traces** | "Onde está lento?" | Jaeger, Zipkin, Datadog |

### Métricas Obrigatórias (RED + USE)

**RED (Request-oriented):**
- **R**ate: requests por segundo
- **E**rrors: taxa de erro (5xx / total)
- **D**uration: latência p50, p95, p99

**USE (Resource-oriented):**
- **U**tilization: % de uso (CPU, memória, disco, connections)
- **S**aturation: queue depth, threads waiting
- **E**rrors: erros de recurso (OOM, connection refused)

### Alerting

| Severidade | Critério | Ação |
|-----------|----------|------|
| 🔴 Critical | Error rate > 5% por 5min | Pager (PagerDuty/OpsGenie) |
| 🟠 Warning | Latência p99 > 2s por 10min | Slack alert |
| 🟡 Info | Disk usage > 80% | Ticket pra resolver |

**Regras de alerta:**
- Alerta em **sintomas** (error rate, latência), não em **causas** (CPU alta)
- Todo alerta precisa de **runbook** (o que fazer quando disparar)
- Se um alerta dispara > 1x/semana sem ação → ajustar threshold ou remover
- Alerta que ninguém olha é pior que sem alerta (alert fatigue)

---

## Escalabilidade

### Horizontal vs Vertical

| | Horizontal (scale out) | Vertical (scale up) |
|--|----------------------|---------------------|
| Como | Mais instâncias | Máquina maior |
| Limite | Quase ilimitado | Hardware ceiling |
| Complexidade | Estado compartilhado, load balancing | Simples |
| Custo | Linear | Exponencial |
| Quando | Stateless services, web servers | Database, aplicação legada |

### Database Scaling

| Padrão | O que faz | Quando |
|--------|----------|--------|
| Read Replicas | Réplicas read-only | Read-heavy workload |
| Partitioning | Dividir tabela por range/hash | Tabela > 100M rows |
| Sharding | Bancos separados por tenant/região | Multi-tenant, geo-distributed |
| CQRS | Banco separado pra reads | Read model muito diferente do write |

---

## Anti-patterns Arquiteturais

| Anti-pattern | Problema | Fix |
|-------------|----------|-----|
| Distributed Monolith | Microsserviços que deployam junto | Definir boundaries corretas ou voltar pro monolito |
| Shared Database | N serviços no mesmo banco | Database per service + eventos |
| God Service | 1 serviço faz tudo | Separar por bounded context |
| Chatty Services | 10+ chamadas HTTP pra 1 operação | Consolidar em 1 call ou usar eventos |
| Sync chain A→B→C→D | Latência acumulada, cascading failure | Async onde possível, circuit breaker |
| Cache without TTL | Dados stale pra sempre | Sempre TTL + invalidation strategy |
| Retry without backoff | Amplifica o problema | Exponential backoff + jitter |
| No timeout | Thread/goroutine travada pra sempre | Timeout em toda chamada externa |
| Premature optimization | Complexidade sem necessidade | Medir primeiro, otimizar depois |

---

## Checklist de Design Review

- [ ] Trade-offs estão explícitos e documentados?
- [ ] Toda chamada externa tem timeout + retry + circuit breaker?
- [ ] Falha de cada dependência foi considerada? (o que acontece se X cair?)
- [ ] Dados sensíveis estão encriptados em trânsito e repouso?
- [ ] Cache tem TTL e estratégia de invalidação definida?
- [ ] Métricas RED estão instrumentadas?
- [ ] Alertas têm runbook associado?
- [ ] Escala foi considerada? (10x o volume atual funciona?)
- [ ] Operações são idempotentes? (retry seguro?)
- [ ] Recovery path existe? (o que fazer quando der errado?)

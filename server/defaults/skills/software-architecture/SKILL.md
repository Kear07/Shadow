---
name: "Arquitetura de Software"
description: >
  Estrutura de projetos que escalam. Combina Clean Architecture, Hexagonal e DDD leve
  sem overengineering. Separação de camadas (domain, application, infrastructure),
  dependency rule (dependências apontam pra dentro), ports & adapters,
  bounded contexts, aggregate roots, repository pattern, use cases,
  event-driven patterns, CQRS quando justifica. Templates de estrutura por stack
  (Go, Node/TS, Python). Quando NÃO usar cada pattern.
  Triggers: arquitetura, estrutura, clean architecture, hexagonal, DDD, camadas, domain,
  use case, repository, aggregate, bounded context, monolito, microsserviço.
metadata:
  author: wolf
  version: "1.0.0"
  category: development
  tags: architecture,clean-architecture,ddd,hexagonal,patterns
  keywords: architecture,clean architecture,hexagonal,DDD,domain,layers,structure,ports,adapters
---

# Arquitetura de Software

## Filosofia

**Não existe arquitetura perfeita. Existe arquitetura adequada pro tamanho do problema.**

- Script de 100 linhas? Arquivo único. Sem camadas.
- API com 5 endpoints? Estrutura flat. Handler → DB direto.
- Sistema com domínio complexo? Aí sim: camadas, domain model, use cases.
- Microsserviços? Só quando monolito modular não resolve.

**A regra:** comece simples, adicione estrutura quando a complexidade justificar.
Overengineering custa tanto quanto underengineering.

## O Modelo Mental (3 camadas)

```
┌─────────────────────────────────┐
│         INFRASTRUCTURE          │  ← frameworks, DB, HTTP, external APIs
│  (adapters, controllers, repos) │     Pode trocar sem afetar o resto
├─────────────────────────────────┤
│          APPLICATION            │  ← orquestração, use cases
│  (services, use cases, DTOs)    │     Conhece domain, não conhece infra
├─────────────────────────────────┤
│            DOMAIN               │  ← regras de negócio puras
│  (entities, value objects,      │     Zero dependências externas
│   domain services, interfaces)  │     A parte mais estável do sistema
└─────────────────────────────────┘

DEPENDENCY RULE: dependências SEMPRE apontam pra dentro.
  infra → application → domain
  domain NUNCA importa application ou infra.
```

## Dependency Rule (a regra mais importante)

```
✅ handler.go importa service.go         (infra → app)
✅ service.go importa domain/user.go     (app → domain)
✅ service.go importa domain/repo.go     (app → domain interface)
✅ postgres_repo.go implementa repo.go   (infra implementa domain interface)

❌ domain/user.go importa database/sql   (domain → infra)
❌ domain/order.go importa net/http      (domain → infra)
❌ service.go importa postgres_repo.go   (app → infra concreta)
```

**Como funciona:** O domain define INTERFACES (ports). A infra IMPLEMENTA elas (adapters).
O application usa as interfaces, nunca as implementações concretas. Injeção de dependência
no main/bootstrap conecta tudo.

## Domain Layer (regras de negócio)

### Entidades
```go
// Entidade = identidade + estado + comportamento de negócio
type Order struct {
    ID        string
    UserID    string
    Items     []OrderItem
    Status    OrderStatus
    Total     Money
    CreatedAt time.Time
}

// Comportamento DENTRO da entidade (não em service externo)
func (o *Order) AddItem(product Product, qty int) error {
    if o.Status != StatusDraft {
        return ErrOrderNotEditable
    }
    if qty <= 0 {
        return ErrInvalidQuantity
    }
    o.Items = append(o.Items, OrderItem{
        ProductID: product.ID,
        Price:     product.Price,
        Quantity:  qty,
    })
    o.recalculateTotal()
    return nil
}

func (o *Order) Submit() error {
    if len(o.Items) == 0 {
        return ErrEmptyOrder
    }
    o.Status = StatusSubmitted
    return nil
}
```

### Value Objects
```go
// Value Object = sem identidade, comparado por valor, imutável
type Money struct {
    Amount   int64  // centavos
    Currency string
}

func NewMoney(amount int64, currency string) (Money, error) {
    if currency == "" {
        return Money{}, ErrInvalidCurrency
    }
    return Money{Amount: amount, Currency: currency}, nil
}

func (m Money) Add(other Money) (Money, error) {
    if m.Currency != other.Currency {
        return Money{}, ErrCurrencyMismatch
    }
    return Money{Amount: m.Amount + other.Amount, Currency: m.Currency}, nil
}

// Email como Value Object (com validação)
type Email struct{ value string }

func NewEmail(raw string) (Email, error) {
    if !isValidEmail(raw) {
        return Email{}, ErrInvalidEmail
    }
    return Email{value: strings.ToLower(raw)}, nil
}
```

### Interfaces de Repository (Ports)
```go
// Definida no DOMAIN, implementada na INFRA
type OrderRepository interface {
    FindByID(ctx context.Context, id string) (*Order, error)
    Save(ctx context.Context, order *Order) error
    FindByUser(ctx context.Context, userID string, page Pagination) ([]*Order, error)
}

// NÃO exponha detalhes de infra na interface:
// ❌ FindBySQL(query string) — leaks infra
// ❌ FindAll() — sem paginação é bomba
// ✅ FindByUser(ctx, userID, page) — domain language
```

## Application Layer (use cases)

```go
// Use Case = um caso de uso do sistema, orquestra domain + infra
type SubmitOrderUseCase struct {
    orders   OrderRepository    // interface do domain
    payments PaymentGateway     // interface do domain
    notifier OrderNotifier      // interface do domain
}

func (uc *SubmitOrderUseCase) Execute(ctx context.Context, orderID string) error {
    order, err := uc.orders.FindByID(ctx, orderID)
    if err != nil {
        return fmt.Errorf("find order: %w", err)
    }

    if err := order.Submit(); err != nil {
        return fmt.Errorf("submit order: %w", err)
    }

    if err := uc.payments.Charge(ctx, order.UserID, order.Total); err != nil {
        return fmt.Errorf("charge payment: %w", err)
    }

    if err := uc.orders.Save(ctx, order); err != nil {
        return fmt.Errorf("save order: %w", err)
    }

    // Fire-and-forget notification
    go uc.notifier.OrderSubmitted(ctx, order)

    return nil
}
```

**Regras de Use Case:**
- Um use case por operação de negócio
- Recebe dados primitivos ou DTOs, não entities
- Retorna dados primitivos ou DTOs, não entities
- Orquestra, não implementa regras — regras ficam no domain
- Sem dependência de framework (HTTP, gRPC, CLI)

## Infrastructure Layer (adapters)

```go
// Implementação concreta do repository (adapter)
type PostgresOrderRepo struct {
    db *sql.DB
}

func (r *PostgresOrderRepo) FindByID(ctx context.Context, id string) (*Order, error) {
    row := r.db.QueryRowContext(ctx, "SELECT ... FROM orders WHERE id = $1", id)
    // map to domain entity
    return mapRowToOrder(row)
}

// HTTP Handler (adapter)
func (h *OrderHandler) HandleSubmit(w http.ResponseWriter, r *http.Request) {
    id := r.PathValue("id")
    err := h.submitUseCase.Execute(r.Context(), id)
    if err != nil {
        // map domain errors to HTTP status
        var nfe *NotFoundError
        if errors.As(err, &nfe) {
            http.Error(w, "not found", 404)
            return
        }
        http.Error(w, "internal error", 500)
        return
    }
    w.WriteHeader(http.StatusOK)
}
```

## Estrutura de Diretórios por Stack

### Go
```
project/
├── cmd/
│   └── server/
│       └── main.go              # wiring, DI, bootstrap
├── internal/
│   ├── domain/
│   │   ├── order.go             # entidade + regras de negócio
│   │   ├── order_repository.go  # interface (port)
│   │   ├── money.go             # value object
│   │   └── errors.go            # domain errors
│   ├── application/
│   │   ├── submit_order.go      # use case
│   │   └── create_order.go      # use case
│   ├── infrastructure/
│   │   ├── postgres/
│   │   │   └── order_repo.go    # adapter (implementa interface)
│   │   ├── http/
│   │   │   ├── handler.go       # HTTP handlers
│   │   │   └── middleware.go
│   │   └── kafka/
│   │       └── publisher.go     # adapter
│   └── config/
│       └── config.go
├── go.mod
└── go.sum
```

### Node.js / TypeScript
```
src/
├── domain/
│   ├── entities/
│   │   └── order.ts
│   ├── value-objects/
│   │   └── money.ts
│   ├── repositories/
│   │   └── order.repository.ts    # interface
│   └── errors/
│       └── domain-errors.ts
├── application/
│   ├── use-cases/
│   │   ├── submit-order.ts
│   │   └── create-order.ts
│   └── dto/
│       └── order.dto.ts
├── infrastructure/
│   ├── database/
│   │   └── postgres-order.repo.ts # implementação
│   ├── http/
│   │   ├── routes/
│   │   └── middleware/
│   └── messaging/
│       └── kafka-publisher.ts
├── main.ts                         # bootstrap, DI
└── tsconfig.json
```

### Python (FastAPI)
```
src/
├── domain/
│   ├── entities/
│   │   └── order.py
│   ├── value_objects/
│   │   └── money.py
│   ├── repositories/
│   │   └── order_repository.py   # ABC (interface)
│   └── errors.py
├── application/
│   ├── use_cases/
│   │   ├── submit_order.py
│   │   └── create_order.py
│   └── dto/
│       └── order_dto.py
├── infrastructure/
│   ├── database/
│   │   └── postgres_order_repo.py
│   ├── api/
│   │   ├── routes/
│   │   └── dependencies.py      # DI com FastAPI Depends
│   └── messaging/
│       └── kafka_publisher.py
├── main.py
└── pyproject.toml
```

## Quando NÃO usar

| Situação | Faça em vez disso |
|----------|-------------------|
| CRUD simples (< 5 endpoints) | Handler → DB direto, sem camadas |
| Script/CLI único | Arquivo único, funções simples |
| Protótipo / MVP | Estrutura flat, refatore depois |
| Time de 1-2 devs, projeto pequeno | Exagero ter 4 camadas — 2 bastam |
| Sem regras de negócio complexas | Repository direto, sem use cases |

**Sinais de que PRECISA de estrutura:**
- Regras de negócio que mudam independente da UI/DB
- Múltiplos pontos de entrada (HTTP + CLI + Kafka consumer)
- Time > 3 devs trabalhando no mesmo código
- Testes de regra de negócio ficam difíceis sem mock de infra
- Trocar banco/framework é impensável (acoplamento forte)

## DDD Leve (quando o domínio é complexo)

### Bounded Contexts
```
Sistema de e-commerce:
  ├── Catalog Context     (Product, Category, Search)
  ├── Order Context       (Order, OrderItem, Cart)
  ├── Payment Context     (Payment, Refund, Invoice)
  └── Shipping Context    (Shipment, Tracking, Carrier)

Cada context tem seus próprios modelos.
"Product" no Catalog ≠ "Product" no Order (campos diferentes).
Comunicação entre contexts via eventos, não imports diretos.
```

### Aggregate Root
```go
// Order é aggregate root — todo acesso a OrderItem passa por Order
// ❌ repo.SaveOrderItem(item) — acessa sub-entidade diretamente
// ✅ order.AddItem(product, qty); repo.Save(order) — via aggregate root

// Regra: só o aggregate root é persistido/consultado pelo repository
// Sub-entidades são salvas/carregadas junto com o root
```

### Domain Events
```go
type OrderSubmitted struct {
    OrderID   string
    UserID    string
    Total     Money
    Timestamp time.Time
}

// O domain emite eventos, a infra reage
// order.Submit() → emite OrderSubmitted
// PaymentService escuta → processa pagamento
// NotificationService escuta → envia email
```

## CQRS (quando justifica)

```
Separar modelos de leitura e escrita quando:
- Leitura e escrita têm shapes muito diferentes
- Leitura precisa de performance (views desnormalizadas)
- Escrita precisa de consistência forte

NÃO usar quando:
- CRUD simples
- Leitura e escrita usam o mesmo shape
- Time não tem experiência com eventual consistency
```

## Anti-patterns Arquiteturais

| Anti-pattern | Problema | Fix |
|-------------|----------|-----|
| Anemic Domain Model | Entidades são só structs com getters/setters, lógica toda em services | Mover comportamento pra entidade |
| God Service | Um service com 2000 linhas fazendo tudo | Quebrar em use cases focados |
| Camada de abstração sem valor | Interface que só tem 1 implementação e nunca vai ter outra | Remover até precisar |
| Repository genérico | `Repository<T>` com Find, Save, Delete | Repositories específicos por aggregate |
| Shared database entre serviços | Acoplamento oculto via banco | Cada serviço tem seu banco |
| Distribuir cedo demais | Microsserviços no dia 1 | Monolito modular primeiro |
| Import circular entre módulos | Domain importa infra | Dependency Rule: sempre pra dentro |
| DTO pra tudo | DTOs que são cópias 1:1 da entidade | DTO só quando o shape difere |

## Checklist de Projeto Novo

- [ ] Definir bounded contexts (mesmo que seja 1 só)
- [ ] Separar domain de infra (pelo menos 2 camadas)
- [ ] Dependency Rule: domain não importa nada externo
- [ ] Interfaces no domain, implementações na infra
- [ ] Bootstrap/DI no main (wiring explícito)
- [ ] Erros de domínio como tipos (não strings genéricas)
- [ ] Testes de domain sem mock de infra (regras puras)
- [ ] README com diagrama de camadas e decisões arquiteturais

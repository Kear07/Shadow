---
name: "Backend Senior"
description: >
  Convenções de engenharia backend sênior para Go, Node.js (TypeScript) e Python.
  Error handling idiomático, concurrency patterns, API design (REST/gRPC),
  database patterns (connection pooling, N+1, migrations, transactions),
  structured logging, graceful shutdown, configuration management.
  Use ao implementar, revisar ou debugar código backend em qualquer dessas stacks.
  Triggers: backend, api, go, golang, node, express, fastify, python, fastapi,
  error handling, concurrency, database, migration, transaction.
metadata:
  author: wolf
  version: "1.0.0"
  category: development
  tags: go,node,python,backend,api,database,senior
---

# Backend Senior — Go, Node.js, Python

Patterns e convenções de nível sênior para as 3 stacks mais usadas no ecossistema.
O objetivo é **reduzir bugs antes que existam** — via patterns corretos, não via testes depois.

---

## Princípios Universais (qualquer stack)

### API Design

| Regra | Faça | Não faça |
|-------|------|---------|
| Versionamento | `/v1/resource` no path | Header `X-API-Version` (invisível) |
| Naming | Plural: `/users`, `/orders` | Singular: `/user`, verbos: `/getUser` |
| IDs | UUID v4 ou ULID (sortable) | Auto-increment exposto (enumerable) |
| Paginação | Cursor-based pra datasets grandes | OFFSET/LIMIT pra >10k registros |
| Erros | Estrutura consistente: `{code, message, details}` | String solta ou stack trace |
| Status codes | 201 pra criação, 204 pra delete, 409 pra conflito | 200 pra tudo |
| Idempotency | `Idempotency-Key` header pra POST/PUT | Confiar que o client só chama 1x |

### Erros Estruturados

```
{
  "error": {
    "code": "INSUFFICIENT_BALANCE",
    "message": "Saldo insuficiente para a operação",
    "details": { "available": 150.00, "requested": 200.00 },
    "request_id": "req_abc123"
  }
}
```

- Código de erro: UPPER_SNAKE_CASE, específico do domínio
- Mensagem: legível pra humano, sem dados sensíveis
- Details: dados estruturados pra debugging
- Request ID: sempre propagar pra rastreabilidade

### Database Patterns

**Connection Pooling:**
- Sempre usar pool, nunca conexão por request
- Config: `min=2, max=10` por instância (ajustar por load)
- Health check: pool valida conexões idle a cada 30s
- Timeout de aquisição: 5s max (fail fast > wait forever)

**N+1 Query:**
```
# ❌ RUIM: 1 query + N queries
users = db.query("SELECT * FROM users")
for user in users:
    orders = db.query("SELECT * FROM orders WHERE user_id = ?", user.id)

# ✅ BOM: 2 queries
users = db.query("SELECT * FROM users")
user_ids = [u.id for u in users]
orders = db.query("SELECT * FROM orders WHERE user_id IN (?)", user_ids)
# Agrupar em memória por user_id
```

**Transactions:**
- Menor escopo possível — abrir tarde, commitar cedo
- Nunca chamar serviço externo (HTTP, Kafka) dentro de transaction
- Deadlocks: sempre adquirir locks na mesma ordem
- Retry em deadlock: máximo 3 tentativas com backoff

**Migrations:**
- Sempre forward-only (sem rollback em prod — compensar com nova migration)
- Nunca `ALTER TABLE ... DROP COLUMN` sem deploy intermediário que para de ler
- Adicionar coluna: `ADD COLUMN ... DEFAULT null` (não bloqueia)
- Índice: `CREATE INDEX CONCURRENTLY` (PostgreSQL) — nunca lock a tabela

### Configuration

| Prioridade | Fonte | Exemplo |
|-----------|-------|---------|
| 1 (mais alta) | Env vars | `DATABASE_URL=postgres://...` |
| 2 | Config file | `config.yaml`, `application.yml` |
| 3 | Defaults no código | `const defaultTimeout = 30 * time.Second` |

- Validar config no startup, não no primeiro uso
- Fail fast: se config obrigatória falta, crashar com mensagem clara
- Secrets: nunca em config file, sempre env var ou vault

### Graceful Shutdown

Toda aplicação backend DEVE ter graceful shutdown:
1. Receber SIGTERM/SIGINT
2. Parar de aceitar novas requests
3. Aguardar requests em andamento (timeout: 30s)
4. Fechar conexões de banco, Kafka, Redis
5. Sair com código 0

---

## Go — Patterns

### Error Handling

```go
// ❌ RUIM: erro genérico
if err != nil {
    return err
}

// ✅ BOM: wrap com contexto
if err != nil {
    return fmt.Errorf("failed to create user %s: %w", email, err)
}

// ✅ BOM: erros de domínio customizados
type NotFoundError struct {
    Resource string
    ID       string
}

func (e *NotFoundError) Error() string {
    return fmt.Sprintf("%s %s not found", e.Resource, e.ID)
}

// Verificar tipo do erro
var nfe *NotFoundError
if errors.As(err, &nfe) {
    // retornar 404
}
```

**Regras de ouro:**
- Sempre `%w` pra wrap (permite `errors.Is`/`errors.As`)
- Nunca `log.Fatal` fora do `main()` — retorne o erro
- Nunca ignore erro: `_ = doSomething()` é proibido
- Erros são valores, não exceções — trate-os no ponto certo

### Concurrency

```go
// ❌ RUIM: goroutine sem controle
go doWork(data)

// ✅ BOM: errgroup para concorrência controlada
g, ctx := errgroup.WithContext(ctx)
for _, item := range items {
    item := item // capturar variável do loop
    g.Go(func() error {
        return process(ctx, item)
    })
}
if err := g.Wait(); err != nil {
    return err
}
```

**Regras:**
- Toda goroutine precisa de mecanismo de cancelamento (`context.Context`)
- Use `errgroup` pra fan-out/fan-in
- Use `sync.WaitGroup` só quando não precisa de erro
- Channels: prefira unbuffered (sincrono) — buffered só com motivo claro
- Mutex: proteja o menor escopo possível, libere no `defer`
- Nunca `go func()` sem recovery de panic em produção

### Struct & Interface Design

```go
// Interfaces pequenas — 1-2 métodos
type UserRepository interface {
    FindByID(ctx context.Context, id string) (*User, error)
    Save(ctx context.Context, user *User) error
}

// Accept interfaces, return structs
func NewUserService(repo UserRepository) *UserService {
    return &UserService{repo: repo}
}

// Functional options pattern pra config
type Option func(*Server)

func WithPort(port int) Option {
    return func(s *Server) { s.port = port }
}

func NewServer(opts ...Option) *Server {
    s := &Server{port: 8080} // defaults
    for _, opt := range opts {
        opt(s)
    }
    return s
}
```

### HTTP Server (stdlib)

```go
// Middleware pattern
func LoggingMiddleware(next http.Handler) http.Handler {
    return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
        start := time.Now()
        next.ServeHTTP(w, r)
        slog.Info("request", "method", r.Method, "path", r.URL.Path, "duration", time.Since(start))
    })
}

// Structured logging com slog (Go 1.21+)
slog.Info("user created",
    "user_id", user.ID,
    "email", user.Email,
    "duration_ms", time.Since(start).Milliseconds(),
)
```

### Anti-patterns Go

| Anti-pattern | Problema | Fix |
|-------------|----------|-----|
| `panic` pra erros de negócio | Crasha a goroutine/app | Retornar `error` |
| `init()` com side effects | Difícil de testar, ordem imprevisível | Injeção explícita |
| `interface{}` / `any` pra tudo | Perde type safety | Generics (Go 1.18+) |
| Mutex global | Bottleneck, hard to debug | Mutex por recurso |
| `time.Sleep` em testes | Flaky, lento | Channels ou `time.After` com select |
| Log sem contexto | Impossível correlacionar | `slog` com request_id |

---

## Node.js (TypeScript) — Patterns

### Error Handling

```typescript
// ❌ RUIM: throw string
throw "something went wrong"

// ❌ RUIM: catch genérico que engole erro
try { await doWork() } catch (e) { console.log(e) }

// ✅ BOM: erros tipados
class AppError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number = 500,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = this.constructor.name;
  }
}

class NotFoundError extends AppError {
  constructor(resource: string, id: string) {
    super('NOT_FOUND', `${resource} ${id} not found`, 404);
  }
}

// ✅ BOM: middleware de erro centralizado (Express/Fastify)
app.use((err: Error, req: Request, res: Response, next: NextFunction) => {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      error: { code: err.code, message: err.message, details: err.details }
    });
  }
  // Erro inesperado — logar e retornar 500 genérico
  logger.error('unhandled error', { err, requestId: req.id });
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } });
});
```

### Async/Await

```typescript
// ❌ RUIM: Promise sem catch
someAsyncFunction(); // fire and forget — erros silenciosos

// ❌ RUIM: await sequencial desnecessário
const user = await getUser(id);
const orders = await getOrders(id); // não depende de user!

// ✅ BOM: paralelo quando possível
const [user, orders] = await Promise.all([
  getUser(id),
  getOrders(id),
]);

// ✅ BOM: Promise.allSettled pra operações independentes
const results = await Promise.allSettled(items.map(process));
const failures = results.filter(r => r.status === 'rejected');
if (failures.length > 0) {
  logger.warn('partial failure', { count: failures.length });
}
```

**Regras:**
- Nunca `Promise` sem `.catch()` ou `await` em try/catch
- `Promise.all` pra dependências paralelas (fail fast)
- `Promise.allSettled` quando falhas parciais são aceitáveis
- Nunca `new Promise()` quando `async/await` resolve
- `AbortController` pra cancelamento de requests

### Validação de Input (Zod)

```typescript
import { z } from 'zod';

const CreateUserSchema = z.object({
  email: z.string().email(),
  name: z.string().min(2).max(100),
  age: z.number().int().min(18).max(120).optional(),
});

type CreateUserInput = z.infer<typeof CreateUserSchema>;

// No controller/handler
const parsed = CreateUserSchema.safeParse(req.body);
if (!parsed.success) {
  throw new ValidationError(parsed.error.flatten());
}
// parsed.data é tipado e validado
```

### Anti-patterns Node.js

| Anti-pattern | Problema | Fix |
|-------------|----------|-----|
| `any` em TypeScript | Perde toda type safety | Tipos explícitos, generics, `unknown` |
| `console.log` em prod | Sem estrutura, sem nível, sem contexto | Logger estruturado (pino, winston) |
| Callback hell | Ilegível, error handling frágil | async/await |
| `require()` em runtime | Bloqueia event loop | Import estático no topo |
| Global state mutável | Race conditions, testes frágeis | Dependency injection |
| `process.exit(1)` em lib | Crasha o processo inteiro | Retornar/throw erro |

---

## Python — Patterns

### Error Handling

```python
# ❌ RUIM: except genérico
try:
    result = do_work()
except:
    pass  # engoliu TUDO, inclusive KeyboardInterrupt

# ✅ BOM: exceções específicas
class AppError(Exception):
    def __init__(self, code: str, message: str, status_code: int = 500):
        self.code = code
        self.message = message
        self.status_code = status_code
        super().__init__(message)

class NotFoundError(AppError):
    def __init__(self, resource: str, id: str):
        super().__init__("NOT_FOUND", f"{resource} {id} not found", 404)

# ✅ BOM: handler centralizado (FastAPI)
@app.exception_handler(AppError)
async def app_error_handler(request: Request, exc: AppError):
    return JSONResponse(
        status_code=exc.status_code,
        content={"error": {"code": exc.code, "message": exc.message}},
    )
```

### Type Hints (obrigatório)

```python
# ❌ RUIM: sem tipos
def process(data, options):
    ...

# ✅ BOM: tipado
from typing import Optional
from pydantic import BaseModel

class ProcessInput(BaseModel):
    data: list[str]
    limit: int = 100
    filter_by: Optional[str] = None

def process(input: ProcessInput) -> ProcessResult:
    ...
```

**Regras:**
- Type hints em TUDO: parâmetros, retornos, variáveis de classe
- Pydantic pra validação de input (FastAPI nativo)
- `mypy --strict` no CI
- `dataclass` pra DTOs simples, `BaseModel` pra validação

### Async Python

```python
# ❌ RUIM: sync blocking em async context
async def get_data():
    result = requests.get(url)  # BLOQUEIA o event loop!
    return result.json()

# ✅ BOM: httpx async
async def get_data():
    async with httpx.AsyncClient() as client:
        response = await client.get(url)
        return response.json()

# ✅ BOM: gather pra paralelo
results = await asyncio.gather(
    get_users(),
    get_orders(),
    return_exceptions=True,  # não falha tudo se um falhar
)
```

### Anti-patterns Python

| Anti-pattern | Problema | Fix |
|-------------|----------|-----|
| `except Exception: pass` | Engole erros silenciosamente | Exceções específicas, log + re-raise |
| Mutable default args | `def f(x=[])` — estado compartilhado | `def f(x=None): x = x or []` |
| `import *` | Poluição de namespace, conflitos | Imports explícitos |
| Global state | Difícil testar, race conditions | DI, contextvars pra async |
| `os.system()` / `subprocess` com strings | Command injection | `subprocess.run([...], check=True)` |
| Sem `__all__` em módulos públicos | API pública ambígua | Definir `__all__` |

---

## Structured Logging (todas as stacks)

```
# Formato: JSON por linha
{"level":"info","msg":"user created","user_id":"abc123","duration_ms":45,"timestamp":"2026-01-15T10:30:00Z"}

# Campos obrigatórios em todo log:
# - level (info/warn/error)
# - msg (descrição curta)
# - timestamp (ISO 8601)
# - request_id ou trace_id (rastreabilidade)

# Campos proibidos em logs:
# - Senhas, tokens, API keys
# - CPF/CNPJ completo (mascarar: ***.***.***-XX)
# - Dados de cartão (PCI)
# - Stack traces em nível INFO (só em ERROR)
```

| Stack | Logger recomendado |
|-------|-------------------|
| Go | `slog` (stdlib 1.21+) |
| Node.js | `pino` (performance) ou `winston` (features) |
| Python | `structlog` ou `logging` com JSON formatter |

---

## Checklist Pré-Commit (qualquer stack)

- [ ] Erros tipados e tratados (não genéricos)
- [ ] Sem `any`/`mixed`/`interface{}` desnecessário
- [ ] Connections pooled e com timeout
- [ ] Sem secrets hardcoded
- [ ] Logs estruturados com request_id
- [ ] Graceful shutdown implementado
- [ ] Input validado na borda (controller/handler)
- [ ] Transactions no menor escopo possível
- [ ] Concorrência controlada (sem goroutine/promise solta)
- [ ] Config validada no startup

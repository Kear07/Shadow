---
name: "Go Expert"
description: >
  Go idiomático e performático. Error handling com %w, concurrency (errgroup, channels, context),
  stdlib patterns (slog, net/http, io), interface design, testing com table-driven tests,
  módulos, build tags, profiling (pprof). Use ao escrever, revisar ou debugar código Go.
  Triggers: go, golang, goroutine, channel, errgroup, context, go.mod, go test.
metadata:
  author: wolf
  version: "1.0.0"
  category: development
  tags: go,golang,backend,concurrency,testing
  keywords: go,golang,goroutine,channel,errgroup,context,interface,struct,error,slog
---

# Go Expert

## Error Handling

```go
// SEMPRE wrap com contexto via %w
if err != nil {
    return fmt.Errorf("create user %s: %w", email, err)
}

// Erros de domínio como tipos
type NotFoundError struct{ Resource, ID string }
func (e *NotFoundError) Error() string {
    return fmt.Sprintf("%s %s not found", e.Resource, e.ID)
}

// Verificar tipo
var nfe *NotFoundError
if errors.As(err, &nfe) { /* 404 */ }
```

**Regras:**
- `%w` sempre (habilita `errors.Is`/`errors.As` na cadeia)
- `log.Fatal` só em `main()` — o resto retorna `error`
- `_ = doSomething()` é proibido — trate ou documente por que ignora
- Nunca `panic` pra erros de negócio

## Concurrency

```go
// errgroup para fan-out controlado
g, ctx := errgroup.WithContext(ctx)
for _, item := range items {
    g.Go(func() error {
        return process(ctx, item)
    })
}
if err := g.Wait(); err != nil {
    return err
}
```

**Regras:**
- Toda goroutine precisa de `context.Context` pra cancelamento
- `errgroup` pra fan-out/fan-in com erro
- `sync.WaitGroup` só quando não precisa de erro
- Channels: unbuffered por padrão — buffered só com justificativa
- Mutex: menor escopo possível, `defer mu.Unlock()` logo após `mu.Lock()`
- Goroutine leak: sempre tenha caminho de saída (select com ctx.Done())

```go
// Pattern: worker pool com semáforo
sem := make(chan struct{}, maxWorkers)
for _, item := range items {
    sem <- struct{}{} // adquire slot
    go func(it Item) {
        defer func() { <-sem }() // libera slot
        process(it)
    }(item)
}
```

## Interface Design

```go
// Interfaces pequenas (1-2 métodos)
type Reader interface {
    Read(p []byte) (n int, err error)
}

// Accept interfaces, return structs
func NewService(repo UserRepo) *Service {
    return &Service{repo: repo}
}

// Interface no consumidor, não no provedor
// Defina onde usa, não onde implementa
```

**Anti-patterns:**
- Interface com 5+ métodos → quebrar em composições
- `interface{}` / `any` → generics (Go 1.18+)
- Interface no mesmo package da implementação → mover pro consumidor

## Testing

```go
// Table-driven tests — o padrão Go
func TestParseAmount(t *testing.T) {
    tests := []struct {
        name    string
        input   string
        want    int64
        wantErr bool
    }{
        {"valid", "100.50", 10050, false},
        {"negative", "-50", -5000, false},
        {"invalid", "abc", 0, true},
        {"empty", "", 0, true},
        {"overflow", "99999999999999", 0, true},
    }
    for _, tt := range tests {
        t.Run(tt.name, func(t *testing.T) {
            got, err := ParseAmount(tt.input)
            if (err != nil) != tt.wantErr {
                t.Fatalf("err = %v, wantErr %v", err, tt.wantErr)
            }
            if got != tt.want {
                t.Errorf("got %d, want %d", got, tt.want)
            }
        })
    }
}
```

**Regras:**
- `t.Helper()` em funções auxiliares de teste
- `t.Parallel()` quando o teste não tem side effects
- Subtests com `t.Run` pra agrupar cenários
- Testify é OK mas stdlib (`t.Errorf`, `t.Fatalf`) é preferível pra libs
- Mock via interface (não monkey-patching)
- `testdata/` dir pra fixtures

## HTTP (stdlib — Go 1.22+)

```go
mux := http.NewServeMux()
mux.HandleFunc("GET /users/{id}", getUser)
mux.HandleFunc("POST /users", createUser)

func getUser(w http.ResponseWriter, r *http.Request) {
    id := r.PathValue("id")
    // ...
}
```

## Structured Logging (slog)

```go
slog.Info("user created",
    "user_id", user.ID,
    "email", user.Email,
    "duration_ms", time.Since(start).Milliseconds(),
)

// Logger com contexto
logger := slog.With("request_id", reqID)
logger.Error("failed to process", "err", err)
```

## Module Structure

```
project/
├── cmd/
│   └── server/
│       └── main.go          # entry point, wiring
├── internal/
│   ├── domain/              # business logic, no external deps
│   ├── handler/             # HTTP handlers
│   ├── repository/          # data access
│   └── service/             # orchestration
├── pkg/                     # shared libs (public API)
├── go.mod
└── go.sum
```

- `internal/` = pacote privado (Go enforces)
- `cmd/` = binários
- `pkg/` = só se outros projetos vão importar

## Performance & Profiling

```go
// pprof — sempre disponível em dev
import _ "net/http/pprof"
go http.ListenAndServe(":6060", nil)

// Benchmark
func BenchmarkProcess(b *testing.B) {
    for b.Loop() {
        process(testData)
    }
}
```

**Dicas:**
- `sync.Pool` pra objetos alocados frequentemente
- `strings.Builder` pra concatenação (não `+` em loop)
- `bytes.Buffer` pra IO
- Slices: pre-aloque com `make([]T, 0, expectedLen)`
- Maps: pre-aloque com `make(map[K]V, expectedLen)`

## Anti-patterns

| Anti-pattern | Fix |
|-------------|-----|
| `panic` pra erro de negócio | Retorne `error` |
| `init()` com side effects | Injeção explícita no main |
| `any` pra tudo | Generics |
| Mutex global | Mutex por recurso |
| `time.Sleep` em testes | Channels, `select`, ou poll |
| Goroutine sem saída | `context.Context` + select |
| Log sem contexto | `slog` com campos estruturados |
| `os.Exit` em lib | Retorne erro pro caller |

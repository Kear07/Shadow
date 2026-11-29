# ghost-server

Backend em Go do Shadow. Fala com os provedores de IA, executa ferramentas, guarda
sessoes e mensagens em SQLite e entrega tudo por HTTP + SSE na porta `4080`.

## Rodando

O launcher (`start.ps1`, `start.cmd` ou `scripts/launch.sh`) sobe o servidor sozinho.
Para depurar o backend isolado:

```bash
cd server
go run ./cmd/ghost-server --port 4080
```

> **Estado atual:** o `cmd/ghost-server/main.go` nao esta neste fork. O upstream do
> HubAI Nitro nao e publico, entao o ponto de entrada foi reconstruido a partir da
> struct `Dependencies` do `router.go` e dos construtores de cada pacote, no branch
> `feat/ghost-server-main`. E uma reconstrucao **nao testada**: rode na sua maquina
> antes de confiar nela.

## Estrutura

```
server/
└── internal/
    ├── api/          router, handlers, SSE hub, middleware
    ├── engine/       loop agentico, compactacao, permissoes
    ├── provider/     Copilot, OpenAI, Anthropic, Gemini, Ollama
    ├── session/      store SQLite
    ├── tool/         ferramentas nativas
    ├── workflow/     pipelines multiagente
    ├── cronjob/      tarefas agendadas (robfig/cron)
    ├── backup/       backup no Google Drive
    ├── mcp/          cliente MCP (JSON-RPC 2.0 sobre stdio)
    ├── config/       configuracao
    ├── flags/        feature flags (stub: tudo ligado)
    └── authchain/    stub (SSO removido)
```

## Rotas principais

| Metodo | Rota | O que faz |
|---|---|---|
| GET | `/healthz` | health check |
| GET/POST | `/session` | lista e cria sessoes |
| POST | `/session/{id}/prompt_async` | manda um prompt (resposta por SSE) |
| POST | `/session/{id}/abort` | aborta a execucao |
| GET/POST | `/agent` | lista e cria agentes |
| GET/PUT/PATCH | `/config` | configuracao |
| GET | `/config/providers` | provedores disponiveis |
| GET/POST | `/provider`, `/auth/{id}` | status e credenciais dos provedores |
| GET/POST | `/workflow` | pipelines |
| POST | `/workflow/{id}/run` | dispara um run |
| POST | `/wfrun/{runId}/cancel` | cancela um run |
| POST | `/wfrun/{runId}/resume` | retoma um run |
| GET/POST | `/cronjob` | tarefas agendadas |
| POST | `/cronjob/{id}/run` | roda uma tarefa agora |
| GET | `/memory`, `/usage`, `/skills`, `/plugins`, `/mcp` | listagens |

As rotas de `/cronjob` so sao registradas quando `CronjobStore` e `CronjobScheduler`
estao preenchidos no `Dependencies`; sem eles o cronjob fica desligado.

## Testes

```bash
cd server
go test ./...
```

## Convencoes

- Todo arquivo em UTF-8.
- `internal/sso` foi removido: nao ha login corporativo neste fork.
- `internal/flags` e um stub que responde `true` para tudo.

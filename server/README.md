# ghost-server

Backend em Go do Shadow. Fala com os provedores de IA, executa ferramentas, guarda sessoes e mensagens em SQLite e entrega tudo por HTTP + SSE na porta `4080`.

## Rodando

O launcher (`start.ps1`, `start.cmd` ou `scripts/launch.sh`) sobe o servidor sozinho. Para depurar o backend isolado:

```bash
cd server
go run ./cmd/ghost-server --port 4080
```

O ponto de entrada e `cmd/ghost-server/main.go`, com `adapters.go` (ligacao entre os pacotes e a struct `Dependencies` do `router.go`) e `signals_unix.go` / `signals_windows.go` (encerramento limpo por plataforma).

> **Autenticacao:** o servidor **nao sobe** sem `GHOST_AUTH_TOKEN`. O launcher gera um bootstrap aleatorio e o passa por essa variavel; para rodar sem token em desenvolvimento, use `--insecure-no-auth` (a API fica aberta a qualquer processo local).

## Estrutura

```
server/
├── cmd/ghost-server/        main, adapters, signals por plataforma
├── defaults/                arquivos semeados no primeiro start
└── internal/
    ├── api/                 router, handlers, SSE hub, middleware, AGENT-CREATOR.md
    ├── engine/              loop agentico, compactacao, permissoes
    ├── provider/            Copilot, OpenAI, Anthropic, Gemini, Ollama, OpenRouter, Arena
    ├── session/             store SQLite
    ├── tool/                ferramentas nativas
    ├── workflow/            pipelines multiagente
    ├── cronjob/             tarefas agendadas (robfig/cron)
    ├── mcp/                 cliente MCP (JSON-RPC 2.0 sobre stdio)
    ├── plugin/              plugins e seus eventos
    ├── skills/              pacotes de conhecimento
    ├── agents/              presets de agentes
    ├── heartbeat/           despertar proativo do agente
    ├── cortex/              memoria de longo prazo
    ├── auth/                rotacao de token
    ├── secrets/             cofre de credenciais
    ├── audit/               trilha de auditoria
    ├── telemetry/           metricas de uso
    ├── ollamactl/           ciclo de vida do Ollama
    ├── imageutil/           compressao de imagem
    ├── httputil/            helpers HTTP
    ├── config/              configuracao
    └── flags/               feature flags (stub: tudo ligado)
```

## Autenticacao

O middleware `TokenAuthMiddleware` exige um Bearer rotativo em tudo, menos em duas rotas:

| Rota isenta | Por que |
|---|---|
| `POST /auth/token` | troca o bootstrap (`GHOST_AUTH_TOKEN`) pelo token rotativo |
| `GET /healthz` | sonda de liveness do launcher |

O token e HMAC-assinado e vale por uma janela de 30 segundos, com a janela anterior ainda aceita. `GET /event` aceita o token tambem por `?token=`, porque um `EventSource` nativo nao manda header; o cliente web usa `fetch` e manda o header. O bootstrap expira em `SHADOW_BOOTSTRAP_TTL` (padrao `12h`).

## Rotas principais

| Metodo | Rota | O que faz |
|---|---|---|
| GET | `/healthz` | health check (isenta de token) |
| POST | `/auth/token` | troca o bootstrap pelo token rotativo (isenta de token) |
| GET | `/event` | stream SSE de eventos |
| GET/POST | `/session` | lista e cria sessoes |
| GET/PATCH/DELETE | `/session/{id}` | le, edita e apaga uma sessao |
| GET | `/session/{id}/message` | mensagens da sessao |
| POST | `/session/{id}/prompt_async` | manda um prompt (resposta por SSE) |
| POST | `/session/{id}/abort` | aborta a execucao |
| POST | `/session/{id}/compact` | compacta o contexto |
| POST | `/session/{id}/fork` | bifurca a sessao |
| GET/POST | `/agent` | lista e cria agentes |
| POST | `/agent/generate` | gera um agente a partir de uma descricao (usa o `AGENT-CREATOR.md`) |
| GET/PATCH/DELETE | `/agent/{id}` | le, edita e apaga um agente |
| GET | `/agent/presets` | presets de agentes |
| GET/PUT/PATCH | `/config` | configuracao |
| GET | `/config/providers` | provedores disponiveis |
| GET | `/provider` | status dos provedores |
| GET | `/provider/auth` | credenciais configuradas |
| POST/DELETE | `/auth/{id}` | grava e remove a credencial de um provedor |
| POST | `/provider/ollama/start`, `/provider/ollama/stop` | ciclo de vida do Ollama |
| POST | `/arena/run` | roda a comparacao entre modelos |
| GET/POST | `/workflow` | pipelines |
| POST | `/workflow/{id}/run` | dispara um run |
| POST | `/wfrun/{runId}/cancel` | cancela um run |
| POST | `/wfrun/{runId}/resume` | retoma um run |
| GET/POST | `/cronjob` | tarefas agendadas |
| POST | `/cronjob/{id}/run` | roda uma tarefa agora |
| GET | `/heartbeat/status`, `/heartbeat/history` | estado e historico do heartbeat |
| GET | `/setup/status`, `/setup/dependencies` | estado do setup e dependencias do sistema |
| POST | `/setup/dependencies/install` | instala dependencias faltantes |
| GET | `/memory`, `/usage`, `/skills`, `/plugins`, `/mcp`, `/plans` | listagens |

As rotas de `/cronjob` so sao registradas quando `CronjobStore` e `CronjobScheduler` estao preenchidos no `Dependencies`; sem eles o cronjob fica desligado.

## Testes

```bash
cd server
go test ./...
```

## Convencoes

- Todo arquivo em UTF-8.
- `internal/flags` e um stub que responde `true` para tudo.

# wolf-server

Go backend for the Wolf desktop app. Provides LLM integration, tool execution, session management, and SSE streaming. Replaces the external `opencode` binary as a drop-in backend with an API-compatible interface.

## Quick Start

```bash
cd wolf-server
go build -o bin/wolf-server ./cmd/wolf-server/
./bin/wolf-server --port 4078 --dir ~/.wolf
```

The Electron main process starts wolf-server automatically. Manual startup is only needed for development/debugging.

## Architecture

```
wolf-server/
├── cmd/wolf-server/main.go      # Entry point (--port, --dir flags)
└── internal/
    ├── api/                     # HTTP router (22 routes), SSE hub, handlers, middleware, debug UI
    ├── engine/                  # Agentic loop (50 iterations), compaction, permissions, context
    ├── provider/                # LLM providers (Copilot primary, OpenAI, Anthropic)
    ├── session/                 # SQLite store (4 tables), data models
    ├── tool/                    # 10 native tools + StreamingTool interface
    ├── auth/                    # GitHub Device Flow OAuth
    ├── config/                  # opencode.json loading
    └── mcp/                     # MCP client/manager (JSON-RPC 2.0 over stdio)
```

## API

### REST Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/health` | Health check |
| GET | `/event` | SSE stream (requires `x-opencode-directory` header) |
| GET | `/session` | List sessions |
| POST | `/session` | Create session |
| GET | `/session/{id}/message` | Get messages with parts |
| POST | `/session/{id}/prompt_async` | Send prompt (returns 204) |
| POST | `/session/{id}/abort` | Abort generation |
| PATCH | `/session/{id}` | Update session (title) |
| DELETE | `/session/{id}` | Delete session |
| GET | `/provider` | List providers + models |
| GET | `/config/providers` | Provider config |
| GET | `/mcp` | List MCP servers |
| POST | `/mcp/{key}/toggle` | Enable/disable MCP server |
| POST | `/mcp/{key}/restart` | Restart MCP server |
| POST | `/question/{id}/reply` | Answer question |
| POST | `/question/{id}/reject` | Reject question |
| POST | `/provider/{id}/oauth/authorize` | Start Device Flow OAuth |
| POST | `/provider/{id}/oauth/callback` | Complete OAuth |
| DELETE | `/auth/{id}` | Delete auth credentials |

### SSE Events

All events are sent as `data: {json}\n\n` on the `GET /event` endpoint.

| Event Type | When | Key Fields |
|------------|------|------------|
| `message.part.updated` | Streaming content | `properties.part` (see Part Types below) |
| `message.updated` | Message created/finished | `properties.info.finish` ("stop", "tool_calls", "") |
| `session.busy` | Prompt started | `properties.sessionID` |
| `session.idle` | Prompt finished | `properties.sessionID` |
| `error` | Error occurred | `properties.error` |

### Part Types

Parts are the content units inside messages. Each has a `type` field:

| Type | Description | Key Fields |
|------|-------------|------------|
| `text` | Visible response text | `text` (accumulated), `delta` (in SSE) |
| `reasoning` | Thinking/reasoning tokens | `text` (accumulated), `delta` (in SSE) |
| `tool` | Tool invocation | `tool` (name), `state.status` (pending/running/done/error) |
| `step-start` | Agentic iteration started | (structural marker) |
| `step-finish` | Agentic iteration ended | `reason` ("stop" or "tool_calls") |

## Streaming Pipeline

```
Copilot API (SSE) → Provider → Engine → SSE Hub → Client
```

See [docs/streaming.md](../docs/streaming.md) for the full pipeline documentation.

### Key Design Decision: Reasoning Classification

Wolf-server classifies text vs reasoning **at the provider layer**, not at the client. The Copilot API provides `delta.reasoning_text` as a separate field from `delta.content`. Wolf-server maps these to distinct part types:

- `delta.content` → `type: "text"` (visible output)
- `delta.reasoning_text` → `type: "reasoning"` (thinking)

This differs from the original opencode backend, which sends everything as `type: "text"` and relies on client-side heuristics (`_inStep` flag). See [docs/streaming.md](../docs/streaming.md) for details.

## Provider: GitHub Copilot

The primary (and recommended) LLM provider.

- **Endpoint:** `https://api.githubcopilot.com/chat/completions`
- **Auth:** `gho_*` OAuth token as `Bearer` (no token exchange needed)
- **Streaming:** SSE with `stream: true`
- **Thinking:** `reasoning_effort` parameter ("low", "medium", "high")
- **Thinking tokens:** arrive as `delta.reasoning_text` (NOT `reasoning_content`)

### Token Discovery

1. `GITHUB_TOKEN` env var (development)
2. `~/.wolf/auth.json` (production — the only persisted source)

### Dynamic Models

Models are fetched dynamically from `https://api.githubcopilot.com/models`:
- Cached for 30 minutes
- Filtered by `tool_calls=true`, `model_picker_enabled=true`, `policy.state=enabled`
- Deduplicated
- `adaptive_thinking=true` generates thinking variants (low/medium/high)

## Tools

| Tool | Description | Notes |
|------|-------------|-------|
| `bash` | Shell command execution | StreamingTool: 200ms throttled progress, 120s timeout |
| `read` | File read with offset/limit, line numbers | |
| `write` | File write, creates directories | |
| `edit` | String replacement with uniqueness check | |
| `glob` | File pattern matching (doublestar) | |
| `grep` | Content search via ripgrep | |
| `webfetch` | HTTP fetch with HTML-to-Markdown conversion | |
| `question` | Ask user questions (blocks until answered) | Interactive, renders in UI |
| `task` | Sub-agent delegation (spawns new engine instance) | |
| `todo` | Todo list management per session | |

### StreamingTool Interface

Tools implementing `StreamingTool` (currently `bash`) can emit progress during execution. The engine creates per-tool-call progress callbacks that emit intermediate `running` SSE events with partial output (200ms throttle).

## Configuration

| Setting | Value |
|---------|-------|
| Port | 4078 (default) |
| Data directory | `~/.wolf` |
| Database | `~/.wolf/wolf.db` (SQLite) |
| Auth | `~/.wolf/auth.json` |
| MCP config | `~/.wolf/opencode.json` |
| System prompt | `~/.wolf/AGENTS.md` |
| Max agentic iterations | 50 |
| Compaction threshold | 80% context window |
| SSE channel buffer | 256 events |

## SQLite Schema

4 tables: `sessions`, `messages`, `parts`, `permissions`.

```sql
CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    parent_id TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE messages (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    role TEXT NOT NULL,
    finish TEXT,
    tokens_input INTEGER,
    tokens_output INTEGER,
    tokens_reasoning INTEGER,
    tokens_cache_read INTEGER,
    tokens_cache_write INTEGER,
    cost REAL,
    is_summary BOOLEAN DEFAULT FALSE,
    agent TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE parts (
    id TEXT PRIMARY KEY,
    message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    session_id TEXT NOT NULL,
    type TEXT NOT NULL,
    text TEXT,
    synthetic BOOLEAN DEFAULT FALSE,
    tool_name TEXT,
    tool_status TEXT,
    tool_input TEXT,
    tool_title TEXT,
    tool_output TEXT,
    sort_order INTEGER
);

CREATE TABLE permissions (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    tool TEXT NOT NULL,
    input TEXT,
    response TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
```

## Tests

```bash
go test ./...                    # Unit tests
./tests/curl_tests.sh            # Smoke tests (requires running server)
```

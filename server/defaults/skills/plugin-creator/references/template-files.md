# Template Files — Plugin Shadow

Conteúdo completo de cada arquivo do template oficial. Use como referência pra criar plugins do zero.

## plugin.json

```json
{
  "id": "meu-plugin",
  "name": "Meu Plugin",
  "version": "0.1.0",
  "description": "Descrição do plugin",
  "icon": "icon.svg",
  "author": "meu-time",
  "homepage": "https://github.com/Kear07/meu-plugin",
  "renderMode": "sidebar",
  "allowModeSwitch": true,
  "sidebar": {
    "width": 400,
    "minWidth": 300,
    "maxWidth": 600,
    "side": "right"
  },
  "window": {
    "width": 500,
    "height": 700,
    "position": "right"
  },
  "entry": "dist/index.html",
  "mcp": {
    "entry": "build/mcp-server.js",
    "transport": "http",
    "port": 0,
    "autoRegister": true,
    "includes": ["build/"]
  },
  "assets": [],
  "permissions": ["filesystem", "network"],
  "agentInstructions": "This plugin provides tools via MCP. The host auto-registers available tools — no manual discovery needed.",
  "settings": [
    {
      "key": "renderMode",
      "type": "select",
      "label": "Modo de exibição",
      "description": "Como o plugin é exibido no app",
      "default": "sidebar",
      "options": [
        { "label": "Sidebar", "value": "sidebar" },
        { "label": "Janela", "value": "window" }
      ]
    }
  ],
  "update": {
    "type": "github",
    "source": "Kear07/meu-plugin",
    "channel": "latest"
  }
}
```

### Campos do plugin.json

| Campo | Tipo | Obrigatório | Descrição |
|-------|------|:-----------:|-----------|
| `id` | string | ✅ | Identificador único (kebab-case) |
| `name` | string | ✅ | Nome de exibição |
| `version` | string | ✅ | Semver `X.Y.Z` |
| `entry` | string | — | Path da UI (`dist/index.html`) |
| `icon` | string | — | Path do ícone SVG |
| `mcp.entry` | string | — | Path do MCP server (`build/mcp-server.js`) |
| `mcp.transport` | string | — | `"http"` ou `"stdio"` |
| `mcp.port` | number | — | Porta fixa (`0` = aleatória) |
| `mcp.includes` | string[] | — | Dirs extras pro zip (ex: `["build/"]`) |
| `mcp.autoRegister` | boolean | — | Host registra tools automaticamente |
| `renderMode` | string | — | `"sidebar"` ou `"window"` |
| `allowModeSwitch` | boolean | — | Permite trocar entre sidebar/window |
| `assets` | string[] | — | Dirs de assets extras |
| `binaries` | object | — | Binários por plataforma |
| `settings` | array | — | Configurações pro usuário |
| `permissions` | string[] | — | Permissões requeridas |
| `agentInstructions` | string | — | Instruções pro agente AI sobre o plugin |

## package.json

```json
{
  "name": "meu-plugin",
  "version": "0.1.0",
  "description": "Descrição do plugin",
  "private": true,
  "type": "commonjs",
  "main": "build/mcp-server.js",
  "scripts": {
    "build": "tsc && vite build",
    "build:server": "tsc",
    "build:ui": "vite build",
    "start": "node build/mcp-server.js",
    "start:dev": "npx tsx src/mcp-server.ts --port 3939",
    "dev:ui": "vite dev",
    "test": "npx tsx --test test/*.test.ts",
    "typecheck": "tsc --noEmit && tsc --noEmit -p tsconfig.ui.json"
  },
  "devDependencies": {
    "@tailwindcss/vite": "^4.2.2",
    "@types/node": "^22.0.0",
    "@types/react": "^19.0.0",
    "@types/react-dom": "^19.0.0",
    "@vitejs/plugin-react": "^4.4.0",
    "react": "^19.0.0",
    "react-dom": "^19.0.0",
    "tailwindcss": "^4.2.2",
    "tsx": "^4.19.0",
    "typescript": "^5.7.0",
    "vite": "^6.0.0",
    "vite-plugin-singlefile": "^2.0.3"
  },
  "engines": { "node": ">=20.0.0" },
  "license": "UNLICENSED"
}
```

**Notas:**
- `type: "commonjs"` — o server compila pra CommonJS (tsc)
- React e React DOM ficam em `devDependencies` — são bundlados pelo Vite no build
- Zero `dependencies` — o server roda sem node_modules

## Makefile

```makefile
.PHONY: build build-server build-ui test test-watch lint setup clean start start-dev dev-ui help typecheck build-zip

PLUGIN_ID := $(shell node -p "try{const d=require('./plugin.json');/^\w/.test(d.id)?d.id:'my-plugin'}catch(e){'my-plugin'}" 2>/dev/null || echo my-plugin)
VERSION := $(shell node -p "try{const d=require('./plugin.json');/^\d/.test(d.version)?d.version:'0.1.0'}catch(e){'0.1.0'}" 2>/dev/null || echo 0.1.0)

help: ## Mostra esta ajuda
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-18s\033[0m %s\n", $$1, $$2}'

setup: ## Instala dependências
	@npm install --no-fund --no-audit 2>/dev/null || echo "⚠️  npm install skipped"

build: build-server build-ui ## Compila tudo (server + UI)

build-server: ## Compila MCP server (TypeScript → JavaScript)
	@npx tsc

build-ui: ## Compila sidebar UI (React → dist/)
	@npx vite build

test: ## Roda testes
	@npx tsx --test test/*.test.ts

test-watch: ## Roda testes em watch mode
	@npx tsx --test --watch test/*.test.ts

typecheck: ## Verifica tipos (server + UI)
	@npx tsc --noEmit
	@npx tsc --noEmit -p tsconfig.ui.json

lint: typecheck ## Alias para typecheck

start: build-server ## Inicia MCP server (porta aleatória)
	@node build/mcp-server.js

start-dev: ## Inicia MCP server na porta 3939 (tsx, sem build)
	@npx tsx src/mcp-server.ts --port 3939

dev-ui: ## Inicia UI dev server (Vite HMR)
	@npx vite dev

build-zip: build ## Empacota plugin para distribuição
	@zip -r $(PLUGIN_ID)-v$(VERSION).zip plugin.json build/ icon.svg README.md dist/
	@echo "✅ $(PLUGIN_ID)-v$(VERSION).zip"

clean: ## Remove artefatos temporários
	@rm -rf build/ dist/ *.zip tmp/ .cache/ node_modules/
	@echo "✅ Clean"
```

## tsconfig.json (Server)

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "commonjs",
    "moduleResolution": "node",
    "lib": ["ES2022"],
    "outDir": "./build",
    "rootDir": "./src",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "resolveJsonModule": true,
    "declaration": false,
    "sourceMap": false,
    "noUnusedLocals": false,
    "noUnusedParameters": false
  },
  "include": ["src/**/*.ts"],
  "exclude": ["node_modules", "build", "dist", "test"]
}
```

## tsconfig.ui.json (UI)

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "jsx": "react-jsx",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "forceConsistentCasingInFileNames": true,
    "noEmit": true
  },
  "include": ["ui/**/*.ts", "ui/**/*.tsx", "vite.config.ts"]
}
```

## vite.config.ts

```typescript
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  root: 'ui',
  plugins: [
    react(),
    tailwindcss(),
    viteSingleFile(),
  ],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
  },
});
```

**Notas:**
- `root: 'ui'` — Vite roda a partir do diretório `ui/`
- `outDir: '../dist'` — output sobe um nível pra ficar na raiz
- `viteSingleFile()` — embute todo JS/CSS inline no HTML (sem assets externos)

## .moonlight.yaml (CI Tekton)

```yaml
sonar:
  enabled: false

build:
  enabled: true

steps:
  - name: install-deps
    image: 289208114389.dkr.ecr.us-east-1.amazonaws.com/node:22-slim
    commands:
      - npm ci --no-fund --no-audit

  - name: typecheck
    image: 289208114389.dkr.ecr.us-east-1.amazonaws.com/node:22-slim
    commands:
      - npx tsc --noEmit
      - npx tsc --noEmit -p tsconfig.ui.json

  - name: unit-tests
    image: 289208114389.dkr.ecr.us-east-1.amazonaws.com/node:22-slim
    commands:
      - npx tsx --test test/*.test.ts

  - name: build
    image: 289208114389.dkr.ecr.us-east-1.amazonaws.com/node:22-slim
    commands:
      - npx tsc
      - npx vite build
```

## src/types.ts

```typescript
// ─── Plugin ──────────────────────────────────────────
export interface PluginMeta {
  id: string;
  name: string;
  version: string;
}

// ─── Sessions ────────────────────────────────────────
export interface Session {
  created: number;
  lastSeen: number;
}

// ─── Tools ───────────────────────────────────────────
export interface ToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, { type: string; description: string }>;
    required: string[];
  };
}

export interface ToolContext {
  sessionId: string;
  pluginDir: string;
  ghostHostUrl: string;
}

export interface ToolContent { type: 'text'; text: string; }

export interface ToolResult {
  content: ToolContent[];
  isError?: boolean;
}

export type ToolHandler = (args: Record<string, unknown>, ctx: ToolContext) => Promise<ToolResult>;

// ─── Resources ───────────────────────────────────────
export interface ResourceDefinition {
  uri: string;
  name: string;
  description: string;
  mimeType: string;
}

export interface ResourceResult { text: string; }
export type ResourceHandler = () => Promise<ResourceResult>;

// ─── JSON-RPC ────────────────────────────────────────
export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: number | string | null;
  result?: unknown;
  error?: { code: number; message: string };
}

// ─── Config ──────────────────────────────────────────
export interface AppConfig {
  pluginDir: string;
  ghostHostUrl: string;
  defaultPort: number;
  pluginMeta: PluginMeta;
}
```

## src/config.ts

```typescript
import fs from 'node:fs';
import path from 'node:path';
import type { AppConfig, PluginMeta } from './types.js';

export function loadConfig(): AppConfig {
  const pluginDir = process.env.PLUGIN_DIR || path.resolve(__dirname, '..');
  const ghostHostUrl = process.env.GHOST_HOST_URL || 'http://localhost:4071';
  const defaultPort = parseInt(process.env.PLUGIN_MCP_PORT || '0', 10);

  let pluginMeta: PluginMeta = { id: 'my-plugin', name: 'My Plugin', version: '0.1.0' };
  try {
    pluginMeta = JSON.parse(fs.readFileSync(path.join(pluginDir, 'plugin.json'), 'utf8'));
  } catch {}

  return { pluginDir, ghostHostUrl, defaultPort, pluginMeta };
}

export function parseArgs(defaultPort: number): { port: number } {
  const args = process.argv.slice(2);
  let port = defaultPort;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--port' && args[i + 1]) {
      port = parseInt(args[i + 1], 10);
    }
  }
  return { port };
}
```

## src/tools.ts

```typescript
import type { PluginMeta, ToolDefinition, ToolHandler, ToolContext } from './types.js';

export const TOOLS: ToolDefinition[] = [
  {
    name: 'hello',
    description: 'Returns a greeting message. Use this to verify the plugin is working.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Name to greet. Defaults to "World".' },
      },
      required: [],
    },
  },
  {
    name: 'echo',
    description: 'Echoes back the provided message. Useful for testing.',
    inputSchema: {
      type: 'object',
      properties: {
        message: { type: 'string', description: 'The message to echo back.' },
      },
      required: ['message'],
    },
  },
  {
    name: 'get_plugin_info',
    description: 'Returns metadata about this plugin (id, name, version).',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
    },
  },
];

export function createToolHandlers(pluginMeta: PluginMeta): Record<string, ToolHandler> {
  return {
    hello: async (args, _ctx) => {
      const name = (args.name as string) || 'World';
      return { content: [{ type: 'text', text: `Hello, ${name}! 👋 Plugin is working.` }] };
    },

    echo: async (args, _ctx) => {
      return { content: [{ type: 'text', text: args.message as string }] };
    },

    get_plugin_info: async (_args, ctx) => {
      const info = {
        id: pluginMeta.id, name: pluginMeta.name, version: pluginMeta.version,
        pluginDir: ctx.pluginDir, nodeVersion: process.version,
      };
      return { content: [{ type: 'text', text: JSON.stringify(info, null, 2) }] };
    },
  };
}
```

## src/sessions.ts

```typescript
import crypto from 'node:crypto';
import http from 'node:http';
import type { Session } from './types.js';

interface SessionManagerOptions {
  ttlMs?: number;
  cleanupIntervalMs?: number;
  maxSessions?: number;
}

export interface SessionManager {
  getOrCreate(req: http.IncomingMessage): string;
  delete(sessionId: string): boolean;
  destroy(): void;
}

export function createSessionManager(options: SessionManagerOptions = {}): SessionManager {
  const ttlMs = options.ttlMs ?? 1000 * 60 * 60;
  const cleanupIntervalMs = options.cleanupIntervalMs ?? 1000 * 60 * 5;
  const maxSessions = options.maxSessions ?? 100;
  const sessions = new Map<string, Session>();

  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [sid, s] of sessions) {
      if (now - s.lastSeen > ttlMs) sessions.delete(sid);
    }
  }, cleanupIntervalMs);
  if (typeof cleanupTimer.unref === 'function') cleanupTimer.unref();

  function getOrCreate(req: http.IncomingMessage): string {
    let sid = req.headers['mcp-session-id'] as string | undefined;
    const now = Date.now();
    if (sid && sessions.has(sid)) { sessions.get(sid)!.lastSeen = now; return sid; }
    sid = crypto.randomUUID();
    sessions.set(sid, { created: now, lastSeen: now });
    if (sessions.size > maxSessions) {
      let oldestKey: string | null = null, oldestTime = Infinity;
      for (const [key, s] of sessions) {
        if (s.lastSeen < oldestTime) { oldestTime = s.lastSeen; oldestKey = key; }
      }
      if (oldestKey) sessions.delete(oldestKey);
    }
    return sid;
  }

  return {
    getOrCreate,
    delete: (sessionId: string) => sessions.delete(sessionId),
    destroy: () => clearInterval(cleanupTimer),
  };
}
```

## src/resources.ts

```typescript
import type { ResourceDefinition, ResourceHandler } from './types.js';

export const RESOURCES: ResourceDefinition[] = [
  // { uri: 'my-plugin://config', name: 'Plugin Config', description: '...', mimeType: 'application/json' },
];

export const resourceHandlers: Record<string, ResourceHandler> = {
  // 'my-plugin://config': async () => ({ text: JSON.stringify({ configured: true }, null, 2) }),
};
```

## src/mcp-handler.ts

```typescript
import type { PluginMeta, ToolDefinition, ToolHandler, ToolContext, ResourceDefinition, ResourceHandler, JsonRpcResponse } from './types.js';

export interface McpHandlerDeps {
  pluginMeta: PluginMeta;
  pluginDir: string;
  ghostHostUrl: string;
  tools: ToolDefinition[];
  toolHandlers: Record<string, ToolHandler>;
  resources: ResourceDefinition[];
  resourceHandlers: Record<string, ResourceHandler>;
}

export type McpMessageHandler = (msg: unknown, sessionId: string) => Promise<JsonRpcResponse | null>;

export function createMcpHandler(deps: McpHandlerDeps): McpMessageHandler {
  const { pluginMeta, pluginDir, ghostHostUrl, tools, toolHandlers, resources, resourceHandlers } = deps;

  return async function handleJsonRpc(msg: unknown, sessionId: string): Promise<JsonRpcResponse | null> {
    if (msg === null || typeof msg !== 'object' || Array.isArray(msg)) {
      return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } };
    }

    const request = msg as Record<string, unknown>;
    const { method, params, id } = request;
    const hasId = Object.prototype.hasOwnProperty.call(request, 'id');

    if (request.jsonrpc !== '2.0' || typeof method !== 'string') {
      return { jsonrpc: '2.0', id: hasId ? (id as number | string | null) : null, error: { code: -32600, message: 'Invalid Request' } };
    }

    const requestId = hasId ? ((id as number | string | null) ?? null) : null;
    const requestParams = (params as Record<string, unknown>) || {};
    const isNotification = !hasId;

    const ok = (result: unknown): JsonRpcResponse | null =>
      isNotification ? null : { jsonrpc: '2.0', id: requestId, result };
    const err = (code: number, message: string): JsonRpcResponse | null =>
      isNotification ? null : { jsonrpc: '2.0', id: requestId, error: { code, message } };

    switch (method) {
      case 'initialize':
        return ok({
          protocolVersion: '2024-11-05',
          serverInfo: { name: pluginMeta.id, version: pluginMeta.version },
          capabilities: {
            tools: { listChanged: false },
            resources: resources.length > 0 ? { listChanged: false } : undefined,
          },
        });
      case 'ping': return ok({});
      case 'tools/list': return ok({ tools });
      case 'tools/call': {
        const toolName = (requestParams.name as string) || '';
        const toolArgs = (requestParams.arguments as Record<string, unknown>) || {};
        const handler = toolHandlers[toolName];
        if (!handler) return err(-32601, `Unknown tool: ${toolName}`);
        const ctx: ToolContext = { sessionId, pluginDir, ghostHostUrl };
        try { return ok(await handler(toolArgs, ctx)); }
        catch (e) { return ok({ content: [{ type: 'text', text: `Error: ${(e as Error).message}` }], isError: true }); }
      }
      case 'resources/list': return ok({ resources });
      case 'resources/read': {
        const uri = (requestParams.uri as string) || '';
        const handler = resourceHandlers[uri];
        if (!handler) return err(-32601, `Unknown resource: ${uri}`);
        try { return ok({ contents: [{ uri, ...await handler() }] }); }
        catch (e) { return err(-32603, (e as Error).message); }
      }
      default: return err(-32601, `Method not found: ${method}`);
    }
  };
}
```

## src/router.ts

```typescript
import http from 'node:http';
import type { PluginMeta, JsonRpcResponse } from './types.js';
import type { SessionManager } from './sessions.js';
import type { McpMessageHandler } from './mcp-handler.js';

export interface RouterDeps {
  pluginMeta: PluginMeta;
  sessionManager: SessionManager;
  handleMessage: McpMessageHandler;
}

export function createServer(deps: RouterDeps): http.Server {
  const { pluginMeta, sessionManager, handleMessage } = deps;

  return http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, mcp-session-id');
    res.setHeader('Access-Control-Expose-Headers', 'mcp-session-id');

    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

    const url = new URL(req.url || '/', `http://${req.headers.host}`);

    if (url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ status: 'ok', plugin: pluginMeta.id, version: pluginMeta.version, uptime: process.uptime() }));
    }

    if (url.pathname === '/mcp') {
      if (req.method === 'GET') {
        const sessionId = sessionManager.getOrCreate(req);
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'Connection': 'keep-alive', 'mcp-session-id': sessionId });
        res.write(`data: ${JSON.stringify({ type: 'session', sessionId })}\n\n`);
        const keepAlive = setInterval(() => res.write(': ping\n\n'), 30000);
        req.on('close', () => clearInterval(keepAlive));
        return;
      }

      if (req.method === 'DELETE') {
        const sid = req.headers['mcp-session-id'] as string | undefined;
        if (sid) sessionManager.delete(sid);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ deleted: !!sid }));
      }

      if (req.method === 'POST') {
        const sessionId = sessionManager.getOrCreate(req);
        let body = '';
        for await (const chunk of req) body += chunk;

        let parsed: unknown;
        try { parsed = JSON.parse(body); }
        catch { res.writeHead(400, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })); }

        const isBatch = Array.isArray(parsed);
        const messages: unknown[] = isBatch ? (parsed as unknown[]) : [parsed];

        if (isBatch && messages.length === 0) {
          res.writeHead(400, { 'Content-Type': 'application/json', 'mcp-session-id': sessionId });
          return res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } }));
        }

        const responses: JsonRpcResponse[] = [];
        for (const msg of messages) {
          const response = await handleMessage(msg, sessionId);
          if (response) responses.push(response);
        }

        if (responses.length === 0) { res.writeHead(204, { 'mcp-session-id': sessionId }); return res.end(); }

        res.writeHead(200, { 'Content-Type': 'application/json', 'mcp-session-id': sessionId });
        return res.end(JSON.stringify(isBatch ? responses : responses[0]));
      }
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Not found' }));
  });
}
```

## src/mcp-server.ts (Composition Root)

```typescript
'use strict';

import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, parseArgs } from './config.js';
import { createSessionManager } from './sessions.js';
import { TOOLS, createToolHandlers } from './tools.js';
import { RESOURCES, resourceHandlers } from './resources.js';
import { createMcpHandler } from './mcp-handler.js';
import { createServer } from './router.js';

const config = loadConfig();
const { port: requestedPort } = parseArgs(config.defaultPort);
const sessionManager = createSessionManager();
const toolHandlers = createToolHandlers(config.pluginMeta);

const handleMessage = createMcpHandler({
  pluginMeta: config.pluginMeta,
  pluginDir: config.pluginDir,
  ghostHostUrl: config.ghostHostUrl,
  tools: TOOLS,
  toolHandlers,
  resources: RESOURCES,
  resourceHandlers,
});

const server = createServer({ pluginMeta: config.pluginMeta, sessionManager, handleMessage });

server.listen(requestedPort, '127.0.0.1', () => {
  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : requestedPort;
  try { fs.writeFileSync(path.join(config.pluginDir, '.mcp-port'), String(actualPort)); } catch {}
  console.log(`port ${actualPort}`);
  console.error(`[${config.pluginMeta.id}] MCP server listening on http://127.0.0.1:${actualPort}/mcp`);
});

function shutdown() {
  try { fs.unlinkSync(path.join(config.pluginDir, '.mcp-port')); } catch {}
  sessionManager.destroy();
  server.close(() => process.exit(0));
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
```

## ui/index.html

```html
<!DOCTYPE html>
<html lang="pt-BR">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Plugin</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="./main.tsx"></script>
  </body>
</html>
```

## ui/main.tsx

```tsx
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
```

## ui/env.d.ts

```typescript
/// <reference types="vite/client" />

declare module '*.module.css' {
  const classes: Record<string, string>;
  export default classes;
}
```

## Exemplo de teste: test/tools.test.ts

```typescript
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { TOOLS, createToolHandlers } from '../src/tools.js';
import type { ToolContext } from '../src/types.js';

const META = { id: 'test-plugin', name: 'Test Plugin', version: '2.0.0' };
const CTX: ToolContext = { sessionId: 'sess-1', pluginDir: '/tmp/plugin', ghostHostUrl: 'http://localhost:4071' };

describe('Tools', () => {
  describe('Definições', () => {
    it('deve ter pelo menos 3 tools definidas', () => {
      assert.ok(TOOLS.length >= 3);
    });

    it('todas as tools devem ter name, description e inputSchema', () => {
      for (const tool of TOOLS) {
        assert.ok(tool.name);
        assert.ok(tool.description);
        assert.ok(tool.inputSchema);
        assert.equal(tool.inputSchema.type, 'object');
      }
    });

    it('nomes das tools devem ser snake_case', () => {
      for (const tool of TOOLS) {
        assert.match(tool.name, /^[a-z][a-z0-9_]*$/);
      }
    });
  });

  describe('Handlers', () => {
    const handlers = createToolHandlers(META);

    it('deve ter handler para cada tool definida', () => {
      for (const tool of TOOLS) {
        assert.ok(handlers[tool.name]);
      }
    });

    it('hello retorna saudação', async () => {
      const result = await handlers.hello({ name: 'Bob' }, CTX);
      assert.ok(result.content[0].text.includes('Bob'));
    });

    it('echo retorna mensagem exata', async () => {
      const result = await handlers.echo({ message: 'test' }, CTX);
      assert.equal(result.content[0].text, 'test');
    });

    it('get_plugin_info retorna metadados', async () => {
      const result = await handlers.get_plugin_info({}, CTX);
      const info = JSON.parse(result.content[0].text);
      assert.equal(info.id, 'test-plugin');
    });
  });
});
```

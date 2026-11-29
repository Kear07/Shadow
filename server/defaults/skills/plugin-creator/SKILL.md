---
name: "Plugin Creator"
description: "Cria plugins Shadow do zero usando o template oficial TypeScript + React 19 + Tailwind v4. Gera MCP server modular (8 módulos, zero deps runtime, JSON-RPC 2.0 sobre HTTP), sidebar UI com design system do Shadow (dark/light, tokens CSS, vite-plugin-singlefile), testes unitários (node:test), Makefile, e plugin.json validado contra pipelines Tekton (PR + publish S3). Cobre: criar tools MCP, comunicação host (ghost:plugin-ready/ghost:theme), CSS Cascade Layers, armadilha mcp.includes, validação local da pipeline, e deploy via Moonlight. Triggers: criar plugin, novo plugin, plugin Shadow, mcp server, mcp tool, sidebar plugin, template plugin, moonlight plugin, plugin.json, ghost bridge."
activation: auto
metadata:
  author: core-mobile
  version: "1.0.0"
  category: development
  tags: plugin,mcp,template,react,tailwind,typescript,Shadow,moonlight,tekton,sidebar
allowed-tools:
  - bash
  - read
  - write
  - edit
  - glob
  - grep
---

# Plugin Creator — Shadow

Skill para criar plugins Shadow usando o template oficial TypeScript.

## Arquitetura de um Plugin

```
┌──────────────┐     ┌───────────────┐     ┌────────────────────┐
│  Sidebar UI  │────▶│  MCP Server   │────▶│  APIs externas /   │
│  React/Vite  │ SSE │  (Node.js/TS) │     │  processamento     │
│  (dist/)     │◀────│  Port: auto   │     │  local             │
└──────────────┘     └───────────────┘     └────────────────────┘
       ▲                    ▲
       │                    │
       └── Shadow ────┘
           (Host Electron)
```

1. Host faz spawn do MCP server (`build/mcp-server.js`) como child process
2. Server escolhe porta livre, escreve `.mcp-port`, printa `port {N}` no stdout
3. Host registra tools MCP via JSON-RPC 2.0 sobre HTTP
4. Sidebar UI (`dist/index.html`) carrega num iframe
5. Agente AI chama tools definidas no array `TOOLS`

## Criando um Plugin — Passo a Passo

### 1. Scaffold via Moonlight

```bash
# Opção A: criar via Moonlight CLI
moonlight create --template moonlight-template-shadow-plugin --name meu-plugin

# Opção B: clonar direto
gh repo create Kear07/meu-plugin --template Kear07/moonlight-template-shadow-plugin --clone
```

Se nenhuma das opções funcionar, crie a estrutura manualmente seguindo a referência em `references/template-files.md`.

### 2. Instalar dependências

```bash
cd meu-plugin
npm install
```

Todas as dependências são `devDependencies`. O MCP server roda com **zero deps runtime** — só Node.js built-ins.

### 3. Configurar plugin.json

Editar `plugin.json` com os dados do plugin:

```json
{
  "id": "meu-plugin",
  "name": "Meu Plugin",
  "version": "0.1.0",
  "description": "Descrição do plugin",
  "icon": "icon.svg",
  "author": "meu-time",
  "entry": "dist/index.html",
  "mcp": {
    "entry": "build/mcp-server.js",
    "transport": "http",
    "port": 0,
    "autoRegister": true,
    "includes": ["build/"]
  }
}
```

**Campos obrigatórios:** `id`, `name`, `version` (semver X.Y.Z).

**ARMADILHA `mcp.includes`:** Se o MCP server usa múltiplos módulos (require/import de arquivos irmãos), DEVE ter `"includes": ["build/"]`. Sem isso, a pipeline de publish só copia o arquivo `mcp.entry` — os módulos irmãos ficam de fora do zip. Ler `references/pipeline-validation.md` pra mais detalhes.

### 4. Criar Tools MCP

Editar `src/tools.ts`. Cada tool tem:
- **Definição** no array `TOOLS` (schema JSON pro LLM)
- **Handler** em `createToolHandlers` (implementação)

```typescript
// Adicionar ao array TOOLS:
{
  name: 'minha_tool',
  description: 'O que essa tool faz (mostrado pro agente AI)',
  inputSchema: {
    type: 'object',
    properties: {
      param1: { type: 'string', description: 'Descrição pro AI' },
    },
    required: ['param1'],
  },
}

// Adicionar ao createToolHandlers:
minha_tool: async (args, ctx) => {
  const resultado = fazerAlgo(args.param1 as string);
  return {
    content: [{ type: 'text', text: `Resultado: ${resultado}` }],
  };
},
```

**Convenções:**
- Nomes de tools: `snake_case`
- Retorno sempre: `{ content: [{ type: 'text', text: '...' }] }`
- Erros: `{ content: [{ type: 'text', text: '❌ ...' }], isError: true }`
- Factory function recebe `pluginMeta` via DI (sem imports globais de config)

### 5. Customizar a UI

A sidebar UI usa React 19 + Tailwind v4 com tokens do design system do Shadow. Ler `references/design-system.md` pra todos os tokens disponíveis.

Pontos-chave:
- Toolbar deve ter `h-[45px]` pra alinhar com a topbar do Shadow
- `useGhostBridge` hook gerencia comunicação com o host — ler `references/ghost-bridge.md`
- Build gera um único `dist/index.html` via `vite-plugin-singlefile`
- Tema dark por padrão, light via classe `.light` no `<html>`

### 6. Adicionar Testes

Testes usam `node:test` + `node:assert/strict` (zero deps de teste). Ficam em `test/`.

```typescript
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { TOOLS, createToolHandlers } from '../src/tools.js';
import type { ToolContext } from '../src/types.js';

const META = { id: 'test', name: 'Test', version: '1.0.0' };
const CTX: ToolContext = { sessionId: 's1', pluginDir: '/tmp', ghostHostUrl: 'http://localhost:4071' };

describe('Minha Tool', () => {
  const handlers = createToolHandlers(META);

  it('deve retornar resultado esperado', async () => {
    const result = await handlers.minha_tool({ param1: 'valor' }, CTX);
    assert.ok(result.content[0].text.includes('esperado'));
  });
});
```

Rodar: `make test`

### 7. Validar contra Pipeline

**ANTES de abrir PR**, rodar o script de validação que simula as **principais etapas** das pipelines Tekton (PR + Publish):

```bash
# Validação completa — simula todos os steps das pipelines
bash scripts/validate-plugin.sh

# Ou apontar pra um diretório específico
bash scripts/validate-plugin.sh /caminho/do/plugin

# Simular só a pipeline de PR
bash scripts/validate-plugin.sh --pr

# Simular só a pipeline de Publish
bash scripts/validate-plugin.sh --publish

# Gerar o zip final
bash scripts/validate-plugin.sh --zip
```

O script roda 8 steps:
1. **validate-plugin-json** — campos obrigatórios, semver
2. **install-deps** — auto-detecta npm/pnpm
3. **setup** — make setup ou npm run setup
4. **lint** — make lint ou npm run lint
5. **test** — make test > go test > npm test
6. **build-zip-validate** — npm/pnpm build (prioridade) ou make build (fallback) + valida entry points
7. **zip packaging** — monta staging, copia entry/mcp/includes/icon/extras
8. **smoke test** — extrai zip em dir limpo, roda `node build/mcp-server.js` sem node_modules

Se todos passarem: `✅ Pipeline vai passar`. Se algum falhar: `❌ Pipeline vai FALHAR`.

Detalhes completos de cada step da pipeline em `references/pipeline-validation.md`.

### 8. Testar localmente no Shadow

```bash
# Buildar (qualquer um funciona — pipeline detecta automaticamente)
npm run build     # package.json script (prioridade na pipeline)
make build        # Makefile target (fallback)

# Copiar pro diretório de plugins
cp -r . ~/\.shadow/plugins/meu-plugin/

# Reiniciar o Shadow — o plugin aparece automaticamente
```

### 9. Publicar

1. Criar release no GitHub com tag semver (ex: `v1.0.0`)
2. Pipeline Tekton de publish roda automaticamente
3. Plugin é empacotado como zip e publicado no S3
4. Registry é atualizado — plugin aparece na loja do Shadow

## Workflow de Desenvolvimento

**Regra fundamental:** o repositório Git é a source of truth. `~/\.shadow/plugins/{id}/` é apenas o runtime local — pode ser apagado a qualquer momento por um update do Shadow, um reinstall, ou qualquer outro motivo.

### Fluxo repo → plugin local

```
~/Projetos/meu-plugin/        →  ~/\.shadow/plugins/meu-plugin/
       (repo Git)                      (runtime local)
```

1. **Desenvolver no repo** (`~/Projetos/meu-plugin/`)
2. **Build**: `npm run build`
3. **Sync pro Shadow**: copiar artefatos necessários pro dir de plugins
4. **Testar** no Shadow
5. **Commitar** no repo quando funcionar

### Fluxo plugin local → repo

Se o usuário editou arquivos direto em `~/\.shadow/plugins/`, **copiar de volta pro repo antes de perder**:

```bash
# Copiar mudanças do plugin local de volta pro repo
cp ~/\.shadow/plugins/meu-plugin/src/*.ts ~/Projetos/meu-plugin/src/
cp ~/\.shadow/plugins/meu-plugin/ui/*.tsx ~/Projetos/meu-plugin/ui/
# Commitar no repo
cd ~/Projetos/meu-plugin && git add -A && git commit -m "..."
```

### Instruções para o Agente

Ao desenvolver plugins, o agente DEVE seguir estas regras:

1. **Sempre perguntar onde está o repo** do plugin. Se não existir, sugerir criar um:
   - `gh repo create Kear07/{id} --template Kear07/moonlight-template-shadow-plugin --clone`
   - Ou scaffold manual em `~/Projetos/{id}/`

2. **Trabalhar no repo, não em `~/\.shadow/plugins/`**. Editar código-fonte sempre no diretório do repositório Git.

3. **Após cada mudança funcional, sugerir commit** ao usuário. Não commitar automaticamente — perguntar antes com mensagem sugerida.

4. **Após build, sugerir sync pro Shadow:**
   ```
   Quer que eu copie pro ~/\.shadow/plugins/{id}/ pra testar no Shadow?
   ```

5. **Se o usuário pedir pra editar direto em `~/\.shadow/plugins/`**, avisar do risco e sugerir copiar de volta pro repo depois:
   ```
   Posso editar direto em ~/\.shadow/plugins/{id}/, mas essas mudanças podem
   se perder num update do Shadow. Quer que eu copie pro repo depois?
   ```

6. **Se não existir repo**, o agente pode trabalhar direto em `~/\.shadow/plugins/{id}/` como fallback, mas deve sugerir criar o repo na primeira oportunidade.

## Estrutura de Arquivos do Template

```
plugin/
├── src/                    # MCP Server (TypeScript, 8 módulos)
│   ├── mcp-server.ts       # Composition root
│   ├── config.ts           # Env vars + plugin.json
│   ├── types.ts            # Interfaces compartilhadas
│   ├── sessions.ts         # Sessões MCP (UUID, TTL, LRU)
│   ├── tools.ts            # Tools MCP (definições + handlers)
│   ├── resources.ts        # Resources MCP
│   ├── mcp-handler.ts      # JSON-RPC 2.0 dispatcher
│   └── router.ts           # HTTP server, CORS, SSE
├── ui/                     # Sidebar UI (React 19 + Tailwind v4)
│   ├── index.html          # HTML entry
│   ├── main.tsx            # Mount React
│   ├── App.tsx             # Componente raiz
│   ├── styles.css          # Tailwind @theme + tokens Shadow
│   ├── hooks/useGhostBridge.ts
│   └── components/         # Icons, Toolbar, etc.
├── test/                   # Testes (node:test)
├── plugin.json             # Manifesto (contrato universal)
├── package.json            # Zero runtime deps
├── tsconfig.json           # Server config (Node, CommonJS)
├── tsconfig.ui.json        # UI config (Browser, ESNext)
├── vite.config.ts          # Vite + singlefile
├── Makefile                # build, test, lint, setup (opcional — pipeline detecta npm scripts)
└── .moonlight.yaml         # Pipeline CI Tekton
```

Conteúdo completo de cada arquivo em `references/template-files.md`.

## Dois Targets de Build

| Target | Source | Output | Ferramenta | tsconfig |
|--------|--------|--------|------------|----------|
| **Server** | `src/*.ts` | `build/*.js` | `tsc` | `tsconfig.json` (Node, CommonJS) |
| **UI** | `ui/**` | `dist/index.html` | `vite` | `tsconfig.ui.json` (Browser, ESNext, JSX) |

`npm run build` (ou `make build`) roda os dois. São independentes.

## Princípios de Design do Server

- **Zero deps runtime** — apenas `node:*` built-ins
- **Injeção de dependência** — factory functions, não imports globais
- **Sem classes** — factory functions + closures
- **Composition root** — `mcp-server.ts` conecta tudo
- **TypeScript strict** — sem any, sem ts-ignore

## Variáveis de Ambiente (set pelo host)

| Variável | Descrição |
|----------|-----------|
| `PLUGIN_MCP_PORT` | Porta (`0` = aleatória) |
| `PLUGIN_DIR` | Caminho absoluto do plugin |
| `GHOST_HOST_URL` | URL do servidor Shadow (ex: `http://localhost:4071`) |
| `GHOST_ENV` | `dev` / `prod` |
| `GHOST_DIR` | Dir config (`~/\.shadow` ou `~/\.shadow-dev`) |
| `PLUGIN_ID` | Identificador do plugin |

## Comandos

A pipeline detecta automaticamente `npm run build` (ou `pnpm run build`) como prioritário. O Makefile é opcional mas recomendado pra quem quer atalhos locais:

```bash
# Via npm scripts (prioridade na pipeline)
npm run build      # tsc + vite build
npm test           # node:test via tsx

# Via Makefile (fallback na pipeline)
make setup         # npm install
make build         # tsc + vite build
make test          # node:test via tsx
make lint          # tsc --noEmit (server + UI)
make start-dev     # MCP server na 3939 (tsx, sem build)
make dev-ui        # Vite HMR
make build-zip     # Empacota pra distribuição
make clean         # Limpa artefatos
```

## Convenções

- Arquivos: `kebab-case.ts`
- Tipos: `PascalCase`
- Funções: `camelCase`
- Constantes: `UPPER_SNAKE_CASE`
- Tools MCP: `snake_case`
- Componentes React: `PascalCase.tsx`
- Hooks: `useCamelCase.ts`
- Ícones: SVG inline (sem libs externas, sem emojis)

## Referências

| Arquivo | Quando ler |
|---------|-----------|
| `references/template-files.md` | Quando precisar criar um arquivo do template do zero ou entender o conteúdo de um módulo específico |
| `references/design-system.md` | Quando trabalhar na UI — tokens CSS, Tailwind v4, CSS Cascade Layers, tema dark/light |
| `references/pipeline-validation.md` | Quando precisar entender cada step da pipeline Tekton em detalhe |
| `references/ghost-bridge.md` | Quando implementar comunicação com o host Electron — postMessage, ghost:plugin-ready, ghost:theme |
| `scripts/validate-plugin.sh` | **Rodar** para validar se o plugin passa nas pipelines Tekton (PR + Publish + zip + smoke test) |

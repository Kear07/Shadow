# Validação de Pipeline — Tekton

Como verificar se um plugin vai passar nas pipelines CI do Shadow.

Pipelines no repo [moonlight-tekton-mobile](https://github.com/Kear07/shadow-ci).

## Pipeline de PR (`plugin-pipeline-tests-pr.yaml`)

Roda em todo PR aberto/sincronizado. Cada step gera um GitHub Check.

```
clone → validate-plugin-json → install-deps → setup → [lint, test] paralelo → build-zip-validate
```

### Step 1: validate-plugin-json (timeout 5min)

Valida que `plugin.json` existe na raiz e é válido:

- JSON parseável
- Campos obrigatórios presentes: `id`, `name`, `version`
- `version` é semver (`/^\d+\.\d+\.\d+/`)
- `entry` e `mcp.entry` — **warning only** se não existirem (podem ser gerados pelo build)

### Step 2: install-deps (timeout 10min)

Detecta automaticamente o package manager:
- Se existe `pnpm-lock.yaml` → `pnpm install`
- Senão → `npm ci`

### Step 3: setup (timeout 10min)

Ordem de prioridade:
1. `make setup` — se o Makefile tem target `setup`
2. `npm run setup` — se package.json tem script `setup`
3. Skip — sem setup necessário (NÃO falha)

### Step 4: lint (timeout 10min, paralelo com test)

Ordem de prioridade:
1. `make lint` — se o Makefile tem target `lint`
2. `npm run lint` — se package.json tem script `lint`
3. Skip — **NÃO falha** se não existir linter

### Step 5: test (timeout 15min, paralelo com lint)

Ordem de prioridade:
1. `make test` — prioridade máxima
2. `go test ./...` — se existem arquivos `*_test.go`. Se `go.mod` não está na raiz, busca em subdirs (`find . -name 'go.mod' -maxdepth 3`) e roda `go test ./...` em cada
3. `npm test` — se package.json tem script `test` que NÃO contém `"no test specified"` nem `"exit 0"`
4. Skip — **NÃO falha** se não existir teste

### Step 6: build-zip-validate (timeout 10min)

Monta o zip do plugin em dry-run (sem upload). Validações:

1. Detecta build automaticamente:
   - `npm run build` (ou `pnpm run build` se existir `pnpm-lock.yaml`) — **prioridade**
   - `make build` — **fallback** se package.json não tem script `build`
   - Skip — se nenhum build configurado
2. Lê `plugin.json` e extrai campos: `entry`, `mcp.entry`, `mcp.includes`, `binaries`, `assets`, `icon`
3. Monta diretório staging com:

| Conteúdo | Lógica |
|----------|--------|
| `plugin.json` | Sempre copiado |
| Entry dir | Se `entry=dist/index.html`, copia `dist/` inteiro (dirname) |
| MCP entry | Copia o **arquivo** na raiz do staging |
| `mcp.includes` | Copia cada dir/arquivo. **Rejeita paths absolutos ou com `..`** |
| Binaries | Warn only se não encontrar (pode ser cross-platform) |
| Assets | Warn only se não encontrar |
| Icon | Copia se existir |
| Extras | `LICENSE`, `README.md`, `CHANGELOG.md`, `settings.json`, `catalog.json`, `icons.json`, `images.json`, `dsl-reference.md` — se existirem |

4. **ERRO FATAL** se `entry` ou `mcp.entry` não existir após o build
5. Cria zip (dry-run)

## Pipeline de Publish (`plugin-pipeline-publish.yaml`)

Roda quando uma Release é publicada no GitHub.

```
clone → resolve-sha → install-deps → test → task-plugin-publish-s3
```

### Step: resolve-sha

- Resolve SHA do commit via `git rev-parse HEAD`
- Valida que `plugin.json` existe
- Extrai `id` do plugin.json

### Step: test (timeout 10min)

Mesma lógica da PR pipeline:
1. `make test` > `npm test` > skip

### Step: task-plugin-publish-s3 (timeout 15min)

Mesma lógica de zip do `build-zip-validate` da PR pipeline, PLUS:

1. **Version do tag**: Extrai version do tag da release (ex: `v1.2.0` → `1.2.0`). A version do plugin.json é **sobrescrita** pelo tag.
2. **BuildInfo**: Injeta no plugin.json:
   ```json
   "buildInfo": {
     "sha": "abc123...",
     "date": "2026-03-27T20:00:00Z",
     "repo": "Kear07/meu-plugin"
   }
   ```
3. **Upload S3**: Bucket `ci-mobile-ios`, path `Shadow-chat-agent/plugins/{id}/{id}-v{version}.zip`
4. **Registry update**: Atualiza `registry.json` no S3 com o novo plugin/versão

> **Nota:** O validador local (`--publish`) NÃO simula o override de version via tag, a injeção de `buildInfo`, o upload S3 nem o update do registry. Essas etapas requerem credenciais e contexto de release que só existem no CI. O `--publish` valida: install-deps, test, build e zip packaging.

## ARMADILHA: mcp.includes

A lógica de packaging do MCP entry é:

```bash
cp "$MCP_ENTRY" "$STAGING/"   # Copia ARQUIVO na raiz do staging
```

Se `mcp.entry` é `build/mcp-server.js` e o server faz `require('./config')`, `require('./sessions')`, etc., o zip vai conter **só o mcp-server.js** na raiz — os módulos irmãos (`config.js`, `sessions.js`, `tools.js`, etc.) ficam de fora.

**Solução**: Adicionar `"includes": ["build/"]` no campo `mcp` do plugin.json:

```json
"mcp": {
  "entry": "build/mcp-server.js",
  "includes": ["build/"]
}
```

Isso faz a pipeline copiar o diretório `build/` inteiro pro zip.

Se o MCP server for **single-file** (bundlado com esbuild/rollup/webpack), `mcp.includes` NÃO é necessário.

### Segurança do mcp.includes

A pipeline rejeita paths que:
- Começam com `/` (absolutos)
- Contêm `..` (traversal)

- São symlinks (top-level ou dentro de dirs)

## Validação Local

Use o script `scripts/validate-plugin.sh` da skill:

```bash
# Validação completa (todos os steps)
./scripts/validate-plugin.sh /path/to/plugin

# Simula só a PR pipeline
./scripts/validate-plugin.sh --pr

# Simula só a Publish pipeline (pula setup/lint)
./scripts/validate-plugin.sh --publish

# Gera o zip final como dry-run
./scripts/validate-plugin.sh --zip
```

Ou validação manual rápida:

```bash
#!/bin/bash
set -euo pipefail

echo "═══ 1. validate-plugin-json ═══"
node -e "
  const p = require('./plugin.json');
  const missing = ['id','name','version'].filter(k => !p[k]);
  if (missing.length) { console.error('❌ Campos ausentes:', missing); process.exit(1); }
  if (!/^\d+\.\d+\.\d+/.test(p.version)) { console.error('❌ Versão inválida:', p.version); process.exit(1); }
  console.log('✅ plugin.json OK —', p.id, p.version);
"

echo "═══ 2. install-deps ═══"
npm ci --no-fund --no-audit

echo "═══ 3. setup ═══"
if [ -f "Makefile" ] && make -n setup >/dev/null 2>&1; then
  make setup
else
  echo "⏭️  skip"
fi

echo "═══ 4. lint ═══"
if [ -f "Makefile" ] && make -n lint >/dev/null 2>&1; then
  make lint
elif [ -f "package.json" ] && node -e "process.exit(require('./package.json').scripts?.lint ? 0 : 1)" 2>/dev/null; then
  npm run lint
else
  echo "⏭️  skip"
fi

echo "═══ 5. test ═══"
if [ -f "Makefile" ] && make -n test >/dev/null 2>&1; then
  make test
elif [ -f "package.json" ] && node -e "const t=require('./package.json').scripts?.test; if(t && !t.includes('no test') && !t.includes('exit 0')) process.exit(0); else process.exit(1)" 2>/dev/null; then
  npm test
else
  echo "⏭️  skip"
fi

echo "═══ 6. build ═══"
# Pipeline detecta: npm/pnpm build (prioridade) → make build (fallback)
if [ -f "package.json" ] && node -e "process.exit(require('./package.json').scripts?.build ? 0 : 1)" 2>/dev/null; then
  if [ -f "pnpm-lock.yaml" ]; then pnpm run build; else npm run build; fi
elif [ -f "Makefile" ] && make -n build >/dev/null 2>&1; then
  make build
fi

echo "═══ 7. validate artifacts ═══"
node -e "
  const p = require('./plugin.json');
  const fs = require('fs');
  let ok = true;
  if (p.entry && !fs.existsSync(p.entry)) { console.error('❌ Entry ausente:', p.entry); ok = false; }
  if (p.mcp?.entry && !fs.existsSync(p.mcp.entry)) { console.error('❌ MCP entry ausente:', p.mcp.entry); ok = false; }
  if (!ok) process.exit(1);
  console.log('✅ Artifacts OK');
"

echo ""
echo "═══ RESULTADO: Pipeline vai passar ✅ ═══"
```

## Checklist Rápido

- [ ] `plugin.json` tem `id`, `name`, `version` (semver `X.Y.Z`)
- [ ] `npm run build` (ou `make build`) gera `build/mcp-server.js` e `dist/index.html`
- [ ] `make test` passa sem erros
- [ ] `make lint` passa sem erros (typecheck)
- [ ] Se MCP server importa módulos irmãos: `mcp.includes: ["build/"]` no plugin.json
- [ ] `dist/index.html` é single-file (CSS + JS inline)
- [ ] Server roda sem `node_modules` (zero deps runtime)
- [ ] Server printa `port {N}` no stdout ao iniciar

## Timeouts

| Step | Timeout |
|------|---------|
| validate-plugin-json | 5min |
| install-deps | 10min |
| setup | 10min |
| lint | 10min |
| test | 15min |
| build-zip-validate | 10min |
| publish | 15min |

## Imagem CI

`Shadow-agent-chat-app:2.0.0` — inclui Go e Node.js.

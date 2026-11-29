#!/usr/bin/env bash
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# validate-plugin.sh — Simula as principais etapas das pipelines Tekton de PR e Publish
#
# Reproduz os principais steps das pipelines:
#   - plugin-pipeline-tests-pr.yaml  (PR pipeline)
#   - plugin-pipeline-publish.yaml   (Publish pipeline)
#
# Uso:
#   ./validate-plugin.sh [diretório-do-plugin]
#   ./validate-plugin.sh              # usa diretório atual
#   ./validate-plugin.sh --pr         # simula só a PR pipeline
#   ./validate-plugin.sh --publish    # simula só a Publish pipeline
#   ./validate-plugin.sh --zip        # também gera o zip final
#
# Exit codes:
#   0 = Pipeline vai passar
#   1 = Pipeline vai falhar (erro fatal)
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
set -euo pipefail

# ─── Temp dirs (únicos pra evitar colisão entre execuções) ────
STAGING_BASE="$(mktemp -d "${TMPDIR:-/tmp}/plugin-validate-staging-XXXXXX")"
EXTRACT_DIR="$(mktemp -d "${TMPDIR:-/tmp}/plugin-validate-extract-XXXXXX")"
SMOKE_OUT="$(mktemp "${TMPDIR:-/tmp}/plugin-smoke-out-XXXXXX")"

cleanup() { rm -rf "$STAGING_BASE" "$EXTRACT_DIR" "$SMOKE_OUT"; }
trap cleanup EXIT

# ─── Parse args ───────────────────────────────────────────────
PLUGIN_DIR="."
MODE="all"     # all | pr | publish
GEN_ZIP=false

for arg in "$@"; do
  case "$arg" in
    --pr)      MODE="pr" ;;
    --publish) MODE="publish" ;;
    --zip)     GEN_ZIP=true ;;
    --help|-h)
      echo "Uso: $0 [dir] [--pr|--publish] [--zip]"
      echo ""
      echo "Simula as pipelines Tekton de validação de plugins HubAI Nitro."
      echo ""
      echo "Flags:"
      echo "  --pr       Simula apenas a pipeline de PR"
      echo "  --publish  Simula apenas a pipeline de Publish"
      echo "  --zip      Gera o zip do plugin (dry-run)"
      echo "  --help     Mostra esta ajuda"
      exit 0
      ;;
    *)
      if [[ -d "$arg" ]]; then
        PLUGIN_DIR="$arg"
      else
        echo "❌ Diretório não encontrado: $arg"
        exit 1
      fi
      ;;
  esac
done

cd "$PLUGIN_DIR"
# Normalize to absolute path so later cd calls always return here
PLUGIN_DIR="$(pwd)"

# ─── Colors ───────────────────────────────────────────────────
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[0;33m'
CYAN='\033[0;36m'
BOLD='\033[1m'
NC='\033[0m'

PASS=0
FAIL=0
SKIP=0
WARN=0

step_pass() { echo -e "  ${GREEN}✅ $1${NC}"; PASS=$((PASS + 1)); }
step_fail() { echo -e "  ${RED}❌ $1${NC}"; FAIL=$((FAIL + 1)); }
step_skip() { echo -e "  ${YELLOW}⏭️  $1${NC}"; SKIP=$((SKIP + 1)); }
step_warn() { echo -e "  ${YELLOW}⚠️  $1${NC}"; WARN=$((WARN + 1)); }
step_header() { echo -e "\n${CYAN}${BOLD}═══ $1 ═══${NC}"; }

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# STEP 1: validate-plugin-json
# Pipeline: plugin-pipeline-tests-pr.yaml → validate-plugin-json
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
step_header "1. validate-plugin-json"

if [[ ! -f "plugin.json" ]]; then
  step_fail "plugin.json não encontrado na raiz do repositório"
  echo "       Todo plugin precisa de um plugin.json como contrato universal."
  exit 1
fi

# Validar JSON e campos obrigatórios (mesma lógica do script da pipeline)
VALIDATE_RESULT=$(node -e "
  const fs = require('fs');
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync('plugin.json', 'utf8'));
  } catch (e) {
    console.error('PARSE_ERROR:' + e.message);
    process.exit(1);
  }

  const required = ['id', 'name', 'version'];
  const missing = required.filter(k => !manifest[k]);
  if (missing.length > 0) {
    console.error('MISSING:' + missing.join(','));
    process.exit(1);
  }

  const semverRe = /^\d+\.\d+\.\d+/;
  if (!semverRe.test(manifest.version)) {
    console.error('BAD_SEMVER:' + manifest.version);
    process.exit(1);
  }

  // Warnings (não fatais pré-build)
  const warnings = [];
  if (manifest.entry && !fs.existsSync(manifest.entry)) {
    warnings.push('entry:' + manifest.entry);
  }
  if (manifest.mcp && manifest.mcp.entry && !fs.existsSync(manifest.mcp.entry)) {
    warnings.push('mcp.entry:' + manifest.mcp.entry);
  }

  const binPaths = [];
  if (manifest.binaries) {
    for (const [, cfg] of Object.entries(manifest.binaries)) {
      if (cfg.platform) {
        for (const [, binPath] of Object.entries(cfg.platform)) {
          binPaths.push(binPath);
        }
      }
    }
  }
  const assetPaths = manifest.assets || [];
  const mcpIncludes = manifest.mcp && Array.isArray(manifest.mcp.includes) ? manifest.mcp.includes : [];

  console.log('OK');
  console.log('ID:' + manifest.id);
  console.log('NAME:' + manifest.name);
  console.log('VERSION:' + manifest.version);
  console.log('ENTRY:' + (manifest.entry || ''));
  console.log('MCP_ENTRY:' + ((manifest.mcp && manifest.mcp.entry) || ''));
  console.log('MCP_INCLUDES:' + mcpIncludes.join(','));
  console.log('ICON:' + (manifest.icon || ''));
  console.log('BINARY_PATHS:' + binPaths.join(','));
  console.log('ASSET_PATHS:' + assetPaths.join(','));
  console.log('WARNINGS:' + warnings.join(';'));
" 2>&1) || {
  if echo "$VALIDATE_RESULT" | grep -q "PARSE_ERROR:"; then
    step_fail "plugin.json não é JSON válido: $(echo "$VALIDATE_RESULT" | grep 'PARSE_ERROR:' | sed 's/PARSE_ERROR://')"
  elif echo "$VALIDATE_RESULT" | grep -q "MISSING:"; then
    step_fail "Campos obrigatórios ausentes: $(echo "$VALIDATE_RESULT" | grep 'MISSING:' | sed 's/MISSING://')"
  elif echo "$VALIDATE_RESULT" | grep -q "BAD_SEMVER:"; then
    step_fail "Versão inválida (esperado semver X.Y.Z): $(echo "$VALIDATE_RESULT" | grep 'BAD_SEMVER:' | sed 's/BAD_SEMVER://')"
  else
    step_fail "Erro desconhecido validando plugin.json"
  fi
  exit 1
}

# Parse results
PLUGIN_ID=$(echo "$VALIDATE_RESULT" | grep '^ID:' | sed 's/^ID://')
PLUGIN_NAME=$(echo "$VALIDATE_RESULT" | grep '^NAME:' | sed 's/^NAME://')
PLUGIN_VERSION=$(echo "$VALIDATE_RESULT" | grep '^VERSION:' | sed 's/^VERSION://')
PLUGIN_ENTRY=$(echo "$VALIDATE_RESULT" | grep '^ENTRY:' | sed 's/^ENTRY://')
MCP_ENTRY=$(echo "$VALIDATE_RESULT" | grep '^MCP_ENTRY:' | sed 's/^MCP_ENTRY://')
MCP_INCLUDES=$(echo "$VALIDATE_RESULT" | grep '^MCP_INCLUDES:' | sed 's/^MCP_INCLUDES://')
PLUGIN_ICON=$(echo "$VALIDATE_RESULT" | grep '^ICON:' | sed 's/^ICON://')
BINARY_PATHS=$(echo "$VALIDATE_RESULT" | grep '^BINARY_PATHS:' | sed 's/^BINARY_PATHS://')
ASSET_PATHS=$(echo "$VALIDATE_RESULT" | grep '^ASSET_PATHS:' | sed 's/^ASSET_PATHS://')
PRE_BUILD_WARNINGS=$(echo "$VALIDATE_RESULT" | grep '^WARNINGS:' | sed 's/^WARNINGS://')

# Sanitizar PLUGIN_ID — usado como componente de path
if [[ -z "$PLUGIN_ID" ]]; then
  step_fail "PLUGIN_ID vazio em plugin.json"
  exit 1
fi
if [[ "$PLUGIN_ID" == */* ]] || [[ "$PLUGIN_ID" == *..* ]]; then
  step_fail "PLUGIN_ID inseguro (contém / ou ..): '$PLUGIN_ID'"
  exit 1
fi

step_pass "plugin.json válido — $PLUGIN_ID v$PLUGIN_VERSION"

if [[ -n "$PRE_BUILD_WARNINGS" ]]; then
  IFS=';' read -ra WARNS <<< "$PRE_BUILD_WARNINGS"
  for w in "${WARNS[@]}"; do
    step_warn "$w não encontrado (pode ser gerado pelo build)"
  done
fi

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# STEP 2: install-deps
# Pipeline: task-electron-install-deps (ClusterTask — auto-detect npm/pnpm)
# Nota: usamos --frozen-lockfile/ci pra simular CI (lockfile obrigatório)
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
step_header "2. install-deps"

if [[ -f "pnpm-lock.yaml" ]]; then
  echo "  → Detectado: pnpm"
  if pnpm install --frozen-lockfile 2>&1 | tail -3; then
    step_pass "pnpm install"
  else
    step_fail "pnpm install falhou"
    exit 1
  fi
elif [[ -f "package.json" ]]; then
  echo "  → Detectado: npm"
  if npm ci --no-fund --no-audit 2>&1 | tail -3; then
    step_pass "npm ci"
  else
    step_fail "npm ci falhou"
    exit 1
  fi
else
  step_skip "Nenhum package.json encontrado"
fi

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# STEP 3: setup (PR pipeline only)
# Pipeline: plugin-pipeline-tests-pr.yaml → setup
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
if [[ "$MODE" != "publish" ]]; then
  step_header "3. setup"

  if [[ -f "Makefile" ]] && make -n setup >/dev/null 2>&1; then
    echo "  → Detectado: Makefile target 'setup'"
    if make setup 2>&1 | tail -5; then
      step_pass "make setup"
    else
      step_fail "make setup falhou"
      exit 1
    fi
  elif [[ -f "package.json" ]] && node -e "process.exit(require('./package.json').scripts?.setup ? 0 : 1)" 2>/dev/null; then
    echo "  → Detectado: npm run setup"
    if npm run setup 2>&1 | tail -5; then
      step_pass "npm run setup"
    else
      step_fail "npm run setup falhou"
      exit 1
    fi
  else
    step_skip "Nenhum setup configurado"
  fi
fi

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# STEP 4: lint (PR pipeline only, paralelo com test na pipeline real)
# Pipeline: plugin-pipeline-tests-pr.yaml → lint
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
if [[ "$MODE" != "publish" ]]; then
  step_header "4. lint"

  if [[ -f "Makefile" ]] && make -n lint >/dev/null 2>&1; then
    echo "  → Detectado: Makefile target 'lint'"
    if make lint 2>&1; then
      step_pass "make lint"
    else
      step_fail "make lint falhou"
      exit 1
    fi
  elif [[ -f "package.json" ]] && node -e "process.exit(require('./package.json').scripts?.lint ? 0 : 1)" 2>/dev/null; then
    echo "  → Detectado: npm run lint"
    if npm run lint 2>&1; then
      step_pass "npm run lint"
    else
      step_fail "npm run lint falhou"
      exit 1
    fi
  else
    step_skip "Nenhum linter configurado"
  fi
fi

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# STEP 5: test
# Pipeline: ambas pipelines — auto-detect: make test / go test / npm test
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
step_header "5. test"

FOUND_TESTS=false

# 1) make test (prioridade máxima)
if [[ -f "Makefile" ]] && make -n test >/dev/null 2>&1; then
  echo "  → Detectado: Makefile target 'test'"
  if make test 2>&1; then
    step_pass "make test"
    FOUND_TESTS=true
  else
    step_fail "make test falhou"
    exit 1
  fi
fi

# 2) Go tests
if [[ "$FOUND_TESTS" == "false" ]]; then
  GO_TEST_FILES=$(find . -name '*_test.go' -type f 2>/dev/null || true)
  if [[ -n "$GO_TEST_FILES" ]]; then
    TOTAL=$(echo "$GO_TEST_FILES" | wc -l | tr -d ' ')
    echo "  → Detectado: $TOTAL arquivo(s) _test.go"
    if [[ -f "go.mod" ]]; then
      if go test ./... 2>&1; then
        step_pass "go test"
        FOUND_TESTS=true
      else
        step_fail "go test falhou"
        exit 1
      fi
    else
      # Pipeline busca go.mod em subdirs (maxdepth 3)
      GO_MODS=$(find . -name 'go.mod' -maxdepth 3 -type f 2>/dev/null || true)
      if [[ -n "$GO_MODS" ]]; then
        GO_PASS=true
        while IFS= read -r gomod; do
          DIR=$(dirname "$gomod")
          echo "  → go test em $DIR"
          if ! (cd "$DIR" && go test ./... 2>&1); then
            step_fail "go test falhou em $DIR"
            GO_PASS=false
          fi
        done <<< "$GO_MODS"
        if [[ "$GO_PASS" == "true" ]]; then
          step_pass "go test (subdirs)"
          FOUND_TESTS=true
        else
          exit 1
        fi
      else
        step_warn "Arquivos *_test.go encontrados mas nenhum go.mod — testes Go ignorados"
      fi
    fi
  fi
fi

# 3) npm test
if [[ "$FOUND_TESTS" == "false" ]] && [[ -f "package.json" ]]; then
  HAS_TEST=$(node -e "const t=require('./package.json').scripts?.test; if(t && !t.includes('no test specified') && !t.includes('exit 0')) process.exit(0); else process.exit(1)" 2>/dev/null && echo "yes" || true)
  if [[ "$HAS_TEST" == "yes" ]]; then
    echo "  → Detectado: npm test script"
    if [[ -f "pnpm-lock.yaml" ]]; then
      if pnpm test 2>&1; then step_pass "pnpm test"; FOUND_TESTS=true;
      else step_fail "pnpm test falhou"; exit 1; fi
    else
      if npm test 2>&1; then step_pass "npm test"; FOUND_TESTS=true;
      else step_fail "npm test falhou"; exit 1; fi
    fi
  fi
fi

if [[ "$FOUND_TESTS" == "false" ]]; then
  step_skip "Nenhum teste encontrado"
fi

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# STEP 6: build-zip-validate
# Pipeline: plugin-pipeline-tests-pr.yaml → build-zip-validate
#           plugin-pipeline-publish.yaml → task-plugin-publish-s3
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
step_header "6. build-zip-validate"

# Build — npm/pnpm build (prioridade) → make build (fallback)
BUILD_RAN=false

if [[ -f "package.json" ]]; then
  HAS_BUILD=$(node -e "const p=require('./package.json'); process.exit(p.scripts?.build ? 0 : 1)" 2>/dev/null && echo "yes" || true)
  if [[ "$HAS_BUILD" == "yes" ]]; then
    if [[ -f "pnpm-lock.yaml" ]]; then
      echo "  → Detectado: pnpm run build"
      if pnpm run build 2>&1; then
        step_pass "pnpm run build"
        BUILD_RAN=true
      else
        step_fail "pnpm run build falhou"
        exit 1
      fi
    else
      echo "  → Detectado: npm run build"
      if npm run build 2>&1; then
        step_pass "npm run build"
        BUILD_RAN=true
      else
        step_fail "npm run build falhou"
        exit 1
      fi
    fi
  fi
fi

if [[ "$BUILD_RAN" == "false" ]] && [[ -f "Makefile" ]] && make -n build >/dev/null 2>&1; then
  echo "  → Fallback: make build"
  if make build 2>&1; then
    step_pass "make build"
    BUILD_RAN=true
  else
    step_fail "make build falhou"
    exit 1
  fi
fi

if [[ "$BUILD_RAN" == "false" ]]; then
  step_skip "Nenhum build configurado (sem script build nem Makefile target)"
fi

# Validate entry points pós-build
ENTRY_ERRORS=0

if [[ -n "$PLUGIN_ENTRY" ]]; then
  if [[ -f "$PLUGIN_ENTRY" ]]; then
    step_pass "entry encontrado: $PLUGIN_ENTRY"
  else
    step_fail "entry NÃO encontrado após build: $PLUGIN_ENTRY"
    ENTRY_ERRORS=$((ENTRY_ERRORS + 1))
  fi
fi

if [[ -n "$MCP_ENTRY" ]]; then
  if [[ -f "$MCP_ENTRY" ]]; then
    step_pass "mcp.entry encontrado: $MCP_ENTRY"
  else
    step_fail "mcp.entry NÃO encontrado após build: $MCP_ENTRY"
    ENTRY_ERRORS=$((ENTRY_ERRORS + 1))
  fi
fi

if [[ $ENTRY_ERRORS -gt 0 ]]; then
  echo ""
  echo -e "  ${RED}Erro fatal: $ENTRY_ERRORS entry point(s) ausente(s) após build${NC}"
  exit 1
fi

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# STEP 7: Montar zip (staging)
# Reproduz a lógica exata do build-zip-validate e task-plugin-publish-s3
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
step_header "7. zip packaging"

STAGING="${STAGING_BASE}/${PLUGIN_ID}"
mkdir -p "$STAGING"
ZIP_ERRORS=0

# plugin.json (sempre)
cp plugin.json "$STAGING/"
echo "  ✔ plugin.json"

# Entry dir (ex: dist/index.html → copia dist/)
if [[ -n "$PLUGIN_ENTRY" ]]; then
  ENTRY_DIR=$(dirname "$PLUGIN_ENTRY")
  if [[ "$ENTRY_DIR" != "." ]] && [[ -d "$ENTRY_DIR" ]]; then
    cp -r "$ENTRY_DIR" "$STAGING/"
    ENTRY_COUNT=$(find "$STAGING/$ENTRY_DIR" -type f | wc -l | tr -d ' ')
    echo "  ✔ entry dir: $ENTRY_DIR/ ($ENTRY_COUNT files)"
  elif [[ -f "$PLUGIN_ENTRY" ]]; then
    mkdir -p "$STAGING/$(dirname "$PLUGIN_ENTRY")"
    cp "$PLUGIN_ENTRY" "$STAGING/$PLUGIN_ENTRY"
    echo "  ✔ entry file: $PLUGIN_ENTRY"
  else
    echo -e "  ${RED}✗ entry não encontrado: $PLUGIN_ENTRY${NC}"
    ZIP_ERRORS=$((ZIP_ERRORS + 1))
  fi
fi

# MCP entry (copia arquivo na raiz do staging)
if [[ -n "$MCP_ENTRY" ]]; then
  if [[ -f "$MCP_ENTRY" ]]; then
    cp "$MCP_ENTRY" "$STAGING/"
    echo "  ✔ mcp entry: $MCP_ENTRY → $(basename "$MCP_ENTRY")"
  else
    echo -e "  ${RED}✗ mcp entry não encontrado: $MCP_ENTRY${NC}"
    ZIP_ERRORS=$((ZIP_ERRORS + 1))
  fi
fi

# MCP includes
if [[ -n "$MCP_INCLUDES" ]]; then
  IFS=',' read -ra INCLUDES <<< "$MCP_INCLUDES"
  for inc in "${INCLUDES[@]}"; do
    inc="${inc%/}"
    [[ -z "$inc" ]] && continue

    # Security: reject absolute paths and traversal
    if [[ "$inc" == /* ]] || [[ "$inc" == *..* ]]; then
      echo -e "  ${RED}✗ mcp.includes rejeitado (path inseguro): $inc${NC}"
      ZIP_ERRORS=$((ZIP_ERRORS + 1))
      continue
    fi

    # Security: reject symlinks to prevent workspace escape
    if [[ -L "$inc" ]]; then
      echo -e "  ${RED}✗ mcp.includes symlink rejeitado (inseguro): $inc${NC}"
      ZIP_ERRORS=$((ZIP_ERRORS + 1))
      continue
    fi

    if [[ -d "$inc" ]]; then
      # Reject dirs containing symlinks
      if find "$inc" -type l | grep -q .; then
        echo -e "  ${RED}✗ mcp.includes dir contém symlinks (inseguro): $inc${NC}"
        ZIP_ERRORS=$((ZIP_ERRORS + 1))
        continue
      fi
      mkdir -p "$STAGING/$inc"
      if ! cp -r "$inc"/. "$STAGING/$inc/"; then
        echo -e "  ${RED}✗ falha ao copiar mcp.include dir: $inc${NC}"
        ZIP_ERRORS=$((ZIP_ERRORS + 1))
        continue
      fi
      INC_COUNT=$(find "$STAGING/$inc" -type f | wc -l | tr -d ' ')
      echo "  ✔ mcp include dir: $inc/ ($INC_COUNT files)"
    elif [[ -f "$inc" ]]; then
      mkdir -p "$STAGING/$(dirname "$inc")"
      cp "$inc" "$STAGING/$inc"
      echo "  ✔ mcp include file: $inc"
    else
      echo -e "  ${RED}✗ mcp.includes não encontrado: $inc${NC}"
      ZIP_ERRORS=$((ZIP_ERRORS + 1))
    fi
  done
fi

# Binaries (warn only — pode não existir para todas as plataformas no CI)
if [[ -n "$BINARY_PATHS" ]]; then
  IFS=',' read -ra BINS <<< "$BINARY_PATHS"
  for bin_path in "${BINS[@]}"; do
    [[ -z "$bin_path" ]] && continue
    if [[ -f "$bin_path" ]]; then
      BIN_DIR=$(dirname "$bin_path")
      mkdir -p "$STAGING/$BIN_DIR"
      cp "$bin_path" "$STAGING/$bin_path"
      echo "  ✔ binary: $bin_path"
    else
      step_warn "binary não encontrado (pode ser cross-platform): $bin_path"
    fi
  done
fi

# Assets (warn only)
if [[ -n "$ASSET_PATHS" ]]; then
  IFS=',' read -ra ASSETS <<< "$ASSET_PATHS"
  for asset in "${ASSETS[@]}"; do
    asset="${asset%/}"
    [[ -z "$asset" ]] && continue
    if [[ -d "$asset" ]]; then
      mkdir -p "$STAGING/$asset"
      if ! cp -r "$asset"/. "$STAGING/$asset/"; then
        step_warn "falha ao copiar asset dir: $asset"
        continue
      fi
      ASSET_COUNT=$(find "$STAGING/$asset" -type f | wc -l | tr -d ' ')
      echo "  ✔ asset dir: $asset/ ($ASSET_COUNT files)"
    elif [[ -f "$asset" ]]; then
      mkdir -p "$STAGING/$(dirname "$asset")"
      cp "$asset" "$STAGING/$asset"
      echo "  ✔ asset file: $asset"
    else
      step_warn "asset não encontrado: $asset"
    fi
  done
fi

# Icon
if [[ -n "$PLUGIN_ICON" ]] && [[ -f "$PLUGIN_ICON" ]]; then
  cp "$PLUGIN_ICON" "$STAGING/"
  echo "  ✔ icon: $PLUGIN_ICON"
elif [[ -n "$PLUGIN_ICON" ]]; then
  step_warn "icon não encontrado: $PLUGIN_ICON"
fi

# Extras opcionais (mesma lista da pipeline)
for f in LICENSE README.md CHANGELOG.md settings.json catalog.json icons.json images.json dsl-reference.md; do
  if [[ -f "$f" ]]; then
    cp "$f" "$STAGING/"
    echo "  ✔ extra: $f"
  fi
done

if [[ $ZIP_ERRORS -gt 0 ]]; then
  step_fail "zip packaging — $ZIP_ERRORS erro(s)"
  exit 1
fi

# Gerar zip
ZIP_NAME="${PLUGIN_ID}-v${PLUGIN_VERSION}.zip"
ZIP_PATH="${STAGING_BASE}/${ZIP_NAME}"
cd "$STAGING_BASE"
zip -r -q "$ZIP_PATH" -- "$PLUGIN_ID"
cd - > /dev/null

TOTAL_FILES=$(find "$STAGING" -type f | wc -l | tr -d ' ')
ZIP_SIZE=$(du -sh "$ZIP_PATH" | cut -f1)

step_pass "zip válido: $ZIP_NAME ($ZIP_SIZE, $TOTAL_FILES files)"

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# STEP 8: Smoke test — server roda isolado do zip?
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
if [[ -n "$MCP_ENTRY" ]]; then
  step_header "8. smoke test (server do zip)"

  cd "$EXTRACT_DIR"
  unzip -q "$ZIP_PATH"
  cd "$PLUGIN_ID"

  # Tentar iniciar o server por 3 segundos
  MCP_ENTRY_BASENAME=$(basename "$MCP_ENTRY")
  SERVER_PATH=""

  # O entry pode estar na raiz (cp pela pipeline) ou no subdir original
  if [[ -f "$MCP_ENTRY" ]]; then
    SERVER_PATH="$MCP_ENTRY"
  elif [[ -f "$MCP_ENTRY_BASENAME" ]]; then
    SERVER_PATH="$MCP_ENTRY_BASENAME"
  fi

  if [[ -n "$SERVER_PATH" ]]; then
    # timeout may not exist on macOS — fallback to background+kill
    if command -v timeout &>/dev/null; then
      SMOKE_OUTPUT=$(timeout 3 node "$SERVER_PATH" 2>&1 || true)
    else
      node "$SERVER_PATH" > "$SMOKE_OUT" 2>&1 &
      SMOKE_PID=$!
      sleep 3
      kill "$SMOKE_PID" 2>/dev/null || true
      wait "$SMOKE_PID" 2>/dev/null || true
      SMOKE_OUTPUT=$(cat "$SMOKE_OUT")
    fi
    if echo "$SMOKE_OUTPUT" | grep -q "^port [0-9]"; then
      SMOKE_PORT=$(echo "$SMOKE_OUTPUT" | grep "^port [0-9]" | head -1 | awk '{print $2}')
      step_pass "server iniciou na porta $SMOKE_PORT (sem node_modules)"
    else
      step_warn "server não printou 'port N' — verificar manualmente"
      echo "       Output: $(echo "$SMOKE_OUTPUT" | head -3)"
    fi
  else
    step_warn "mcp entry não encontrado no zip extraído"
  fi

  cd "$PLUGIN_DIR"
fi

# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# RESULTADO
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

echo ""
echo -e "${BOLD}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo -e "  Plugin: ${BOLD}$PLUGIN_NAME${NC} ($PLUGIN_ID v$PLUGIN_VERSION)"
echo -e "  Zip:    $ZIP_NAME ($ZIP_SIZE, $TOTAL_FILES files)"
echo ""
echo -e "  ${GREEN}Pass: $PASS${NC}  ${RED}Fail: $FAIL${NC}  ${YELLOW}Skip: $SKIP${NC}  ${YELLOW}Warn: $WARN${NC}"
echo ""

if [[ $FAIL -eq 0 ]]; then
  echo -e "  ${GREEN}${BOLD}✅ Pipeline vai passar${NC}"

  if [[ "$GEN_ZIP" == "true" ]]; then
    FINAL_ZIP="$PLUGIN_DIR/${ZIP_NAME}"
    cp "$ZIP_PATH" "$FINAL_ZIP"
    echo -e "  ${GREEN}📦 Zip salvo: $FINAL_ZIP${NC}"
  fi
else
  echo -e "  ${RED}${BOLD}❌ Pipeline vai FALHAR — $FAIL erro(s)${NC}"
fi

echo -e "${BOLD}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"

exit $(( FAIL > 0 ? 1 : 0 ))

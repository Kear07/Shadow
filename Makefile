# Shadow — AI Agent (Web)
# ─────────────────────────────────────────
# make install  → instalar deps
# make dev      → iniciar tudo (frontend + backend)
# make stop     → parar tudo

.PHONY: dev install stop test lint clean launcher

SHADOW_PORT ?= 4080
WEB_PORT    ?= 3001

# ─── Development ──────────────────────────────────────────────────

## Instalar dependências
install:
	@cd web && npm install --legacy-peer-deps
	@echo "✅ Deps instaladas"

## Iniciar frontend + backend em paralelo
dev:
	@echo "🚀 Shadow"
	@echo "   Frontend → http://localhost:$(WEB_PORT)"
	@echo "   Backend  → http://localhost:$(SHADOW_PORT)"
	@echo ""
	@# Backend (ghost-server)
	@cd server && go run ./cmd/ghost-server/ --port $(SHADOW_PORT) &
	@# Frontend (Next.js dev)
	@cd web && npm run dev

## Parar processos
stop:
	@-pkill -f "ghost-server.*--port" 2>/dev/null
	@-pkill -f "next dev" 2>/dev/null
	@echo "✅ Parado"

# ─── Quality ──────────────────────────────────────────────────────

test:
	@cd server && go test ./...

lint:
	@cd server && go vet ./...
	@cd web && npx tsc --noEmit

clean:
	@rm -rf web/.next web/out
	@echo "✅ Limpo"

# ─── Launcher ─────────────────────────────────────────────────────

## Buildar o launcher nativo (shadow.exe / shadow)
launcher:
	@echo "🔨 Building launcher..."
	@cd cmd/shadow-launcher && go build -ldflags="-s -w" -o ../../shadow$(if $(filter Windows_NT,$(OS)),.exe,) .
	@echo "✅ Launcher pronto"
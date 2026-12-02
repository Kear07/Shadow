BINARY  := ghost-server
PKG     := ./cmd/ghost-server

# DISTRIBUTION: "release" or "debug" (default)
DISTRIBUTION ?= debug

LDFLAGS := -s -w -X main.distribution=$(DISTRIBUTION)
SAFE_LDFLAGS := $(LDFLAGS)
GOFLAGS := -trimpath -ldflags="$(LDFLAGS)"
SAFE_GOFLAGS := -trimpath -ldflags="$(SAFE_LDFLAGS)"

# OS e arquitetura alvo — override com: make build ARCH=amd64 GOOS=linux
# Usa `go env` ao invés de uname (cross-platform — funciona no Windows também)
ARCH ?= $(shell go env GOARCH)
GOOS ?= $(shell go env GOOS)

.PHONY: build build-debug run dev test coverage clean docs

# Extensão do binário (vazio em Unix, .exe em Windows)
ifeq ($(GOOS),windows)
  EXT := .exe
else
  EXT :=
endif

# Build com Go puro (sem CGO) — funciona em cross-compile e CI.
# A sintaxe `VAR=val cmd` é POSIX sh — GNU Make no Windows usa sh.exe (MinGW)
# que suporta isso. Se estiver num ambiente sem sh, use `set CGO_ENABLED=0 && go build ...`
build:
	@echo "CGO_ENABLED=0 GOOS=$(GOOS) GOARCH=$(ARCH) go build $(SAFE_GOFLAGS) -o bin/$(BINARY)$(EXT) $(PKG)"
	@CGO_ENABLED=0 GOOS=$(GOOS) GOARCH=$(ARCH) go build $(GOFLAGS) -o bin/$(BINARY)$(EXT) $(PKG)

build-debug:
	go build -race -o bin/$(BINARY)$(EXT) $(PKG)

run: build
	./bin/$(BINARY)$(EXT)

dev: build
	./bin/$(BINARY)$(EXT) --port 4078

test:
	go test ./...

coverage:
	go test -coverprofile=coverage.out -covermode=atomic ./...
	@echo "✔ Coverage report: coverage.out"
	@go tool cover -func=coverage.out

## Gerar documentação OpenAPI (swagger.json + swagger.yaml)
## A saída é artefato de build: docs/ não é versionado (ver .gitignore).
docs:
	@command -v swag >/dev/null 2>&1 || { echo "Instale o swag: go install github.com/swaggo/swag/cmd/swag@latest"; exit 1; }
	@go mod download golang.org/x/text 2>/dev/null || true
	@mkdir -p docs
	swag init -g cmd/ghost-server/main.go -o docs --parseInternal --parseDependency
	@rm -f docs/docs.go
	@echo "✔ Docs gerados em docs/swagger.json e docs/swagger.yaml"

clean:
	go clean -cache
	rm -rf bin/

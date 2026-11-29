#!/usr/bin/env bash
# Shadow Launcher — starts ghost-server + Next.js and opens browser
set -euo pipefail

SHADOW_DIR="$(cd "$(dirname "$0")/.." && pwd)"
SHADOW_PORT="${SHADOW_PORT:-4080}"
WEB_PORT="${WEB_PORT:-3001}"
LOG_DIR="$SHADOW_DIR/.shadow-logs"
mkdir -p "$LOG_DIR"

# ── Check Dependencies ──────────────────────────────────────
MISSING=0

check_and_install() {
  local cmd="$1" name="$2" brew_pkg="$3" url="$4"
  if ! command -v "$cmd" &>/dev/null; then
    echo "[Shadow] $name not found."
    if command -v brew &>/dev/null; then
      echo "[Shadow] Installing $name via Homebrew..."
      brew install "$brew_pkg"
    else
      echo "[Shadow] ERROR: $name is required but not installed."
      echo "         Install manually: $url"
      echo "         Or install Homebrew first: https://brew.sh"
      MISSING=1
    fi
  fi
}

check_and_install git  "Git"     "git"  "https://git-scm.com"
check_and_install go   "Go"      "go"   "https://go.dev/dl/"
check_and_install node "Node.js" "node" "https://nodejs.org/"

if [[ "$MISSING" -eq 1 ]]; then
  echo
  echo "[Shadow] Some dependencies are missing. Install them and try again."
  exit 1
fi

# ── Cleanup on exit ──────────────────────────────────────────
cleanup() {
  echo "[Shadow] Shutting down..."
  [[ -n "${SERVER_PID:-}" ]] && kill "$SERVER_PID" 2>/dev/null || true
  [[ -n "${WEB_PID:-}" ]]    && kill "$WEB_PID"    2>/dev/null || true
  wait 2>/dev/null
  echo "[Shadow] Stopped."
}
trap cleanup EXIT INT TERM

# ── Kill stale processes on our ports ────────────────────────
for port in "$SHADOW_PORT" "$WEB_PORT"; do
  pid=$(lsof -ti:"$port" 2>/dev/null || true)
  if [[ -n "$pid" ]]; then
    echo "[Shadow] Killing stale process on port $port (pid $pid)"
    kill "$pid" 2>/dev/null || true
    sleep 0.5
  fi
done

# ── Start ghost-server ───────────────────────────────────────
echo "[Shadow] Starting ghost-server on :$SHADOW_PORT ..."
cd "$SHADOW_DIR/server"
go run ./cmd/ghost-server/ --port "$SHADOW_PORT" > "$LOG_DIR/server.log" 2>&1 &
SERVER_PID=$!

# ── Install deps if needed ───────────────────────────────────
cd "$SHADOW_DIR/web"
if [[ ! -d node_modules ]]; then
  echo "[Shadow] Installing npm deps..."
  npm install --legacy-peer-deps > "$LOG_DIR/install.log" 2>&1
fi

# ── Start Next.js dev ────────────────────────────────────────
echo "[Shadow] Starting Next.js on :$WEB_PORT ..."
npm run dev > "$LOG_DIR/web.log" 2>&1 &
WEB_PID=$!

# ── Wait for Next.js to be ready ─────────────────────────────
echo "[Shadow] Waiting for frontend..."
for i in $(seq 1 30); do
  if curl -s -o /dev/null "http://localhost:$WEB_PORT" 2>/dev/null; then
    break
  fi
  sleep 1
done

# ── Open browser ─────────────────────────────────────────────
echo "[Shadow] Opening http://localhost:$WEB_PORT"
open "http://localhost:$WEB_PORT" 2>/dev/null || true

echo "[Shadow] Running. Press Ctrl+C to stop."
echo "   Frontend -> http://localhost:$WEB_PORT"
echo "   Backend  -> http://localhost:$SHADOW_PORT"
echo "   Logs     -> $LOG_DIR/"

# ── Keep alive until Ctrl+C ──────────────────────────────────
wait

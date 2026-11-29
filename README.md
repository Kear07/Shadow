# Shadow

> AI chat desktop app — Next.js 15 + Go 1.26, cyberpunk aesthetic, runs locally.

Personal fork of PicPay's HubAI Nitro, stripped of corporate SSO and rebranded with GitHub Copilot baked in for zero-config setup.

---

## Quick Start

### Windows

```powershell
git clone git@github.com:Kear07/shadow.git
cd shadow
.\start.ps1
```

> Or just **double-click `start.cmd`** in the repo root — same thing, no PowerShell policy headaches.

The first run builds the native launcher (Go), installs `web/` deps, starts both servers, and opens your browser at http://localhost:3001. Subsequent runs are instant — `start.ps1` only rebuilds the launcher when its source changed.

**Want a 1-click desktop shortcut?**
```powershell
.\scripts\install-shortcut.ps1
```
Creates `Shadow.lnk` on your Desktop pointing to `start.cmd`.

### macOS / Linux

```bash
git clone git@github.com:Kear07/shadow.git
cd shadow
./scripts/launch.sh
```

Or manually:
```bash
make install   # install frontend deps
make dev       # start backend + frontend
```

---

## Ports

| Service | Port |
|---|---|
| Frontend (Next.js) | `3001` |
| Backend (ghost-server) | `4080` |

---

## Architecture

```
shadow/
├── web/                     Next.js 15 · React 19 · TS · Tailwind v4
├── server/                  ghost-server (Go 1.26 · SQLite · MCP)
├── cmd/shadow-launcher/     Native Go launcher → shadow.exe / shadow
├── scripts/
│   ├── launch.sh            Mac/Linux entrypoint
│   └── install-shortcut.ps1 Creates Desktop shortcut on Windows
├── start.ps1                Windows entrypoint (builds + runs launcher)
└── start.cmd                Double-click wrapper around start.ps1
```

**Frontend** — Chat interface with streaming markdown (Streamdown), plugin sidebar, customizable agents, 10 color themes (dark/light variants).

**Backend** — `ghost-server` in Go. Sessions, AI providers, MCP plugins, tools (filesystem, terminal, grep, web fetch), persistent memory, skills, workflows.

**Launcher** — Native Go binary that starts both servers, manages ports, installs missing deps, opens the browser, and cleans up on exit. **Built locally on first run** — never committed to the repo.

---

## Features

- **Multi-provider AI** — Copilot, OpenAI, Anthropic, Google Gemini, Ollama
- **Agents** — Custom personas with their own skills, tone, and behavior sliders
- **Skills** — Modular knowledge packs (lazy-loaded into the prompt)
- **Plans** — Persistent plan documents for complex tasks
- **Workflows** — Multi-agent pipelines (planner → developer → tester → reviewer)
- **Heartbeat** — Proactive agent wake-ups on a schedule
- **MCP Plugins** — Extend with custom tools via Model Context Protocol
- **10 color themes** — Each with dark and light variants
- **Requirements tab** — Auto-detects and installs missing system deps
- **Ollama lifecycle** — Start/stop Ollama from the UI, auto-kill on exit

---

## AI Providers

| Provider | Setup |
|---|---|
| **GitHub Copilot** | Pre-configured — works out of the box |
| **Anthropic** | Add API key in Settings |
| **OpenAI** | Add API key in Settings |
| **Google Gemini** | Add API key in Settings |
| **Ollama** | Run Ollama locally, auto-detected |

---

## Requirements

| Dependency | Min version | Purpose |
|---|---|---|
| **Go** | 1.26+ | Backend + launcher |
| **Node.js** | 18+ | Frontend |
| **Git** | any | Version control |

The launcher auto-detects missing deps and tries to install them via `winget` (Windows) or `brew` (Mac).

---

## Commands

```bash
make dev        # Start frontend + backend
make install    # Install frontend deps
make stop       # Kill all processes
make test       # Run Go tests
make lint       # TypeScript + Go vet
make clean      # Clean build artifacts
make launcher   # Build the native launcher (shadow.exe / shadow)
```

---

## Color Themes

10 schemes, each with dark and light variants:

| Theme | Vibe |
|---|---|
| Midnight | Calm night blue |
| Obsidian | Minimalist black |
| Slate | Cool blue-gray |
| Forest | Sage green (default) |
| Ocean | Deep teal |
| Amethyst | Contemplative violet |
| Copper | Earthy amber |
| Rose | Antique pink |
| Sand | Neutral beige |
| Mist | Diffused lilac |

---

## Stack

- **Frontend:** Next.js 15 · React 19 · TypeScript · Tailwind CSS v4 · Streamdown · Vitest
- **Backend:** Go 1.26 · net/http · SQLite · MCP (Model Context Protocol)
- **Launcher:** Go (cross-platform, zero runtime deps)

---

## Troubleshooting

**Terminal looks broken after a while (boxes/borders garbled)**
You're using `cmd.exe`, which has poor Unicode/ANSI support. Run via `start.ps1` — it prefers Windows Terminal automatically. If you don't have it, install from the Microsoft Store (free).

**`shadow.exe` is locked / can't rebuild**
Shadow is still running. Close it first (Ctrl+C in the launcher window or `make stop`), then rebuild with `make launcher` or `start.ps1 -Rebuild`.

**Ports 3001 or 4080 already in use**
The launcher kills stale processes on those ports automatically. If something else is using them, change `serverPort` / `webPort` in `cmd/shadow-launcher/main.go` and rebuild.

**`go: command not found` / `node: command not found`**
The launcher tries `winget`/`brew` to install missing deps. If that fails, install manually:
- Go — https://go.dev/dl/
- Node — https://nodejs.org/

---

## License

MIT

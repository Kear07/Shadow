// Shadow Server — AI agent backend.
//
//	@title			Shadow API
//	@version		2.0.0
//	@description	AI agent server with MCP tools, sessions, memory, and more.
//
//	@contact.name	Shadow
//	@contact.url	https://github.com/Kear07/shadow
//
//	@host		localhost:4080
//	@BasePath	/
//
//	@accept		json
//	@produce	json
package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	_ "modernc.org/sqlite" // pure-Go SQLite driver

	"github.com/kear07/ghost-server/defaults"
	"github.com/kear07/ghost-server/internal/agents"

	"github.com/kear07/ghost-server/internal/api"
	"github.com/kear07/ghost-server/internal/auth"
	"github.com/kear07/ghost-server/internal/config"
	"github.com/kear07/ghost-server/internal/cortex"
	"github.com/kear07/ghost-server/internal/cronjob"
	"github.com/kear07/ghost-server/internal/engine"
	"github.com/kear07/ghost-server/internal/flags"
	"github.com/kear07/ghost-server/internal/heartbeat"
	"github.com/kear07/ghost-server/internal/mcp"
	"github.com/kear07/ghost-server/internal/ollamactl"
	"github.com/kear07/ghost-server/internal/plugin"
	"github.com/kear07/ghost-server/internal/provider"
	"github.com/kear07/ghost-server/internal/session"
	"github.com/kear07/ghost-server/internal/skills"
	"github.com/kear07/ghost-server/internal/telemetry"
	"github.com/kear07/ghost-server/internal/tool"
	"github.com/kear07/ghost-server/internal/workflow"
)


func main() {
	// ── check for subcommands ───────────────────────────────────────────
	// ── flags ────────────────────────────────────────────────────────────
	host := flag.String("host", "127.0.0.1", "HTTP listen host (no port; use 0.0.0.0 to expose on all interfaces)")
	port := flag.Int("port", 4080, "HTTP listen port")
	dir := flag.String("dir", defaultDir(), "data directory (config, db, memory)")
	debug := flag.Bool("debug", false, "enable debug logging")
	debugDump := flag.Bool("debug-dump", false, "dump full LLM request/response to ~/.shadow/dumps/")
	insecureNoAuth := flag.Bool("insecure-no-auth", false, "start without token auth (dev only: the API is then open to any local process)")
	flag.Parse()

	logLevel := slog.LevelInfo
	if *debug {
		logLevel = slog.LevelDebug
	}

	// ── log output ─────────────────────────────────────────────────────
	// Log file is ENABLED by default. Logs go to both stderr (Electron
	// captures via pipe) and <dir>/logs/ghost-server.log (default base dir
	// is ~/.shadow), with rotation (10 MB per file, 7 days retention,
	// 10 backups). Users can opt out at runtime via Settings → Avançado
	// → "Salvar logs em arquivo".
	logDir := *dir
	if logDir == "" {
		logDir = defaultDir()
	}
	logFileWriter := api.NewLogFileWriter(logDir)

	slog.SetDefault(slog.New(slog.NewTextHandler(logFileWriter, &slog.HandlerOptions{Level: logLevel})))
	slog.Info("ghost-server starting", "port", *port, "dir", *dir)

	// ── load .env file (dev only) ───────────────────────────────────────
	// Electron sets SHADOW_ENV_FILE pointing to shadow-server/.env when in dev.
	// LoadEnvFile does NOT override existing env vars — process env wins.
	loadEnvFileIfSet()

	// ── auth token rotation (fail closed) ───────────────────────────────
	// The launcher generates a bootstrap token and passes it in
	// GHOST_AUTH_TOKEN. Without it the API would be open to any local
	// process, so the server refuses to start unless the operator opts out
	// explicitly with --insecure-no-auth.
	tokenRotator, err := resolveTokenRotator(os.Getenv("GHOST_AUTH_TOKEN"), *insecureNoAuth)
	if err != nil {
		slog.Error("auth: refusing to start with an unauthenticated API", "err", err,
			"hint", "the launcher sets GHOST_AUTH_TOKEN; for local development pass --insecure-no-auth")
		os.Exit(1)
	}
	if tokenRotator != nil {
		slog.Info("auth: token rotation enabled")
	} else {
		slog.Warn("auth: GHOST_AUTH_TOKEN not set and --insecure-no-auth given — the API is unauthenticated")
	}

	// ── ensure data dir + seed defaults ─────────────────────────────────
	if err := os.MkdirAll(*dir, 0o755); err != nil {
		slog.Error("failed to create data dir", "err", err)
		os.Exit(1)
	}
	if err := defaults.Init(*dir); err != nil {
		slog.Error("failed to seed defaults", "err", err)
		os.Exit(1)
	}

	// ── load config ──────────────────────────────────────────────────────
	cfg, err := config.Load(*dir)
	if err != nil {
		slog.Error("config load failed", "err", err)
		os.Exit(1)
	}

	// ── init SQLite store ───────────────────────────────────────────────
	// Read concurrency tuning from flags disk cache (boot-time, before Manager exists).
	// Changes take effect on restart.
	concCfg := flags.ReadBootConcurrencyConfig(*dir)
	slog.Info("concurrency config from flags",
		"sqliteMaxConns", concCfg.SQLiteMaxOpenConns,
		"sqliteBusyMs", concCfg.SQLiteBusyTimeoutMs,
		"semTotal", concCfg.ProviderSemTotal,
		"semReserved", concCfg.ProviderSemReserved,
	)

	dbPath := filepath.Join(*dir, "shadow.db")
	store, err := session.NewSQLiteStore(dbPath, session.SQLiteOptions{
		MaxOpenConns:  concCfg.SQLiteMaxOpenConns,
		MaxIdleConns:  concCfg.SQLiteMaxOpenConns / 2,
		BusyTimeoutMs: concCfg.SQLiteBusyTimeoutMs,
	})
	if err != nil {
		slog.Error("failed to open database", "path", dbPath, "err", err)
		os.Exit(1)
	}
	slog.Info("database opened", "path", dbPath)

	// ── init Workflow SQLite store (separate DB) ────────────────────────
	wfDBPath := filepath.Join(*dir, "workflow.db")
	wfStore, err := workflow.NewSQLiteStore(wfDBPath)
	if err != nil {
		slog.Error("failed to open workflow database", "path", wfDBPath, "err", err)
		_ = store.Close()
		os.Exit(1)
	}
	defer func() { _ = store.Close() }()
	defer func() { _ = wfStore.Close() }()
	slog.Info("workflow database opened", "path", wfDBPath)

	// ── SSE hub ─────────────────────────────────────────────────────────
	hub := api.NewSSEHub()
	hub.Start() // begin keepalive ticker (30s heartbeat SSE events)

	// ── auth manager (created early so providers can load keys) ──────
	authMgr := auth.NewManager(*dir)

	// ── provider registry ───────────────────────────────────────────────
	providerRegistry := provider.NewRegistry()

	// ── providers ───────────────────────────────────────────────────────
	// Shadow ships exactly two providers: a local Ollama and the OpenRouter
	// free tier. Both are always registered so the user can add or change a
	// key in Settings without a restart. Registering Ollama first also makes
	// it the registry default when opencode.json carries no provider/model.

	// Ollama local provider — always registered (no key needed).
	ollamaProv := provider.NewOllamaProvider()
	providerRegistry.Register(ollamaProv)
	slog.Info("registered provider", "id", ollamaProv.ID())

	// OpenRouter Free — always registered; the key can be added later.
	openRouterFreeProv := provider.NewOpenRouterFreeProvider("")
	if key, err := authMgr.LoadOpenRouterFreeKey(); err == nil && key != "" {
		openRouterFreeProv.UpdateKey(key)
	}
	providerRegistry.Register(openRouterFreeProv)
	slog.Info("registered provider", "id", openRouterFreeProv.ID())

	// Set defaults from config. When opencode.json omits provider/model the
	// registry keeps the first registered provider (Ollama) as default, so an
	// empty config is not an error.
	if cfg.Provider != "" && cfg.Model != "" {
		providerRegistry.SetDefault(cfg.Provider, cfg.Model)
	} else {
		slog.Info("no provider/model in config; keeping the first registered provider as default")
	}

	// ── question manager ────────────────────────────────────────────────
	questions := api.NewQuestionManager()
	questions.SetBroadcaster(hub) // emit question.replied/rejected SSE events

	// ── delegate manager ────────────────────────────────────────────────
	delegates := api.NewDelegateManager()

	// ── tool registry ───────────────────────────────────────────────────
	toolReg := tool.NewRegistry(*dir)
	bashTool := tool.NewBashTool() // safety checker wired later after flagsMgr is created
	toolReg.Register(bashTool)
	toolReg.Register(&tool.ReadTool{})
	toolReg.Register(&tool.WriteTool{})
	toolReg.Register(&tool.EditTool{})
	toolReg.Register(&tool.GlobTool{})
	toolReg.Register(&tool.GrepTool{})
	toolReg.Register(&tool.WebFetchTool{})
	toolReg.Register(tool.NewTodoTool(store, hub))
	toolReg.Register(tool.NewQuestionTool(questions, hub))
	toolReg.Register(tool.NewMemorySaveTool(store))
	toolReg.Register(tool.NewMemorySearchTool(store))
	toolReg.Register(tool.NewMemoryListTool(store))
	toolReg.Register(tool.NewProcessWatchTool())

	// ── plans tool ──────────────────────────────────────────────────────
	plansDir := filepath.Join(*dir, "plans")
	plansTool := tool.NewPlansTool(plansDir, hub)
	toolReg.Register(plansTool)

	// ── plugin registry cache (background refresh from S3) ──────────
	pluginCache := plugin.NewRegistryCache(*dir, "")
	pluginCache.Start()

	// Register suggest_plugin tool (uses plugin cache as registry)
	toolReg.Register(tool.NewSuggestPluginTool(&pluginRegistryAdapter{cache: pluginCache}))

	slog.Info("tools registered", "count", len(toolReg.All()))

	// ── engine ──────────────────────────────────────────────────────────
	eng := engine.New(store, hub, providerRegistry, toolReg, *dir)
	if *debugDump {
		eng.EnableDebugDump(filepath.Join(*dir, "dumps"))
	}

	// Configura SSE OnConnect: quando um cliente conecta (ou reconecta após refresh),
	// envia a lista de sessões ativas pro frontend reconciliar os indicadores
	// busy/idle sem precisar esperar a próxima mudança de estado.
	hub.OnConnect = func() *api.SSEEvent {
		ids := eng.ActiveSessionIDs()
		return &api.SSEEvent{
			Type: "active.sessions",
			Properties: map[string]any{
				"sessionIds": ids,
			},
		}
	}

	// Register task tool (needs engine reference for sub-agent spawning)
	// Task tool: agent_id param and persona inheritance are gated by invoke flag.
	taskTool := tool.NewTaskTool(eng)
	toolReg.Register(taskTool)

	// Register invoke tool (needs engine + agent lookup + feature flags for gating).
	// Registered here always but gated by FlagIsEnableInvokeAgent via ConditionalTool.
	// flagsMgr is set later once created; nil is safe (treated as "enabled" in dev).
	invokeTool := tool.NewInvokeTool(eng, &agentLookupAdapter{store: store}, nil)
	toolReg.Register(invokeTool)

	// Register delegate tool. Accept creates an INDEPENDENT session in the target agent
	// (not a child session). Inline uses invoke (child session, synchronous).
	delegateSessionRunner := &delegateSessionAdapter{store: store, engine: eng}
	delegateTool := tool.NewDelegateTool(delegates, hub, delegateSessionRunner, eng, &agentLookupAdapter{store: store})
	toolReg.Register(delegateTool)

	// Configure memory auto-injection
	eng.SetMemoryStore(store)

	// Configure embedding service for semantic memory search (RAG)
	// Tries providers in order: Copilot → OpenAI → Ollama → disabled
	embSvc := engine.NewEmbeddingService()
	embSvc.BindStore(store)
	embSvc.BindProviders(providerRegistry)
	eng.SetEmbeddingService(embSvc)
	// Wire embedder into memory_save tool for auto-indexing
	if saveTool, ok := toolReg.Get("memory_save"); ok {
		if ms, ok := saveTool.(*tool.MemorySaveTool); ok {
			ms.SetEmbedder(embSvc)
		}
	}
	// Start background backfill loop for existing memories
	embSvc.StartBackfillLoop(context.Background(), store, 5*time.Minute)

	// Configure profile injection into system prompt
	eng.SetProfileStore(store)

	// Configure plugin registry for system prompt injection (available plugins)
	eng.SetPluginRegistry(&enginePluginAdapter{cache: pluginCache})

	// ── permission manager ──────────────────────────────────────────────
	permMgr := engine.NewPermissionManager(cfg.Permission, questions, hub)
	eng.SetPermissions(permMgr)

	// ── context / compaction manager ────────────────────────────────────
	ctxMgr := engine.NewContextManager(hub, store, cfg.Agent.Compaction.Prompt, config.CompactionPromptV2)
	ctxMgr.SetThreshold(cfg.Agent.Compaction.EffectiveThreshold())
	ctxMgr.SetRecentMessages(cfg.Agent.Compaction.EffectiveRecentMessages())
	eng.SetContextManager(ctxMgr)

	// ── MCP manager ─────────────────────────────────────────────────────
	// Sempre cria o Manager (mesmo sem servidores configurados) para que
	// o ponteiro passado ao router seja estável. Reconcile/ConnectAll cuidam
	// de adicionar servidores em runtime via PATCH /config.
	mcpMgr := mcp.NewManager(cfg.MCP, *dir)
	eng.SetMCPManager(mcpMgr)

	// Push MCP status changes to the frontend via SSE so it can react
	// immediately (e.g. open OAuth URL, show errors) without polling.
	mcpMgr.SetStatusChangeCallback(func(status mcp.ServerStatus) {
		hub.Broadcast("", api.SSEEvent{
			Type:       "mcp.status",
			Properties: status,
		})
	})

	if len(cfg.MCP) > 0 {
		mcpMgr.ConnectAll(context.Background())
		slog.Info("MCP manager initialized", "servers", len(cfg.MCP))
	}

	// ── skills manager ──────────────────────────────────────────────────
	// Primary dir is ~/.shadow/skills/ (where new skills are created).
	// Also scan compatibility dirs: ~/.agents/, ~/.claude/, ~/.openai/,
	// ~/.copilot/, ~/.cursor/, ~/.windsurf/ (skills from other AI tools).
	primarySkillsDir := filepath.Join(*dir, "skills")
	if err := os.MkdirAll(primarySkillsDir, 0o755); err != nil {
		slog.Error("failed to create skills dir", "err", err)
	}
	homeDir, _ := os.UserHomeDir()
	agentDirs := []string{primarySkillsDir}
	for _, extra := range []string{
		filepath.Join(homeDir, ".agents", "skills"),
		filepath.Join(homeDir, ".claude", "skills"),
		filepath.Join(homeDir, ".openai", "skills"),
		filepath.Join(homeDir, ".copilot", "skills"),
		filepath.Join(homeDir, ".cursor", "skills"),
		filepath.Join(homeDir, ".windsurf", "skills"),
	} {
		if extra != primarySkillsDir { // avoid duplicates
			agentDirs = append(agentDirs, extra)
		}
	}
	skillsMgr := skills.NewManager(agentDirs...)
	if len(cfg.Skills.Disabled) > 0 {
		skillsMgr.UpdateDisabled(cfg.Skills.Disabled)
	}
	if err := skillsMgr.LoadAll(); err != nil {
		slog.Warn("failed to load skills", "err", err)
	}
	eng.SetSkillsManager(skillsMgr)

	// ── skill registry cache (background refresh from S3) ──────────
	skillCache := skills.NewSkillsRegistryCache(skillsMgr, "")
	skillCache.Start()

	// Register suggest_skill tool (uses skill cache as registry)
	toolReg.Register(tool.NewSuggestSkillTool(&skillRegistryAdapter{cache: skillCache}))

	// Register load_skill tool (always available, not ConditionalTool)
	toolReg.Register(tool.NewLoadSkillTool(&skillContentAdapter{mgr: skillsMgr}))

	// Configure skill registry for system prompt injection (available skills)
	eng.SetSkillRegistry(&engineSkillAdapter{cache: skillCache})

	// GitHub installer for remote skill installation
	skillsInstaller := skills.NewGitHubInstaller(*dir)

	// ── agent presets (embedded defaults + disk overrides from {dir}/agents/) ──
	presetStore := agents.NewPresetStore(*dir)

	// ── heartbeat scheduler ─────────────────────────────────────────────
	hbScheduler := heartbeat.New(eng, hub, *dir, cfg.Heartbeat)

	// Sync heartbeat-enabled state to engine (controls system prompt injection)
	eng.SetHeartbeatEnabled(cfg.Heartbeat.Enabled)

	// Refusal fallback: when a model refuses a turn (safety classifier), the
	// engine transparently retries with a more permissive one. It is opt-in:
	// both SHADOW_REFUSAL_FALLBACK_PROVIDER and SHADOW_REFUSAL_FALLBACK_MODEL
	// must be set and the provider must be registered. There is no built-in
	// default, so the fallback never points at a provider Shadow does not ship.
	fallbackProv := os.Getenv("SHADOW_REFUSAL_FALLBACK_PROVIDER")
	fallbackModel := os.Getenv("SHADOW_REFUSAL_FALLBACK_MODEL")
	if fallbackProv != "" && fallbackModel != "" {
		if fbProvider, ok := providerRegistry.Get(fallbackProv); ok {
			eng.SetRefusalFallback(fallbackProv, fallbackModel)
			// Wire compaction fallback so an empty summary (often a silent safety
			// refusal) retries with the same model used for turn refusals.
			ctxMgr.SetCompactionFallback(fbProvider, fallbackModel)
			slog.Info("refusal fallback configured", "provider", fallbackProv, "model", fallbackModel)
		} else {
			slog.Warn("refusal fallback ignored: provider not registered", "provider", fallbackProv)
		}
	} else {
		slog.Info("refusal fallback disabled: set SHADOW_REFUSAL_FALLBACK_PROVIDER and SHADOW_REFUSAL_FALLBACK_MODEL to enable it")
	}

	// Telemetry disabled in Shadow
	var collector *telemetry.Collector
	_ = collector

	// Wire telemetry into engine so LLM calls, tokens, and errors are tracked.
	if collector != nil {
		eng.SetTelemetry(collector)
		plansTool.SetTelemetry(collector)
		mcpMgr.SetTelemetry(collector)
	}

	// ── config manager (runtime config API) ─────────────────────────────
	cfgMgr := api.NewConfigManager(*dir, cfg)

	// Feature flags — always-enabled stub
	flagsMgr := flags.NewManager(flags.DefaultConfig(), *dir, hub, collector)

	// Wire feature flags into invoke/delegate tools and engine (created earlier with nil flags).
	invokeTool.SetFlagReader(flagsMgr)
	delegateTool.SetFlagReader(flagsMgr)
	eng.SetFlagReader(flagsMgr)
	ctxMgr.SetFlagReader(flagsMgr)


	// ── verificador de segurança do bash ─────────────────────────────────
	// Hard-blocks estão sempre ativos (independente de feature flags).
	bashSafety := tool.NewSafetyChecker(flagsMgr)
	bashTool.SetSafety(bashSafety)
	if collector != nil {
		bashSafety.SetTelemetry(collector)
	}



	// Register runtime update callbacks:
	// 1. Provider/Model defaults
	cfgMgr.OnChange(func(c *config.Config) {
		if c.Provider != "" && c.Model != "" {
			providerRegistry.SetDefault(c.Provider, c.Model)
			slog.Info("config: updated default provider/model", "provider", c.Provider, "model", c.Model)
		}
	})

	// 2. Permission config
	cfgMgr.OnChange(func(c *config.Config) {
		if c.Permission != nil {
			permMgr.UpdateConfig(c.Permission)
			slog.Info("config: updated permissions")
		}
	})

	// 3. Compaction prompt + settings
	cfgMgr.OnChange(func(c *config.Config) {
		if c.Agent.Compaction.Prompt != "" {
			ctxMgr.UpdatePrompt(c.Agent.Compaction.Prompt)
			slog.Info("config: updated compaction prompt")
		}
		ctxMgr.SetThreshold(c.Agent.Compaction.EffectiveThreshold())
		ctxMgr.SetRecentMessages(c.Agent.Compaction.EffectiveRecentMessages())
	})

	// 4. MCP servers — reconcile config changes (mcpMgr nunca é nil)
	cfgMgr.OnChange(func(c *config.Config) {
		mcpMgr.Reconcile(context.Background(), c.MCP)
		slog.Info("config: reconciled MCP servers")
	})

	// 5. Skills — update disabled list
	cfgMgr.OnChange(func(c *config.Config) {
		skillsMgr.UpdateDisabled(c.Skills.Disabled)
		slog.Info("config: updated skills disabled list", "count", len(c.Skills.Disabled))
	})

	// 6. Heartbeat — reschedule on config change
	cfgMgr.OnChange(func(c *config.Config) {
		hbScheduler.Reschedule(context.Background(), c.Heartbeat)
		eng.SetHeartbeatEnabled(c.Heartbeat.Enabled)
		slog.Info("config: updated heartbeat config", "enabled", c.Heartbeat.Enabled, "interval", c.Heartbeat.Interval)
	})

	// 6b. Heartbeat auto-disable — persiste no opencode.json quando 3x confused
	hbScheduler.SetOnAutoDisable(func() {
		patch := json.RawMessage(`{"heartbeat":{"enabled":false}}`)
		if _, err := cfgMgr.Merge(patch); err != nil {
			slog.Error("heartbeat auto-disable: failed to persist config", "err", err)
		}
	})

	// 6c. Heartbeat telemetry — métricas de execução, tokens, auto-disable
	if collector != nil {
		hbScheduler.SetTelemetry(&heartbeatTelemetryAdapter{c: collector})
	}

	// 6d. Heartbeat feature flag — rollout gradual via Houston
	hbScheduler.SetFlags(&heartbeatFlagAdapter{m: flagsMgr}, string(flags.FlagIsEnableHeartbeat))

	// ── HTTP server ─────────────────────────────────────────────────────
	pluginEvents := api.NewPluginEventBus()

	// ── workflow service ────────────────────────────────────────────────
	wfSessionAdapter := &workflowSessionAdapter{store: store}
	wfBroadcaster := &workflowBroadcastAdapter{hub: hub, dir: *dir}
	wfMemory := &workflowMemoryAdapter{store: store}
	wfSvc := workflow.NewService(wfStore, wfSessionAdapter, eng, wfBroadcaster, wfMemory)
	// Clean stale runs from previous crashes
	if cleaned, err := wfSvc.CleanStaleRuns(context.Background()); err == nil && cleaned > 0 {
		slog.Info("cleaned stale workflow runs", "count", cleaned)
	}

	ollamaCtl := ollamactl.New()

	// ── project cortex ────────────────────────────────────────────
	// Per-project knowledge graph: decisions, patterns, pending items, key files,
	// notes. Injected into the system prompt and editable via API + agent tool.
	cortexStore := cortex.NewStore(*dir)
	cortexHandler := cortex.NewHandler(cortexStore)
	eng.SetCortexStore(cortexStore)
	toolReg.Register(tool.NewCortexUpdateTool(cortexStore))

	// ── workflow tool ───────────────────────────────
	// Exposes workflow management to the agent (list/create/run/status).
	toolReg.Register(tool.NewWorkflowTool(wfSvc))

	// ── cronjob (tarefas agendadas) ─────────────────────────────────────
	// The router only registers /cronjob when both the store and the scheduler
	// are present, so they are wired here. A dedicated SQLite file keeps
	// cronjob writes off the session database.
	cronjobDBPath := filepath.Join(*dir, "cronjob.db")
	cronjobDB, err := sql.Open("sqlite", fmt.Sprintf("%s?_pragma=busy_timeout(10000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(ON)", cronjobDBPath))
	if err != nil {
		slog.Error("failed to open cronjob database", "path", cronjobDBPath, "err", err)
		os.Exit(1)
	}
	cronjobStore, err := cronjob.NewStore(cronjobDB)
	if err != nil {
		slog.Error("failed to init cronjob store", "err", err)
		_ = cronjobDB.Close()
		os.Exit(1)
	}
	cronjobSched := cronjob.NewScheduler(
		cronjobStore,
		&cronjobEngineAdapter{eng: eng},
		hub,
		&cronjobAgentAdapter{store: store},
		&cronjobModelAdapter{registry: providerRegistry},
		*dir,
	)
	cronjobSched.SetFlags(&heartbeatFlagAdapter{m: flagsMgr}, string(flags.FlagIsEnableCronjobs))
	slog.Info("cronjob store and scheduler initialized", "path", cronjobDBPath)

	router := api.NewRouter(&api.Dependencies{
		Store:                store,
		ForkStore:            store,
		Agents:               store,
		Memory:               store,
		Profile:              store,
		Hub:                  hub,
		Engine:               eng,
		Registry:             providerRegistry,
		Config:               cfg,
		ConfigManager:        cfgMgr,
		Questions:            questions,
		Delegates:            delegates,
		Auth:                 authMgr,
		MCP:                  mcpMgr,
		Plans:                plansTool,
		Skills:               skillsMgr,
		SkillsInstaller:      skillsInstaller,
		Presets:              presetStore,
		Heartbeat:            hbScheduler,
		PluginEvents:         pluginEvents,
		PluginSessionTracker: api.NewPluginSessionTracker(),
		Telemetry:            collector,
		Usage:                store,
		Preferences:           store,
		LogFile:              logFileWriter,
		Flags:                flagsMgr,
		Debug:                *debug,
		Dir:                  *dir,
		OnTokenSaved: func(_ string) {}, // no-op: Copilot removed
		OnOpenRouterFreeKeySaved: func(key string) {
			openRouterFreeProv.UpdateKey(key)
		},
		OnSessionDeleted: func(_ string) {}, // no-op: SDK removed
		Workflow:         wfSvc,
		OllamaCtl:        ollamaCtl,
		Cortex:           cortexHandler,
		TokenRotator:     tokenRotator,
		CronjobStore:     cronjobStore,
		CronjobScheduler: cronjobSched,
	})

	listenHost := *host
	if listenHost == "" {
		listenHost = "127.0.0.1"
	}
	addr := net.JoinHostPort(listenHost, fmt.Sprintf("%d", *port))
	srv := api.NewServer(addr, router)

	// ── graceful shutdown ───────────────────────────────────────────────
	ctx, stop := signal.NotifyContext(context.Background(), shutdownSignals()...)
	defer stop()

	// Start heartbeat scheduler (after all deps wired, before server starts serving)
	hbScheduler.Start(ctx)

	// Start cronjob scheduler (loads the enabled jobs from the database)
	cronjobSched.Start(ctx)

	// Start telemetry collector (background goroutines)
	if collector != nil {
		collector.Start(ctx)
		// Emit app.started event
		collector.TrackLog(telemetry.LogEvent{
			Message:  telemetry.EventAppStarted,
			Severity: telemetry.SeverityInfo,
			Module:   "main",
			Attributes: map[string]string{
				"version":    "2.0.0",
				"port":       fmt.Sprintf("%d", *port),
				"debug":      fmt.Sprintf("%t", *debug),
				"go_version": runtime.Version(),
				"go_os":      runtime.GOOS,
				"go_arch":    runtime.GOARCH,
			},
		})
	}

	// Start flags manager (Houston feature flags polling)
	flagsMgr.Start(ctx)

	go func() {
		slog.Info("listening", "addr", addr)
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			slog.Error("server error", "err", err)
			os.Exit(1)
		}
	}()

	<-ctx.Done()
	slog.Info("shutting down...")

	// Stop heartbeat scheduler (persists history to disk)
	hbScheduler.Stop()

	// Stop cronjob scheduler (waits for running jobs)
	cronjobSched.Stop()

	// Stop telemetry collector (flushes remaining events)
	if collector != nil {
		collector.Stop()
	}

	// Stop flags manager (stops polling goroutine)
	flagsMgr.Stop()

	// Stop SSE keepalive ticker
	hub.Stop()

	// Stop plugin registry cache
	pluginCache.Stop()

	// Stop skill registry cache
	skillCache.Stop()

	// Close MCP servers
	mcpMgr.CloseAll()

	// Stop Ollama if we started it
	ollamaCtl.Cleanup()


	shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		slog.Error("shutdown error", "err", err)
	}

	_ = cronjobDB.Close()

	logFileWriter.Close()
	slog.Info("bye shadow")
}

// resolveTokenRotator builds the auth rotator from GHOST_AUTH_TOKEN.
// It returns (nil, nil) only when the operator explicitly opted out of auth
// with --insecure-no-auth; an empty token without that flag is an error, so the
// server fails closed instead of serving an unauthenticated API.
func resolveTokenRotator(bootstrap string, allowInsecure bool) (*api.TokenRotator, error) {
	bootstrap = strings.TrimSpace(bootstrap)
	if bootstrap == "" {
		if allowInsecure {
			return nil, nil
		}
		return nil, errors.New("GHOST_AUTH_TOKEN is not set")
	}
	return api.NewTokenRotator(bootstrap)
}

// cronjobAgentAdapter resolves an agent for the cronjob scheduler, serializing
// it the same way the invoke/delegate tools do so the child session inherits
// persona, skills and memory policy.
type cronjobAgentAdapter struct {
	store session.Store
}

func (a *cronjobAgentAdapter) GetAgentConfig(id string) (string, string, string, error) {
	ag, err := a.store.GetAgent(id)
	if err != nil {
		return "", "", "", err
	}
	cfgJSON, err := json.Marshal(map[string]any{
		"agentId":    ag.ID,
		"name":       ag.Name,
		"role":       ag.Role,
		"emoji":      ag.Emoji,
		"avatar":     ag.Avatar,
		"tone":       ag.Tone,
		"behavior":   ag.Behavior,
		"skillSlugs": ag.SkillSlugs,
		"metadata":   ag.Metadata,
	})
	if err != nil {
		return "", "", "", err
	}
	return string(cfgJSON), ag.Name, ag.Emoji, nil
}

// cronjobModelAdapter exposes the registry default to the cronjob scheduler,
// used when a job carries no model override.
type cronjobModelAdapter struct {
	registry *provider.Registry
}

func (a *cronjobModelAdapter) DefaultProviderID() string {
	if p := a.registry.Default(); p != nil {
		return p.ID()
	}
	return ""
}

func (a *cronjobModelAdapter) DefaultModelID() string {
	return a.registry.DefaultModel()
}

// cronjobEngineAdapter adapts *engine.Engine to cronjob.EngineRunner.
// The engine creates the child session internally and does not hand its id
// back, so the run row records an empty session id.
type cronjobEngineAdapter struct {
	eng *engine.Engine
}

func (a *cronjobEngineAdapter) RunSubAgentWithConfig(
	ctx context.Context,
	prompt, agentConfigJSON, parentSessionID, directory, modelID, providerID, description, toolCallID string,
) (string, string, error) {
	result, err := a.eng.RunSubAgentWithConfig(
		ctx, prompt, agentConfigJSON, parentSessionID, directory, modelID, providerID, description, toolCallID,
	)
	return result, "", err
}

func (a *cronjobEngineAdapter) IsActive() bool {
	return a.eng.IsActive()
}

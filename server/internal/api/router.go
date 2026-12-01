// Package api provides HTTP routing for the Shadow server.
package api

import (
	"fmt"
	"net/http"

	"github.com/kear07/ghost-server/internal/agents"
	"github.com/kear07/ghost-server/internal/auth"
	"github.com/kear07/ghost-server/internal/authchain"
	"github.com/kear07/ghost-server/internal/backup"
	"github.com/kear07/ghost-server/internal/config"
	"github.com/kear07/ghost-server/internal/cronjob"
	"github.com/kear07/ghost-server/internal/flags"
	"github.com/kear07/ghost-server/internal/heartbeat"
	"github.com/kear07/ghost-server/internal/mcp"
	"github.com/kear07/ghost-server/internal/ollamactl"
	"github.com/kear07/ghost-server/internal/provider"
	"github.com/kear07/ghost-server/internal/session"
	"github.com/kear07/ghost-server/internal/skills"
	"github.com/kear07/ghost-server/internal/telemetry"
	"github.com/kear07/ghost-server/internal/tool"
	"github.com/kear07/ghost-server/internal/workflow"
)

// SessionStore is the interface the API layer uses for session persistence.
// Matches session.Store but defined here so the router doesn't depend on
// concrete implementations.
type SessionStore interface {
	CreateSession(s *session.Session) error
	GetSession(id string) (*session.Session, error)
	ListSessions() ([]*session.Session, error)
	UpdateSession(id string, title string) error
	UpdateSessionModel(id string, providerID, modelID, variant string) error
	DeleteSession(id string) error
	DeleteMessage(messageID string) error
	GetMessages(sessionID string) ([]*session.Message, error)
	GetMessagesPage(req session.MessagePageRequest) (*session.MessagesPage, error)
	CountMessages(sessionID string) (int, error)
	GetSessionParts(sessionID string) ([]*session.Part, error)
	GetPartsForMessages(messageIDs []string) ([]*session.Part, error)
	GetTodos(sessionID string) ([]*session.Todo, error)
	ListAllSessionAgents() (map[string][]session.SessionAgent, error)
}

// ForkSessionStore is the subset of session.Store needed by handleForkSession.
type ForkSessionStore interface {
	SessionStore
	ForkSession(sourceSessionID, upToMessageID string) (*session.Session, error)
}

// AgentStore is the interface the API layer uses for agent persistence.
// Matches the agent-related subset of session.Store.
type AgentStore interface {
	CreateAgent(a *session.Agent) error
	GetAgent(id string) (*session.Agent, error)
	ListAgents(includeArchived bool) ([]*session.Agent, error)
	UpdateAgent(id string, updates map[string]interface{}) error
	DeleteAgent(id string) error
	BulkUpsertAgents(agents []*session.Agent) (created int, updated int, err error)
	AddAgentToSession(sessionID, agentID, role string) error
	CreateAgentSession(sess *session.Session, agentID, role string) error
	GetSessionAgents(sessionID string) ([]session.SessionAgent, error)
	RemoveAgentFromSession(sessionID, agentID string) error
}

// MemoryStore is the interface the API layer uses for memory persistence.
type MemoryStore interface {
	SaveMemory(m *session.Memory) error
	SearchMemories(query string, memType string, limit int) ([]*session.Memory, error)
	ListMemories(memType string, limit int) ([]*session.Memory, error)
	DeleteMemory(id string) error
	GetRecentMemories(limit int) ([]*session.Memory, error)
	ResetMemories() (int64, error)
	CountMemoriesByType() (map[string]int, error)
	ListMemoriesPage(memType string, limit, offset int) (*session.MemoryPage, error)
	SearchMemoriesPage(query, memType string, limit, offset int) (*session.MemoryPage, error)
	GetAllMemories() ([]*session.Memory, error)
	BulkSaveMemories(memories []*session.Memory) (int, error)
}

// ProviderRegistry is the interface for listing providers/models.
type ProviderRegistry interface {
	AllModels() map[string][]provider.Model
}

// TokenUpdater is called after a new OAuth token is saved, so the provider
// can update its in-memory token without requiring a server restart.
type TokenUpdater func(token string)

// Dependencies holds all the components the API handlers need.
// AnthropicKeyUpdater is called when the Anthropic API key is saved or deleted,
// so the provider can update its in-memory key and base URL without restart.
type AnthropicKeyUpdater func(key string, baseURL string)


// OpenAIKeyUpdater is called when the OpenAI API key is saved or deleted.
type OpenAIKeyUpdater func(key string)

// GoogleKeyUpdater is called when the Google API key is saved or deleted.
type GoogleKeyUpdater func(key string)

// CortexHandler provides HTTP handler methods for the project cortex.
type CortexHandler interface {
	HandleGet(w http.ResponseWriter, r *http.Request)
	HandleUpdate(w http.ResponseWriter, r *http.Request)
	HandleReplace(w http.ResponseWriter, r *http.Request)
}

// PreferenceStore is the interface for learned preference persistence.
type PreferenceStore interface {
	ListPreferences() ([]*session.LearnedPreference, error)
	DismissPreference(id string) error
}

type Dependencies struct {
	Store            SessionStore
	ForkStore        ForkSessionStore
	Agents           AgentStore
	Memory           MemoryStore
	Profile          ProfileStore
	Hub              *SSEHub
	Engine           EngineInterface
	Registry         ProviderRegistry
	Config           *config.Config
	ConfigManager    *ConfigManager
	Questions        *QuestionManager
	Delegates        *DelegateManager
	Auth             *auth.Manager
	MCP              *mcp.Manager
	Plans            *tool.PlansTool
	Skills           *skills.Manager
	SkillsInstaller  *skills.GitHubInstaller
	Heartbeat        *heartbeat.Scheduler
	OnTokenSaved          TokenUpdater // updates copilot provider in-memory token
	OnAnthropicKeySaved   AnthropicKeyUpdater // updates anthropic provider in-memory key + base URL
	OnOpenAIKeySaved      OpenAIKeyUpdater // updates openai provider in-memory key
	OnOpenRouterFreeKeySaved OpenRouterFreeKeyUpdater
	OnGoogleKeySaved      GoogleKeyUpdater // updates google provider in-memory key
	OnSessionDeleted      func(sessionID string) // cleanup callback when a session is deleted
	PluginEvents          *PluginEventBus // SSE event bus for plugin ? host communication
	PluginSessionTracker  *PluginSessionTracker // tracks active session for plugin endpoints
	Presets               *agents.PresetStore   // agent presets (embedded + disk)
	Telemetry             *telemetry.Collector // telemetry collector — may be nil
	Usage                 UsageStore           // usage/analytics queries (session.Store implements this)
	Preferences           PreferenceStore      // learned user preferences
	LogFile               *LogFileWriter       // switchable log file writer (nil-safe)
	Flags            flags.FlagReader // Feature flags Houston (interface somente leitura para handlers)
	AuthChain        *authchain.Manager // Auth chain stub — disabled in Shadow
	Debug            bool         // enable debug middleware (HTTP traffic via SSE)
	Dir              string       // data directory (for SSE broadcast scoping)
	NoisyPaths       []string     // HTTP paths to log at DEBUG level (config-driven)
	Workflow         *workflow.Service  // Workflow orchestration service — nil = disabled
	Backup           *backup.Service    // Google Drive backup service — nil = disabled
	CronjobStore     *cronjob.Store     // cronjob persistence (nil = disabled)
	CronjobScheduler *cronjob.Scheduler // cronjob scheduler (nil = disabled)
	OllamaCtl        *ollamactl.Controller // Ollama process lifecycle
	Cortex           CortexHandler         // Project cortex (per-directory knowledge graph) — nil = disabled
	TokenRotator     *TokenRotator          // Auth token rotation — nil = no token auth (backward compat)
}

// arenaRegistry narrows the provider registry dependency to the concrete
// *provider.Registry the arena handler needs. It returns nil when the
// dependency carries another implementation (for example a test double), and
// the handler then answers 503 instead of panicking on a type assertion.
func arenaRegistry(reg ProviderRegistry) *provider.Registry {
	concrete, ok := reg.(*provider.Registry)
	if !ok {
		return nil
	}
	return concrete
}

// NewRouter creates an http.Handler with all routes registered.
// Uses Go 1.22+ method patterns on http.ServeMux.
func NewRouter(deps *Dependencies) http.Handler {
	mux := http.NewServeMux()

	// -- arena (parallel godmode) --
	mux.HandleFunc("POST /arena/run", handleArenaRun(arenaRegistry(deps.Registry)))

	// — sessions ———————————————————————————————————————————————————————————————
	mux.HandleFunc("GET /session", handleListSessions(deps.Store))
	mux.HandleFunc("POST /session", handleCreateSession(deps.Store, deps.Telemetry))
	mux.HandleFunc("GET /session/active", handleGetActiveSessions(deps.Engine))
	mux.HandleFunc("GET /session/{id}", handleGetSession(deps.Store, deps.Agents))
	mux.HandleFunc("GET /session/{id}/message", handleGetSessionMessages(deps.Store, deps.Agents))
	mux.HandleFunc("POST /session/{id}/prompt_async", handlePromptSession(deps.Engine, deps.Profile))
	mux.HandleFunc("POST /session/{id}/abort", handleAbortSession(deps.Engine))
	mux.HandleFunc("POST /session/{id}/compact", handleCompactSession(deps.Engine))
	mux.HandleFunc("DELETE /session/{id}/message/{msgId}", handleDeleteMessage(deps.Store))
	mux.HandleFunc("DELETE /session/{id}", handleDeleteSession(deps.Store, deps.MCP, deps.Dir, deps.OnSessionDeleted))
	mux.HandleFunc("PATCH /session/{id}", handleUpdateSession(deps.Store, deps.Telemetry))
	mux.HandleFunc("GET /session/{id}/todo", handleGetSessionTodos(deps.Store))
	if deps.ForkStore != nil {
		mux.HandleFunc("POST /session/{id}/fork", handleForkSession(deps.ForkStore, deps.Agents, deps.Flags, deps.Telemetry))
	}

	// — agents ————————————————————————————————————————————————————————————————
	if deps.Agents != nil {
		mux.HandleFunc("GET /agent", handleListAgents(deps.Agents))
		mux.HandleFunc("POST /agent", handleCreateAgent(deps.Agents))
		mux.HandleFunc("POST /agent/generate", handleGenerateAgent(deps.Engine))
		mux.HandleFunc("POST /agent/migrate", handleMigrateAgents(deps.Agents))
		mux.HandleFunc("GET /agent/{id}", handleGetAgent(deps.Agents))
		mux.HandleFunc("PATCH /agent/{id}", handleUpdateAgent(deps.Agents))
		mux.HandleFunc("DELETE /agent/{id}", handleDeleteAgent(deps.Agents))
		mux.HandleFunc("POST /agent/{id}/session", handleCreateAgentSession(deps.Agents))
	}
	// — agent presets —————————————————————————————————————————————————————————
	if deps.Presets != nil {
		mux.HandleFunc("GET /agent/presets", handleListPresets(deps.Presets))
		mux.HandleFunc("GET /agent/presets/{role}", handleGetPreset(deps.Presets))
		mux.HandleFunc("POST /agent/presets/reload", handleReloadPresets(deps.Presets))
	}

	// — plans ————————————————————————————————————————————————————————————————
	if deps.Plans != nil {
		mux.HandleFunc("GET /plans", handleListPlans(deps.Plans))
		mux.HandleFunc("GET /plans/{id}", handleGetPlan(deps.Plans))
		mux.HandleFunc("GET /plans/{id}/raw", handleGetPlanRaw(deps.Plans))
		mux.HandleFunc("DELETE /plans/{id}", handleDeletePlan(deps.Plans))
	}

	// — skills ————————————————————————————————————————————————————————————————
	if deps.Skills != nil {
		mux.HandleFunc("GET /skills", handleListSkills(deps.Skills))
		mux.HandleFunc("POST /skills", handleCreateSkill(deps.Skills, deps.Hub, deps.Telemetry))
		mux.HandleFunc("DELETE /skills/{slug}", handleDeleteSkill(deps.Skills, deps.Hub, deps.Telemetry))
		mux.HandleFunc("POST /skills/{slug}/toggle", handleToggleSkill(deps.Skills, deps.ConfigManager, deps.Hub, deps.Telemetry))
		mux.HandleFunc("POST /skills/reload", handleReloadSkills(deps.Skills, deps.Hub))
		mux.HandleFunc("GET /skills/registry", handleSkillsRegistry(deps.Skills))
		mux.HandleFunc("POST /skills/install-registry", handleInstallRegistrySkill(deps.Skills, deps.Hub, deps.Telemetry))
		if deps.SkillsInstaller != nil {
			mux.HandleFunc("POST /skills/install", handleInstallSkill(deps.Skills, deps.SkillsInstaller, deps.Hub, deps.Telemetry))
			mux.HandleFunc("GET /skills/remote", handleListRemoteSkills(deps.SkillsInstaller))
		}
	}

	// — questions / permissions ———————————————————————————————————————————————
	mux.HandleFunc("POST /question/{id}/reply", handleReplyQuestion(deps.Questions))
	mux.HandleFunc("POST /question/{id}/reject", handleRejectQuestion(deps.Questions))
	mux.HandleFunc("POST /session/{id}/permissions/{reqID}", handleReplyPermission(deps.Questions))

	// — delegate ——————————————————————————————————————————————————————————————
	mux.HandleFunc("POST /delegate/{id}/{action}", handleDelegateAction(deps.Delegates))
	// — image ————————————————————————————————————————————————————————————————
	mux.HandleFunc("POST /image/compress", handleCompressImage(deps.Telemetry))
	// — providers —————————————————————————————————————————————————————————————
	mux.HandleFunc("GET /config/providers", handleListProviders(deps.Registry))



	// — config ———————————————————————————————————————————————————————————————
	if deps.ConfigManager != nil {
		mux.HandleFunc("GET /config", handleGetConfig(deps.ConfigManager))
		mux.HandleFunc("PUT /config", handlePutConfig(deps.ConfigManager, deps.Telemetry))
		mux.HandleFunc("PATCH /config", handlePatchConfig(deps.ConfigManager, deps.Telemetry))
	}

	// — log file toggle ——————————————————————————————————————————————————————
	if deps.LogFile != nil {
		mux.HandleFunc("GET /config/log-file", handleLogFile(deps.LogFile))
		mux.HandleFunc("PUT /config/log-file", handleLogFile(deps.LogFile))
	}

	mux.HandleFunc("GET /provider", handleListProviderStatus(deps.Registry, deps.Auth))
	mux.HandleFunc("GET /provider/auth", handleGetProviderAuth(deps.Auth, deps.Registry))
	mux.HandleFunc("POST /provider/ollama/start", handleStartOllama(deps.OllamaCtl))
	mux.HandleFunc("POST /provider/ollama/stop", handleStopOllama(deps.OllamaCtl))
	mux.HandleFunc("POST /auth/{id}", handleSetAuth(deps.Auth, deps.OnTokenSaved, deps.OnOpenRouterFreeKeySaved))
	mux.HandleFunc("DELETE /auth/{id}", handleDeleteAuth(deps.Auth, deps.OnTokenSaved))

	// — MCP ———————————————————————————————————————————————————————————————————
	mux.HandleFunc("GET /mcp", handleListMCP(deps.MCP))
	mux.HandleFunc("GET /mcp/health", handleMCPHealth(deps.MCP))
	mux.HandleFunc("GET /mcp/tools", handleMCPTools(deps.MCP))
	mux.HandleFunc("POST /mcp/{key}/connect", handleConnectMCP(deps.MCP, deps.Telemetry))
	mux.HandleFunc("POST /mcp/{key}/disconnect", handleDisconnectMCP(deps.MCP, deps.Telemetry))
	mux.HandleFunc("POST /mcp/reconnect", handleReconnectAllMCP(deps.MCP, deps.Telemetry))

	// — MCP OAuth —————————————————————————————————————————————————————————————
	mux.HandleFunc("GET /mcp/{key}/auth/status", handleMCPOAuthStatus(deps.MCP))
	mux.HandleFunc("POST /mcp/{key}/auth/logout", handleMCPOAuthLogout(deps.MCP))

	// — plugins ———————————————————————————————————————————————————————————————
	mux.HandleFunc("GET /plugins", handleListPlugins(deps.Dir))
	mux.HandleFunc("GET /plugins/registry", handlePluginRegistry(deps.Dir))
	mux.HandleFunc("POST /plugins/install", handleInstallPlugin(deps.Dir, deps.Telemetry))
	mux.HandleFunc("GET /plugins/{id}", handleGetPlugin(deps.Dir))
	mux.HandleFunc("GET /plugins/{id}/static/{path...}", handlePluginStatic(deps.Dir))
	mux.HandleFunc("PUT /plugins/{id}/settings", handleUpdatePluginSettings(deps.Dir))
	mux.HandleFunc("DELETE /plugins/{id}", handleDeletePlugin(deps.Dir, deps.Telemetry))
	if deps.ConfigManager != nil {
		mux.HandleFunc("GET /plugins/config", handleGetPluginConfig(deps.ConfigManager))
		mux.HandleFunc("POST /plugins/{id}/register", handleRegisterPlugin(deps.ConfigManager, deps.Telemetry))
		mux.HandleFunc("DELETE /plugins/{id}/register", handleUnregisterPlugin(deps.ConfigManager, deps.Telemetry))
	}
	if deps.PluginEvents != nil {
		mux.HandleFunc("POST /plugins/{id}/event", handlePluginEvent(deps.PluginEvents))
		mux.HandleFunc("GET /plugins/{id}/events", handlePluginEvents(deps.PluginEvents))
		mux.HandleFunc("GET /plugins/{id}/debug", handlePluginDebug(deps.PluginEvents))
	}
	if deps.PluginSessionTracker != nil {
		mux.HandleFunc("GET /plugins/session-context", handlePluginSessionContext(deps.PluginSessionTracker))
		mux.HandleFunc("POST /plugins/session-context", handleUpdatePluginSessionContext(deps.PluginSessionTracker))
	}
	if deps.Profile != nil {
		mux.HandleFunc("GET /plugins/user-info", handlePluginUserInfo(deps.Profile))
	}

	// — heartbeat —————————————————————————————————————————————————————————————
	if deps.Heartbeat != nil {
		mux.HandleFunc("GET /heartbeat/status", handleGetHeartbeatStatus(deps.Heartbeat))
		mux.HandleFunc("POST /heartbeat/run", handleRunHeartbeat(deps.Heartbeat))
		mux.HandleFunc("GET /heartbeat/history", handleGetHeartbeatHistory(deps.Heartbeat))
		mux.HandleFunc("PUT /heartbeat/checklist", handlePutHeartbeatChecklist(deps.Heartbeat))
	}

	// — cortex (per-project knowledge graph) ——————————————————————————————————
	if deps.Cortex != nil {
		mux.HandleFunc("GET /cortex", deps.Cortex.HandleGet)
		mux.HandleFunc("PATCH /cortex", deps.Cortex.HandleUpdate)
		mux.HandleFunc("PUT /cortex", deps.Cortex.HandleReplace)
	}

	// — flags (Houston feature flags) ————————————————————————————————————————
	if deps.Flags != nil {
		flags.RegisterRoutes(mux, deps.Flags)
	}

	// — setup / profile ——————————————————————————————————————————————————————
	if deps.Profile != nil {
		mux.HandleFunc("GET /setup/status", handleSetupStatus(deps.Profile))
		mux.HandleFunc("GET /setup/infer", handleSetupInfer())
		mux.HandleFunc("POST /setup/complete", handleSetupComplete(deps.Profile))
		mux.HandleFunc("PATCH /setup/profile", handleSetupPatchProfile(deps.Profile))
		mux.HandleFunc("DELETE /setup", handleSetupReset(deps.Profile))
	}

	// — bootstrap / dependencies ——————————————————————————————————————————————
	mux.HandleFunc("GET /setup/dependencies", handleGetDependencies())
	mux.HandleFunc("POST /setup/dependencies/install", handleInstallDependency())

	// — memory ———————————————————————————————————————————————————————————————
	if deps.Memory != nil {
		mux.HandleFunc("GET /memory", handleListMemories(deps.Memory))
		mux.HandleFunc("GET /memory/search", handleSearchMemories(deps.Memory, deps.Telemetry))
		mux.HandleFunc("GET /memory/types", handleGetMemoryTypes(deps.Memory))
		mux.HandleFunc("GET /memory/context", handleGetMemoryContext(deps.Memory))
		mux.HandleFunc("GET /memory/export", handleExportMemories(deps.Memory))
		mux.HandleFunc("POST /memory", handleCreateMemory(deps.Memory, deps.Telemetry))
		mux.HandleFunc("POST /memory/import", handleImportMemories(deps.Memory))
		mux.HandleFunc("DELETE /memory", handleResetMemories(deps.Memory))
		mux.HandleFunc("DELETE /memory/{id}", handleDeleteMemory(deps.Memory))
	}

	// — learned preferences ——————————————————————————————————————————————————
	if deps.Preferences != nil {
		mux.HandleFunc("GET /preferences", handleListPreferences(deps.Preferences))
		mux.HandleFunc("DELETE /preferences/{id}", handleDismissPreference(deps.Preferences))
	}

	// — SSE ———————————————————————————————————————————————————————————————————
	mux.Handle("GET /event", deps.Hub)

	// — telemetry —————————————————————————————————————————————————————————————
	telemetry.RegisterRoutes(mux, deps.Telemetry)

	// — usage / analytics —————————————————————————————————————————————————————
	if deps.Usage != nil {
		mux.HandleFunc("GET /usage", handleGetUsageAll(deps.Usage))
		mux.HandleFunc("GET /usage/summary", handleGetUsageSummary(deps.Usage))
		mux.HandleFunc("GET /usage/by-model", handleGetUsageByModel(deps.Usage))
		mux.HandleFunc("GET /usage/daily", handleGetUsageDaily(deps.Usage))
		mux.HandleFunc("GET /usage/by-tool", handleGetUsageByTool(deps.Usage))
	}

	// — SDK metrics (Copilot SDK specific) —————————————————————————————————

	// — workflow —————————————————————————————————————————————————————————————
	// Route structure avoids Go 1.22 ServeMux ambiguity between {id} and literal segments.
	// Run-specific routes use /wfrun/ prefix to avoid collision with /workflow/{id}/runs.
	if deps.Workflow != nil {
		mux.HandleFunc("GET /workflow", handleListWorkflows(deps.Workflow))
		mux.HandleFunc("POST /workflow", handleCreateWorkflow(deps.Workflow))
		mux.HandleFunc("POST /workflow/import", handleImportWorkflows(deps.Workflow))
		mux.HandleFunc("POST /workflow/configure-preset", handleConfigurePreset(deps.Workflow))
		mux.HandleFunc("GET /workflow/runs", handleListAllRuns(deps.Workflow))
		mux.HandleFunc("GET /workflow/{id}", handleGetWorkflow(deps.Workflow))
		mux.HandleFunc("PUT /workflow/{id}", handleUpdateWorkflow(deps.Workflow))
		mux.HandleFunc("DELETE /workflow/{id}", handleDeleteWorkflow(deps.Workflow))
		mux.HandleFunc("POST /workflow/{id}/duplicate", handleDuplicateWorkflow(deps.Workflow))
		mux.HandleFunc("POST /workflow/{id}/run", handleStartRun(deps.Workflow))
		mux.HandleFunc("GET /workflow/{id}/runs", handleListRuns(deps.Workflow))
		mux.HandleFunc("GET /wfrun/{runId}", handleGetRun(deps.Workflow))
		mux.HandleFunc("DELETE /wfrun/{runId}", handleDeleteRun(deps.Workflow))
		mux.HandleFunc("POST /wfrun/{runId}/cancel", handleCancelRun(deps.Workflow))
		mux.HandleFunc("POST /wfrun/{runId}/resume", handleResumeRun(deps.Workflow))
	}

	// --- cronjob (tarefas agendadas) -------------------------------------
	if deps.CronjobStore != nil && deps.CronjobScheduler != nil {
		guard := cronjobGuard(deps.Flags)
		mux.HandleFunc("GET /cronjob", guard(handleListCronjobs(deps.CronjobStore, deps.CronjobScheduler, deps.Agents)))
		mux.HandleFunc("POST /cronjob", guard(handleCreateCronjob(deps.CronjobStore, deps.CronjobScheduler)))
		mux.HandleFunc("GET /cronjob/{id}", guard(handleGetCronjob(deps.CronjobStore)))
		mux.HandleFunc("PATCH /cronjob/{id}", guard(handleUpdateCronjob(deps.CronjobStore, deps.CronjobScheduler)))
		mux.HandleFunc("DELETE /cronjob/{id}", guard(handleDeleteCronjob(deps.CronjobStore, deps.CronjobScheduler)))
		mux.HandleFunc("POST /cronjob/{id}/run", guard(handleRunCronjob(deps.CronjobScheduler)))
		mux.HandleFunc("GET /cronjob/{id}/runs", guard(handleListCronjobRuns(deps.CronjobStore)))
	}

	// — backup (Google Drive) ———————————————————————————————————————————————
	if deps.Backup != nil {
		registerBackupRoutes(mux, deps.Backup, deps.Hub, deps.Dir, deps.Flags)
	}

	// — health ———————————————————————————————————————————————————————————————
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		fmt.Fprintf(w, `{"status":"ok"}`)
	})

	// — web UI ———————————————————————————————————————————————————————————————
	mux.HandleFunc("GET /favicon.ico", handleFavicon())
	mux.HandleFunc("GET /monitor", handleMonitor())
	// — auth token rotation (opt-in via GHOST_AUTH_TOKEN) ———————————————————
	if deps.TokenRotator != nil {
		mux.HandleFunc("POST /auth/token", HandleTokenExchange(deps.TokenRotator))
	}

	mux.HandleFunc("GET /_debug", handleDebugUI())
	// Root serves debug UI (API-only server, frontend runs separately)
	mux.HandleFunc("GET /{$}", handleDebugUI())

	// Apply middleware chain (outermost first, innermost last):
	//   CORS ? RequestID ? HostValidation ? Debug ? Metrics ? Logging ? handler
	//
	// Execution order per request:
	//   1. CORS          — sets CORS headers for allowed localhost origins, handles OPTIONS preflight
	//   2. RequestID     — generates/propagates X-Request-ID, injects into context
	//   3. HostValidation — rejects non-localhost Host headers (DNS rebinding protection)
	//   4. Debug         — captures request/response for SSE debug monitor (optional)
	//   5. Metrics       — records http.request.duration_seconds histogram
	//   6. Logging       — logs method, path, status, duration, request_id
	//   7. handler (mux) — actual route handler
	//
	// HostValidation is placed AFTER RequestID so rejected requests get an
	// X-Request-ID and appear in access logs/metrics for observability.
	var handler http.Handler = mux
	handler = LoggingMiddleware(deps.NoisyPaths)(handler)
	handler = MetricsMiddleware(deps.Telemetry)(handler)
	if deps.Debug {
		handler = DebugMiddleware(handler, deps.Hub, deps.Dir)
	}
	// Token auth middleware (opt-in). When TokenRotator is set, all requests
	// except exempt paths require a valid rotating Bearer token.
	if deps.TokenRotator != nil {
		exempt := map[string]bool{
			"/auth/token": true,
			"/healthz":    true,
			"/event":      true, // SSE uses query param token
		}
		handler = TokenAuthMiddleware(deps.TokenRotator, exempt)(handler)
	}
	handler = HostValidationMiddleware(handler)
	handler = RequestIDMiddleware(handler)
	handler = CORSMiddleware(handler)

	return handler
}


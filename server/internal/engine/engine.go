package engine

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"math"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/kear07/ghost-server/internal/api"
	"github.com/kear07/ghost-server/internal/config"
	"github.com/kear07/ghost-server/internal/flags"
	"github.com/kear07/ghost-server/internal/mcp"
	"github.com/kear07/ghost-server/internal/provider"
	"github.com/kear07/ghost-server/internal/session"
	"github.com/kear07/ghost-server/internal/skills"
	"github.com/kear07/ghost-server/internal/audit"
	"github.com/kear07/ghost-server/internal/telemetry"
	"github.com/kear07/ghost-server/internal/tool"
)

// maxIterations is the safety limit on agentic loop iterations to prevent
// runaway tool-call loops.
const (
	maxIterations = 1000000

	policyReadOnly = "read-only"
	policyTestOnly = "test-only"

	// agentRetry is the agent flag for silent/retry messages. Used to tag
	// user messages so the frontend converter filters them out.
	agentRetry = "retry"

	// streamStallInitialTimeout is how long to wait for the first event from the LLM stream
	// before considering it stalled.
	streamStallInitialTimeout = 180 * time.Second

	// streamStallInterChunkTimeout is the maximum gap between consecutive stream events
	// before the stream is considered stalled and aborted.
	streamStallInterChunkTimeout = 180 * time.Second
)

// PromptPart represents a single piece of user input (text, file, etc.).
type PromptPart struct {
	Type     string `json:"type"` // "text", "file"
	Text     string `json:"text,omitempty"`
	FilePath string `json:"filePath,omitempty"` // absolute path on disk (new)
	Mime     string `json:"mime,omitempty"`     // kept for backward compat
	URL      string `json:"url,omitempty"`      // kept for backward compat (file:// URL)
	Filename string `json:"filename,omitempty"`
}

// ModelRef identifies a provider + model combination.
type ModelRef struct {
	ProviderID string `json:"providerID"`
	ModelID    string `json:"modelID"`
}

// PromptRequest is the payload received from the HTTP handler.
type PromptRequest struct {
	Parts          []PromptPart `json:"parts"`
	Model          ModelRef     `json:"model"`
	Variant        string       `json:"variant,omitempty"`
	Agent          string       `json:"agent,omitempty"`          // "build" or "plan"
	Silent         bool         `json:"silent,omitempty"`         // true = invisible message (retry/reconnect), hidden from UI
	AgentID        string       `json:"agentId,omitempty"`        // override: use this agent's persona for this message
	McpDisabled    []string     `json:"mcpDisabled,omitempty"`    // per-session MCP blocklist (server keys)
	SkillsDisabled []string     `json:"skillsDisabled,omitempty"` // per-session skills blocklist (unique IDs: source:slug)
	ToolPolicy     string       `json:"toolPolicy,omitempty"`     // "", policyReadOnly, policyTestOnly, "full" — enforced tool filtering
}

// MemoryReader provides read access to persistent memories for auto-injection.
type MemoryReader interface {
	GetRecentMemories(limit int) ([]*session.Memory, error)
	GetScoredMemories(contextTags string, limit int) ([]*session.Memory, error)
	TouchMemory(ids []string) error
}

// ProfileReader provides read access to the user profile for system prompt injection.
type ProfileReader interface {
	GetProfile() (*session.Profile, error)
}

// CortexReader provides read access to the project cortex for system prompt injection.
type CortexReader interface {
	FormatForPrompt() string
}

// CortexPopulator is an optional interface implemented by cortex stores
// that support automatic population. The engine uses this to seed an
// empty cortex with detected stack info on the first session.
type CortexPopulator interface {
	// IsEmpty reports whether the cortex has no entries yet.
	IsEmpty() bool
	// SeedAutoPopulate appends auto-detected stack info to the cortex (deduped)
	// and saves. Any of the slices may be nil.
	SeedAutoPopulate(decisions, patterns, notes, keyFiles []string) error
}

// AvailablePlugin holds the minimal metadata for a not-installed plugin.
type AvailablePlugin struct {
	ID          string
	Name        string
	Description string
	Keywords    []string
}

// PluginRegistryReader provides the list of plugins that are available but not
// installed, used for system prompt injection.
type PluginRegistryReader interface {
	GetAvailablePlugins() []AvailablePlugin
}

// AvailableSkill holds the minimal metadata for a not-installed skill.
type AvailableSkill struct {
	ID          string
	Name        string
	Description string
	Keywords    []string
}

// SkillRegistryReader provides the list of skills that are available but not
// installed, used for system prompt injection.
type SkillRegistryReader interface {
	GetAvailableSkills() []AvailableSkill
}

// activeEntry pairs a cancel function with a generation counter.
// The generation prevents TOCTOU races in Prompt()/goroutine-defer:
// a finishing goroutine only removes its own entry, not a newer one
// registered by a subsequent Prompt() for the same session.
type activeEntry struct {
	cancel context.CancelFunc
	gen    uint64
}

// Engine orchestrates LLM calls and tool execution in an agentic loop.
type Engine struct {
	store        session.Store
	hub          api.Broadcaster
	providers    *provider.Registry
	tools        *tool.Registry
	mcpMgr       *mcp.Manager
	skillsMgr    *skills.Manager
	dataDir      string // ~/.shadow/ — workspace files are read from here on every request
	permissions  *PermissionManager
	context      *ContextManager
	memoryStore  MemoryReader
	profileStore ProfileReader
	dump         *debugDump

	// heartbeatEnabled controls whether heartbeat context is injected
	// into the system prompt. Set via SetHeartbeatEnabled.
	heartbeatEnabled bool

	// summarizer auto-generates summaries of previous sessions.
	summarizer *SessionSummarizer

	// prefLearner passively learns user preferences from conversations.
	prefLearner *PreferenceLearner

	// embeddingSvc generates vector embeddings for semantic memory search.
	embeddingSvc *EmbeddingService

	// cortexStore provides per-project context for prompt injection.
	cortexStore CortexReader

	// pluginRegistry provides available (not-installed) plugin metadata for
	// system prompt injection and the suggest_plugin tool.
	pluginRegistry PluginRegistryReader

	// skillRegistry provides available (not-installed) skill metadata for
	// system prompt injection and the suggest_skill tool.
	skillRegistry SkillRegistryReader

	// flagReader provides feature flag evaluation for conditional behavior.
	// Used to gate features like invoke tool and available-agents prompt injection.
	flagReader flags.FlagReader

	// telemetry is the optional observability collector.
	// When non-nil, the engine emits structured logs and metrics for
	// LLM requests, token usage, session completion, and errors.
	telemetry *telemetry.Collector

	// audit is the optional security audit pipeline collector.
	// When non-nil, emits an AuditEvent after every tool execution.
	audit audit.AuditEmitter

	// afterFunc is the timer factory used for retry backoff delays.
	// Defaults to time.After. Tests can override with an instant implementation
	// to avoid real sleeps (e.g. 55s → <1s for the full engine test suite).
	afterFunc func(time.Duration) <-chan time.Time

	// active tracks cancellation functions for running sessions.
	// Each entry includes a generation counter to prevent TOCTOU races:
	// a finishing goroutine only removes its own entry, not a newer one.
	mu     sync.RWMutex
	active map[string]activeEntry
	nextGen uint64 // monotonic generation counter for active entries

	// onSessionDone is called when a session's goroutine finishes.
	// Tests inject a callback to synchronize without polling/sleeping.
	// Production leaves this nil (no overhead).
	onSessionDone func(sessionID string)

	// mcpDisabled stores per-session MCP blocklists so that sub-agents
	// can inherit the parent session's disabled servers. Keyed by sessionID.
	mcpDisabled sync.Map // map[string][]string

	// skillsDisabledPerSession stores per-session skills blocklists so that
	// sub-agents can inherit the parent session's disabled skills. Keyed by sessionID.
	skillsDisabledPerSession sync.Map // map[string][]string

	// memoryFreeze caches each session's long-term-memory block so the system
	// prompt prefix stays byte-identical across turns and the provider's prompt
	// cache keeps hitting. Keyed by sessionID; invalidated when the number of
	// stored memories changes. See buildMemoryContextForSession.
	memoryFreeze sync.Map // map[string]*memoryFreezeEntry

	// waiters stores per-session channels for PromptAndWait callers.
	// When a session finishes, the error (or nil) is sent through the channel.
	waiters   map[string]chan error
	waitersMu sync.Mutex

	// sessionErrors tracks the last error emitted per session, so PromptAndWait
	// can detect whether the session finished with an error.
	sessionErrors sync.Map // map[string]string

	// Refusal fallback: when the primary model refuses (Anthropic safety),
	// the engine transparently retries the same turn with a more permissive
	// model. Configured via SetRefusalFallback.
	refusalFallbackProvider string // e.g. "github-copilot"
	refusalFallbackModel    string // e.g. "gpt-5.3-codex"
}

// SetRefusalFallback configures a fallback (provider, model) used when the
// primary model returns a safety refusal or empty content. Default off.
//
// When triggered, the engine retries the *current* turn with the fallback
// model and merges the response back into the original session history
// (the assistant message keeps the original modelID — the fallback is
// transparent to the caller). The next turn returns to the primary model.
func (e *Engine) SetRefusalFallback(providerID, modelID string) {
	e.refusalFallbackProvider = providerID
	e.refusalFallbackModel = modelID
}

// RefusalFallback returns the configured (providerID, modelID). Both empty
// when not configured.
func (e *Engine) RefusalFallback() (string, string) {
	return e.refusalFallbackProvider, e.refusalFallbackModel
}

// New creates a new Engine.
func New(
	store session.Store,
	hub api.Broadcaster,
	providers *provider.Registry,
	tools *tool.Registry,
	dataDir string,
) *Engine {
	return &Engine{
		store:     store,
		hub:       hub,
		providers: providers,
		tools:     tools,
		dataDir:   dataDir,
		afterFunc: time.After,
		active:    make(map[string]activeEntry),
		waiters:   make(map[string]chan error),
	}
}

// SetPermissions configures the permission manager for the engine.
func (e *Engine) SetPermissions(pm *PermissionManager) {
	e.permissions = pm
}

// SetContextManager configures the context/compaction manager for the engine.
func (e *Engine) SetContextManager(cm *ContextManager) {
	e.context = cm
}

// SetMCPManager configures the MCP manager for the engine.
func (e *Engine) SetMCPManager(m *mcp.Manager) {
	e.mcpMgr = m
}

// SetMemoryStore configures the memory reader for auto-injecting memories.
func (e *Engine) SetMemoryStore(mr MemoryReader) {
	e.memoryStore = mr
	// Initialize summarizer and preference learner with the store
	if store, ok := mr.(session.Store); ok {
		e.summarizer = NewSessionSummarizer(store, store.SaveMemory)
		e.prefLearner = NewPreferenceLearner(store)
	}
}

// SetProfileStore configures the profile reader for system prompt injection.
func (e *Engine) SetProfileStore(pr ProfileReader) {
	e.profileStore = pr
}

// SetCortexStore configures the cortex reader for per-project prompt injection.
func (e *Engine) SetCortexStore(cr CortexReader) {
	e.cortexStore = cr
}

// SetSkillsManager configures the skills manager for prompt injection and dynamic tools.
func (e *Engine) SetSkillsManager(sm *skills.Manager) {
	e.skillsMgr = sm
}

// SetPluginRegistry configures the plugin registry reader for system prompt injection.
func (e *Engine) SetPluginRegistry(pr PluginRegistryReader) {
	e.pluginRegistry = pr
}

// SetSkillRegistry configures the skill registry reader for system prompt injection.
func (e *Engine) SetSkillRegistry(sr SkillRegistryReader) {
	e.skillRegistry = sr
}

// SetFlagReader configures the feature flag reader for the engine.
// Used to gate features like the invoke tool and available-agents prompt injection.
func (e *Engine) SetFlagReader(fr flags.FlagReader) {
	e.flagReader = fr
}

// SetTelemetry configures the telemetry collector for the engine.
// When set, the engine emits structured logs and metrics on LLM calls,
// token usage, session completion, and errors.
func (e *Engine) SetTelemetry(tc *telemetry.Collector) {
	e.telemetry = tc
}

// SetEmbeddingService configures the vector embedding service for semantic memory search.
func (e *Engine) SetEmbeddingService(svc *EmbeddingService) {
	e.embeddingSvc = svc
}

// EmbeddingService returns the configured embedding service (may be nil).
func (e *Engine) EmbeddingService() *EmbeddingService {
	return e.embeddingSvc
}

// ─── Telemetry helpers ──────────────────────────────────────────────────
// All methods are no-ops when e.telemetry is nil.

func (e *Engine) trackLog(msg, severity, sessionID, module string, attrs map[string]string) {
	if e.telemetry == nil {
		return
	}
	e.telemetry.TrackLog(telemetry.LogEvent{
		Timestamp:  time.Now().UTC(),
		Message:    msg,
		Severity:   severity,
		SessionID:  sessionID,
		Module:     module,
		Attributes: attrs,
	})
}

func (e *Engine) trackCount(name string, value float64, attrs map[string]string) {
	if e.telemetry == nil {
		return
	}
	e.telemetry.Count(name, value, attrs)
}

func (e *Engine) trackHistogram(name string, values []float64, attrs map[string]string) {
	if e.telemetry == nil {
		return
	}
	e.telemetry.Histogram(name, values, attrs)
}

// genAIAttrs returns OTel Semantic Convention attributes for GenAI client metrics.
// See: https://opentelemetry.io/docs/specs/semconv/gen-ai/gen-ai-metrics/
func genAIAttrs(providerID, modelID string, extra ...string) map[string]string {
	attrs := map[string]string{
		"gen_ai.operation.name": "chat",
		"gen_ai.provider.name":  providerID,
		"gen_ai.request.model":  modelID,
	}
	for i := 0; i+1 < len(extra); i += 2 {
		attrs[extra[i]] = extra[i+1]
	}
	return attrs
}

// PromptRaw decodes the raw JSON body and starts processing.
// This satisfies the api.EngineInterface.
func (e *Engine) PromptRaw(ctx context.Context, sessionID, directory string, body json.RawMessage) error {
	var req PromptRequest
	if err := json.Unmarshal(body, &req); err != nil {
		return fmt.Errorf("decode prompt request: %w", err)
	}
	return e.Prompt(ctx, sessionID, directory, req)
}

// Prompt starts processing a user prompt. It launches the agentic loop in a
// goroutine and returns immediately. The caller provides a directory (from the
// HTTP request header) used to scope SSE broadcasts.
func (e *Engine) Prompt(ctx context.Context, sessionID, directory string, req PromptRequest) error {
	// If there is already an active generation for this session, abort it first.
	e.Abort(sessionID)

	runCtx, cancel := context.WithCancel(ctx)

	e.mu.Lock()
	e.nextGen++
	myGen := e.nextGen
	e.active[sessionID] = activeEntry{cancel: cancel, gen: myGen}
	e.mu.Unlock()

	go func() {
		defer func() {
			// Panic recovery: if e.run panics, ensure the waiter is notified
			// so PromptAndWait doesn't hang forever.
			if r := recover(); r != nil {
				errMsg := fmt.Sprintf("engine panic: %v", r)
				slog.Error("engine goroutine panicked", "sessionID", sessionID, "panic", r)
				e.sessionErrors.Store(sessionID, errMsg)
			}

			e.mu.Lock()
			if entry, ok := e.active[sessionID]; ok && entry.gen == myGen {
				delete(e.active, sessionID)
			}
			cb := e.onSessionDone
			e.mu.Unlock()
			cancel()
			if cb != nil {
				cb(sessionID)
			}
			// Notify any PromptAndWait callers
			e.waitersMu.Lock()
			if ch, ok := e.waiters[sessionID]; ok {
				// Check if the session ended with an error
				var sessionErr error
				if errMsg, loaded := e.sessionErrors.LoadAndDelete(sessionID); loaded {
					sessionErr = fmt.Errorf("%s", errMsg)
				}
				ch <- sessionErr
				close(ch)
				delete(e.waiters, sessionID)
			} else {
				// Clean up error even if no waiter
				e.sessionErrors.Delete(sessionID)
			}
			e.waitersMu.Unlock()
		}()
		e.run(runCtx, sessionID, directory, req)
	}()

	return nil
}

// PromptAndWait executes a prompt and blocks until the agentic loop finishes.
// Unlike Prompt(), this is synchronous — designed for workflow orchestration
// where steps must execute sequentially. Cancellation via ctx is supported.
func (e *Engine) PromptAndWait(ctx context.Context, sessionID, directory string, body json.RawMessage) error {
	// Register a done channel BEFORE starting the prompt.
	// Reject if a waiter already exists — concurrent PromptAndWait on the same session is a bug.
	done := make(chan error, 1)
	e.waitersMu.Lock()
	if _, exists := e.waiters[sessionID]; exists {
		e.waitersMu.Unlock()
		return fmt.Errorf("PromptAndWait: session %s already has an active waiter", sessionID)
	}
	e.waiters[sessionID] = done
	e.waitersMu.Unlock()

	// Start the async prompt (launches goroutine internally)
	if err := e.PromptRaw(ctx, sessionID, directory, body); err != nil {
		e.waitersMu.Lock()
		delete(e.waiters, sessionID)
		e.waitersMu.Unlock()
		return err
	}

	// Block until done or cancelled
	select {
	case err := <-done:
		return err
	case <-ctx.Done():
		e.Abort(sessionID)
		return ctx.Err()
	}
}

// Abort cancels the active generation for a session, if any.
func (e *Engine) Abort(sessionID string) {
	e.mu.RLock()
	entry, ok := e.active[sessionID]
	e.mu.RUnlock()
	if ok {
		entry.cancel()
	}
}

// SetHeartbeatEnabled controls whether heartbeat context is injected into
// the system prompt. Called from main.go on config change.
func (e *Engine) SetHeartbeatEnabled(enabled bool) {
	e.mu.Lock()
	e.heartbeatEnabled = enabled
	e.mu.Unlock()
}

// IsActive returns true if any session is currently being processed.
func (e *Engine) IsActive() bool {
	e.mu.RLock()
	defer e.mu.RUnlock()
	return len(e.active) > 0
}

// ActiveSessionIDs retorna os IDs das sessões sendo processadas no momento.
// Usado pelo SSE reconnect pra informar o frontend quais sessões estão busy.
func (e *Engine) ActiveSessionIDs() []string {
	e.mu.RLock()
	defer e.mu.RUnlock()
	ids := make([]string, 0, len(e.active))
	for id := range e.active {
		ids = append(ids, id)
	}
	return ids
}

// getMcpDisabled returns the MCP blocklist stored for a session (or nil).
func (e *Engine) getMcpDisabled(sessionID string) []string {
	if v, ok := e.mcpDisabled.Load(sessionID); ok {
		if list, ok := v.([]string); ok {
			return list
		}
	}
	return nil
}

// storeMcpDisabled persists the MCP blocklist for a session so sub-agents
// can inherit it. Empty/nil slices delete the entry to avoid leaking memory.
func (e *Engine) storeMcpDisabled(sessionID string, disabled []string) {
	if len(disabled) == 0 {
		e.mcpDisabled.Delete(sessionID)
		return
	}
	e.mcpDisabled.Store(sessionID, disabled)
}

// getSkillsDisabled returns the skills blocklist stored for a session (or nil).
func (e *Engine) getSkillsDisabled(sessionID string) []string {
	if v, ok := e.skillsDisabledPerSession.Load(sessionID); ok {
		if list, ok := v.([]string); ok {
			return list
		}
	}
	return nil
}

// storeSkillsDisabled persists the skills blocklist for a session so sub-agents
// can inherit it. Empty/nil slices delete the entry to avoid leaking memory.
func (e *Engine) storeSkillsDisabled(sessionID string, disabled []string) {
	if len(disabled) == 0 {
		e.skillsDisabledPerSession.Delete(sessionID)
		return
	}
	e.skillsDisabledPerSession.Store(sessionID, disabled)
}

// filterMcpTools returns MCP tools excluding those whose ServerKey is in the
// disabled list. When disabled is empty/nil, all tools are returned.
func filterMcpTools(tools []mcp.MCPToolRef, disabled []string) []mcp.MCPToolRef {
	if len(disabled) == 0 {
		return tools
	}
	blocked := make(map[string]struct{}, len(disabled))
	for _, k := range disabled {
		blocked[k] = struct{}{}
	}
	filtered := make([]mcp.MCPToolRef, 0, len(tools))
	for _, t := range tools {
		if _, ok := blocked[t.ServerKey]; !ok {
			filtered = append(filtered, t)
		}
	}
	return filtered
}

// HeartbeatPrompt executa um prompt específico de heartbeat pelo engine.
// Cria uma nova sessão de sub-agente para cada execução, envia o prompt,
// e retorna o texto completo da resposta do assistente de forma síncrona,
// junto com o consumo de tokens agregado (HeartbeatUsage).
//
// Cada heartbeat roda como um sub-agente independente para nunca interferir
// com sessões ativas do usuário. O parâmetro model pode sobrescrever o modelo
// padrão (use um modelo mais barato para economizar tokens nos heartbeats).
func (e *Engine) HeartbeatPrompt(ctx context.Context, sessionID, directory, prompt, model string) (string, *config.HeartbeatUsage, error) {
	// Usa o provider/modelo padrão se não houver override
	defaultProv := e.providers.Default()
	providerID := ""
	if defaultProv != nil {
		providerID = defaultProv.ID()
	}
	modelID := e.providers.DefaultModel()
	if model != "" {
		// model pode ser "provider/model" ou apenas "model"
		parts := strings.SplitN(model, "/", 2)
		if len(parts) == 2 {
			providerID = parts[0]
			modelID = parts[1]
		} else {
			modelID = model
		}
	}

	// Sem provider/modelo configurado → retorna erro claro
	if providerID == "" || modelID == "" {
		return "", nil, fmt.Errorf("heartbeat: nenhum provider/modelo configurado (provider=%q, model=%q)", providerID, modelID)
	}

	// Executa como sub-agente para não bloquear sessões do usuário
	reply, childSessionID, err := e.RunSubAgent(ctx, prompt, "", directory, modelID, providerID, "heartbeat check", "", "")

	// Agrega consumo de tokens das mensagens da sessão filha.
	fullModel := model
	if fullModel == "" {
		fullModel = providerID + "/" + modelID
	}
	usage := &config.HeartbeatUsage{Model: fullModel, SessionID: childSessionID}
	if childSessionID != "" {
		if msgs, qErr := e.store.GetMessages(childSessionID); qErr == nil {
			for _, m := range msgs {
				usage.TokensInput += m.TokensInput
				usage.TokensOutput += m.TokensOutput
				usage.CacheReadTokens += m.CacheReadTokens
			}
		}
	}

	if err != nil {
		return "", usage, fmt.Errorf("heartbeat engine run: %w", err)
	}

	return reply, usage, nil
}

// GenerateText performs a lightweight one-shot LLM completion without creating
// sessions, messages, or any persisted state. Used for utility tasks like
// generating structured agent configurations from free-form descriptions.
// If providerID/modelID are provided, they override the registry defaults.
func (e *Engine) GenerateText(ctx context.Context, systemPrompt, userPrompt, reqProviderID, reqModelID string) (string, error) {
	var prov provider.Provider
	var modelID string

	if reqProviderID != "" {
		var ok bool
		prov, ok = e.providers.Get(reqProviderID)
		if !ok {
			return "", fmt.Errorf("provider %q not found", reqProviderID)
		}
		modelID = reqModelID
	} else {
		prov = e.providers.Default()
		if prov == nil {
			return "", fmt.Errorf("no provider available")
		}
		modelID = e.providers.DefaultModel()
	}

	messages := []provider.Message{
		{Role: roleSystem, Content: systemPrompt},
		{Role: "user", Content: userPrompt},
	}

	stream, err := prov.Complete(ctx, provider.CompletionRequest{
		Messages:   messages,
		Model:      modelID,
		IsSubAgent: true, // GenerateText is background utility, low priority
	})
	if err != nil {
		return "", fmt.Errorf("LLM completion error: %w", err)
	}

	var sb strings.Builder
	for event := range stream.Events {
		switch event.Type {
		case provider.EventTextDelta:
			sb.WriteString(event.Text)
		case provider.EventError:
			if event.Error != nil {
				return sb.String(), fmt.Errorf("LLM stream error: %w", event.Error)
			}
		}
	}

	return sb.String(), nil
}

// CompactSession forces compaction on a session, regardless of token count.
// Used by the Reconectar flow to clear context before retrying.
// If providerID/modelID are provided, they override the session's stored values.
func (e *Engine) CompactSession(ctx context.Context, sessionID, directory, reqProviderID, reqModelID string) error {
	if e.context == nil {
		return fmt.Errorf("no context manager configured")
	}

	// Use provided model, falling back to session's stored model.
	providerID := reqProviderID
	modelID := reqModelID

	if providerID == "" || modelID == "" {
		sess, err := e.store.GetSession(sessionID)
		if err != nil {
			return fmt.Errorf("get session: %w", err)
		}
		if providerID == "" {
			providerID = sess.ProviderID
		}
		if modelID == "" {
			modelID = sess.ModelID
		}
	}

	if providerID == "" || modelID == "" {
		return fmt.Errorf("session has no model configured (providerID=%q, modelID=%q)", providerID, modelID)
	}

	prov, ok := e.providers.Get(providerID)
	if !ok {
		return fmt.Errorf("unknown provider: %s", providerID)
	}

	messages := e.buildMessages(sessionID, directory)
	if len(messages) <= 1 {
		return fmt.Errorf("nothing to compact (only system prompt)")
	}

	compacted, err := e.compactWithTelemetry(ctx, prov, modelID, sessionID, directory, messages)
	if err != nil {
		return fmt.Errorf("compaction failed: %w", err)
	}

	slog.Info("CompactSession: forced compaction complete",
		"sessionID", sessionID,
		"oldTokens", EstimateTokens(messages),
		"newTokens", EstimateTokens(compacted),
	)
	return nil
}

// resolveDefaultProvider returns the default provider and model from the registry.
// Returns (nil, "") if no default is configured.
func (e *Engine) resolveDefaultProvider() (provider.Provider, string) {
	prov := e.providers.Default()
	if prov == nil {
		return nil, ""
	}
	return prov, e.providers.DefaultModel()
}

// ---------------------------------------------------------------------------
// Agentic loop
// ---------------------------------------------------------------------------

func (e *Engine) run(ctx context.Context, sessionID, directory string, req PromptRequest) {
	log := slog.With("sessionID", sessionID)
	runStart := time.Now()

	// Store per-session MCP/skills blocklists so sub-agents can inherit them,
	// but only when per-session config is enabled via feature flag.
	if e.flagReader != nil && e.flagReader.IsEnabled(flags.FlagIsEnablePerSessionConfig) {
		// Store per-session MCP blocklist so sub-agents can inherit it.
		e.storeMcpDisabled(sessionID, req.McpDisabled)
		defer e.mcpDisabled.Delete(sessionID)

		// Store per-session skills blocklist so sub-agents can inherit it.
		e.storeSkillsDisabled(sessionID, req.SkillsDisabled)
		defer e.skillsDisabledPerSession.Delete(sessionID)
	} else {
		// Flag OFF: sanitize request-level blocklists so that downstream
		// consumers (filterMcpTools, GetSkillToolsExcluding) cannot apply
		// per-session filtering — even if a client sends these fields in
		// the JSON payload, they are ignored when the feature is disabled.
		req.McpDisabled = nil
		req.SkillsDisabled = nil
	}

	// Gera um ID de interação para billing: todas as chamadas LLM dentro deste
	// prompt do usuário compartilham o mesmo X-Interaction-Id para que o GitHub
	// conte como UM único premium request em vez de N (onde N = número de
	// iterações do tool-loop).
	interactionID := uuid.New().String()

	// Emit session.busy so the UI knows we're working.
	e.emitSessionBusy(directory, sessionID)

	// Auto-summarize previous session in background (non-blocking).
	if e.summarizer != nil {
		go func() {
			prov, modelID := e.resolveDefaultProvider()
			if prov != nil {
				e.summarizer.SummarizeIfNeeded(context.Background(), sessionID, prov, modelID)
			}
		}()
	}

	// Learn user preferences after this prompt completes (deferred, non-blocking).
	if e.prefLearner != nil {
		defer func() {
			go func() {
				prov, mid := e.resolveDefaultProvider()
				if prov != nil {
					e.prefLearner.LearnFromSession(context.Background(), sessionID, e.store, prov, mid)
				}
			}()
		}()
	}

	// 1. Resolve provider/model with fallback: request → session → default.
	origProviderID := req.Model.ProviderID
	origModelID := req.Model.ModelID
	providerID := origProviderID
	modelID := origModelID

	if providerID == "" || modelID == "" {
		// Try session's stored model first.
		if sess, err := e.store.GetSession(sessionID); err == nil {
			if providerID == "" && sess.ProviderID != "" {
				providerID = sess.ProviderID
			}
			if modelID == "" && sess.ModelID != "" {
				modelID = sess.ModelID
			}
		}
	}
	if providerID == "" || modelID == "" {
		// Fall back to registry defaults.
		if dp := e.providers.Default(); dp != nil && providerID == "" {
			providerID = dp.ID()
		}
		if dm := e.providers.DefaultModel(); dm != "" && modelID == "" {
			modelID = dm
		}
	}

	// Patch req.Model so downstream code uses the resolved values everywhere.
	req.Model.ProviderID = providerID
	req.Model.ModelID = modelID

	log.Info("prompt model resolved",
		"providerID", providerID, "modelID", modelID,
		"variant", req.Variant,
		"source.provider", sourceTag(origProviderID, providerID),
		"source.model", sourceTag(origModelID, modelID))

	// SDK routing: when the Copilot SDK flag is enabled, transparently route
	// github-copilot requests through copilot-sdk. The user doesn't need to
	// manually select the SDK provider — the flag controls the transport.
	if providerID == "github-copilot" && e.flagReader != nil && e.flagReader.IsEnabled(flags.FlagIsEnableCopilotSDK) {
		if _, ok := e.providers.Get("copilot-sdk"); ok {
			providerID = "copilot-sdk"
			req.Model.ProviderID = providerID
			log.Info("copilot-sdk: flag enabled, routing github-copilot → copilot-sdk",
				"modelID", modelID)
		}
	}

	prov, ok := e.providers.Get(providerID)
	if !ok {
		e.emitError(directory, sessionID, "unknown provider: "+providerID)
		e.trackLog(telemetry.EventErrorOccurred, telemetry.SeverityError, sessionID, "engine",
			map[string]string{"error": "unknown_provider", "provider": providerID})
		e.emitSessionIdle(directory, sessionID)
		return
	}

	// Emit provider routing info for the debug panel.
	// Shows which transport layer is handling this request.
	route := "http"
	switch providerID {
	case "copilot-sdk":
		route = "sdk"
	}
	e.hub.Broadcast(directory, api.SSEEvent{
		Type: "debug.provider_route",
		Properties: map[string]any{
			"sessionID":  sessionID,
			"providerID": providerID,
			"modelID":    modelID,
			"variant":    req.Variant,
			"route":      route,
			"providerName": prov.Name(),
		},
	})

	// Telemetry: track model usage.
	e.trackLog(telemetry.EventModelUsed, telemetry.SeverityInfo, sessionID, "engine",
		map[string]string{"provider": providerID, "model": modelID, "variant": req.Variant})
	e.trackCount("llm.model.used", 1, genAIAttrs(providerID, modelID))

	// 1b. Persist provider/model on the session so the frontend knows which model is active.
	if err := e.store.UpdateSessionModel(sessionID, providerID, modelID, req.Variant); err != nil {
		log.Warn("failed to persist session model", "err", err)
	}

	// 2. Build and persist the user message + parts.
	userMsg, userParts := e.createUserMessage(sessionID, req)
	if err := e.store.AddMessage(userMsg); err != nil {
		log.Error("failed to persist user message", "err", err)
		e.emitError(directory, sessionID, "internal: persist user message")
		e.emitSessionIdle(directory, sessionID)
		return
	}
	// Collect file paths from user parts for SDK-based providers that support
	// typed file/directory attachments (e.g. Copilot SDK).
	var userFilePaths []string
	for _, p := range userParts {
		if err := e.store.AddPart(p); err != nil {
			log.Error("failed to persist user part", "err", err)
		}
		if p.Type == "file" && p.Text != "" && !strings.HasPrefix(p.Text, "data:") {
			userFilePaths = append(userFilePaths, strings.TrimPrefix(p.Text, "file://"))
		}
	}

	// Telemetry: track user prompt received.
	e.trackLog(telemetry.EventMessageReceived, telemetry.SeverityInfo, sessionID, "engine",
		map[string]string{"provider": providerID, "model": modelID})
	e.trackCount("message.received", 1, map[string]string{"provider": providerID, "model": modelID})

	// Emit message.updated for the user message so the frontend populates
	// _messageRoles. Without this, any subsequent message.part.updated events
	// for the user's messageID would be queued in _pendingParts forever.
	e.emitMessageUpdated(directory, userMsg, "")


	// 3. Build the full message history for LLM context.
	// Update project skills directories if the working directory changed.
	// NOTE: SetProjectDirs is thread-safe (has internal lock) but is a global
	// mutation. If two sessions with different directories run concurrently
	// (e.g. sub-agents), the last one to call SetProjectDirs wins. This is
	// acceptable because Shadow is single-user and the directory is almost
	// always the same across sessions.
	if e.skillsMgr != nil && directory != "" {
		projectDirs := []string{
			filepath.Join(directory, ".agents", "skills"),
			filepath.Join(directory, ".claude", "skills"),
			filepath.Join(directory, ".openai", "skills"),
			filepath.Join(directory, ".copilot", "skills"),
			filepath.Join(directory, ".cursor", "skills"),
			filepath.Join(directory, ".windsurf", "skills"),
		}
		if err := e.skillsMgr.SetProjectDirs(projectDirs); err != nil {
			log.Warn("failed to update project skills dirs", "dirs", projectDirs, "err", err)
		}
	}
	messages := e.buildMessages(sessionID, directory, req.AgentID)

	// 3a. If plan mode, inject a plan-mode instruction into the system prompt.
	if req.Agent == "plan" {
		if len(messages) > 0 && messages[0].Role == roleSystem {
			messages[0].Content += planModeInstruction()
		}
	}

	// 4. Agentic loop — keeps calling the LLM until it responds without tool
	//    calls or we hit the iteration limit.
	//
	// Resolve agent ID for message attribution (Task 5).
	// Uses same 3-path fallback as buildMessages — resolved once per run().
	var agentID, agentName string
	if req.AgentID != "" {
		// Per-message override — validate agent exists before attributing.
		if a, err := e.store.GetAgent(req.AgentID); err == nil && a != nil {
			agentID = a.ID
			agentName = a.Name
			if err := e.store.TouchAgentInteraction(agentID); err != nil {
				log.Warn("failed to touch agent interaction", "agentID", agentID, "err", err)
			}
		} else {
			log.Warn("per-message agentID not found, falling back to session agent", "agentID", req.AgentID)
		}
	}
	if agentID == "" {
		if resolved := e.resolveSessionAgent(sessionID); resolved != nil {
			agentID = resolved.ID
			agentName = resolved.Name
			if err := e.store.TouchAgentInteraction(agentID); err != nil {
				log.Warn("failed to touch agent interaction", "agentID", agentID, "err", err)
			}
		}
	}

	forceCompacted := false         // prevents infinite compaction retry
	const maxInvalidJSONRetries = 3 // max consecutive retries when ALL tool args are invalid
	invalidJSONRetries := 0         // consecutive invalid JSON retry counter
	const maxRepeatedToolCalls = 5  // max consecutive iterations with identical tool call signature
	repeatedToolCallCount := 0      // consecutive identical tool call counter
	lastToolCallSig := ""           // signature of previous iteration's tool calls
	const maxPhantomToolCalls = 15  // max consecutive phantom tool calls (empty args on tools with required params)
	phantomToolCallCount := 0       // consecutive phantom tool call counter

	// Retry no nível do engine: retenta silenciosamente o loop agentic em erros
	// recuperáveis do modelo (loops phantom, JSON inválido esgotado, loops repetidos
	// de tools, erros retentáveis de provider/stream). O frontend mostra "Retentando N/M"
	// no pill de processamento. Erros não retentáveis (auth, context_length,
	// not_configured) pulam isso e emitem erro diretamente.
	const maxEngineRetries = 4
	engineRetryCount := 0

	// isRetryableEngineError retorna true para categorias de erro onde retentar
	// a chamada LLM (com contadores internos resetados) tem chance razoável de
	// funcionar. Apenas auth, context_length e not_configured NÃO são retentáveis
	// — eles exigem ação do usuário e não vão se resolver com retry.
	//
	// rate_limit e timeout SÃO retentáveis aqui porque:
	// - rate_limit inclui "overloaded" (Anthropic 529) que é transiente.
	//   Providers já fazem 2 retries internos; se chega ao engine,
	//   o backoff progressivo (1.5s→6s) dá tempo extra de recuperação.
	// - timeout inclui timeouts de stream idle (proxy matando
	//   conexões ociosas). São problemas transientes de infraestrutura.
	// - Cancelamento de contexto pelo usuário é capturado por ctx.Done() antes
	//   de chegar nesta função, então "timeout" aqui significa timeout de infra.
	isRetryableEngineError := func(category string) bool {
		switch category {
		case string(provider.ErrCategoryAuth),
			string(provider.ErrCategoryContextLength),
			string(provider.ErrCategoryNotConfigured):
			return false
		default:
			// server_error, stream, rate_limit, timeout, unknown e
			// erros internos do engine (phantom, invalid_json, repeated_loop)
			// são todos retentáveis.
			return true
		}
	}

	// engineRetry tenta um retry silencioso do loop agentic.
	// Retorna true se o retry foi iniciado (caller deve continuar o loop),
	// false se os retries estão esgotados (caller deve emitir erro).
	engineRetry := func(reason string) bool {
		if engineRetryCount >= maxEngineRetries {
			return false
		}
		engineRetryCount++
		log.Warn("engine retry", "attempt", engineRetryCount, "maxRetries", maxEngineRetries, "reason", reason)

		// Notifica frontend pra atualizar o pill de processamento.
		e.emitRetrying(directory, sessionID, engineRetryCount, maxEngineRetries, reason)

		// Backoff progressivo: 1.5s, 3s, 4.5s, 6s — dá tempo pro frontend
		// renderizar o estado de retry e evita bombardear o provider.
		delay := time.Duration(engineRetryCount) * 1500 * time.Millisecond
		log.Info("engine retry backoff", "delay", delay)
		select {
		case <-ctx.Done():
			return false
		case <-e.afterFunc(delay):
		}

		// Reseta contadores internos pra dar ao modelo uma chance limpa.
		invalidJSONRetries = 0
		repeatedToolCallCount = 0
		lastToolCallSig = ""
		phantomToolCallCount = 0
		forceCompacted = false

		return true
	}

	// 4pre. Build tool list ONCE before the loop — the available tools don't
	// change mid-session (MCP servers, skills, native tools are stable).
	// This avoids ~90 json.Unmarshal + MCP AllTools() lock acquisitions per iteration.
	allTools := e.tools.OpenAITools()
	// Native tools are the always-present core; MCP and skill tools are added on
	// top of them. The provider caches the block up to the last core tool so
	// tools added later don't invalidate it.
	coreToolNames := make([]string, 0, len(allTools))
	for _, t := range allTools {
		if fn, ok := t["function"].(map[string]any); ok {
			if name, ok := fn["name"].(string); ok {
				coreToolNames = append(coreToolNames, name)
			}
		}
	}
	if e.mcpMgr != nil {
		mcpTools := filterMcpTools(e.mcpMgr.AllTools(), req.McpDisabled)
		for _, t := range mcpTools {
			allTools = append(allTools, t.OpenAITool())
		}
	}
	if e.skillsMgr != nil {
		for _, st := range e.skillsMgr.GetSkillToolsExcluding(req.SkillsDisabled) {
			allTools = append(allTools, map[string]any{
				"type": "function",
				"function": map[string]any{
					"name":        st.Name(),
					"description": st.Description(),
					"parameters":  st.Parameters(),
				},
			})
		}
	}
	// In plan mode, filter to read-only tools only.
	if req.Agent == "plan" {
		allTools = filterReadOnlyTools(allTools)
	}

	// Apply tool policy enforcement (workflow steps).
	switch req.ToolPolicy {
	case policyReadOnly:
		allTools = filterReadOnlyTools(allTools)
	case policyTestOnly:
		allTools = filterTestOnlyTools(allTools)
	case "none":
		allTools = nil // Pure reasoning — no tools available
	// "", "full": no filtering
	}

	for iteration := 0; iteration < maxIterations; iteration++ {
		// Check for cancellation before each LLM call.
		select {
		case <-ctx.Done():
			log.Info("run cancelled", "iteration", iteration)
			runDuration := time.Since(runStart).Seconds()
			e.trackLog(telemetry.EventSessionCompleted, telemetry.SeverityInfo, sessionID, "engine",
				map[string]string{
					"provider":      providerID,
					"model":         modelID,
					"finish_reason": "cancelled",
					"iterations":    fmt.Sprintf("%d", iteration),
					"duration_ms":   fmt.Sprintf("%.0f", runDuration*1000),
				})
			e.trackCount("session.completed", 1, map[string]string{"provider": providerID, "model": modelID, "finish_reason": "cancelled"})
			e.emitSessionIdle(directory, sessionID)
			return
		default:
		}

		// If we just force-compacted due to a token limit error, rebuild messages.
		if forceCompacted {
			messages = e.buildMessages(sessionID, directory, req.AgentID)
			if len(messages) > 0 && messages[0].Role == roleSystem && req.Agent == "plan" {
				messages[0].Content += planModeInstruction()
			}
		}

		// 4a-pre. Check if compaction is needed before calling LLM.
		if e.context != nil {
			contextLimit := GetContextLimit(prov.Models(), req.Model.ModelID)
			estimatedTokens := EstimateTokens(messages)
			threshold := int(float64(contextLimit) * e.context.EffectiveThreshold())

			// Emit context usage to the frontend.
			usage := float64(estimatedTokens) / float64(contextLimit)
			if usage > 1.0 {
				usage = 1.0
			}
			e.hub.Broadcast(directory, api.SSEEvent{
				Type: "session.context",
				Properties: map[string]any{
					"sessionID":       sessionID,
					"estimatedTokens": estimatedTokens,
					"contextLimit":    contextLimit,
					"usage":           math.Round(usage*1000) / 1000, // 3 decimal places
					"messageCount":    len(messages),
				},
			})

			if e.context.NeedsCompaction(messages, contextLimit) {
				log.Info("context threshold reached, compacting",
					"estimatedTokens", estimatedTokens,
					"threshold", threshold,
					"contextLimit", contextLimit,
					"messageCount", len(messages),
				)
				compacted, err := e.compactWithTelemetry(ctx, prov, req.Model.ModelID, sessionID, directory, messages)
				if err != nil {
					log.Error("compaction failed, continuing with full context", "err", err)
				} else {
					messages = compacted
					log.Info("compaction successful", "newTokens", EstimateTokens(messages))
				}
			} else if iteration == 0 {
				// Log on first iteration only to avoid spam
				log.Info("compaction check",
					"estimatedTokens", estimatedTokens,
					"threshold", threshold,
					"contextLimit", contextLimit,
					"messageCount", len(messages),
					"needsCompaction", false,
				)
			}
		}

		// 4a. Create the assistant message shell.
		assistantMsgID := uuid.New().String()
		// Silent messages (retry/reconnect) don't tag the assistant response —
		// only the user message is hidden by the frontend converter.
		// Backward compat: agent="retry" from older frontends is also treated as silent.
		assistantAgent := req.Agent
		if req.Silent || req.Agent == agentRetry {
			assistantAgent = ""
		}
		assistantMsg := &session.Message{
			ID:               assistantMsgID,
			SessionID:        sessionID,
			Role:             roleAssistant,
			Agent:            assistantAgent,
			AgentID:          agentID,
			ModelID:          modelID,
			ProviderID:       providerID,
			WorkingDirectory: directory,
			CreatedAt:        time.Now().UTC(),
		}
		if err := e.store.AddMessage(assistantMsg); err != nil {
			log.Error("failed to persist assistant message", "err", err)
			e.emitError(directory, sessionID, "internal: persist assistant message")
			e.emitSessionIdle(directory, sessionID)
			return
		}

		// Emit an early message.updated for the assistant message so the frontend
		// populates _messageRoles BEFORE any message.part.updated events arrive.
		// Without this, parts are queued in _pendingParts and only flushed when the
		// final message.updated (finish=stop|tool_calls) arrives, which kills
		// incremental streaming.
		e.emitMessageUpdated(directory, assistantMsg, "")

		// Emit step-start so the frontend knows a new agentic step began.
		// This part is also persisted so _groupIntoTurns can reconstruct steps on reload.
		stepStartID := uuid.New().String()
		stepFinishID := uuid.New().String()
		stepStartPart := &session.Part{
			ID:        stepStartID,
			MessageID: assistantMsgID,
			SessionID: sessionID,
			Type:      "step-start",
			SortOrder: -2, // Before reasoning/text parts
		}
		if err := e.store.AddPart(stepStartPart); err != nil {
			log.Error("failed to persist step-start part", "err", err)
		}
		e.emitStepStart(directory, sessionID, assistantMsgID, stepStartID)

		// 4b. Call the LLM with streaming.
		// Tool list was built once before the loop (allTools).

		// Dump outgoing request if debug-dump is enabled.
		e.dumpRequest(sessionID, req.Model.ModelID, req.Variant, req.Agent, iteration, messages, allTools)

		llmStart := time.Now()
		// Enrich context with tool metadata so SDK-based providers can
		// propagate sessionID, directory, model, etc. to custom tool handlers.
		// The HTTP-direct providers ignore these values (they don't read ctx).
		llmCtx := context.WithValue(ctx, tool.SessionIDKey, sessionID)
		llmCtx = context.WithValue(llmCtx, tool.DirectoryKey, directory)
		llmCtx = context.WithValue(llmCtx, tool.ModelIDKey, req.Model.ModelID)
		llmCtx = context.WithValue(llmCtx, tool.ProviderIDKey, req.Model.ProviderID)
		llmCtx = context.WithValue(llmCtx, tool.AgentIDKey, agentID)
		llmCtx = mcp.WithShadowSessionID(llmCtx, sessionID)

		// Stall guard: provider streams that block silently (e.g. upstream
		// connection drops without an EventError) used to leave the engine
		// hanging forever waiting for the next byte. We wrap the LLM call in
		// a cancelable sub-context and detect stalls via a timer integrated
		// into the stream-consumption select below. No goroutine watchdog —
		// the timer is scoped strictly to this iteration, so it cannot leak.
		streamCtx, streamCancel := context.WithCancel(llmCtx)
		streamStalled := false
		streamCleanedUp := false
		streamCleanup := func() {
			if streamCleanedUp {
				return
			}
			streamCleanedUp = true
			streamCancel()
		}
		// NOTE: streamCleanup is invoked explicitly at every iteration exit
		// (return / continue / end-of-iteration). It must NOT be deferred —
		// defer inside a loop stacks one cleanup per iteration but only fires
		// when run() returns, holding provider resources unnecessarily.

		stream, err := prov.Complete(streamCtx, provider.CompletionRequest{
			Messages:      messages,
			Tools:         allTools,
			Model:         req.Model.ModelID,
			Variant:       req.Variant,
			InteractionID: interactionID,
			IsFirstCall:   iteration == 0,
			SessionID:     sessionID,
			Directory:     directory,
			FilePaths:     userFilePaths,
			ExcludedTools: func() []string {
				if req.Agent == "plan" {
					return planModeExcludedCLITools
				}
				return nil
			}(),
			StableToolNames: coreToolNames,
		})
		llmAttrs := genAIAttrs(providerID, modelID)
		e.trackCount("gen_ai.client.operation.count", 1, llmAttrs)
		if err != nil {
			llmLatency := time.Since(llmStart).Seconds()
			e.trackHistogram("gen_ai.client.operation.duration", []float64{llmLatency}, llmAttrs)

			// Classifica o erro usando metadados de ProviderError quando disponível.
			pe := provider.IsProviderError(err)
			errStr := err.Error()
			errCategory := roleUnknown
			if pe != nil {
				errCategory = string(pe.Category)
			} else {
				// Fallback: classificação por string para erros sem ProviderError.
				if cat, _ := provider.ClassifyErrorMessage(errStr); cat != provider.ErrCategoryUnknown {
					errCategory = string(cat)
				}
			}

			// Auto-compacta quando context length é excedido.
			isContextLength := errCategory == string(provider.ErrCategoryContextLength)
			if !isContextLength {
				// Match por string legado para retrocompatibilidade.
				isContextLength = strings.Contains(errStr, "max_prompt_tokens_exceeded") ||
					strings.Contains(errStr, "context_length_exceeded") ||
					strings.Contains(errStr, "maximum context length")
			}
			if isContextLength {
				compacted, res := e.reactiveCompact(ctx, prov, assistantMsg, messages, err, errCategory,
					sessionID, directory, providerID, modelID, forceCompacted,
					"", "compaction_failed")
				if res == compactionSucceeded {
					messages = compacted
					forceCompacted = true
					streamCleanup()
					continue
				}
				if res == compactionFailed {
					streamCleanup()
					return
				}
			}

			// Emite rate_limit.hit para erros 429 / overloaded.
			if pe != nil && pe.Category == provider.ErrCategoryRateLimit {
				attrs := map[string]string{"provider": providerID, "model": modelID}
				if pe.RetryAfter > 0 {
					attrs["retry_after_ms"] = fmt.Sprintf("%.0f", float64(pe.RetryAfter.Milliseconds()))
				}
				e.trackLog(telemetry.EventRateLimitHit, telemetry.SeverityWarn, sessionID, "engine", attrs)
				e.trackCount("rate_limit.hit", 1, map[string]string{"provider": providerID, "model": modelID})
			}

			log.Error("LLM completion failed", "err", err, "category", errCategory)

			// Retry no nível do engine para erros retentáveis de provider.
			if isRetryableEngineError(errCategory) && engineRetry(fmt.Sprintf("llm_completion_failed: %s", truncateStr(errStr, 100))) {
				// Limpa o shell vazio da mensagem do assistente antes de retentar.
				assistantMsg.IsSummary = true
				_ = e.store.UpdateMessage(assistantMsg)
				streamCleanup()
				continue
			}

			e.persistErrorOnMessage(assistantMsg, fmt.Sprintf("llm error: %v", err))
			e.emitError(directory, sessionID, fmt.Sprintf("llm error: %v", err), errCategory)
			errAttrs := map[string]string{
				"error":          "llm_completion_failed",
				"error_category": errCategory,
				"provider":       providerID,
				"model":          modelID,
				"detail":         truncateStr(errStr, 200),
			}
			if pe != nil && pe.StatusCode > 0 {
				errAttrs["status_code"] = fmt.Sprintf("%d", pe.StatusCode)
			}
			if pe != nil {
				errAttrs["retryable"] = fmt.Sprintf("%t", pe.Retryable)
			}
			e.trackLog(telemetry.EventErrorOccurred, telemetry.SeverityError, sessionID, "engine", errAttrs)
			e.trackCount("gen_ai.client.operation.error", 1, genAIAttrs(providerID, modelID,
				"error.type", errCategory,
			))
			e.trackCount("provider.request.failure", 1, genAIAttrs(providerID, modelID))
			e.emitSessionIdle(directory, sessionID)
			streamCleanup()
			return
		}

		// 4c. Consume the stream.
		textPartID := uuid.New().String()
		reasoningPartID := uuid.New().String()
		var textContent strings.Builder
		var reasoningContent strings.Builder
		var toolCalls []provider.ToolCall
		var finishReason string
		var refusalCategory string    // populated when finishReason == "refusal"
		var refusalExplanation string // human-readable refusal explanation
		var firstTokenTime time.Time // TTFB: time of first content token
		var lastChunkTime time.Time  // Inter-chunk latency for time_per_output_chunk
		streamRetry := false         // true quando EventError handler dispara retry no loop externo
		infoToolPartOrder := 10000 // high base to avoid conflict with text/reasoning parts (start at 0)
		// infoToolParts tracks toolCallID → partID for informational tool events
		// from SDK providers. Allows partial output updates via UpdatePart.
		infoToolParts := make(map[string]string)
		infoToolNames := make(map[string]string) // toolCallID → toolName for SDK events without name

		// Track in-progress tool call deltas by index.
		pendingToolCalls := make(map[string]*provider.ToolCall)

		// Stream consumption with integrated stall detection.
		// Initial timeout is generous because the LLM may take a while to start producing.
		// After the first event, the inter-chunk timer is shorter — but still generous
		// enough to allow the model to think between tool calls.
		streamTimer := time.NewTimer(streamStallInitialTimeout)
		gotFirstChunk := false
		lastEventAt := time.Now()
		eventCount := 0
		streamConsumeLoop:
		for {
			select {
			case <-ctx.Done():
				log.Info("stream cancelled", "iteration", iteration)
				streamTimer.Stop()
				streamCleanup()
				e.emitSessionIdle(directory, sessionID)
				return
			case <-streamTimer.C:
				streamStalled = true
				streamCancel()
				slog.Warn("llm stream stalled — cancelling iteration",
					"sessionID", sessionID,
					"iteration", iteration,
					"firstTokenReceived", gotFirstChunk,
					"eventCount", eventCount,
					"silenceMs", time.Since(lastEventAt).Milliseconds(),
				)
				break streamConsumeLoop
			case event, ok := <-stream.Events:
				if !ok {
					streamTimer.Stop()
					break streamConsumeLoop
				}
				// Reset the stall timer on any progress.
				if !streamTimer.Stop() {
					select {
					case <-streamTimer.C:
					default:
					}
				}
				streamTimer.Reset(streamStallInterChunkTimeout)
				gotFirstChunk = true
				lastEventAt = time.Now()
				eventCount++

			switch event.Type {
			case provider.EventTextDelta:
				// TTFB: record time of first content token.
				if firstTokenTime.IsZero() {
					firstTokenTime = time.Now()
					lastChunkTime = firstTokenTime
					e.trackHistogram("gen_ai.client.operation.time_to_first_chunk", []float64{time.Since(llmStart).Seconds()}, llmAttrs)
				} else if !lastChunkTime.IsZero() {
					// Inter-chunk latency (OTel: time_per_output_chunk).
					e.trackHistogram("gen_ai.client.operation.time_per_output_chunk", []float64{time.Since(lastChunkTime).Seconds()}, llmAttrs)
					lastChunkTime = time.Now()
				}
				textContent.WriteString(event.Text)
				e.emitTextDelta(directory, sessionID, assistantMsgID, textPartID, textContent.String(), event.Text)

			case provider.EventReasoning:
				// TTFB: reasoning also counts as first token.
				if firstTokenTime.IsZero() {
					firstTokenTime = time.Now()
					lastChunkTime = firstTokenTime
					e.trackHistogram("gen_ai.client.operation.time_to_first_chunk", []float64{time.Since(llmStart).Seconds()}, llmAttrs)
				} else if !lastChunkTime.IsZero() {
					e.trackHistogram("gen_ai.client.operation.time_per_output_chunk", []float64{time.Since(lastChunkTime).Seconds()}, llmAttrs)
					lastChunkTime = time.Now()
				}
				reasoningContent.WriteString(event.Text)
				e.emitReasoningDelta(directory, sessionID, assistantMsgID, reasoningPartID, reasoningContent.String(), event.Text)

			case provider.EventToolCallStart:
				tc := &provider.ToolCall{
					ID:   event.ToolCallID,
					Type: "function",
					Function: provider.FunctionCall{
						Name:      event.ToolName,
						Arguments: "",
					},
				}
				pendingToolCalls[event.ToolCallID] = tc
				log.Info("[diag:toolcall] START",
					"toolCallID", event.ToolCallID,
					"toolName", event.ToolName,
				)

			case provider.EventToolCallDelta:
				if tc, ok := pendingToolCalls[event.ToolCallID]; ok {
					tc.Function.Arguments += event.ToolArgs
					log.Debug("[diag:toolcall] DELTA",
						"toolCallID", event.ToolCallID,
						"deltaLen", len(event.ToolArgs),
						"delta", truncateStr(event.ToolArgs, 120),
						"accumulatedLen", len(tc.Function.Arguments),
					)
				} else {
					log.Warn("[diag:toolcall] DELTA for unknown toolCallID",
						"toolCallID", event.ToolCallID,
						"deltaLen", len(event.ToolArgs),
					)
				}

			case provider.EventToolCallDone:
				if tc, ok := pendingToolCalls[event.ToolCallID]; ok {
					accumulatedArgs := tc.Function.Arguments
					// Final arguments might come in the done event.
					if event.ToolArgs != "" {
						tc.Function.Arguments = event.ToolArgs
					}
					log.Info("[diag:toolcall] DONE",
						"toolCallID", event.ToolCallID,
						"toolName", tc.Function.Name,
						"doneArgsLen", len(event.ToolArgs),
						"accumulatedArgsLen", len(accumulatedArgs),
						"finalArgsLen", len(tc.Function.Arguments),
						"usedDoneArgs", event.ToolArgs != "",
					)
					log.Debug("[diag:toolcall] DONE args",
						"toolCallID", event.ToolCallID,
						"finalArgs", truncateStr(tc.Function.Arguments, 300),
					)
					if len(tc.Function.Arguments) == 0 {
						log.Warn("[diag:toolcall] EMPTY ARGS on DONE!",
							"toolCallID", event.ToolCallID,
							"toolName", tc.Function.Name,
							"doneArgsRaw", event.ToolArgs,
							"accumulatedRaw", accumulatedArgs,
						)
					}
					toolCalls = append(toolCalls, *tc)
					delete(pendingToolCalls, event.ToolCallID)
				} else {
					// Tool call reported only in done event (no start/delta).
					log.Info("[diag:toolcall] DONE (no prior start/delta)",
						"toolCallID", event.ToolCallID,
						"toolName", event.ToolName,
						"argsLen", len(event.ToolArgs),
					)
					log.Debug("[diag:toolcall] DONE (no prior start/delta) args",
						"toolCallID", event.ToolCallID,
						"args", truncateStr(event.ToolArgs, 300),
					)
					if len(event.ToolArgs) == 0 {
						log.Warn("[diag:toolcall] EMPTY ARGS on DONE (no prior start)!",
							"toolCallID", event.ToolCallID,
							"toolName", event.ToolName,
						)
					}
					toolCalls = append(toolCalls, provider.ToolCall{
						ID:   event.ToolCallID,
						Type: "function",
						Function: provider.FunctionCall{
							Name:      event.ToolName,
							Arguments: event.ToolArgs,
						},
					})
				}

			case provider.EventFinish:
				finishReason = event.FinishReason
				refusalCategory = event.RefusalCategory
				refusalExplanation = event.RefusalExplanation

				// Finalize any informational tool parts still in "running" state.
				// The CLI may not emit tool.execution_complete for long-running
				// custom tools (invoke/task), leaving them stuck in the UI.
				for toolCallID, partID := range infoToolParts {
					// Check if we already got a Done event for this tool.
					// We track this by checking if the part was updated to completed.
					// Simple approach: emit a completed status for all tracked parts.
					e.emitToolStatus(directory, sessionID, assistantMsgID, partID,
						provider.ToolCall{
							ID:   toolCallID,
							Type: "function",
						}, statusCompleted, nil)
					// Also update the persisted part.
					_ = e.store.UpdatePart(&session.Part{
						ID:         partID,
						ToolStatus: statusCompleted,
					})
				}

			case provider.EventUsage:
				assistantMsg.TokensInput += event.InputTokens
				assistantMsg.TokensOutput += event.OutputTokens
				assistantMsg.TokensReasoning += event.ReasoningTokens
				assistantMsg.CacheReadTokens += event.CacheReadTokens
				assistantMsg.CacheCreationTokens += event.CacheCreationTokens
				// Propagate extended SDK metrics to the message.
				if event.Cost > 0 {
					assistantMsg.Cost += event.Cost
				}
				if event.DurationMS > 0 {
					assistantMsg.DurationMs = int64(event.DurationMS)
				}
				if event.ModelUsed != "" {
					assistantMsg.ModelID = event.ModelUsed
				}
				// Streaming performance (SDK v0.2.1+).
				if event.TtftMS > 0 {
					assistantMsg.TtftMs = event.TtftMS
				}
				if event.InterTokenLatencyMS > 0 {
					assistantMsg.InterTokenLatencyMs = event.InterTokenLatencyMS
				}
				log.Debug("usage received",
					"input", event.InputTokens,
					"output", event.OutputTokens,
					"reasoning", event.ReasoningTokens,
					"cacheRead", event.CacheReadTokens,
					"cacheCreation", event.CacheCreationTokens,
					"cost", event.Cost,
					"durationMs", event.DurationMS,
					"ttftMs", event.TtftMS,
					"interTokenLatencyMs", event.InterTokenLatencyMS,
					"model", event.ModelUsed,
				)
				// Telemetry: token usage (OTel SemConv gen_ai.client.token.usage).
				// Single Histogram with gen_ai.token.type discriminator per spec.
				inputAttrs := genAIAttrs(providerID, modelID, "gen_ai.token.type", "input")
				outputAttrs := genAIAttrs(providerID, modelID, "gen_ai.token.type", "output")
				e.trackHistogram("gen_ai.client.token.usage", []float64{float64(event.InputTokens)}, inputAttrs)
				e.trackHistogram("gen_ai.client.token.usage", []float64{float64(event.OutputTokens)}, outputAttrs)
				if event.ReasoningTokens > 0 {
					reasoningAttrs := genAIAttrs(providerID, modelID, "gen_ai.token.type", "reasoning")
					e.trackHistogram("gen_ai.client.token.usage", []float64{float64(event.ReasoningTokens)}, reasoningAttrs)
				}
				if event.CacheReadTokens > 0 {
					cacheReadAttrs := genAIAttrs(providerID, modelID, "gen_ai.token.type", "cache_read")
					e.trackHistogram("gen_ai.client.token.usage", []float64{float64(event.CacheReadTokens)}, cacheReadAttrs)
				}
				if event.CacheCreationTokens > 0 {
					cacheCreateAttrs := genAIAttrs(providerID, modelID, "gen_ai.token.type", "cache_creation")
					e.trackHistogram("gen_ai.client.token.usage", []float64{float64(event.CacheCreationTokens)}, cacheCreateAttrs)
				}
				if event.Cost > 0 {
					e.trackCount("gen_ai.client.cost", event.Cost, genAIAttrs(providerID, modelID))
				}
				// Broadcast quota snapshot via SSE if available.
				if event.QuotaUsedRequests > 0 || event.QuotaRemainingPct > 0 || event.QuotaIsUnlimited {
					e.emitQuotaUpdate(directory, sessionID, event)
				}

			case provider.EventContextWindow:
				// Real-time context window telemetry from SDK (session.usage_info).
				// Broadcast as "session.context" SSE so ContextIndicator shows
				// accurate data instead of heuristic estimates.
				e.emitSDKContextWindow(directory, sessionID, event)

			case provider.EventSessionSummary:
				// End-of-session summary from SDK (session.shutdown).
				// Broadcast as "session.summary" SSE with model metrics, code changes, etc.
				e.emitSessionSummary(directory, sessionID, event)

			case provider.EventToolRunning:
				// Informational: a tool started/is running externally (e.g. Copilot CLI).
				// Emit SSE for frontend display — do NOT execute the tool.
				toolCallID := event.ToolCallID
				if toolCallID == "" {
					toolCallID = uuid.New().String() // avoid map key collision
				}
				existingPartID, exists := infoToolParts[toolCallID]

				if !exists {
					// First event for this tool call — create part.
					toolPartID := uuid.New().String()
					infoToolParts[toolCallID] = toolPartID
					if event.ToolName != "" {
						infoToolNames[toolCallID] = event.ToolName
					}
					toolPart := &session.Part{
						ID:         toolPartID,
						MessageID:  assistantMsgID,
						SessionID:  sessionID,
						Type:       "tool",
						ToolName:   event.ToolName,
						ToolCallID: toolCallID,
						ToolStatus: "running",
						ToolInput:  event.ToolArgs,
						ToolTitle:  event.ToolName + " execution",
						ToolOutput: event.ToolOutput,
						SortOrder:  infoToolPartOrder,
					}
					_ = e.store.AddPart(toolPart)
					infoToolPartOrder++
					e.emitToolStatus(directory, sessionID, assistantMsgID, toolPartID,
						provider.ToolCall{
							ID:   toolCallID,
							Type: "function",
							Function: provider.FunctionCall{
								Name:      event.ToolName,
								Arguments: event.ToolArgs,
							},
						}, "running", nil)
				} else {
					// Partial output update — update existing part.
					updatedPart := &session.Part{
						ID:         existingPartID,
						ToolStatus: "running",
						ToolOutput: event.ToolOutput,
					}
					_ = e.store.UpdatePart(updatedPart)
					var result *tool.Result
					if event.ToolOutput != "" {
						result = &tool.Result{Output: event.ToolOutput}
					}
					e.emitToolStatus(directory, sessionID, assistantMsgID, existingPartID,
						provider.ToolCall{
							ID:   toolCallID,
							Type: "function",
							Function: provider.FunctionCall{
								Name:      event.ToolName,
								Arguments: event.ToolArgs,
							},
						}, "running", result)
				}

			case provider.EventToolDone:
				// Informational: a tool finished externally.
				toolCallID := event.ToolCallID
				if toolCallID == "" {
					toolCallID = uuid.New().String()
				}
				// Resolve tool name: prefer event, fallback to tracked name from Running.
				resolvedName := event.ToolName
				if resolvedName == "" {
					resolvedName = infoToolNames[toolCallID]
				}
				if resolvedName == "" {
					log.Warn("dropping tool done event without name",
						"toolCallID", toolCallID,
					)
					break
				}
				status := "completed"
				output := event.ToolOutput
				if strings.HasPrefix(output, "Error: ") {
					status = statusError
				}

				var result *tool.Result
				if output != "" {
					if status == "error" {
						result = &tool.Result{Error: output}
					} else {
						result = &tool.Result{Output: output}
					}
				}

				partID, exists := infoToolParts[toolCallID]
				if exists {
					// Update existing part from running → completed/error.
					updatedPart := &session.Part{
						ID:         partID,
						ToolStatus: status,
						ToolOutput: output,
					}
					_ = e.store.UpdatePart(updatedPart)
				} else {
					// No prior running event — create completed part directly.
					partID = uuid.New().String()
					infoToolParts[toolCallID] = partID
					toolPart := &session.Part{
						ID:         partID,
						MessageID:  assistantMsgID,
						SessionID:  sessionID,
						Type:       "tool",
						ToolName:   resolvedName,
						ToolCallID: toolCallID,
						ToolStatus: status,
						ToolOutput: output,
						ToolTitle:  resolvedName + " execution",
						SortOrder:  infoToolPartOrder,
					}
					_ = e.store.AddPart(toolPart)
					infoToolPartOrder++
				}

				e.emitToolStatus(directory, sessionID, assistantMsgID, partID,
					provider.ToolCall{
						ID:   toolCallID,
						Type: "function",
						Function: provider.FunctionCall{
							Name: resolvedName,
						},
					}, status, result)

			case provider.EventTurnBoundary:
				// SDK turn boundary: the CLI's agentic loop started a new turn.
				// Persist the current turn's content and swap to a new assistant
				// message so the frontend creates a new message bubble.
				log.Info("turn boundary", "turnID", event.TurnID, "msgID", assistantMsgID)

				turnPartOrder := 0
				if reasoningContent.Len() > 0 {
					_ = e.store.AddPart(&session.Part{
						ID: reasoningPartID, MessageID: assistantMsgID, SessionID: sessionID,
						Type: "reasoning", Text: reasoningContent.String(), SortOrder: turnPartOrder,
					})
					turnPartOrder++
				}
				if textContent.Len() > 0 {
					_ = e.store.AddPart(&session.Part{
						ID: textPartID, MessageID: assistantMsgID, SessionID: sessionID,
						Type: "text", Text: textContent.String(), SortOrder: turnPartOrder,
					})
					turnPartOrder++
				}

				_ = e.store.AddPart(&session.Part{
					ID: stepFinishID, MessageID: assistantMsgID, SessionID: sessionID,
					Type: "step-finish", Text: "tool_calls", SortOrder: turnPartOrder,
				})

				assistantMsg.Finish = "tool_calls"
				_ = e.store.UpdateMessage(assistantMsg)

				assistantMsgID = uuid.New().String()
				assistantMsg = &session.Message{
					ID:               assistantMsgID,
					SessionID:        sessionID,
					Role:             roleAssistant,
					Agent:            assistantAgent,
					AgentID:          agentID,
					ModelID:          modelID,
					ProviderID:       providerID,
					WorkingDirectory: directory,
					CreatedAt:        time.Now().UTC(),
				}
				_ = e.store.AddMessage(assistantMsg)

				stepStartID = uuid.New().String()
				stepFinishID = uuid.New().String()
				_ = e.store.AddPart(&session.Part{
					ID: stepStartID, MessageID: assistantMsgID, SessionID: sessionID,
					Type: "step-start", SortOrder: -2,
				})

				textContent.Reset()
				reasoningContent.Reset()
				textPartID = uuid.New().String()
				reasoningPartID = uuid.New().String()
				infoToolParts = make(map[string]string)
				infoToolNames = make(map[string]string)
				infoToolPartOrder = 10000
				firstTokenTime = time.Time{}

			case provider.EventError:
				log.Error("stream error", "err", event.Error)

				// Classifica erros de stream usando ProviderError quando disponível.
				streamPE := provider.IsProviderError(event.Error)
				streamCategory := "stream"
				if streamPE != nil {
					streamCategory = string(streamPE.Category)
					// Emite rate_limit.hit para erros de stream overloaded/rate-limited.
					if streamPE.Category == provider.ErrCategoryRateLimit {
						e.trackLog(telemetry.EventRateLimitHit, telemetry.SeverityWarn, sessionID, "engine",
							map[string]string{"provider": providerID, "model": modelID})
						e.trackCount("rate_limit.hit", 1, map[string]string{"provider": providerID, "model": modelID})
					}
				} else {
					// Fallback: classificação por string para erros de stream sem ProviderError.
					if cat, _ := provider.ClassifyErrorMessage(event.Error.Error()); cat != provider.ErrCategoryUnknown {
						streamCategory = string(cat)
					}
				}

				// Retry no nível do engine para erros retentáveis de stream.
				if isRetryableEngineError(streamCategory) && engineRetry(fmt.Sprintf("stream_error: %s", truncateStr(event.Error.Error(), 100))) {
					assistantMsg.IsSummary = true
					_ = e.store.UpdateMessage(assistantMsg)
					streamRetry = true
					break // sai do loop de stream; continua no loop agentic externo
				}

				e.persistErrorOnMessage(assistantMsg, event.Error.Error())
				e.emitError(directory, sessionID, event.Error.Error(), streamCategory)

				streamErrAttrs := map[string]string{
					"error":          "stream_error",
					"error_category": streamCategory,
					"provider":       providerID,
					"model":          modelID,
					"detail":         truncateStr(event.Error.Error(), 200),
				}
				if streamPE != nil && streamPE.StatusCode > 0 {
					streamErrAttrs["status_code"] = fmt.Sprintf("%d", streamPE.StatusCode)
				}
				e.trackLog(telemetry.EventErrorOccurred, telemetry.SeverityError, sessionID, "engine", streamErrAttrs)
				e.trackCount("gen_ai.client.operation.error", 1, genAIAttrs(providerID, modelID,
					"error.type", streamCategory,
				))
				e.trackCount("provider.request.failure", 1, genAIAttrs(providerID, modelID))
				e.emitSessionIdle(directory, sessionID)
				return
			}
			}
		}
		// Stall detection: timer fired because the provider stream went silent.
		if streamStalled {
			streamCleanup()
			slog.Error("llm stream stalled — emitting error and giving up",
				"sessionID", sessionID,
				"iteration", iteration,
				"providerID", providerID,
				"modelID", modelID)
			stallMsg := "O modelo demorou demais sem responder e foi interrompido. Tente novamente."
			e.persistErrorOnMessage(assistantMsg, stallMsg)
			e.emitError(directory, sessionID, stallMsg, "stream_stalled")
			e.emitSessionIdle(directory, sessionID)
			e.trackCount("provider.request.failure", 1, genAIAttrs(providerID, modelID, "error.type", "stream_stalled"))
			return
		}
		// Se um erro de stream disparou engine retry, continua o loop agentic externo.
		if streamRetry {
			streamCleanup()
			continue
		}

		// Telemetry: LLM request latency (stream fully consumed).
		llmLatency := time.Since(llmStart).Seconds()
		e.trackHistogram("gen_ai.client.operation.duration", []float64{llmLatency}, llmAttrs)

		// Provider health: stream completed without error (EventError returns early).
		e.trackCount("provider.request.success", 1, genAIAttrs(providerID, modelID))

		// Track per-message duration for performance analysis.
		// Prefer SDK-reported API duration when available (more accurate);
		// fall back to wall-clock stream latency.
		if assistantMsg.DurationMs == 0 {
			assistantMsg.DurationMs = int64(llmLatency * 1000)
		}

		// Telemetry: tokens per second (throughput) — only if we have output tokens and non-zero latency.
		if assistantMsg.TokensOutput > 0 && llmLatency > 0 {
			tps := float64(assistantMsg.TokensOutput) / llmLatency
			e.trackHistogram("gen_ai.client.tokens_per_second", []float64{tps}, llmAttrs)
		}

		// Diagnostic: log all tool calls before validation
		if len(toolCalls) > 0 {
			for i, tc := range toolCalls {
				log.Info("[diag:toolcall] FINAL pre-validation",
					"index", i,
					"toolCallID", tc.ID,
					"toolName", tc.Function.Name,
					"argsLen", len(tc.Function.Arguments),
					"argsEmpty", tc.Function.Arguments == "",
				)
				log.Debug("[diag:toolcall] FINAL pre-validation args",
					"index", i,
					"toolCallID", tc.ID,
					"args", truncateStr(tc.Function.Arguments, 500),
				)
			}
		}

		// Dump response if debug-dump is enabled.
		e.dumpResponse(sessionID, iteration, textContent.String(), reasoningContent.String(), finishReason, toolCalls)

		// 4c-refusal. Handle model refusal: when the provider reports a safety
		// refusal, emit a user-facing message so the user sees why it refused.
		//
		// Before showing the refusal, transparently try a fallback (provider, model)
		// configured via SetRefusalFallback. If the fallback succeeds, mutates
		// textContent/toolCalls/finishReason in place and the loop continues as
		// if the original LLM call had succeeded.
		if shouldTriggerRefusalFallback(finishReason, textContent.String(), len(toolCalls)) {
			outcome := e.tryRefusalFallback(ctx,
				sessionID, directory, assistantMsgID, textPartID,
				messages, allTools,
				&textContent, &toolCalls, &finishReason,
			)
			if outcome == fallbackSuccess {
				log.Info("refusal fallback applied — continuing turn with fallback result")
			}
			// Other outcomes (notConfigured/alsoRefused/error) fall through to the
			// original refusal handling below.
		}

		if finishReason == fieldRefusal {
			refusalMsg := buildRefusalMessage(refusalCategory, refusalExplanation)
			log.Warn("model refused request",
				"category", refusalCategory,
				"explanation", refusalExplanation,
			)
			// If the model didn't produce any text, emit the refusal as visible text
			// so the user doesn't see a blank response.
			if textContent.Len() == 0 {
				e.emitTextDelta(directory, sessionID, assistantMsgID, textPartID, refusalMsg, refusalMsg)
				textContent.WriteString(refusalMsg)
			}
		}

		// 4c-post. Handle output truncation: if finish_reason is "length" and
		// there are pending tool calls, the LLM ran out of output tokens
		// mid-generation. The tool call arguments are almost certainly
		// truncated (incomplete JSON). Discard them and force compaction
		// to free up context space, then retry.
		if finishReason == "length" && len(toolCalls) > 0 {
			log.Warn("output truncated with pending tool calls, discarding and compacting",
				"toolCalls", len(toolCalls),
				"estimatedTokens", EstimateTokens(messages),
			)
			if !forceCompacted && e.context != nil {
				compacted, res := e.reactiveCompact(ctx, prov, assistantMsg, messages,
					fmt.Errorf("output truncated with %d pending tool calls", len(toolCalls)),
					"model_error", sessionID, directory, providerID, modelID, false,
					"truncation: ", "truncation_compaction_failed")
				if res == compactionSucceeded {
					messages = compacted
					forceCompacted = true
					streamCleanup()
					continue
				}
				if res == compactionFailed {
					// Try engine retry before giving up.
					if engineRetry("output_truncation_compaction_failed") {
						continue
					}
					return
				}
			}
			// Already compacted once — can't recover. Return what we have.
			log.Error("output truncated after compaction, giving up on tool calls")
			toolCalls = nil
			finishReason = "stop"
		}

		// 4c-validate. Validate tool call arguments JSON before execution.
		// Even with the truncation check above, the LLM might produce
		// malformed JSON for other reasons. Reject invalid args early
		// and tell the LLM to retry, rather than crashing in the tool.
		if len(toolCalls) > 0 {
			// Normalize empty arguments to valid JSON "{}".
			// Some LLMs (e.g. Copilot) send "" instead of "{}" for tools
			// with no required parameters.
			for i := range toolCalls {
				args := strings.TrimSpace(toolCalls[i].Function.Arguments)
				if args == "" {
					toolCalls[i].Function.Arguments = "{}"
				}
			}

			var validToolCalls []provider.ToolCall
			allValid := true
			for _, tc := range toolCalls {
				if !json.Valid([]byte(tc.Function.Arguments)) {
					argsTail := truncateStr(tc.Function.Arguments, 200)
					log.Warn("invalid JSON in tool call arguments, skipping",
						"tool", tc.Function.Name,
						"argsLen", len(tc.Function.Arguments),
						"argsTail", argsTail,
					)
					// Emit debug event so the frontend debug panel can show it
					e.hub.Broadcast(directory, api.SSEEvent{
						Type: "debug.tool_error",
						Properties: map[string]any{
							"sessionID":  sessionID,
							"tool":       tc.Function.Name,
							"error":      "invalid JSON in tool call arguments",
							"argsLen":    len(tc.Function.Arguments),
							"argsTail":   argsTail,
							"toolCallID": tc.ID,
						},
					})
					allValid = false
				} else {
					validToolCalls = append(validToolCalls, tc)
				}
			}
			if !allValid {
				// If ALL tool calls had bad JSON, discard and let the LLM retry
				if len(validToolCalls) == 0 {
					invalidJSONRetries++
					if invalidJSONRetries >= maxInvalidJSONRetries {
						log.Error("all tool call arguments were invalid JSON, giving up after max retries",
							"retries", invalidJSONRetries)
						// Retry no nível do engine reseta invalidJSONRetries pra uma tentativa limpa.
						if engineRetry("invalid_json_args_exhausted") {
							assistantMsg.IsSummary = true
							_ = e.store.UpdateMessage(assistantMsg)
							continue
						}
						e.persistErrorOnMessage(assistantMsg, "The AI model repeatedly produced invalid tool call arguments. Please try rephrasing your request.")
						e.emitError(directory, sessionID, "The AI model repeatedly produced invalid tool call arguments. Please try rephrasing your request.", "model_error")
						e.emitSessionIdle(directory, sessionID)
						return
					}
					log.Warn("all tool call arguments were invalid JSON, retrying iteration",
						"retry", invalidJSONRetries, "maxRetries", maxInvalidJSONRetries)
					assistantMsg.IsSummary = true
					_ = e.store.UpdateMessage(assistantMsg)
					continue
				}
				// Otherwise keep only the valid ones
				toolCalls = validToolCalls
			}
			// Reset the counter on any successful iteration
			invalidJSONRetries = 0
		}

		// 4c-phantom. Detect phantom tool calls — LLM emits tool_use with empty
		// arguments for tools that have required parameters. Instead of executing
		// (which always fails), return a synthetic error with the expected schema
		// so the LLM can self-correct. These do NOT count in the repeated loop
		// detector — they get their own budget (maxPhantomToolCalls).
		// We track phantom calls via phantomCallIDs (side map) instead of mutating
		// the tool call arguments, to avoid violating JSON schemas and polluting
		// message history.
		allPhantom := false                 // true if ALL tool calls in this iteration are phantom
		phantomCallIDs := map[string]bool{} // toolCallID -> true for phantom calls
		if len(toolCalls) > 0 {
			allPhantom = true
			for i := range toolCalls {
				rawArgs := toolCalls[i].Function.Arguments
				trimmedArgs := strings.TrimSpace(rawArgs)

				// Treat semantically-empty JSON objects (e.g. "{}", "{ }", "{\n}") as empty.
				isEmptyArgs := trimmedArgs == ""
				if !isEmptyArgs {
					var m map[string]any
					if err := json.Unmarshal([]byte(trimmedArgs), &m); err == nil && len(m) == 0 {
						isEmptyArgs = true
					}
				}

				if isEmptyArgs {
					required := e.tools.RequiredParams(toolCalls[i].Function.Name)
					if len(required) > 0 {
						log.Warn("[diag:phantom] phantom tool call detected",
							"toolCallID", toolCalls[i].ID,
							"toolName", toolCalls[i].Function.Name,
							"required", required,
							"phantomCount", phantomToolCallCount+1,
						)
						phantomCallIDs[toolCalls[i].ID] = true
						// Normalize args to clean "{}" for storage (don't inject markers)
						toolCalls[i].Function.Arguments = "{}"
					} else {
						allPhantom = false
					}
				} else {
					allPhantom = false
				}
			}
			if allPhantom {
				phantomToolCallCount++
				if phantomToolCallCount >= maxPhantomToolCalls {
					log.Error("LLM stuck emitting phantom tool calls, aborting",
						"sessionID", sessionID,
						"count", phantomToolCallCount,
					)
					// Retry no nível do engine reseta o contador de phantom pra uma tentativa limpa.
					if engineRetry("phantom_tool_calls_exhausted") {
						assistantMsg.IsSummary = true
						_ = e.store.UpdateMessage(assistantMsg)
						continue
					}
					e.persistErrorOnMessage(assistantMsg, fmt.Sprintf(
						"LLM stuck: emitted %d consecutive tool calls with empty arguments. Aborting.",
						phantomToolCallCount,
					))
					e.emitError(directory, sessionID, fmt.Sprintf(
						"LLM stuck: emitted %d consecutive tool calls with empty arguments. Aborting.",
						phantomToolCallCount,
					), "model_error")
					e.emitSessionIdle(directory, sessionID)
					return
				}
			} else {
				phantomToolCallCount = 0
			}
		}

		// 4d. Persist assistant text part (if any).
		partOrder := 0
		if reasoningContent.Len() > 0 {
			reasoningPart := &session.Part{
				ID:        reasoningPartID,
				MessageID: assistantMsgID,
				SessionID: sessionID,
				Type:      "reasoning",
				Text:      reasoningContent.String(),
				SortOrder: partOrder,
			}
			if err := e.store.AddPart(reasoningPart); err != nil {
				log.Error("failed to persist reasoning part", "err", err)
			}
			partOrder++
		}
		if textContent.Len() > 0 {
			textPart := &session.Part{
				ID:        textPartID,
				MessageID: assistantMsgID,
				SessionID: sessionID,
				Type:      "text",
				Text:      textContent.String(),
				SortOrder: partOrder,
			}
			if err := e.store.AddPart(textPart); err != nil {
				log.Error("failed to persist text part", "err", err)
			}
			partOrder++
		}

		// 4e. If no tool calls, we're done.
		if len(toolCalls) == 0 {
			if finishReason == "" {
				finishReason = "stop"
			}

			// Persist and emit step-finish with reason=stop.
			// The frontend uses this to classify text as visible content on reload.
			stepFinishPart := &session.Part{
				ID:        stepFinishID,
				MessageID: assistantMsgID,
				SessionID: sessionID,
				Type:      "step-finish",
				Text:      finishReason, // reason stored in text field
				SortOrder: partOrder,
			}
			if err := e.store.AddPart(stepFinishPart); err != nil {
				log.Error("failed to persist step-finish part", "err", err)
			}
			e.emitStepFinish(directory, sessionID, assistantMsgID, stepFinishID, finishReason)

			assistantMsg.Finish = finishReason
			if err := e.store.UpdateMessage(assistantMsg); err != nil {
				log.Error("failed to update assistant message", "err", err)
			}
			e.emitMessageUpdated(directory, assistantMsg, finishReason)

			// Telemetry: session completed — aggregate metrics for this run.
			runDuration := time.Since(runStart).Seconds()
			e.trackLog(telemetry.EventSessionCompleted, telemetry.SeverityInfo, sessionID, "engine",
				map[string]string{
					"provider":         providerID,
					"model":            modelID,
					"finish_reason":    finishReason,
					"iterations":       fmt.Sprintf("%d", iteration),
					"tokens_input":     fmt.Sprintf("%d", assistantMsg.TokensInput),
					"tokens_output":    fmt.Sprintf("%d", assistantMsg.TokensOutput),
					"tokens_reasoning": fmt.Sprintf("%d", assistantMsg.TokensReasoning),
					"duration_ms":      fmt.Sprintf("%.0f", runDuration*1000),
				})
			e.trackCount("session.completed", 1, map[string]string{"provider": providerID, "model": modelID, "finish_reason": finishReason})
			e.trackHistogram("session.duration", []float64{runDuration * 1000}, map[string]string{"provider": providerID, "model": modelID, "finish_reason": finishReason})

			e.emitSessionIdle(directory, sessionID)
			return
		}

		// 4f. Persist tool-call parts and execute tools in parallel.
		// Persist step-finish with reason=tool_calls for this iteration.
		stepFinishPart := &session.Part{
			ID:        stepFinishID,
			MessageID: assistantMsgID,
			SessionID: sessionID,
			Type:      "step-finish",
			Text:      "tool_calls", // reason stored in text field
			SortOrder: partOrder,
		}
		if err := e.store.AddPart(stepFinishPart); err != nil {
			log.Error("failed to persist step-finish part", "err", err)
		}
		partOrder++
		e.emitStepFinish(directory, sessionID, assistantMsgID, stepFinishID, "tool_calls")

		assistantMsg.Finish = "tool_calls"
		if err := e.store.UpdateMessage(assistantMsg); err != nil {
			log.Error("failed to update assistant message", "err", err)
		}

		// Persist each tool call as a part and emit "running" status.
		toolPartIDs := make(map[string]string, len(toolCalls)) // toolCallID -> partID
		calls := make([]tool.ToolCall, len(toolCalls))
		phantomResults := make(map[string]*tool.ToolResult) // phantom calls get synthetic results
		for i, tc := range toolCalls {
			partID := uuid.New().String()
			toolPartIDs[tc.ID] = partID

			// Detect phantom tool calls via side map (tracked by 4c-phantom).
			isPhantom := phantomCallIDs[tc.ID]

			toolInput := tc.Function.Arguments

			toolPart := &session.Part{
				ID:         partID,
				MessageID:  assistantMsgID,
				SessionID:  sessionID,
				Type:       "tool",
				ToolName:   tc.Function.Name,
				ToolCallID: tc.ID, // Store the LLM's tool_call_id for history reconstruction
				ToolStatus: "running",
				ToolInput:  toolInput,
				ToolTitle:  tc.Function.Name + " execution",
				SortOrder:  partOrder + i,
			}
			if err := e.store.AddPart(toolPart); err != nil {
				log.Error("failed to persist tool part", "err", err)
			}

			if isPhantom {
				// Return synthetic error with escalating feedback to break phantom loops.
				// The LLM tends to repeat the same mistake when it gets the same error message,
				// so we vary the tone/content based on how many consecutive phantoms we've seen.
				schema, example := e.tools.SchemaHint(tc.Function.Name)
				required := e.tools.RequiredParams(tc.Function.Name)
				var errMsg string

				switch {
				case phantomToolCallCount < 3:
					// Level 1: Schema hint (informative)
					if schema != "" && example != "" {
						errMsg = fmt.Sprintf(
							"Error: tool %q was called with empty arguments.\n\nExpected schema:\n%s\n\nExample:\n%s\n\nPlease retry with all required parameters.",
							tc.Function.Name, schema, example,
						)
					} else {
						errMsg = fmt.Sprintf(
							"Error: tool %q was called with empty arguments. Required parameters: [%s]. Please retry with all required parameters.",
							tc.Function.Name, strings.Join(required, ", "),
						)
					}
				case phantomToolCallCount < 7:
					// Level 2: Direct + count (pressure)
					errMsg = fmt.Sprintf(
						"REPEATED ERROR (attempt %d): tool %q called with empty arguments AGAIN.\n\n"+
							"You MUST provide these parameters: [%s]\n\n",
						phantomToolCallCount+1, tc.Function.Name, strings.Join(required, ", "),
					)
					if example != "" {
						errMsg += fmt.Sprintf("Copy this structure and fill in real values:\n%s\n\n", example)
					}
					errMsg += "Do NOT call this tool again without filling in the required parameters."
				default:
					// Level 3: Stop-and-think (pattern break)
					errMsg = fmt.Sprintf(
						"CRITICAL: This is attempt %d with empty arguments for tool %q. "+
							"STOP. Take a breath. Think about what you are trying to accomplish. "+
							"The tool needs: [%s]. "+
							"Formulate the COMPLETE arguments object, then call the tool ONCE with all parameters filled in.",
						phantomToolCallCount+1, tc.Function.Name, strings.Join(required, ", "),
					)
					if example != "" {
						errMsg += fmt.Sprintf("\n\nTemplate:\n%s", example)
					}
				}
				phantomResults[tc.ID] = &tool.ToolResult{
					CallID: tc.ID,
					Name:   tc.Function.Name,
					Result: &tool.Result{Error: errMsg},
				}
				// Mark as error immediately
				updatedPart := &session.Part{
					ID:         partID,
					ToolStatus: statusError,
					ToolOutput: errMsg,
				}
				if pErr := e.store.UpdatePart(updatedPart); pErr != nil {
					log.Error("failed to update phantom tool part", "err", pErr)
				}
				e.emitToolStatus(directory, sessionID, assistantMsgID, partID, tc, "error", &tool.Result{Error: errMsg})
				// Keep the original tool name in calls — phantom is tracked via phantomCallIDs
				calls[i] = tool.ToolCall{
					ID:     tc.ID,
					Name:   tc.Function.Name,
					Params: json.RawMessage(`{}`),
				}
				continue
			}

			e.emitToolStatus(directory, sessionID, assistantMsgID, partID, tc, "running", nil)

			calls[i] = tool.ToolCall{
				ID:     tc.ID,
				Name:   tc.Function.Name,
				Params: json.RawMessage(tc.Function.Arguments),
			}
		}

		// Execute all tool calls in parallel.
		toolCtx := context.WithValue(ctx, tool.SessionIDKey, sessionID)
		toolCtx = context.WithValue(toolCtx, tool.DirectoryKey, directory)
		toolCtx = context.WithValue(toolCtx, tool.ModelIDKey, req.Model.ModelID)
		toolCtx = context.WithValue(toolCtx, tool.ProviderIDKey, req.Model.ProviderID)
		toolCtx = context.WithValue(toolCtx, tool.AgentIDKey, agentID)
		toolCtx = mcp.WithShadowSessionID(toolCtx, sessionID)

		// Check permissions before execution (skip phantom calls — already handled)
		if e.permissions != nil {
			for i, tc := range toolCalls {
				if phantomCallIDs[calls[i].ID] {
					continue // already has synthetic result, skip permission check
				}
				allowed, err := e.permissions.CheckPermission(ctx, tc.Function.Name, tc.Function.Arguments, sessionID, directory)
				if err != nil {
					log.Error("permission check failed", "tool", tc.Function.Name, "err", err)
					partID := toolPartIDs[tc.ID]
					updatedPart := &session.Part{
						ID:         partID,
						ToolStatus: statusError,
						ToolOutput: "Permission denied: " + err.Error(),
					}
					if pErr := e.store.UpdatePart(updatedPart); pErr != nil {
						log.Error("failed to update tool part", "err", pErr)
					}
					e.emitToolStatus(directory, sessionID, assistantMsgID, partID, tc, "error", &tool.Result{Error: "Permission denied: " + err.Error()})
					// Replace call with a no-op that returns error
					calls[i] = tool.ToolCall{
						ID:     tc.ID,
						Name:   "__denied__",
						Params: json.RawMessage(`{}`),
					}
					continue
				}
				if !allowed {
					partID := toolPartIDs[tc.ID]
					updatedPart := &session.Part{
						ID:         partID,
						ToolStatus: statusError,
						ToolOutput: "Permission denied by user",
					}
					if pErr := e.store.UpdatePart(updatedPart); pErr != nil {
						log.Error("failed to update tool part", "err", pErr)
					}
					e.emitToolStatus(directory, sessionID, assistantMsgID, partID, tc, "error", &tool.Result{Error: "Permission denied by user"})
					calls[i] = tool.ToolCall{
						ID:     tc.ID,
						Name:   "__denied__",
						Params: json.RawMessage(`{}`),
					}
				}
			}
		}

		// Filter out denied/phantom calls and execute remaining in parallel
		var nativeCalls []tool.ToolCall
		var mcpCalls []tool.ToolCall
		var skillCalls []tool.ToolCall
		deniedResults := make(map[string]*tool.ToolResult)
		for _, c := range calls {
			switch {
			case c.Name == "__denied__":
				deniedResults[c.ID] = &tool.ToolResult{
					CallID: c.ID,
					Name:   c.Name,
					Result: &tool.Result{Error: "Permission denied"},
				}
			case phantomCallIDs[c.ID]:
				// Already in phantomResults — skip execution
				continue
			case mcp.IsMCPTool(c.Name):
				mcpCalls = append(mcpCalls, c)
			case skills.IsSkillTool(c.Name):
				skillCalls = append(skillCalls, c)
			default:
				nativeCalls = append(nativeCalls, c)
			}
		}

		auditStartTime := time.Now()
		var results []*tool.ToolResult

		// Execute native tools in parallel (with streaming progress for StreamingTool implementations)
		if len(nativeCalls) > 0 {
			// Build progress callbacks for each tool call so streaming tools
			// (like bash) emit incremental output via SSE.
			progressMap := make(map[string]tool.ProgressFunc, len(nativeCalls))
			for _, c := range nativeCalls {
				callID := c.ID
				partID := toolPartIDs[callID]
				// Find the matching provider.ToolCall for emitToolStatus.
				var matchingTC provider.ToolCall
				for _, tc := range toolCalls {
					if tc.ID == callID {
						matchingTC = tc
						break
					}
				}
				progressMap[callID] = func(output string) {
					e.emitToolStatus(directory, sessionID, assistantMsgID, partID, matchingTC, "running", &tool.Result{Output: output})
				}
			}
			nativeStart := time.Now()
			nativeResults := e.tools.ExecuteParallelStreaming(toolCtx, nativeCalls, progressMap)
			nativeDuration := time.Since(nativeStart)
			// Track each native tool with the batch duration.
			nativeDurations := make(map[string]time.Duration, len(nativeResults))
			for _, r := range nativeResults {
				if r != nil {
					nativeDurations[r.CallID] = nativeDuration
				}
			}
			e.trackNativeToolExecution(nativeResults, nativeDurations, sessionID)
			results = append(results, nativeResults...)
		}

		// Execute MCP tools in parallel
		results = append(results, e.executeMCPCalls(toolCtx, mcpCalls, sessionID)...)

		// Execute skill tools in parallel
		results = append(results, e.executeSkillCalls(toolCtx, skillCalls, sessionID)...)

		// Emit audit events for all tool calls (non-blocking, ~600ns/call).
		if e.audit != nil {
			e.emitAuditEvents(toolCtx, calls, results, sessionID, directory, agentID, agentName, "engine", "", auditStartTime)
		}

		// Merge denied results
		for _, c := range calls {
			if dr, ok := deniedResults[c.ID]; ok {
				results = append(results, dr)
			}
		}

		// Merge phantom results (synthetic errors for empty-args tool calls)
		for _, c := range calls {
			if pr, ok := phantomResults[c.ID]; ok {
				results = append(results, pr)
			}
		}

		// 4g. Process tool results — emit status, persist, build tool messages.
		// Build the assistant message for the next LLM call (includes tool_calls).
		assistantProviderMsg := provider.Message{
			Role:      roleAssistant,
			Content:   textContent.String(),
			ToolCalls: toolCalls,
		}
		messages = append(messages, assistantProviderMsg)

		for _, r := range results {
			partID := toolPartIDs[r.CallID]
			status := "completed"
			output := r.Result.Output
			if r.Result.Error != "" {
				status = statusError
				if output == "" {
					output = r.Result.Error
				}
			}

			// Phantom results already have their part updated + SSE emitted,
			// so skip the duplicate update/emit. We still need the tool result
			// message appended to `messages` and persisted below.
			isPhantomResult := phantomResults[r.CallID] != nil
			if !isPhantomResult {
				// Update the persisted part.
				updatedPart := &session.Part{
					ID:         partID,
					ToolStatus: status,
					ToolOutput: output,
				}
				if err := e.store.UpdatePart(updatedPart); err != nil {
					log.Error("failed to update tool part", "err", err)
				}

				// Find the matching tool call for the SSE event.
				var matchingTC provider.ToolCall
				for _, tc := range toolCalls {
					if tc.ID == r.CallID {
						matchingTC = tc
						break
					}
				}
				e.emitToolStatus(directory, sessionID, assistantMsgID, partID, matchingTC, status, r.Result)
			}

			// Build the tool result message for the next iteration.
			toolContent := normalizeToolContent(output, r.Result.Error)
			toolMsg := provider.Message{
				Role:       "tool",
				Content:    toolContent,
				ToolCallID: r.CallID,
				Name:       r.Name,
			}
			// If the tool returned images (e.g. Playwright screenshot), attach
			// them as ContentParts so the LLM can see them via vision.
			if len(r.Result.Images) > 0 {
				parts := []provider.ContentPart{
					{Type: "text", Text: toolContent},
				}
				for _, img := range r.Result.Images {
					dataURI := "data:" + img.MimeType + ";base64," + img.Data
					parts = append(parts, provider.ContentPart{
						Type:     "image_url",
						ImageURL: &provider.ImageURL{URL: dataURI},
					})
				}
				toolMsg.Content = "" // ContentParts takes precedence
				toolMsg.ContentParts = parts
			}
			messages = append(messages, toolMsg)

			// Persist the tool-result message.
			toolResultMsg := &session.Message{
				ID:        uuid.New().String(),
				SessionID: sessionID,
				Role:      "tool",
				CreatedAt: time.Now().UTC(),
			}
			if err := e.store.AddMessage(toolResultMsg); err != nil {
				log.Error("failed to persist tool result message", "err", err)
			}
			toolResultPart := &session.Part{
				ID:         uuid.New().String(),
				MessageID:  toolResultMsg.ID,
				SessionID:  sessionID,
				Type:       "tool-result",
				Text:       toolContent,
				ToolName:   r.Name,
				ToolCallID: r.CallID,
			}
			if err := e.store.AddPart(toolResultPart); err != nil {
				log.Error("failed to persist tool result part", "err", err)
			}
		}

		// 4g-repeat. Post-execution repeated tool call detection.
		// Build signature from tool name + args + result output so we only
		// flag as "stuck" when the LLM calls the exact same tools AND gets
		// the exact same results back (truly no progress).
		// Skip phantom-only iterations — they have their own budget in 4c-phantom.
		if len(results) > 0 && !allPhantom {
			// Build callID → args map from the provider tool calls.
			callArgs := make(map[string]string, len(toolCalls))
			for _, tc := range toolCalls {
				callArgs[tc.ID] = tc.Function.Arguments
			}
			var sigParts []string
			for _, r := range results {
				// Exclude phantom results from the signature so they don't
				// pollute the repeated loop detector in mixed iterations.
				if phantomCallIDs[r.CallID] {
					continue
				}
				output := r.Result.Output
				if output == "" {
					output = r.Result.Error
				}
				sigParts = append(sigParts, r.Name+":"+callArgs[r.CallID]+":"+truncateStr(normalizeToolOutput(output), 200))
			}
			sort.Strings(sigParts)
			sig := strings.Join(sigParts, "|")
			if sig == lastToolCallSig {
				repeatedToolCallCount++
				if repeatedToolCallCount >= maxRepeatedToolCalls {
					slog.Error("LLM stuck in repeated tool call loop, aborting",
						"sessionID", sessionID,
						"iterations", repeatedToolCallCount,
						"signature", truncateStr(sig, 200),
					)
					// Retry no nível do engine reseta o contador de loop repetido pra uma tentativa limpa.
					if engineRetry("repeated_tool_loop_exhausted") {
						continue
					}
					runDuration := time.Since(runStart).Seconds()
					e.trackLog(telemetry.EventSessionCompleted, telemetry.SeverityWarn, sessionID, "engine",
						map[string]string{
							"provider":      providerID,
							"model":         modelID,
							"finish_reason": "stuck_loop",
							"iterations":    fmt.Sprintf("%d", repeatedToolCallCount),
							"duration_ms":   fmt.Sprintf("%.0f", runDuration*1000),
						})
					e.trackCount("session.completed", 1, map[string]string{"provider": providerID, "model": modelID, "finish_reason": "stuck_loop"})
					e.persistErrorOnMessage(assistantMsg, fmt.Sprintf(
						"LLM stuck in a loop: same tool calls with identical results for %d iterations. Aborting.",
						repeatedToolCallCount,
					))
					e.emitError(directory, sessionID, fmt.Sprintf(
						"LLM stuck in a loop: same tool calls with identical results for %d iterations. Aborting.",
						repeatedToolCallCount,
					), "model_error")
					e.emitSessionIdle(directory, sessionID)
					return
				}
				slog.Warn("repeated tool call detected (post-execution)",
					"sessionID", sessionID,
					"count", repeatedToolCallCount,
					"signature", truncateStr(sig, 200),
				)
			} else {
				repeatedToolCallCount = 0
				lastToolCallSig = sig
			}
		}

		e.emitMessageUpdated(directory, assistantMsg, "tool_calls")

		log.Debug("agentic loop iteration complete", "iteration", iteration, "toolCalls", len(toolCalls))
		streamCleanup()
	}

	// If we reach here, we exhausted the iteration limit.
	runDuration := time.Since(runStart).Seconds()
	e.trackLog(telemetry.EventSessionCompleted, telemetry.SeverityWarn, sessionID, "engine",
		map[string]string{
			"provider":      providerID,
			"model":         modelID,
			"finish_reason": "max_iterations",
			"iterations":    fmt.Sprintf("%d", maxIterations),
			"duration_ms":   fmt.Sprintf("%.0f", runDuration*1000),
		})
	e.trackCount("session.completed", 1, map[string]string{"provider": providerID, "model": modelID, "finish_reason": "max_iterations"})
	slog.Warn("agentic loop hit max iterations", "sessionID", sessionID, "max", maxIterations)
	e.emitError(directory, sessionID, fmt.Sprintf("agentic loop exceeded %d iterations", maxIterations))
	e.emitSessionIdle(directory, sessionID)
}

// ---------------------------------------------------------------------------
// Plan mode tool filtering
// ---------------------------------------------------------------------------

// planModeAllowedTools is the set of tools available in plan (read-only) mode.
var planModeAllowedTools = map[string]bool{
	"read":          true,
	"glob":          true,
	"grep":          true,
	"webfetch":      true,
	"todowrite":     true,
	"question":      true,
	"plans":         true,
	"memory_search": true,
	"memory_list":   true,
	"memory_save":   true,
	"load_skill":    true,
}

// planModeExcludedCLITools lists CLI built-in tool names that must be disabled
// in plan mode. These are invisible to filterReadOnlyTools (which only sees
// custom tools in CompletionRequest.Tools) so they must be excluded via the
// SDK's ExcludedTools session config.
var planModeExcludedCLITools = []string{
	"bash",
	"write",
	"edit",
}

// planModeInstruction builds the system prompt instruction for plan mode.
// The list of allowed tools is derived from planModeAllowedTools to avoid
// hardcoded tool names drifting out of sync with the actual allowlist.
func planModeInstruction() string {
	names := make([]string, 0, len(planModeAllowedTools))
	for name := range planModeAllowedTools {
		names = append(names, name)
	}
	sort.Strings(names)
	return fmt.Sprintf(
		"\n\nIMPORTANT: You are in PLAN mode (read-only). You must NOT make any changes to files, "+
			"run any shell commands, or execute any write operations. Only read, search, analyze, and suggest. "+
			"Your available native tools are: %s. Read-only MCP tools (prefixed with get, list, search, query, etc.) "+
			"are also available. Do NOT attempt to use destructive tools — they are not available in plan mode.",
		strings.Join(names, ", "),
	)
}

// testOnlyAllowedTools is the set of tools available in test-only mode.
// Extends read-only with write/edit/bash so test code can be created and executed.
var testOnlyAllowedTools = map[string]bool{
	"read":          true,
	"glob":          true,
	"grep":          true,
	"webfetch":      true,
	"write":         true,
	"edit":          true,
	"bash":          true,
	"todowrite":     true,
	"question":      true,
	"plans":         true,
	"memory_search": true,
	"memory_list":   true,
	"memory_save":   true,
	"load_skill":    true,
}


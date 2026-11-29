package heartbeat

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/kear07/ghost-server/internal/config"
)

// EngineInterface is the minimal interface the scheduler needs from the engine.
// This avoids importing the engine package directly (circular dependency).
type EngineInterface interface {
	// IsActive returns true if any session is currently being processed.
	IsActive() bool
	// HeartbeatPrompt sends a heartbeat prompt to the engine and returns
	// the assistant's reply text and token usage. It blocks until the LLM
	// responds or the context expires.
	HeartbeatPrompt(ctx context.Context, sessionID, directory, prompt, model string) (string, *config.HeartbeatUsage, error)
}

// SSEBroadcaster is the minimal interface for sending SSE events.
// Decoupled from api.SSEHub to avoid import cycles.
type SSEBroadcaster interface {
	BroadcastRaw(directory string, event any)
}

// TelemetryTracker é a interface mínima para enviar eventos de telemetria.
// Desacoplado do telemetry.Collector para evitar ciclos de importação.
type TelemetryTracker interface {
	TrackHeartbeat(event string, attrs map[string]string)
	CountHeartbeat(metric string, value float64, attrs map[string]string)
}

// FlagChecker é a interface mínima para checar feature flags.
// Desacoplado do flags.FlagReader para evitar ciclos de importação.
type FlagChecker interface {
	IsEnabled(name string) bool
}

// flagCheckerWithKey pairs a FlagChecker with the key to check.
// The key is injected by the caller (who has access to the flags package)
// to avoid hardcoding Houston keys outside flags.go.
type flagCheckerWithKey struct {
	checker FlagChecker
	key     string
}

// RunResult categoriza o resultado de uma execução do heartbeat.
type RunResult string

const (
	ResultOK       RunResult = "ok"       // HEARTBEAT_OK — nada a reportar
	ResultAlerted  RunResult = "alerted"  // algo relevante — mensagem entregue
	ResultSkipped  RunResult = "skipped"  // pré-verificação falhou — sem chamada LLM
	ResultError    RunResult = "error"    // erro de execução
	ResultConfused RunResult = "confused" // HEARTBEAT_CONFUSED — itens imprecisos rejeitados na triagem
)

// Skip reason constants for heartbeat execution.
const (
	skipReasonDisabled           = "disabled"
	skipReasonEngineBusy         = "engine-busy"
	skipReasonEmptyHeartbeatFile = "empty-heartbeat-file"
)

// confusedAutoDisableThreshold é o número de execuções CONFUSED consecutivas
// que dispara o auto-disable do heartbeat. Evita queimar tokens em checklist inútil.
const confusedAutoDisableThreshold = 3

// Telemetry event/metric names — mirrored from telemetry.events.go to avoid import cycle.
const (
	eventToggled      = "heartbeat.toggled"
	eventSkipped      = "heartbeat.skipped"
	eventExecuted     = "heartbeat.executed"
	eventAutoDisabled = "heartbeat.auto_disabled"
)

// disabledReasonConfused é a razão armazenada quando o heartbeat é desabilitado
// automaticamente após N execuções confused consecutivas.
const disabledReasonConfused = "confused-auto-disable"

// HeartbeatRun registra uma única execução do heartbeat.
type HeartbeatRun struct {
	ID              string    `json:"id"`
	Timestamp       time.Time `json:"timestamp"`
	Result          RunResult `json:"result"`
	SkipReason      string    `json:"skipReason,omitempty"` // "disabled", "quiet-hours", "engine-busy", "empty-heartbeat-file"
	Message         string    `json:"message,omitempty"`    // texto da mensagem de alerta/erro entregue ao usuário
	DurationMs      int64     `json:"durationMs"`
	SessionID       string    `json:"sessionId,omitempty"`
	Model           string    `json:"model,omitempty"`
	TokensInput     int       `json:"tokensInput,omitempty"`
	TokensOutput    int       `json:"tokensOutput,omitempty"`
	CacheReadTokens int       `json:"cacheReadTokens,omitempty"`
}

// HeartbeatStatus é o formato retornado por GET /heartbeat/status.
type HeartbeatStatus struct {
	Enabled        bool                   `json:"enabled"`
	Interval       string                 `json:"interval"`
	NextRun        *time.Time             `json:"nextRun,omitempty"`
	LastRun        *HeartbeatRun          `json:"lastRun,omitempty"`
	Config         config.HeartbeatConfig `json:"config"`
	Checklist      []ChecklistItem        `json:"checklist"`
	DisabledReason string                 `json:"disabledReason,omitempty"` // "confused-auto-disable" quando desligado por 3x confused
}

// ChecklistItem representa uma única linha no HEARTBEAT.md.
// Itens desabilitados são envolvidos em comentários HTML (<!-- ... -->).
type ChecklistItem struct {
	Text    string `json:"text"`
	Enabled bool   `json:"enabled"`
}

// maxHistory is the ring buffer size for in-memory heartbeat history.
const maxHistory = 100

// heartbeatFilename is the file that stores heartbeat checklist items.
const heartbeatFilename = "HEARTBEAT.md"

// defaultHeartbeatPrompt is the user message sent to the LLM during a heartbeat.
const defaultHeartbeatPrompt = `[Heartbeat Check]

ROLE: Monitoring daemon. Periodic checks on behalf of the user.
CONSTRAINT: You run on a fixed interval (not at specific times). You cannot guarantee execution at a particular hour or date.

CHECKLIST TRIAGE — for each item, before acting, classify:

→ EXECUTABLE: Has a specific target AND can be checked right now. Execute it. Max 2 tool calls per item.
→ CONFUSED: Reject if ANY of these apply:
  - No specific target (vague, no clear what/where/condition)
  - Requires a specific time/date ("remind me at 3pm", "check tomorrow at 9am")
  - Physically impossible or no digital path ("make coffee", "call someone")

Examples:
  ✓ "alert if USD/BRL > 6.00" — specific target + condition
  ✓ "check if CI passed" — specific target + condition
  ✓ "news about Banco Central rate decision" — specific topic filter
  ✗ "read the news" — no topic, no filter
  ✗ "keep an eye on the market" — which market? which metric?
  ✗ "remind me at 3pm" — time-specific, cannot guarantee
  ✗ "check X tomorrow morning" — date-specific, cannot guarantee
  ✗ "make coffee" — no digital path

RESPONSE FORMAT (exactly one):

HEARTBEAT_OK
→ All items checked, nothing needs attention.

HEARTBEAT_CONFUSED: <item1>; <item2>
→ Items rejected during triage. If valid items also exist, report findings first, then append HEARTBEAT_CONFUSED line at the end.

<alert>
→ Something needs attention. STRICT FORMAT:
  - Max 2 short paragraphs or bullet points.
  - Lead with the finding, not the process.
  - Include references (URLs, file paths, commands) for the user to dig deeper.
  - No greetings, no sign-offs, no filler.`

// Scheduler manages periodic heartbeat execution.
type Scheduler struct {
	engine EngineInterface
	hub    SSEBroadcaster
	dir    string // workspace directory (e.g. ~/.shadow/)

	mu             sync.Mutex
	cfg            config.HeartbeatConfig
	ticker         *time.Ticker
	cancel         context.CancelFunc
	running        bool
	executing      bool               // single-flight guard — prevents overlapping heartbeat executions
	deferCancel    context.CancelFunc // cancel pending deferral goroutine (at most one)
	nextRun        time.Time
	history        []HeartbeatRun
	histFile       string // path to persist history on disk
	disabledReason string // motivo do auto-disable (ex: "confused-auto-disable")
	onAutoDisable  func() // callback pra persistir auto-disable no config (chamado por main.go)
	telemetry      TelemetryTracker    // optional — nil-safe
	telemetryWG    sync.WaitGroup      // tracks in-flight telemetry goroutines
	flagCheck      *flagCheckerWithKey // optional — nil-safe; quando setado, checa feature flag antes de executar
}

// New creates a new heartbeat scheduler.
func New(engine EngineInterface, hub SSEBroadcaster, dir string, cfg config.HeartbeatConfig) *Scheduler {
	return &Scheduler{
		engine:   engine,
		hub:      hub,
		dir:      dir,
		cfg:      cfg,
		history:  make([]HeartbeatRun, 0, maxHistory),
		histFile: filepath.Join(dir, "heartbeat-history.json"),
	}
}

// SetOnAutoDisable registra um callback chamado quando o scheduler se auto-desliga
// por confused consecutivos. O callback deve persistir a mudança no config (opencode.json).
func (s *Scheduler) SetOnAutoDisable(fn func()) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.onAutoDisable = fn
}

// SetTelemetry injeta o tracker de telemetria. Nil-safe — se não setado, métricas são ignoradas.
func (s *Scheduler) SetTelemetry(t TelemetryTracker) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.telemetry = t
}

// SetFlags injeta o checker de feature flags. Nil-safe — se não setado, assume habilitado.
// SetFlags injects the feature flag checker with the flag key to check.
// The caller provides the key because it imports the flags package (the scheduler
// cannot import it to avoid circular dependency). Nil-safe — if not set, assumes enabled.
func (s *Scheduler) SetFlags(f FlagChecker, flagKey string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if f == nil {
		s.flagCheck = nil
		return
	}
	s.flagCheck = &flagCheckerWithKey{checker: f, key: flagKey}
}

// Start begins the heartbeat ticker. Safe to call multiple times — it
// stops any existing ticker first.
func (s *Scheduler) Start(ctx context.Context) {
	s.mu.Lock()
	defer s.mu.Unlock()

	// Load persisted history
	s.loadHistory()

	// Stop any existing run before starting a new one to avoid multiple
	// tickers/goroutines and to honor the Start documentation.
	if s.cancel != nil {
		s.cancel()
		s.cancel = nil
	}
	if s.ticker != nil {
		s.ticker.Stop()
		s.ticker = nil
	}
	s.running = false

	if !s.cfg.Enabled {
		slog.Info("heartbeat scheduler: disabled by config")
		return
	}

	s.startLocked(ctx)
}

// startLocked starts the ticker. Caller must hold s.mu.
func (s *Scheduler) startLocked(ctx context.Context) {
	interval := s.parseInterval()
	if interval < time.Minute {
		interval = 4 * time.Hour
	}

	runCtx, cancel := context.WithCancel(ctx)
	s.cancel = cancel
	s.running = true
	ticker := time.NewTicker(interval)
	s.ticker = ticker
	s.nextRun = time.Now().Add(interval)

	slog.Info("heartbeat scheduler started", "interval", interval.String())

	go func() {
		defer func() {
			s.mu.Lock()
			s.running = false
			s.mu.Unlock()
		}()

		for {
			select {
			case <-runCtx.Done():
				return
			case <-ticker.C:
				s.tick(runCtx)
				s.mu.Lock()
				s.nextRun = time.Now().Add(interval)
				s.mu.Unlock()
			}
		}
	}()
}

// Stop shuts down the scheduler and persists history.
func (s *Scheduler) Stop() {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.deferCancel != nil {
		s.deferCancel()
		s.deferCancel = nil
	}
	if s.cancel != nil {
		s.cancel()
		s.cancel = nil
	}
	if s.ticker != nil {
		s.ticker.Stop()
		s.ticker = nil
	}
	s.running = false

	// Persist history to disk on shutdown
	s.saveHistory()
	slog.Info("heartbeat scheduler stopped")
}

// Reschedule updates the config and restarts the ticker if needed.
// Called from config.OnChange callback.
func (s *Scheduler) Reschedule(ctx context.Context, cfg config.HeartbeatConfig) {
	s.mu.Lock()
	oldEnabled := s.cfg.Enabled
	s.cfg = cfg

	// Ao re-habilitar, limpar o motivo de auto-disable pra permitir fresh start
	if cfg.Enabled && s.disabledReason != "" {
		slog.Info("heartbeat scheduler: clearing auto-disable reason on re-enable", "reason", s.disabledReason)
		s.disabledReason = ""
	}

	// Stop existing ticker
	if s.ticker != nil {
		s.ticker.Stop()
		s.ticker = nil
	}
	if s.cancel != nil {
		s.cancel()
		s.cancel = nil
	}
	s.running = false

	if !cfg.Enabled {
		t := s.telemetry
		s.mu.Unlock()
		slog.Info("heartbeat scheduler: disabled by config change")
		if t != nil && oldEnabled {
			t.TrackHeartbeat(eventToggled, map[string]string{"enabled": "false"})
			t.CountHeartbeat(eventToggled, 1, map[string]string{"enabled": "false"})
		}
		return
	}

	s.startLocked(ctx)
	t := s.telemetry
	s.mu.Unlock()

	if !oldEnabled && cfg.Enabled {
		slog.Info("heartbeat scheduler: enabled by config change")
		if t != nil {
			t.TrackHeartbeat(eventToggled, map[string]string{"enabled": "true", "interval": cfg.Interval})
			t.CountHeartbeat(eventToggled, 1, map[string]string{"enabled": "true"})
		}
	}
}

// RunNow triggers a heartbeat immediately (manual trigger via API).
func (s *Scheduler) RunNow(ctx context.Context) *HeartbeatRun {
	return s.execute(ctx)
}

// Status retorna o estado atual do heartbeat.
// Lê o checklist do disco fora do mutex pra não bloquear goroutines.
func (s *Scheduler) Status() HeartbeatStatus {
	// I/O de disco fora do lock — readChecklistItems lê HEARTBEAT.md
	checklist := s.readChecklistItems()
	if checklist == nil {
		checklist = []ChecklistItem{}
	}

	s.mu.Lock()
	defer s.mu.Unlock()

	st := HeartbeatStatus{
		Enabled:        s.cfg.Enabled,
		Interval:       s.cfg.Interval,
		Config:         s.cfg,
		DisabledReason: s.disabledReason,
		Checklist:      checklist,
	}

	if s.running && !s.nextRun.IsZero() {
		nr := s.nextRun
		st.NextRun = &nr
	}

	if len(s.history) > 0 {
		last := s.history[len(s.history)-1]
		st.LastRun = &last
	}

	return st
}

// History returns the last N heartbeat runs.
func (s *Scheduler) History(limit int) []HeartbeatRun {
	s.mu.Lock()
	defer s.mu.Unlock()

	if limit <= 0 || limit > len(s.history) {
		limit = len(s.history)
	}

	start := len(s.history) - limit
	if start < 0 {
		start = 0
	}

	// Return newest first
	result := make([]HeartbeatRun, 0, limit)
	for i := len(s.history) - 1; i >= start; i-- {
		result = append(result, s.history[i])
	}
	return result
}

// tick is called by the ticker goroutine.
func (s *Scheduler) tick(ctx context.Context) {
	run := s.execute(ctx)
	_ = run // result stored in history already
}

// execute runs the full heartbeat pipeline: pre-checks → LLM call → suppression.
func (s *Scheduler) execute(ctx context.Context) *HeartbeatRun {
	start := time.Now()
	run := &HeartbeatRun{
		ID:        uuid.New().String(),
		Timestamp: start,
	}

	s.mu.Lock()
	cfg := s.cfg
	fc := s.flagCheck
	s.mu.Unlock()

	// Pre-check 0: Feature flag — rollout gradual via Houston
	if fc != nil && !fc.checker.IsEnabled(fc.key) {
		run.Result = ResultSkipped
		run.SkipReason = "feature-flag-disabled"
		run.DurationMs = time.Since(start).Milliseconds()
		s.recordRun(*run)
		return run
	}

	// Pre-check 1: Enabled
	if !cfg.Enabled {
		run.Result = ResultSkipped
		run.SkipReason = skipReasonDisabled
		run.DurationMs = time.Since(start).Milliseconds()
		s.recordRun(*run)
		return run
	}

	// Pre-check 2: Active hours
	if cfg.ActiveHours != nil {
		if !isWithinActiveHours(cfg.ActiveHours) {
			run.Result = ResultSkipped
			run.SkipReason = "quiet-hours"
			run.DurationMs = time.Since(start).Milliseconds()
			s.recordRun(*run)
			s.emitSkipped(run.SkipReason)
			return run
		}
	}

	// Pre-check 3: Engine busy
	if s.engine.IsActive() {
		run.Result = ResultSkipped
		run.SkipReason = skipReasonEngineBusy
		run.DurationMs = time.Since(start).Milliseconds()
		s.recordRun(*run)
		s.emitSkipped(run.SkipReason)

		// Defer: schedule a single retry in 2 minutes.
		// Cancel any previous pending deferral to avoid goroutine accumulation.
		s.mu.Lock()
		if s.deferCancel != nil {
			s.deferCancel()
		}
		deferCtx, deferCancel := context.WithCancel(ctx)
		s.deferCancel = deferCancel
		s.mu.Unlock()

		go func() {
			select {
			case <-deferCtx.Done():
				return
			case <-time.After(2 * time.Minute):
				if !s.engine.IsActive() {
					s.tick(ctx)
				}
			}
		}()

		return run
	}

	// Pre-check 4: HEARTBEAT.md empty or comments-only
	heartbeatContent := s.readHeartbeatFile()
	if heartbeatContent == "" {
		run.Result = ResultSkipped
		run.SkipReason = skipReasonEmptyHeartbeatFile
		run.DurationMs = time.Since(start).Milliseconds()
		s.recordRun(*run)
		s.emitSkipped(run.SkipReason)
		return run
	}

	// All pre-checks passed — execute the heartbeat
	// Single-flight guard: prevent overlapping heartbeat executions.
	s.mu.Lock()
	if s.executing {
		s.mu.Unlock()
		run.Result = ResultSkipped
		run.SkipReason = "already-executing"
		run.DurationMs = time.Since(start).Milliseconds()
		s.recordRun(*run)
		return run
	}
	s.executing = true
	s.mu.Unlock()
	defer func() {
		s.mu.Lock()
		s.executing = false
		s.mu.Unlock()
	}()

	s.emitStarted()

	// Build prompt — include the checklist content inline so the LLM
	// doesn't need to read the file via tools (saves a round-trip).
	prompt := defaultHeartbeatPrompt
	if cfg.Prompt != "" {
		prompt = cfg.Prompt
	}
	prompt += "\n\n--- HEARTBEAT.md ---\n" + heartbeatContent + "\n--- END ---"

	// Use a 2-minute timeout for the heartbeat LLM call
	hbCtx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()

	reply, usage, err := s.engine.HeartbeatPrompt(hbCtx, "", s.dir, prompt, cfg.Model)
	run.DurationMs = time.Since(start).Milliseconds()

	if usage != nil {
		run.SessionID = usage.SessionID
		run.Model = usage.Model
		run.TokensInput = usage.TokensInput
		run.TokensOutput = usage.TokensOutput
		run.CacheReadTokens = usage.CacheReadTokens
	}

	if err != nil {
		run.Result = ResultError
		run.SkipReason = err.Error()
		run.Message = err.Error()
		slog.Error("heartbeat execution failed", "err", err, "durationMs", run.DurationMs)
		s.recordRun(*run)
		s.emitCompleted(run)
		return run
	}

	// Apply HEARTBEAT_OK / HEARTBEAT_CONFUSED suppression
	ackMax := cfg.AckMaxChars
	if ackMax <= 0 {
		ackMax = 300
	}

	remaining, suppressed := SuppressHeartbeatOK(reply, ackMax)
	switch {
	case suppressed:
		run.Result = ResultOK
		slog.Info("heartbeat completed: HEARTBEAT_OK (suppressed)", "durationMs", run.DurationMs)
	case isConfusedOnly(remaining):
		// HEARTBEAT_CONFUSED — itens imprecisos rejeitados na triagem
		run.Result = ResultConfused
		run.Message = remaining
		slog.Info("heartbeat completed: HEARTBEAT_CONFUSED", "durationMs", run.DurationMs, "message", remaining)
	default:
		run.Result = ResultAlerted
		run.Message = remaining
		slog.Info("heartbeat completed: alerted user", "durationMs", run.DurationMs)
		// Deliver the alert to the frontend via SSE so the user sees it.
		s.emitAlert(remaining, run.SessionID)
	}

	s.recordRun(*run)
	s.emitCompleted(run)

	// Auto-disable após N execuções confused consecutivas
	if run.Result == ResultConfused {
		s.checkConfusedAutoDisable(ctx)
	}

	return run
}

// recordRun appends a run to the ring buffer.
// heartbeatPath returns the full path to HEARTBEAT.md.
func (s *Scheduler) heartbeatPath() string {
	return filepath.Join(s.dir, heartbeatFilename)
}

// recordRun appends a run to the ring buffer and emits telemetry.
func (s *Scheduler) recordRun(run HeartbeatRun) {
	s.mu.Lock()
	defer s.mu.Unlock()

	s.history = append(s.history, run)
	if len(s.history) > maxHistory {
		s.history = s.history[len(s.history)-maxHistory:]
	}

	// Telemetria — emite fora do lock pra não bloquear
	if s.telemetry != nil {
		s.telemetryWG.Add(1)
		go func() {
			defer s.telemetryWG.Done()
			s.trackRun(&run)
		}()
	}
}

// FlushTelemetry waits for all in-flight telemetry goroutines to complete.
// Useful in tests to avoid time.Sleep after recordRun.
func (s *Scheduler) FlushTelemetry() {
	s.telemetryWG.Wait()
}

// checkConfusedAutoDisable verifica se as últimas N execuções foram todas
// CONFUSED e, se sim, desabilita o heartbeat automaticamente pra não queimar tokens.
func (s *Scheduler) checkConfusedAutoDisable(ctx context.Context) {
	s.mu.Lock()
	count := consecutiveConfusedCount(s.history)
	s.mu.Unlock()

	if count < confusedAutoDisableThreshold {
		return
	}

	slog.Warn("heartbeat auto-disabled: consecutive confused runs reached threshold",
		"count", count, "threshold", confusedAutoDisableThreshold)

	s.mu.Lock()
	s.cfg.Enabled = false
	s.disabledReason = disabledReasonConfused
	cb := s.onAutoDisable
	// Parar o ticker
	if s.ticker != nil {
		s.ticker.Stop()
		s.ticker = nil
	}
	if s.cancel != nil {
		s.cancel()
		s.cancel = nil
	}
	s.running = false
	s.mu.Unlock()

	// Persistir no config (opencode.json) via callback
	if cb != nil {
		cb()
	}

	// Telemetria
	s.trackAutoDisabled()

	// Notificar frontend via SSE que o heartbeat foi auto-desligado
	s.emitAutoDisabled()
}

// consecutiveConfusedCount conta quantas execuções CONFUSED consecutivas
// existem no final do histórico (as mais recentes).
func consecutiveConfusedCount(history []HeartbeatRun) int {
	count := 0
	for i := len(history) - 1; i >= 0; i-- {
		if history[i].Result == ResultConfused {
			count++
		} else {
			break
		}
	}
	return count
}

// ─── Telemetry helpers (nil-safe) ────────────────────────────────

func (s *Scheduler) trackRun(run *HeartbeatRun) {
	s.mu.Lock()
	t := s.telemetry
	s.mu.Unlock()
	if t == nil {
		return
	}

	attrs := map[string]string{
		"result":    string(run.Result),
		"model":     run.Model,
		"durationMs": fmt.Sprintf("%d", run.DurationMs),
	}
	if run.SkipReason != "" {
		attrs["skipReason"] = run.SkipReason
	}

	switch run.Result {
	case ResultSkipped:
		t.TrackHeartbeat(eventSkipped, attrs)
		t.CountHeartbeat(eventSkipped, 1, map[string]string{"reason": run.SkipReason})
	default:
		t.TrackHeartbeat(eventExecuted, attrs)
		t.CountHeartbeat(eventExecuted, 1, map[string]string{"result": string(run.Result)})
	}

	// Métricas de tokens (quando houve chamada LLM)
	if run.TokensInput > 0 || run.TokensOutput > 0 {
		t.CountHeartbeat("heartbeat.tokens.input", float64(run.TokensInput), map[string]string{"model": run.Model})
		t.CountHeartbeat("heartbeat.tokens.output", float64(run.TokensOutput), map[string]string{"model": run.Model})
		if run.CacheReadTokens > 0 {
			t.CountHeartbeat("heartbeat.tokens.cache_read", float64(run.CacheReadTokens), map[string]string{"model": run.Model})
		}
	}
}

func (s *Scheduler) trackAutoDisabled() {
	s.mu.Lock()
	t := s.telemetry
	s.mu.Unlock()
	if t == nil {
		return
	}
	t.TrackHeartbeat(eventAutoDisabled, map[string]string{
		"reason":    disabledReasonConfused,
		"threshold": fmt.Sprintf("%d", confusedAutoDisableThreshold),
	})
	t.CountHeartbeat(eventAutoDisabled, 1, nil)
}

// readHeartbeatFile reads HEARTBEAT.md from the workspace, strips comments
// and whitespace. Returns "" if the file is empty or comments-only.
func (s *Scheduler) readHeartbeatFile() string {
	data, err := os.ReadFile(s.heartbeatPath())
	if err != nil {
		return ""
	}

	return stripCommentsAndWhitespace(string(data))
}

// readChecklistItems parses HEARTBEAT.md into structured items.
// Active items are markdown list lines (- text). Disabled items are
// wrapped in single-line HTML comments (<!-- - text -->).
// Headings, multi-line comments, and blank lines are ignored.
func (s *Scheduler) readChecklistItems() []ChecklistItem {
	data, err := os.ReadFile(s.heartbeatPath())
	if err != nil {
		return nil
	}

	var items []ChecklistItem
	for _, line := range strings.Split(string(data), "\n") {
		if item, ok := parseChecklistLine(line); ok {
			items = append(items, item)
		}
	}
	return items
}

// parseChecklistLine parses a single line from HEARTBEAT.md.
// Returns (item, true) for list items (active or disabled), (zero, false) otherwise.
func parseChecklistLine(line string) (ChecklistItem, bool) {
	trimmed := strings.TrimSpace(line)
	if trimmed == "" || strings.HasPrefix(trimmed, "#") {
		return ChecklistItem{}, false
	}
	// Disabled item: <!-- - text --> or <!-- * text -->
	if strings.HasPrefix(trimmed, "<!--") && strings.HasSuffix(trimmed, "-->") {
		inner := strings.TrimSpace(trimmed[4 : len(trimmed)-3])
		inner = strings.TrimPrefix(inner, "- ")
		inner = strings.TrimPrefix(inner, "* ")
		inner = strings.TrimSpace(inner)
		if inner != "" {
			return ChecklistItem{Text: inner, Enabled: false}, true
		}
		return ChecklistItem{}, false
	}
	// Multi-line comment boundary — skip
	if strings.HasPrefix(trimmed, "<!--") || strings.HasSuffix(trimmed, "-->") {
		return ChecklistItem{}, false
	}
	// Active list item
	if strings.HasPrefix(trimmed, "- ") || strings.HasPrefix(trimmed, "* ") {
		text := strings.TrimSpace(trimmed[2:])
		if text != "" {
			return ChecklistItem{Text: text, Enabled: true}, true
		}
	}
	return ChecklistItem{}, false
}

// sanitizeItemText garante que o texto é seguro para o formato HEARTBEAT.md.
// Remove quebras de linha (parser é line-based) e marcadores de comentário HTML
// (quebrariam o wrapper <!-- disabled --> ou a lógica de stripComments).
func sanitizeItemText(text string) string {
	text = strings.ReplaceAll(text, "\n", " ")
	text = strings.ReplaceAll(text, "\r", " ")
	text = strings.ReplaceAll(text, "<!--", "")
	text = strings.ReplaceAll(text, "-->", "")
	return strings.TrimSpace(text)
}

// WriteChecklist writes structured checklist items back to HEARTBEAT.md.
// Preserves a standard header and formats enabled items as markdown list,
// disabled items as HTML comments. Text is sanitized to prevent format corruption.
func (s *Scheduler) WriteChecklist(items []ChecklistItem) error {
	var b strings.Builder
	b.WriteString("# Heartbeat Checklist\n\n")
	for _, item := range items {
		text := sanitizeItemText(item.Text)
		if text == "" {
			continue // ignora itens vazios após sanitização
		}
		if item.Enabled {
			b.WriteString("- ")
			b.WriteString(text)
			b.WriteString("\n")
		} else {
			b.WriteString("<!-- - ")
			b.WriteString(text)
			b.WriteString(" -->\n")
		}
	}

	path := s.heartbeatPath()
	return os.WriteFile(path, []byte(b.String()), 0o644)
}

// stripCommentsAndWhitespace removes markdown comments (<!-- ... -->),
// lines starting with # (headings used as section separators), and blank lines.
// Returns the meaningful content or "" if nothing remains.
func stripCommentsAndWhitespace(content string) string {
	// Remove HTML comments
	for {
		start := strings.Index(content, "<!--")
		if start == -1 {
			break
		}
		end := strings.Index(content[start:], "-->")
		if end == -1 {
			content = content[:start]
			break
		}
		content = content[:start] + content[start+end+3:]
	}

	// Process line by line — keep non-comment, non-heading, non-empty lines
	var meaningful []string
	for _, line := range strings.Split(content, "\n") {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" {
			continue
		}
		// Skip headings (used as structural elements, not tasks)
		if strings.HasPrefix(trimmed, "#") {
			continue
		}
		meaningful = append(meaningful, trimmed)
	}

	return strings.Join(meaningful, "\n")
}

// parseInterval converts the config interval string to time.Duration.
func (s *Scheduler) parseInterval() time.Duration {
	d, err := time.ParseDuration(s.cfg.Interval)
	if err != nil {
		return 4 * time.Hour
	}
	return d
}

// isWithinActiveHours checks if the current time is within the configured
// active hours window. Returns true (allow) if the config is invalid.
func isWithinActiveHours(ah *config.ActiveHoursConfig) bool {
	if ah.Start == "" || ah.End == "" {
		return true // no restriction
	}

	loc := time.UTC
	if ah.Timezone != "" {
		if l, err := time.LoadLocation(ah.Timezone); err == nil {
			loc = l
		}
	}

	now := time.Now().In(loc)
	startH, startM, startOK := parseHHMM(ah.Start)
	endH, endM, endOK := parseHHMM(ah.End)

	if !startOK || !endOK {
		slog.Warn("heartbeat: invalid activeHours config, treating as no restriction",
			"start", ah.Start, "end", ah.End)
		return true // invalid config → no restriction (don't silently skip all heartbeats)
	}

	startMin := startH*60 + startM
	endMin := endH*60 + endM
	nowMin := now.Hour()*60 + now.Minute()

	if startMin <= endMin {
		// Normal range: e.g. 08:00-22:00
		return nowMin >= startMin && nowMin < endMin
	}
	// Overnight range: e.g. 22:00-06:00
	return nowMin >= startMin || nowMin < endMin
}

// parseHHMM parses "HH:MM" into hours and minutes with validation.
// Returns ok=false for invalid formats or out-of-range values.
func parseHHMM(s string) (int, int, bool) {
	parts := strings.SplitN(s, ":", 2)
	if len(parts) != 2 {
		return 0, 0, false
	}
	h, m := 0, 0
	if _, err := fmt.Sscanf(parts[0], "%d", &h); err != nil {
		return 0, 0, false
	}
	if _, err := fmt.Sscanf(parts[1], "%d", &m); err != nil {
		return 0, 0, false
	}
	if h < 0 || h > 23 || m < 0 || m > 59 {
		return 0, 0, false
	}
	return h, m, true
}

// ─── SSE event emission ──────────────────────────────────────────

// sseEvent is a lightweight struct matching the api.SSEEvent shape
// without importing the api package.
type sseEvent struct {
	Type       string `json:"type"`
	Properties any    `json:"properties"`
}

func (s *Scheduler) emitStarted() {
	s.hub.BroadcastRaw(s.dir, sseEvent{
		Type: "heartbeat.started",
		Properties: map[string]any{
			"timestamp": time.Now().UnixMilli(),
		},
	})
}

func (s *Scheduler) emitSkipped(reason string) {
	s.hub.BroadcastRaw(s.dir, sseEvent{
		Type: "heartbeat.skipped",
		Properties: map[string]any{
			"timestamp": time.Now().UnixMilli(),
			"reason":    reason,
		},
	})
}

func (s *Scheduler) emitCompleted(run *HeartbeatRun) {
	s.hub.BroadcastRaw(s.dir, sseEvent{
		Type: "heartbeat.completed",
		Properties: map[string]any{
			"timestamp":  time.Now().UnixMilli(),
			"result":     string(run.Result),
			"durationMs": run.DurationMs,
			"sessionId":  run.SessionID,
		},
	})
}

func (s *Scheduler) emitAlert(message, sessionID string) {
	s.hub.BroadcastRaw(s.dir, sseEvent{
		Type: "heartbeat.alert",
		Properties: map[string]any{
			"timestamp": time.Now().UnixMilli(),
			"message":   message,
			"sessionId": sessionID,
		},
	})
}

func (s *Scheduler) emitAutoDisabled() {
	s.hub.BroadcastRaw(s.dir, sseEvent{
		Type: "heartbeat.auto-disabled",
		Properties: map[string]any{
			"timestamp": time.Now().UnixMilli(),
			"reason":    disabledReasonConfused,
			"threshold": confusedAutoDisableThreshold,
		},
	})
}

// ─── History persistence ──────────────────────────────────────────

func (s *Scheduler) loadHistory() {
	data, err := os.ReadFile(s.histFile)
	if err != nil {
		return // no history yet
	}
	var hist []HeartbeatRun
	if err := json.Unmarshal(data, &hist); err != nil {
		slog.Warn("heartbeat: failed to load history", "err", err)
		return
	}
	if len(hist) > maxHistory {
		hist = hist[len(hist)-maxHistory:]
	}
	s.history = hist
	slog.Debug("heartbeat: loaded history", "count", len(hist))
}

func (s *Scheduler) saveHistory() {
	data, err := json.Marshal(s.history)
	if err != nil {
		slog.Warn("heartbeat: failed to marshal history", "err", err)
		return
	}
	if err := os.WriteFile(s.histFile, data, 0o644); err != nil {
		slog.Warn("heartbeat: failed to save history", "err", err)
		return
	}
	slog.Debug("heartbeat: saved history", "count", len(s.history))
}

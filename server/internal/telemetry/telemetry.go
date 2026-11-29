// Package telemetry provides a no-op telemetry stub for Shadow.
// External telemetry removed for personal use.
package telemetry

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"github.com/google/uuid"
)

// Severity constants.
const (
	SeverityInfo  = "info"
	SeverityWarn  = "warn"
	SeverityError = "error"
)

// Event name constants (no-ops, kept for interface compatibility).
const (
	EventAppStarted          = "app.started"
	EventSessionCreated      = "session.created"
	EventSessionForked       = "session.forked"
	EventAgentUsed           = "agent.used"
	EventModelChanged        = "model.changed"
	EventSettingsChanged     = "settings.changed"
	EventMemoryCreated       = "memory.created"
	EventMemorySearched      = "memory.searched"
	EventSkillCreated        = "skill.created"
	EventSkillDeleted        = "skill.deleted"
	EventSkillInstalled      = "skill.installed"
	EventSkillToggled        = "skill.toggled"
	EventPluginToggled       = "plugin.toggled"
	EventMCPServerAdded      = "mcp.server.added"
	EventMCPServerRemoved    = "mcp.server.removed"
	EventMCPSessionReaped    = "mcp.session.reaped"
	EventCompactionTriggered = "compaction.triggered"
	EventCompactionError     = "compaction.error"
	EventImageCompressed     = "image.compressed"
	EventBashSafetyBlocked   = "bash.safety.blocked"
	EventBashSafetyRefresh   = "bash.safety.refresh"
	EventBackupStarted       = "backup.started"
	EventBackupCompleted     = "backup.completed"
	EventBackupFailed        = "backup.failed"
	EventRestoreStarted      = "restore.started"
	EventRestoreCompleted    = "restore.completed"
	EventRestoreFailed       = "restore.failed"
	EventPlanCreated         = "plan.created"
	EventPlanUpdated         = "plan.updated"
)

// Config holds telemetry configuration.
type Config struct {
	BufferSize   int
	FlushInterval interface{}
	Enabled      bool
	Debug        bool
	DBPath       string
	DataDir      string
	APIToken     string
	AppVersion   string
	AppBuild     string
	Distribution string
	NoisyPaths   []string
}

// DefaultConfig returns a disabled telemetry config.
func DefaultConfig() Config { return Config{Enabled: false} }

// ResolveURL is a no-op stub.
func (c *Config) ResolveThunderaURL() {}

// Store is a no-op telemetry store interface.
// Store is an alias for MemoryStore.
type Store = MemoryStore

// LogEvent holds data for a structured log event.
type LogEvent struct {
	Name       string
	Severity   string
	Message    string
	SessionID  string
	Timestamp  interface{}
	Module     string
	Attributes map[string]string
}

// Collector is a simple telemetry collector that optionally records to a MemoryStore.
type Collector struct {
	store *MemoryStore
}

// WithStore creates a Collector that records to the given MemoryStore.
func WithStore(store *MemoryStore) *Collector {
	return &Collector{store: store}
}

// Count records a count metric.
func (c *Collector) Count(name string, value interface{}, tags map[string]string) {
	if c.store != nil {
		c.store.Metrics = append(c.store.Metrics, StoredMetric{
			Name:  name,
			Value: value,
			Tags:  tags,
			Type:  MetricCount,
		})
	}
}

// Histogram records a histogram metric.
func (c *Collector) Histogram(name string, value interface{}, tags map[string]string) {
	if c.store != nil {
		attrs := ""
		if b, err := json.Marshal(tags); err == nil {
			attrs = string(b)
		}
		c.store.Metrics = append(c.store.Metrics, StoredMetric{
			Name:       name,
			Value:      value,
			Tags:       tags,
			Type:       MetricHistogram,
			Attributes: attrs,
		})
	}
}

// LogEvent is a no-op event logger (method on collector).
func (c *Collector) LogEvent(_ string, _ string, _ map[string]interface{}) {}

// TrackLog records a structured log event.
func (c *Collector) TrackLog(event LogEvent) {
	if c.store != nil {
		attrs := "{}"
		if b, err := json.Marshal(event.Attributes); err == nil {
			attrs = string(b)
		}
		c.store.Logs = append(c.store.Logs, StoredLog{
			Event:      event,
			Message:    event.Message,
			Severity:   event.Severity,
			Module:     event.Module,
			SessionID:  event.SessionID,
			Attributes: attrs,
		})
	}
}

// Load is a no-op loader.
func (c *Collector) Load(_ string) {}

// LoadEnvFile loads environment variables from a .env file.
func LoadEnvFile(path string) {
	data, err := os.ReadFile(path)
	if err != nil {
		return
	}
	for _, line := range strings.Split(string(data), "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		parts := strings.SplitN(line, "=", 2)
		if len(parts) != 2 {
			continue
		}
		key := strings.TrimSpace(parts[0])
		val := strings.TrimSpace(parts[1])
		if os.Getenv(key) == "" {
			os.Setenv(key, val)
		}
	}
}

// RegisterRoutes registers no telemetry routes.
func RegisterRoutes(_ *http.ServeMux, _ interface{}) {}

// Setup initializes the no-op collector.
func Setup(_ Config) (*Collector, error) { return &Collector{}, nil }

// GetOrCreateInstallID returns or creates a persistent install ID.
func GetOrCreateInstallID(dir string) (string, error) {
	idPath := filepath.Join(dir, "install-id")
	data, err := os.ReadFile(idPath)
	if err == nil && len(data) > 0 {
		return string(data), nil
	}
	id := uuid.New().String()
	_ = os.MkdirAll(dir, 0o755)
	_ = os.WriteFile(idPath, []byte(id), 0o600)
	return id, nil
}

// Additional event names used in the engine.
const (
	EventErrorOccurred   = "error.occurred"
	EventModelUsed       = "model.used"
	EventMessageReceived = "message.received"
	EventSessionCompleted = "session.completed"
	EventRateLimitHit    = "rate_limit.hit"
)

// More event names.
const (
	EventSessionError       = "session.error"
	EventSessionCancelled   = "session.cancelled"
	EventToolExecuted       = "tool.executed"
	EventSubAgentStarted    = "subagent.started"
	EventSubAgentCompleted  = "subagent.completed"
)

// Start starts background goroutines (no-op in Shadow).
func (c *Collector) Start(_ interface{}) {}

// Stop stops background goroutines (no-op in Shadow).
func (c *Collector) Stop() {}

// StoredLog is a captured telemetry log entry (for testing).
type StoredLog struct {
	Event      LogEvent
	UnixNano   int64
	Message    string
	Severity   string
	Module     string
	SessionID  string
	Attributes string
}

// StoredMetric is a captured telemetry metric (for testing).
type StoredMetric struct {
	Name       string
	Value      interface{}
	Tags       map[string]string
	Attributes string
	Type       MetricType
}

// MemoryStore is an in-memory telemetry store for testing.
type MemoryStore struct {
	Logs    []StoredLog
	Metrics []StoredMetric
}

// NewMemoryStore creates a new in-memory telemetry store.
func NewMemoryStore() *MemoryStore { return &MemoryStore{} }

// NewStore is an alias for NewMemoryStore (compatibility).
func NewStore(_ string, _ int) (*Store, error) { return NewMemoryStore(), nil }

// UnsentLogs returns all stored log entries.
func (s *MemoryStore) UnsentLogs(_ ...int) ([]StoredLog, error) { return s.Logs, nil }

// UnsentMetrics returns all stored metric entries.
func (s *MemoryStore) UnsentMetrics(_ ...int) ([]StoredMetric, error) { return s.Metrics, nil }
// UnsentLogs returns all stored log entries.
func (s *MemoryStore) UnsentLogs2(_ ...int) ([]StoredLog, error) { return s.Logs, nil }

// NewClient creates a no-op telemetry client.
func NewClient(_ Config) *Collector { return &Collector{} }

// BuildResource creates a no-op resource.
func BuildResource(_ Config, _ string) interface{} { return nil }

// NewCollector creates a no-op collector with the given store.
// NewCollector creates a collector, optionally backed by a MemoryStore.
func NewCollector(args ...interface{}) *Collector {
	for _, a := range args {
		if s, ok := a.(*MemoryStore); ok && s != nil {
			return &Collector{store: s}
		}
	}
	return &Collector{}
}

// Drain flushes pending telemetry (no-op in Shadow).
func (c *Collector) Drain() {}

// ResetResourceCache is a no-op.
func ResetResourceCache() {}

// Close is a no-op for the MemoryStore.
func (s *MemoryStore) Close() error { return nil }

// MetricType identifies the type of a metric.
type MetricType int

const (
	MetricCount     MetricType = 1
	MetricHistogram MetricType = 2
)



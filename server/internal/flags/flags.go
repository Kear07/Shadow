// Package flags provides a no-op feature flags implementation for Shadow.
// Feature flags stub — all flags default to enabled in Shadow.
package flags

import "net/http"

// FlagName identifies a feature flag.
type FlagName string

// All flags are enabled by default.
const (
	FlagIsEnableBackup           FlagName = "shadow_is_enable_backup"
	FlagIsEnableCompactionV2     FlagName = "shadow_is_enable_compaction_v2"
	FlagIsEnableCopilotSDK       FlagName = "shadow_is_enable_copilot_sdk"
	FlagIsEnableDelegateAgent    FlagName = "shadow_is_enable_delegate_agent"
	FlagIsEnableExtendedContext  FlagName = "shadow_is_enable_extended_context"
	FlagIsEnableForkSession      FlagName = "shadow_is_enable_fork_session"
	FlagIsEnableHeartbeat        FlagName = "shadow_is_enable_heartbeat"
	FlagIsEnableInvokeAgent      FlagName = "shadow_is_enable_invoke_agent"
	FlagIsEnablePerSessionConfig FlagName = "shadow_is_enable_per_session_config"
	FlagIsEnableSecurityAudit    FlagName = "shadow_is_enable_security_audit"
	FlagIsEnableSkillLazyLoading FlagName = "shadow_is_enable_skill_lazy_loading"
	FlagIsEnableCronjobs         FlagName = "shadow_is_enable_cronjobs"
	FlagBashSafetyConfig         FlagName = "shadow_bash_safety_config"
)

// DefaultQAURL and DefaultProdURL are stubs (not used in Shadow).
const (
	DefaultQAURL  = ""
	DefaultProdURL = ""
)

// FlagReader is the interface for checking feature flags.
type FlagReader interface {
	IsEnabled(flag FlagName) bool
	StringValue(flag FlagName) string
}

// Store is an alias for FlagReader used in some APIs.
type Store = FlagReader

// Config holds flags manager configuration.
type Config struct {
	DevMode     bool
	QAURL       string
	ProdURL     string
	Environment string
}

// DefaultConfig returns the default flags config.
func DefaultConfig() Config { return Config{DevMode: true} }

// ConcurrencyConfig holds SQLite and semaphore tuning values.
type ConcurrencyConfig struct {
	SQLiteMaxOpenConns  int
	SQLiteBusyTimeoutMs int
	ProviderSemTotal    int
	ProviderSemReserved int
}

// ReadBootConcurrencyConfig returns default concurrency settings.
// In Shadow, this is not tuned via flags — returns safe defaults.
func ReadBootConcurrencyConfig(_ string) ConcurrencyConfig {
	return ConcurrencyConfig{
		SQLiteMaxOpenConns:  5,
		SQLiteBusyTimeoutMs: 5000,
		ProviderSemTotal:    10,
		ProviderSemReserved: 2,
	}
}

// Manager is the flags manager — always-enabled implementation.
type Manager struct{}

// NewManager creates a no-op flags manager (all flags enabled).
func NewManager(_ Config, _ string, _ interface{}, _ interface{}) *Manager {
	return &Manager{}
}

// IsEnabled always returns true (all features enabled for personal use).
func (m *Manager) IsEnabled(_ FlagName) bool { return true }

// GetString returns empty string for all flags.
func (m *Manager) GetString(_ FlagName) string { return "" }

// StringValue returns empty string for all flags.
func (m *Manager) StringValue(_ FlagName) string { return "" }

// RegisterRoutes registers no SSE routes (stub).
func RegisterRoutes(_ *http.ServeMux, _ ...interface{}) {}

// Start starts the flags manager background goroutines (no-op).
func (m *Manager) Start(_ interface{}) {}

// Stop stops the flags manager (no-op).
func (m *Manager) Stop() {}

// FlagsSnapshot is a read-only snapshot of all flags (for testing).
type FlagsSnapshot map[FlagName]FlagValue

// FlagValue holds the current value of a flag.
type FlagValue struct {
	Enabled bool
	Raw     string
}

// GetAll returns a snapshot of all flag values (testing/debug use).
func (m *Manager) GetAll() FlagsSnapshot { return FlagsSnapshot{} }

// GetFlag returns the value of a specific flag.
func (m *Manager) GetFlag(_ FlagName) (FlagValue, bool) { return FlagValue{Enabled: true}, true }

// BannedPlugins returns the list of banned plugin IDs (empty in Shadow).
func (m *Manager) BannedPlugins() []string { return nil }

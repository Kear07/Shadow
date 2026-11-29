// Package authchain is a stub — SSO auth chain removed for personal use.
package authchain

// Config holds authchain configuration (disabled in Shadow).
type Config struct {
	Dir string
}

// DefaultConfig returns a disabled authchain config.
func DefaultConfig() Config { return Config{} }

// Enabled reports whether authchain is configured.
func (c Config) Enabled() bool { return false }

// Manager is a no-op auth chain manager stub.
type Manager struct{}

// RunAfterSSO is a no-op stub.
func (m *Manager) RunAfterSSO(_ interface{}, _ interface{}) {}

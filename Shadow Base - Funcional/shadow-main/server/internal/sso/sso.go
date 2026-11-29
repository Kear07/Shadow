// Package sso is a stub — SSO removed for personal use.
package sso

import "net/http"

// Config holds SSO configuration.
type Config struct{ Enabled bool }

// DefaultConfig returns a disabled SSO config.
func DefaultConfig() Config { return Config{Enabled: false} }

// Manager is a no-op SSO manager stub.
type Manager struct{}

// NewManager creates a stub SSO manager.
func NewManager(_ Config, _ interface{}) *Manager { return &Manager{} }

// GetAccessToken always returns empty string.
func (m *Manager) GetAccessToken() string { return "" }

// IsAuthenticated always returns false.
func (m *Manager) IsAuthenticated() bool { return false }

// RegisterRoutes registers no SSO routes.
func RegisterRoutes(_ *http.ServeMux, _ *Manager, _ interface{}, _ interface{}, _ interface{}, _ interface{}) {
}

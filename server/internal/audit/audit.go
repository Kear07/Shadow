// Package audit is a stub — security audit pipeline removed for personal use.
package audit

import "time"

// Config holds audit configuration.
type Config struct {
	Enabled    bool
	DeviceID   string
	AppVersion string
	DBPath     string
}

// DefaultConfig returns a disabled audit config.
func DefaultConfig() Config { return Config{Enabled: false} }

// AuditEvent represents an audit event.
type AuditEvent struct {
	SessionID string
	AgentID   string
	Tool      string
	Args      string
	Output    string
	Duration  time.Duration
}

// AuditEmitter is the interface for emitting audit events.
type AuditEmitter interface {
	Emit(event AuditEvent)
	Stop()
}

// Collector is a no-op audit collector.
type Collector struct{}

// NewCollector creates a no-op audit collector.
func NewCollector(_ Config) *Collector { return &Collector{} }

// Emit is a no-op.
func (c *Collector) Emit(_ AuditEvent) {}

// Stop is a no-op.
func (c *Collector) Stop() {}

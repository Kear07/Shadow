package engine

import (
	"github.com/kear07/ghost-server/internal/audit"
	"github.com/kear07/ghost-server/internal/tool"
	"time"
)

// SetAuditCollector configures the security audit pipeline (no-op in Shadow).
func (e *Engine) SetAuditCollector(ac audit.AuditEmitter) {
	e.audit = ac
}

// emitAuditEvents emits audit events with redacted tool call arguments.
// Even when the audit collector is nil, we still redact tool call arguments
// in the persisted session data to prevent secret leakage in SQLite.
func (e *Engine) emitAuditEvents(_ interface{}, calls []tool.ToolCall, _ []*tool.ToolResult, _, _, _, _, _, _ string, _ time.Time) {
	// Redact tool call arguments for any downstream consumers.
	// The redactArgs function sanitizes credentials while preserving
	// command structure for debugging.
	for i := range calls {
		calls[i].Params = []byte(redactArgs(calls[i].Name, string(calls[i].Params)))
	}
}

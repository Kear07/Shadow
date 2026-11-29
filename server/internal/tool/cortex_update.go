package tool

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
)

// CortexUpdater defines the interface for updating the project cortex.
type CortexUpdater interface {
	ApplyUpdate(decisions, patterns, notes []string, removePending []string) error
}

// ---------------------------------------------------------------------------
// cortex_update
// ---------------------------------------------------------------------------

type cortexUpdateParams struct {
	Decisions     []string `json:"decisions"`
	Patterns      []string `json:"patterns"`
	Notes         []string `json:"notes"`
	RemovePending []string `json:"removePending"`
}

// CortexUpdateTool allows the agent to persist project-specific learnings
// (decisions, patterns, notes) into the project cortex.
type CortexUpdateTool struct {
	updater CortexUpdater
}

func NewCortexUpdateTool(updater CortexUpdater) *CortexUpdateTool {
	return &CortexUpdateTool{updater: updater}
}

func (t *CortexUpdateTool) Name() string { return "cortex_update" }

func (t *CortexUpdateTool) Description() string {
	return `Update the project cortex with learned decisions, patterns, or notes.
The cortex persists per-project knowledge across sessions — use it to record:

- "decisions": Architectural or technical decisions made for this project (e.g. "Use CSS modules, never global styles")
- "patterns": Code conventions or rules to follow (e.g. "Always verify CSS scope before declaring UI fix done")
- "notes": Freeform observations about the project

Also supports "removePending" to clear resolved pending items.

The cortex is automatically injected into future sessions for this project.`
}

func (t *CortexUpdateTool) Parameters() json.RawMessage {
	return json.RawMessage(`{
  "type": "object",
  "properties": {
    "decisions": {
      "type": "array",
      "items": {"type": "string"},
      "description": "Architectural/technical decisions to record (append-only, deduped)"
    },
    "patterns": {
      "type": "array",
      "items": {"type": "string"},
      "description": "Code conventions or rules to follow (append-only, deduped)"
    },
    "notes": {
      "type": "array",
      "items": {"type": "string"},
      "description": "Freeform observations about the project (append-only, deduped)"
    },
    "removePending": {
      "type": "array",
      "items": {"type": "string"},
      "description": "Pending items to remove (resolved)"
    }
  }
}`)
}

func (t *CortexUpdateTool) Execute(_ context.Context, params json.RawMessage) (*Result, error) {
	var p cortexUpdateParams
	if err := json.Unmarshal(params, &p); err != nil {
		return &Result{Error: fmt.Sprintf("invalid parameters: %v", err)}, nil
	}

	if len(p.Decisions) == 0 && len(p.Patterns) == 0 && len(p.Notes) == 0 && len(p.RemovePending) == 0 {
		return &Result{Error: "at least one field (decisions, patterns, notes, removePending) must be provided"}, nil
	}

	if err := t.updater.ApplyUpdate(p.Decisions, p.Patterns, p.Notes, p.RemovePending); err != nil {
		return &Result{Error: fmt.Sprintf("cortex update failed: %v", err)}, nil
	}

	var parts []string
	if len(p.Decisions) > 0 {
		parts = append(parts, fmt.Sprintf("%d decision(s)", len(p.Decisions)))
	}
	if len(p.Patterns) > 0 {
		parts = append(parts, fmt.Sprintf("%d pattern(s)", len(p.Patterns)))
	}
	if len(p.Notes) > 0 {
		parts = append(parts, fmt.Sprintf("%d note(s)", len(p.Notes)))
	}
	if len(p.RemovePending) > 0 {
		parts = append(parts, fmt.Sprintf("%d pending item(s) removed", len(p.RemovePending)))
	}

	return &Result{
		Output: fmt.Sprintf("Cortex updated: %s.", strings.Join(parts, ", ")),
	}, nil
}

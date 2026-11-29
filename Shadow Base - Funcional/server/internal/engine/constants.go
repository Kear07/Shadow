package engine

import "strings"

// Role constants used across the engine package.
const (
	roleSystem    = "system"
	roleAssistant = "assistant"
	roleCompaction = "compaction"
	roleUnknown   = "unknown"
	statusError     = "error"
	statusCompleted = "completed"
	fieldLength    = "length"
	fieldToolCalls = "tool_calls"
	fieldRefusal   = "refusal"
	refusalDefaultMsg = "O modelo se recusou a concluir esta solicitação devido à política de segurança."
)

// Tool source type constants for audit classification.
const (
	toolSourceSkill       = "skill"
	toolSourceMCPRemote   = "mcp_remote"
	toolSourcePlugin      = "plugin"
	toolSourceHeaderStatic = "header_static"
	toolSourceOAuth       = "oauth"
	toolSourceNative      = "native"
)

// buildRefusalMessage constructs a user-facing refusal message from optional
// category and explanation.
func buildRefusalMessage(category, explanation string) string {
	msg := refusalDefaultMsg
	if category == "" && explanation == "" {
		return msg
	}
	details := make([]string, 0, 2)
	if category != "" {
		details = append(details, "categoria: "+category)
	}
	if explanation != "" {
		details = append(details, explanation)
	}
	return msg + " (" + strings.Join(details, " \u2014 ") + ")"
}

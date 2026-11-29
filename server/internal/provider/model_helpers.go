package provider

import (
	"strings"

	"github.com/kear07/ghost-server/internal/flags"
)

// ExtendedContextFlagReader is the interface used by model helpers to check
// whether extended context is enabled. Satisfied by flags.Manager.
// When nil, extended context is assumed enabled (dev/test mode).
type ExtendedContextFlagReader interface {
	IsEnabled(name flags.FlagName) bool
}

// isExtendedOutputModel returns true for models that support 128K output tokens
// and extended context windows (up to 1M tokens). Currently this applies to
// all Claude 4.6 models (Opus and Sonnet).
func isExtendedOutputModel(modelID string) bool {
	return strings.Contains(modelID, "opus-4.6") ||
		strings.Contains(modelID, "opus-4-6") ||
		strings.Contains(modelID, "sonnet-4.6") ||
		strings.Contains(modelID, "sonnet-4-6")
}

// isExtendedContextEnabled checks both the model capability AND the feature flag.
// Returns true when:
//  1. The model supports extended context (isExtendedOutputModel), AND
//  2. The feature flag is enabled (or no flag reader is configured — dev/test).
func isExtendedContextEnabled(modelID string, fr ExtendedContextFlagReader) bool {
	if !isExtendedOutputModel(modelID) {
		return false
	}
	if fr == nil {
		return true // nil-safe: assume enabled in dev/test
	}
	return fr.IsEnabled(flags.FlagIsEnableExtendedContext)
}

// applyExtendedContextOverrides mutates the ModelLimit to reflect 1M context
// and 128K output for eligible models. Also adjusts Prompt so that
// GetContextLimit (which prefers Prompt over Context) doesn't bottleneck
// the effective window at a stale API value.
func applyExtendedContextOverrides(limit *ModelLimit) {
	if limit == nil {
		return
	}
	limit.Context = 1_000_000
	limit.Output = 128_000
	// Prompt = Context - Output, so GetContextLimit returns a usable value.
	// Without this, the stale Prompt from the API (e.g. 168K) would cap
	// the effective context window.
	limit.Prompt = limit.Context - limit.Output // 872_000
}

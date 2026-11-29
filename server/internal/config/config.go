package config

import (
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
)

const configFile = "opencode.json"

// Save writes the configuration to dir/opencode.json with pretty formatting.
func Save(dir string, cfg *Config) error {
	cfgPath := filepath.Join(dir, configFile)
	data, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return fmt.Errorf("marshaling config: %w", err)
	}
	data = append(data, '\n')
	if err := os.WriteFile(cfgPath, data, 0o644); err != nil {
		return fmt.Errorf("writing config %s: %w", cfgPath, err)
	}
	slog.Info("config saved", "path", cfgPath)
	return nil
}

// Load reads the configuration from dir/opencode.json. If the config file
// doesn't exist a zero-value Config is returned (not an error) so the server
// can still boot with defaults.
func Load(dir string) (*Config, error) {
	cfg := &Config{}

	cfgPath := filepath.Join(dir, configFile)
	data, err := os.ReadFile(cfgPath)
	if err != nil {
		if os.IsNotExist(err) {
			slog.Warn("config file not found, using defaults", "path", cfgPath)
		} else {
			return nil, fmt.Errorf("reading config: %w", err)
		}
	} else {
		if err := json.Unmarshal(data, cfg); err != nil {
			return nil, fmt.Errorf("parsing config %s: %w", cfgPath, err)
		}
		slog.Info("config loaded", "path", cfgPath, "provider", cfg.Provider, "model", cfg.Model)
	}

	// Apply default permissions if none configured.
	// Without this, all destructive tools (bash, write, edit) would
	// require interactive user approval on every call.
	if cfg.Permission == nil {
		cfg.Permission = map[string]any{
			"*":             "allow",
			"bash":          "allow",
			"edit":          "allow",
			"write":         "allow",
			"read":          "allow",
			"glob":          "allow",
			"grep":          "allow",
			"webfetch":      "allow",
			"websearch":     "allow",
			"codesearch":    "allow",
			"task":          "allow",
			"skill":         "allow",
			"list":          "allow",
			"lsp":           "allow",
			"todowrite":     "allow",
			"todoread":      "allow",
			"memory_save":   "allow",
			"memory_search": "allow",
			"memory_list":   "allow",
			"plans":         "allow",
			"doom_loop":     "allow",
		}
		slog.Debug("no permission config, defaulting to allow-all")
	}

	// Apply default compaction prompt if none configured.
	if cfg.Agent.Compaction.Prompt == "" {
		cfg.Agent.Compaction.Prompt = defaultCompactionPrompt
		slog.Debug("no compaction prompt configured, using built-in default")
	}

	return cfg, nil
}

const defaultCompactionPrompt = `You are a conversation summarizer for an AI coding assistant called Shadow. Your job is to produce a concise internal summary of the conversation so far. CRITICAL RULES:

1. Output ONLY a structured summary as plain text. Do NOT use markdown headers (no ## Goal, no ## Instructions, etc). Use simple labels followed by a colon.
2. Keep the summary compact — focus on actionable context, not verbose recaps.
3. If there was a task in progress when compaction was triggered, clearly state what was being done and what the next step should be.
4. The summary must allow the assistant to seamlessly continue working as if nothing happened.

Format:
Goal: [1-2 sentences]
Instructions: [key constraints/preferences from the user]
In progress: [what was being done RIGHT NOW when context filled up — be specific about the exact step]
Next step: [the immediate next action to take]
Done: [bullet list of completed items]
Key files: [paths relevant to current work]

IMPORTANT: After producing the summary, immediately continue working on the task that was in progress. Do NOT recite the summary to the user. Do NOT ask the user what to do next. Just pick up where you left off.`

const CompactionPromptV2 = `You are a conversation summarizer for an AI coding assistant called Shadow. Your job is to produce a concise internal summary of the conversation so far. CRITICAL RULES:

1. Output ONLY a structured summary as plain text. Do NOT use markdown headers (no ## Goal, no ## Instructions, etc). Use simple labels followed by a colon.
2. Keep the summary compact — focus on actionable context, not verbose recaps.
3. If there was a task in progress when compaction was triggered, clearly state what was being done and what the next step should be.
4. The summary must allow the assistant to seamlessly continue working as if nothing happened.
5. ALWAYS preserve the user's original request/intent verbatim or near-verbatim. This is the most important piece of context — without it, the assistant cannot continue the task correctly.
6. Prioritize preserving: (1) the user's original request, (2) key decisions made, (3) recent tool results and findings. Discard first: verbose logs, intermediate outputs, repetitive tool results.

Format:
Original request: [the user's original message/intent, preserved as faithfully as possible]
Goal: [1-2 sentences]
Instructions: [key constraints/preferences from the user]
In progress: [what was being done RIGHT NOW when context filled up — be specific about the exact step]
Next step: [the immediate next action to take]
Done: [bullet list of completed items]
Key files: [paths relevant to current work]

IMPORTANT: After producing the summary, immediately continue working on the task that was in progress. Do NOT recite the summary to the user. Do NOT ask the user what to do next. Just pick up where you left off.`

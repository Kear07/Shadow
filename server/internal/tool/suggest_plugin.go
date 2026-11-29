package tool

import (
	"context"
	"encoding/json"
	"fmt"
)

// PluginRegistry is the narrow interface used by SuggestPluginTool to look up
// plugin metadata.  Satisfied by *plugin.RegistryCache.
type PluginRegistry interface {
	GetByID(id string) *PluginInfo
	InstalledPluginIDs() map[string]bool
}

// PluginInfo holds the minimal metadata needed to suggest a plugin.
// This is a local copy to avoid importing the plugin package directly
// (the registry cache returns its own struct and we adapt in main.go).
type PluginInfo struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Version     string `json:"version"`
	Description string `json:"description"`
	Author      string `json:"author,omitempty"`
	DownloadURL string `json:"downloadUrl"`
}

// suggestPluginParams is the JSON the LLM sends when calling this tool.
type suggestPluginParams struct {
	PluginID string `json:"pluginId"`
	Reason   string `json:"reason"`
}

// suggestPluginOutput is the JSON returned to the LLM (and rendered by the frontend).
type suggestPluginOutput struct {
	PluginID    string `json:"pluginId"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Version     string `json:"version"`
	Author      string `json:"author,omitempty"`
	DownloadURL string `json:"downloadUrl"`
	Reason      string `json:"reason"`
}

// SuggestPluginTool lets the LLM suggest a plugin the user doesn't have installed.
type SuggestPluginTool struct {
	registry PluginRegistry
}

// NewSuggestPluginTool creates a new suggest_plugin tool.
func NewSuggestPluginTool(registry PluginRegistry) *SuggestPluginTool {
	return &SuggestPluginTool{registry: registry}
}

func (t *SuggestPluginTool) Name() string { return "suggest_plugin" }

func (t *SuggestPluginTool) Description() string {
	return `Suggest installing a plugin that is available but not yet installed.
PROACTIVELY use this tool whenever the user mentions topics related to a plugin's keywords or capabilities — do NOT wait for them to explicitly ask for a plugin.
The suggestion will appear as an interactive card in the chat with a 1-click install button.
Only suggest plugins that are listed in the <available-plugins> section of the system prompt.`
}

func (t *SuggestPluginTool) Parameters() json.RawMessage {
	return json.RawMessage(`{
  "type": "object",
  "properties": {
    "pluginId": {
      "type": "string",
      "description": "The ID of the plugin to suggest (must match an ID from <available-plugins>)"
    },
    "reason": {
      "type": "string",
      "description": "A short explanation in the user's language of why this plugin is useful for what they asked"
    }
  },
  "required": ["pluginId", "reason"],
  "additionalProperties": false
}`)
}

func (t *SuggestPluginTool) Execute(ctx context.Context, params json.RawMessage) (*Result, error) {
	var p suggestPluginParams
	if err := json.Unmarshal(params, &p); err != nil {
		return nil, fmt.Errorf("invalid parameters: %w", err)
	}
	if p.PluginID == "" {
		return &Result{Error: "pluginId is required"}, nil
	}
	if p.Reason == "" {
		return &Result{Error: "reason is required"}, nil
	}

	// Check if already installed
	if installed := t.registry.InstalledPluginIDs(); installed[p.PluginID] {
		return &Result{Output: fmt.Sprintf("Plugin %q is already installed. No need to suggest it.", p.PluginID)}, nil
	}

	// Look up in registry
	info := t.registry.GetByID(p.PluginID)
	if info == nil {
		return &Result{Error: fmt.Sprintf("Plugin %q not found in the registry. Only suggest plugins listed in <available-plugins>.", p.PluginID)}, nil
	}

	// Validate the plugin is actually installable
	if info.DownloadURL == "" {
		return &Result{Error: fmt.Sprintf("Plugin %q exists in the registry but has no download URL and cannot be installed.", p.PluginID)}, nil
	}

	// Build output JSON for the frontend widget
	out := suggestPluginOutput{
		PluginID:    info.ID,
		Name:        info.Name,
		Description: info.Description,
		Version:     info.Version,
		Author:      info.Author,
		DownloadURL: info.DownloadURL,
		Reason:      p.Reason,
	}

	data, err := json.Marshal(out)
	if err != nil {
		return nil, fmt.Errorf("marshal output: %w", err)
	}

	return &Result{Output: string(data)}, nil
}

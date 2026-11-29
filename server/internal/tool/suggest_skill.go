package tool

import (
	"context"
	"encoding/json"
	"fmt"
)

// SkillRegistry is the narrow interface used by SuggestSkillTool to look up
// skill metadata. Satisfied by an adapter over *skills.RegistryCache.
type SkillRegistry interface {
	GetByID(id string) *SkillInfo
	InstalledSkillSlugs() map[string]bool
}

// SkillInfo holds the minimal metadata needed to suggest a skill.
type SkillInfo struct {
	ID          string `json:"id"` // same as slug
	Name        string `json:"name"`
	Version     string `json:"version"`
	Description string `json:"description"`
	Author      string `json:"author,omitempty"`
	Category    string `json:"category,omitempty"`
	DownloadURL string `json:"downloadUrl"`
}

// suggestSkillParams is the JSON the LLM sends when calling this tool.
type suggestSkillParams struct {
	SkillID string `json:"skillId"`
	Reason  string `json:"reason"`
}

// suggestSkillOutput is the JSON returned to the LLM (and rendered by the frontend).
type suggestSkillOutput struct {
	SkillID     string `json:"skillId"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Version     string `json:"version"`
	Author      string `json:"author,omitempty"`
	Category    string `json:"category,omitempty"`
	DownloadURL string `json:"downloadUrl"`
	Reason      string `json:"reason"`
}

// SuggestSkillTool lets the LLM suggest a skill the user doesn't have installed.
type SuggestSkillTool struct {
	registry SkillRegistry
}

// NewSuggestSkillTool creates a new suggest_skill tool.
func NewSuggestSkillTool(registry SkillRegistry) *SuggestSkillTool {
	return &SuggestSkillTool{registry: registry}
}

func (t *SuggestSkillTool) Name() string { return "suggest_skill" }

func (t *SuggestSkillTool) Description() string {
	return `Suggest installing a skill that is available but not yet installed.
PROACTIVELY use this tool whenever the user mentions topics related to a skill's keywords or capabilities — do NOT wait for them to explicitly ask for a skill.
The suggestion will appear as an interactive card in the chat with a 1-click install button.
Only suggest skills that are listed in the <available-skills> section of the system prompt.`
}

func (t *SuggestSkillTool) Parameters() json.RawMessage {
	return json.RawMessage(`{
  "type": "object",
  "properties": {
    "skillId": {
      "type": "string",
      "description": "The ID of the skill to suggest (must match an ID from <available-skills>)"
    },
    "reason": {
      "type": "string",
      "description": "A short explanation in the user's language of why this skill is useful for what they asked"
    }
  },
  "required": ["skillId", "reason"],
  "additionalProperties": false
}`)
}

func (t *SuggestSkillTool) Execute(ctx context.Context, params json.RawMessage) (*Result, error) {
	var p suggestSkillParams
	if err := json.Unmarshal(params, &p); err != nil {
		return nil, fmt.Errorf("invalid parameters: %w", err)
	}
	if p.SkillID == "" {
		return &Result{Error: "skillId is required"}, nil
	}
	if p.Reason == "" {
		return &Result{Error: "reason is required"}, nil
	}

	// Check if already installed
	if installed := t.registry.InstalledSkillSlugs(); installed[p.SkillID] {
		return &Result{Output: fmt.Sprintf("Skill %q is already installed. No need to suggest it.", p.SkillID)}, nil
	}

	// Look up in registry
	info := t.registry.GetByID(p.SkillID)
	if info == nil {
		return &Result{Error: fmt.Sprintf("Skill %q not found in the registry. Only suggest skills listed in <available-skills>.", p.SkillID)}, nil
	}

	// Validate the skill is actually installable
	if info.DownloadURL == "" {
		return &Result{Error: fmt.Sprintf("Skill %q exists in the registry but has no download URL and cannot be installed.", p.SkillID)}, nil
	}

	// Build output JSON for the frontend widget
	out := suggestSkillOutput{
		SkillID:     info.ID,
		Name:        info.Name,
		Description: info.Description,
		Version:     info.Version,
		Author:      info.Author,
		Category:    info.Category,
		DownloadURL: info.DownloadURL,
		Reason:      p.Reason,
	}

	data, err := json.Marshal(out)
	if err != nil {
		return nil, fmt.Errorf("marshal output: %w", err)
	}

	return &Result{Output: string(data)}, nil
}

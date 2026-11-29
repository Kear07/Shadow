package tool

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"strings"
)

// SkillContentProvider gives the load_skill tool access to skill content
// without importing the skills package (which imports tool).
type SkillContentProvider interface {
	// FindSkillContent looks up a skill by slug or name (case-insensitive).
	// Returns the skill's slug, name, and full SKILL.md content.
	// If not found, returns found=false.
	FindSkillContent(query string) (slug, name, content string, found bool)
}

// LoadSkillTool loads full instructions of a skill on demand.
type LoadSkillTool struct {
	provider SkillContentProvider
}

// NewLoadSkillTool creates a new load_skill tool.
func NewLoadSkillTool(provider SkillContentProvider) *LoadSkillTool {
	return &LoadSkillTool{provider: provider}
}

func (t *LoadSkillTool) Name() string { return "load_skill" }

func (t *LoadSkillTool) Description() string {
	return `Load the full instructions of an installed skill by name or slug. ` +
		`Call this when you need a skill's complete instructions to follow. ` +
		`Use when you see @skill:{name} in a user message or when the skills catalog ` +
		`suggests a skill is relevant to the task.`
}

func (t *LoadSkillTool) Parameters() json.RawMessage {
	return json.RawMessage(`{
  "type": "object",
  "properties": {
    "skill_name": {
      "type": "string",
      "description": "The slug or name of the skill to load (case-insensitive)"
    }
  },
  "required": ["skill_name"],
  "additionalProperties": false
}`)
}

func (t *LoadSkillTool) Execute(ctx context.Context, params json.RawMessage) (*Result, error) {
	var p struct {
		SkillName string `json:"skill_name"`
	}
	if err := json.Unmarshal(params, &p); err != nil {
		return &Result{Error: "invalid parameters: " + err.Error()}, nil //nolint:nilerr // tool returns error in Result, not as Go error
	}

	p.SkillName = strings.TrimSpace(p.SkillName)
	if p.SkillName == "" {
		return &Result{Error: "skill_name is required"}, nil
	}

	slug, name, content, found := t.provider.FindSkillContent(p.SkillName)
	if !found {
		return &Result{Error: fmt.Sprintf(
			"Skill %q not found. Check the skills catalog for available skills.", p.SkillName,
		)}, nil
	}

	if content == "" {
		return &Result{Output: fmt.Sprintf(
			"Skill %q (%s) has no content.", name, slug,
		)}, nil
	}

	slog.Info("load_skill: skill loaded",
		"slug", slug,
		"name", name,
		"contentLength", len(content),
		"sessionID", SessionIDFromContext(ctx),
	)

	return &Result{Output: content}, nil
}

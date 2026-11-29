package agents

import (
	"fmt"
	"strings"

	"gopkg.in/yaml.v3"
)

// presetFrontmatter is the YAML structure in the markdown frontmatter.
type presetFrontmatter struct {
	Name         string         `yaml:"name"`
	Role         string         `yaml:"role"`
	Emoji        string         `yaml:"emoji,omitempty"`
	Avatar       string         `yaml:"avatar,omitempty"`
	Tone         string         `yaml:"tone,omitempty"`
	Summary      string         `yaml:"summary"`
	SkillSlugs   []string       `yaml:"skillSlugs,omitempty"`
	MemoryPolicy string         `yaml:"memoryPolicy,omitempty"`
	Sliders      map[string]int `yaml:"sliders,omitempty"`
}

// ParseAgentMarkdown parses an agent preset from markdown with YAML frontmatter.
//
// Expected format:
//
//	---
//	name: "Creative Name"
//	role: "SRE"
//	emoji: "📡"
//	avatar: "06-sre.png"
//	tone: equilibrado
//	summary: >
//	  Description here.
//	skillSlugs:
//	  - code-review
//	memoryPolicy: full
//	sliders:
//	  critical_rigor: 4
//	---
//
//	## Objetivo
//	Markdown body here...
func ParseAgentMarkdown(raw []byte) (*AgentPreset, error) {
	content := string(raw)

	// Must start with frontmatter delimiter
	if !strings.HasPrefix(strings.TrimSpace(content), "---") {
		return nil, fmt.Errorf("missing YAML frontmatter (no opening ---)")
	}

	// Split on --- delimiters
	trimmed := strings.TrimSpace(content)
	// Remove leading ---
	rest := trimmed[3:]

	// Find closing ---
	idx := strings.Index(rest, "\n---")
	if idx < 0 {
		return nil, fmt.Errorf("missing closing --- in frontmatter")
	}

	fmRaw := rest[:idx]
	body := strings.TrimSpace(rest[idx+4:]) // skip "\n---"

	// Parse YAML frontmatter
	var fm presetFrontmatter
	if err := yaml.Unmarshal([]byte(fmRaw), &fm); err != nil {
		return nil, fmt.Errorf("invalid YAML frontmatter: %w", err)
	}

	// Validate required fields
	if fm.Role == "" {
		return nil, fmt.Errorf("missing required field: role")
	}
	if fm.Name == "" {
		return nil, fmt.Errorf("missing required field: name")
	}
	if fm.Summary == "" {
		return nil, fmt.Errorf("missing required field: summary")
	}

	return &AgentPreset{
		Role:         fm.Role,
		Name:         fm.Name,
		Emoji:        fm.Emoji,
		Avatar:       fm.Avatar,
		Tone:         fm.Tone,
		Summary:      strings.TrimSpace(fm.Summary),
		Behavior:     body,
		SkillSlugs:   fm.SkillSlugs,
		MemoryPolicy: fm.MemoryPolicy,
		Sliders:      fm.Sliders,
	}, nil
}

// SerializeAgentMarkdown converts an AgentPreset back to markdown with YAML frontmatter.
func SerializeAgentMarkdown(preset *AgentPreset) (string, error) {
	fm := presetFrontmatter{
		Name:         preset.Name,
		Role:         preset.Role,
		Emoji:        preset.Emoji,
		Avatar:       preset.Avatar,
		Tone:         preset.Tone,
		Summary:      preset.Summary,
		SkillSlugs:   preset.SkillSlugs,
		MemoryPolicy: preset.MemoryPolicy,
		Sliders:      preset.Sliders,
	}

	yamlBytes, err := yaml.Marshal(&fm)
	if err != nil {
		return "", fmt.Errorf("marshal frontmatter: %w", err)
	}

	var sb strings.Builder
	sb.WriteString("---\n")
	sb.Write(yamlBytes)
	sb.WriteString("---\n")
	if preset.Behavior != "" {
		sb.WriteString("\n")
		sb.WriteString(preset.Behavior)
		sb.WriteString("\n")
	}

	return sb.String(), nil
}

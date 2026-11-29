package agents

import (
	"strings"
	"testing"
)

func TestParseAgentMarkdown_Valid(t *testing.T) {
	raw := []byte(`---
name: "SRE Master"
role: "SRE"
emoji: "📡"
avatar: "06-sre.png"
summary: >
  Engenheiro de confiabilidade focado em SLOs e resposta a incidentes.
sliders:
  critical_rigor: 4
  frankness: 4
---

## Objetivo
Site Reliability Engineering completo.

## Especialidades
- SLOs e SLAs
- Incident response
`)

	preset, err := ParseAgentMarkdown(raw)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	if preset.Role != "SRE" {
		t.Errorf("role = %q, want %q", preset.Role, "SRE")
	}
	if preset.Name != "SRE Master" {
		t.Errorf("name = %q, want %q", preset.Name, "SRE Master")
	}
	if preset.Emoji != "📡" {
		t.Errorf("emoji = %q, want %q", preset.Emoji, "📡")
	}
	if preset.Avatar != "06-sre.png" {
		t.Errorf("avatar = %q, want %q", preset.Avatar, "06-sre.png")
	}
	if preset.Summary != "Engenheiro de confiabilidade focado em SLOs e resposta a incidentes." {
		t.Errorf("summary = %q", preset.Summary)
	}
	if len(preset.Sliders) != 2 {
		t.Errorf("sliders count = %d, want 2", len(preset.Sliders))
	}
	if preset.Sliders["critical_rigor"] != 4 {
		t.Errorf("critical_rigor = %d, want 4", preset.Sliders["critical_rigor"])
	}
	if preset.Sliders["frankness"] != 4 {
		t.Errorf("frankness = %d, want 4", preset.Sliders["frankness"])
	}
	if preset.Behavior == "" {
		t.Error("behavior should not be empty")
	}
	if !strings.Contains(preset.Behavior, "## Objetivo") {
		t.Error("behavior should contain ## Objetivo")
	}
}

func TestParseAgentMarkdown_AllFields(t *testing.T) {
	raw := []byte(`---
name: "Code Master"
role: "Backend Dev"
emoji: "⚙️"
avatar: "03-backend.png"
tone: profissional
summary: "Senior backend engineer."
skillSlugs:
  - code-review
  - testing
  - debugging
memoryPolicy: recent
sliders:
  critical_rigor: 4
---

## Objetivo
Build robust APIs.
`)

	preset, err := ParseAgentMarkdown(raw)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	if preset.Emoji != "⚙️" {
		t.Errorf("emoji = %q, want %q", preset.Emoji, "⚙️")
	}
	if preset.Tone != "profissional" {
		t.Errorf("tone = %q, want %q", preset.Tone, "profissional")
	}
	if len(preset.SkillSlugs) != 3 {
		t.Fatalf("skillSlugs count = %d, want 3", len(preset.SkillSlugs))
	}
	if preset.SkillSlugs[0] != "code-review" {
		t.Errorf("skillSlugs[0] = %q, want %q", preset.SkillSlugs[0], "code-review")
	}
	if preset.SkillSlugs[2] != "debugging" {
		t.Errorf("skillSlugs[2] = %q, want %q", preset.SkillSlugs[2], "debugging")
	}
	if preset.MemoryPolicy != "recent" {
		t.Errorf("memoryPolicy = %q, want %q", preset.MemoryPolicy, "recent")
	}
}

func TestParseAgentMarkdown_NoSliders(t *testing.T) {
	raw := []byte(`---
name: "Pixel Perfect"
role: "Designer"
summary: "UI/UX designer"
---

## Objetivo
Design things.
`)

	preset, err := ParseAgentMarkdown(raw)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	if preset.Role != "Designer" {
		t.Errorf("role = %q, want %q", preset.Role, "Designer")
	}
	if len(preset.Sliders) != 0 {
		t.Errorf("sliders should be nil/empty, got %v", preset.Sliders)
	}
}

func TestParseAgentMarkdown_EmptyBody(t *testing.T) {
	raw := []byte(`---
name: "Tester"
role: "Test"
summary: "QA engineer"
---
`)

	preset, err := ParseAgentMarkdown(raw)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	if preset.Behavior != "" {
		t.Errorf("behavior = %q, want empty", preset.Behavior)
	}
}

func TestParseAgentMarkdown_MissingRole(t *testing.T) {
	raw := []byte(`---
name: "Tester"
summary: "QA engineer"
---

Body here.
`)

	_, err := ParseAgentMarkdown(raw)
	if err == nil {
		t.Fatal("expected error for missing role")
	}
	if !strings.Contains(err.Error(), "role") {
		t.Errorf("error = %q, want mention of 'role'", err.Error())
	}
}

func TestParseAgentMarkdown_MissingName(t *testing.T) {
	raw := []byte(`---
role: "Test"
summary: "QA engineer"
---

Body here.
`)

	_, err := ParseAgentMarkdown(raw)
	if err == nil {
		t.Fatal("expected error for missing name")
	}
	if !strings.Contains(err.Error(), "name") {
		t.Errorf("error = %q, want mention of 'name'", err.Error())
	}
}

func TestParseAgentMarkdown_MissingSummary(t *testing.T) {
	raw := []byte(`---
name: "Tester"
role: "Test"
---

Body here.
`)

	_, err := ParseAgentMarkdown(raw)
	if err == nil {
		t.Fatal("expected error for missing summary")
	}
}

func TestParseAgentMarkdown_NoFrontmatter(t *testing.T) {
	raw := []byte(`# Just a markdown file
No frontmatter here.
`)

	_, err := ParseAgentMarkdown(raw)
	if err == nil {
		t.Fatal("expected error for no frontmatter")
	}
}

func TestParseAgentMarkdown_MalformedYAML(t *testing.T) {
	raw := []byte(`---
role: [invalid yaml
name: broken
---

Body.
`)

	_, err := ParseAgentMarkdown(raw)
	if err == nil {
		t.Fatal("expected error for malformed YAML")
	}
}

func TestParseAgentMarkdown_NoClosingDelimiter(t *testing.T) {
	raw := []byte(`---
role: "Test"
name: "Tester"
summary: "QA"
Body without closing delimiter.
`)

	_, err := ParseAgentMarkdown(raw)
	if err == nil {
		t.Fatal("expected error for no closing ---")
	}
}

func TestSerializeAgentMarkdown_RoundTrip(t *testing.T) {
	original := &AgentPreset{
		Role:    "Backend Dev",
		Name:    "Code Master",
		Emoji:   "⚙️",
		Avatar:  "03-backend.png",
		Summary: "Senior backend engineer.",
		Behavior: "## Objetivo\nBuild robust APIs.\n\n## Especialidades\n- Go\n- PostgreSQL",
		Sliders: map[string]int{
			"critical_rigor":    4,
			"tech_vs_strategy": 1,
		},
	}

	md, err := SerializeAgentMarkdown(original)
	if err != nil {
		t.Fatalf("serialize: %v", err)
	}

	parsed, err := ParseAgentMarkdown([]byte(md))
	if err != nil {
		t.Fatalf("parse after serialize: %v", err)
	}

	if parsed.Role != original.Role {
		t.Errorf("role = %q, want %q", parsed.Role, original.Role)
	}
	if parsed.Name != original.Name {
		t.Errorf("name = %q, want %q", parsed.Name, original.Name)
	}
	if parsed.Emoji != original.Emoji {
		t.Errorf("emoji = %q, want %q", parsed.Emoji, original.Emoji)
	}
	if parsed.Avatar != original.Avatar {
		t.Errorf("avatar = %q, want %q", parsed.Avatar, original.Avatar)
	}
	if parsed.Summary != original.Summary {
		t.Errorf("summary = %q, want %q", parsed.Summary, original.Summary)
	}
	if parsed.Sliders["critical_rigor"] != 4 {
		t.Errorf("critical_rigor = %d, want 4", parsed.Sliders["critical_rigor"])
	}
	if parsed.Sliders["tech_vs_strategy"] != 1 {
		t.Errorf("tech_vs_strategy = %d, want 1", parsed.Sliders["tech_vs_strategy"])
	}
	if !strings.Contains(parsed.Behavior, "## Objetivo") {
		t.Error("behavior should contain ## Objetivo after round-trip")
	}
}

func TestSerializeAgentMarkdown_FullRoundTrip(t *testing.T) {
	original := &AgentPreset{
		Role:         "Backend Dev",
		Name:         "Code Master",
		Emoji:        "⚙️",
		Avatar:       "03-backend.png",
		Tone:         "profissional",
		Summary:      "Senior backend engineer.",
		SkillSlugs:   []string{"code-review", "testing"},
		MemoryPolicy: "recent",
		Behavior:     "## Objetivo\nBuild robust APIs.",
		Sliders:      map[string]int{"critical_rigor": 4},
	}

	md, err := SerializeAgentMarkdown(original)
	if err != nil {
		t.Fatalf("serialize: %v", err)
	}

	parsed, err := ParseAgentMarkdown([]byte(md))
	if err != nil {
		t.Fatalf("parse after serialize: %v", err)
	}

	if parsed.Tone != "profissional" {
		t.Errorf("tone = %q, want %q", parsed.Tone, "profissional")
	}
	if len(parsed.SkillSlugs) != 2 {
		t.Fatalf("skillSlugs count = %d, want 2", len(parsed.SkillSlugs))
	}
	if parsed.SkillSlugs[0] != "code-review" {
		t.Errorf("skillSlugs[0] = %q", parsed.SkillSlugs[0])
	}
	if parsed.MemoryPolicy != "recent" {
		t.Errorf("memoryPolicy = %q, want %q", parsed.MemoryPolicy, "recent")
	}
}

func TestSerializeAgentMarkdown_NoSliders(t *testing.T) {
	preset := &AgentPreset{
		Role:    "Test",
		Name:    "Tester",
		Summary: "Testing things.",
	}

	md, err := SerializeAgentMarkdown(preset)
	if err != nil {
		t.Fatalf("serialize: %v", err)
	}

	if strings.Contains(md, "sliders") {
		t.Error("serialized markdown should not contain 'sliders' when empty")
	}
}

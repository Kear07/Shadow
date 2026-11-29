package tool

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
)

// mockSkillProvider is a test double for SkillContentProvider.
type mockSkillProvider struct {
	skills map[string]mockSkillEntry // keyed by lowercase slug
}

type mockSkillEntry struct {
	slug    string
	name    string
	content string
}

func (m *mockSkillProvider) FindSkillContent(query string) (string, string, string, bool) {
	q := strings.ToLower(query)
	// Match by slug
	if e, ok := m.skills[q]; ok {
		return e.slug, e.name, e.content, true
	}
	// Match by name
	for _, e := range m.skills {
		if strings.ToLower(e.name) == q {
			return e.slug, e.name, e.content, true
		}
	}
	return "", "", "", false
}

func newMockProvider(entries ...mockSkillEntry) *mockSkillProvider {
	p := &mockSkillProvider{skills: make(map[string]mockSkillEntry)}
	for _, e := range entries {
		p.skills[strings.ToLower(e.slug)] = e
	}
	return p
}

func executeLoadSkill(t *testing.T, tool *LoadSkillTool, skillName string) *Result {
	t.Helper()
	params, err := json.Marshal(map[string]string{"skill_name": skillName})
	if err != nil {
		t.Fatalf("failed to marshal params: %v", err)
	}
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	return result
}

func TestLoadSkillTool_MatchBySlug(t *testing.T) {
	provider := newMockProvider(mockSkillEntry{"pm-shadow", "PM Nitro", "Full PM instructions."})
	tool := NewLoadSkillTool(provider)

	result := executeLoadSkill(t, tool, "pm-shadow")
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	if result.Output != "Full PM instructions." {
		t.Errorf("output = %q, want full content", result.Output)
	}
}

func TestLoadSkillTool_MatchByName(t *testing.T) {
	provider := newMockProvider(mockSkillEntry{"pm-shadow", "PM Nitro", "Full PM instructions."})
	tool := NewLoadSkillTool(provider)

	result := executeLoadSkill(t, tool, "PM Nitro")
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	if result.Output != "Full PM instructions." {
		t.Errorf("output = %q", result.Output)
	}
}

func TestLoadSkillTool_CaseInsensitive(t *testing.T) {
	provider := newMockProvider(mockSkillEntry{"pm-shadow", "PM Nitro", "Content."})
	tool := NewLoadSkillTool(provider)

	tests := []string{"PM NITRO", "Pm Nitro", "pm nitro"}
	for _, name := range tests {
		t.Run(name, func(t *testing.T) {
			result := executeLoadSkill(t, tool, name)
			if result.Error != "" {
				t.Errorf("unexpected error for %q: %s", name, result.Error)
			}
		})
	}
}

func TestLoadSkillTool_NotFound(t *testing.T) {
	provider := newMockProvider()
	tool := NewLoadSkillTool(provider)

	result := executeLoadSkill(t, tool, "nonexistent")
	if result.Error == "" {
		t.Error("expected error for nonexistent skill")
	}
	if !strings.Contains(result.Error, "not found") {
		t.Errorf("error = %q, want 'not found'", result.Error)
	}
}

func TestLoadSkillTool_EmptyName(t *testing.T) {
	provider := newMockProvider()
	tool := NewLoadSkillTool(provider)

	result := executeLoadSkill(t, tool, "")
	if result.Error == "" {
		t.Error("expected error for empty name")
	}
	if !strings.Contains(result.Error, "required") {
		t.Errorf("error = %q, want 'required'", result.Error)
	}
}

func TestLoadSkillTool_EmptyContent(t *testing.T) {
	provider := newMockProvider(mockSkillEntry{"empty", "Empty Skill", ""})
	tool := NewLoadSkillTool(provider)

	result := executeLoadSkill(t, tool, "empty")
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	if !strings.Contains(result.Output, "has no content") {
		t.Errorf("output = %q, want 'has no content'", result.Output)
	}
}

func TestLoadSkillTool_InvalidParams(t *testing.T) {
	provider := newMockProvider()
	tool := NewLoadSkillTool(provider)

	result, err := tool.Execute(context.Background(), json.RawMessage(`{invalid json`))
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if result.Error == "" {
		t.Error("expected error for invalid JSON")
	}
}

func TestLoadSkillTool_Idempotent(t *testing.T) {
	provider := newMockProvider(mockSkillEntry{"test", "Test", "Test content."})
	tool := NewLoadSkillTool(provider)

	r1 := executeLoadSkill(t, tool, "test")
	r2 := executeLoadSkill(t, tool, "test")

	if r1.Output != r2.Output {
		t.Errorf("idempotent calls should return same result: %q vs %q", r1.Output, r2.Output)
	}
}

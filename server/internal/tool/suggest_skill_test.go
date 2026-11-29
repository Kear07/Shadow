package tool

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
)

// mockSkillRegistry implements SkillRegistry for testing.
type mockSkillRegistry struct {
	skills    map[string]*SkillInfo
	installed map[string]bool
}

func (m *mockSkillRegistry) GetByID(id string) *SkillInfo {
	return m.skills[id]
}

func (m *mockSkillRegistry) InstalledSkillSlugs() map[string]bool {
	return m.installed
}

func newMockSkillRegistry() *mockSkillRegistry {
	return &mockSkillRegistry{
		skills: map[string]*SkillInfo{
			"ui-ux-pro-max": {
				ID:          "ui-ux-pro-max",
				Name:        "UI/UX Pro Max",
				Version:     "1.0.0",
				Description: "Design intelligence for web and mobile",
				Author:      "Shadow",
				Category:    "design",
				DownloadURL: "https://example.com/ui.zip",
			},
			"skill-creator": {
				ID:          "skill-creator",
				Name:        "Skill Creator",
				Version:     "0.5.0",
				Description: "Guide for creating effective skills",
				DownloadURL: "https://example.com/creator.zip",
			},
			"no-url-skill": {
				ID:          "no-url-skill",
				Name:        "No URL",
				Version:     "1.0.0",
				Description: "Skill without download URL",
				DownloadURL: "",
			},
		},
		installed: map[string]bool{},
	}
}

func TestSuggestSkill_Success(t *testing.T) {
	reg := newMockSkillRegistry()
	tool := NewSuggestSkillTool(reg)

	params, _ := json.Marshal(suggestSkillParams{
		SkillID: "ui-ux-pro-max",
		Reason:  "Você pediu pra criar um design system",
	})

	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected tool error: %s", result.Error)
	}

	var out suggestSkillOutput
	if err := json.Unmarshal([]byte(result.Output), &out); err != nil {
		t.Fatalf("failed to unmarshal output: %v", err)
	}
	if out.SkillID != "ui-ux-pro-max" {
		t.Errorf("expected skillId ui-ux-pro-max, got %s", out.SkillID)
	}
	if out.Name != "UI/UX Pro Max" {
		t.Errorf("expected name UI/UX Pro Max, got %s", out.Name)
	}
	if out.Version != "1.0.0" {
		t.Errorf("expected version 1.0.0, got %s", out.Version)
	}
	if out.Category != "design" {
		t.Errorf("expected category design, got %s", out.Category)
	}
	if out.DownloadURL != "https://example.com/ui.zip" {
		t.Errorf("expected downloadUrl, got %s", out.DownloadURL)
	}
	if out.Reason != "Você pediu pra criar um design system" {
		t.Errorf("unexpected reason: %s", out.Reason)
	}
}

func TestSuggestSkill_AlreadyInstalled(t *testing.T) {
	reg := newMockSkillRegistry()
	reg.installed["ui-ux-pro-max"] = true
	tool := NewSuggestSkillTool(reg)

	params, _ := json.Marshal(suggestSkillParams{
		SkillID: "ui-ux-pro-max",
		Reason:  "test",
	})

	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !strings.Contains(result.Output, "already installed") {
		t.Fatalf("expected 'already installed' message, got: %s", result.Output)
	}
}

func TestSuggestSkill_NotFound(t *testing.T) {
	reg := newMockSkillRegistry()
	tool := NewSuggestSkillTool(reg)

	params, _ := json.Marshal(suggestSkillParams{
		SkillID: "nonexistent",
		Reason:  "test",
	})

	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if result.Error == "" {
		t.Fatal("expected error for nonexistent skill")
	}
	if !strings.Contains(result.Error, "not found") {
		t.Fatalf("expected 'not found' in error, got: %s", result.Error)
	}
}

func TestSuggestSkill_NoDownloadURL(t *testing.T) {
	reg := newMockSkillRegistry()
	tool := NewSuggestSkillTool(reg)

	params, _ := json.Marshal(suggestSkillParams{
		SkillID: "no-url-skill",
		Reason:  "test",
	})

	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if result.Error == "" {
		t.Fatal("expected error for skill without download URL")
	}
	if !strings.Contains(result.Error, "no download URL") {
		t.Fatalf("expected 'no download URL' in error, got: %s", result.Error)
	}
}

func TestSuggestSkill_MissingSkillID(t *testing.T) {
	reg := newMockSkillRegistry()
	tool := NewSuggestSkillTool(reg)

	params, _ := json.Marshal(suggestSkillParams{
		SkillID: "",
		Reason:  "test",
	})

	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if result.Error == "" || !strings.Contains(result.Error, "skillId") {
		t.Fatalf("expected skillId required error, got: %+v", result)
	}
}

func TestSuggestSkill_MissingReason(t *testing.T) {
	reg := newMockSkillRegistry()
	tool := NewSuggestSkillTool(reg)

	params, _ := json.Marshal(suggestSkillParams{
		SkillID: "ui-ux-pro-max",
		Reason:  "",
	})

	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if result.Error == "" || !strings.Contains(result.Error, "reason") {
		t.Fatalf("expected reason required error, got: %+v", result)
	}
}

func TestSuggestSkill_InvalidJSON(t *testing.T) {
	reg := newMockSkillRegistry()
	tool := NewSuggestSkillTool(reg)

	_, err := tool.Execute(context.Background(), json.RawMessage(`{invalid`))
	if err == nil {
		t.Fatal("expected error for invalid JSON")
	}
}

func TestSuggestSkill_ToolMetadata(t *testing.T) {
	reg := newMockSkillRegistry()
	tool := NewSuggestSkillTool(reg)

	if tool.Name() != "suggest_skill" {
		t.Errorf("expected name suggest_skill, got %s", tool.Name())
	}
	if tool.Description() == "" {
		t.Error("description should not be empty")
	}

	var schema map[string]any
	if err := json.Unmarshal(tool.Parameters(), &schema); err != nil {
		t.Fatalf("parameters should be valid JSON: %v", err)
	}
	props, ok := schema["properties"].(map[string]any)
	if !ok {
		t.Fatal("parameters should have properties")
	}
	if _, ok := props["skillId"]; !ok {
		t.Error("parameters should have skillId property")
	}
	if _, ok := props["reason"]; !ok {
		t.Error("parameters should have reason property")
	}
}

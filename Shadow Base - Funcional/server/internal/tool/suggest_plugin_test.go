package tool

import (
	"context"
	"encoding/json"
	"strings"
	"testing"
)

// mockPluginRegistry implements PluginRegistry for testing.
type mockPluginRegistry struct {
	plugins   map[string]*PluginInfo
	installed map[string]bool
}

func (m *mockPluginRegistry) GetByID(id string) *PluginInfo {
	return m.plugins[id]
}

func (m *mockPluginRegistry) InstalledPluginIDs() map[string]bool {
	return m.installed
}

func newMockRegistry() *mockPluginRegistry {
	return &mockPluginRegistry{
		plugins: map[string]*PluginInfo{
			"hitmaker-preview": {
				ID:          "hitmaker-preview",
				Name:        "Hitmaker Preview",
				Version:     "1.0.7",
				Description: "Compile and preview Hit screens",
				Author:      "Shadow",
				DownloadURL: "https://example.com/hitmaker.zip",
			},
			"plugin-link": {
				ID:          "plugin-link",
				Name:        "Link Publisher",
				Version:     "0.2.0",
				Description: "Upload HTML and share links",
				DownloadURL: "https://example.com/link.zip",
			},
		},
		installed: map[string]bool{},
	}
}

func TestSuggestPlugin_Success(t *testing.T) {
	reg := newMockRegistry()
	tool := NewSuggestPluginTool(reg)

	params, _ := json.Marshal(suggestPluginParams{
		PluginID: "hitmaker-preview",
		Reason:   "Você pediu pra compilar uma tela Hit",
	})

	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected tool error: %s", result.Error)
	}

	var out suggestPluginOutput
	if err := json.Unmarshal([]byte(result.Output), &out); err != nil {
		t.Fatalf("failed to unmarshal output: %v", err)
	}
	if out.PluginID != "hitmaker-preview" {
		t.Errorf("expected pluginId hitmaker-preview, got %s", out.PluginID)
	}
	if out.Name != "Hitmaker Preview" {
		t.Errorf("expected name Hitmaker Preview, got %s", out.Name)
	}
	if out.Version != "1.0.7" {
		t.Errorf("expected version 1.0.7, got %s", out.Version)
	}
	if out.DownloadURL != "https://example.com/hitmaker.zip" {
		t.Errorf("expected downloadUrl, got %s", out.DownloadURL)
	}
	if out.Reason != "Você pediu pra compilar uma tela Hit" {
		t.Errorf("unexpected reason: %s", out.Reason)
	}
}

func TestSuggestPlugin_AlreadyInstalled(t *testing.T) {
	reg := newMockRegistry()
	reg.installed["hitmaker-preview"] = true
	tool := NewSuggestPluginTool(reg)

	params, _ := json.Marshal(suggestPluginParams{
		PluginID: "hitmaker-preview",
		Reason:   "test",
	})

	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if !strings.Contains(result.Output, "already installed") {
		t.Fatalf("expected 'already installed' message, got: %s", result.Output)
	}
}

func TestSuggestPlugin_NotFound(t *testing.T) {
	reg := newMockRegistry()
	tool := NewSuggestPluginTool(reg)

	params, _ := json.Marshal(suggestPluginParams{
		PluginID: "nonexistent",
		Reason:   "test",
	})

	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if result.Error == "" {
		t.Fatal("expected error for nonexistent plugin")
	}
	if !strings.Contains(result.Error, "not found") {
		t.Fatalf("expected 'not found' in error, got: %s", result.Error)
	}
}

func TestSuggestPlugin_MissingPluginID(t *testing.T) {
	reg := newMockRegistry()
	tool := NewSuggestPluginTool(reg)

	params, _ := json.Marshal(suggestPluginParams{
		PluginID: "",
		Reason:   "test",
	})

	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if result.Error == "" || !strings.Contains(result.Error, "pluginId") {
		t.Fatalf("expected pluginId required error, got: %+v", result)
	}
}

func TestSuggestPlugin_MissingReason(t *testing.T) {
	reg := newMockRegistry()
	tool := NewSuggestPluginTool(reg)

	params, _ := json.Marshal(suggestPluginParams{
		PluginID: "hitmaker-preview",
		Reason:   "",
	})

	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if result.Error == "" || !strings.Contains(result.Error, "reason") {
		t.Fatalf("expected reason required error, got: %+v", result)
	}
}

func TestSuggestPlugin_InvalidJSON(t *testing.T) {
	reg := newMockRegistry()
	tool := NewSuggestPluginTool(reg)

	_, err := tool.Execute(context.Background(), json.RawMessage(`{invalid`))
	if err == nil {
		t.Fatal("expected error for invalid JSON")
	}
}

func TestSuggestPlugin_ToolMetadata(t *testing.T) {
	reg := newMockRegistry()
	tool := NewSuggestPluginTool(reg)

	if tool.Name() != "suggest_plugin" {
		t.Errorf("expected name suggest_plugin, got %s", tool.Name())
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
	if _, ok := props["pluginId"]; !ok {
		t.Error("parameters should have pluginId property")
	}
	if _, ok := props["reason"]; !ok {
		t.Error("parameters should have reason property")
	}
}

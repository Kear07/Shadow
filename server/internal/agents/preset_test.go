package agents

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

const testMutatedVal = "MUTATED"

func TestPresetStore_EmbeddedPresets(t *testing.T) {
	store := NewPresetStore("") // no disk dir — embedded only

	all := store.GetAll()
	if len(all) == 0 {
		t.Fatal("expected embedded presets, got 0")
	}

	// We ship 18 presets
	if len(all) < 18 {
		t.Errorf("expected at least 18 embedded presets, got %d", len(all))
	}

	// Spot-check a known preset
	sre := store.GetByRole("SRE")
	if sre == nil {
		t.Fatal("expected SRE preset to exist")
	}
	if sre.Name == "" {
		t.Error("SRE preset has empty name")
	}
	if sre.Behavior == "" {
		t.Error("SRE preset has empty behavior")
	}
}

func TestPresetStore_GetByRole_NotFound(t *testing.T) {
	store := NewPresetStore("")
	if store.GetByRole("NonExistentRole-12345") != nil {
		t.Error("expected nil for non-existent role")
	}
}

func TestPresetStore_GetAll_ReturnsCopy(t *testing.T) {
	store := NewPresetStore("")
	all := store.GetAll()
	if len(all) == 0 {
		t.Fatal("no presets")
	}

	// Mutate returned slice — should not affect store
	original := all[0].Role
	all[0].Role = testMutatedVal

	fresh := store.GetAll()
	if fresh[0].Role == testMutatedVal {
		t.Error("GetAll should return a copy, not a reference")
	}
	if fresh[0].Role != original {
		t.Errorf("expected %q, got %q", original, fresh[0].Role)
	}
}

func TestPresetStore_GetByRole_ReturnsCopy(t *testing.T) {
	store := NewPresetStore("")
	sre := store.GetByRole("SRE")
	if sre == nil {
		t.Fatal("expected SRE preset")
	}

	sre.Name = testMutatedVal
	sre2 := store.GetByRole("SRE")
	if sre2.Name == testMutatedVal {
		t.Error("GetByRole should return a copy")
	}
}

func TestPresetStore_DiskOverride(t *testing.T) {
	dir := t.TempDir()
	agentsDir := filepath.Join(dir, "agents")
	if err := os.MkdirAll(agentsDir, 0o755); err != nil {
		t.Fatal(err)
	}

	// Create a disk preset that overrides the embedded SRE
	override := AgentPreset{
		Role:     "SRE",
		Name:     "SRE Override From Disk",
		Summary:  "Overridden via disk",
		Behavior: "## Custom\nDisk behavior.",
	}
	data, _ := json.Marshal(override)
	if err := os.WriteFile(filepath.Join(agentsDir, "sre.json"), data, 0o644); err != nil {
		t.Fatal(err)
	}

	store := NewPresetStore(dir)

	sre := store.GetByRole("SRE")
	if sre == nil {
		t.Fatal("SRE preset missing after override")
	}
	if sre.Name != "SRE Override From Disk" {
		t.Errorf("expected disk override name, got %q", sre.Name)
	}

	// Other embedded presets should still be there
	all := store.GetAll()
	if len(all) < 18 {
		t.Errorf("expected at least 18 presets (17 embedded + 1 override), got %d", len(all))
	}
}

func TestPresetStore_DiskAddsNew(t *testing.T) {
	dir := t.TempDir()
	agentsDir := filepath.Join(dir, "agents")
	if err := os.MkdirAll(agentsDir, 0o755); err != nil {
		t.Fatal(err)
	}

	// Add a brand-new preset that doesn't exist in embedded
	custom := AgentPreset{
		Role:     "Custom Pipeline Agent",
		Name:     "Pipeline Bot",
		Summary:  "Added via S3 pipeline",
		Behavior: "## Objetivo\nCustom behavior.",
	}
	data, _ := json.Marshal(custom)
	if err := os.WriteFile(filepath.Join(agentsDir, "pipeline-bot.json"), data, 0o644); err != nil {
		t.Fatal(err)
	}

	store := NewPresetStore(dir)

	// Original embeds still there
	sre := store.GetByRole("SRE")
	if sre == nil {
		t.Fatal("embedded SRE missing")
	}

	// New disk preset available
	custom2 := store.GetByRole("Custom Pipeline Agent")
	if custom2 == nil {
		t.Fatal("disk-added preset not found")
	}
	if custom2.Name != "Pipeline Bot" {
		t.Errorf("expected 'Pipeline Bot', got %q", custom2.Name)
	}
}

func TestPresetStore_DiskOverrideMarkdown(t *testing.T) {
	dir := t.TempDir()
	agentsDir := filepath.Join(dir, "agents")
	if err := os.MkdirAll(agentsDir, 0o755); err != nil {
		t.Fatal(err)
	}

	// Create a .md disk preset that overrides the embedded SRE
	md := `---
name: "SRE Override MD"
role: "SRE"
emoji: "🔧"
summary: "Overridden via markdown"
---

## Custom
Markdown disk behavior.
`
	if err := os.WriteFile(filepath.Join(agentsDir, "sre.md"), []byte(md), 0o644); err != nil {
		t.Fatal(err)
	}

	store := NewPresetStore(dir)

	sre := store.GetByRole("SRE")
	if sre == nil {
		t.Fatal("SRE preset missing after markdown override")
	}
	if sre.Name != "SRE Override MD" {
		t.Errorf("expected markdown override name, got %q", sre.Name)
	}
	if sre.Emoji != "🔧" {
		t.Errorf("emoji = %q, want %q", sre.Emoji, "🔧")
	}
}

func TestPresetStore_DiskDirMissing(t *testing.T) {
	// Point to non-existent dir — should still work with embedded only
	store := NewPresetStore("/tmp/does-not-exist-" + t.Name())
	all := store.GetAll()
	if len(all) < 18 {
		t.Errorf("expected at least 18 embedded presets even with missing disk dir, got %d", len(all))
	}
}

func TestPresetStore_Reload(t *testing.T) {
	dir := t.TempDir()
	agentsDir := filepath.Join(dir, "agents")
	if err := os.MkdirAll(agentsDir, 0o755); err != nil {
		t.Fatal(err)
	}

	store := NewPresetStore(dir)

	// Initially no custom preset
	if store.GetByRole("Hot Reload Test") != nil {
		t.Fatal("should not exist yet")
	}

	// Write a new file and reload
	p := AgentPreset{Role: "Hot Reload Test", Name: "Reloader", Summary: "test"}
	data, _ := json.Marshal(p)
	if err := os.WriteFile(filepath.Join(agentsDir, "reloader.json"), data, 0o644); err != nil {
		t.Fatal(err)
	}

	store.Reload()

	reloaded := store.GetByRole("Hot Reload Test")
	if reloaded == nil {
		t.Fatal("preset not found after reload")
	}
	if reloaded.Name != "Reloader" {
		t.Errorf("expected 'Reloader', got %q", reloaded.Name)
	}
}

func TestPresetStore_InvalidJSON_Skipped(t *testing.T) {
	dir := t.TempDir()
	agentsDir := filepath.Join(dir, "agents")
	if err := os.MkdirAll(agentsDir, 0o755); err != nil {
		t.Fatal(err)
	}

	// Write invalid JSON — should be silently skipped
	if err := os.WriteFile(filepath.Join(agentsDir, "broken.json"), []byte("{invalid json"), 0o644); err != nil {
		t.Fatal(err)
	}

	// Write valid preset
	p := AgentPreset{Role: "Valid", Name: "Valid Agent", Summary: "test"}
	data, _ := json.Marshal(p)
	if err := os.WriteFile(filepath.Join(agentsDir, "valid.json"), data, 0o644); err != nil {
		t.Fatal(err)
	}

	store := NewPresetStore(dir)

	// Valid one should be there
	if store.GetByRole("Valid") == nil {
		t.Error("valid preset should be loaded despite broken sibling")
	}

	// Embedded should still be there
	if len(store.GetAll()) < 18 {
		t.Errorf("expected at least 18 presets, got %d", len(store.GetAll()))
	}
}

func TestPresetStore_MissingRole_Skipped(t *testing.T) {
	dir := t.TempDir()
	agentsDir := filepath.Join(dir, "agents")
	if err := os.MkdirAll(agentsDir, 0o755); err != nil {
		t.Fatal(err)
	}

	// Preset with empty role — should be skipped
	data := []byte(`{"name": "No Role", "summary": "missing role field"}`)
	if err := os.WriteFile(filepath.Join(agentsDir, "norole.json"), data, 0o644); err != nil {
		t.Fatal(err)
	}

	store := NewPresetStore(dir)

	// Should not crash, embedded presets should still load
	if len(store.GetAll()) < 18 {
		t.Errorf("expected at least 18 presets, got %d", len(store.GetAll()))
	}
}

func TestPresetStore_AllPresetsHaveRequiredFields(t *testing.T) {
	store := NewPresetStore("")
	for _, p := range store.GetAll() {
		if p.Role == "" {
			t.Errorf("preset has empty role: %+v", p)
		}
		if p.Name == "" {
			t.Errorf("preset %q has empty name", p.Role)
		}
		if p.Summary == "" {
			t.Errorf("preset %q has empty summary", p.Role)
		}
		if p.Behavior == "" {
			t.Errorf("preset %q has empty behavior", p.Role)
		}
	}
}

func TestPresetStore_Sorted(t *testing.T) {
	store := NewPresetStore("")
	all := store.GetAll()
	for i := 1; i < len(all); i++ {
		if all[i-1].Role > all[i].Role {
			t.Errorf("presets not sorted: %q > %q at positions %d, %d",
				all[i-1].Role, all[i].Role, i-1, i)
		}
	}
}

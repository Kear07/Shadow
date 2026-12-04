package defaults

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"testing"
)

// ---------------------------------------------------------------------------
// mergeDefaults — pure map-merge logic
// ---------------------------------------------------------------------------

func TestMergeDefaults(t *testing.T) {
	tests := []struct {
		name        string
		target      map[string]any
		defaults    map[string]any
		wantChanged bool
		wantResult  map[string]any
	}{
		{
			name:        "empty target gets all defaults",
			target:      map[string]any{},
			defaults:    map[string]any{"a": "1", "b": "2"},
			wantChanged: true,
			wantResult:  map[string]any{"a": "1", "b": "2"},
		},
		{
			name:        "existing keys are never overwritten",
			target:      map[string]any{"a": "user-value"},
			defaults:    map[string]any{"a": "default-value"},
			wantChanged: false,
			wantResult:  map[string]any{"a": "user-value"},
		},
		{
			name:        "missing keys are added, existing preserved",
			target:      map[string]any{"a": "user"},
			defaults:    map[string]any{"a": "default", "b": "added"},
			wantChanged: true,
			wantResult:  map[string]any{"a": "user", "b": "added"},
		},
		{
			name: "nested objects are merged recursively",
			target: map[string]any{
				"top": map[string]any{"kept": "yes"},
			},
			defaults: map[string]any{
				"top": map[string]any{"kept": "no", "added": "new"},
			},
			wantChanged: true,
			wantResult: map[string]any{
				"top": map[string]any{"kept": "yes", "added": "new"},
			},
		},
		{
			name: "deeply nested merge",
			target: map[string]any{
				"l1": map[string]any{
					"l2": map[string]any{
						"user": true,
					},
				},
			},
			defaults: map[string]any{
				"l1": map[string]any{
					"l2": map[string]any{
						"user":    false,
						"default": "val",
					},
				},
			},
			wantChanged: true,
			wantResult: map[string]any{
				"l1": map[string]any{
					"l2": map[string]any{
						"user":    true,
						"default": "val",
					},
				},
			},
		},
		{
			name:        "no defaults means no changes",
			target:      map[string]any{"a": "1"},
			defaults:    map[string]any{},
			wantChanged: false,
			wantResult:  map[string]any{"a": "1"},
		},
		{
			name: "type mismatch: existing scalar vs default object — scalar wins",
			target: map[string]any{
				"key": "scalar",
			},
			defaults: map[string]any{
				"key": map[string]any{"nested": "value"},
			},
			wantChanged: false,
			wantResult: map[string]any{
				"key": "scalar",
			},
		},
		{
			name: "type mismatch: existing object vs default scalar — object wins",
			target: map[string]any{
				"key": map[string]any{"nested": "value"},
			},
			defaults: map[string]any{
				"key": "scalar",
			},
			wantChanged: false,
			wantResult: map[string]any{
				"key": map[string]any{"nested": "value"},
			},
		},
		{
			name:        "both empty is a no-op",
			target:      map[string]any{},
			defaults:    map[string]any{},
			wantChanged: false,
			wantResult:  map[string]any{},
		},
		{
			name: "nested object: fully matching sub-keys — no change",
			target: map[string]any{
				"obj": map[string]any{"a": 1, "b": 2},
			},
			defaults: map[string]any{
				"obj": map[string]any{"a": 99, "b": 99},
			},
			wantChanged: false,
			wantResult: map[string]any{
				"obj": map[string]any{"a": 1, "b": 2},
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := mergeDefaults(tt.target, tt.defaults)
			if got != tt.wantChanged {
				t.Errorf("mergeDefaults() changed = %v, want %v", got, tt.wantChanged)
			}
			assertMapsEqual(t, tt.target, tt.wantResult)
		})
	}
}

// ---------------------------------------------------------------------------
// mergeConfigDefaults — file-level merge
// ---------------------------------------------------------------------------

func TestMergeConfigDefaults(t *testing.T) {
	tests := []struct {
		name       string
		existing   map[string]any
		wantKeys   []string       // top-level keys that must exist after merge
		wantCustom map[string]any // values that must be preserved from existing
	}{
		{
			name:     "partial config gets defaults filled in",
			existing: map[string]any{"provider": "my-custom"},
			wantKeys: []string{"provider", "permission", "mcp"},
			wantCustom: map[string]any{
				"provider": "my-custom", // user value preserved
			},
		},
		{
			name:     "empty object gets all defaults",
			existing: map[string]any{},
			wantKeys: []string{"agent", "permission", "mcp"},
		},
		{
			name: "full config is untouched",
			existing: map[string]any{
				"$schema":    "https://opencode.ai/config.json",
				"provider":   "my-provider",
				"model":      "my-model",
				"agent":      map[string]any{},
				"tools":      map[string]any{},
				"permission": map[string]any{"*": "deny"},
				"mcp":        map[string]any{},
			},
			wantCustom: map[string]any{
				"provider": "my-provider",
				"model":    "my-model",
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			dir := t.TempDir()
			dest := filepath.Join(dir, "opencode.json")

			data, err := json.MarshalIndent(tt.existing, "", "  ")
			if err != nil {
				t.Fatalf("marshal existing: %v", err)
			}
			if err := os.WriteFile(dest, data, 0o644); err != nil {
				t.Fatalf("write existing: %v", err)
			}

			if err := mergeConfigDefaults(dest); err != nil {
				t.Fatalf("mergeConfigDefaults() error = %v", err)
			}

			// Read back result.
			result := readJSON(t, dest)

			for _, key := range tt.wantKeys {
				if _, ok := result[key]; !ok {
					t.Errorf("expected key %q missing after merge", key)
				}
			}

			for key, want := range tt.wantCustom {
				got, ok := result[key]
				if !ok {
					t.Errorf("custom key %q missing", key)
					continue
				}
				// Compare as JSON strings for simplicity.
				if toJSON(got) != toJSON(want) {
					t.Errorf("key %q = %v, want %v", key, got, want)
				}
			}
		})
	}
}

func TestMergeConfigDefaults_InvalidJSON(t *testing.T) {
	dir := t.TempDir()
	dest := filepath.Join(dir, "opencode.json")

	// Write garbage — should be replaced by defaults.
	if err := os.WriteFile(dest, []byte(`{not json!!!`), 0o644); err != nil {
		t.Fatal(err)
	}

	if err := mergeConfigDefaults(dest); err != nil {
		t.Fatalf("mergeConfigDefaults() error = %v", err)
	}

	// Should now be valid JSON with default content.
	result := readJSON(t, dest)
	if _, ok := result["permission"]; !ok {
		t.Error("expected default permission key after replacing invalid JSON")
	}
}

// TestMergeConfigDefaults_NoPinnedProvider guards the defaults against pinning a
// provider/model pair. The model is whatever the user has installed in Ollama or
// the first free one on OpenRouter, so a fixed pair in the file would be a lie.
func TestMergeConfigDefaults_NoPinnedProvider(t *testing.T) {
	dir := t.TempDir()
	dest := filepath.Join(dir, "opencode.json")

	if err := os.WriteFile(dest, []byte(`{}`), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := mergeConfigDefaults(dest); err != nil {
		t.Fatalf("mergeConfigDefaults() error = %v", err)
	}

	result := readJSON(t, dest)
	for _, key := range []string{"provider", "model"} {
		if _, ok := result[key]; ok {
			t.Errorf("defaults must not pin %q", key)
		}
	}
}

func TestMergeConfigDefaults_FileNotFound(t *testing.T) {
	err := mergeConfigDefaults(filepath.Join(t.TempDir(), "nonexistent.json"))
	if err == nil {
		t.Error("expected error for missing file, got nil")
	}
}

// ---------------------------------------------------------------------------
// Init — end-to-end directory seeding
// ---------------------------------------------------------------------------

// allDefaultFiles returns the combined list of managed + special files.
func allDefaultFiles() []string {
	all := make([]string, 0, len(managedFiles)+len(specialFiles))
	all = append(all, managedFiles...)
	all = append(all, specialFiles...)
	return all
}

func TestInit(t *testing.T) {
	dir := t.TempDir()

	if err := Init(dir); err != nil {
		t.Fatalf("Init() error = %v", err)
	}

	t.Run("creates subdirectories", func(t *testing.T) {
		for _, sub := range []string{"memory", "skills"} {
			info, err := os.Stat(filepath.Join(dir, sub))
			if err != nil {
				t.Errorf("subdir %q not created: %v", sub, err)
				continue
			}
			if !info.IsDir() {
				t.Errorf("%q exists but is not a directory", sub)
			}
		}
	})

	t.Run("seeds all default files", func(t *testing.T) {
		for _, name := range allDefaultFiles() {
			path := filepath.Join(dir, name)
			info, err := os.Stat(path)
			if err != nil {
				t.Errorf("expected file %q to be seeded: %v", name, err)
				continue
			}
			if info.Size() == 0 {
				t.Errorf("seeded file %q is empty", name)
			}
		}
	})

	t.Run("creates root manifest tracking managed files", func(t *testing.T) {
		manifestPath := filepath.Join(dir, defaultsManifestFile)
		if _, err := os.Stat(manifestPath); err != nil {
			t.Fatalf("root manifest not created: %v", err)
		}
		m := loadManifest(manifestPath)
		for _, name := range managedFiles {
			if _, ok := m.Files[name]; !ok {
				t.Errorf("managed file %q not tracked in root manifest", name)
			}
		}
		// opencode.json should NOT be in the root manifest (it's special).
		if _, ok := m.Files["opencode.json"]; ok {
			t.Error("opencode.json should not be tracked in root manifest")
		}
	})

	t.Run("seeds all embedded skills", func(t *testing.T) {
		discovered := discoverDefaultSkills()
		if len(discovered) == 0 {
			t.Fatal("no embedded skills discovered")
		}
		for _, slug := range discovered {
			path := filepath.Join(dir, "skills", slug, "SKILL.md")
			info, err := os.Stat(path)
			if err != nil {
				t.Errorf("expected skill %q to be seeded: %v", slug, err)
				continue
			}
			if info.Size() == 0 {
				t.Errorf("seeded skill %q SKILL.md is empty", slug)
			}
		}
	})

	t.Run("seeds skill extra files (references, scripts)", func(t *testing.T) {
		discovered := discoverDefaultSkills()
		for _, slug := range discovered {
			embeddedRoot := "skills/" + slug
			embeddedFiles := listEmbeddedFiles(embeddedRoot)
			for _, relPath := range embeddedFiles {
				destFile := filepath.Join(dir, "skills", slug, filepath.FromSlash(relPath))
				if _, err := os.Stat(destFile); err != nil {
					t.Errorf("expected skill file %s/%s to be seeded: %v", slug, relPath, err)
				}
			}
		}
	})

	t.Run("creates manifest for each skill", func(t *testing.T) {
		discovered := discoverDefaultSkills()
		for _, slug := range discovered {
			manifestPath := filepath.Join(dir, "skills", slug, defaultsManifestFile)
			if _, err := os.Stat(manifestPath); err != nil {
				t.Errorf("expected manifest for skill %q: %v", slug, err)
				continue
			}
			m := loadManifest(manifestPath)
			if len(m.Files) == 0 {
				t.Errorf("manifest for skill %q has no files", slug)
			}
		}
	})

	t.Run("opencode.json is valid JSON", func(t *testing.T) {
		readJSON(t, filepath.Join(dir, "opencode.json"))
	})
}

func TestInit_NeverOverwritesUserEdits(t *testing.T) {
	dir := t.TempDir()

	// First init — seeds everything.
	if err := Init(dir); err != nil {
		t.Fatal(err)
	}

	// Write custom content to a managed .md file.
	custom := filepath.Join(dir, "HEARTBEAT.md")
	customContent := []byte("# My custom heartbeat\n")
	if err := os.WriteFile(custom, customContent, 0o644); err != nil {
		t.Fatal(err)
	}

	// Write custom skill — user has edited it.
	customSkill := filepath.Join(dir, "skills", "code-review", "SKILL.md")
	customSkillContent := []byte("# Custom review skill\n")
	if err := os.WriteFile(customSkill, customSkillContent, 0o644); err != nil {
		t.Fatal(err)
	}

	// Second init — should not overwrite user-edited files.
	if err := Init(dir); err != nil {
		t.Fatal(err)
	}

	got, err := os.ReadFile(custom)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != string(customContent) {
		t.Errorf("HEARTBEAT.md was overwritten; got %q, want %q", got, customContent)
	}

	gotSkill, err := os.ReadFile(customSkill)
	if err != nil {
		t.Fatal(err)
	}
	if string(gotSkill) != string(customSkillContent) {
		t.Errorf("SKILL.md was overwritten; got %q, want %q", gotSkill, customSkillContent)
	}
}

func TestInit_MergesPartialOpencodeJSON(t *testing.T) {
	dir := t.TempDir()

	// Pre-create a partial opencode.json (simulates Electron plugin manager).
	partial := map[string]any{
		"provider": "my-provider",
		"model":    "my-model",
	}
	data, _ := json.MarshalIndent(partial, "", "  ")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "opencode.json"), data, 0o644); err != nil {
		t.Fatal(err)
	}

	if err := Init(dir); err != nil {
		t.Fatal(err)
	}

	result := readJSON(t, filepath.Join(dir, "opencode.json"))

	// User values preserved.
	if result["provider"] != "my-provider" {
		t.Errorf("provider = %v, want %q", result["provider"], "my-provider")
	}
	if result["model"] != "my-model" {
		t.Errorf("model = %v, want %q", result["model"], "my-model")
	}

	// Defaults filled in.
	if _, ok := result["permission"]; !ok {
		t.Error("expected 'permission' key to be merged from defaults")
	}
}

func TestInit_Idempotent(t *testing.T) {
	dir := t.TempDir()

	// Run Init three times — should never error and produce the same result.
	for i := range 3 {
		if err := Init(dir); err != nil {
			t.Fatalf("Init() call #%d error = %v", i+1, err)
		}
	}

	// Verify files still exist.
	for _, name := range allDefaultFiles() {
		if _, err := os.Stat(filepath.Join(dir, name)); err != nil {
			t.Errorf("file %q missing after 3 Init calls: %v", name, err)
		}
	}
}

// ---------------------------------------------------------------------------
// Root-level managed files — manifest-based auto-update
// ---------------------------------------------------------------------------

func TestManagedFiles_UpdatedWhenUnmodified(t *testing.T) {
	dir := t.TempDir()

	// First seed — creates files + manifest.
	if err := Init(dir); err != nil {
		t.Fatal(err)
	}

	// Verify every managed file is in the root manifest.
	manifestPath := filepath.Join(dir, defaultsManifestFile)
	manifest := loadManifest(manifestPath)
	for _, name := range managedFiles {
		if _, ok := manifest.Files[name]; !ok {
			t.Errorf("managed file %q not in manifest after Init", name)
		}
	}

	// Read HEARTBEAT.md content — should match embedded.
	hbPath := filepath.Join(dir, "HEARTBEAT.md")
	originalData, err := os.ReadFile(hbPath)
	if err != nil {
		t.Fatal(err)
	}
	embeddedData, err := fs.ReadFile(files, "HEARTBEAT.md")
	if err != nil {
		t.Fatal(err)
	}
	if string(originalData) != string(embeddedData) {
		t.Error("seeded HEARTBEAT.md doesn't match embedded content")
	}

	// Simulate: manifest hash matches disk → file is "unmodified by user".
	// On re-Init, content should remain the same (embedded hasn't changed).
	if err := Init(dir); err != nil {
		t.Fatal(err)
	}
	afterData, _ := os.ReadFile(hbPath)
	if string(afterData) != string(embeddedData) {
		t.Error("HEARTBEAT.md changed after re-Init despite being unmodified")
	}
}

func TestManagedFiles_SkipUserEdited(t *testing.T) {
	dir := t.TempDir()

	if err := Init(dir); err != nil {
		t.Fatal(err)
	}

	// User edits HEARTBEAT.md.
	hbPath := filepath.Join(dir, "HEARTBEAT.md")
	userContent := []byte("# My custom heartbeat config\nDo not overwrite!\n")
	if err := os.WriteFile(hbPath, userContent, 0o644); err != nil {
		t.Fatal(err)
	}

	// Re-Init — user edit must survive.
	if err := Init(dir); err != nil {
		t.Fatal(err)
	}

	got, _ := os.ReadFile(hbPath)
	if string(got) != string(userContent) {
		t.Errorf("HEARTBEAT.md was overwritten!\ngot:  %q\nwant: %q", got, userContent)
	}
}

func TestManagedFiles_AdoptLegacyUnmodified(t *testing.T) {
	dir := t.TempDir()

	// Simulate legacy: create files manually WITHOUT manifest
	// (as the old Init did — write once, no tracking).
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	for _, name := range managedFiles {
		embeddedData, err := fs.ReadFile(files, name)
		if err != nil {
			t.Fatalf("read embedded %s: %v", name, err)
		}
		if err := os.WriteFile(filepath.Join(dir, name), embeddedData, 0o644); err != nil {
			t.Fatalf("write %s: %v", name, err)
		}
	}
	// Also create opencode.json so Init doesn't fail.
	ocData, _ := fs.ReadFile(files, "opencode.json")
	_ = os.WriteFile(filepath.Join(dir, "opencode.json"), ocData, 0o644)
	_ = os.MkdirAll(filepath.Join(dir, "memory"), 0o755)
	_ = os.MkdirAll(filepath.Join(dir, "skills"), 0o755)

	// No manifest exists.
	manifestPath := filepath.Join(dir, defaultsManifestFile)
	if _, err := os.Stat(manifestPath); err == nil {
		t.Fatal("manifest should not exist yet")
	}

	// Init should adopt all files since content matches embedded.
	if err := Init(dir); err != nil {
		t.Fatal(err)
	}

	manifest := loadManifest(manifestPath)
	for _, name := range managedFiles {
		if _, ok := manifest.Files[name]; !ok {
			t.Errorf("legacy file %q should have been adopted into manifest", name)
		}
	}
}

func TestManagedFiles_DontAdoptLegacyModified(t *testing.T) {
	dir := t.TempDir()

	// Simulate legacy: write DIFFERENT content for HEARTBEAT.md.
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	hbPath := filepath.Join(dir, "HEARTBEAT.md")
	customContent := []byte("# Customized heartbeat\nUser changed this before manifests existed.\n")
	if err := os.WriteFile(hbPath, customContent, 0o644); err != nil {
		t.Fatal(err)
	}

	if err := Init(dir); err != nil {
		t.Fatal(err)
	}

	// HEARTBEAT.md should NOT be in manifest (content differs from embedded).
	manifest := loadManifest(filepath.Join(dir, defaultsManifestFile))
	if _, ok := manifest.Files["HEARTBEAT.md"]; ok {
		t.Error("modified legacy HEARTBEAT.md should not be adopted into manifest")
	}

	// Content should be untouched.
	got, _ := os.ReadFile(hbPath)
	if string(got) != string(customContent) {
		t.Errorf("HEARTBEAT.md was modified! got %q", got)
	}
}

func TestManagedFiles_SimulateAppUpdate(t *testing.T) {
	// This test simulates the exact scenario: dev updates a default .md,
	// user hasn't touched it, app restart should pick up the new version.
	dir := t.TempDir()

	// First seed.
	if err := Init(dir); err != nil {
		t.Fatal(err)
	}

	// Read the manifest and verify HEARTBEAT.md is tracked.
	manifestPath := filepath.Join(dir, defaultsManifestFile)
	manifest := loadManifest(manifestPath)
	origHash, ok := manifest.Files["HEARTBEAT.md"]
	if !ok {
		t.Fatal("HEARTBEAT.md not in manifest after seed")
	}

	// Now simulate "app update changed embedded content" by directly
	// modifying the manifest hash to an old value while keeping disk
	// content at the old hash too. Then call seedDefaultFile again.
	hbPath := filepath.Join(dir, "HEARTBEAT.md")
	oldContent := []byte("# Old embedded HEARTBEAT.md\nThis was the previous version.\n")
	oldHash := hashContent(oldContent)

	// Write "old" content to disk.
	if err := os.WriteFile(hbPath, oldContent, 0o644); err != nil {
		t.Fatal(err)
	}
	// Set manifest to match old content (as if app had seeded this).
	manifest.Files["HEARTBEAT.md"] = oldHash
	saveManifest(manifestPath, &manifest)

	// Re-Init acts like app restart with new binary (new embedded).
	if err := Init(dir); err != nil {
		t.Fatal(err)
	}

	// HEARTBEAT.md should now have the NEW embedded content.
	gotData, _ := os.ReadFile(hbPath)
	embeddedData, _ := fs.ReadFile(files, "HEARTBEAT.md")
	if string(gotData) != string(embeddedData) {
		t.Error("HEARTBEAT.md was not updated to new embedded version")
	}

	// Manifest should have new hash.
	newManifest := loadManifest(manifestPath)
	if newManifest.Files["HEARTBEAT.md"] == oldHash {
		t.Error("manifest still has old hash after update")
	}
	if newManifest.Files["HEARTBEAT.md"] != origHash {
		t.Errorf("manifest hash = %q, want %q (embedded)", newManifest.Files["HEARTBEAT.md"], origHash)
	}
}

func TestManagedFiles_AllTrackedAfterFreshInit(t *testing.T) {
	dir := t.TempDir()

	if err := Init(dir); err != nil {
		t.Fatal(err)
	}

	manifestPath := filepath.Join(dir, defaultsManifestFile)
	manifest := loadManifest(manifestPath)

	for _, name := range managedFiles {
		hash, ok := manifest.Files[name]
		if !ok {
			t.Errorf("managed file %q not tracked in root manifest", name)
			continue
		}
		// Verify hash matches actual file content.
		data, err := os.ReadFile(filepath.Join(dir, name))
		if err != nil {
			t.Errorf("read %s: %v", name, err)
			continue
		}
		if got := hashContent(data); got != hash {
			t.Errorf("%s: manifest hash %q != actual hash %q", name, hash, got)
		}
	}
}

// ---------------------------------------------------------------------------
// cleanLegacyFiles
// ---------------------------------------------------------------------------

func TestCleanLegacyFiles_RemovesFilesAndManifestEntries(t *testing.T) {
	dir := t.TempDir()

	// Create legacy files on disk.
	for _, name := range legacyFiles {
		if err := os.WriteFile(filepath.Join(dir, name), []byte("legacy content"), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	// Add legacy entries to manifest.
	manifestPath := filepath.Join(dir, defaultsManifestFile)
	manifest := defaultsManifest{Files: map[string]string{
		"AGENTS.md":   "sha256:abc",
		"SOUL.md":     "sha256:def",
		"IDENTITY.md": "sha256:ghi",
	}}
	saveManifest(manifestPath, &manifest)

	cleanLegacyFiles(dir)

	// Files should be gone.
	for _, name := range legacyFiles {
		if _, err := os.Stat(filepath.Join(dir, name)); err == nil {
			t.Errorf("legacy file %q should have been removed", name)
		}
	}

	// Manifest entries should be gone.
	updated := loadManifest(manifestPath)
	for _, name := range legacyFiles {
		if _, ok := updated.Files[name]; ok {
			t.Errorf("legacy file %q should have been removed from manifest", name)
		}
	}
}

func TestCleanLegacyFiles_NoErrorWhenFilesAbsent(t *testing.T) {
	dir := t.TempDir()

	// No legacy files exist — should not panic or error.
	cleanLegacyFiles(dir)
}

func TestInit_RemovesLegacyFiles(t *testing.T) {
	dir := t.TempDir()

	// Create legacy files before Init.
	for _, name := range legacyFiles {
		if err := os.WriteFile(filepath.Join(dir, name), []byte("old content"), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	if err := Init(dir); err != nil {
		t.Fatal(err)
	}

	// Legacy files should be removed after Init.
	for _, name := range legacyFiles {
		if _, err := os.Stat(filepath.Join(dir, name)); err == nil {
			t.Errorf("Init should have removed legacy file %q", name)
		}
	}
}

// ---------------------------------------------------------------------------
// discoverDefaultSkills
// ---------------------------------------------------------------------------

func TestDiscoverDefaultSkills(t *testing.T) {
	slugs := discoverDefaultSkills()
	if len(slugs) == 0 {
		t.Fatal("expected at least one embedded skill")
	}

	// All discovered skills must have a SKILL.md in the embedded FS.
	for _, slug := range slugs {
		path := "skills/" + slug + "/SKILL.md"
		if _, err := fs.Stat(skillFiles, path); err != nil {
			t.Errorf("discovered skill %q but SKILL.md not found at %s", slug, path)
		}
	}

	// Known skills from the PR must be discovered.
	knownSlugs := []string{"code-review", "debugging", "testing", "documentation",
		"git-workflow", "refactoring", "app-sec", "browser", "dib"}
	for _, want := range knownSlugs {
		found := false
		for _, got := range slugs {
			if got == want {
				found = true
				break
			}
		}
		if !found {
			t.Errorf("expected skill %q to be discovered, got %v", want, slugs)
		}
	}
}

// ---------------------------------------------------------------------------
// listEmbeddedFiles
// ---------------------------------------------------------------------------

func TestListEmbeddedFiles(t *testing.T) {
	// The dib skill has SKILL.md + references/ + scripts/ sub-dirs.
	files := listEmbeddedFiles("skills/dib")
	if len(files) == 0 {
		t.Fatal("expected embedded files for dib skill")
	}

	// Check that SKILL.md and at least one reference are listed.
	hasSkillMD := false
	hasReference := false
	hasScript := false
	for _, f := range files {
		switch {
		case f == "SKILL.md":
			hasSkillMD = true
		case filepath.Dir(f) == "references":
			hasReference = true
		case filepath.Dir(f) == "scripts":
			hasScript = true
		}
	}

	if !hasSkillMD {
		t.Error("SKILL.md not found in embedded dib files")
	}
	if !hasReference {
		t.Errorf("no references/ files found in embedded dib files: %v", files)
	}
	if !hasScript {
		t.Errorf("no scripts/ files found in embedded dib files: %v", files)
	}
}

// ---------------------------------------------------------------------------
// Skill manifest-based update system
// ---------------------------------------------------------------------------

func TestSeedSkill_UpdatesUnmodifiedFiles(t *testing.T) {
	dir := t.TempDir()
	skillsDir := filepath.Join(dir, "skills")

	// First seed.
	if err := Init(dir); err != nil {
		t.Fatal(err)
	}

	// Pick a known skill that exists.
	slug := discoverDefaultSkills()[0]

	// Read current SKILL.md content (seeded from embedded).
	skillPath := filepath.Join(skillsDir, slug, "SKILL.md")
	originalData, err := os.ReadFile(skillPath)
	if err != nil {
		t.Fatal(err)
	}

	// Verify manifest was created with correct hash.
	manifestPath := filepath.Join(skillsDir, slug, defaultsManifestFile)
	manifest := loadManifest(manifestPath)
	expectedHash := hashContent(originalData)

	if got := manifest.Files["SKILL.md"]; got != expectedHash {
		t.Errorf("manifest hash = %q, want %q", got, expectedHash)
	}

	// Second Init — nothing should change since embedded content is same.
	if err := Init(dir); err != nil {
		t.Fatal(err)
	}

	afterData, err := os.ReadFile(skillPath)
	if err != nil {
		t.Fatal(err)
	}
	if string(afterData) != string(originalData) {
		t.Error("file was unexpectedly modified on second Init")
	}
}

func TestSeedSkill_SkipsUserEditedFiles(t *testing.T) {
	dir := t.TempDir()
	skillsDir := filepath.Join(dir, "skills")

	// Seed.
	if err := Init(dir); err != nil {
		t.Fatal(err)
	}

	// Pick a skill.
	slug := discoverDefaultSkills()[0]
	skillPath := filepath.Join(skillsDir, slug, "SKILL.md")

	// User edits the file.
	userContent := []byte("# My custom version\nI changed this.\n")
	if err := os.WriteFile(skillPath, userContent, 0o644); err != nil {
		t.Fatal(err)
	}

	// Re-init. User's edit must survive.
	if err := Init(dir); err != nil {
		t.Fatal(err)
	}

	got, err := os.ReadFile(skillPath)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != string(userContent) {
		t.Errorf("user-edited SKILL.md was overwritten!\ngot:  %q\nwant: %q", got, userContent)
	}
}

func TestSeedSkill_AdoptsLegacyFiles(t *testing.T) {
	dir := t.TempDir()
	skillsDir := filepath.Join(dir, "skills")

	slug := discoverDefaultSkills()[0]
	skillDir := filepath.Join(skillsDir, slug)
	if err := os.MkdirAll(skillDir, 0o755); err != nil {
		t.Fatal(err)
	}

	// Write embedded content directly (simulating old seed).
	embeddedData, err := fs.ReadFile(skillFiles, "skills/"+slug+"/SKILL.md")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(skillDir, "SKILL.md"), embeddedData, 0o644); err != nil {
		t.Fatal(err)
	}

	// No manifest exists → legacy.
	manifestPath := filepath.Join(skillDir, defaultsManifestFile)
	if _, err := os.Stat(manifestPath); err == nil {
		t.Fatal("manifest should not exist yet (legacy)")
	}

	// Init should adopt the file into manifest since content matches.
	if err := Init(dir); err != nil {
		t.Fatal(err)
	}

	manifest := loadManifest(manifestPath)
	if _, ok := manifest.Files["SKILL.md"]; !ok {
		t.Error("SKILL.md was not adopted into manifest")
	}
}

func TestSeedSkill_DoesNotAdoptModifiedLegacyFiles(t *testing.T) {
	dir := t.TempDir()
	skillsDir := filepath.Join(dir, "skills")

	slug := discoverDefaultSkills()[0]
	skillDir := filepath.Join(skillsDir, slug)
	if err := os.MkdirAll(skillDir, 0o755); err != nil {
		t.Fatal(err)
	}

	// Write DIFFERENT content (simulating user edit on legacy file).
	if err := os.WriteFile(
		filepath.Join(skillDir, "SKILL.md"),
		[]byte("# User customized\n"),
		0o644,
	); err != nil {
		t.Fatal(err)
	}

	if err := Init(dir); err != nil {
		t.Fatal(err)
	}

	manifest := loadManifest(filepath.Join(skillDir, defaultsManifestFile))
	if _, tracked := manifest.Files["SKILL.md"]; tracked {
		t.Error("modified legacy SKILL.md should not be adopted into manifest")
	}

	// File should be untouched.
	got, _ := os.ReadFile(filepath.Join(skillDir, "SKILL.md"))
	if string(got) != "# User customized\n" {
		t.Errorf("legacy file was modified: %q", got)
	}
}

func TestSeedSkill_DibGetsAllFiles(t *testing.T) {
	dir := t.TempDir()

	if err := Init(dir); err != nil {
		t.Fatal(err)
	}

	dibDir := filepath.Join(dir, "skills", "dib")

	if _, err := os.Stat(filepath.Join(dibDir, "SKILL.md")); err != nil {
		t.Error("dib/SKILL.md not seeded")
	}

	embeddedFiles := listEmbeddedFiles("skills/dib")
	for _, relPath := range embeddedFiles {
		destFile := filepath.Join(dibDir, filepath.FromSlash(relPath))
		if _, err := os.Stat(destFile); err != nil {
			t.Errorf("dib/%s not seeded: %v", relPath, err)
		}
	}

	manifest := loadManifest(filepath.Join(dibDir, defaultsManifestFile))
	if len(manifest.Files) != len(embeddedFiles) {
		t.Errorf("manifest tracks %d files, embedded has %d", len(manifest.Files), len(embeddedFiles))
	}
}

func TestHashContent(t *testing.T) {
	data := []byte("hello world")
	h := sha256.Sum256(data)
	want := "sha256:" + hex.EncodeToString(h[:])
	got := hashContent(data)
	if got != want {
		t.Errorf("hashContent() = %q, want %q", got, want)
	}
}

func TestLoadManifest_Empty(t *testing.T) {
	m := loadManifest(filepath.Join(t.TempDir(), "nonexistent.json"))
	if m.Files == nil {
		t.Error("expected initialized Files map, got nil")
	}
	if len(m.Files) != 0 {
		t.Errorf("expected empty Files map, got %d entries", len(m.Files))
	}
}

func TestSaveAndLoadManifest(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, defaultsManifestFile)

	original := &defaultsManifest{
		Files: map[string]string{
			"SKILL.md":               "sha256:abc123",
			"references/template.md": "sha256:def456",
		},
	}

	saveManifest(path, original)

	loaded := loadManifest(path)
	if len(loaded.Files) != 2 {
		t.Fatalf("expected 2 files, got %d", len(loaded.Files))
	}
	if loaded.Files["SKILL.md"] != "sha256:abc123" {
		t.Errorf("SKILL.md hash = %q, want %q", loaded.Files["SKILL.md"], "sha256:abc123")
	}
	if loaded.Files["references/template.md"] != "sha256:def456" {
		t.Errorf("references/template.md hash = %q", loaded.Files["references/template.md"])
	}
}

// ---------------------------------------------------------------------------
// Verify all embedded skills are actually discovered and seeded
// ---------------------------------------------------------------------------

func TestAllEmbeddedSkillsAreSeeded(t *testing.T) {
	var embeddedSlugs []string
	entries, err := fs.ReadDir(skillFiles, "skills")
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range entries {
		if e.IsDir() {
			embeddedSlugs = append(embeddedSlugs, e.Name())
		}
	}

	dir := t.TempDir()
	if err := Init(dir); err != nil {
		t.Fatal(err)
	}

	for _, slug := range embeddedSlugs {
		if _, err := os.Stat(filepath.Join(dir, "skills", slug, "SKILL.md")); err != nil {
			t.Errorf("embedded skill %q was not seeded", slug)
		}
	}

	discovered := discoverDefaultSkills()
	sort.Strings(discovered)
	sort.Strings(embeddedSlugs)
	if len(discovered) != len(embeddedSlugs) {
		t.Errorf("discovered %d skills, embedded has %d dirs\ndiscovered: %v\nembedded: %v",
			len(discovered), len(embeddedSlugs), discovered, embeddedSlugs)
	}
}

// ---------------------------------------------------------------------------
// seedDefaultFile — unit tests for the core function
// ---------------------------------------------------------------------------

func TestSeedDefaultFile_CreatesNewFile(t *testing.T) {
	dir := t.TempDir()
	manifest := defaultsManifest{Files: make(map[string]string)}

	changed := seedDefaultFile(dir, "HEARTBEAT.md", &manifest)
	if !changed {
		t.Error("expected changed=true for new file")
	}

	// File should exist.
	data, err := os.ReadFile(filepath.Join(dir, "HEARTBEAT.md"))
	if err != nil {
		t.Fatal(err)
	}
	if len(data) == 0 {
		t.Error("HEARTBEAT.md is empty")
	}

	// Should be in manifest.
	if _, ok := manifest.Files["HEARTBEAT.md"]; !ok {
		t.Error("HEARTBEAT.md not added to manifest")
	}
}

func TestSeedDefaultFile_SkipsUserEdited(t *testing.T) {
	dir := t.TempDir()
	manifest := defaultsManifest{Files: make(map[string]string)}

	// First seed.
	seedDefaultFile(dir, "HEARTBEAT.md", &manifest)

	// User edits the file.
	userContent := []byte("# User's custom HEARTBEAT.md\n")
	if err := os.WriteFile(filepath.Join(dir, "HEARTBEAT.md"), userContent, 0o644); err != nil {
		t.Fatal(err)
	}

	// Re-seed — should not overwrite.
	changed := seedDefaultFile(dir, "HEARTBEAT.md", &manifest)
	if changed {
		t.Error("should not report changed for user-edited file")
	}

	got, _ := os.ReadFile(filepath.Join(dir, "HEARTBEAT.md"))
	if string(got) != string(userContent) {
		t.Errorf("user edit was overwritten: %q", got)
	}
}

func TestSeedDefaultFile_UpdatesWhenEmbeddedChanges(t *testing.T) {
	dir := t.TempDir()
	manifest := defaultsManifest{Files: make(map[string]string)}

	// Simulate: old content on disk with old hash in manifest.
	oldContent := []byte("# Old version of HEARTBEAT.md\n")
	oldHash := hashContent(oldContent)
	if err := os.WriteFile(filepath.Join(dir, "HEARTBEAT.md"), oldContent, 0o644); err != nil {
		t.Fatal(err)
	}
	manifest.Files["HEARTBEAT.md"] = oldHash

	// Now seedDefaultFile should update because embedded != old.
	changed := seedDefaultFile(dir, "HEARTBEAT.md", &manifest)
	if !changed {
		t.Error("expected changed=true when embedded differs from old version")
	}

	// Content should now be the embedded version.
	got, _ := os.ReadFile(filepath.Join(dir, "HEARTBEAT.md"))
	embedded, _ := fs.ReadFile(files, "HEARTBEAT.md")
	if string(got) != string(embedded) {
		t.Error("file was not updated to embedded version")
	}
}

func TestSeedDefaultFile_AdoptsLegacyFile(t *testing.T) {
	dir := t.TempDir()
	manifest := defaultsManifest{Files: make(map[string]string)}

	// Write embedded content without tracking in manifest (legacy).
	embedded, _ := fs.ReadFile(files, "HEARTBEAT.md")
	if err := os.WriteFile(filepath.Join(dir, "HEARTBEAT.md"), embedded, 0o644); err != nil {
		t.Fatal(err)
	}

	changed := seedDefaultFile(dir, "HEARTBEAT.md", &manifest)
	if !changed {
		t.Error("expected changed=true for legacy adoption")
	}
	if _, ok := manifest.Files["HEARTBEAT.md"]; !ok {
		t.Error("HEARTBEAT.md not adopted into manifest")
	}
}

func TestSeedDefaultFile_DoesNotAdoptModifiedLegacy(t *testing.T) {
	dir := t.TempDir()
	manifest := defaultsManifest{Files: make(map[string]string)}

	// Write different content (not tracked, not matching embedded).
	if err := os.WriteFile(filepath.Join(dir, "HEARTBEAT.md"), []byte("custom\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	changed := seedDefaultFile(dir, "HEARTBEAT.md", &manifest)
	if changed {
		t.Error("should not adopt modified legacy file")
	}
	if _, ok := manifest.Files["HEARTBEAT.md"]; ok {
		t.Error("modified legacy file should not be in manifest")
	}
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

func readJSON(t *testing.T, path string) map[string]any {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("readJSON: %v", err)
	}
	var m map[string]any
	if err := json.Unmarshal(data, &m); err != nil {
		t.Fatalf("readJSON: invalid JSON in %s: %v", path, err)
	}
	return m
}

func toJSON(v any) string {
	b, _ := json.Marshal(v)
	return string(b)
}

func assertMapsEqual(t *testing.T, got, want map[string]any) {
	t.Helper()
	gotJSON := toJSON(got)
	wantJSON := toJSON(want)
	if gotJSON != wantJSON {
		t.Errorf("map mismatch:\n  got:  %s\n  want: %s", gotJSON, wantJSON)
	}
}

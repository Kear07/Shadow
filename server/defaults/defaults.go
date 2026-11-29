// Package defaults provides the default workspace files that are seeded
// into the user's data directory (~/.shadow/) on first run.
//
// The .md and .json files in this directory are embedded into the binary
// at compile time via go:embed, so the ghost-server binary is fully
// self-contained — no external file tree needed.
//
// Both root-level files (.md) and skills use a manifest-based update
// system: a .defaults-manifest.json tracks file hashes. On app updates,
// files the user hasn't edited are automatically updated to the new
// version. User-edited files are never overwritten.
package defaults

import (
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"encoding/json"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
)

//go:embed *.md *.json
var files embed.FS

// skills embeds the entire skills directory recursively.
// Files starting with '.' or '_' are excluded by Go's embed rules,
// so .defaults-manifest.json (written at runtime) is never embedded.
//
//go:embed skills
var skillFiles embed.FS

// managedFiles lists root-level files that are managed by the manifest
// system. On updates, unmodified files are silently updated; user-edited
// files are left untouched.
var managedFiles = []string{
	"HEARTBEAT.md",
}

// legacyFiles lists root-level files that were previously managed but are no
// longer used. They are silently removed on Init to keep the data dir clean.
// NOTE: AGENTS.md, IDENTITY.md, SOUL.md, TOOLS.md and MEMORY.md are USER DATA
// and must NEVER be listed here. They are seeded by the system prompt, not by
// the defaults system, and contain user customizations.
var legacyFiles = []string{}
// NOT managed by the manifest hash system.
var specialFiles = []string{
	"opencode.json",
}

// defaultsManifestFile is a hidden file that tracks which files were
// seeded by the defaults system and their SHA-256 hashes, enabling
// safe automatic updates.
const defaultsManifestFile = ".defaults-manifest.json"

// defaultsManifest tracks files managed by the defaults system.
type defaultsManifest struct {
	Files map[string]string `json:"files"` // relative path → "sha256:<hex>"
}

// Init seeds the data directory with the embedded default files and
// keeps them up-to-date across app versions.
//
// Root-level .md files and skills both use a manifest-based update
// system: on each Init call, embedded files are compared against their
// manifest hashes. Unmodified files are updated to the latest embedded
// version; user-edited files are left untouched.
//
// Special case: opencode.json uses key-level merge — missing keys are
// filled in from the embedded defaults so a partial file (e.g. created
// by the Electron plugin manager before bootstrap) gets all required
// fields. opencode.json is NOT managed by the manifest system because
// its merge logic is more granular.
func Init(dir string) error {
	// Ensure base directories exist.
	for _, sub := range []string{"", "memory", "skills"} {
		d := filepath.Join(dir, sub)
		if err := os.MkdirAll(d, 0o755); err != nil {
			return err
		}
	}

	// Seed and update managed root-level files via manifest.
	seedManagedFiles(dir)

	// Clean up legacy files that are no longer used.
	cleanLegacyFiles(dir)

	// Handle special files with custom logic.
	for _, name := range specialFiles {
		seedSpecialFile(dir, name)
	}

	// Seed and update default skills.
	seedDefaultSkills(filepath.Join(dir, "skills"))

	return nil
}

// cleanLegacyFiles removes files that are no longer managed and cleans
// their entries from the manifest. Errors are silently ignored — the
// files are inert and their removal is best-effort.
func cleanLegacyFiles(dir string) {
	manifestPath := filepath.Join(dir, defaultsManifestFile)
	manifest := loadManifest(manifestPath)
	changed := false

	for _, name := range legacyFiles {
		path := filepath.Join(dir, name)
		err := os.Remove(path)
		gone := err == nil || os.IsNotExist(err)
		if err == nil {
			slog.Info("removed legacy file", "file", name)
		}
		// Only clean manifest entry if the file is actually gone,
		// so we retry on next startup if removal failed (e.g. permission denied).
		if gone {
			if _, ok := manifest.Files[name]; ok {
				delete(manifest.Files, name)
				changed = true
			}
		}
	}

	if changed {
		saveManifest(manifestPath, &manifest)
	}
}

// seedManagedFiles seeds or updates all root-level managed files using
// the manifest-based hash comparison system.
func seedManagedFiles(dir string) {
	manifestPath := filepath.Join(dir, defaultsManifestFile)
	manifest := loadManifest(manifestPath)
	changed := false

	for _, name := range managedFiles {
		if seedDefaultFile(dir, name, &manifest) {
			changed = true
		}
	}

	if changed {
		saveManifest(manifestPath, &manifest)
	}
}

// seedDefaultFile seeds or updates a single root-level file using
// the manifest system. Returns true if the manifest was modified.
//
// Logic per file:
//   - Missing on disk → create it
//   - Exists, tracked in manifest, hash matches manifest → update if new embedded version
//   - Exists, tracked in manifest, hash differs from manifest → user edited, skip
//   - Exists, not tracked (legacy) → adopt if content matches embedded, else skip
func seedDefaultFile(dir, name string, manifest *defaultsManifest) bool {
	embeddedData, err := fs.ReadFile(files, name)
	if err != nil {
		slog.Error("embedded default missing", "file", name, "err", err)
		return false
	}
	embeddedHash := hashContent(embeddedData)
	dest := filepath.Join(dir, name)

	existingData, readErr := os.ReadFile(dest)
	if readErr != nil {
		// File doesn't exist on disk → create it.
		if err := os.WriteFile(dest, embeddedData, 0o644); err != nil {
			slog.Error("failed to seed default", "file", name, "err", err)
			return false
		}
		manifest.Files[name] = embeddedHash
		slog.Info("seeded default file", "file", dest)
		return true
	}

	// File exists on disk.
	existingHash := hashContent(existingData)
	previousHash, tracked := manifest.Files[name]

	if !tracked {
		// Legacy file (existed before manifest system) or user-created.
		// Adopt into manifest if content matches embedded version.
		if existingHash == embeddedHash {
			manifest.Files[name] = embeddedHash
			return true
		}
		slog.Debug("untracked default file differs from embedded, skipping", "file", name)
		return false
	}

	// File is tracked by manifest.
	if existingHash != previousHash {
		// User has modified this file since we last seeded/updated it.
		slog.Debug("default file modified by user, skipping update", "file", name)
		return false
	}

	// Content matches the manifest hash → user hasn't touched it.
	// Update to new embedded version if it changed.
	if embeddedHash != previousHash {
		if err := os.WriteFile(dest, embeddedData, 0o644); err != nil {
			slog.Error("failed to update default file", "file", name, "err", err)
			return false
		}
		manifest.Files[name] = embeddedHash
		slog.Info("updated default file", "file", name)
		return true
	}

	return false
}

// seedSpecialFile handles files with custom seeding logic (not manifest-managed).
func seedSpecialFile(dir, name string) {
	dest := filepath.Join(dir, name)

	if _, err := os.Stat(dest); err == nil {
		// File exists — apply custom merge for known types.
		if name == "opencode.json" {
			if err := mergeConfigDefaults(dest); err != nil {
				slog.Error("failed to merge config defaults", "file", name, "err", err)
			}
		}
		return
	}

	// File doesn't exist → seed from embedded.
	data, err := fs.ReadFile(files, name)
	if err != nil {
		slog.Error("embedded default missing", "file", name, "err", err)
		return
	}
	if err := os.WriteFile(dest, data, 0o644); err != nil {
		slog.Error("failed to seed default", "file", name, "err", err)
		return
	}
	slog.Info("seeded default file", "file", dest)
}

// discoverDefaultSkills returns the list of skill slugs found in the
// embedded filesystem. A valid skill is a directory under skills/ that
// contains a SKILL.md file.
func discoverDefaultSkills() []string {
	entries, err := fs.ReadDir(skillFiles, "skills")
	if err != nil {
		slog.Error("failed to read embedded skills dir", "err", err)
		return nil
	}
	var slugs []string
	for _, e := range entries {
		if !e.IsDir() {
			continue
		}
		if _, err := fs.Stat(skillFiles, "skills/"+e.Name()+"/SKILL.md"); err == nil {
			slugs = append(slugs, e.Name())
		}
	}
	return slugs
}

// seedDefaultSkills seeds and updates all embedded skills.
func seedDefaultSkills(skillsDir string) {
	for _, slug := range discoverDefaultSkills() {
		seedSkill(skillsDir, slug)
	}
}

// seedSkill seeds or updates a single skill's files. For each embedded file:
//   - Missing on disk → create it
//   - Exists, tracked in manifest, hash matches manifest → update if new embedded version
//   - Exists, tracked in manifest, hash differs from manifest → user edited, skip
//   - Exists, not tracked → adopt if content matches embedded, else skip
func seedSkill(skillsDir, slug string) {
	destDir := filepath.Join(skillsDir, slug)
	manifestPath := filepath.Join(destDir, defaultsManifestFile)
	embeddedRoot := "skills/" + slug

	// Collect all embedded files for this skill.
	embeddedFiles := listEmbeddedFiles(embeddedRoot)
	if len(embeddedFiles) == 0 {
		return
	}

	// Load existing manifest (empty if first run or legacy skill).
	manifest := loadManifest(manifestPath)

	// Ensure skill directory exists.
	if err := os.MkdirAll(destDir, 0o755); err != nil {
		slog.Error("failed to create skill dir", "skill", slug, "err", err)
		return
	}

	changed := false
	for _, relPath := range embeddedFiles {
		embeddedData, err := fs.ReadFile(skillFiles, embeddedRoot+"/"+relPath)
		if err != nil {
			slog.Error("failed to read embedded skill file", "skill", slug, "file", relPath, "err", err)
			continue
		}
		embeddedHash := hashContent(embeddedData)
		destFile := filepath.Join(destDir, filepath.FromSlash(relPath))

		existingData, readErr := os.ReadFile(destFile)
		if readErr != nil {
			// File doesn't exist on disk → create it.
			if err := os.MkdirAll(filepath.Dir(destFile), 0o755); err != nil {
				slog.Error("failed to create dir for skill file", "path", filepath.Dir(destFile), "err", err)
				continue
			}
			if err := os.WriteFile(destFile, embeddedData, 0o644); err != nil {
				slog.Error("failed to write skill file", "skill", slug, "file", relPath, "err", err)
				continue
			}
			manifest.Files[relPath] = embeddedHash
			changed = true
			slog.Info("seeded skill file", "skill", slug, "file", relPath)
			continue
		}

		// File exists on disk.
		existingHash := hashContent(existingData)
		previousHash, tracked := manifest.Files[relPath]

		if !tracked {
			// Legacy file or user-created. Adopt into manifest if content
			// already matches the embedded version (safe to manage going forward).
			if existingHash == embeddedHash {
				manifest.Files[relPath] = embeddedHash
				changed = true
			} else {
				slog.Debug("untracked skill file differs from default, skipping", "skill", slug, "file", relPath)
			}
			continue
		}

		// File is tracked by manifest.
		if existingHash != previousHash {
			// User has modified this file since we last seeded/updated it.
			slog.Debug("skill file modified by user, skipping update", "skill", slug, "file", relPath)
			continue
		}

		// Content matches the manifest hash → user hasn't touched it.
		// Update to new embedded version if it changed.
		if embeddedHash != previousHash {
			if err := os.WriteFile(destFile, embeddedData, 0o644); err != nil {
				slog.Error("failed to update skill file", "skill", slug, "file", relPath, "err", err)
				continue
			}
			manifest.Files[relPath] = embeddedHash
			changed = true
			slog.Info("updated default skill file", "skill", slug, "file", relPath)
		}
	}

	if changed {
		saveManifest(manifestPath, &manifest)
	}
}

// listEmbeddedFiles returns relative paths of all files under the given
// root in the embedded skill filesystem.
func listEmbeddedFiles(root string) []string {
	var result []string
	_ = fs.WalkDir(skillFiles, root, func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		rel := strings.TrimPrefix(path, root+"/")
		result = append(result, rel)
		return nil
	})
	return result
}

func loadManifest(path string) defaultsManifest {
	var m defaultsManifest
	if data, err := os.ReadFile(path); err == nil {
		_ = json.Unmarshal(data, &m)
	}
	if m.Files == nil {
		m.Files = make(map[string]string)
	}
	return m
}

func saveManifest(path string, m *defaultsManifest) {
	data, err := json.MarshalIndent(m, "", "  ")
	if err != nil {
		slog.Error("failed to marshal defaults manifest", "err", err)
		return
	}
	data = append(data, '\n')
	if err := os.WriteFile(path, data, 0o644); err != nil {
		slog.Error("failed to write defaults manifest", "path", path, "err", err)
	}
}

func hashContent(data []byte) string {
	h := sha256.Sum256(data)
	return "sha256:" + hex.EncodeToString(h[:])
}

// mergeConfigDefaults reads the existing opencode.json at dest, reads the
// embedded default, and fills in any top-level keys that are missing or
// empty in the existing file. For nested objects, it recurses so that
// sub-keys are also filled in. Existing values are never overwritten.
func mergeConfigDefaults(dest string) error {
	// Read existing file.
	existingData, err := os.ReadFile(dest)
	if err != nil {
		return err
	}
	var existing map[string]any
	if err := json.Unmarshal(existingData, &existing); err != nil {
		slog.Warn("existing config is not valid JSON, will be overwritten by defaults", "err", err)
		// If the existing file is not valid JSON, just seed the default.
		defaultData, _ := fs.ReadFile(files, "opencode.json")
		return os.WriteFile(dest, defaultData, 0o644)
	}

	// Read embedded defaults.
	defaultData, err := fs.ReadFile(files, "opencode.json")
	if err != nil {
		return err
	}
	var defaults map[string]any
	if err := json.Unmarshal(defaultData, &defaults); err != nil {
		return err
	}

	// Merge: fill in missing keys from defaults (existing values win).
	if mergeDefaults(existing, defaults) {
		// Something was added — write back.
		merged, err := json.MarshalIndent(existing, "", "  ")
		if err != nil {
			return err
		}
		merged = append(merged, '\n')
		if err := os.WriteFile(dest, merged, 0o644); err != nil {
			return err
		}
		slog.Info("merged missing defaults into existing config", "file", dest)
	} else {
		slog.Debug("existing config has all defaults, no merge needed", "file", dest)
	}

	return nil
}

// mergeDefaults recursively fills in keys from defaults that are missing
// in target. Returns true if any key was added.
func mergeDefaults(target, defaults map[string]any) bool {
	changed := false
	for key, defVal := range defaults {
		existingVal, exists := target[key]
		if !exists {
			// Key missing entirely — add the default.
			target[key] = defVal
			changed = true
			slog.Debug("merged missing config key", "key", key)
			continue
		}

		// Key exists — if both are objects, recurse to fill sub-keys.
		defMap, defIsMap := defVal.(map[string]any)
		existingMap, existingIsMap := existingVal.(map[string]any)
		if defIsMap && existingIsMap {
			if mergeDefaults(existingMap, defMap) {
				changed = true
			}
		}
		// Otherwise the existing value wins — never overwrite.
	}
	return changed
}

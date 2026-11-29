// Package agents provides agent preset management for the ghost-server.
//
// Presets are loaded from two sources (in order of priority):
//  1. Embedded defaults — bundled .md files shipped inside the binary
//  2. Disk overrides   — {dataDir}/agents/*.md (or *.json) for external/pipeline presets
//
// When the same role exists in both sources, the disk version wins.
package agents

import (
	"embed"
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
)

//go:embed presets/*.md
var embeddedPresets embed.FS

// AgentPreset represents a preset agent configuration.
type AgentPreset struct {
	Role         string         `json:"role"`
	Name         string         `json:"name"`
	Emoji        string         `json:"emoji,omitempty"`
	Avatar       string         `json:"avatar,omitempty"`
	Tone         string         `json:"tone,omitempty"`
	Summary      string         `json:"summary"`
	Behavior     string         `json:"behavior"`
	SkillSlugs   []string       `json:"skillSlugs,omitempty"`
	MemoryPolicy string         `json:"memoryPolicy,omitempty"`
	Sliders      map[string]int `json:"sliders,omitempty"`
}

// PresetStore holds agent presets loaded from embedded defaults + disk overrides.
type PresetStore struct {
	mu      sync.RWMutex
	presets []AgentPreset
	byRole  map[string]*AgentPreset
	dataDir string // e.g. ~/.shadow — disk overrides read from {dataDir}/agents/
}

// NewPresetStore creates a store that loads embedded presets, then overlays
// any files found in {dataDir}/agents/. Safe to pass "" for dataDir
// (embedded-only mode).
func NewPresetStore(dataDir string) *PresetStore {
	s := &PresetStore{dataDir: dataDir}
	s.load()
	return s
}

// GetAll returns all presets sorted by role.
func (s *PresetStore) GetAll() []AgentPreset {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]AgentPreset, len(s.presets))
	copy(out, s.presets)
	return out
}

// GetByRole returns a single preset by role, or nil if not found.
func (s *PresetStore) GetByRole(role string) *AgentPreset {
	s.mu.RLock()
	defer s.mu.RUnlock()
	p, ok := s.byRole[role]
	if !ok {
		return nil
	}
	cp := *p
	return &cp
}

// Reload re-reads presets from both sources. Useful after disk changes.
func (s *PresetStore) Reload() {
	s.load()
}

// ── internal ───────────────────────────────────────────────────────────────

func (s *PresetStore) load() {
	byRole := make(map[string]*AgentPreset)

	// 1. Embedded defaults (lowest priority)
	embedded := loadEmbedded()
	for i := range embedded {
		p := embedded[i]
		byRole[p.Role] = &p
	}

	// 2. Disk overrides (highest priority)
	if s.dataDir != "" {
		disk := loadFromDir(filepath.Join(s.dataDir, "agents"))
		for i := range disk {
			p := disk[i]
			if _, exists := byRole[p.Role]; exists {
				slog.Debug("disk preset overrides embedded", "role", p.Role)
			}
			byRole[p.Role] = &p
		}
	}

	// Build sorted slice
	presets := make([]AgentPreset, 0, len(byRole))
	for _, p := range byRole {
		presets = append(presets, *p)
	}
	sort.Slice(presets, func(i, j int) bool {
		return presets[i].Role < presets[j].Role
	})

	s.mu.Lock()
	s.presets = presets
	s.byRole = byRole
	s.mu.Unlock()

	slog.Info("agent presets loaded", "embedded", len(embedded), "total", len(presets))
}

// loadEmbedded reads all .md files from the compiled-in presets/ directory.
func loadEmbedded() []AgentPreset {
	entries, err := embeddedPresets.ReadDir("presets")
	if err != nil {
		slog.Warn("failed to read embedded presets", "err", err)
		return nil
	}

	var presets []AgentPreset
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		data, err := embeddedPresets.ReadFile("presets/" + e.Name())
		if err != nil {
			slog.Warn("failed to read embedded preset", "file", e.Name(), "err", err)
			continue
		}
		p, err := parsePresetFile(data, e.Name())
		if err != nil {
			slog.Warn("failed to parse embedded preset", "file", e.Name(), "err", err)
			continue
		}
		presets = append(presets, *p)
	}
	return presets
}

// loadFromDir reads all *.md and *.json files from a directory on disk.
// Returns nil (no error) if the directory doesn't exist.
func loadFromDir(dir string) []AgentPreset {
	entries, err := os.ReadDir(dir)
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		slog.Warn("failed to read preset directory", "dir", dir, "err", err)
		return nil
	}

	var presets []AgentPreset
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		name := e.Name()
		if !strings.HasSuffix(name, ".md") && !strings.HasSuffix(name, ".json") {
			continue
		}
		data, err := os.ReadFile(filepath.Join(dir, name))
		if err != nil {
			slog.Warn("failed to read disk preset", "file", name, "err", err)
			continue
		}
		p, err := parsePresetFile(data, name)
		if err != nil {
			slog.Warn("failed to parse disk preset", "file", name, "err", err)
			continue
		}
		presets = append(presets, *p)
	}
	return presets
}

// parsePresetFile dispatches to the correct parser based on file extension.
func parsePresetFile(data []byte, filename string) (*AgentPreset, error) {
	if strings.HasSuffix(filename, ".md") {
		return ParseAgentMarkdown(data)
	}
	return parsePresetJSON(data, filename)
}

// parsePresetJSON decodes a single preset from JSON bytes.
func parsePresetJSON(data []byte, filename string) (*AgentPreset, error) {
	var p AgentPreset
	if err := json.Unmarshal(data, &p); err != nil {
		return nil, fmt.Errorf("json decode %s: %w", filename, err)
	}
	if p.Role == "" {
		return nil, fmt.Errorf("%s: missing required field: role", filename)
	}
	if p.Name == "" {
		return nil, fmt.Errorf("%s: missing required field: name", filename)
	}
	return &p, nil
}

// Package cortex provides per-project persistent memory for the agent.
// It reads/writes a .shadow/cortex.json file in the project's working directory,
// giving the agent awareness of project-specific decisions, patterns, and context
// across sessions.
//
// Concurrency: Store is safe for concurrent use from multiple goroutines.
// Reads return defensive copies — callers can never mutate cached state.
package cortex

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"time"
)

const (
	// Dir is the project-local config directory.
	Dir = ".shadow"
	// File is the cortex state file within the project directory.
	File = "cortex.json"

	// MaxListSize caps the number of entries kept per list. Older entries
	// are trimmed (FIFO) when the limit is exceeded. This prevents both
	// unbounded growth on disk and prompt bloat.
	MaxListSize = 50
)

// Cortex holds the project-level knowledge graph.
type Cortex struct {
	Project     string   `json:"project"`               // project name (derived from directory)
	Decisions   []string `json:"decisions,omitempty"`   // architectural and technical decisions
	Patterns    []string `json:"patterns,omitempty"`    // code patterns, conventions observed
	Pending     []string `json:"pending,omitempty"`     // open items, TODOs, unresolved questions
	KeyFiles    []string `json:"keyFiles,omitempty"`    // important files the agent should know about
	Notes       []string `json:"notes,omitempty"`       // freeform observations
	LastUpdated string   `json:"lastUpdated,omitempty"` // ISO 8601 timestamp
}

// clone returns a deep copy. Used to hand a snapshot to callers without
// exposing the cached pointer (preventing data races and accidental mutation).
func (c *Cortex) clone() *Cortex {
	if c == nil {
		return nil
	}
	cp := &Cortex{
		Project:     c.Project,
		LastUpdated: c.LastUpdated,
	}
	cp.Decisions = append(cp.Decisions, c.Decisions...)
	cp.Patterns = append(cp.Patterns, c.Patterns...)
	cp.Pending = append(cp.Pending, c.Pending...)
	cp.KeyFiles = append(cp.KeyFiles, c.KeyFiles...)
	cp.Notes = append(cp.Notes, c.Notes...)
	return cp
}

// Store manages loading and saving the cortex for a working directory.
// All exported methods are safe for concurrent use.
type Store struct {
	mu     sync.RWMutex
	dir    string  // working directory
	cortex *Cortex // cached state — NEVER returned to callers directly; always clone
	loaded bool
}

// NewStore creates a Store bound to the given working directory.
func NewStore(workDir string) *Store {
	return &Store{dir: workDir}
}

// path returns the full path to the cortex file.
func (s *Store) path() string {
	return filepath.Join(s.dir, Dir, File)
}

// Load reads the cortex from disk. Returns an empty Cortex if the file
// doesn't exist. The returned value is a fresh clone — safe to mutate.
func (s *Store) Load() (*Cortex, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	data, err := os.ReadFile(s.path())
	if err != nil {
		if os.IsNotExist(err) {
			c := &Cortex{Project: filepath.Base(s.dir)}
			s.cortex = c
			s.loaded = true
			return c.clone(), nil
		}
		return nil, fmt.Errorf("read cortex: %w", err)
	}

	var c Cortex
	if err := json.Unmarshal(data, &c); err != nil {
		return nil, fmt.Errorf("parse cortex: %w", err)
	}
	if c.Project == "" {
		c.Project = filepath.Base(s.dir)
	}
	// Defensive: enforce caps even on stale on-disk data.
	c.Decisions = capList(c.Decisions, MaxListSize)
	c.Patterns = capList(c.Patterns, MaxListSize)
	c.Pending = capList(c.Pending, MaxListSize)
	c.KeyFiles = capList(c.KeyFiles, MaxListSize)
	c.Notes = capList(c.Notes, MaxListSize)

	s.cortex = &c
	s.loaded = true
	return c.clone(), nil
}

// Get returns a clone of the cached cortex, loading from disk if needed.
// Callers may mutate the returned value freely.
func (s *Store) Get() (*Cortex, error) {
	s.mu.RLock()
	if s.loaded && s.cortex != nil {
		c := s.cortex.clone()
		s.mu.RUnlock()
		return c, nil
	}
	s.mu.RUnlock()
	return s.Load()
}

// Save writes the cortex to disk, creating .shadow/ if needed.
// The given Cortex is normalized (project name, capped lists) before
// being persisted and cached.
func (s *Store) Save(c *Cortex) error {
	if c == nil {
		return fmt.Errorf("save: nil cortex")
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	// Work on a clone so callers can't observe normalization side effects.
	cp := c.clone()
	cp.LastUpdated = time.Now().UTC().Format(time.RFC3339)
	if cp.Project == "" {
		cp.Project = filepath.Base(s.dir)
	}
	// Apply caps on every persistence path — otherwise PUT /cortex
	// could plant unbounded payloads that explode the next prompt.
	cp.Decisions = capList(cp.Decisions, MaxListSize)
	cp.Patterns = capList(cp.Patterns, MaxListSize)
	cp.Pending = capList(cp.Pending, MaxListSize)
	cp.KeyFiles = capList(cp.KeyFiles, MaxListSize)
	cp.Notes = capList(cp.Notes, MaxListSize)

	dir := filepath.Join(s.dir, Dir)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return fmt.Errorf("create .shadow dir: %w", err)
	}

	data, err := json.MarshalIndent(cp, "", "  ")
	if err != nil {
		return fmt.Errorf("marshal cortex: %w", err)
	}

	if err := os.WriteFile(s.path(), data, 0o644); err != nil {
		return fmt.Errorf("write cortex: %w", err)
	}

	s.cortex = cp
	s.loaded = true
	return nil
}

// Update applies a partial update to the cortex (append-only for list fields,
// with explicit Remove* fields for deletions).
type Update struct {
	Decisions []string `json:"decisions,omitempty"`
	Patterns  []string `json:"patterns,omitempty"`
	Pending   []string `json:"pending,omitempty"`
	KeyFiles  []string `json:"keyFiles,omitempty"`
	Notes     []string `json:"notes,omitempty"`

	// Remove* fields delete entries by exact match.
	RemovePending   []string `json:"removePending,omitempty"`
	RemoveDecisions []string `json:"removeDecisions,omitempty"`
	RemovePatterns  []string `json:"removePatterns,omitempty"`
	RemoveKeyFiles  []string `json:"removeKeyFiles,omitempty"`
	RemoveNotes     []string `json:"removeNotes,omitempty"`
}

// IsEmpty reports whether the update has no fields set.
func (u Update) IsEmpty() bool {
	return len(u.Decisions) == 0 && len(u.Patterns) == 0 && len(u.Pending) == 0 &&
		len(u.KeyFiles) == 0 && len(u.Notes) == 0 &&
		len(u.RemovePending) == 0 && len(u.RemoveDecisions) == 0 &&
		len(u.RemovePatterns) == 0 && len(u.RemoveKeyFiles) == 0 && len(u.RemoveNotes) == 0
}

// Apply merges an Update into the cortex and saves. Returns a clone of the
// resulting cortex. Held under the write lock for the whole operation —
// concurrent Apply calls serialize, and concurrent reads see consistent state.
func (s *Store) Apply(u Update) (*Cortex, error) {
	s.mu.Lock()
	defer s.mu.Unlock()

	// Resolve current state under the same lock used for Save.
	cur := s.cortex
	if !s.loaded || cur == nil {
		// Best-effort load. If file doesn't exist, start fresh.
		data, err := os.ReadFile(s.path())
		if err != nil {
			if !os.IsNotExist(err) {
				return nil, fmt.Errorf("read cortex: %w", err)
			}
			cur = &Cortex{Project: filepath.Base(s.dir)}
		} else {
			var c Cortex
			if err := json.Unmarshal(data, &c); err != nil {
				return nil, fmt.Errorf("parse cortex: %w", err)
			}
			if c.Project == "" {
				c.Project = filepath.Base(s.dir)
			}
			cur = &c
		}
		s.cortex = cur
		s.loaded = true
	}

	// Work on a clone so failure leaves cached state intact.
	c := cur.clone()

	c.Decisions = appendUnique(c.Decisions, u.Decisions...)
	c.Patterns = appendUnique(c.Patterns, u.Patterns...)
	c.Pending = appendUnique(c.Pending, u.Pending...)
	c.KeyFiles = appendUnique(c.KeyFiles, u.KeyFiles...)
	c.Notes = appendUnique(c.Notes, u.Notes...)

	c.Pending = removeItems(c.Pending, u.RemovePending)
	c.Decisions = removeItems(c.Decisions, u.RemoveDecisions)
	c.Patterns = removeItems(c.Patterns, u.RemovePatterns)
	c.KeyFiles = removeItems(c.KeyFiles, u.RemoveKeyFiles)
	c.Notes = removeItems(c.Notes, u.RemoveNotes)

	c.Decisions = capList(c.Decisions, MaxListSize)
	c.Patterns = capList(c.Patterns, MaxListSize)
	c.Pending = capList(c.Pending, MaxListSize)
	c.KeyFiles = capList(c.KeyFiles, MaxListSize)
	c.Notes = capList(c.Notes, MaxListSize)

	c.LastUpdated = time.Now().UTC().Format(time.RFC3339)
	if c.Project == "" {
		c.Project = filepath.Base(s.dir)
	}

	dir := filepath.Join(s.dir, Dir)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, fmt.Errorf("create .shadow dir: %w", err)
	}
	data, err := json.MarshalIndent(c, "", "  ")
	if err != nil {
		return nil, fmt.Errorf("marshal cortex: %w", err)
	}
	if err := os.WriteFile(s.path(), data, 0o644); err != nil {
		return nil, fmt.Errorf("write cortex: %w", err)
	}

	s.cortex = c
	return c.clone(), nil
}

// FormatForPrompt returns the cortex as a human-readable string for system
// prompt injection. Empty cortices return "" so the prompt template can skip
// the section entirely.
func (c *Cortex) FormatForPrompt() string {
	if c == nil || (len(c.Decisions) == 0 && len(c.Patterns) == 0 &&
		len(c.Pending) == 0 && len(c.KeyFiles) == 0 && len(c.Notes) == 0) {
		return ""
	}

	var b []byte
	b = append(b, fmt.Sprintf("\n<project-cortex project=%q>\n", c.Project)...)

	if len(c.Decisions) > 0 {
		b = append(b, "Decisions:\n"...)
		for _, d := range c.Decisions {
			b = append(b, fmt.Sprintf("- %s\n", d)...)
		}
	}
	if len(c.Patterns) > 0 {
		b = append(b, "Patterns:\n"...)
		for _, p := range c.Patterns {
			b = append(b, fmt.Sprintf("- %s\n", p)...)
		}
	}
	if len(c.Pending) > 0 {
		b = append(b, "Pending:\n"...)
		for _, p := range c.Pending {
			b = append(b, fmt.Sprintf("- %s\n", p)...)
		}
	}
	if len(c.KeyFiles) > 0 {
		b = append(b, "Key files:\n"...)
		for _, f := range c.KeyFiles {
			b = append(b, fmt.Sprintf("- %s\n", f)...)
		}
	}
	if len(c.Notes) > 0 {
		b = append(b, "Notes:\n"...)
		for _, n := range c.Notes {
			b = append(b, fmt.Sprintf("- %s\n", n)...)
		}
	}

	b = append(b, "</project-cortex>\n"...)
	return string(b)
}

// FormatForPrompt loads the cortex from disk and returns it formatted for
// system prompt injection. Implements engine.CortexReader.
// The lock is held only for the read; formatting works on a clone.
func (s *Store) FormatForPrompt() string {
	c, err := s.Get()
	if err != nil || c == nil {
		return ""
	}
	return c.FormatForPrompt()
}

// IsEmpty reports whether the cortex has no entries.
// Implements engine.CortexPopulator.
func (s *Store) IsEmpty() bool {
	c, err := s.Get()
	if err != nil || c == nil {
		return true
	}
	return len(c.Decisions) == 0 && len(c.Patterns) == 0 &&
		len(c.Pending) == 0 && len(c.KeyFiles) == 0 && len(c.Notes) == 0
}

// SeedAutoPopulate appends auto-detected stack info to the cortex (deduped)
// and saves. Used by the engine's first-session auto-populate path.
// Implements engine.CortexPopulator.
//
// Renamed from ApplyUpdate to free that method name for the agent-facing
// tool interface (which has a different signature: removePending instead of
// keyFiles). Same name with conflicting semantics caused silent integration
// bugs before.
func (s *Store) SeedAutoPopulate(decisions, patterns, notes, keyFiles []string) error {
	_, err := s.Apply(Update{
		Decisions: decisions,
		Patterns:  patterns,
		Notes:     notes,
		KeyFiles:  keyFiles,
	})
	return err
}

// ApplyUpdate is the agent-facing update method invoked by the cortex_update
// tool. The signature matches tool.CortexUpdater. Implements that interface.
func (s *Store) ApplyUpdate(decisions, patterns, notes, removePending []string) error {
	_, err := s.Apply(Update{
		Decisions:     decisions,
		Patterns:      patterns,
		Notes:         notes,
		RemovePending: removePending,
	})
	return err
}

// ── helpers ───────────────────────────────────────────────────────────

func appendUnique(slice []string, items ...string) []string {
	existing := make(map[string]bool, len(slice))
	for _, s := range slice {
		existing[s] = true
	}
	for _, item := range items {
		if item != "" && !existing[item] {
			slice = append(slice, item)
			existing[item] = true
		}
	}
	return slice
}

// removeItems filters out entries that match the remove set by exact match.
func removeItems(slice, remove []string) []string {
	if len(remove) == 0 {
		return slice
	}
	set := make(map[string]bool, len(remove))
	for _, r := range remove {
		set[r] = true
	}
	filtered := make([]string, 0, len(slice))
	for _, s := range slice {
		if !set[s] {
			filtered = append(filtered, s)
		}
	}
	return filtered
}

// capList trims a list to at most max entries, keeping the most recent (tail).
func capList(slice []string, max int) []string {
	if len(slice) <= max {
		return slice
	}
	return slice[len(slice)-max:]
}

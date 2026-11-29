// Package skills provides skill management for the ghost-server.
package skills

import (
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"github.com/kear07/ghost-server/internal/httputil"
)

// RegistrySkill mirrors the S3 registry entry for a skill.
type RegistrySkill struct {
	ID          string   `json:"id"` // same as slug
	Name        string   `json:"name"`
	Version     string   `json:"version"`
	Description string   `json:"description"`
	Author      string   `json:"author,omitempty"`
	Category    string   `json:"category,omitempty"`
	Tags        []string `json:"tags,omitempty"`
	Keywords    []string `json:"keywords,omitempty"`
	DownloadURL string   `json:"downloadUrl"`
}

// RegistryCache keeps an in-memory copy of the remote skills registry and
// periodically refreshes it. The engine reads from this cache to inject
// available-skill context into the system prompt without blocking on HTTP.
type RegistryCache struct {
	mu          sync.RWMutex
	skills      []RegistrySkill
	lastFetch   time.Time
	registryURL string
	mgr         *Manager // used to check installed skills
	interval    time.Duration
	stopCh      chan struct{}
	stopOnce    sync.Once

	// HTTPClient is exported so tests can inject a stub.
	HTTPClient *http.Client
}

// DefaultSkillsRegistryURL is the public S3 URL for the skills registry.
const DefaultSkillsRegistryURL = "" // configure via SHADOW_SKILLS_REGISTRY env

// DefaultSkillsRefreshInterval is how often the cache auto-refreshes.
const DefaultSkillsRefreshInterval = 30 * time.Minute

// fallbackSkillKeywords provides keyword hints for known skills when the S3
// registry entry does not include a "keywords" field.
var fallbackSkillKeywords = map[string][]string{
	"ui-ux-pro-max": {
		"ui", "ux", "design", "frontend", "css", "tailwind", "estilo",
		"layout", "responsivo", "acessibilidade", "paleta", "tipografia",
		"landing page", "dashboard", "glassmorphism", "dark mode",
	},
	"frontend-design": {
		"frontend", "html", "css", "website", "landing", "page",
		"component", "interface", "web", "design", "layout",
	},
	"skill-creator": {
		"skill", "criar skill", "nova skill", "create skill",
		"new skill", "skill.md", "package skill",
	},
}

// applyFallbackSkillKeywords fills in Keywords from fallbackSkillKeywords
// when the registry entry has none.
func applyFallbackSkillKeywords(skills []RegistrySkill) {
	for i := range skills {
		if len(skills[i].Keywords) == 0 {
			if kw, ok := fallbackSkillKeywords[skills[i].ID]; ok {
				skills[i].Keywords = kw
			}
		}
	}
}

// NewSkillsRegistryCache creates a cache that will fetch from registryURL.
// Pass "" for registryURL to use the default S3 URL.
func NewSkillsRegistryCache(mgr *Manager, registryURL string) *RegistryCache {
	if registryURL == "" {
		registryURL = DefaultSkillsRegistryURL
	}
	return &RegistryCache{
		registryURL: registryURL,
		mgr:         mgr,
		interval:    DefaultSkillsRefreshInterval,
		stopCh:      make(chan struct{}),
		HTTPClient:  httputil.NewClient(15 * time.Second),
	}
}

// Start does an initial fetch and then refreshes in the background.
func (c *RegistryCache) Start() {
	c.Refresh()
	go c.loop()
}

// Stop terminates the background refresh goroutine.
// Safe to call multiple times.
func (c *RegistryCache) Stop() {
	c.stopOnce.Do(func() {
		close(c.stopCh)
	})
}

func (c *RegistryCache) loop() {
	ticker := time.NewTicker(c.interval)
	defer ticker.Stop()
	for {
		select {
		case <-ticker.C:
			c.Refresh()
		case <-c.stopCh:
			return
		}
	}
}

// Refresh fetches the registry from the remote URL and updates the cache.
// On failure the previous cache is preserved.
func (c *RegistryCache) Refresh() {
	skills, err := c.fetchRemote()
	if err != nil {
		slog.Warn("skills registry refresh failed, keeping stale cache", "err", err)
		return
	}
	applyFallbackSkillKeywords(skills)
	c.mu.Lock()
	c.skills = skills
	c.lastFetch = time.Now()
	c.mu.Unlock()
	slog.Debug("skills registry refreshed", "count", len(skills))
}

func (c *RegistryCache) fetchRemote() ([]RegistrySkill, error) {
	if c.registryURL == "" {
		return nil, nil // no registry configured — silent skip
	}
	resp, err := c.HTTPClient.Get(c.registryURL)
	if err != nil {
		return nil, fmt.Errorf("fetch: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("HTTP %d from registry", resp.StatusCode)
	}

	body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return nil, fmt.Errorf("read body: %w", err)
	}

	// Support both flat array and {"skills": [...]} formats.
	var skills []RegistrySkill
	if err := json.Unmarshal(body, &skills); err != nil {
		var wrapped struct {
			Skills []RegistrySkill `json:"skills"`
		}
		if err2 := json.Unmarshal(body, &wrapped); err2 != nil {
			return nil, fmt.Errorf("invalid JSON (array: %v, wrapped: %v)", err, err2)
		}
		skills = wrapped.Skills
	}
	return skills, nil
}

// InstalledSkillSlugs returns the slugs of skills currently installed locally.
func (c *RegistryCache) InstalledSkillSlugs() map[string]bool {
	installed := make(map[string]bool)
	if c.mgr == nil {
		return installed
	}
	for _, s := range c.mgr.List() {
		installed[s.Slug] = true
	}
	return installed
}

// GetAvailable returns skills from the registry that are NOT installed locally.
// Only skills with a non-empty DownloadURL are included (installable).
func (c *RegistryCache) GetAvailable() []RegistrySkill {
	c.mu.RLock()
	all := c.skills
	c.mu.RUnlock()

	installed := c.InstalledSkillSlugs()

	var available []RegistrySkill
	for _, s := range all {
		if installed[s.ID] {
			continue
		}
		if s.DownloadURL == "" {
			continue
		}
		available = append(available, s)
	}
	return available
}

// GetByID returns a single registry skill by ID (slug), or nil if not found.
func (c *RegistryCache) GetByID(id string) *RegistrySkill {
	c.mu.RLock()
	defer c.mu.RUnlock()
	for _, s := range c.skills {
		if s.ID == id {
			cp := s
			return &cp
		}
	}
	return nil
}

// All returns every skill in the cache (installed or not).
func (c *RegistryCache) All() []RegistrySkill {
	c.mu.RLock()
	defer c.mu.RUnlock()
	out := make([]RegistrySkill, len(c.skills))
	copy(out, c.skills)
	return out
}

// LastFetch returns the time of the last successful fetch.
func (c *RegistryCache) LastFetch() time.Time {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.lastFetch
}

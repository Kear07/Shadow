// Package plugin provides shared plugin infrastructure for the ghost-server.
package plugin

import (
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/kear07/ghost-server/internal/httputil"
)

// stopOnce makes Stop() idempotent — safe to call multiple times.

// RegistryPlugin mirrors the S3 registry entry for a plugin.
type RegistryPlugin struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	Version     string   `json:"version"`
	Description string   `json:"description"`
	Author      string   `json:"author,omitempty"`
	DownloadURL string   `json:"downloadUrl"`
	Keywords    []string `json:"keywords,omitempty"`
}

// RegistryCache keeps an in-memory copy of the remote plugin registry and
// periodically refreshes it.  The engine reads from this cache to inject
// available-plugin context into the system prompt without blocking on HTTP.
type RegistryCache struct {
	mu          sync.RWMutex
	plugins     []RegistryPlugin
	lastFetch   time.Time
	registryURL string
	dataDir     string // ~/.shadow — used to discover locally-installed plugins
	interval    time.Duration
	stopCh      chan struct{}
	stopOnce    sync.Once

	// HTTPClient is exported so tests can inject a stub.
	HTTPClient *http.Client
}

// DefaultRegistryURL is the public S3 URL for the plugin registry.
const DefaultRegistryURL = "" // configure via SHADOW_PLUGIN_REGISTRY env

// DefaultRefreshInterval is how often the cache auto-refreshes.
const DefaultRefreshInterval = 30 * time.Minute

// fallbackKeywords provides keyword hints for known plugins when the S3
// registry entry does not include a "keywords" field.  These help the LLM
// proactively suggest plugins based on user messages.
var fallbackKeywords = map[string][]string{
	"hitmaker-preview": {
		"hit", "hitmaker", "hitbaker", "screen", "tela", "preview",
		"compilar", "component", "bloco", "executor", "template",
		"hit file", "projeto hit",
	},
	"shadow-plugin-link": {
		"link", "html", "upload", "deploy", "publicar", "hospedar",
		"página", "site", "publish", "share", "compartilhar",
		"hosting", "url pública",
	},
}

// applyFallbackKeywords fills in Keywords from fallbackKeywords when the
// registry entry has none.
func applyFallbackKeywords(plugins []RegistryPlugin) {
	for i := range plugins {
		if len(plugins[i].Keywords) == 0 {
			if kw, ok := fallbackKeywords[plugins[i].ID]; ok {
				plugins[i].Keywords = kw
			}
		}
	}
}

// NewRegistryCache creates a cache that will fetch from registryURL.
// Pass "" for registryURL to use the default S3 URL.
func NewRegistryCache(dataDir string, registryURL string) *RegistryCache {
	if registryURL == "" {
		registryURL = DefaultRegistryURL
	}
	return &RegistryCache{
		registryURL: registryURL,
		dataDir:     dataDir,
		interval:    DefaultRefreshInterval,
		stopCh:      make(chan struct{}),
		HTTPClient:  httputil.NewClient(15 * time.Second),
	}
}

// Start does an initial fetch and then refreshes in the background.
func (c *RegistryCache) Start() {
	c.Refresh() // best-effort initial fetch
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
	plugins, err := c.fetchRemote()
	if err != nil {
		slog.Warn("plugin registry refresh failed, keeping stale cache", "err", err)
		return
	}
	applyFallbackKeywords(plugins)
	c.mu.Lock()
	c.plugins = plugins
	c.lastFetch = time.Now()
	c.mu.Unlock()
	slog.Debug("plugin registry refreshed", "count", len(plugins))
}

func (c *RegistryCache) fetchRemote() ([]RegistryPlugin, error) {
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

	// Support both flat array and {"plugins": [...]} formats.
	var plugins []RegistryPlugin
	if err := json.Unmarshal(body, &plugins); err != nil {
		var wrapped struct {
			Plugins []RegistryPlugin `json:"plugins"`
		}
		if err2 := json.Unmarshal(body, &wrapped); err2 != nil {
			return nil, fmt.Errorf("invalid JSON (array: %v, wrapped: %v)", err, err2)
		}
		plugins = wrapped.Plugins
	}
	return plugins, nil
}

// InstalledPluginIDs returns the IDs of plugins currently installed locally.
func (c *RegistryCache) InstalledPluginIDs() map[string]bool {
	installed := make(map[string]bool)
	pluginsDir := filepath.Join(c.dataDir, "plugins")
	entries, err := os.ReadDir(pluginsDir)
	if err != nil {
		return installed
	}
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		data, err := os.ReadFile(filepath.Join(pluginsDir, entry.Name(), "plugin.json"))
		if err != nil {
			continue
		}
		var m struct {
			ID string `json:"id"`
		}
		if json.Unmarshal(data, &m) == nil && m.ID != "" {
			installed[m.ID] = true
		}
	}
	return installed
}

// GetAvailable returns plugins from the registry that are NOT installed locally.
// Only plugins with a non-empty DownloadURL are included (installable).
func (c *RegistryCache) GetAvailable() []RegistryPlugin {
	c.mu.RLock()
	all := c.plugins
	c.mu.RUnlock()

	installed := c.InstalledPluginIDs()

	var available []RegistryPlugin
	for _, p := range all {
		if installed[p.ID] {
			continue
		}
		if p.DownloadURL == "" {
			continue
		}
		available = append(available, p)
	}
	return available
}

// GetByID returns a single registry plugin by ID, or nil if not found.
func (c *RegistryCache) GetByID(id string) *RegistryPlugin {
	c.mu.RLock()
	defer c.mu.RUnlock()
	for _, p := range c.plugins {
		if p.ID == id {
			cp := p
			return &cp
		}
	}
	return nil
}

// All returns every plugin in the cache (installed or not).
func (c *RegistryCache) All() []RegistryPlugin {
	c.mu.RLock()
	defer c.mu.RUnlock()
	out := make([]RegistryPlugin, len(c.plugins))
	copy(out, c.plugins)
	return out
}

// LastFetch returns the time of the last successful fetch.
func (c *RegistryCache) LastFetch() time.Time {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.lastFetch
}

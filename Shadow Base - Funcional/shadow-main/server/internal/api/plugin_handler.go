package api

import (
	"archive/zip"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/kear07/ghost-server/internal/config"
	"github.com/kear07/ghost-server/internal/httputil"
	"github.com/kear07/ghost-server/internal/telemetry"
)

const maxPluginZipSize = 100 << 20 // 100 MB

// PluginManifest is a minimal representation of plugin.json for the REST API.
type PluginManifest struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Version     string `json:"version"`
	Description string `json:"description"`
	Author      string `json:"author,omitempty"`
	RenderMode  string `json:"renderMode"`
	HasMCP      bool   `json:"hasMcp"`
	Entry       string `json:"entry,omitempty"`
}

// PluginEvent is a message sent from a plugin's MCP server to the host.
type PluginEvent struct {
	Event     string          `json:"event"`
	Data      json.RawMessage `json:"data"`
	Timestamp time.Time       `json:"timestamp"`
}

// PluginEventBus holds per-plugin event channels for SSE delivery.
type PluginEventBus struct {
	mu          sync.RWMutex
	subscribers map[string][]chan PluginEvent // pluginID → slice of SSE channels
}

// NewPluginEventBus creates a new event bus.
func NewPluginEventBus() *PluginEventBus {
	return &PluginEventBus{
		subscribers: make(map[string][]chan PluginEvent),
	}
}

// Subscribe creates a channel that receives events for a specific plugin.
func (b *PluginEventBus) Subscribe(pluginID string) chan PluginEvent {
	b.mu.Lock()
	defer b.mu.Unlock()
	ch := make(chan PluginEvent, 16) // buffered to avoid blocking
	b.subscribers[pluginID] = append(b.subscribers[pluginID], ch)
	log.Printf("[PluginEventBus] Subscribe %q — now %d subscribers", pluginID, len(b.subscribers[pluginID]))
	return ch
}

// Unsubscribe removes a channel from a plugin's subscriber list.
func (b *PluginEventBus) Unsubscribe(pluginID string, ch chan PluginEvent) {
	b.mu.Lock()
	defer b.mu.Unlock()
	subs := b.subscribers[pluginID]
	for i, s := range subs {
		if s == ch {
			b.subscribers[pluginID] = append(subs[:i], subs[i+1:]...)
			close(ch)
			log.Printf("[PluginEventBus] Unsubscribe %q — now %d subscribers", pluginID, len(b.subscribers[pluginID]))
			return
		}
	}
}

// Publish sends an event to all subscribers of a plugin.
func (b *PluginEventBus) Publish(pluginID string, event PluginEvent) {
	b.mu.RLock()
	defer b.mu.RUnlock()
	subs := b.subscribers[pluginID]
	log.Printf("[PluginEventBus] Publish %q event=%q to %d subscribers", pluginID, event.Event, len(subs))
	delivered := 0
	for _, ch := range subs {
		select {
		case ch <- event:
			delivered++
		default:
			log.Printf("[PluginEventBus] DROPPED event %q for slow subscriber of %q", event.Event, pluginID)
		}
	}
	log.Printf("[PluginEventBus] Delivered %d/%d for %q", delivered, len(subs), pluginID)
}

// SubscriberCount returns how many active SSE subscribers exist for a plugin.
func (b *PluginEventBus) SubscriberCount(pluginID string) int {
	b.mu.RLock()
	defer b.mu.RUnlock()
	return len(b.subscribers[pluginID])
}

// handleListPlugins returns all discovered plugins from ~/.shadow/plugins/.
func handleListPlugins(dir string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		pluginsDir := filepath.Join(dir, "plugins")

		entries, err := os.ReadDir(pluginsDir)
		if err != nil {
			// If dir doesn't exist, return empty list
			if os.IsNotExist(err) {
				w.Header().Set("Content-Type", "application/json")
				fmt.Fprint(w, "[]")
				return
			}
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}

		var plugins []PluginManifest

		for _, entry := range entries {
			if !entry.IsDir() {
				continue
			}

			manifestPath := filepath.Join(pluginsDir, entry.Name(), "plugin.json")
			data, err := os.ReadFile(manifestPath)
			if err != nil {
				continue // skip dirs without plugin.json
			}

			var raw struct {
				ID          string `json:"id"`
				Name        string `json:"name"`
				Version     string `json:"version"`
				Description string `json:"description"`
				Author      string `json:"author"`
				RenderMode  string `json:"renderMode"`
				Entry       string `json:"entry"`
				MCP         *struct {
					Entry string `json:"entry"`
				} `json:"mcp"`
			}

			if err := json.Unmarshal(data, &raw); err != nil {
				continue
			}

			if raw.ID == "" || raw.Name == "" {
				continue
			}

			plugins = append(plugins, PluginManifest{
				ID:          raw.ID,
				Name:        raw.Name,
				Version:     raw.Version,
				Description: raw.Description,
				Author:      raw.Author,
				RenderMode:  raw.RenderMode,
				HasMCP:      raw.MCP != nil && raw.MCP.Entry != "",
				Entry:       raw.Entry,
			})
		}

		if plugins == nil {
			plugins = []PluginManifest{}
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(plugins)
	}
}

// handleGetPluginConfig returns the current plugin tracking from config.
func handleGetPluginConfig(cm *ConfigManager) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		cfg := cm.Get()
		plugins := cfg.Plugins
		if plugins == nil {
			plugins = map[string]config.PluginRef{}
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(plugins)
	}
}

// handleRegisterPlugin registers or updates a plugin reference in the config.
func handleRegisterPlugin(cm *ConfigManager, tc *telemetry.Collector) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		pluginID := r.PathValue("id")
		if pluginID == "" {
			http.Error(w, "plugin ID required", http.StatusBadRequest)
			return
		}

		// Sanitize plugin ID
		pluginID = strings.TrimSpace(pluginID)
		if strings.ContainsAny(pluginID, "/\\..") {
			http.Error(w, "invalid plugin ID", http.StatusBadRequest)
			return
		}

		var ref config.PluginRef
		if err := json.NewDecoder(r.Body).Decode(&ref); err != nil {
			http.Error(w, "invalid JSON body", http.StatusBadRequest)
			return
		}

		cfg := cm.Get()
		if cfg.Plugins == nil {
			cfg.Plugins = map[string]config.PluginRef{}
		}
		cfg.Plugins[pluginID] = ref

		if err := cm.Replace(cfg); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}

		if tc != nil {
			tc.TrackLog(telemetry.LogEvent{
				Message:    telemetry.EventPluginToggled,
				Severity:   telemetry.SeverityInfo,
				Module:     "api",
				Attributes: map[string]string{"plugin": pluginID, "action": "registered"},
			})
			tc.Count("feature.plugin.register", 1, map[string]string{"plugin": pluginID})
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(ref)
	}
}

// handleUnregisterPlugin removes a plugin reference from the config.
func handleUnregisterPlugin(cm *ConfigManager, tc *telemetry.Collector) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		pluginID := r.PathValue("id")
		if pluginID == "" {
			http.Error(w, "plugin ID required", http.StatusBadRequest)
			return
		}

		cfg := cm.Get()
		if cfg.Plugins != nil {
			delete(cfg.Plugins, pluginID)
		}

		if err := cm.Replace(cfg); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}

		if tc != nil {
			tc.TrackLog(telemetry.LogEvent{
				Message:    telemetry.EventPluginToggled,
				Severity:   telemetry.SeverityInfo,
				Module:     "api",
				Attributes: map[string]string{"plugin": pluginID, "action": "unregistered"},
			})
			tc.Count("feature.plugin.unregister", 1, map[string]string{"plugin": pluginID})
		}

		w.WriteHeader(http.StatusNoContent)
	}
}

// handleInstallPlugin installs a plugin from a .zip file upload or a remote URL.
//
//   - Multipart form with "file" field → direct zip upload
//   - JSON body with "url" field → downloads the zip from URL
//
// The zip must contain a valid plugin.json either at the root or inside a
// single top-level directory. The plugin is extracted to ~/.shadow/plugins/{id}/.
//
//	POST /plugins/install
func handleInstallPlugin(dir string, tc *telemetry.Collector) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		pluginsDir := filepath.Join(dir, "plugins")

		ct := r.Header.Get("Content-Type")

		var zipPath string
		var cleanup func()
		var streaming bool // true when using NDJSON streaming (URL download)

		switch {
		case strings.HasPrefix(ct, "multipart/form-data"):
			// ── File upload ─────────────────────────────────────────
			r.Body = http.MaxBytesReader(w, r.Body, maxPluginZipSize)

			file, _, err := r.FormFile("file")
			if err != nil {
				http.Error(w, "file field required", http.StatusBadRequest)
				return
			}
			defer file.Close()

			tmp, err := os.CreateTemp("", "shadow-plugin-*.zip")
			if err != nil {
				http.Error(w, "failed to create temp file", http.StatusInternalServerError)
				return
			}
			cleanup = func() { os.Remove(tmp.Name()) }

			if _, err := io.Copy(tmp, file); err != nil {
				tmp.Close()
				cleanup()
				http.Error(w, "failed to read uploaded file", http.StatusBadRequest)
				return
			}
			tmp.Close()
			zipPath = tmp.Name()

		case strings.HasPrefix(ct, "application/json"):
			// ── URL download (with streaming progress) ─────────────
			var body struct {
				URL string `json:"url"`
			}
			if err := json.NewDecoder(r.Body).Decode(&body); err != nil || body.URL == "" {
				http.Error(w, `{"error":"url field required"}`, http.StatusBadRequest)
				return
			}

			// Basic URL validation
			if !strings.HasPrefix(body.URL, "http://") && !strings.HasPrefix(body.URL, "https://") {
				http.Error(w, `{"error":"invalid URL scheme"}`, http.StatusBadRequest)
				return
			}
			client := httputil.NewClient(120 * time.Second)
			resp, err := client.Get(body.URL)
			if err != nil {
				http.Error(w, fmt.Sprintf(`{"error":"download failed: %s"}`, err.Error()), http.StatusBadGateway)
				return
			}
			defer resp.Body.Close()

			if resp.StatusCode != http.StatusOK {
				http.Error(w, fmt.Sprintf(`{"error":"download returned HTTP %d"}`, resp.StatusCode), http.StatusBadGateway)
				return
			}

			// Start streaming NDJSON so the client gets real-time progress.
			// Each line is a JSON object terminated by \n.
			// Progress lines: {"progress":{"downloaded":N,"total":M,"percent":P}}
			// Final line:     {"manifest":{...},"installed":true}
			w.Header().Set("Content-Type", "application/x-ndjson")
			w.Header().Set("X-Content-Type-Options", "nosniff")
			flusher, canFlush := w.(http.Flusher)
			streaming = true

			totalSize := resp.ContentLength // -1 if unknown
			tmp, err := os.CreateTemp("", "shadow-plugin-*.zip")
			if err != nil {
				fmt.Fprintf(w, `{"error":"failed to create temp file"}`+"\n")
				return
			}
			cleanup = func() { os.Remove(tmp.Name()) }

			limited := io.LimitReader(resp.Body, maxPluginZipSize+1)
			buf := make([]byte, 64*1024) // 64KB read buffer
			var downloaded int64
			lastReport := time.Now()

			for {
				nr, readErr := limited.Read(buf)
				if nr > 0 {
					if _, writeErr := tmp.Write(buf[:nr]); writeErr != nil {
						tmp.Close()
						cleanup()
						fmt.Fprintf(w, `{"error":"failed to write temp file"}`+"\n")
						return
					}
					downloaded += int64(nr)

					// Report progress at most every 100ms (avoids flooding)
					if time.Since(lastReport) >= 100*time.Millisecond || readErr != nil {
						pct := 0
						if totalSize > 0 {
							pct = int(downloaded * 100 / totalSize)
						}
						fmt.Fprintf(w, `{"progress":{"downloaded":%d,"total":%d,"percent":%d}}`+"\n", downloaded, totalSize, pct)
						if canFlush {
							flusher.Flush()
						}
						lastReport = time.Now()
					}
				}
				if readErr == io.EOF {
					break
				}
				if readErr != nil {
					tmp.Close()
					cleanup()
					fmt.Fprintf(w, `{"error":"download interrupted"}`+"\n")
					return
				}
			}
			tmp.Close()

			if downloaded > maxPluginZipSize {
				cleanup()
				fmt.Fprintf(w, `{"error":"file exceeds 100MB limit"}`+"\n")
				return
			}
			zipPath = tmp.Name()

		default:
			http.Error(w, `{"error":"content-type must be multipart/form-data or application/json"}`, http.StatusUnsupportedMediaType)
			return
		}

		defer cleanup()

		// ── Validate & extract zip ──────────────────────────────────

		manifest, err := installPluginFromZip(zipPath, pluginsDir)
		if err != nil {
			if streaming {
				fmt.Fprintf(w, `{"error":%q}`+"\n", err.Error())
				return
			}
			status := http.StatusBadRequest
			if strings.Contains(err.Error(), "path traversal") {
				status = http.StatusForbidden
			}
			http.Error(w, fmt.Sprintf(`{"error":%q}`, err.Error()), status)
			return
		}

		result, _ := json.Marshal(map[string]any{
			"manifest":  manifest,
			"installed": true,
		})

		if tc != nil {
			tc.TrackLog(telemetry.LogEvent{
				Message:    telemetry.EventPluginToggled,
				Severity:   telemetry.SeverityInfo,
				Module:     "api",
				Attributes: map[string]string{"plugin": manifest.ID, "action": "installed"},
			})
			tc.Count("feature.plugin.install", 1, map[string]string{"plugin": manifest.ID})
		}

		if streaming {
			// Final line of the NDJSON stream
			w.Write(result)
			w.Write([]byte("\n"))
		} else {
			w.Header().Set("Content-Type", "application/json")
			w.Write(result)
			w.Write([]byte("\n"))
		}
	}
}

// installPluginFromZip validates the zip, locates plugin.json, and extracts
// the contents to pluginsDir/{id}/. Returns the parsed manifest.
func installPluginFromZip(zipPath, pluginsDir string) (*PluginManifest, error) {
	zr, err := zip.OpenReader(zipPath)
	if err != nil {
		return nil, fmt.Errorf("invalid zip file: %w", err)
	}
	defer zr.Close()

	// ── Security: scan all entries first ────────────────────────────
	for _, f := range zr.File {
		if strings.Contains(f.Name, "..") {
			return nil, fmt.Errorf("path traversal detected in zip entry: %s", f.Name)
		}
		if f.FileInfo().Mode()&os.ModeSymlink != 0 {
			return nil, fmt.Errorf("symlinks not allowed in zip: %s", f.Name)
		}
	}

	// ── Find plugin.json (root or inside one top-level dir) ────────
	var manifestEntry *zip.File
	var prefix string // empty = root, "dirname/" = nested

	for _, f := range zr.File {
		name := f.Name
		if name == "plugin.json" {
			manifestEntry = f
			prefix = ""
			break
		}
		// Check for single top-level dir pattern: "dirname/plugin.json"
		parts := strings.SplitN(name, "/", 3)
		if len(parts) == 2 && parts[1] == "plugin.json" {
			manifestEntry = f
			prefix = parts[0] + "/"
			break
		}
	}

	if manifestEntry == nil {
		return nil, fmt.Errorf("plugin.json not found in zip (expected at root or inside a single directory)")
	}

	// ── Parse manifest ─────────────────────────────────────────────
	mf, err := manifestEntry.Open()
	if err != nil {
		return nil, fmt.Errorf("failed to open plugin.json: %w", err)
	}
	defer mf.Close()

	var rawManifest struct {
		ID          string `json:"id"`
		Name        string `json:"name"`
		Version     string `json:"version"`
		Description string `json:"description"`
		Author      string `json:"author"`
		RenderMode  string `json:"renderMode"`
		MCP         *struct {
			Entry string `json:"entry"`
		} `json:"mcp"`
	}
	if err := json.NewDecoder(mf).Decode(&rawManifest); err != nil {
		return nil, fmt.Errorf("invalid plugin.json: %w", err)
	}
	if rawManifest.ID == "" || rawManifest.Name == "" {
		return nil, fmt.Errorf("plugin.json must have id and name fields")
	}

	// Validate ID (no special chars)
	if strings.ContainsAny(rawManifest.ID, `/\..`) {
		return nil, fmt.Errorf("invalid plugin id: %q", rawManifest.ID)
	}

	manifest := &PluginManifest{
		ID:          rawManifest.ID,
		Name:        rawManifest.Name,
		Version:     rawManifest.Version,
		Description: rawManifest.Description,
		Author:      rawManifest.Author,
		RenderMode:  rawManifest.RenderMode,
		HasMCP:      rawManifest.MCP != nil && rawManifest.MCP.Entry != "",
	}

	// ── Extract to destination ─────────────────────────────────────
	destDir := filepath.Join(pluginsDir, rawManifest.ID)

	// Remove old installation if it exists
	if _, err := os.Stat(destDir); err == nil {
		if err := os.RemoveAll(destDir); err != nil {
			return nil, fmt.Errorf("failed to remove existing plugin: %w", err)
		}
	}

	if err := os.MkdirAll(destDir, 0o755); err != nil {
		return nil, fmt.Errorf("failed to create plugin dir: %w", err)
	}

	for _, f := range zr.File {
		name := f.Name

		// Strip the prefix if plugin.json was inside a subdir
		if prefix != "" {
			if !strings.HasPrefix(name, prefix) {
				continue // skip files outside the plugin directory
			}
			name = strings.TrimPrefix(name, prefix)
		}

		if name == "" {
			continue
		}

		target := filepath.Join(destDir, name)

		// Double-check resolved path is within destDir (belt + suspenders)
		resolved, err := filepath.Abs(target)
		if err != nil || !strings.HasPrefix(resolved, filepath.Clean(destDir)+string(os.PathSeparator)) {
			// Skip the destDir itself
			if resolved != filepath.Clean(destDir) {
				continue
			}
		}

		if f.FileInfo().IsDir() {
			os.MkdirAll(target, 0o755)
			continue
		}

		// Ensure parent dir exists
		os.MkdirAll(filepath.Dir(target), 0o755)

		src, err := f.Open()
		if err != nil {
			return nil, fmt.Errorf("failed to read %s from zip: %w", f.Name, err)
		}

		dst, err := os.OpenFile(target, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, f.Mode())
		if err != nil {
			src.Close()
			return nil, fmt.Errorf("failed to create %s: %w", name, err)
		}

		_, copyErr := io.Copy(dst, src)
		src.Close()
		dst.Close()
		if copyErr != nil {
			return nil, fmt.Errorf("failed to write %s: %w", name, copyErr)
		}
	}

	return manifest, nil
}

// handleGetPlugin returns a single plugin manifest by ID.
//
//	GET /plugins/{id}
func handleGetPlugin(dir string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		pluginID := r.PathValue("id")
		if pluginID == "" {
			http.Error(w, "plugin ID required", http.StatusBadRequest)
			return
		}

		// Sanitize plugin ID
		pluginID = strings.TrimSpace(pluginID)
		if strings.ContainsAny(pluginID, "/\\..") {
			http.Error(w, "invalid plugin ID", http.StatusBadRequest)
			return
		}

		manifestPath := filepath.Join(dir, "plugins", pluginID, "plugin.json")
		data, err := os.ReadFile(manifestPath)
		if err != nil {
			if os.IsNotExist(err) {
				http.Error(w, "plugin not found", http.StatusNotFound)
				return
			}
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}

		var raw struct {
			ID          string `json:"id"`
			Name        string `json:"name"`
			Version     string `json:"version"`
			Description string `json:"description"`
			Author      string `json:"author"`
			RenderMode  string `json:"renderMode"`
			Entry       string `json:"entry"`
			MCP         *struct {
				Entry string `json:"entry"`
			} `json:"mcp"`
		}

		if err := json.Unmarshal(data, &raw); err != nil {
			http.Error(w, "invalid plugin.json", http.StatusInternalServerError)
			return
		}

		manifest := PluginManifest{
			ID:          raw.ID,
			Name:        raw.Name,
			Version:     raw.Version,
			Description: raw.Description,
			Author:      raw.Author,
			RenderMode:  raw.RenderMode,
			HasMCP:      raw.MCP != nil && raw.MCP.Entry != "",
			Entry:       raw.Entry,
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(manifest)
	}
}

// handleUpdatePluginSettings saves arbitrary settings JSON for a plugin.
//
//	PUT /plugins/{id}/settings
func handleUpdatePluginSettings(dir string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		pluginID := r.PathValue("id")
		if pluginID == "" {
			http.Error(w, "plugin ID required", http.StatusBadRequest)
			return
		}

		// Sanitize plugin ID
		pluginID = strings.TrimSpace(pluginID)
		if strings.ContainsAny(pluginID, "/\\..") {
			http.Error(w, "invalid plugin ID", http.StatusBadRequest)
			return
		}

		pluginDir := filepath.Join(dir, "plugins", pluginID)
		if _, err := os.Stat(pluginDir); os.IsNotExist(err) {
			http.Error(w, "plugin not found", http.StatusNotFound)
			return
		}

		var settings map[string]any
		if err := json.NewDecoder(r.Body).Decode(&settings); err != nil {
			http.Error(w, "invalid JSON body", http.StatusBadRequest)
			return
		}

		data, err := json.MarshalIndent(settings, "", "  ")
		if err != nil {
			http.Error(w, "failed to marshal settings", http.StatusInternalServerError)
			return
		}

		settingsPath := filepath.Join(pluginDir, "settings.json")
		if err := os.WriteFile(settingsPath, data, 0o644); err != nil {
			http.Error(w, "failed to write settings", http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		w.Write(data)
	}
}

// handleDeletePlugin removes a plugin directory entirely.
//
//	DELETE /plugins/{id}
func handleDeletePlugin(dir string, tc *telemetry.Collector) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		pluginID := r.PathValue("id")
		if pluginID == "" {
			http.Error(w, "plugin ID required", http.StatusBadRequest)
			return
		}

		// Sanitize plugin ID
		pluginID = strings.TrimSpace(pluginID)
		if strings.ContainsAny(pluginID, "/\\..") {
			http.Error(w, "invalid plugin ID", http.StatusBadRequest)
			return
		}

		pluginDir := filepath.Join(dir, "plugins", pluginID)
		if _, err := os.Stat(pluginDir); os.IsNotExist(err) {
			http.Error(w, "plugin not found", http.StatusNotFound)
			return
		}

		if err := os.RemoveAll(pluginDir); err != nil {
			log.Printf("[plugins] failed to delete %q: %v", pluginDir, err)
			http.Error(w, fmt.Sprintf("failed to delete plugin: %v", err), http.StatusInternalServerError)
			return
		}

		if tc != nil {
			tc.TrackLog(telemetry.LogEvent{
				Message:    telemetry.EventPluginToggled,
				Severity:   telemetry.SeverityInfo,
				Module:     "api",
				Attributes: map[string]string{"plugin": pluginID, "action": "deleted"},
			})
			tc.Count("feature.plugin.delete", 1, map[string]string{"plugin": pluginID})
		}

		w.WriteHeader(http.StatusNoContent)
	}
}

// ── Plugin Registry (S3-backed) ─────────────────────────────────────────────

// pluginRegistryURL is a var (not const) so tests can override it with a fake server.
var pluginRegistryURL = "" // configure via SHADOW_PLUGIN_REGISTRY env

// RegistryPlugin represents a plugin available in the remote registry.
type RegistryPlugin struct {
	ID          string       `json:"id"`
	Name        string       `json:"name"`
	Version     string       `json:"version"`
	Description string       `json:"description"`
	Author      string       `json:"author,omitempty"`
	DownloadURL string       `json:"downloadUrl"`
	Size        FlexibleSize `json:"size,omitempty"`
	Changelog   string       `json:"changelog,omitempty"`
	UpdatedAt   string       `json:"updatedAt,omitempty"`
}

// FlexibleSize handles JSON size fields that may be a number (bytes) or a
// human-readable string like "81M". It always stores bytes as int64.
type FlexibleSize int64

func (fs *FlexibleSize) UnmarshalJSON(data []byte) error {
	// Try number first
	var n int64
	if err := json.Unmarshal(data, &n); err == nil {
		*fs = FlexibleSize(n)
		return nil
	}
	// Fall back to string (ignore parse errors — treat as 0)
	var s string
	if err := json.Unmarshal(data, &s); err == nil {
		*fs = 0 // string like "81M" — we don't need exact bytes from it
		return nil
	}
	return nil
}

func (fs FlexibleSize) MarshalJSON() ([]byte, error) {
	return json.Marshal(int64(fs))
}

// handlePluginRegistry fetches the remote plugin registry and annotates each
// entry with install/update status based on locally installed plugins.
//
//	GET /plugins/registry
func handlePluginRegistry(dir string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		// No registry configured — return empty list
		if pluginRegistryURL == "" {
			if v := os.Getenv("SHADOW_PLUGIN_REGISTRY"); v != "" {
				pluginRegistryURL = v
			} else {
				writeJSON(w, http.StatusOK, []RegistryPlugin{})
				return
			}
		}
		client := httputil.NewClient(15 * time.Second)
		resp, err := client.Get(pluginRegistryURL)
		if err != nil {
			log.Printf("[plugins] registry fetch failed: %v", err)
			http.Error(w, `{"error":"failed to fetch plugin registry"}`, http.StatusBadGateway)
			return
		}
		defer resp.Body.Close()

		if resp.StatusCode != http.StatusOK {
			log.Printf("[plugins] registry returned HTTP %d", resp.StatusCode)
			http.Error(w, fmt.Sprintf(`{"error":"registry returned HTTP %d"}`, resp.StatusCode), resp.StatusCode)
			return
		}

		body, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20)) // 1MB max
		if err != nil {
			http.Error(w, `{"error":"failed to read registry"}`, http.StatusBadGateway)
			return
		}

		var registry []RegistryPlugin
		if err := json.Unmarshal(body, &registry); err != nil {
			// Fallback: try wrapped format {"plugins": [...]}
			var wrapped struct {
				Plugins []RegistryPlugin `json:"plugins"`
			}
			if err2 := json.Unmarshal(body, &wrapped); err2 != nil {
				log.Printf("[plugins] invalid registry JSON (array: %v, wrapped: %v)", err, err2)
				http.Error(w, `{"error":"invalid registry format"}`, http.StatusBadGateway)
				return
			}
			registry = wrapped.Plugins
		}

		// Build a map of locally installed plugins for quick lookup
		installed := make(map[string]string) // id → version
		pluginsDir := filepath.Join(dir, "plugins")
		if entries, err := os.ReadDir(pluginsDir); err == nil {
			for _, entry := range entries {
				if !entry.IsDir() {
					continue
				}
				data, err := os.ReadFile(filepath.Join(pluginsDir, entry.Name(), "plugin.json"))
				if err != nil {
					continue
				}
				var m struct {
					ID      string `json:"id"`
					Version string `json:"version"`
				}
				if json.Unmarshal(data, &m) == nil && m.ID != "" {
					installed[m.ID] = m.Version
				}
			}
		}

		// Annotate each registry entry
		type AnnotatedPlugin struct {
			RegistryPlugin
			Installed        bool   `json:"installed"`
			InstalledVersion string `json:"installedVersion,omitempty"`
			UpdateAvailable  bool   `json:"updateAvailable"`
		}

		result := make([]AnnotatedPlugin, 0, len(registry))
		for _, rp := range registry {
			ap := AnnotatedPlugin{RegistryPlugin: rp}
			if localVer, ok := installed[rp.ID]; ok {
				ap.Installed = true
				ap.InstalledVersion = localVer
				ap.UpdateAvailable = localVer != rp.Version
			}
			result = append(result, ap)
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(result)
	}
}

// handlePluginEvent receives events from a plugin's MCP server and publishes
// them to SSE subscribers. MCP servers call this endpoint when they need to
// notify the host (e.g., preview ready, compilation errors).
//
//	POST /plugins/{id}/event
//	Body: {"event": "preview-ready", "data": {...}}
func handlePluginEvent(bus *PluginEventBus) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		pluginID := r.PathValue("id")
		if pluginID == "" {
			http.Error(w, "plugin ID required", http.StatusBadRequest)
			return
		}

		var payload struct {
			Event string          `json:"event"`
			Data  json.RawMessage `json:"data"`
		}
		if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
			http.Error(w, "invalid JSON body", http.StatusBadRequest)
			return
		}
		if payload.Event == "" {
			http.Error(w, "event name required", http.StatusBadRequest)
			return
		}

		log.Printf("[handlePluginEvent] POST from %q event=%q data=%d bytes, subscribers=%d",
			pluginID, payload.Event, len(payload.Data), bus.SubscriberCount(pluginID))

		bus.Publish(pluginID, PluginEvent{
			Event:     payload.Event,
			Data:      payload.Data,
			Timestamp: time.Now(),
		})

		w.Header().Set("Content-Type", "application/json")
		fmt.Fprint(w, `{"ok":true}`)
	}
}

// handlePluginEvents streams plugin events via SSE. The Electron PluginHost
// subscribes to this endpoint to relay events to plugin windows/sidebars.
//
//	GET /plugins/{id}/events
func handlePluginEvents(bus *PluginEventBus) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		pluginID := r.PathValue("id")
		if pluginID == "" {
			http.Error(w, "plugin ID required", http.StatusBadRequest)
			return
		}

		flusher, ok := w.(http.Flusher)
		if !ok {
			http.Error(w, "streaming not supported", http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("Connection", "keep-alive")

		ch := bus.Subscribe(pluginID)
		defer bus.Unsubscribe(pluginID, ch)

		// Send initial connected event
		fmt.Fprintf(w, "event: connected\ndata: {\"pluginId\":%q}\n\n", pluginID)
		flusher.Flush()

		ctx := r.Context()
		keepAlive := time.NewTicker(30 * time.Second)
		defer keepAlive.Stop()

		for {
			select {
			case <-ctx.Done():
				return
			case evt, ok := <-ch:
				if !ok {
					return
				}
				data, _ := json.Marshal(evt)
				fmt.Fprintf(w, "event: plugin-event\ndata: %s\n\n", data)
				flusher.Flush()
			case <-keepAlive.C:
				fmt.Fprint(w, ": keepalive\n\n")
				flusher.Flush()
			}
		}
	}
}

// handlePluginDebug returns debug info about plugin SSE subscribers.
//
//	GET /plugins/{id}/debug
func handlePluginDebug(bus *PluginEventBus) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		pluginID := r.PathValue("id")
		if pluginID == "" {
			http.Error(w, "plugin ID required", http.StatusBadRequest)
			return
		}

		bus.mu.RLock()
		allSubs := make(map[string]int)
		for id, subs := range bus.subscribers {
			allSubs[id] = len(subs)
		}
		bus.mu.RUnlock()

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{
			"pluginId":       pluginID,
			"subscribers":    bus.SubscriberCount(pluginID),
			"allSubscribers": allSubs,
		})
	}
}

// handlePluginStatic serves static files from a plugin's directory.
// Only files inside the plugin dir are served (path traversal is blocked).
//
//	GET /plugins/{id}/static/{path...}
func handlePluginStatic(dir string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		pluginID := r.PathValue("id")
		if pluginID == "" {
			http.Error(w, "plugin ID required", http.StatusBadRequest)
			return
		}

		// Sanitize plugin ID — reject slashes, backslashes and dots
		pluginID = strings.TrimSpace(pluginID)
		if strings.ContainsAny(pluginID, "/\\..") {
			http.Error(w, "invalid plugin ID", http.StatusBadRequest)
			return
		}

		// Get file path from the wildcard portion of the URL.
		// The route is registered as GET /plugins/{id}/static/{path...}
		filePath := r.PathValue("path")
		if filePath == "" {
			http.Error(w, "file path required", http.StatusBadRequest)
			return
		}

		// Resolve the plugin root and the requested file.
		pluginRoot := filepath.Join(dir, "plugins", pluginID)

		// Clean the requested path and ensure it doesn't escape the plugin dir.
		// filepath.Clean removes ".." but we double-check with a prefix test.
		cleanPath := filepath.Clean(filePath)
		if strings.HasPrefix(cleanPath, "..") || filepath.IsAbs(cleanPath) {
			http.Error(w, "invalid path", http.StatusBadRequest)
			return
		}

		fullPath := filepath.Join(pluginRoot, cleanPath)

		// Final safety check: resolved path must be inside pluginRoot.
		if !strings.HasPrefix(fullPath, pluginRoot+string(filepath.Separator)) && fullPath != pluginRoot {
			http.Error(w, "path traversal denied", http.StatusForbidden)
			return
		}

		// Verify plugin exists (has plugin.json).
		if _, err := os.Stat(filepath.Join(pluginRoot, "plugin.json")); os.IsNotExist(err) {
			http.Error(w, "plugin not found", http.StatusNotFound)
			return
		}

		// Serve the file.
		info, err := os.Stat(fullPath)
		if err != nil {
			if os.IsNotExist(err) {
				http.Error(w, "file not found", http.StatusNotFound)
				return
			}
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		if info.IsDir() {
			http.Error(w, "cannot serve directory", http.StatusBadRequest)
			return
		}

		// Set MIME type from extension and serve.
		// We use http.ServeContent instead of http.ServeFile to avoid
		// Go's built-in redirect that strips /index.html from URLs.
		f, err := os.Open(fullPath)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		defer f.Close()

		http.ServeContent(w, r, filepath.Base(fullPath), info.ModTime(), f)
	}
}

// ---------------------------------------------------------------------------
// GET /plugins/session-context
// ---------------------------------------------------------------------------

// PluginSessionContext is the session context exposed to plugins.
type PluginSessionContext struct {
	SessionID        *string `json:"sessionId"`
	SessionTitle     *string `json:"sessionTitle"`
	IsBusy           bool    `json:"isBusy"`
	WorkingDirectory string  `json:"workingDirectory"`
}

// handlePluginSessionContext returns the current active session context for plugins.
// Plugins call this to know which session is active and whether it's busy.
func handlePluginSessionContext(tracker *PluginSessionTracker) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx := PluginSessionContext{}

		if tracker != nil {
			sid, title, busy, workDir := tracker.Get()
			if sid != "" {
				ctx.SessionID = &sid
				ctx.SessionTitle = &title
			}
			ctx.IsBusy = busy
			ctx.WorkingDirectory = workDir
		}

		writeJSON(w, http.StatusOK, ctx)
	}
}

// handleUpdatePluginSessionContext updates the tracked session context (called by frontend).
func handleUpdatePluginSessionContext(tracker *PluginSessionTracker) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if tracker == nil {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		var req struct {
			SessionID        string `json:"sessionId"`
			SessionTitle     string `json:"sessionTitle"`
			IsBusy           bool   `json:"isBusy"`
			WorkingDirectory string `json:"workingDirectory"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			respondError(w, http.StatusBadRequest, "invalid request body")
			return
		}
		tracker.Update(req.SessionID, req.SessionTitle, req.IsBusy, req.WorkingDirectory)
		w.WriteHeader(http.StatusNoContent)
	}
}

// ---------------------------------------------------------------------------
// GET /plugins/user-info
// ---------------------------------------------------------------------------

// PluginUserInfo is the user info exposed to plugins.
type PluginUserInfo struct {
	Name     string `json:"name"`
	Email    string `json:"email"`
	Username string `json:"username"`
	OS       string `json:"os"`
	Arch     string `json:"arch"`
}

// handlePluginUserInfo returns user profile info for plugins.
func handlePluginUserInfo(ps ProfileStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		info := PluginUserInfo{}

		if ps != nil {
			if profile, err := ps.GetProfile(); err == nil && profile != nil {
				info.Name = profile.Name
				info.Email = profile.Email
				info.Username = profile.Username
				info.OS = profile.OS
				info.Arch = profile.Arch
			}
		}

		writeJSON(w, http.StatusOK, info)
	}
}

// isInternalHost returns true if hostname resolves to a private/loopback address.
// Used to prevent SSRF in plugin download URLs.
func isInternalHost(hostname string) bool {
	private := []string{
		"localhost", "127.", "0.0.0.0", "::1",
		"10.", "172.16.", "172.17.", "172.18.", "172.19.", "172.20.",
		"172.21.", "172.22.", "172.23.", "172.24.", "172.25.", "172.26.",
		"172.27.", "172.28.", "172.29.", "172.30.", "172.31.", "172.32.",
		"192.168.", "169.254.",
	}
	for _, prefix := range private {
		if strings.HasPrefix(hostname, prefix) {
			return true
		}
	}
	return false
}

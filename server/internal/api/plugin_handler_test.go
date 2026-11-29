package api

import (
	"archive/zip"
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/kear07/ghost-server/internal/config"
	"github.com/kear07/ghost-server/internal/testutil"
)

// ---------------------------------------------------------------------------
// TestHandleListPlugins
// ---------------------------------------------------------------------------

func TestHandleListPlugins(t *testing.T) {
	// writeManifest is a helper that creates <dir>/plugins/<name>/plugin.json.
	writeManifest := func(t *testing.T, dir, name, content string) {
		t.Helper()
		pluginDir := filepath.Join(dir, "plugins", name)
		if err := os.MkdirAll(pluginDir, 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(pluginDir, "plugin.json"), []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	t.Run("plugins dir does not exist returns empty array", func(t *testing.T) {
		dir := t.TempDir() // no "plugins" subdir created
		handler := handleListPlugins(dir)

		rr := httptest.NewRecorder()
		req := httptest.NewRequest("GET", "/plugins", nil)
		handler.ServeHTTP(rr, req)

		if rr.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
		}
		if got := strings.TrimSpace(rr.Body.String()); got != "[]" {
			t.Errorf("body = %q, want %q", got, "[]")
		}
	})

	t.Run("empty plugins dir returns empty array", func(t *testing.T) {
		dir := t.TempDir()
		if err := os.MkdirAll(filepath.Join(dir, "plugins"), 0o755); err != nil {
			t.Fatal(err)
		}

		handler := handleListPlugins(dir)
		rr := httptest.NewRecorder()
		req := httptest.NewRequest("GET", "/plugins", nil)
		handler.ServeHTTP(rr, req)

		if rr.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
		}
		if got := strings.TrimSpace(rr.Body.String()); got != "[]" {
			t.Errorf("body = %q, want %q", got, "[]")
		}
	})

	t.Run("single valid plugin", func(t *testing.T) {
		dir := t.TempDir()
		writeManifest(t, dir, "my-plugin", `{
			"id": "my-plugin",
			"name": "My Plugin",
			"version": "1.0.0",
			"description": "A test plugin",
			"author": "Ghost",
			"renderMode": "iframe"
		}`)

		handler := handleListPlugins(dir)
		rr := httptest.NewRecorder()
		req := httptest.NewRequest("GET", "/plugins", nil)
		handler.ServeHTTP(rr, req)

		if rr.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
		}

		var plugins []PluginManifest
		if err := json.Unmarshal(rr.Body.Bytes(), &plugins); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		if len(plugins) != 1 {
			t.Fatalf("len(plugins) = %d, want 1", len(plugins))
		}

		p := plugins[0]
		if p.ID != "my-plugin" {
			t.Errorf("ID = %q, want %q", p.ID, "my-plugin")
		}
		if p.Name != "My Plugin" {
			t.Errorf("Name = %q, want %q", p.Name, "My Plugin")
		}
		if p.Version != testPluginVersion {
			t.Errorf("Version = %q, want %q", p.Version, testPluginVersion)
		}
		if p.Description != "A test plugin" {
			t.Errorf("Description = %q, want %q", p.Description, "A test plugin")
		}
		if p.Author != "Ghost" {
			t.Errorf("Author = %q, want %q", p.Author, "Ghost")
		}
		if p.RenderMode != "iframe" {
			t.Errorf("RenderMode = %q, want %q", p.RenderMode, "iframe")
		}
		if p.HasMCP {
			t.Error("HasMCP = true, want false")
		}
	})

	t.Run("plugin with MCP entry sets hasMcp true", func(t *testing.T) {
		dir := t.TempDir()
		writeManifest(t, dir, "mcp-plugin", `{
			"id": "mcp-plugin",
			"name": "MCP Plugin",
			"version": "2.0.0",
			"description": "Has MCP",
			"renderMode": "sidebar",
			"mcp": {"entry": "server.js"}
		}`)

		handler := handleListPlugins(dir)
		rr := httptest.NewRecorder()
		req := httptest.NewRequest("GET", "/plugins", nil)
		handler.ServeHTTP(rr, req)

		var plugins []PluginManifest
		if err := json.Unmarshal(rr.Body.Bytes(), &plugins); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		if len(plugins) != 1 {
			t.Fatalf("len(plugins) = %d, want 1", len(plugins))
		}
		if !plugins[0].HasMCP {
			t.Error("HasMCP = false, want true")
		}
	})

	t.Run("plugin with empty MCP entry sets hasMcp false", func(t *testing.T) {
		dir := t.TempDir()
		writeManifest(t, dir, "empty-mcp", `{
			"id": "empty-mcp",
			"name": "Empty MCP",
			"version": "1.0.0",
			"description": "MCP with no entry",
			"renderMode": "panel",
			"mcp": {"entry": ""}
		}`)

		handler := handleListPlugins(dir)
		rr := httptest.NewRecorder()
		req := httptest.NewRequest("GET", "/plugins", nil)
		handler.ServeHTTP(rr, req)

		var plugins []PluginManifest
		if err := json.Unmarshal(rr.Body.Bytes(), &plugins); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		if len(plugins) != 1 {
			t.Fatalf("len(plugins) = %d, want 1", len(plugins))
		}
		if plugins[0].HasMCP {
			t.Error("HasMCP = true, want false (empty entry)")
		}
	})

	t.Run("plugin entry field is returned", func(t *testing.T) {
		dir := t.TempDir()
		writeManifest(t, dir, "ui-plugin", `{
			"id": "ui-plugin",
			"name": "UI Plugin",
			"version": "1.0.0",
			"renderMode": "sidebar",
			"entry": "dist/index.html"
		}`)

		handler := handleListPlugins(dir)
		rr := httptest.NewRecorder()
		req := httptest.NewRequest("GET", "/plugins", nil)
		handler.ServeHTTP(rr, req)

		var plugins []PluginManifest
		if err := json.Unmarshal(rr.Body.Bytes(), &plugins); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		if len(plugins) != 1 {
			t.Fatalf("len(plugins) = %d, want 1", len(plugins))
		}
		if plugins[0].Entry != "dist/index.html" {
			t.Errorf("Entry = %q, want %q", plugins[0].Entry, "dist/index.html")
		}
	})

	t.Run("skips plugins missing ID or Name", func(t *testing.T) {
		dir := t.TempDir()
		// No ID
		writeManifest(t, dir, "no-id", `{"name": "No ID Plugin", "version": "1.0.0"}`)
		// No Name
		writeManifest(t, dir, "no-name", `{"id": "no-name", "version": "1.0.0"}`)
		// Valid
		writeManifest(t, dir, "valid", `{"id": "valid", "name": "Valid Plugin", "version": "1.0.0"}`)

		handler := handleListPlugins(dir)
		rr := httptest.NewRecorder()
		req := httptest.NewRequest("GET", "/plugins", nil)
		handler.ServeHTTP(rr, req)

		var plugins []PluginManifest
		if err := json.Unmarshal(rr.Body.Bytes(), &plugins); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		if len(plugins) != 1 {
			t.Fatalf("len(plugins) = %d, want 1", len(plugins))
		}
		if plugins[0].ID != "valid" {
			t.Errorf("ID = %q, want %q", plugins[0].ID, "valid")
		}
	})

	t.Run("skips directories without plugin.json", func(t *testing.T) {
		dir := t.TempDir()
		// Dir without plugin.json
		if err := os.MkdirAll(filepath.Join(dir, "plugins", "no-manifest"), 0o755); err != nil {
			t.Fatal(err)
		}
		// Valid plugin
		writeManifest(t, dir, "good", `{"id": "good", "name": "Good Plugin", "version": "1.0.0"}`)

		handler := handleListPlugins(dir)
		rr := httptest.NewRecorder()
		req := httptest.NewRequest("GET", "/plugins", nil)
		handler.ServeHTTP(rr, req)

		var plugins []PluginManifest
		if err := json.Unmarshal(rr.Body.Bytes(), &plugins); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		if len(plugins) != 1 {
			t.Fatalf("len(plugins) = %d, want 1", len(plugins))
		}
		if plugins[0].ID != "good" {
			t.Errorf("ID = %q, want %q", plugins[0].ID, "good")
		}
	})

	t.Run("skips directories with invalid JSON", func(t *testing.T) {
		dir := t.TempDir()
		writeManifest(t, dir, "bad-json", `{not valid json!!!}`)
		writeManifest(t, dir, "valid", `{"id": "valid", "name": "Valid", "version": "1.0.0"}`)

		handler := handleListPlugins(dir)
		rr := httptest.NewRecorder()
		req := httptest.NewRequest("GET", "/plugins", nil)
		handler.ServeHTTP(rr, req)

		var plugins []PluginManifest
		if err := json.Unmarshal(rr.Body.Bytes(), &plugins); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		if len(plugins) != 1 {
			t.Fatalf("len(plugins) = %d, want 1", len(plugins))
		}
		if plugins[0].ID != "valid" {
			t.Errorf("ID = %q, want %q", plugins[0].ID, "valid")
		}
	})

	t.Run("skips regular files in plugins dir", func(t *testing.T) {
		dir := t.TempDir()
		pluginsDir := filepath.Join(dir, "plugins")
		if err := os.MkdirAll(pluginsDir, 0o755); err != nil {
			t.Fatal(err)
		}
		// Create a regular file (not a directory)
		if err := os.WriteFile(filepath.Join(pluginsDir, "README.md"), []byte("hi"), 0o644); err != nil {
			t.Fatal(err)
		}
		// Valid plugin
		writeManifest(t, dir, "valid", `{"id": "valid", "name": "Valid", "version": "1.0.0"}`)

		handler := handleListPlugins(dir)
		rr := httptest.NewRecorder()
		req := httptest.NewRequest("GET", "/plugins", nil)
		handler.ServeHTTP(rr, req)

		var plugins []PluginManifest
		if err := json.Unmarshal(rr.Body.Bytes(), &plugins); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		if len(plugins) != 1 {
			t.Fatalf("len(plugins) = %d, want 1", len(plugins))
		}
	})

	t.Run("multiple valid plugins returned", func(t *testing.T) {
		dir := t.TempDir()
		writeManifest(t, dir, "alpha", `{"id": "alpha", "name": "Alpha", "version": "1.0.0"}`)
		writeManifest(t, dir, "beta", `{"id": "beta", "name": "Beta", "version": "2.0.0", "mcp": {"entry": "index.js"}}`)

		handler := handleListPlugins(dir)
		rr := httptest.NewRecorder()
		req := httptest.NewRequest("GET", "/plugins", nil)
		handler.ServeHTTP(rr, req)

		var plugins []PluginManifest
		if err := json.Unmarshal(rr.Body.Bytes(), &plugins); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		if len(plugins) != 2 {
			t.Fatalf("len(plugins) = %d, want 2", len(plugins))
		}

		// Build a map for order-independent assertions
		byID := make(map[string]PluginManifest)
		for _, p := range plugins {
			byID[p.ID] = p
		}
		if _, ok := byID["alpha"]; !ok {
			t.Error("missing plugin 'alpha'")
		}
		if _, ok := byID["beta"]; !ok {
			t.Error("missing plugin 'beta'")
		}
		if !byID["beta"].HasMCP {
			t.Error("beta.HasMCP = false, want true")
		}
		if byID["alpha"].HasMCP {
			t.Error("alpha.HasMCP = true, want false")
		}
	})
}

// ---------------------------------------------------------------------------
// TestHandleGetPluginConfig
// ---------------------------------------------------------------------------

func TestHandleGetPluginConfig(t *testing.T) {
	t.Run("nil plugins returns empty object", func(t *testing.T) {
		dir := t.TempDir()
		cfg := &config.Config{Provider: "test"}
		cm := NewConfigManager(dir, cfg)

		handler := handleGetPluginConfig(cm)
		rr := httptest.NewRecorder()
		req := httptest.NewRequest("GET", "/plugins/config", nil)
		handler.ServeHTTP(rr, req)

		if rr.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
		}

		var plugins map[string]config.PluginRef
		if err := json.Unmarshal(rr.Body.Bytes(), &plugins); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		if len(plugins) != 0 {
			t.Errorf("len(plugins) = %d, want 0", len(plugins))
		}
	})

	t.Run("returns existing plugins from config", func(t *testing.T) {
		dir := t.TempDir()
		cfg := &config.Config{
			Provider: "test",
			Plugins: map[string]config.PluginRef{
				"my-plugin": {
					Name:    "My Plugin",
					Version: testPluginVersion,
					MCPKey:  "my-plugin-mcp",
					Enabled: true,
				},
				"other-plugin": {
					Name:    "Other",
					Version: "2.0.0",
					Enabled: false,
				},
			},
		}
		cm := NewConfigManager(dir, cfg)

		handler := handleGetPluginConfig(cm)
		rr := httptest.NewRecorder()
		req := httptest.NewRequest("GET", "/plugins/config", nil)
		handler.ServeHTTP(rr, req)

		if rr.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
		}

		var plugins map[string]config.PluginRef
		if err := json.Unmarshal(rr.Body.Bytes(), &plugins); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		if len(plugins) != 2 {
			t.Fatalf("len(plugins) = %d, want 2", len(plugins))
		}

		p, ok := plugins["my-plugin"]
		if !ok {
			t.Fatal("missing 'my-plugin'")
		}
		if p.Name != "My Plugin" {
			t.Errorf("Name = %q, want %q", p.Name, "My Plugin")
		}
		if !p.Enabled {
			t.Error("Enabled = false, want true")
		}
		if p.MCPKey != "my-plugin-mcp" {
			t.Errorf("MCPKey = %q, want %q", p.MCPKey, "my-plugin-mcp")
		}

		o, ok := plugins["other-plugin"]
		if !ok {
			t.Fatal("missing 'other-plugin'")
		}
		if o.Enabled {
			t.Error("other-plugin.Enabled = true, want false")
		}
	})

	t.Run("content type is application/json", func(t *testing.T) {
		dir := t.TempDir()
		cfg := &config.Config{Provider: "test"}
		cm := NewConfigManager(dir, cfg)

		handler := handleGetPluginConfig(cm)
		rr := httptest.NewRecorder()
		req := httptest.NewRequest("GET", "/plugins/config", nil)
		handler.ServeHTTP(rr, req)

		ct := rr.Header().Get("Content-Type")
		if ct != contentTypeJSON {
			t.Errorf("Content-Type = %q, want %q", ct, contentTypeJSON)
		}
	})
}

// ---------------------------------------------------------------------------
// TestHandleRegisterPlugin
// ---------------------------------------------------------------------------

func TestHandleRegisterPlugin(t *testing.T) {
	// newRegisterMux sets up a small mux for POST /plugins/{id}/register
	// so r.PathValue("id") works correctly.
	newRegisterMux := func(cm *ConfigManager) http.Handler {
		mux := http.NewServeMux()
		mux.HandleFunc("POST /plugins/{id}/register", handleRegisterPlugin(cm, nil))
		return mux
	}

	t.Run("register new plugin", func(t *testing.T) {
		dir := t.TempDir()
		cfg := &config.Config{Provider: "test"}
		cm := NewConfigManager(dir, cfg)
		mux := newRegisterMux(cm)

		body := `{"name":"Test Plugin","version":"1.0.0","enabled":true}`
		req := httptest.NewRequest("POST", "/plugins/test-plugin/register", strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		rr := httptest.NewRecorder()
		mux.ServeHTTP(rr, req)

		if rr.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d. Body: %s", rr.Code, http.StatusOK, rr.Body.String())
		}

		// Verify response body
		var ref config.PluginRef
		if err := json.Unmarshal(rr.Body.Bytes(), &ref); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		if ref.Name != "Test Plugin" {
			t.Errorf("Name = %q, want %q", ref.Name, "Test Plugin")
		}
		if ref.Version != testPluginVersion {
			t.Errorf("Version = %q, want %q", ref.Version, testPluginVersion)
		}
		if !ref.Enabled {
			t.Error("Enabled = false, want true")
		}

		// Verify persisted in ConfigManager
		got := cm.Get()
		if got.Plugins == nil {
			t.Fatal("Plugins is nil after register")
		}
		p, ok := got.Plugins["test-plugin"]
		if !ok {
			t.Fatal("plugin 'test-plugin' not found in config")
		}
		if p.Name != "Test Plugin" {
			t.Errorf("persisted Name = %q, want %q", p.Name, "Test Plugin")
		}
	})

	t.Run("register with mcpKey", func(t *testing.T) {
		dir := t.TempDir()
		cfg := &config.Config{Provider: "test"}
		cm := NewConfigManager(dir, cfg)
		mux := newRegisterMux(cm)

		body := `{"name":"MCP Plugin","version":"2.0.0","mcpKey":"mcp-key-123","enabled":true}`
		req := httptest.NewRequest("POST", "/plugins/mcp-plug/register", strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		rr := httptest.NewRecorder()
		mux.ServeHTTP(rr, req)

		if rr.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
		}

		got := cm.Get()
		p := got.Plugins["mcp-plug"]
		if p.MCPKey != "mcp-key-123" {
			t.Errorf("MCPKey = %q, want %q", p.MCPKey, "mcp-key-123")
		}
	})

	t.Run("register overwrites existing plugin", func(t *testing.T) {
		dir := t.TempDir()
		cfg := &config.Config{
			Provider: "test",
			Plugins: map[string]config.PluginRef{
				"existing": {Name: "Old", Version: "0.1.0", Enabled: false},
			},
		}
		cm := NewConfigManager(dir, cfg)
		mux := newRegisterMux(cm)

		body := `{"name":"New","version":"2.0.0","enabled":true}`
		req := httptest.NewRequest("POST", "/plugins/existing/register", strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		rr := httptest.NewRecorder()
		mux.ServeHTTP(rr, req)

		if rr.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
		}

		got := cm.Get()
		p := got.Plugins["existing"]
		if p.Name != "New" {
			t.Errorf("Name = %q, want %q", p.Name, "New")
		}
		if p.Version != "2.0.0" {
			t.Errorf("Version = %q, want %q", p.Version, "2.0.0")
		}
		if !p.Enabled {
			t.Error("Enabled = false, want true")
		}
	})

	t.Run("empty plugin ID returns 400", func(t *testing.T) {
		dir := t.TempDir()
		cfg := &config.Config{Provider: "test"}
		cm := NewConfigManager(dir, cfg)
		// Call handler directly — PathValue("id") will return ""
		handler := handleRegisterPlugin(cm, nil)

		body := testPluginBody
		req := httptest.NewRequest("POST", "/plugins//register", strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		rr := httptest.NewRecorder()
		handler.ServeHTTP(rr, req)

		if rr.Code != http.StatusBadRequest {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusBadRequest)
		}
	})

	t.Run("path traversal in ID returns 400", func(t *testing.T) {
		dir := t.TempDir()
		cfg := &config.Config{Provider: "test"}
		cm := NewConfigManager(dir, cfg)
		mux := newRegisterMux(cm)

		// Note: slash in ID causes 404 from the mux itself (path doesn't match),
		// so we only test cases that reach the handler's own validation.
		tests := []struct {
			name string
			id   string
		}{
			{"backslash", "bad\\id"},
			{"double dots", "..bad"},
			{"dots in middle", "bad..id"},
		}

		for _, tt := range tests {
			t.Run(tt.name, func(t *testing.T) {
				body := testPluginBody
				req := httptest.NewRequest("POST", "/plugins/"+tt.id+"/register", strings.NewReader(body))
				req.Header.Set("Content-Type", "application/json")
				rr := httptest.NewRecorder()
				mux.ServeHTTP(rr, req)

				if rr.Code != http.StatusBadRequest {
					t.Errorf("id=%q: status = %d, want %d", tt.id, rr.Code, http.StatusBadRequest)
				}
			})
		}
	})

	t.Run("slash in ID blocked by router returns 404", func(t *testing.T) {
		dir := t.TempDir()
		cfg := &config.Config{Provider: "test"}
		cm := NewConfigManager(dir, cfg)
		mux := newRegisterMux(cm)

		body := testPluginBody
		req := httptest.NewRequest("POST", "/plugins/bad/id/register", strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		rr := httptest.NewRecorder()
		mux.ServeHTTP(rr, req)

		// Slash makes the path not match the route pattern → 404
		if rr.Code != http.StatusNotFound {
			t.Errorf("status = %d, want %d", rr.Code, http.StatusNotFound)
		}
	})

	t.Run("invalid JSON body returns 400", func(t *testing.T) {
		dir := t.TempDir()
		cfg := &config.Config{Provider: "test"}
		cm := NewConfigManager(dir, cfg)
		mux := newRegisterMux(cm)

		req := httptest.NewRequest("POST", "/plugins/test-plugin/register", strings.NewReader("not json"))
		req.Header.Set("Content-Type", "application/json")
		rr := httptest.NewRecorder()
		mux.ServeHTTP(rr, req)

		if rr.Code != http.StatusBadRequest {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusBadRequest)
		}
		if !strings.Contains(rr.Body.String(), "invalid JSON body") {
			t.Errorf("body = %q, want to contain 'invalid JSON body'", rr.Body.String())
		}
	})

	t.Run("empty body returns 400", func(t *testing.T) {
		dir := t.TempDir()
		cfg := &config.Config{Provider: "test"}
		cm := NewConfigManager(dir, cfg)
		mux := newRegisterMux(cm)

		req := httptest.NewRequest("POST", "/plugins/test-plugin/register", strings.NewReader(""))
		req.Header.Set("Content-Type", "application/json")
		rr := httptest.NewRecorder()
		mux.ServeHTTP(rr, req)

		if rr.Code != http.StatusBadRequest {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusBadRequest)
		}
	})

	t.Run("content type is application/json on success", func(t *testing.T) {
		dir := t.TempDir()
		cfg := &config.Config{Provider: "test"}
		cm := NewConfigManager(dir, cfg)
		mux := newRegisterMux(cm)

		body := testPluginBody
		req := httptest.NewRequest("POST", "/plugins/ct-test/register", strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		rr := httptest.NewRecorder()
		mux.ServeHTTP(rr, req)

		ct := rr.Header().Get("Content-Type")
		if ct != contentTypeJSON {
			t.Errorf("Content-Type = %q, want %q", ct, contentTypeJSON)
		}
	})
}

// ---------------------------------------------------------------------------
// TestHandleUnregisterPlugin
// ---------------------------------------------------------------------------

func TestHandleUnregisterPlugin(t *testing.T) {
	// newUnregisterMux sets up a small mux for DELETE /plugins/{id}/register
	// so r.PathValue("id") works correctly.
	newUnregisterMux := func(cm *ConfigManager) http.Handler {
		mux := http.NewServeMux()
		mux.HandleFunc("DELETE /plugins/{id}/register", handleUnregisterPlugin(cm, nil))
		return mux
	}

	t.Run("unregister existing plugin", func(t *testing.T) {
		dir := t.TempDir()
		cfg := &config.Config{
			Provider: "test",
			Plugins: map[string]config.PluginRef{
				"my-plugin": {Name: "My Plugin", Version: testPluginVersion, Enabled: true},
				"other":     {Name: "Other", Version: "2.0.0", Enabled: true},
			},
		}
		cm := NewConfigManager(dir, cfg)
		mux := newUnregisterMux(cm)

		req := httptest.NewRequest("DELETE", "/plugins/my-plugin/register", nil)
		rr := httptest.NewRecorder()
		mux.ServeHTTP(rr, req)

		if rr.Code != http.StatusNoContent {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusNoContent)
		}

		// Verify removed from config
		got := cm.Get()
		if _, ok := got.Plugins["my-plugin"]; ok {
			t.Error("'my-plugin' should have been removed from config")
		}
		// Other plugin should still be there
		if _, ok := got.Plugins["other"]; !ok {
			t.Error("'other' should still be in config")
		}
	})

	t.Run("unregister non-existent plugin returns 204", func(t *testing.T) {
		dir := t.TempDir()
		cfg := &config.Config{
			Provider: "test",
			Plugins: map[string]config.PluginRef{
				"existing": {Name: "Existing", Version: testPluginVersion, Enabled: true},
			},
		}
		cm := NewConfigManager(dir, cfg)
		mux := newUnregisterMux(cm)

		req := httptest.NewRequest("DELETE", "/plugins/nonexistent/register", nil)
		rr := httptest.NewRecorder()
		mux.ServeHTTP(rr, req)

		if rr.Code != http.StatusNoContent {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusNoContent)
		}

		// Existing plugin untouched
		got := cm.Get()
		if _, ok := got.Plugins["existing"]; !ok {
			t.Error("'existing' should still be in config")
		}
	})

	t.Run("unregister with nil plugins map returns 204", func(t *testing.T) {
		dir := t.TempDir()
		cfg := &config.Config{Provider: "test"} // Plugins is nil
		cm := NewConfigManager(dir, cfg)
		mux := newUnregisterMux(cm)

		req := httptest.NewRequest("DELETE", "/plugins/anything/register", nil)
		rr := httptest.NewRecorder()
		mux.ServeHTTP(rr, req)

		if rr.Code != http.StatusNoContent {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusNoContent)
		}
	})

	t.Run("empty plugin ID returns 400", func(t *testing.T) {
		dir := t.TempDir()
		cfg := &config.Config{Provider: "test"}
		cm := NewConfigManager(dir, cfg)
		// Call handler directly — PathValue("id") will return ""
		handler := handleUnregisterPlugin(cm, nil)

		req := httptest.NewRequest("DELETE", "/plugins//register", nil)
		rr := httptest.NewRecorder()
		handler.ServeHTTP(rr, req)

		if rr.Code != http.StatusBadRequest {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusBadRequest)
		}
	})

	t.Run("unregister all plugins leaves empty map", func(t *testing.T) {
		dir := t.TempDir()
		cfg := &config.Config{
			Provider: "test",
			Plugins: map[string]config.PluginRef{
				"only": {Name: "Only Plugin", Version: testPluginVersion, Enabled: true},
			},
		}
		cm := NewConfigManager(dir, cfg)
		mux := newUnregisterMux(cm)

		req := httptest.NewRequest("DELETE", "/plugins/only/register", nil)
		rr := httptest.NewRecorder()
		mux.ServeHTTP(rr, req)

		if rr.Code != http.StatusNoContent {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusNoContent)
		}

		got := cm.Get()
		if len(got.Plugins) != 0 {
			t.Errorf("len(Plugins) = %d, want 0", len(got.Plugins))
		}
	})
}

// ---------------------------------------------------------------------------
// TestPluginEventBus
// ---------------------------------------------------------------------------

func TestPluginEventBus(t *testing.T) {
	t.Run("subscribe retorna canal funcional", func(t *testing.T) {
		bus := NewPluginEventBus()
		ch := bus.Subscribe("test-plugin")
		if ch == nil {
			t.Fatal("Subscribe returned nil channel")
		}
		bus.Unsubscribe("test-plugin", ch)
	})

	t.Run("publish entrega evento ao subscriber", func(t *testing.T) {
		bus := NewPluginEventBus()
		ch := bus.Subscribe("p1")
		defer bus.Unsubscribe("p1", ch)

		evt := PluginEvent{
			Event:     "preview-ready",
			Data:      json.RawMessage(`{"url":"http://localhost:3000"}`),
			Timestamp: time.Now(),
		}
		bus.Publish("p1", evt)

		got := testutil.WaitRecv(t, ch, "timeout waiting for event")
		if got.Event != "preview-ready" {
			t.Errorf("Event = %q, want %q", got.Event, "preview-ready")
		}
		if string(got.Data) != `{"url":"http://localhost:3000"}` {
			t.Errorf("Data = %s, want %s", got.Data, `{"url":"http://localhost:3000"}`)
		}
	})

	t.Run("publish para plugin sem subscribers não bloqueia", func(t *testing.T) {
		bus := NewPluginEventBus()
		// Must not block or panic
		bus.Publish("no-one", PluginEvent{Event: "test", Timestamp: time.Now()})
	})

	t.Run("publish para múltiplos subscribers", func(t *testing.T) {
		bus := NewPluginEventBus()
		ch1 := bus.Subscribe("p1")
		ch2 := bus.Subscribe("p1")
		defer bus.Unsubscribe("p1", ch1)
		defer bus.Unsubscribe("p1", ch2)

		evt := PluginEvent{Event: "compile-error", Timestamp: time.Now()}
		bus.Publish("p1", evt)

		for i, ch := range []chan PluginEvent{ch1, ch2} {
			got := testutil.WaitRecv(t, ch, fmt.Sprintf("ch%d: timeout waiting for event", i+1))
			if got.Event != "compile-error" {
				t.Errorf("ch%d: Event = %q, want %q", i+1, got.Event, "compile-error")
			}
		}
	})

	t.Run("publish não cruza entre plugins diferentes", func(t *testing.T) {
		bus := NewPluginEventBus()
		ch1 := bus.Subscribe("plugin-a")
		ch2 := bus.Subscribe("plugin-b")
		defer bus.Unsubscribe("plugin-a", ch1)
		defer bus.Unsubscribe("plugin-b", ch2)

		bus.Publish("plugin-a", PluginEvent{Event: "only-for-a", Timestamp: time.Now()})

		testutil.WaitRecv(t, ch1, "plugin-a subscriber didn't get event")
		testutil.RequireNoRecv(t, ch2, "plugin-b subscriber got unexpected event")
	})

	t.Run("unsubscribe fecha o canal", func(t *testing.T) {
		bus := NewPluginEventBus()
		ch := bus.Subscribe("p1")
		bus.Unsubscribe("p1", ch)

		// Channel must be closed
		_, open := <-ch
		if open {
			t.Error("channel should be closed after Unsubscribe")
		}
	})

	t.Run("unsubscribe canal inexistente não causa panic", func(t *testing.T) {
		bus := NewPluginEventBus()
		fakeCh := make(chan PluginEvent)
		// Must not panic
		bus.Unsubscribe("nonexistent", fakeCh)
	})

	t.Run("publish dropa evento quando subscriber lento", func(t *testing.T) {
		bus := NewPluginEventBus()
		ch := bus.Subscribe("p1")
		defer bus.Unsubscribe("p1", ch)

		// Fill the buffer (capacity 16) + overflow
		for i := 0; i < 20; i++ {
			bus.Publish("p1", PluginEvent{
				Event:     fmt.Sprintf("evt-%d", i),
				Timestamp: time.Now(),
			})
		}

		// Should receive exactly 16 (buffer capacity)
		count := 0
		for {
			select {
			case <-ch:
				count++
			default:
				goto done
			}
		}
	done:
		if count != 16 {
			t.Errorf("received %d events, want 16 (buffer capacity)", count)
		}
	})

	t.Run("concorrência: publish e subscribe simultâneos", func(t *testing.T) {
		bus := NewPluginEventBus()
		const n = 50

		var wg sync.WaitGroup
		wg.Add(n * 2)

		// Concurrent subscribers
		channels := make([]chan PluginEvent, n)
		for i := 0; i < n; i++ {
			go func(idx int) {
				defer wg.Done()
				channels[idx] = bus.Subscribe("concurrent")
			}(i)
		}

		// Concurrent publishers
		for i := 0; i < n; i++ {
			go func(idx int) {
				defer wg.Done()
				bus.Publish("concurrent", PluginEvent{
					Event:     fmt.Sprintf("evt-%d", idx),
					Timestamp: time.Now(),
				})
			}(i)
		}

		wg.Wait()

		// Cleanup — no panic
		for _, ch := range channels {
			if ch != nil {
				bus.Unsubscribe("concurrent", ch)
			}
		}
	})
}

// ---------------------------------------------------------------------------
// TestHandlePluginEvent (POST /plugins/{id}/event)
// ---------------------------------------------------------------------------

func TestHandlePluginEvent(t *testing.T) {
	newEventMux := func(bus *PluginEventBus) http.Handler {
		mux := http.NewServeMux()
		mux.HandleFunc("POST /plugins/{id}/event", handlePluginEvent(bus))
		return mux
	}

	t.Run("publica evento com sucesso", func(t *testing.T) {
		bus := NewPluginEventBus()
		ch := bus.Subscribe("test-plugin")
		defer bus.Unsubscribe("test-plugin", ch)

		mux := newEventMux(bus)

		body := `{"event":"preview-ready","data":{"url":"http://localhost:3000"}}`
		req := httptest.NewRequest("POST", "/plugins/test-plugin/event", strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		rr := httptest.NewRecorder()
		mux.ServeHTTP(rr, req)

		if rr.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d. Body: %s", rr.Code, http.StatusOK, rr.Body.String())
		}
		if !strings.Contains(rr.Body.String(), `"ok":true`) {
			t.Errorf("body = %q, want to contain '\"ok\":true'", rr.Body.String())
		}

		// Verify event delivered
		evt := testutil.WaitRecv(t, ch, "timeout waiting for event on subscriber")
		if evt.Event != "preview-ready" {
			t.Errorf("Event = %q, want %q", evt.Event, "preview-ready")
		}
		if evt.Timestamp.IsZero() {
			t.Error("Timestamp should not be zero")
		}
	})

	t.Run("event name vazio retorna 400", func(t *testing.T) {
		bus := NewPluginEventBus()
		mux := newEventMux(bus)

		body := `{"event":"","data":{}}`
		req := httptest.NewRequest("POST", "/plugins/test/event", strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		rr := httptest.NewRecorder()
		mux.ServeHTTP(rr, req)

		if rr.Code != http.StatusBadRequest {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusBadRequest)
		}
		if !strings.Contains(rr.Body.String(), "event name required") {
			t.Errorf("body = %q, want to contain 'event name required'", rr.Body.String())
		}
	})

	t.Run("JSON inválido retorna 400", func(t *testing.T) {
		bus := NewPluginEventBus()
		mux := newEventMux(bus)

		req := httptest.NewRequest("POST", "/plugins/test/event", strings.NewReader("not json"))
		req.Header.Set("Content-Type", "application/json")
		rr := httptest.NewRecorder()
		mux.ServeHTTP(rr, req)

		if rr.Code != http.StatusBadRequest {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusBadRequest)
		}
		if !strings.Contains(rr.Body.String(), "invalid JSON body") {
			t.Errorf("body = %q, want to contain 'invalid JSON body'", rr.Body.String())
		}
	})

	t.Run("plugin ID vazio retorna 400", func(t *testing.T) {
		bus := NewPluginEventBus()
		// Call handler directly — PathValue("id") returns ""
		handler := handlePluginEvent(bus)

		body := `{"event":"test","data":{}}`
		req := httptest.NewRequest("POST", "/plugins//event", strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		rr := httptest.NewRecorder()
		handler.ServeHTTP(rr, req)

		if rr.Code != http.StatusBadRequest {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusBadRequest)
		}
	})

	t.Run("evento sem data field é aceito", func(t *testing.T) {
		bus := NewPluginEventBus()
		ch := bus.Subscribe("p1")
		defer bus.Unsubscribe("p1", ch)

		mux := newEventMux(bus)

		body := `{"event":"ping"}`
		req := httptest.NewRequest("POST", "/plugins/p1/event", strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		rr := httptest.NewRecorder()
		mux.ServeHTTP(rr, req)

		if rr.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
		}

		evt := testutil.WaitRecv(t, ch, "timeout waiting for event")
		if evt.Event != "ping" {
			t.Errorf("Event = %q, want %q", evt.Event, "ping")
		}
		if evt.Data != nil {
			t.Errorf("Data = %s, want nil", evt.Data)
		}
	})

	t.Run("content-type retorna application/json", func(t *testing.T) {
		bus := NewPluginEventBus()
		mux := newEventMux(bus)

		body := `{"event":"test","data":{}}`
		req := httptest.NewRequest("POST", "/plugins/ct-test/event", strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		rr := httptest.NewRecorder()
		mux.ServeHTTP(rr, req)

		ct := rr.Header().Get("Content-Type")
		if ct != contentTypeJSON {
			t.Errorf("Content-Type = %q, want %q", ct, contentTypeJSON)
		}
	})
}

// ---------------------------------------------------------------------------
// TestHandlePluginEvents (GET /plugins/{id}/events — SSE)
// ---------------------------------------------------------------------------

func TestHandlePluginEvents(t *testing.T) {
	newSSEMux := func(bus *PluginEventBus) http.Handler {
		mux := http.NewServeMux()
		mux.HandleFunc("GET /plugins/{id}/events", handlePluginEvents(bus))
		return mux
	}

	t.Run("SSE envia connected event e plugin events", func(t *testing.T) {
		bus := NewPluginEventBus()
		mux := newSSEMux(bus)

		server := httptest.NewServer(mux)
		defer server.Close()

		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()

		req, _ := http.NewRequestWithContext(ctx, "GET", server.URL+"/plugins/sse-test/events", nil)
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatalf("request failed: %v", err)
		}
		defer resp.Body.Close()

		if resp.StatusCode != http.StatusOK {
			t.Fatalf("status = %d, want %d", resp.StatusCode, http.StatusOK)
		}
		if ct := resp.Header.Get("Content-Type"); ct != "text/event-stream" {
			t.Errorf("Content-Type = %q, want %q", ct, "text/event-stream")
		}

		scanner := bufio.NewScanner(resp.Body)

		// Read the initial "connected" event
		var connectedLines []string
		for scanner.Scan() {
			line := scanner.Text()
			if line == "" {
				break // empty line = end of SSE message
			}
			connectedLines = append(connectedLines, line)
		}
		if len(connectedLines) < 2 {
			t.Fatalf("connected event too short: %v", connectedLines)
		}
		if connectedLines[0] != "event: connected" {
			t.Errorf("first line = %q, want %q", connectedLines[0], "event: connected")
		}
		if !strings.Contains(connectedLines[1], "sse-test") {
			t.Errorf("connected data = %q, want to contain 'sse-test'", connectedLines[1])
		}

		// Publish an event through the bus
		bus.Publish("sse-test", PluginEvent{
			Event:     "compilation-done",
			Data:      json.RawMessage(`{"success":true}`),
			Timestamp: time.Now(),
		})

		// Read the published event
		var eventLines []string
		for scanner.Scan() {
			line := scanner.Text()
			if line == "" {
				break
			}
			eventLines = append(eventLines, line)
		}
		if len(eventLines) < 2 {
			t.Fatalf("plugin-event too short: %v", eventLines)
		}
		if eventLines[0] != "event: plugin-event" {
			t.Errorf("event line = %q, want %q", eventLines[0], "event: plugin-event")
		}
		if !strings.Contains(eventLines[1], "compilation-done") {
			t.Errorf("event data = %q, want to contain 'compilation-done'", eventLines[1])
		}
		if !strings.Contains(eventLines[1], `"success":true`) {
			t.Errorf("event data = %q, want to contain '\"success\":true'", eventLines[1])
		}

		cancel() // close connection
	})

	t.Run("SSE headers corretos", func(t *testing.T) {
		bus := NewPluginEventBus()
		mux := newSSEMux(bus)

		server := httptest.NewServer(mux)
		defer server.Close()

		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()

		req, _ := http.NewRequestWithContext(ctx, "GET", server.URL+"/plugins/header-test/events", nil)
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatalf("request failed: %v", err)
		}
		defer resp.Body.Close()

		checks := map[string]string{
			"Content-Type":  "text/event-stream",
			"Cache-Control": "no-cache",
			"Connection":    "keep-alive",
		}
		for header, want := range checks {
			got := resp.Header.Get(header)
			if got != want {
				t.Errorf("%s = %q, want %q", header, got, want)
			}
		}

		cancel()
	})

	t.Run("plugin ID vazio retorna 400", func(t *testing.T) {
		bus := NewPluginEventBus()
		handler := handlePluginEvents(bus)

		req := httptest.NewRequest("GET", "/plugins//events", nil)
		rr := httptest.NewRecorder()
		handler.ServeHTTP(rr, req)

		if rr.Code != http.StatusBadRequest {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusBadRequest)
		}
	})

	t.Run("SSE cleanup: unsubscribe ao desconectar", func(t *testing.T) {
		bus := NewPluginEventBus()
		mux := newSSEMux(bus)

		server := httptest.NewServer(mux)
		defer server.Close()

		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)

		req, _ := http.NewRequestWithContext(ctx, "GET", server.URL+"/plugins/cleanup-test/events", nil)
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatalf("request failed: %v", err)
		}

		// Read connected event to ensure subscription is active
		scanner := bufio.NewScanner(resp.Body)
		for scanner.Scan() {
			if scanner.Text() == "" {
				break
			}
		}

		// Disconnect
		cancel()
		resp.Body.Close()

		// Wait for the SSE handler to clean up subscribers
		testutil.PollUntil(t, func() bool {
			bus.mu.RLock()
			n := len(bus.subscribers["cleanup-test"])
			bus.mu.RUnlock()
			return n == 0
		}, "subscribers not cleaned up after disconnect")

		// After disconnect, publishing should not block
		bus.Publish("cleanup-test", PluginEvent{Event: "after-disconnect", Timestamp: time.Now()})
	})

	t.Run("múltiplos SSE clients recebem o mesmo evento", func(t *testing.T) {
		bus := NewPluginEventBus()
		mux := newSSEMux(bus)

		server := httptest.NewServer(mux)
		defer server.Close()

		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()

		// Start 2 SSE clients
		clients := make([]*bufio.Scanner, 2)
		resps := make([]*http.Response, 2)
		for i := 0; i < 2; i++ {
			req, _ := http.NewRequestWithContext(ctx, "GET", server.URL+"/plugins/multi/events", nil)
			resp, err := http.DefaultClient.Do(req)
			if err != nil {
				t.Fatalf("client %d: request failed: %v", i, err)
			}
			resps[i] = resp
			clients[i] = bufio.NewScanner(resp.Body)

			// Drain connected event
			for clients[i].Scan() {
				if clients[i].Text() == "" {
					break
				}
			}
		}
		defer func() {
			for _, r := range resps {
				r.Body.Close()
			}
		}()

		// Publish one event
		bus.Publish("multi", PluginEvent{
			Event:     "shared-event",
			Data:      json.RawMessage(`{"n":42}`),
			Timestamp: time.Now(),
		})

		// Both clients should receive it
		for i, sc := range clients {
			var lines []string
			for sc.Scan() {
				line := sc.Text()
				if line == "" {
					break
				}
				lines = append(lines, line)
			}
			found := false
			for _, l := range lines {
				if strings.Contains(l, "shared-event") {
					found = true
					break
				}
			}
			if !found {
				t.Errorf("client %d: didn't receive 'shared-event', got: %v", i, lines)
			}
		}

		cancel()
	})
}

// ---------------------------------------------------------------------------
// TestHandleGetPlugin
// ---------------------------------------------------------------------------

func TestHandleGetPlugin(t *testing.T) {
	setupPlugin := func(t *testing.T, id, manifest string) string {
		t.Helper()
		dir := t.TempDir()
		pdir := filepath.Join(dir, "plugins", id)
		os.MkdirAll(pdir, 0o755)
		os.WriteFile(filepath.Join(pdir, "plugin.json"), []byte(manifest), 0o644)
		return dir
	}

	t.Run("retorna manifest do plugin existente", func(t *testing.T) {
		manifest := `{"id":"my-plugin","name":"My Plugin","version":"1.0.0","renderMode":"sidebar","mcp":{"entry":"server.js"}}`
		dir := setupPlugin(t, "my-plugin", manifest)

		req := httptest.NewRequest("GET", "/plugins/my-plugin", nil)
		req.SetPathValue("id", "my-plugin")
		rr := httptest.NewRecorder()

		handleGetPlugin(dir).ServeHTTP(rr, req)

		if rr.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d; body = %s", rr.Code, http.StatusOK, rr.Body.String())
		}

		var resp PluginManifest
		json.Unmarshal(rr.Body.Bytes(), &resp)
		if resp.ID != "my-plugin" {
			t.Errorf("id = %q, want %q", resp.ID, "my-plugin")
		}
		if !resp.HasMCP {
			t.Error("expected hasMcp=true")
		}
	})

	t.Run("plugin inexistente retorna 404", func(t *testing.T) {
		dir := t.TempDir()

		req := httptest.NewRequest("GET", "/plugins/nope", nil)
		req.SetPathValue("id", "nope")
		rr := httptest.NewRecorder()

		handleGetPlugin(dir).ServeHTTP(rr, req)

		if rr.Code != http.StatusNotFound {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusNotFound)
		}
	})

	t.Run("id com path traversal retorna 400", func(t *testing.T) {
		dir := t.TempDir()

		req := httptest.NewRequest("GET", "/plugins/../etc", nil)
		req.SetPathValue("id", "../etc")
		rr := httptest.NewRecorder()

		handleGetPlugin(dir).ServeHTTP(rr, req)

		if rr.Code != http.StatusBadRequest {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusBadRequest)
		}
	})

	t.Run("plugin.json inválido retorna 500", func(t *testing.T) {
		dir := t.TempDir()
		pdir := filepath.Join(dir, "plugins", "bad")
		os.MkdirAll(pdir, 0o755)
		os.WriteFile(filepath.Join(pdir, "plugin.json"), []byte("not json"), 0o644)

		req := httptest.NewRequest("GET", "/plugins/bad", nil)
		req.SetPathValue("id", "bad")
		rr := httptest.NewRecorder()

		handleGetPlugin(dir).ServeHTTP(rr, req)

		if rr.Code != http.StatusInternalServerError {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusInternalServerError)
		}
	})
}

// ---------------------------------------------------------------------------
// TestHandleUpdatePluginSettings
// ---------------------------------------------------------------------------

func TestHandleUpdatePluginSettings(t *testing.T) {
	setupPlugin := func(t *testing.T, id string) string {
		t.Helper()
		dir := t.TempDir()
		pdir := filepath.Join(dir, "plugins", id)
		os.MkdirAll(pdir, 0o755)
		manifest := fmt.Sprintf(`{"id":%q,"name":"P","version":"1.0.0","renderMode":"sidebar"}`, id)
		os.WriteFile(filepath.Join(pdir, "plugin.json"), []byte(manifest), 0o644)
		return dir
	}

	t.Run("salva settings com sucesso", func(t *testing.T) {
		dir := setupPlugin(t, "p1")

		body := strings.NewReader(`{"theme":"dark","port":9222}`)
		req := httptest.NewRequest("PUT", "/plugins/p1/settings", body)
		req.SetPathValue("id", "p1")
		req.Header.Set("Content-Type", "application/json")
		rr := httptest.NewRecorder()

		handleUpdatePluginSettings(dir).ServeHTTP(rr, req)

		if rr.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d; body = %s", rr.Code, http.StatusOK, rr.Body.String())
		}

		// Verify file on disk
		data, err := os.ReadFile(filepath.Join(dir, "plugins", "p1", "settings.json"))
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(string(data), "dark") {
			t.Errorf("settings.json = %s, want it to contain 'dark'", data)
		}
	})

	t.Run("plugin inexistente retorna 404", func(t *testing.T) {
		dir := t.TempDir()

		body := strings.NewReader(`{"key":"val"}`)
		req := httptest.NewRequest("PUT", "/plugins/nope/settings", body)
		req.SetPathValue("id", "nope")
		req.Header.Set("Content-Type", "application/json")
		rr := httptest.NewRecorder()

		handleUpdatePluginSettings(dir).ServeHTTP(rr, req)

		if rr.Code != http.StatusNotFound {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusNotFound)
		}
	})

	t.Run("body inválido retorna 400", func(t *testing.T) {
		dir := setupPlugin(t, "p2")

		body := strings.NewReader("not json")
		req := httptest.NewRequest("PUT", "/plugins/p2/settings", body)
		req.SetPathValue("id", "p2")
		req.Header.Set("Content-Type", "application/json")
		rr := httptest.NewRecorder()

		handleUpdatePluginSettings(dir).ServeHTTP(rr, req)

		if rr.Code != http.StatusBadRequest {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusBadRequest)
		}
	})

	t.Run("sobrescreve settings existente", func(t *testing.T) {
		dir := setupPlugin(t, "p3")

		// Write v1
		body1 := strings.NewReader(`{"v":1}`)
		req1 := httptest.NewRequest("PUT", "/plugins/p3/settings", body1)
		req1.SetPathValue("id", "p3")
		rr1 := httptest.NewRecorder()
		handleUpdatePluginSettings(dir).ServeHTTP(rr1, req1)

		// Write v2
		body2 := strings.NewReader(`{"v":2}`)
		req2 := httptest.NewRequest("PUT", "/plugins/p3/settings", body2)
		req2.SetPathValue("id", "p3")
		rr2 := httptest.NewRecorder()
		handleUpdatePluginSettings(dir).ServeHTTP(rr2, req2)

		if rr2.Code != http.StatusOK {
			t.Fatalf("status = %d", rr2.Code)
		}

		data, _ := os.ReadFile(filepath.Join(dir, "plugins", "p3", "settings.json"))
		if !strings.Contains(string(data), `"v": 2`) {
			t.Errorf("expected v:2, got %s", data)
		}
	})
}

// ---------------------------------------------------------------------------
// TestHandleDeletePlugin
// ---------------------------------------------------------------------------

func TestHandleDeletePlugin(t *testing.T) {
	setupPlugin := func(t *testing.T, id string) string {
		t.Helper()
		dir := t.TempDir()
		pdir := filepath.Join(dir, "plugins", id)
		os.MkdirAll(pdir, 0o755)
		manifest := fmt.Sprintf(`{"id":%q,"name":"P","version":"1.0.0","renderMode":"sidebar"}`, id)
		os.WriteFile(filepath.Join(pdir, "plugin.json"), []byte(manifest), 0o644)
		os.WriteFile(filepath.Join(pdir, "data.txt"), []byte("test"), 0o644)
		return dir
	}

	t.Run("remove plugin com sucesso", func(t *testing.T) {
		dir := setupPlugin(t, "del-me")

		req := httptest.NewRequest("DELETE", "/plugins/del-me", nil)
		req.SetPathValue("id", "del-me")
		rr := httptest.NewRecorder()

		handleDeletePlugin(dir, nil).ServeHTTP(rr, req)

		if rr.Code != http.StatusNoContent {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusNoContent)
		}

		// Verify dir is gone
		if _, err := os.Stat(filepath.Join(dir, "plugins", "del-me")); err == nil {
			t.Error("plugin dir should have been removed")
		}
	})

	t.Run("plugin inexistente retorna 404", func(t *testing.T) {
		dir := t.TempDir()

		req := httptest.NewRequest("DELETE", "/plugins/nope", nil)
		req.SetPathValue("id", "nope")
		rr := httptest.NewRecorder()

		handleDeletePlugin(dir, nil).ServeHTTP(rr, req)

		if rr.Code != http.StatusNotFound {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusNotFound)
		}
	})

	t.Run("id com path traversal retorna 400", func(t *testing.T) {
		dir := t.TempDir()

		req := httptest.NewRequest("DELETE", "/plugins/../etc", nil)
		req.SetPathValue("id", "../etc")
		rr := httptest.NewRecorder()

		handleDeletePlugin(dir, nil).ServeHTTP(rr, req)

		if rr.Code != http.StatusBadRequest {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusBadRequest)
		}
	})
}

// ---------------------------------------------------------------------------
// Helpers for install tests
// ---------------------------------------------------------------------------

// createTestPluginZip creates an in-memory zip containing plugin files.
// files is a map of path→content. Returns the zip bytes.
func createTestPluginZip(t *testing.T, files map[string]string) []byte {
	t.Helper()
	var buf bytes.Buffer
	w := zip.NewWriter(&buf)
	for name, content := range files {
		f, err := w.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := f.Write([]byte(content)); err != nil {
			t.Fatal(err)
		}
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

// multipartBody creates a multipart form body with a zip file field.
func multipartBody(t *testing.T, fieldName, fileName string, zipData []byte) (*bytes.Buffer, string) {
	t.Helper()
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	part, err := writer.CreateFormFile(fieldName, fileName)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := part.Write(zipData); err != nil {
		t.Fatal(err)
	}
	writer.Close()
	return &body, writer.FormDataContentType()
}

// ---------------------------------------------------------------------------
// TestHandleInstallPlugin
// ---------------------------------------------------------------------------

// installResponse matches the JSON wrapper returned by handleInstallPlugin.
type installResponse struct {
	Manifest  PluginManifest `json:"manifest"`
	Installed bool           `json:"installed"`
}

func TestHandleInstallPlugin(t *testing.T) {
	validManifest := `{"id":"test-plugin","name":"Test Plugin","version":"1.0.0","renderMode":"sidebar"}`

	t.Run("upload zip instala plugin com sucesso", func(t *testing.T) {
		dir := t.TempDir()
		zipData := createTestPluginZip(t, map[string]string{
			"plugin.json":    validManifest,
			"dist/index.html": "<html></html>",
		})

		body, contentType := multipartBody(t, "file", "test-plugin.zip", zipData)
		req := httptest.NewRequest("POST", "/plugins/install", body)
		req.Header.Set("Content-Type", contentType)
		rr := httptest.NewRecorder()

		handleInstallPlugin(dir, nil).ServeHTTP(rr, req)

		if rr.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d; body = %s", rr.Code, http.StatusOK, rr.Body.String())
		}

		// Verify manifest returned in wrapper
		var resp installResponse
		if err := json.Unmarshal(rr.Body.Bytes(), &resp); err != nil {
			t.Fatal(err)
		}
		if resp.Manifest.ID != "test-plugin" {
			t.Errorf("id = %q, want %q", resp.Manifest.ID, "test-plugin")
		}
		if !resp.Installed {
			t.Error("expected installed=true")
		}

		// Verify files on disk
		manifestPath := filepath.Join(dir, "plugins", "test-plugin", "plugin.json")
		if _, err := os.Stat(manifestPath); err != nil {
			t.Errorf("plugin.json not found: %v", err)
		}
		htmlPath := filepath.Join(dir, "plugins", "test-plugin", "dist", "index.html")
		if _, err := os.Stat(htmlPath); err != nil {
			t.Errorf("dist/index.html not found: %v", err)
		}
	})

	t.Run("upload zip com subdiretório wrapper", func(t *testing.T) {
		dir := t.TempDir()
		// Zip has files inside "my-plugin/" subdirectory
		zipData := createTestPluginZip(t, map[string]string{
			"my-plugin/plugin.json":    validManifest,
			"my-plugin/dist/index.html": "<html></html>",
		})

		body, contentType := multipartBody(t, "file", "plugin.zip", zipData)
		req := httptest.NewRequest("POST", "/plugins/install", body)
		req.Header.Set("Content-Type", contentType)
		rr := httptest.NewRecorder()

		handleInstallPlugin(dir, nil).ServeHTTP(rr, req)

		if rr.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d; body = %s", rr.Code, http.StatusOK, rr.Body.String())
		}

		manifestPath := filepath.Join(dir, "plugins", "test-plugin", "plugin.json")
		if _, err := os.Stat(manifestPath); err != nil {
			t.Errorf("plugin.json not found after subdir unwrap: %v", err)
		}
	})

	t.Run("zip sem plugin.json retorna 400", func(t *testing.T) {
		dir := t.TempDir()
		zipData := createTestPluginZip(t, map[string]string{
			"readme.txt": "no manifest here",
		})

		body, contentType := multipartBody(t, "file", "bad.zip", zipData)
		req := httptest.NewRequest("POST", "/plugins/install", body)
		req.Header.Set("Content-Type", contentType)
		rr := httptest.NewRecorder()

		handleInstallPlugin(dir, nil).ServeHTTP(rr, req)

		if rr.Code != http.StatusBadRequest {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusBadRequest)
		}
	})

	t.Run("plugin.json inválido retorna 400", func(t *testing.T) {
		dir := t.TempDir()
		zipData := createTestPluginZip(t, map[string]string{
			"plugin.json": `{"name":"missing id and version"}`,
		})

		body, contentType := multipartBody(t, "file", "invalid.zip", zipData)
		req := httptest.NewRequest("POST", "/plugins/install", body)
		req.Header.Set("Content-Type", contentType)
		rr := httptest.NewRecorder()

		handleInstallPlugin(dir, nil).ServeHTTP(rr, req)

		if rr.Code != http.StatusBadRequest {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusBadRequest)
		}
	})

	t.Run("path traversal bloqueado", func(t *testing.T) {
		dir := t.TempDir()
		// Manually create a zip with a path-traversal filename
		var buf bytes.Buffer
		w := zip.NewWriter(&buf)
		// plugin.json is valid so extraction starts
		f, _ := w.Create("plugin.json")
		f.Write([]byte(validManifest))
		// Malicious entry
		f2, _ := w.Create("../../../etc/evil.txt")
		f2.Write([]byte("pwned"))
		w.Close()

		body, contentType := multipartBody(t, "file", "evil.zip", buf.Bytes())
		req := httptest.NewRequest("POST", "/plugins/install", body)
		req.Header.Set("Content-Type", contentType)
		rr := httptest.NewRecorder()

		handleInstallPlugin(dir, nil).ServeHTTP(rr, req)

		// Should fail because of path traversal (403 Forbidden)
		if rr.Code != http.StatusForbidden {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusForbidden)
		}
		if !strings.Contains(rr.Body.String(), "path traversal") {
			t.Errorf("body = %q, want it to mention path traversal", rr.Body.String())
		}
	})

	t.Run("content-type não suportado retorna 415", func(t *testing.T) {
		dir := t.TempDir()
		req := httptest.NewRequest("POST", "/plugins/install", strings.NewReader(""))
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		rr := httptest.NewRecorder()

		handleInstallPlugin(dir, nil).ServeHTTP(rr, req)

		if rr.Code != http.StatusUnsupportedMediaType {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusUnsupportedMediaType)
		}
	})

	t.Run("URL download instala plugin", func(t *testing.T) {
		dir := t.TempDir()
		zipData := createTestPluginZip(t, map[string]string{
			"plugin.json": validManifest,
			"main.js":     "console.log('hello')",
		})

		// Serve zip via httptest server
		ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/zip")
			w.Write(zipData)
		}))
		defer ts.Close()

		// POST with url in JSON body
		jsonBody := fmt.Sprintf(`{"url":"%s/plugin.zip"}`, ts.URL)
		req := httptest.NewRequest("POST", "/plugins/install", strings.NewReader(jsonBody))
		req.Header.Set("Content-Type", "application/json")
		rr := httptest.NewRecorder()

		handleInstallPlugin(dir, nil).ServeHTTP(rr, req)

		if rr.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d; body = %s", rr.Code, http.StatusOK, rr.Body.String())
		}

		manifestPath := filepath.Join(dir, "plugins", "test-plugin", "plugin.json")
		if _, err := os.Stat(manifestPath); err != nil {
			t.Errorf("plugin.json not found after URL install: %v", err)
		}
	})

	t.Run("URL inválida retorna erro", func(t *testing.T) {
		dir := t.TempDir()
		jsonBody := `{"url":"http://localhost:1/nonexistent.zip"}`
		req := httptest.NewRequest("POST", "/plugins/install", strings.NewReader(jsonBody))
		req.Header.Set("Content-Type", "application/json")
		rr := httptest.NewRecorder()

		handleInstallPlugin(dir, nil).ServeHTTP(rr, req)

		if rr.Code == http.StatusOK {
			t.Fatal("expected error for invalid URL")
		}
	})

	t.Run("sobrescreve plugin existente", func(t *testing.T) {
		dir := t.TempDir()

		// Install v1
		v1 := `{"id":"test-plugin","name":"Test v1","version":"1.0.0","renderMode":"sidebar"}`
		zipV1 := createTestPluginZip(t, map[string]string{
			"plugin.json":  v1,
			"old-file.txt": "old",
		})
		body1, ct1 := multipartBody(t, "file", "v1.zip", zipV1)
		req1 := httptest.NewRequest("POST", "/plugins/install", body1)
		req1.Header.Set("Content-Type", ct1)
		rr1 := httptest.NewRecorder()
		handleInstallPlugin(dir, nil).ServeHTTP(rr1, req1)
		if rr1.Code != http.StatusOK {
			t.Fatalf("v1 install failed: %d", rr1.Code)
		}

		// Install v2 (overwrites)
		v2 := `{"id":"test-plugin","name":"Test v2","version":"2.0.0","renderMode":"sidebar"}`
		zipV2 := createTestPluginZip(t, map[string]string{
			"plugin.json":  v2,
			"new-file.txt": "new",
		})
		body2, ct2 := multipartBody(t, "file", "v2.zip", zipV2)
		req2 := httptest.NewRequest("POST", "/plugins/install", body2)
		req2.Header.Set("Content-Type", ct2)
		rr2 := httptest.NewRecorder()
		handleInstallPlugin(dir, nil).ServeHTTP(rr2, req2)
		if rr2.Code != http.StatusOK {
			t.Fatalf("v2 install failed: %d", rr2.Code)
		}

		// Verify v2 manifest
		data, _ := os.ReadFile(filepath.Join(dir, "plugins", "test-plugin", "plugin.json"))
		if !strings.Contains(string(data), "2.0.0") {
			t.Errorf("expected v2 manifest, got: %s", data)
		}

		// Verify old file is gone (clean overwrite)
		if _, err := os.Stat(filepath.Join(dir, "plugins", "test-plugin", "old-file.txt")); err == nil {
			t.Error("old-file.txt should have been removed on overwrite")
		}
	})

	t.Run("JSON sem url retorna 400", func(t *testing.T) {
		dir := t.TempDir()
		req := httptest.NewRequest("POST", "/plugins/install", strings.NewReader(`{}`))
		req.Header.Set("Content-Type", "application/json")
		rr := httptest.NewRecorder()

		handleInstallPlugin(dir, nil).ServeHTTP(rr, req)

		if rr.Code != http.StatusBadRequest {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusBadRequest)
		}
	})

	t.Run("multipart sem campo file retorna 400", func(t *testing.T) {
		dir := t.TempDir()
		// Create multipart with wrong field name
		body, contentType := multipartBody(t, "wrong_field", "plugin.zip", []byte("data"))
		req := httptest.NewRequest("POST", "/plugins/install", body)
		req.Header.Set("Content-Type", contentType)
		rr := httptest.NewRecorder()

		handleInstallPlugin(dir, nil).ServeHTTP(rr, req)

		if rr.Code != http.StatusBadRequest {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusBadRequest)
		}
	})

	t.Run("resposta inclui hasMcp quando plugin tem mcp", func(t *testing.T) {
		dir := t.TempDir()
		manifestWithMCP := `{"id":"mcp-plugin","name":"MCP Plugin","version":"1.0.0","renderMode":"sidebar","mcp":{"entry":"server.js"}}`
		zipData := createTestPluginZip(t, map[string]string{
			"plugin.json": manifestWithMCP,
			"server.js":   "// mcp",
		})

		body, contentType := multipartBody(t, "file", "mcp.zip", zipData)
		req := httptest.NewRequest("POST", "/plugins/install", body)
		req.Header.Set("Content-Type", contentType)
		rr := httptest.NewRecorder()

		handleInstallPlugin(dir, nil).ServeHTTP(rr, req)

		if rr.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d; body = %s", rr.Code, http.StatusOK, rr.Body.String())
		}

		var resp installResponse
		if err := json.Unmarshal(rr.Body.Bytes(), &resp); err != nil {
			t.Fatal(err)
		}
		if !resp.Manifest.HasMCP {
			t.Error("expected hasMcp=true")
		}
	})
}

// ---------------------------------------------------------------------------
// TestHandlePluginStatic
// ---------------------------------------------------------------------------

func TestHandlePluginStatic(t *testing.T) {
	// newStaticMux creates a mux with the static file route
	// so r.PathValue("id") and r.PathValue("path") work correctly.
	newStaticMux := func(dir string) http.Handler {
		mux := http.NewServeMux()
		mux.HandleFunc("GET /plugins/{id}/static/{path...}", handlePluginStatic(dir))
		return mux
	}

	// setupPlugin creates a plugin dir with plugin.json and optional files.
	setupPlugin := func(t *testing.T, dir, pluginID string, files map[string]string) {
		t.Helper()
		pluginDir := filepath.Join(dir, "plugins", pluginID)
		if err := os.MkdirAll(pluginDir, 0o755); err != nil {
			t.Fatal(err)
		}

		// Write plugin.json if not provided
		if _, ok := files["plugin.json"]; !ok {
			manifest := fmt.Sprintf(`{"id":%q,"name":"Test","version":"1.0.0","entry":"dist/index.html"}`, pluginID)
			if err := os.WriteFile(filepath.Join(pluginDir, "plugin.json"), []byte(manifest), 0o644); err != nil {
				t.Fatal(err)
			}
		}

		for name, content := range files {
			fullPath := filepath.Join(pluginDir, name)
			if err := os.MkdirAll(filepath.Dir(fullPath), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(fullPath, []byte(content), 0o644); err != nil {
				t.Fatal(err)
			}
		}
	}

	t.Run("serves HTML file correctly", func(t *testing.T) {
		dir := t.TempDir()
		setupPlugin(t, dir, "my-plugin", map[string]string{
			"dist/index.html": "<html><body>Hello</body></html>",
		})

		mux := newStaticMux(dir)
		req := httptest.NewRequest("GET", "/plugins/my-plugin/static/dist/index.html", nil)
		rr := httptest.NewRecorder()
		mux.ServeHTTP(rr, req)

		if rr.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d; body = %s", rr.Code, http.StatusOK, rr.Body.String())
		}
		if ct := rr.Header().Get("Content-Type"); !strings.Contains(ct, "text/html") {
			t.Errorf("Content-Type = %q, want text/html", ct)
		}
		if body := rr.Body.String(); !strings.Contains(body, "Hello") {
			t.Errorf("body = %q, want containing 'Hello'", body)
		}
	})

	t.Run("serves JS file with correct MIME type", func(t *testing.T) {
		dir := t.TempDir()
		setupPlugin(t, dir, "my-plugin", map[string]string{
			"dist/bundle.js": "console.log('hello');",
		})

		mux := newStaticMux(dir)
		req := httptest.NewRequest("GET", "/plugins/my-plugin/static/dist/bundle.js", nil)
		rr := httptest.NewRecorder()
		mux.ServeHTTP(rr, req)

		if rr.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
		}
		if ct := rr.Header().Get("Content-Type"); !strings.Contains(ct, "javascript") {
			t.Errorf("Content-Type = %q, want javascript", ct)
		}
	})

	t.Run("serves CSS file", func(t *testing.T) {
		dir := t.TempDir()
		setupPlugin(t, dir, "my-plugin", map[string]string{
			"dist/style.css": "body { color: red; }",
		})

		mux := newStaticMux(dir)
		req := httptest.NewRequest("GET", "/plugins/my-plugin/static/dist/style.css", nil)
		rr := httptest.NewRecorder()
		mux.ServeHTTP(rr, req)

		if rr.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
		}
		if ct := rr.Header().Get("Content-Type"); !strings.Contains(ct, "css") {
			t.Errorf("Content-Type = %q, want css", ct)
		}
	})

	t.Run("returns 404 for non-existent file", func(t *testing.T) {
		dir := t.TempDir()
		setupPlugin(t, dir, "my-plugin", map[string]string{})

		mux := newStaticMux(dir)
		req := httptest.NewRequest("GET", "/plugins/my-plugin/static/nope.html", nil)
		rr := httptest.NewRecorder()
		mux.ServeHTTP(rr, req)

		if rr.Code != http.StatusNotFound {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusNotFound)
		}
	})

	t.Run("returns 404 for non-existent plugin", func(t *testing.T) {
		dir := t.TempDir()
		// No plugin set up

		mux := newStaticMux(dir)
		req := httptest.NewRequest("GET", "/plugins/ghost/static/dist/index.html", nil)
		rr := httptest.NewRecorder()
		mux.ServeHTTP(rr, req)

		if rr.Code != http.StatusNotFound {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusNotFound)
		}
	})

	t.Run("blocks path traversal with ..", func(t *testing.T) {
		dir := t.TempDir()
		setupPlugin(t, dir, "my-plugin", map[string]string{
			"dist/index.html": "safe",
		})

		// Create a sensitive file outside plugin dir
		sensitiveDir := filepath.Join(dir, "plugins")
		os.WriteFile(filepath.Join(sensitiveDir, "secret.txt"), []byte("top secret"), 0o644)

		mux := newStaticMux(dir)

		// Try various path traversal attempts
		traversalPaths := []string{
			"/plugins/my-plugin/static/../secret.txt",
			"/plugins/my-plugin/static/../../etc/passwd",
			"/plugins/my-plugin/static/dist/../../secret.txt",
		}

		for _, path := range traversalPaths {
			t.Run(path, func(t *testing.T) {
				req := httptest.NewRequest("GET", path, nil)
				rr := httptest.NewRecorder()
				mux.ServeHTTP(rr, req)

				// Should be 400 (invalid path) or 403 (traversal denied) — never 200
				if rr.Code == http.StatusOK {
					t.Fatalf("status = 200 for path traversal attempt %q, body = %s", path, rr.Body.String())
				}
			})
		}
	})

	t.Run("blocks invalid plugin IDs", func(t *testing.T) {
		dir := t.TempDir()
		mux := newStaticMux(dir)

		// These contain "." or "/" that get caught by ID sanitization
		badIDs := []string{
			"../etc",
			"foo/bar",
		}

		for _, id := range badIDs {
			t.Run(id, func(t *testing.T) {
				req := httptest.NewRequest("GET", "/plugins/"+id+"/static/file.txt", nil)
				rr := httptest.NewRecorder()
				mux.ServeHTTP(rr, req)

				if rr.Code == http.StatusOK {
					t.Fatalf("status = 200 for bad plugin ID %q", id)
				}
			})
		}
	})

	t.Run("blocks directory listing", func(t *testing.T) {
		dir := t.TempDir()
		setupPlugin(t, dir, "my-plugin", map[string]string{
			"dist/index.html": "hello",
		})

		mux := newStaticMux(dir)
		req := httptest.NewRequest("GET", "/plugins/my-plugin/static/dist", nil)
		rr := httptest.NewRecorder()
		mux.ServeHTTP(rr, req)

		// Directory should not be served as 200 OK listing
		if rr.Code == http.StatusOK && strings.Contains(rr.Body.String(), "index.html") {
			t.Fatal("directory listing should be blocked")
		}
	})

	t.Run("serves nested paths", func(t *testing.T) {
		dir := t.TempDir()
		setupPlugin(t, dir, "my-plugin", map[string]string{
			"dist/bundle/assets/logo.svg": "<svg>logo</svg>",
		})

		mux := newStaticMux(dir)
		req := httptest.NewRequest("GET", "/plugins/my-plugin/static/dist/bundle/assets/logo.svg", nil)
		rr := httptest.NewRecorder()
		mux.ServeHTTP(rr, req)

		if rr.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d; body = %s", rr.Code, http.StatusOK, rr.Body.String())
		}
		if body := rr.Body.String(); !strings.Contains(body, "<svg>") {
			t.Errorf("body = %q, want SVG content", body)
		}
	})

	t.Run("plugin without plugin.json returns 404", func(t *testing.T) {
		dir := t.TempDir()
		// Create dir but no plugin.json
		pluginDir := filepath.Join(dir, "plugins", "no-manifest")
		os.MkdirAll(pluginDir, 0o755)
		os.WriteFile(filepath.Join(pluginDir, "index.html"), []byte("hi"), 0o644)

		mux := newStaticMux(dir)
		req := httptest.NewRequest("GET", "/plugins/no-manifest/static/index.html", nil)
		rr := httptest.NewRecorder()
		mux.ServeHTTP(rr, req)

		if rr.Code != http.StatusNotFound {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusNotFound)
		}
	})
}

func TestHandlePluginRegistry(t *testing.T) {
	// Fake S3 registry with two plugins
	registryData := []RegistryPlugin{
		{
			ID: "hitmaker-preview", Name: "Hitmaker Preview",
			Version: "2.0.0", Description: "Preview plugin",
			Author: "Shadow", DownloadURL: "https://example.com/hitmaker.zip",
			Size: 8400000, UpdatedAt: "2026-03-05T00:00:00Z",
		},
		{
			ID: "linter", Name: "Linter Plugin",
			Version: "1.0.0", Description: "Lint code",
			DownloadURL: "https://example.com/linter.zip",
		},
	}
	registryJSON, _ := json.Marshal(registryData)

	fakeS3 := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Write(registryJSON)
	}))
	defer fakeS3.Close()

	// Override the package-level URL to point at our fake S3
	origURL := pluginRegistryURL
	pluginRegistryURL = fakeS3.URL
	t.Cleanup(func() { pluginRegistryURL = origURL })

	// Local dir with one installed plugin (hitmaker-preview v1.0.0)
	dir := t.TempDir()
	pluginsDir := filepath.Join(dir, "plugins", "hitmaker-preview")
	os.MkdirAll(pluginsDir, 0o755)
	os.WriteFile(filepath.Join(pluginsDir, "plugin.json"), []byte(`{
		"id": "hitmaker-preview", "name": "Hitmaker Preview", "version": "1.0.0"
	}`), 0o644)

	handler := handlePluginRegistry(dir)

	t.Run("merges remote registry with local install status", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/plugins/registry", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200; body: %s", rec.Code, rec.Body.String())
		}

		ct := rec.Header().Get("Content-Type")
		if !strings.Contains(ct, "application/json") {
			t.Errorf("Content-Type = %q, want application/json", ct)
		}

		// Parse the annotated response
		type AnnotatedPlugin struct {
			ID               string `json:"id"`
			Name             string `json:"name"`
			Version          string `json:"version"`
			Description      string `json:"description"`
			Author           string `json:"author"`
			DownloadURL      string `json:"downloadUrl"`
			Size             int64  `json:"size"`
			UpdatedAt        string `json:"updatedAt"`
			Installed        bool   `json:"installed"`
			InstalledVersion string `json:"installedVersion"`
			UpdateAvailable  bool   `json:"updateAvailable"`
		}

		var results []AnnotatedPlugin
		if err := json.NewDecoder(rec.Body).Decode(&results); err != nil {
			t.Fatalf("failed to decode response: %v", err)
		}

		if len(results) != 2 {
			t.Fatalf("expected 2 results, got %d", len(results))
		}

		// hitmaker-preview: installed v1.0.0, registry v2.0.0 → update available
		hit := results[0]
		if hit.ID != "hitmaker-preview" {
			t.Errorf("results[0].ID = %q, want hitmaker-preview", hit.ID)
		}
		if !hit.Installed {
			t.Error("hitmaker-preview should be marked installed")
		}
		if hit.InstalledVersion != "1.0.0" {
			t.Errorf("installedVersion = %q, want 1.0.0", hit.InstalledVersion)
		}
		if !hit.UpdateAvailable {
			t.Error("hitmaker-preview should have updateAvailable=true (1.0.0 → 2.0.0)")
		}
		// Verify registry fields are preserved
		if hit.Version != "2.0.0" {
			t.Errorf("version = %q, want 2.0.0", hit.Version)
		}
		if hit.Name != "Hitmaker Preview" {
			t.Errorf("name = %q, want Hitmaker Preview", hit.Name)
		}
		if hit.DownloadURL != "https://example.com/hitmaker.zip" {
			t.Errorf("downloadUrl = %q, want https://example.com/hitmaker.zip", hit.DownloadURL)
		}
		if hit.Size != 8400000 {
			t.Errorf("size = %d, want 8400000", hit.Size)
		}

		// linter: not installed
		lint := results[1]
		if lint.ID != "linter" {
			t.Errorf("results[1].ID = %q, want linter", lint.ID)
		}
		if lint.Installed {
			t.Error("linter should not be marked installed")
		}
		if lint.InstalledVersion != "" {
			t.Errorf("linter installedVersion should be empty, got %q", lint.InstalledVersion)
		}
		if lint.UpdateAvailable {
			t.Error("linter should not have updateAvailable")
		}
	})

	t.Run("installed plugin at same version has no update", func(t *testing.T) {
		// Override registry to match installed version
		sameVer := []RegistryPlugin{{
			ID: "hitmaker-preview", Name: "Hitmaker Preview",
			Version: "1.0.0", DownloadURL: "https://example.com/hitmaker.zip",
		}}
		sameJSON, _ := json.Marshal(sameVer)

		sameFake := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			w.Write(sameJSON)
		}))
		defer sameFake.Close()

		pluginRegistryURL = sameFake.URL

		req := httptest.NewRequest(http.MethodGet, "/plugins/registry", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200", rec.Code)
		}

		var results []struct {
			ID              string `json:"id"`
			Installed       bool   `json:"installed"`
			UpdateAvailable bool   `json:"updateAvailable"`
		}
		json.NewDecoder(rec.Body).Decode(&results)

		if len(results) != 1 {
			t.Fatalf("expected 1 result, got %d", len(results))
		}
		if !results[0].Installed {
			t.Error("should be installed")
		}
		if results[0].UpdateAvailable {
			t.Error("same version should NOT have updateAvailable")
		}
	})

	t.Run("S3 unreachable returns 502", func(t *testing.T) {
		pluginRegistryURL = "http://127.0.0.1:1" // connection refused

		req := httptest.NewRequest(http.MethodGet, "/plugins/registry", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusBadGateway {
			t.Errorf("status = %d, want 502", rec.Code)
		}
	})

	t.Run("S3 returns 500 propagates error", func(t *testing.T) {
		errFake := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(http.StatusInternalServerError)
		}))
		defer errFake.Close()

		pluginRegistryURL = errFake.URL

		req := httptest.NewRequest(http.MethodGet, "/plugins/registry", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusInternalServerError {
			t.Errorf("status = %d, want 500", rec.Code)
		}
	})

	t.Run("invalid JSON from S3 returns 502", func(t *testing.T) {
		badFake := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			w.Write([]byte(`not json`))
		}))
		defer badFake.Close()

		pluginRegistryURL = badFake.URL

		req := httptest.NewRequest(http.MethodGet, "/plugins/registry", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusBadGateway {
			t.Errorf("status = %d, want 502", rec.Code)
		}
	})

	t.Run("empty registry returns empty array", func(t *testing.T) {
		emptyFake := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			w.Write([]byte(`[]`))
		}))
		defer emptyFake.Close()

		pluginRegistryURL = emptyFake.URL

		req := httptest.NewRequest(http.MethodGet, "/plugins/registry", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200", rec.Code)
		}

		var results []json.RawMessage
		json.NewDecoder(rec.Body).Decode(&results)
		if len(results) != 0 {
			t.Errorf("expected empty array, got %d elements", len(results))
		}
	})

	t.Run("wrapped format {plugins:[...]} is accepted", func(t *testing.T) {
		wrapped := `{"plugins": [{"id":"hello","name":"Hello","version":"1.0.0","description":"Hi","downloadUrl":"https://example.com/hello.zip"}]}`
		wrappedFake := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			w.Write([]byte(wrapped))
		}))
		defer wrappedFake.Close()

		pluginRegistryURL = wrappedFake.URL

		req := httptest.NewRequest(http.MethodGet, "/plugins/registry", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200; body: %s", rec.Code, rec.Body.String())
		}

		var results []struct {
			ID string `json:"id"`
		}
		json.NewDecoder(rec.Body).Decode(&results)

		if len(results) != 1 || results[0].ID != "hello" {
			t.Errorf("expected 1 result with id=hello, got %+v", results)
		}
	})

	t.Run("size as string is accepted gracefully", func(t *testing.T) {
		strSizeFake := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			// size is a human-readable string instead of int — old registries may have this
			w.Write([]byte(`[{"id":"test","name":"Test","version":"1.0.0","description":"D","downloadUrl":"https://example.com/t.zip","size":"81M"}]`))
		}))
		defer strSizeFake.Close()

		pluginRegistryURL = strSizeFake.URL

		req := httptest.NewRequest(http.MethodGet, "/plugins/registry", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200; body: %s", rec.Code, rec.Body.String())
		}

		var results []struct {
			ID   string `json:"id"`
			Size int64  `json:"size"`
		}
		if err := json.NewDecoder(rec.Body).Decode(&results); err != nil {
			t.Fatalf("failed to decode response JSON: %v; body: %s", err, rec.Body.String())
		}

		if len(results) != 1 || results[0].ID != "test" {
			t.Errorf("expected 1 result with id=test, got %+v", results)
		}
		// Size string "81M" is not parsed to bytes — stored as 0
		if results[0].Size != 0 {
			t.Errorf("size = %d, want 0 (string fallback)", results[0].Size)
		}
	})

	t.Run("no local plugins dir still works", func(t *testing.T) {
		pluginRegistryURL = fakeS3.URL

		emptyDir := t.TempDir() // no "plugins" subdirectory
		emptyHandler := handlePluginRegistry(emptyDir)

		req := httptest.NewRequest(http.MethodGet, "/plugins/registry", nil)
		rec := httptest.NewRecorder()
		emptyHandler.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200", rec.Code)
		}

		var results []struct {
			Installed bool `json:"installed"`
		}
		json.NewDecoder(rec.Body).Decode(&results)

		for i, r := range results {
			if r.Installed {
				t.Errorf("results[%d] should not be installed (no local plugins)", i)
			}
		}
	})
}

func TestFlexibleSize(t *testing.T) {
	tests := []struct {
		name string
		json string
		want int64
	}{
		{"number", `{"size": 81679231}`, 81679231},
		{"string", `{"size": "81M"}`, 0},
		{"zero", `{"size": 0}`, 0},
		{"absent", `{}`, 0},
		{"null", `{"size": null}`, 0},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			var s struct {
				Size FlexibleSize `json:"size,omitempty"`
			}
			if err := json.Unmarshal([]byte(tt.json), &s); err != nil {
				t.Fatalf("unmarshal failed: %v", err)
			}
			if int64(s.Size) != tt.want {
				t.Errorf("got %d, want %d", s.Size, tt.want)
			}
		})
	}

	t.Run("marshal outputs number", func(t *testing.T) {
		s := struct {
			Size FlexibleSize `json:"size"`
		}{Size: 12345}
		data, err := json.Marshal(s)
		if err != nil {
			t.Fatalf("marshal failed: %v", err)
		}
		if string(data) != `{"size":12345}` {
			t.Errorf("got %s, want {\"size\":12345}", string(data))
		}
	})
}

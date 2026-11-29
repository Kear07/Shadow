package plugin

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// testRegistry is a small fixture used by all tests.
var testRegistry = []RegistryPlugin{
	{
		ID:          "plugin-a",
		Name:        "Plugin A",
		Version:     "1.0.0",
		Description: "Does A things",
		DownloadURL: "https://example.com/a.zip",
	},
	{
		ID:          "plugin-b",
		Name:        "Plugin B",
		Version:     "2.0.0",
		Description: "Does B things",
		DownloadURL: "https://example.com/b.zip",
	},
	{
		ID:          "plugin-no-url",
		Name:        "Plugin No URL",
		Version:     "0.1.0",
		Description: "No download URL",
		DownloadURL: "",
	},
}

func newTestServer(t *testing.T, payload any, status int) *httptest.Server {
	t.Helper()
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(status)
		json.NewEncoder(w).Encode(payload)
	}))
}

func installFakePlugin(t *testing.T, dir, id string) {
	t.Helper()
	pluginDir := filepath.Join(dir, "plugins", id)
	if err := os.MkdirAll(pluginDir, 0o755); err != nil {
		t.Fatal(err)
	}
	manifest := map[string]string{"id": id, "version": "1.0.0"}
	data, _ := json.Marshal(manifest)
	if err := os.WriteFile(filepath.Join(pluginDir, "plugin.json"), data, 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestRegistryCache_Refresh_FlatArray(t *testing.T) {
	srv := newTestServer(t, testRegistry, http.StatusOK)
	defer srv.Close()

	cache := NewRegistryCache(t.TempDir(), srv.URL)
	cache.Refresh()

	all := cache.All()
	if len(all) != 3 {
		t.Fatalf("expected 3 plugins, got %d", len(all))
	}
	if cache.LastFetch().IsZero() {
		t.Fatal("lastFetch should be set after Refresh")
	}
}

func TestRegistryCache_Refresh_WrappedFormat(t *testing.T) {
	wrapped := struct {
		Plugins []RegistryPlugin `json:"plugins"`
	}{Plugins: testRegistry[:2]}

	srv := newTestServer(t, wrapped, http.StatusOK)
	defer srv.Close()

	cache := NewRegistryCache(t.TempDir(), srv.URL)
	cache.Refresh()

	if len(cache.All()) != 2 {
		t.Fatalf("expected 2 plugins (wrapped), got %d", len(cache.All()))
	}
}

func TestRegistryCache_Refresh_PreservesCacheOnFailure(t *testing.T) {
	// First: successful fetch
	srv := newTestServer(t, testRegistry, http.StatusOK)
	cache := NewRegistryCache(t.TempDir(), srv.URL)
	cache.Refresh()
	srv.Close()

	if len(cache.All()) != 3 {
		t.Fatalf("initial fetch should have 3 plugins")
	}

	// Second: failing fetch (server closed) — cache should be preserved
	cache.registryURL = "http://127.0.0.1:1" // unreachable
	cache.HTTPClient = &http.Client{Timeout: 100 * time.Millisecond}
	cache.Refresh()

	if len(cache.All()) != 3 {
		t.Fatalf("cache should be preserved on failure, got %d", len(cache.All()))
	}
}

func TestRegistryCache_GetAvailable_FiltersInstalled(t *testing.T) {
	srv := newTestServer(t, testRegistry, http.StatusOK)
	defer srv.Close()

	dir := t.TempDir()
	installFakePlugin(t, dir, "plugin-a")

	cache := NewRegistryCache(dir, srv.URL)
	cache.Refresh()

	available := cache.GetAvailable()
	// plugin-a: installed → excluded
	// plugin-b: not installed → included
	// plugin-no-url: no URL → excluded
	if len(available) != 1 {
		t.Fatalf("expected 1 available, got %d", len(available))
	}
	if available[0].ID != "plugin-b" {
		t.Fatalf("expected plugin-b, got %s", available[0].ID)
	}
}

func TestRegistryCache_GetByID(t *testing.T) {
	srv := newTestServer(t, testRegistry, http.StatusOK)
	defer srv.Close()

	cache := NewRegistryCache(t.TempDir(), srv.URL)
	cache.Refresh()

	p := cache.GetByID("plugin-b")
	if p == nil {
		t.Fatal("expected to find plugin-b")
	}
	if p.Version != "2.0.0" {
		t.Fatalf("expected version 2.0.0, got %s", p.Version)
	}

	if cache.GetByID("nonexistent") != nil {
		t.Fatal("expected nil for nonexistent plugin")
	}
}

func TestRegistryCache_InstalledPluginIDs(t *testing.T) {
	dir := t.TempDir()
	installFakePlugin(t, dir, "foo")
	installFakePlugin(t, dir, "bar")

	cache := NewRegistryCache(dir, "")
	ids := cache.InstalledPluginIDs()

	if !ids["foo"] || !ids["bar"] {
		t.Fatalf("expected foo and bar to be installed, got %v", ids)
	}
	if ids["baz"] {
		t.Fatalf("baz should not be installed")
	}
}

func TestRegistryCache_Refresh_BadJSON(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte("not json"))
	}))
	defer srv.Close()

	cache := NewRegistryCache(t.TempDir(), srv.URL)
	cache.Refresh()

	// Should have zero plugins, no panic
	if len(cache.All()) != 0 {
		t.Fatalf("expected 0 plugins on bad JSON, got %d", len(cache.All()))
	}
}

func TestRegistryCache_StartStop(t *testing.T) {
	srv := newTestServer(t, testRegistry[:1], http.StatusOK)
	defer srv.Close()

	cache := NewRegistryCache(t.TempDir(), srv.URL)
	cache.interval = 50 * time.Millisecond // fast for test
	cache.Start()

	// Start() calls Refresh() synchronously — cache is populated immediately
	if len(cache.All()) != 1 {
		t.Fatalf("expected 1 plugin after start, got %d", len(cache.All()))
	}

	cache.Stop()
	// Should not panic after stop
}

func TestRegistryCache_FallbackKeywords(t *testing.T) {
	// Registry entry with known plugin ID but no keywords from S3
	registry := []RegistryPlugin{
		{
			ID:          "hitmaker-preview",
			Name:        "Hitmaker Preview",
			Version:     "1.0.0",
			Description: "Preview hits",
			DownloadURL: "https://example.com/hitmaker.zip",
			Keywords:    nil, // no keywords from S3
		},
		{
			ID:          "plugin-unknown",
			Name:        "Unknown Plugin",
			Version:     "1.0.0",
			Description: "Something",
			DownloadURL: "https://example.com/unknown.zip",
			Keywords:    nil, // no fallback mapping exists
		},
	}

	srv := newTestServer(t, registry, http.StatusOK)
	defer srv.Close()

	cache := NewRegistryCache(t.TempDir(), srv.URL)
	cache.Refresh()

	all := cache.All()
	if len(all) != 2 {
		t.Fatalf("expected 2 plugins, got %d", len(all))
	}

	// hitmaker-preview should get fallback keywords
	var hitmaker *RegistryPlugin
	var unknown *RegistryPlugin
	for i := range all {
		switch all[i].ID {
		case "hitmaker-preview":
			hitmaker = &all[i]
		case "plugin-unknown":
			unknown = &all[i]
		}
	}

	if hitmaker == nil {
		t.Fatal("hitmaker-preview not found")
	}
	if len(hitmaker.Keywords) == 0 {
		t.Fatal("hitmaker-preview should have fallback keywords after Refresh")
	}
	// Check a few expected keywords
	found := false
	for _, kw := range hitmaker.Keywords {
		if kw == "hitmaker" {
			found = true
			break
		}
	}
	if !found {
		t.Fatalf("expected 'hitmaker' in keywords, got %v", hitmaker.Keywords)
	}

	if unknown == nil {
		t.Fatal("plugin-unknown not found")
	}
	if len(unknown.Keywords) != 0 {
		t.Fatalf("plugin-unknown should have no keywords (no fallback), got %v", unknown.Keywords)
	}
}

func TestRegistryCache_KeywordsFromRegistry_NotOverridden(t *testing.T) {
	// If the S3 registry already provides keywords, fallback should NOT override them
	registry := []RegistryPlugin{
		{
			ID:          "hitmaker-preview",
			Name:        "Hitmaker Preview",
			Version:     "1.0.0",
			Description: "Preview hits",
			DownloadURL: "https://example.com/hitmaker.zip",
			Keywords:    []string{"custom-keyword"},
		},
	}

	srv := newTestServer(t, registry, http.StatusOK)
	defer srv.Close()

	cache := NewRegistryCache(t.TempDir(), srv.URL)
	cache.Refresh()

	all := cache.All()
	if len(all) != 1 {
		t.Fatalf("expected 1 plugin, got %d", len(all))
	}
	if len(all[0].Keywords) != 1 || all[0].Keywords[0] != "custom-keyword" {
		t.Fatalf("keywords from registry should not be overridden, got %v", all[0].Keywords)
	}
}

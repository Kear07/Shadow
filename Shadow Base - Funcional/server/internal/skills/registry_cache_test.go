package skills

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestRegistryCache_Refresh(t *testing.T) {
	skills := []RegistrySkill{
		{ID: "ui-ux-pro-max", Name: "UI/UX Pro Max", Version: "1.0.0", Description: "Design intelligence", DownloadURL: "https://example.com/ui.zip"},
		{ID: "skill-creator", Name: "Skill Creator", Version: "0.5.0", Description: "Create skills", DownloadURL: "https://example.com/creator.zip"},
	}
	body, _ := json.Marshal(skills)

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Write(body)
	}))
	defer srv.Close()

	cache := NewSkillsRegistryCache(nil, srv.URL)
	cache.Refresh()

	all := cache.All()
	if len(all) != 2 {
		t.Fatalf("expected 2 skills, got %d", len(all))
	}
	if all[0].ID != "ui-ux-pro-max" {
		t.Errorf("expected ui-ux-pro-max, got %s", all[0].ID)
	}
	if cache.LastFetch().IsZero() {
		t.Error("lastFetch should not be zero after refresh")
	}
}

func TestRegistryCache_WrappedFormat(t *testing.T) {
	wrapped := struct {
		Skills []RegistrySkill `json:"skills"`
	}{
		Skills: []RegistrySkill{
			{ID: "test-skill", Name: "Test", Version: "1.0.0", DownloadURL: "https://example.com/test.zip"},
		},
	}
	body, _ := json.Marshal(wrapped)

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Write(body)
	}))
	defer srv.Close()

	cache := NewSkillsRegistryCache(nil, srv.URL)
	cache.Refresh()

	if len(cache.All()) != 1 {
		t.Fatalf("expected 1 skill from wrapped format, got %d", len(cache.All()))
	}
}

func TestRegistryCache_GetByID(t *testing.T) {
	skills := []RegistrySkill{
		{ID: "skill-a", Name: "A", Version: "1.0.0", DownloadURL: "https://example.com/a.zip"},
		{ID: "skill-b", Name: "B", Version: "2.0.0", DownloadURL: "https://example.com/b.zip"},
	}
	body, _ := json.Marshal(skills)

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Write(body)
	}))
	defer srv.Close()

	cache := NewSkillsRegistryCache(nil, srv.URL)
	cache.Refresh()

	found := cache.GetByID("skill-b")
	if found == nil {
		t.Fatal("expected to find skill-b")
	}
	if found.Name != "B" {
		t.Errorf("expected name B, got %s", found.Name)
	}

	notFound := cache.GetByID("nonexistent")
	if notFound != nil {
		t.Error("expected nil for nonexistent skill")
	}
}

func TestRegistryCache_GetAvailable_NoManager(t *testing.T) {
	skills := []RegistrySkill{
		{ID: "skill-a", Name: "A", DownloadURL: "https://example.com/a.zip"},
		{ID: "skill-b", Name: "B", DownloadURL: ""}, // no download URL
	}
	body, _ := json.Marshal(skills)

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Write(body)
	}))
	defer srv.Close()

	cache := NewSkillsRegistryCache(nil, srv.URL) // nil manager = nothing installed
	cache.Refresh()

	available := cache.GetAvailable()
	if len(available) != 1 {
		t.Fatalf("expected 1 available (no downloadUrl filtered), got %d", len(available))
	}
	if available[0].ID != "skill-a" {
		t.Errorf("expected skill-a, got %s", available[0].ID)
	}
}

func TestRegistryCache_FallbackKeywords(t *testing.T) {
	skills := []RegistrySkill{
		{ID: "ui-ux-pro-max", Name: "UI/UX", DownloadURL: "https://example.com/ui.zip"},
	}
	body, _ := json.Marshal(skills)

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Write(body)
	}))
	defer srv.Close()

	cache := NewSkillsRegistryCache(nil, srv.URL)
	cache.Refresh()

	all := cache.All()
	if len(all[0].Keywords) == 0 {
		t.Error("expected fallback keywords for ui-ux-pro-max")
	}
}

func TestRegistryCache_FailedRefresh_KeepsStale(t *testing.T) {
	callCount := 0
	skills := []RegistrySkill{
		{ID: "stale-skill", Name: "Stale", DownloadURL: "https://example.com/s.zip"},
	}
	body, _ := json.Marshal(skills)

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		callCount++
		if callCount == 1 {
			w.Write(body)
		} else {
			w.WriteHeader(http.StatusInternalServerError)
		}
	}))
	defer srv.Close()

	cache := NewSkillsRegistryCache(nil, srv.URL)
	cache.Refresh() // first: success
	if len(cache.All()) != 1 {
		t.Fatal("expected 1 skill after first refresh")
	}

	cache.Refresh() // second: fail
	if len(cache.All()) != 1 {
		t.Fatal("expected stale cache preserved after failed refresh")
	}
}

func TestRegistryCache_StopIdempotent(t *testing.T) {
	cache := NewSkillsRegistryCache(nil, "http://localhost:0/nope")
	cache.Stop()
	cache.Stop() // should not panic
}

func TestRegistryCache_StartStop(t *testing.T) {
	skills := []RegistrySkill{}
	body, _ := json.Marshal(skills)

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Write(body)
	}))
	defer srv.Close()

	cache := NewSkillsRegistryCache(nil, srv.URL)
	cache.interval = 10 * time.Millisecond
	cache.Start()
	time.Sleep(50 * time.Millisecond) // let a few ticks happen
	cache.Stop()
	// Should not hang or panic
}

package api

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/kear07/ghost-server/internal/skills"
)

// newTestSkillsManager creates a skills.Manager with a temp dir and optional skills.
func newTestSkillsManager(t *testing.T, skillDefs map[string]string) *skills.Manager {
	t.Helper()
	dir := t.TempDir()
	skillsDir := filepath.Join(dir, "skills")
	os.MkdirAll(skillsDir, 0o755)

	for slug, content := range skillDefs {
		skillDir := filepath.Join(skillsDir, slug)
		os.MkdirAll(skillDir, 0o755)
		os.WriteFile(filepath.Join(skillDir, "SKILL.md"), []byte(content), 0o644)
	}

	mgr := skills.NewManager(skillsDir)
	mgr.LoadAll()
	return mgr
}

// createSkillZip builds a valid skill zip in memory and returns the bytes.
func createSkillZip(t *testing.T, slug, skillMD string, extraFiles map[string]string) []byte {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)

	// SKILL.md
	fw, err := zw.Create(slug + "/SKILL.md")
	if err != nil {
		t.Fatal(err)
	}
	fw.Write([]byte(skillMD))

	// Extra files
	for name, content := range extraFiles {
		fw, err := zw.Create(slug + "/" + name)
		if err != nil {
			t.Fatal(err)
		}
		fw.Write([]byte(content))
	}

	zw.Close()
	return buf.Bytes()
}

// ---------------------------------------------------------------------------
// TestHandleSkillsRegistry
// ---------------------------------------------------------------------------

func TestHandleSkillsRegistry(t *testing.T) {
	registryData := []RegistrySkill{
		{
			ID: "code-review", Name: "Code Review",
			Version: testSkillVersion, Description: "Review code quality",
			Author: "shadow", Category: "development",
			Tags: []string{"code", "review"},
			HasScripts: false,
			DownloadURL: "https://example.com/code-review-v2.0.0.zip",
			Size: 925, UpdatedAt: "2026-03-10T12:00:00Z",
		},
		{
			ID: "ui-ux-pro-max", Name: "UI/UX Pro Max",
			Version: "1.0.0", Description: "Design intelligence",
			Author: "shadow", Category: "design",
			Tags: []string{"ui", "ux"},
			HasScripts: true,
			DownloadURL: "https://example.com/ui-ux-pro-max-v1.0.0.zip",
			Size: 171249,
		},
	}
	registryJSON, _ := json.Marshal(registryData)

	fakeS3 := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", contentTypeJSON)
		w.Write(registryJSON)
	}))
	defer fakeS3.Close()

	origURL := skillsRegistryURL
	skillsRegistryURL = fakeS3.URL
	t.Cleanup(func() { skillsRegistryURL = origURL })

	// Local manager with code-review v1.0.0 installed
	mgr := newTestSkillsManager(t, map[string]string{
		"code-review": "---\nname: Code Review\nmetadata:\n  version: \"1.0.0\"\n---\n# Code Review\n",
	})

	handler := handleSkillsRegistry(mgr)

	t.Run("merges registry with local install status", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/skills/registry", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200; body: %s", rec.Code, rec.Body.String())
		}

		var results []AnnotatedRegistrySkill
		if err := json.NewDecoder(rec.Body).Decode(&results); err != nil {
			t.Fatalf("decode: %v", err)
		}

		if len(results) != 2 {
			t.Fatalf("expected 2 results, got %d", len(results))
		}

		// code-review: installed v1.0.0, registry v2.0.0 → update available
		cr := results[0]
		if cr.ID != "code-review" {
			t.Errorf("results[0].ID = %q, want code-review", cr.ID)
		}
		if !cr.Installed {
			t.Error("code-review should be marked installed")
		}
		if cr.InstalledVersion != "1.0.0" {
			t.Errorf("installedVersion = %q, want 1.0.0", cr.InstalledVersion)
		}
		if !cr.UpdateAvailable {
			t.Error("should have updateAvailable (1.0.0 → 2.0.0)")
		}
		if cr.Version != testSkillVersion {
			t.Errorf("version = %q, want 2.0.0", cr.Version)
		}
		if cr.Category != "development" {
			t.Errorf("category = %q, want development", cr.Category)
		}
		if len(cr.Tags) != 2 || cr.Tags[0] != "code" {
			t.Errorf("tags = %v, want [code review]", cr.Tags)
		}

		// ui-ux-pro-max: not installed
		ux := results[1]
		if ux.Installed {
			t.Error("ui-ux-pro-max should not be installed")
		}
		if ux.UpdateAvailable {
			t.Error("ui-ux-pro-max should not have updateAvailable")
		}
		if !ux.HasScripts {
			t.Error("ui-ux-pro-max should have hasScripts=true")
		}
	})

	t.Run("same version has no update", func(t *testing.T) {
		sameVer := []RegistrySkill{{
			ID: "code-review", Name: "Code Review",
			Version: "1.0.0", DownloadURL: "https://example.com/cr.zip",
		}}
		sameJSON, _ := json.Marshal(sameVer)
		sameFake := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Write(sameJSON)
		}))
		defer sameFake.Close()
		skillsRegistryURL = sameFake.URL

		req := httptest.NewRequest(http.MethodGet, "/skills/registry", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		var results []AnnotatedRegistrySkill
		json.NewDecoder(rec.Body).Decode(&results)
		if len(results) != 1 {
			t.Fatalf("expected 1, got %d", len(results))
		}
		if results[0].UpdateAvailable {
			t.Error("same version should not have updateAvailable")
		}
	})

	t.Run("S3 unreachable returns 502", func(t *testing.T) {
		skillsRegistryURL = "http://127.0.0.1:1"

		req := httptest.NewRequest(http.MethodGet, "/skills/registry", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusBadGateway {
			t.Errorf("status = %d, want 502", rec.Code)
		}
	})

	t.Run("invalid JSON returns 502", func(t *testing.T) {
		badFake := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Write([]byte("not json"))
		}))
		defer badFake.Close()
		skillsRegistryURL = badFake.URL

		req := httptest.NewRequest(http.MethodGet, "/skills/registry", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusBadGateway {
			t.Errorf("status = %d, want 502", rec.Code)
		}
	})
}

// ---------------------------------------------------------------------------
// TestHandleInstallRegistrySkill
// ---------------------------------------------------------------------------

func TestHandleInstallRegistrySkill(t *testing.T) {
	skillContent := "---\nname: Test Skill\nmetadata:\n  version: \"1.0.0\"\n---\n# Test\n"
	zipBytes := createSkillZip(t, "test-skill", skillContent, map[string]string{
		"scripts/run.sh": "#!/bin/bash\necho hello",
	})

	// Registry pointing to our fake zip server
	registryData := []RegistrySkill{{
		ID: "test-skill", Name: "Test Skill",
		Version: "1.0.0", DownloadURL: "PLACEHOLDER",
		Author: "shadow",
	}}

	var fakeZipServer *httptest.Server
	fakeZipServer = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasSuffix(r.URL.Path, ".zip") {
			w.Header().Set("Content-Type", "application/zip")
			w.Write(zipBytes)
			return
		}
		// Registry
		registryData[0].DownloadURL = fakeZipServer.URL + "/test-skill-v1.0.0.zip"
		j, _ := json.Marshal(registryData)
		w.Header().Set("Content-Type", contentTypeJSON)
		w.Write(j)
	}))
	defer fakeZipServer.Close()

	origURL := skillsRegistryURL
	t.Cleanup(func() { skillsRegistryURL = origURL })

	t.Run("installs skill from registry successfully", func(t *testing.T) {
		skillsRegistryURL = fakeZipServer.URL + "/registry.json"

		dir := t.TempDir()
		skillsDir := filepath.Join(dir, "skills")
		os.MkdirAll(skillsDir, 0o755)
		mgr := skills.NewManager(skillsDir)
		mgr.LoadAll()

		hub := NewSSEHub()
	t.Cleanup(func() { hub.Stop() })
		handler := handleInstallRegistrySkill(mgr, hub, nil)

		body, _ := json.Marshal(installRegistryRequest{SkillID: "test-skill"})
		req := httptest.NewRequest(http.MethodPost, "/skills/install-registry", bytes.NewReader(body))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusCreated {
			t.Fatalf("status = %d, want 201; body: %s", rec.Code, rec.Body.String())
		}

		var result map[string]any
		json.NewDecoder(rec.Body).Decode(&result)

		if result["slug"] != "test-skill" {
			t.Errorf("slug = %v, want test-skill", result["slug"])
		}
		if result["version"] != "1.0.0" {
			t.Errorf("version = %v, want 1.0.0", result["version"])
		}

		// Verify files extracted
		skillMD := filepath.Join(skillsDir, "test-skill", "SKILL.md")
		if _, err := os.Stat(skillMD); err != nil {
			t.Errorf("SKILL.md should exist: %v", err)
		}

		scriptFile := filepath.Join(skillsDir, "test-skill", "scripts", "run.sh")
		if info, err := os.Stat(scriptFile); err != nil {
			t.Errorf("scripts/run.sh should exist: %v", err)
		} else if runtime.GOOS != "windows" && info.Mode().Perm()&0o111 == 0 {
			t.Error("scripts/run.sh should be executable")
		}
	})

	t.Run("missing skillId returns 400", func(t *testing.T) {
		mgr := newTestSkillsManager(t, nil)
		hub := NewSSEHub()
	t.Cleanup(func() { hub.Stop() })
		handler := handleInstallRegistrySkill(mgr, hub, nil)

		body, _ := json.Marshal(installRegistryRequest{})
		req := httptest.NewRequest(http.MethodPost, "/skills/install-registry", bytes.NewReader(body))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusBadRequest {
			t.Errorf("status = %d, want 400", rec.Code)
		}
	})

	t.Run("skill not in registry returns 404", func(t *testing.T) {
		skillsRegistryURL = fakeZipServer.URL + "/registry.json"

		mgr := newTestSkillsManager(t, nil)
		hub := NewSSEHub()
	t.Cleanup(func() { hub.Stop() })
		handler := handleInstallRegistrySkill(mgr, hub, nil)

		body, _ := json.Marshal(installRegistryRequest{SkillID: "nonexistent"})
		req := httptest.NewRequest(http.MethodPost, "/skills/install-registry", bytes.NewReader(body))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusNotFound {
			t.Errorf("status = %d, want 404; body: %s", rec.Code, rec.Body.String())
		}
	})

	t.Run("invalid JSON body returns 400", func(t *testing.T) {
		mgr := newTestSkillsManager(t, nil)
		hub := NewSSEHub()
	t.Cleanup(func() { hub.Stop() })
		handler := handleInstallRegistrySkill(mgr, hub, nil)

		req := httptest.NewRequest(http.MethodPost, "/skills/install-registry", strings.NewReader("not json"))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusBadRequest {
			t.Errorf("status = %d, want 400", rec.Code)
		}
	})

	t.Run("replaces existing skill on reinstall", func(t *testing.T) {
		skillsRegistryURL = fakeZipServer.URL + "/registry.json"

		dir := t.TempDir()
		skillsDir := filepath.Join(dir, "skills")
		// Pre-install an older version
		oldDir := filepath.Join(skillsDir, "test-skill")
		os.MkdirAll(oldDir, 0o755)
		os.WriteFile(filepath.Join(oldDir, "SKILL.md"), []byte("---\nname: Old\n---\n# Old\n"), 0o644)
		os.WriteFile(filepath.Join(oldDir, "OLD_FILE.txt"), []byte("should be removed"), 0o644)

		mgr := skills.NewManager(skillsDir)
		mgr.LoadAll()
		hub := NewSSEHub()
	t.Cleanup(func() { hub.Stop() })
		handler := handleInstallRegistrySkill(mgr, hub, nil)

		body, _ := json.Marshal(installRegistryRequest{SkillID: "test-skill"})
		req := httptest.NewRequest(http.MethodPost, "/skills/install-registry", bytes.NewReader(body))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusCreated {
			t.Fatalf("status = %d, want 201; body: %s", rec.Code, rec.Body.String())
		}

		// Old file should be gone
		if _, err := os.Stat(filepath.Join(oldDir, "OLD_FILE.txt")); !os.IsNotExist(err) {
			t.Error("OLD_FILE.txt should have been removed during reinstall")
		}

		// New SKILL.md should exist
		data, err := os.ReadFile(filepath.Join(oldDir, "SKILL.md"))
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(string(data), "Test Skill") {
			t.Error("SKILL.md should contain new content")
		}
	})
}

// ---------------------------------------------------------------------------
// TestHandleDeleteSkill
// ---------------------------------------------------------------------------

func TestHandleDeleteSkill(t *testing.T) {
	t.Run("default source is agent", func(t *testing.T) {
		mgr := newTestSkillsManager(t, map[string]string{
			"my-skill": "---\nname: My Skill\n---\n# Skill\n",
		})
		hub := NewSSEHub()
	t.Cleanup(func() { hub.Stop() })
		handler := handleDeleteSkill(mgr, hub, nil)

		// No ?source param → defaults to "agent"
		req := httptest.NewRequest(http.MethodDelete, "/skills/my-skill", nil)
		req.SetPathValue("slug", "my-skill")
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200; body: %s", rec.Code, rec.Body.String())
		}

		var result map[string]string
		_ = json.NewDecoder(rec.Body).Decode(&result)
		if result["status"] != "removed" {
			t.Errorf("expected status=removed, got %q", result["status"])
		}
	})

	t.Run("explicit source=agent", func(t *testing.T) {
		mgr := newTestSkillsManager(t, map[string]string{
			"explicit-skill": "---\nname: Explicit\n---\n# Skill\n",
		})
		hub := NewSSEHub()
	t.Cleanup(func() { hub.Stop() })
		handler := handleDeleteSkill(mgr, hub, nil)

		req := httptest.NewRequest(http.MethodDelete, "/skills/explicit-skill?source=agent", nil)
		req.SetPathValue("slug", "explicit-skill")
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("status = %d, want 200; body: %s", rec.Code, rec.Body.String())
		}
	})

	t.Run("invalid source returns 400", func(t *testing.T) {
		mgr := newTestSkillsManager(t, nil)
		hub := NewSSEHub()
	t.Cleanup(func() { hub.Stop() })
		handler := handleDeleteSkill(mgr, hub, nil)

		req := httptest.NewRequest(http.MethodDelete, "/skills/x?source=invalid", nil)
		req.SetPathValue("slug", "x")
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusBadRequest {
			t.Errorf("status = %d, want 400", rec.Code)
		}
	})

	t.Run("missing slug returns 400", func(t *testing.T) {
		mgr := newTestSkillsManager(t, nil)
		hub := NewSSEHub()
	t.Cleanup(func() { hub.Stop() })
		handler := handleDeleteSkill(mgr, hub, nil)

		req := httptest.NewRequest(http.MethodDelete, "/skills/", nil)
		req.SetPathValue("slug", "")
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusBadRequest {
			t.Errorf("status = %d, want 400", rec.Code)
		}
	})
}

// ---------------------------------------------------------------------------
// TestHandleInstallSkill_ScopeConstants
// ---------------------------------------------------------------------------

func TestHandleInstallSkill_ScopeDefaults(t *testing.T) {
	// We can't easily test a full install (needs GitHub), but we can test
	// the scope/source path where req.Scope == "project" with no project dir → 400.
	t.Run("scope=project without project dir returns 400", func(t *testing.T) {
		mgr := newTestSkillsManager(t, nil)
		hub := NewSSEHub()
	t.Cleanup(func() { hub.Stop() })
		installer := skills.NewGitHubInstaller("")
		handler := handleInstallSkill(mgr, installer, hub, nil)

		body, _ := json.Marshal(installSkillRequest{
			Repo:  "owner/repo",
			Scope: "project",
		})
		req := httptest.NewRequest(http.MethodPost, "/skills/install", bytes.NewReader(body))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusBadRequest {
			t.Errorf("status = %d, want 400; body: %s", rec.Code, rec.Body.String())
		}
	})

	t.Run("missing repo returns 400", func(t *testing.T) {
		mgr := newTestSkillsManager(t, nil)
		hub := NewSSEHub()
	t.Cleanup(func() { hub.Stop() })
		installer := skills.NewGitHubInstaller("")
		handler := handleInstallSkill(mgr, installer, hub, nil)

		body, _ := json.Marshal(installSkillRequest{})
		req := httptest.NewRequest(http.MethodPost, "/skills/install", bytes.NewReader(body))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusBadRequest {
			t.Errorf("status = %d, want 400", rec.Code)
		}
	})
}

// ---------------------------------------------------------------------------
// TestExtractSkillZip
// ---------------------------------------------------------------------------

func TestExtractSkillZip(t *testing.T) {
	t.Run("extracts valid zip", func(t *testing.T) {
		content := "---\nname: My Skill\n---\n# Hello\n"
		zipBytes := createSkillZip(t, "my-skill", content, nil)

		dir := t.TempDir()
		tmpZip := filepath.Join(dir, "test.zip")
		os.WriteFile(tmpZip, zipBytes, 0o644)

		destDir := filepath.Join(dir, "dest")
		os.MkdirAll(destDir, 0o755)

		slug, err := extractSkillZip(tmpZip, destDir)
		if err != nil {
			t.Fatal(err)
		}
		if slug != "my-skill" {
			t.Errorf("slug = %q, want my-skill", slug)
		}

		// SKILL.md should exist
		data, err := os.ReadFile(filepath.Join(destDir, "my-skill", "SKILL.md"))
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(string(data), "My Skill") {
			t.Error("SKILL.md content mismatch")
		}
	})

	t.Run("rejects zip without SKILL.md", func(t *testing.T) {
		var buf bytes.Buffer
		zw := zip.NewWriter(&buf)
		fw, _ := zw.Create("bad-skill/README.md")
		fw.Write([]byte("# No SKILL.md here"))
		zw.Close()

		dir := t.TempDir()
		tmpZip := filepath.Join(dir, "bad.zip")
		os.WriteFile(tmpZip, buf.Bytes(), 0o644)

		destDir := filepath.Join(dir, "dest")
		os.MkdirAll(destDir, 0o755)

		_, err := extractSkillZip(tmpZip, destDir)
		if err == nil || !strings.Contains(err.Error(), "SKILL.md") {
			t.Errorf("expected error about missing SKILL.md, got: %v", err)
		}

		// Should have been cleaned up
		if _, err := os.Stat(filepath.Join(destDir, "bad-skill")); !os.IsNotExist(err) {
			t.Error("bad-skill dir should have been cleaned up")
		}
	})

	t.Run("scripts are executable", func(t *testing.T) {
		content := "---\nname: Script Skill\n---\n# Script\n"
		zipBytes := createSkillZip(t, "script-skill", content, map[string]string{
			"scripts/run.sh": "#!/bin/bash\necho hi",
		})

		dir := t.TempDir()
		tmpZip := filepath.Join(dir, "test.zip")
		os.WriteFile(tmpZip, zipBytes, 0o644)

		destDir := filepath.Join(dir, "dest")
		os.MkdirAll(destDir, 0o755)

		extractSkillZip(tmpZip, destDir)

		info, err := os.Stat(filepath.Join(destDir, "script-skill", "scripts", "run.sh"))
		if err != nil {
			t.Fatal(err)
		}
		if runtime.GOOS != "windows" && info.Mode().Perm()&0o111 == 0 {
			t.Error("scripts/run.sh should be executable")
		}
	})
}

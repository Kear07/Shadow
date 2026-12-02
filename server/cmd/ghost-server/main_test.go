package main

import (
	"os"
	"path/filepath"
	"testing"

)

// ──────────────────────────────────────────────────────────────────────
// loadEnvFileIfSet
// ──────────────────────────────────────────────────────────────────────

func TestLoadEnvFileIfSet_NoEnvVar(t *testing.T) {
	t.Setenv("SHADOW_ENV_FILE", "")
	// Should return immediately without error.
	loadEnvFileIfSet()
}

func TestLoadEnvFileIfSet_ValidFile(t *testing.T) {
	dir := t.TempDir()
	envFile := filepath.Join(dir, ".env")
	os.WriteFile(envFile, []byte("TEST_LOAD_ENV_MAIN=loaded\n"), 0644)
	defer os.Unsetenv("TEST_LOAD_ENV_MAIN")

	t.Setenv("SHADOW_ENV_FILE", envFile)
	loadEnvFileIfSet()

	if got := os.Getenv("TEST_LOAD_ENV_MAIN"); got != "loaded" {
		t.Errorf("expected 'loaded', got %q", got)
	}
}

func TestLoadEnvFileIfSet_MissingFile(t *testing.T) {
	t.Setenv("SHADOW_ENV_FILE", "/nonexistent/path/.env")
	// Should log warning but not panic.
	loadEnvFileIfSet()
}

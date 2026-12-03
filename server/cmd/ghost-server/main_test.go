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

// ──────────────────────────────────────────────────────────────────────
// resolveTokenRotator — fail closed
// ──────────────────────────────────────────────────────────────────────

func TestResolveTokenRotator_FailsClosedWithoutToken(t *testing.T) {
	rotator, err := resolveTokenRotator("", false)
	if err == nil {
		t.Fatal("expected an error when GHOST_AUTH_TOKEN is empty and --insecure-no-auth is not given")
	}
	if rotator != nil {
		t.Fatalf("expected a nil rotator, got %#v", rotator)
	}
}

func TestResolveTokenRotator_BlankTokenFailsClosed(t *testing.T) {
	rotator, err := resolveTokenRotator("   \t\n ", false)
	if err == nil {
		t.Fatal("expected an error for a whitespace-only token")
	}
	if rotator != nil {
		t.Fatalf("expected a nil rotator, got %#v", rotator)
	}
}

func TestResolveTokenRotator_InsecureOptOut(t *testing.T) {
	rotator, err := resolveTokenRotator("", true)
	if err != nil {
		t.Fatalf("expected no error with --insecure-no-auth, got %v", err)
	}
	if rotator != nil {
		t.Fatalf("expected a nil rotator (auth disabled), got %#v", rotator)
	}
}

func TestResolveTokenRotator_WithToken(t *testing.T) {
	rotator, err := resolveTokenRotator("bootstrap-abc", false)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if rotator == nil {
		t.Fatal("expected a rotator when GHOST_AUTH_TOKEN is set")
	}
	if _, _, ok := rotator.ExchangeBootstrap("bootstrap-abc"); !ok {
		t.Error("expected the rotator to accept the bootstrap it was built with")
	}
	if _, _, ok := rotator.ExchangeBootstrap("outro-valor"); ok {
		t.Error("expected the rotator to reject a different bootstrap")
	}
}

func TestResolveTokenRotator_TrimsWhitespace(t *testing.T) {
	rotator, err := resolveTokenRotator("  bootstrap-abc\n", false)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if rotator == nil {
		t.Fatal("expected a rotator")
	}
	if _, _, ok := rotator.ExchangeBootstrap("bootstrap-abc"); !ok {
		t.Error("expected the trimmed bootstrap to be accepted")
	}
}

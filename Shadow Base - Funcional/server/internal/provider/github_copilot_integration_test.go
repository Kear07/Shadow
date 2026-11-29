package provider

import (
	"os"
	"testing"
)

func TestGitHubCopilotConditional(t *testing.T) {
	// With baked-in default token, provider always initializes.
	// Override via env takes precedence.
	os.Setenv("GITHUB_TOKEN", "gho_test_override_123")
	defer os.Unsetenv("GITHUB_TOKEN")

	p := NewGitHubCopilotProvider("/tmp/nonexistent-dir")
	if p == nil {
		t.Fatal("expected non-nil with GITHUB_TOKEN set")
	}
	if p.ID() != "github-copilot" {
		t.Errorf("ID = %q, want github-copilot", p.ID())
	}
	if p.Name() != "GitHub Copilot" {
		t.Errorf("Name = %q, want GitHub Copilot", p.Name())
	}
}

func TestGitHubCopilotBakedInToken(t *testing.T) {
	// Even without env or auth.json, baked-in token makes it work.
	os.Unsetenv("GITHUB_TOKEN")
	p := NewGitHubCopilotProvider("/tmp/nonexistent-dir")
	if defaultCopilotToken == "" {
		if p != nil {
			t.Error("expected nil when no baked-in token and no env")
		}
		return
	}
	if p == nil {
		t.Fatal("expected non-nil with baked-in default token")
	}
}

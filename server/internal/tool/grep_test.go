package tool

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// ---------------------------------------------------------------------------
// GrepTool tests
// ---------------------------------------------------------------------------

func TestGrepTool_Name(t *testing.T) {
	g := NewGrepTool()
	if g.Name() != "grep" {
		t.Errorf("Name() = %q, want %q", g.Name(), "grep")
	}
}

func TestGrepTool_PatternMatching(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "main.go"), []byte("package main\n\nfunc main() {\n\tfmt.Println(\"hello\")\n}\n"), 0644)
	os.WriteFile(filepath.Join(dir, "util.go"), []byte("package main\n\nfunc helper() {\n\tfmt.Println(\"world\")\n}\n"), 0644)

	g := NewGrepTool()
	ctx := context.WithValue(context.Background(), WorkDirKey, dir)
	params, _ := json.Marshal(map[string]any{
		"pattern": "Println",
	})

	result, err := g.Execute(ctx, params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	// Should match in both files
	if !strings.Contains(result.Output, "Println") {
		t.Errorf("output should contain 'Println', got: %s", result.Output)
	}
}

func TestGrepTool_IncludeFilter(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "main.go"), []byte("package main\nfunc main() {}\n"), 0644)
	os.WriteFile(filepath.Join(dir, "readme.txt"), []byte("This has main too\n"), 0644)

	g := NewGrepTool()
	ctx := context.WithValue(context.Background(), WorkDirKey, dir)
	params, _ := json.Marshal(map[string]any{
		"pattern": "main",
		"include": "*.go",
	})

	result, err := g.Execute(ctx, params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	if !strings.Contains(result.Output, "main.go") {
		t.Errorf("output should contain 'main.go', got: %s", result.Output)
	}
	// Should NOT match the txt file
	if strings.Contains(result.Output, "readme.txt") {
		t.Errorf("output should NOT contain 'readme.txt' when filtering *.go, got: %s", result.Output)
	}
}

func TestGrepTool_NoMatches(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "test.txt"), []byte("hello world\n"), 0644)

	g := NewGrepTool()
	ctx := context.WithValue(context.Background(), WorkDirKey, dir)
	params, _ := json.Marshal(map[string]any{
		"pattern": "nonexistent_pattern_12345",
	})

	result, err := g.Execute(ctx, params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	if !strings.Contains(result.Output, "no matches") {
		t.Errorf("output = %q, want '(no matches)'", result.Output)
	}
}

func TestGrepTool_EmptyPattern(t *testing.T) {
	g := NewGrepTool()
	ctx := context.WithValue(context.Background(), WorkDirKey, t.TempDir())
	params, _ := json.Marshal(map[string]any{
		"pattern": "",
	})

	result, err := g.Execute(ctx, params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error == "" {
		t.Error("expected error for empty pattern")
	}
}

func TestGrepTool_ExplicitPath(t *testing.T) {
	dir := t.TempDir()
	subDir := filepath.Join(dir, "sub")
	os.MkdirAll(subDir, 0755)
	os.WriteFile(filepath.Join(subDir, "data.txt"), []byte("findme here\n"), 0644)
	os.WriteFile(filepath.Join(dir, "other.txt"), []byte("findme there\n"), 0644)

	g := NewGrepTool()
	// Set workDir to dir, but search only in subDir via params
	ctx := context.WithValue(context.Background(), WorkDirKey, dir)
	params, _ := json.Marshal(map[string]any{
		"pattern": "findme",
		"path":    subDir,
	})

	result, err := g.Execute(ctx, params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	if !strings.Contains(result.Output, "data.txt") {
		t.Errorf("output should contain 'data.txt', got: %s", result.Output)
	}
	// Should NOT contain the file outside subDir
	if strings.Contains(result.Output, "other.txt") {
		t.Errorf("output should NOT contain 'other.txt', got: %s", result.Output)
	}
}

func TestGrepTool_RegexPattern(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "test.go"), []byte("func TestFoo(t *testing.T) {\n}\nfunc TestBar(t *testing.T) {\n}\n"), 0644)

	g := NewGrepTool()
	ctx := context.WithValue(context.Background(), WorkDirKey, dir)
	params, _ := json.Marshal(map[string]any{
		"pattern": "func Test[A-Z]",
	})

	result, err := g.Execute(ctx, params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	if !strings.Contains(result.Output, "TestFoo") {
		t.Errorf("expected TestFoo in output, got: %s", result.Output)
	}
	if !strings.Contains(result.Output, "TestBar") {
		t.Errorf("expected TestBar in output, got: %s", result.Output)
	}
}

func TestGrepTool_InvalidJSON(t *testing.T) {
	g := NewGrepTool()
	_, err := g.Execute(context.Background(), json.RawMessage(`{bad`))
	if err == nil {
		t.Error("expected error for invalid JSON")
	}
}

func TestGrepTool_EmptyDirectory(t *testing.T) {
	dir := t.TempDir()

	g := NewGrepTool()
	ctx := context.WithValue(context.Background(), WorkDirKey, dir)
	params, _ := json.Marshal(map[string]any{
		"pattern": "anything",
	})

	result, err := g.Execute(ctx, params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	if !strings.Contains(result.Output, "no matches") {
		t.Errorf("expected 'no matches' for empty dir, got: %s", result.Output)
	}
}

func TestGrepTool_LineNumbers(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "lines.txt"), []byte("alpha\nbeta\ngamma\nbeta again\n"), 0644)

	g := NewGrepTool()
	ctx := context.WithValue(context.Background(), WorkDirKey, dir)
	params, _ := json.Marshal(map[string]any{
		"pattern": "beta",
	})

	result, err := g.Execute(ctx, params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	// Both rg and native fallback include line numbers
	// We just check that both occurrences are present
	lines := strings.Split(result.Output, "\n")
	betaCount := 0
	for _, l := range lines {
		if strings.Contains(l, "beta") {
			betaCount++
		}
	}
	if betaCount < 2 {
		t.Errorf("expected at least 2 matches for 'beta', got %d in: %s", betaCount, result.Output)
	}
}

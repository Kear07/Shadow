package engine

import (
	"os"
	"path/filepath"
	"testing"
)

func TestIsDir(t *testing.T) {
	// Temp dir should be detected as directory
	tmpDir := t.TempDir()
	if !isDir(tmpDir) {
		t.Errorf("isDir(%q) = false, want true", tmpDir)
	}

	// Regular file should not be directory
	tmpFile := filepath.Join(tmpDir, "test.txt")
	if err := os.WriteFile(tmpFile, []byte("hello"), 0644); err != nil {
		t.Fatal(err)
	}
	if isDir(tmpFile) {
		t.Errorf("isDir(%q) = true, want false", tmpFile)
	}

	// Non-existent path (inside tmpDir to avoid platform dependency)
	if isDir(filepath.Join(tmpDir, "does-not-exist")) {
		t.Error("isDir(nonexistent) = true, want false")
	}
}

func TestIsTextMime(t *testing.T) {
	tests := []struct {
		mime string
		want bool
	}{
		{"text/plain", true},
		{"text/html", true},
		{"text/css", true},
		{"text/javascript", true},
		{"application/json", true},
		{"application/xml", true},
		{"application/javascript", true},
		{"application/typescript", true},
		{"application/x-yaml", true},
		{"application/x-sh", true},
		{"application/sql", true},
		{"application/pdf", false},
		{"application/octet-stream", false},
		{"image/png", false},
		{"video/mp4", false},
		{"", false},
	}
	for _, tt := range tests {
		got := isTextMime(tt.mime)
		if got != tt.want {
			t.Errorf("isTextMime(%q) = %v, want %v", tt.mime, got, tt.want)
		}
	}
}

func TestIsTextByExtension(t *testing.T) {
	// Test with extensions (as returned by filepath.Ext)
	extTests := []struct {
		filename string
		want     bool
	}{
		{"main.go", true},
		{"index.ts", true},
		{"App.tsx", true},
		{"script.py", true},
		{"data.json", true},
		{"README.md", true},
		{"config.yaml", true},
		{"deploy.yml", true},
		{"build.sh", true},
		{"query.sql", true},
		{"settings.env", true},
		{"App.vue", true},
		{"Page.svelte", true},
		{"report.csv", true},
		{"app.log", true},
		{"infra.tf", true},
		// Non-text by extension
		{"photo.png", false},
		{"photo.jpg", false},
		{"document.pdf", false},
		{"archive.zip", false},
		{"program.exe", false},
		{"installer.dmg", false},
		{"video.mp4", false},
	}
	for _, tt := range extTests {
		ext := filepath.Ext(tt.filename)
		basename := filepath.Base(tt.filename)
		got := isTextByExtension(ext, basename)
		if got != tt.want {
			t.Errorf("isTextByExtension(%q, %q) [file=%q] = %v, want %v", ext, basename, tt.filename, got, tt.want)
		}
	}

	// Test well-known filenames that have no extension (filepath.Ext returns "")
	basenameTests := []struct {
		filename string
		want     bool
	}{
		{".gitignore", true},
		{".editorconfig", true},
		{".dockerignore", true},
		{".eslintrc", true},
		{".prettierrc", true},
		{"Dockerfile", true},
		{"Makefile", true},
		{"Gemfile", true},
		{"Procfile", true},
		{"go.mod", true},
		{"go.sum", true},
		// Unknown extensionless files
		{"randomfile", false},
		{"", false},
	}
	for _, tt := range basenameTests {
		ext := filepath.Ext(tt.filename)
		got := isTextByExtension(ext, tt.filename)
		if got != tt.want {
			t.Errorf("isTextByExtension(%q, %q) = %v, want %v", ext, tt.filename, got, tt.want)
		}
	}
}

func TestFileSize(t *testing.T) {
	tmpDir := t.TempDir()

	// Known size
	content := []byte("hello world, this is a test file")
	f := filepath.Join(tmpDir, "test.txt")
	if err := os.WriteFile(f, content, 0644); err != nil {
		t.Fatal(err)
	}
	got := fileSize(f)
	if got != int64(len(content)) {
		t.Errorf("fileSize(%q) = %d, want %d", f, got, len(content))
	}

	// Non-existent
	got = fileSize(filepath.Join(tmpDir, "does-not-exist"))
	if got != 0 {
		t.Errorf("fileSize(nonexistent) = %d, want 0", got)
	}
}

func TestHumanSize(t *testing.T) {
	tests := []struct {
		bytes int64
		want  string
	}{
		{0, "0 B"},
		{512, "512 B"},
		{1023, "1023 B"},
		{1024, "1.0 KB"},
		{1536, "1.5 KB"},
		{1024 * 1024, "1.0 MB"},
		{1024 * 1024 * 1024, "1.0 GB"},
		{2560 * 1024, "2.5 MB"},
	}
	for _, tt := range tests {
		got := humanSize(tt.bytes)
		if got != tt.want {
			t.Errorf("humanSize(%d) = %q, want %q", tt.bytes, got, tt.want)
		}
	}
}

// TestIsImageExt already exists in engine_helpers_test.go

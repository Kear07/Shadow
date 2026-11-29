package engine

import (
	"fmt"
	"os"
	"regexp"
	"strings"
)

// Compiled regexps for normalizeToolOutput — allocated once.
var (
	reUUID     = regexp.MustCompile(`[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}`)
	reISO8601  = regexp.MustCompile(`\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?`)
	reUnixTS   = regexp.MustCompile(`\b1[6-9]\d{8}\b`)
	reUnixTSMs = regexp.MustCompile(`\b1[6-9]\d{11}\b`)
	reHexID    = regexp.MustCompile(`\b[0-9a-fA-F]{24,64}\b`)
)

// ---------------------------------------------------------------------------
// String & utility helpers extracted from engine.go.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// String helpers
// ---------------------------------------------------------------------------

// truncateStr returns the last `max` characters of s (useful for showing
// the tail of potentially truncated tool call arguments in logs).
func truncateStr(s string, max int) string {
	if len(s) <= max {
		return s
	}
	return "..." + s[len(s)-max:]
}

// normalizeToolOutput strips timestamps, UUIDs, hex IDs and other variable
// content from tool output so that loop detection compares semantic results
// rather than incidental differences like wall-clock times.
func normalizeToolOutput(s string) string {
	s = reISO8601.ReplaceAllString(s, "<TS>")
	s = reUnixTSMs.ReplaceAllString(s, "<TS>") // 13-digit before 10-digit
	s = reUnixTS.ReplaceAllString(s, "<TS>")
	s = reUUID.ReplaceAllString(s, "<ID>")
	s = reHexID.ReplaceAllString(s, "<ID>")
	return s
}

// normalizeToolContent ensures tool result content is never empty.
// Anthropic and other providers return 400 when tool_result has empty content.
func normalizeToolContent(output, errMsg string) string {
	if output != "" {
		return output
	}
	if errMsg != "" {
		return "Error: " + errMsg
	}
	return "(no output)"
}

// sourceTag returns a human-readable tag for log lines indicating
// where a resolved value came from: "request", "fallback", or "empty".
func sourceTag(original, resolved string) string {
	if original == resolved && original != "" {
		return "request"
	}
	if resolved != "" {
		return "fallback"
	}
	return "empty"
}

// isImageExt returns true if the lowercase extension is a known image format.
func isImageExt(ext string) bool {
	return imageExts[ext]
}

// imageExts is the set of file extensions treated as images.
var imageExts = map[string]bool{
	".png": true, ".jpg": true, ".jpeg": true, ".gif": true,
	".webp": true, ".bmp": true, ".ico": true,
}

// mimeTypes maps file extensions to MIME types (package-level to avoid per-call allocation).
var mimeTypes = map[string]string{
	".png":  "image/png",
	".jpg":  "image/jpeg",
	".jpeg": "image/jpeg",
	".gif":  "image/gif",
	".webp": "image/webp",
	".bmp":  "image/bmp",
	".ico":  "image/x-icon",
	".svg":  "image/svg+xml",
}

// mimeFromExt returns the MIME type for a file extension. Defaults to application/octet-stream.
func mimeFromExt(ext string) string {
	if mime, ok := mimeTypes[ext]; ok {
		return mime
	}
	return "application/octet-stream"
}

// filterReadOnlyTools returns only read-only tools from the given list.
// Tools are in OpenAI function-calling format: {"type": "function", "function": {"name": ...}}.
func filterReadOnlyTools(tools []map[string]any) []map[string]any {
	var out []map[string]any
	for _, t := range tools {
		fn, _ := t["function"].(map[string]any)
		name, _ := fn["name"].(string)
		if planModeAllowedTools[name] {
			out = append(out, t)
		}
	}
	return out
}

// filterTestOnlyTools returns tools allowed in test-only mode.
func filterTestOnlyTools(tools []map[string]any) []map[string]any {
	var out []map[string]any
	for _, t := range tools {
		fn, _ := t["function"].(map[string]any)
		name, _ := fn["name"].(string)
		if testOnlyAllowedTools[name] {
			out = append(out, t)
		}
	}
	return out
}

// isDir returns true if the path is a directory.
func isDir(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.IsDir()
}

// isTextMime returns true if the MIME type represents a text-based file.
func isTextMime(mime string) bool {
	if strings.HasPrefix(mime, "text/") {
		return true
	}
	textMimes := map[string]bool{
		"application/json":          true,
		"application/xml":           true,
		"application/javascript":    true,
		"application/typescript":    true,
		"application/x-yaml":        true,
		"application/x-sh":          true,
		"application/x-shellscript": true,
		"application/toml":          true,
		"application/x-httpd-php":   true,
		"application/graphql":       true,
		"application/sql":           true,
		"application/x-ruby":        true,
		"application/x-python":      true,
		"application/x-perl":        true,
		"application/x-lua":         true,
	}
	return textMimes[mime]
}

// isTextByExtension returns true if the file extension suggests a text file.
// It also checks well-known filenames (dotfiles, Makefile, etc.) that have
// no extension or whose extension is the entire filename.
func isTextByExtension(ext string, basenames ...string) bool {
	if textExts[strings.ToLower(ext)] {
		return true
	}
	// Check well-known filenames that filepath.Ext() returns "" for
	if len(basenames) > 0 {
		return textFilenames[strings.ToLower(basenames[0])]
	}
	return false
}

// textExts is the set of file extensions treated as text.
var textExts = map[string]bool{
	".txt": true, ".md": true, ".json": true, ".yaml": true, ".yml": true,
	".toml": true, ".xml": true, ".html": true, ".htm": true, ".css": true,
	".js": true, ".jsx": true, ".ts": true, ".tsx": true, ".mjs": true, ".cjs": true,
	".go": true, ".py": true, ".rb": true, ".rs": true, ".java": true,
	".c": true, ".cpp": true, ".h": true, ".hpp": true, ".cs": true,
	".swift": true, ".kt": true, ".kts": true, ".scala": true, ".clj": true,
	".sh": true, ".bash": true, ".zsh": true, ".fish": true, ".ps1": true,
	".sql": true, ".graphql": true, ".gql": true, ".proto": true,
	".lua": true, ".php": true, ".pl": true, ".pm": true, ".r": true,
	".env": true, ".ini": true, ".cfg": true, ".conf": true, ".properties": true,
	".csv": true, ".tsv": true, ".log": true, ".diff": true, ".patch": true,
	".cmake": true,
	".tf":    true, ".hcl": true, ".nix": true, ".zig": true, ".v": true,
	".vue": true, ".svelte": true, ".astro": true,
}

// textFilenames is the set of well-known filenames (case-insensitive) treated as text.
// These are files where filepath.Ext() returns "" or the dotfile name itself.
var textFilenames = map[string]bool{
	".gitignore": true, ".gitattributes": true, ".gitmodules": true,
	".editorconfig": true, ".eslintrc": true, ".prettierrc": true, ".babelrc": true,
	".dockerignore": true, ".npmrc": true, ".nvmrc": true, ".yarnrc": true,
	".env.local": true, ".env.example": true, ".env.development": true, ".env.production": true,
	"dockerfile": true, "makefile": true, "cmakelists.txt": true,
	"gemfile": true, "rakefile": true, "procfile": true, "vagrantfile": true,
	"justfile": true, "taskfile": true, "brewfile": true,
	"readme": true, "license": true, "changelog": true, "authors": true,
	"go.mod": true, "go.sum": true, "cargo.toml": true, "cargo.lock": true,
	"package.json": true, "package-lock.json": true, "pnpm-lock.yaml": true,
	"tsconfig.json": true, "webpack.config.js": true, "vite.config.ts": true,
}

// fileSize returns the size in bytes or 0 on error.
func fileSize(path string) int64 {
	info, err := os.Stat(path)
	if err != nil {
		return 0
	}
	return info.Size()
}

// humanSize formats bytes into a human-readable string.
func humanSize(bytes int64) string {
	if bytes < 1024 {
		return fmt.Sprintf("%d B", bytes)
	}
	if bytes < 1024*1024 {
		return fmt.Sprintf("%.1f KB", float64(bytes)/1024)
	}
	if bytes < 1024*1024*1024 {
		return fmt.Sprintf("%.1f MB", float64(bytes)/(1024*1024))
	}
	return fmt.Sprintf("%.1f GB", float64(bytes)/(1024*1024*1024))
}

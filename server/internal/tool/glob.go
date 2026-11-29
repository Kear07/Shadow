package tool

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/bmatcuk/doublestar/v4"
)

type globParams struct {
	Pattern string `json:"pattern"`
	Path    string `json:"path,omitempty"`
}

// GlobTool performs file pattern matching using doublestar glob syntax.
type GlobTool struct{}

func NewGlobTool() *GlobTool { return &GlobTool{} }

func (g *GlobTool) Name() string { return "glob" }

func (g *GlobTool) Description() string {
	return "Fast file pattern matching tool that supports glob patterns like **/*.go."
}

func (g *GlobTool) Parameters() json.RawMessage {
	return json.RawMessage(`{
  "type": "object",
  "properties": {
    "pattern": {
      "type": "string",
      "description": "The glob pattern to match files against (e.g. **/*.go)"
    },
    "path": {
      "type": "string",
      "description": "The directory to search in (defaults to working directory)"
    }
  },
  "required": ["pattern"],
  "additionalProperties": false
}`)
}

type fileWithTime struct {
	path    string
	modTime int64
}

func (g *GlobTool) Execute(ctx context.Context, params json.RawMessage) (*Result, error) {
	var p globParams
	if err := json.Unmarshal(params, &p); err != nil {
		return nil, fmt.Errorf("invalid parameters: %w", err)
	}

	if p.Pattern == "" {
		return &Result{Error: "pattern is required"}, nil
	}

	baseDir := p.Path
	if baseDir == "" {
		baseDir = WorkDirFromContext(ctx)
	}
	if baseDir == "" {
		baseDir = "."
	}

	fsys := os.DirFS(baseDir)
	matches, err := doublestar.Glob(fsys, p.Pattern)
	if err != nil {
		return &Result{Error: fmt.Sprintf("glob error: %s", err)}, nil
	}

	if len(matches) == 0 {
		return &Result{Output: "(no matches)"}, nil
	}

	// Collect file info for sorting by modification time.
	files := make([]fileWithTime, 0, len(matches))
	for _, m := range matches {
		fullPath := filepath.Join(baseDir, m)
		info, err := os.Stat(fullPath)
		if err != nil {
			continue
		}
		if info.IsDir() {
			continue
		}
		files = append(files, fileWithTime{path: fullPath, modTime: info.ModTime().UnixNano()})
	}

	// Sort newest first.
	sort.Slice(files, func(i, j int) bool {
		return files[i].modTime > files[j].modTime
	})

	var sb strings.Builder
	for _, f := range files {
		sb.WriteString(f.path)
		sb.WriteByte('\n')
	}

	return &Result{Output: strings.TrimRight(sb.String(), "\n")}, nil
}

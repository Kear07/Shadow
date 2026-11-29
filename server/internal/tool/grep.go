package tool

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"
)

type grepParams struct {
	Pattern string `json:"pattern"`
	Path    string `json:"path,omitempty"`
	Include string `json:"include,omitempty"`
}

// GrepTool searches file contents using ripgrep (rg), with a Go-native fallback.
type GrepTool struct{}

func NewGrepTool() *GrepTool { return &GrepTool{} }

func (g *GrepTool) Name() string { return "grep" }

func (g *GrepTool) Description() string {
	return "Content search tool that searches file contents using regular expressions."
}

func (g *GrepTool) Parameters() json.RawMessage {
	return json.RawMessage(`{
  "type": "object",
  "properties": {
    "pattern": {
      "type": "string",
      "description": "The regex pattern to search for in file contents"
    },
    "path": {
      "type": "string",
      "description": "The directory to search in (defaults to working directory)"
    },
    "include": {
      "type": "string",
      "description": "File pattern to include in the search (e.g. *.go, *.{ts,tsx})"
    }
  },
  "required": ["pattern"],
  "additionalProperties": false
}`)
}

func (g *GrepTool) Execute(ctx context.Context, params json.RawMessage) (*Result, error) {
	var p grepParams
	if err := json.Unmarshal(params, &p); err != nil {
		return nil, fmt.Errorf("invalid parameters: %w", err)
	}

	if p.Pattern == "" {
		return &Result{Error: "pattern is required"}, nil
	}

	searchDir := p.Path
	if searchDir == "" {
		searchDir = WorkDirFromContext(ctx)
	}
	if searchDir == "" {
		searchDir = "."
	}

	// Try ripgrep first.
	if rgPath, err := exec.LookPath("rg"); err == nil {
		return g.executeRipgrep(ctx, rgPath, p.Pattern, searchDir, p.Include)
	}

	// Fallback to Go native search.
	return g.executeNative(p.Pattern, searchDir, p.Include)
}

func (g *GrepTool) executeRipgrep(ctx context.Context, rgPath, pattern, dir, include string) (*Result, error) {
	args := []string{
		"--line-number",
		"--no-heading",
		"--color=never",
		"--max-count=100",
	}

	if include != "" {
		args = append(args, "--glob", include)
	}

	args = append(args, pattern, dir)

	cmd := exec.CommandContext(ctx, rgPath, args...)
	var stdout, stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr

	err := cmd.Run()
	if err != nil {
		// rg exit code 1 means no matches.
		if exitErr, ok := err.(*exec.ExitError); ok && exitErr.ExitCode() == 1 {
			return &Result{Output: "(no matches)"}, nil
		}
		if stderr.Len() > 0 {
			return &Result{Error: stderr.String()}, nil
		}
		return &Result{Error: err.Error()}, nil
	}

	output := stdout.String()
	if len(output) > maxOutputBytes {
		output = output[:maxOutputBytes] + "\n... [output truncated at 50KB]"
	}

	return &Result{Output: strings.TrimRight(output, "\n")}, nil
}

func (g *GrepTool) executeNative(pattern, dir, include string) (*Result, error) {
	re, err := regexp.Compile(pattern)
	if err != nil {
		return &Result{Error: fmt.Sprintf("invalid regex: %s", err)}, nil
	}

	// Parse include pattern into a simple glob matcher.
	var includePattern string
	if include != "" {
		includePattern = include
	}

	var sb strings.Builder
	matchCount := 0
	maxMatches := 1000

	walkErr := filepath.Walk(dir, func(path string, info os.FileInfo, err error) error {
		if err != nil || info.IsDir() {
			return err
		}
		if matchCount >= maxMatches {
			return filepath.SkipAll
		}

		// Apply include filter.
		if includePattern != "" {
			matched, _ := filepath.Match(includePattern, filepath.Base(path))
			if !matched {
				return nil
			}
		}

		f, err := os.Open(path)
		if err != nil {
			return nil
		}
		defer f.Close()

		scanner := bufio.NewScanner(f)
		lineNum := 0
		for scanner.Scan() {
			lineNum++
			if re.Match(scanner.Bytes()) {
				fmt.Fprintf(&sb, "%s:%d:%s\n", path, lineNum, scanner.Text())
				matchCount++
				if matchCount >= maxMatches {
					break
				}
			}
		}
		return nil
	})

	if walkErr != nil {
		return &Result{Error: fmt.Sprintf("search error: %s", walkErr)}, nil
	}

	if sb.Len() == 0 {
		return &Result{Output: "(no matches)"}, nil
	}

	output := sb.String()
	if len(output) > maxOutputBytes {
		output = output[:maxOutputBytes] + "\n... [output truncated at 50KB]"
	}

	return &Result{Output: strings.TrimRight(output, "\n")}, nil
}

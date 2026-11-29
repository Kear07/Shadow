package tool

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"strings"
)

const (
	defaultReadLimit = 2000
	maxLineLength    = 2000
)

type readParams struct {
	FilePath string `json:"filePath"`
	Offset   *int   `json:"offset,omitempty"`
	Limit    *int   `json:"limit,omitempty"`
}

// ReadTool reads files and returns contents with line numbers.
type ReadTool struct{}

func NewReadTool() *ReadTool { return &ReadTool{} }

func (r *ReadTool) Name() string { return "read" }

func (r *ReadTool) Description() string {
	return "Reads a file from the filesystem and returns contents with line numbers."
}

func (r *ReadTool) Parameters() json.RawMessage {
	return json.RawMessage(`{
  "type": "object",
  "properties": {
    "filePath": {
      "type": "string",
      "description": "The absolute path to the file to read"
    },
    "offset": {
      "type": "number",
      "description": "The line number to start reading from (0-based)"
    },
    "limit": {
      "type": "number",
      "description": "The number of lines to read (default 2000)"
    }
  },
  "required": ["filePath"],
  "additionalProperties": false
}`)
}

func (r *ReadTool) Execute(_ context.Context, params json.RawMessage) (*Result, error) {
	var p readParams
	if err := json.Unmarshal(params, &p); err != nil {
		return nil, fmt.Errorf("invalid parameters: %w", err)
	}

	if p.FilePath == "" {
		return &Result{Error: "filePath is required"}, nil
	}

	f, err := os.Open(p.FilePath)
	if err != nil {
		return &Result{Error: fmt.Sprintf("failed to open file: %s", err)}, nil
	}
	defer f.Close()

	offset := 0
	if p.Offset != nil && *p.Offset > 0 {
		offset = *p.Offset
	}

	limit := defaultReadLimit
	if p.Limit != nil && *p.Limit > 0 {
		limit = *p.Limit
	}

	scanner := bufio.NewScanner(f)
	// Allow large lines before truncation.
	scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)

	var sb strings.Builder
	lineNum := 0
	linesRead := 0

	for scanner.Scan() {
		if lineNum < offset {
			lineNum++
			continue
		}
		if linesRead >= limit {
			break
		}

		line := scanner.Text()
		if len(line) > maxLineLength {
			line = line[:maxLineLength] + "..."
		}

		// cat -n style: right-aligned 6-char line number + tab + content
		fmt.Fprintf(&sb, "%6d\t%s\n", lineNum+1, line)
		lineNum++
		linesRead++
	}

	if err := scanner.Err(); err != nil {
		return &Result{Error: fmt.Sprintf("error reading file: %s", err)}, nil
	}

	if sb.Len() == 0 {
		return &Result{Output: "(empty file)"}, nil
	}

	return &Result{Output: sb.String()}, nil
}

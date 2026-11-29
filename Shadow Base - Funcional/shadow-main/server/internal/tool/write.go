package tool

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
)

type writeParams struct {
	FilePath string `json:"filePath"`
	Content  string `json:"content"`
}

// WriteTool writes content to a file, creating parent directories as needed.
type WriteTool struct{}

func NewWriteTool() *WriteTool { return &WriteTool{} }

func (w *WriteTool) Name() string { return "write" }

func (w *WriteTool) Description() string {
	return "Writes content to a file on the filesystem, creating parent directories if needed."
}

func (w *WriteTool) Parameters() json.RawMessage {
	return json.RawMessage(`{
  "type": "object",
  "properties": {
    "filePath": {
      "type": "string",
      "description": "The absolute path to the file to write"
    },
    "content": {
      "type": "string",
      "description": "The content to write to the file"
    }
  },
  "required": ["filePath", "content"],
  "additionalProperties": false
}`)
}

func (w *WriteTool) Execute(_ context.Context, params json.RawMessage) (*Result, error) {
	var p writeParams
	if err := json.Unmarshal(params, &p); err != nil {
		return nil, fmt.Errorf("invalid parameters: %w", err)
	}

	if p.FilePath == "" {
		return &Result{Error: "filePath is required"}, nil
	}

	dir := filepath.Dir(p.FilePath)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return &Result{Error: fmt.Sprintf("failed to create directories: %s", err)}, nil
	}

	if err := os.WriteFile(p.FilePath, []byte(p.Content), 0o644); err != nil {
		return &Result{Error: fmt.Sprintf("failed to write file: %s", err)}, nil
	}

	return &Result{Output: fmt.Sprintf("Successfully wrote %d bytes to %s", len(p.Content), p.FilePath)}, nil
}

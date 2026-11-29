package tool

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"strings"
)

type editParams struct {
	FilePath   string `json:"filePath"`
	OldString  string `json:"oldString"`
	NewString  string `json:"newString"`
	ReplaceAll *bool  `json:"replaceAll,omitempty"`
}

// EditTool performs exact string replacements in files.
type EditTool struct{}

func NewEditTool() *EditTool { return &EditTool{} }

func (e *EditTool) Name() string { return "edit" }

func (e *EditTool) Description() string {
	return "Performs exact string replacements in files."
}

func (e *EditTool) Parameters() json.RawMessage {
	return json.RawMessage(`{
  "type": "object",
  "properties": {
    "filePath": {
      "type": "string",
      "description": "The absolute path to the file to modify"
    },
    "oldString": {
      "type": "string",
      "description": "The text to replace"
    },
    "newString": {
      "type": "string",
      "description": "The replacement text"
    },
    "replaceAll": {
      "type": "boolean",
      "description": "Replace all occurrences (default false)"
    }
  },
  "required": ["filePath", "oldString", "newString"],
  "additionalProperties": false
}`)
}

func (e *EditTool) Execute(_ context.Context, params json.RawMessage) (*Result, error) {
	var p editParams
	if err := json.Unmarshal(params, &p); err != nil {
		return nil, fmt.Errorf("invalid parameters: %w", err)
	}

	if p.FilePath == "" {
		return &Result{Error: "filePath is required"}, nil
	}
	if p.OldString == "" {
		return &Result{Error: "oldString is required"}, nil
	}
	if p.OldString == p.NewString {
		return &Result{Error: "oldString and newString must be different"}, nil
	}

	data, err := os.ReadFile(p.FilePath)
	if err != nil {
		return &Result{Error: fmt.Sprintf("failed to read file: %s", err)}, nil
	}

	content := string(data)
	count := strings.Count(content, p.OldString)

	if count == 0 {
		return &Result{Error: "oldString not found in content"}, nil
	}

	replaceAll := p.ReplaceAll != nil && *p.ReplaceAll

	if count > 1 && !replaceAll {
		return &Result{Error: "oldString found multiple times and requires more code context to uniquely identify the intended match"}, nil
	}

	var newContent string
	if replaceAll {
		newContent = strings.ReplaceAll(content, p.OldString, p.NewString)
	} else {
		newContent = strings.Replace(content, p.OldString, p.NewString, 1)
	}

	if err := os.WriteFile(p.FilePath, []byte(newContent), 0o644); err != nil {
		return &Result{Error: fmt.Sprintf("failed to write file: %s", err)}, nil
	}

	msg := fmt.Sprintf("Successfully edited %s", p.FilePath)
	if replaceAll && count > 1 {
		msg = fmt.Sprintf("Successfully replaced %d occurrences in %s", count, p.FilePath)
	}

	return &Result{Output: msg}, nil
}

package tool

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const testContentHelloWorld = "hello world"

// ---------------------------------------------------------------------------
// EditTool tests
// ---------------------------------------------------------------------------

func TestEditTool_Name(t *testing.T) {
	e := NewEditTool()
	if e.Name() != "edit" {
		t.Errorf("Name() = %q, want %q", e.Name(), "edit")
	}
}

func TestEditTool_ValidEdit(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "test.txt")
	if err := os.WriteFile(file, []byte(testContentHelloWorld), 0o600); err != nil {
		t.Fatal(err)
	}

	e := NewEditTool()
	params, _ := json.Marshal(map[string]any{
		"filePath":  file,
		"oldString": "world",
		"newString": "Go",
	})

	result, err := e.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	if !strings.Contains(result.Output, "Successfully edited") {
		t.Errorf("output = %q, want 'Successfully edited'", result.Output)
	}

	data, _ := os.ReadFile(file)
	if string(data) != "hello Go" {
		t.Errorf("file content = %q, want %q", string(data), "hello Go")
	}
}

func TestEditTool_MissingFile(t *testing.T) {
	e := NewEditTool()
	params, _ := json.Marshal(map[string]any{
		"filePath":  "/nonexistent/file.txt",
		"oldString": "foo",
		"newString": "bar",
	})

	result, err := e.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error == "" {
		t.Error("expected error for missing file")
	}
	if !strings.Contains(result.Error, "failed to read file") {
		t.Errorf("error = %q, expected 'failed to read file'", result.Error)
	}
}

func TestEditTool_OldStringNotFound(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "test.txt")
	if err := os.WriteFile(file, []byte(testContentHelloWorld), 0o600); err != nil {
		t.Fatal(err)
	}

	e := NewEditTool()
	params, _ := json.Marshal(map[string]any{
		"filePath":  file,
		"oldString": "nonexistent",
		"newString": "bar",
	})

	result, err := e.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error == "" {
		t.Error("expected error when oldString not found")
	}
	if !strings.Contains(result.Error, "oldString not found") {
		t.Errorf("error = %q, expected 'oldString not found'", result.Error)
	}

	// File should be unchanged
	data, _ := os.ReadFile(file)
	if string(data) != testContentHelloWorld {
		t.Errorf("file should be unchanged, got %q", string(data))
	}
}

func TestEditTool_ReplaceAll(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "test.txt")
	os.WriteFile(file, []byte("foo bar foo baz foo"), 0644)

	e := NewEditTool()
	params, _ := json.Marshal(map[string]any{
		"filePath":   file,
		"oldString":  "foo",
		"newString":  "qux",
		"replaceAll": true,
	})

	result, err := e.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	if !strings.Contains(result.Output, "3 occurrences") {
		t.Errorf("output = %q, expected mention of 3 occurrences", result.Output)
	}

	data, _ := os.ReadFile(file)
	if string(data) != "qux bar qux baz qux" {
		t.Errorf("file content = %q, want %q", string(data), "qux bar qux baz qux")
	}
}

func TestEditTool_MultipleOccurrencesWithoutReplaceAll(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "test.txt")
	os.WriteFile(file, []byte("foo bar foo"), 0644)

	e := NewEditTool()
	params, _ := json.Marshal(map[string]any{
		"filePath":  file,
		"oldString": "foo",
		"newString": "qux",
	})

	result, err := e.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error == "" {
		t.Error("expected error for multiple occurrences without replaceAll")
	}
	if !strings.Contains(result.Error, "multiple times") {
		t.Errorf("error = %q, expected mention of 'multiple times'", result.Error)
	}

	// File should be unchanged
	data, _ := os.ReadFile(file)
	if string(data) != "foo bar foo" {
		t.Errorf("file should be unchanged, got %q", string(data))
	}
}

func TestEditTool_OldStringEqualsNewString(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "test.txt")
	os.WriteFile(file, []byte("hello"), 0644)

	e := NewEditTool()
	params, _ := json.Marshal(map[string]any{
		"filePath":  file,
		"oldString": "hello",
		"newString": "hello",
	})

	result, err := e.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error == "" {
		t.Error("expected error when oldString == newString")
	}
	if !strings.Contains(result.Error, "must be different") {
		t.Errorf("error = %q, expected 'must be different'", result.Error)
	}
}

func TestEditTool_EmptyFilePath(t *testing.T) {
	e := NewEditTool()
	params, _ := json.Marshal(map[string]any{
		"filePath":  "",
		"oldString": "foo",
		"newString": "bar",
	})

	result, err := e.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error == "" {
		t.Error("expected error for empty filePath")
	}
}

func TestEditTool_EmptyOldString(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "test.txt")
	os.WriteFile(file, []byte("hello"), 0644)

	e := NewEditTool()
	params, _ := json.Marshal(map[string]any{
		"filePath":  file,
		"oldString": "",
		"newString": "bar",
	})

	result, err := e.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error == "" {
		t.Error("expected error for empty oldString")
	}
}

func TestEditTool_InvalidJSON(t *testing.T) {
	e := NewEditTool()
	_, err := e.Execute(context.Background(), json.RawMessage(`{invalid`))
	if err == nil {
		t.Error("expected error for invalid JSON")
	}
}

func TestEditTool_MultilineEdit(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "code.go")
	content := `func main() {
	fmt.Println("old")
	return
}`
	os.WriteFile(file, []byte(content), 0644)

	e := NewEditTool()
	params, _ := json.Marshal(map[string]any{
		"filePath":  file,
		"oldString": "fmt.Println(\"old\")\n\treturn",
		"newString": "fmt.Println(\"new\")\n\tos.Exit(0)",
	})

	result, err := e.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}

	data, _ := os.ReadFile(file)
	if !strings.Contains(string(data), `fmt.Println("new")`) {
		t.Errorf("file content = %q, expected new string", string(data))
	}
	if !strings.Contains(string(data), "os.Exit(0)") {
		t.Errorf("file content = %q, expected os.Exit(0)", string(data))
	}
}

func TestEditTool_ReplaceAllSingleOccurrence(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "test.txt")
	if err := os.WriteFile(file, []byte(testContentHelloWorld), 0o600); err != nil {
		t.Fatal(err)
	}

	e := NewEditTool()
	params, _ := json.Marshal(map[string]any{
		"filePath":   file,
		"oldString":  "world",
		"newString":  "Go",
		"replaceAll": true,
	})

	result, err := e.Execute(context.Background(), params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	// Single occurrence with replaceAll should say "Successfully edited"
	if !strings.Contains(result.Output, "Successfully edited") {
		t.Errorf("output = %q, want 'Successfully edited'", result.Output)
	}

	data, _ := os.ReadFile(file)
	if string(data) != "hello Go" {
		t.Errorf("file content = %q, want %q", string(data), "hello Go")
	}
}

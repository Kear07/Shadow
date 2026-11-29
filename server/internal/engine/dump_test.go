package engine

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/kear07/ghost-server/internal/provider"
)

const testSessionID = "abcdefgh-1234-5678-9abc-def012345678"

func TestDumpRequest_ExtractsSystemPrompt(t *testing.T) {
	dir := t.TempDir()
	eng := &Engine{}
	eng.EnableDebugDump(dir)

	sessionID := testSessionID
	messages := []provider.Message{
		{Role: roleSystem, Content: "You are a test assistant."},
		{Role: "user", Content: "hello"},
	}

	eng.dumpRequest(sessionID, "gpt-4", "standard", "build", 0, messages, nil)

	// Find the written file
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("ReadDir: %v", err)
	}
	if len(entries) == 0 {
		t.Fatal("expected at least one dump file")
	}

	data, err := os.ReadFile(filepath.Join(dir, entries[0].Name())) //nolint:gosec // G304: test file path from t.TempDir
	if err != nil {
		t.Fatalf("ReadFile: %v", err)
	}

	var req DumpRequest
	if err := json.Unmarshal(data, &req); err != nil {
		t.Fatalf("Unmarshal: %v", err)
	}

	// System prompt should be extracted from messages[0]
	if req.System != "You are a test assistant." {
		t.Errorf("System = %q, want %q", req.System, "You are a test assistant.")
	}
	// Messages should NOT contain the system prompt
	for _, m := range req.Messages {
		if m.Role == roleSystem {
			t.Error("system message should be extracted, not included in Messages")
		}
	}
	if len(req.Messages) != 1 {
		t.Errorf("expected 1 message (user), got %d", len(req.Messages))
	}
	if req.Model != "gpt-4" {
		t.Errorf("Model = %q, want %q", req.Model, "gpt-4")
	}
	if req.Agent != "build" {
		t.Errorf("Agent = %q, want %q", req.Agent, "build")
	}
}

func TestDumpRequest_NoSystemPrompt(t *testing.T) {
	dir := t.TempDir()
	eng := &Engine{}
	eng.EnableDebugDump(dir)

	sessionID := testSessionID
	messages := []provider.Message{
		{Role: "user", Content: "hello"},
	}

	eng.dumpRequest(sessionID, "gpt-4", "", "", 0, messages, nil)

	entries, _ := os.ReadDir(dir)
	data, _ := os.ReadFile(filepath.Join(dir, entries[0].Name())) //nolint:gosec // G304: test file path from t.TempDir

	var req DumpRequest
	_ = json.Unmarshal(data, &req)

	if req.System != "" {
		t.Errorf("System should be empty when no system message, got %q", req.System)
	}
	if len(req.Messages) != 1 {
		t.Errorf("expected 1 message, got %d", len(req.Messages))
	}
}

func TestDumpRequest_NilDump(t *testing.T) {
	eng := &Engine{}
	// Should not panic when dump is nil
	eng.dumpRequest("sess", "model", "", "", 0, nil, nil)
}

func TestDumpResponse_WritesFile(t *testing.T) {
	dir := t.TempDir()
	eng := &Engine{}
	eng.EnableDebugDump(dir)

	sessionID := testSessionID
	toolCalls := []provider.ToolCall{
		{
			ID:   "tc-1",
			Type: "function",
			Function: provider.FunctionCall{
				Name:      "read",
				Arguments: `{"filePath":"/tmp/test.go"}`,
			},
		},
	}

	eng.dumpResponse(sessionID, 2, "some text", "some reasoning", fieldToolCalls, toolCalls)

	entries, _ := os.ReadDir(dir)
	if len(entries) == 0 {
		t.Fatal("expected at least one dump file")
	}

	// Find the response file
	var respFile string
	for _, e := range entries {
		if strings.HasSuffix(e.Name(), "_resp.json") {
			respFile = e.Name()
			break
		}
	}
	if respFile == "" {
		t.Fatal("expected a _resp.json file")
	}

	data, _ := os.ReadFile(filepath.Join(dir, respFile)) //nolint:gosec // G304: test file path from t.TempDir
	var resp DumpResponse
	_ = json.Unmarshal(data, &resp)

	if resp.Text != "some text" {
		t.Errorf("Text = %q, want %q", resp.Text, "some text")
	}
	if resp.Reasoning != "some reasoning" {
		t.Errorf("Reasoning = %q, want %q", resp.Reasoning, "some reasoning")
	}
	if resp.FinishReason != fieldToolCalls {
		t.Errorf("FinishReason = %q, want %q", resp.FinishReason, fieldToolCalls)
	}
	if len(resp.ToolCalls) != 1 {
		t.Errorf("expected 1 tool call, got %d", len(resp.ToolCalls))
	}
	if resp.Iteration != 2 {
		t.Errorf("Iteration = %d, want 2", resp.Iteration)
	}
}

func TestDumpResponse_NilDump(t *testing.T) {
	eng := &Engine{}
	// Should not panic when dump is nil
	eng.dumpResponse("sess", 0, "", "", "stop", nil)
}

func TestEnableDebugDump_CreatesDir(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "nested", "dump")
	eng := &Engine{}
	eng.EnableDebugDump(dir)

	if eng.dump == nil {
		t.Fatal("dump should be non-nil after EnableDebugDump")
	}
	info, err := os.Stat(dir)
	if err != nil {
		t.Fatalf("directory should exist: %v", err)
	}
	if !info.IsDir() {
		t.Error("expected a directory")
	}
}

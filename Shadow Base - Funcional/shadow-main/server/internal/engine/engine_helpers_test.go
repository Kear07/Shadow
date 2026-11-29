package engine

import (
	"fmt"
	"testing"
	"time"

	"github.com/kear07/ghost-server/internal/provider"
	"github.com/kear07/ghost-server/internal/session"
)

// ---------------------------------------------------------------------------
// validateToolCallPairs
// ---------------------------------------------------------------------------

func TestValidateToolCallPairs_AllPresent(t *testing.T) {
	// Assistant with 2 tool calls, both have results → keep everything.
	msgs := []provider.Message{
		{Role: "system", Content: "sys"},
		{Role: "user", Content: "hi"},
		{
			Role:    roleAssistant,
			Content: "let me check",
			ToolCalls: []provider.ToolCall{
				{ID: "tc1", Function: provider.FunctionCall{Name: "read", Arguments: `{}`}},
				{ID: "tc2", Function: provider.FunctionCall{Name: "glob", Arguments: `{}`}},
			},
		},
		{Role: "tool", ToolCallID: "tc1", Name: "read", Content: "file contents"},
		{Role: "tool", ToolCallID: "tc2", Name: "glob", Content: "*.go"},
	}

	result := validateToolCallPairs(msgs)

	if len(result) != 5 {
		t.Fatalf("expected 5 messages, got %d", len(result))
	}
	// Verify assistant still has tool calls
	if len(result[2].ToolCalls) != 2 {
		t.Errorf("assistant should still have 2 tool calls, got %d", len(result[2].ToolCalls))
	}
}

func TestValidateToolCallPairs_MissingResult(t *testing.T) {
	// Assistant with 2 tool calls, only 1 result → keep assistant with ToolCalls,
	// preserve existing result, inject dummy for the missing one.
	msgs := []provider.Message{
		{Role: "user", Content: "do stuff"},
		{
			Role:    roleAssistant,
			Content: "calling tools",
			ToolCalls: []provider.ToolCall{
				{ID: "tc1", Function: provider.FunctionCall{Name: "read", Arguments: `{}`}},
				{ID: "tc2", Function: provider.FunctionCall{Name: "bash", Arguments: `{}`}},
			},
		},
		{Role: "tool", ToolCallID: "tc1", Name: "read", Content: "ok"},
		// tc2 result missing
		{Role: "user", Content: "next question"},
	}

	result := validateToolCallPairs(msgs)

	// Expected: user + assistant(with ToolCalls) + tool(tc1 preserved) + tool(tc2 dummy) + user
	if len(result) != 5 {
		t.Fatalf("expected 5 messages (user + assistant + 2 tool results + user), got %d", len(result))
	}

	// The assistant should KEEP its ToolCalls (not be flattened to text).
	assistant := result[1]
	if len(assistant.ToolCalls) != 2 {
		t.Errorf("repaired assistant should keep tool calls, got %d", len(assistant.ToolCalls))
	}

	// The existing tool result (tc1) should be preserved.
	if result[2].Role != "tool" || result[2].ToolCallID != "tc1" || result[2].Content != "ok" {
		t.Errorf("existing tool result tc1 should be preserved, got: role=%s callID=%s content=%s",
			result[2].Role, result[2].ToolCallID, result[2].Content)
	}

	// The missing tool result (tc2) should be a dummy.
	if result[3].Role != "tool" || result[3].ToolCallID != "tc2" {
		t.Errorf("expected dummy tool result for tc2, got: role=%s callID=%s", result[3].Role, result[3].ToolCallID)
	}
	if !containsSubstring(result[3].Content, "lost") {
		t.Error("dummy tool result should mention the result was lost")
	}
}

func TestValidateToolCallPairs_NoToolCalls(t *testing.T) {
	// Messages without tool calls pass through unchanged.
	msgs := []provider.Message{
		{Role: "system", Content: "sys"},
		{Role: "user", Content: "hello"},
		{Role: roleAssistant, Content: "hi there"},
	}

	result := validateToolCallPairs(msgs)
	if len(result) != 3 {
		t.Fatalf("expected 3 messages, got %d", len(result))
	}
}

func TestValidateToolCallPairs_OrphanToolResult(t *testing.T) {
	// Tool result without matching assistant tool call → should be DROPPED.
	// Orphaned tool results cause Anthropic 400 errors ("unexpected tool_use_id
	// found in tool_result blocks"). The fix actively removes them.
	msgs := []provider.Message{
		{Role: "user", Content: "hi"},
		{Role: roleAssistant, Content: "response"},
		{Role: "tool", ToolCallID: "orphan-id", Name: "read", Content: "stale result"},
		{Role: "user", Content: "next"},
	}

	result := validateToolCallPairs(msgs)

	// The orphan tool result should be dropped, leaving 3 messages.
	if len(result) != 3 {
		t.Fatalf("expected 3 messages (orphan dropped), got %d", len(result))
	}
	for _, m := range result {
		if m.Role == "tool" && m.ToolCallID == "orphan-id" {
			t.Error("orphan tool result should have been dropped")
		}
	}
}

func TestValidateToolCallPairs_MultiplePairsOneIncomplete(t *testing.T) {
	// Two assistant messages with tool calls: first is complete, second is incomplete.
	msgs := []provider.Message{
		{Role: "user", Content: "first"},
		{
			Role: roleAssistant,
			ToolCalls: []provider.ToolCall{
				{ID: "tc1", Function: provider.FunctionCall{Name: "read", Arguments: `{}`}},
			},
		},
		{Role: "tool", ToolCallID: "tc1", Name: "read", Content: "ok"},
		{
			Role: roleAssistant,
			ToolCalls: []provider.ToolCall{
				{ID: "tc2", Function: provider.FunctionCall{Name: "bash", Arguments: `{}`}},
				{ID: "tc3", Function: provider.FunctionCall{Name: "write", Arguments: `{}`}},
			},
		},
		{Role: "tool", ToolCallID: "tc2", Name: "bash", Content: "done"},
		// tc3 missing
	}

	result := validateToolCallPairs(msgs)

	// First pair should be intact (user + assistant + tool = 3).
	// Second pair should be repaired: assistant keeps ToolCalls + tc2 preserved + tc3 dummy.
	// Total: user(1) + assistant(1) + tool(1) + assistant(1) + tool(1) + tool(1) = 6
	assistantCount := 0
	toolCount := 0
	for _, m := range result {
		if m.Role == roleAssistant {
			assistantCount++
		}
		if m.Role == "tool" {
			toolCount++
		}
	}
	if assistantCount != 2 {
		t.Errorf("expected 2 assistant messages, got %d", assistantCount)
	}
	if toolCount != 3 {
		t.Errorf("expected 3 tool results (1 from first pair + 1 preserved + 1 dummy), got %d", toolCount)
	}

	// The first assistant should still have tool calls
	if len(result[1].ToolCalls) != 1 {
		t.Errorf("first assistant should keep tool calls, got %d", len(result[1].ToolCalls))
	}

	// The second assistant should also still have tool calls (repaired, not flattened)
	if len(result[3].ToolCalls) != 2 {
		t.Errorf("second assistant should keep tool calls after repair, got %d", len(result[3].ToolCalls))
	}

	// tc2 should be preserved with original content
	if result[4].ToolCallID != "tc2" || result[4].Content != "done" {
		t.Errorf("tc2 result should be preserved, got callID=%s content=%s", result[4].ToolCallID, result[4].Content)
	}

	// tc3 should be a dummy
	if result[5].ToolCallID != "tc3" || !containsSubstring(result[5].Content, "lost") {
		t.Errorf("tc3 should be dummy with 'lost' message, got callID=%s content=%s", result[5].ToolCallID, result[5].Content)
	}
}

func TestValidateToolCallPairs_EmptyInput(t *testing.T) {
	result := validateToolCallPairs(nil)
	if len(result) != 0 {
		t.Fatalf("expected 0 messages, got %d", len(result))
	}

	result = validateToolCallPairs([]provider.Message{})
	if len(result) != 0 {
		t.Fatalf("expected 0 messages, got %d", len(result))
	}
}

// ---------------------------------------------------------------------------
// filterReadOnlyTools
// ---------------------------------------------------------------------------

func TestFilterReadOnlyTools_FiltersDestructive(t *testing.T) {
	tools := []map[string]any{
		{"type": "function", "function": map[string]any{"name": "read", "description": "read files"}},
		{"type": "function", "function": map[string]any{"name": "bash", "description": "run commands"}},
		{"type": "function", "function": map[string]any{"name": "glob", "description": "glob files"}},
		{"type": "function", "function": map[string]any{"name": "write", "description": "write files"}},
		{"type": "function", "function": map[string]any{"name": "edit", "description": "edit files"}},
		{"type": "function", "function": map[string]any{"name": "grep", "description": "search files"}},
		{"type": "function", "function": map[string]any{"name": "webfetch", "description": "fetch url"}},
		{"type": "function", "function": map[string]any{"name": "task", "description": "sub-agent"}},
		{"type": "function", "function": map[string]any{"name": "question", "description": "ask user"}},
		{"type": "function", "function": map[string]any{"name": "plans", "description": "plans"}},
		{"type": "function", "function": map[string]any{"name": "memory_save", "description": "save memory"}},
		{"type": "function", "function": map[string]any{"name": "memory_search", "description": "search memory"}},
		{"type": "function", "function": map[string]any{"name": "memory_list", "description": "list memory"}},
		{"type": "function", "function": map[string]any{"name": "todowrite", "description": "todo"}},
	}

	result := filterReadOnlyTools(tools)

	// Should keep: read, glob, grep, webfetch, question, plans, memory_search, memory_list, todowrite, memory_save, load_skill
	// Should filter: bash, write, edit, task
	allowedNames := map[string]bool{}
	for _, t := range result {
		fn := t["function"].(map[string]any)
		allowedNames[fn["name"].(string)] = true
	}

	expected := []string{"read", "glob", "grep", "webfetch", "question", "plans", "memory_search", "memory_list", "todowrite", "memory_save"}
	for _, name := range expected {
		if !allowedNames[name] {
			t.Errorf("expected %q to be in read-only tools, but it was filtered out", name)
		}
	}

	forbidden := []string{"bash", "write", "edit", "task"}
	for _, name := range forbidden {
		if allowedNames[name] {
			t.Errorf("expected %q to be filtered out in read-only mode, but it was kept", name)
		}
	}

	if len(result) != len(expected) {
		t.Errorf("expected %d tools, got %d", len(expected), len(result))
	}
}

func TestFilterReadOnlyTools_EmptyInput(t *testing.T) {
	result := filterReadOnlyTools(nil)
	if len(result) != 0 {
		t.Errorf("expected 0 tools, got %d", len(result))
	}
}

func TestFilterReadOnlyTools_AllDestructive(t *testing.T) {
	tools := []map[string]any{
		{"type": "function", "function": map[string]any{"name": "bash"}},
		{"type": "function", "function": map[string]any{"name": "write"}},
		{"type": "function", "function": map[string]any{"name": "edit"}},
	}

	result := filterReadOnlyTools(tools)
	if len(result) != 0 {
		t.Errorf("expected 0 tools after filtering all destructive, got %d", len(result))
	}
}

func TestFilterReadOnlyTools_MalformedEntries(t *testing.T) {
	// Tool entries with missing "function" key or missing "name" should be skipped.
	tools := []map[string]any{
		{"type": "function"},                                             // no "function" key
		{"type": "function", "function": "not a map"},                    // function is wrong type
		{"type": "function", "function": map[string]any{}},               // no "name"
		{"type": "function", "function": map[string]any{"name": "read"}}, // valid
	}

	result := filterReadOnlyTools(tools)
	if len(result) != 1 {
		t.Errorf("expected 1 valid tool, got %d", len(result))
	}
}

func TestPlanModeExcludedCLITools_ContainsDestructiveTools(t *testing.T) {
	expected := map[string]bool{"bash": true, "write": true, "edit": true}
	actual := make(map[string]bool)
	for _, name := range planModeExcludedCLITools {
		actual[name] = true
	}
	if len(actual) != len(expected) {
		t.Errorf("expected %d excluded tools, got %d", len(expected), len(actual))
	}
	for name := range expected {
		if !actual[name] {
			t.Errorf("expected %q in planModeExcludedCLITools", name)
		}
	}
}

func TestPlanModeExcludedCLITools_NoReadOnlyTools(t *testing.T) {
	readOnly := map[string]bool{"read": true, "glob": true, "grep": true, "webfetch": true}
	for _, name := range planModeExcludedCLITools {
		if readOnly[name] {
			t.Errorf("planModeExcludedCLITools should not contain read-only tool %q", name)
		}
	}
}

func TestPlanModeExcludedCLITools_DisjointFromAllowed(t *testing.T) {
	for _, name := range planModeExcludedCLITools {
		if planModeAllowedTools[name] {
			t.Errorf("tool %q is in both planModeExcludedCLITools and planModeAllowedTools", name)
		}
	}
}

// ---------------------------------------------------------------------------
// buildMemoryContext
// ---------------------------------------------------------------------------

// mockMemoryReader implements MemoryReader for testing.
type mockMemoryReader struct {
	memories []*session.Memory
	err      error
}

func (m *mockMemoryReader) GetRecentMemories(limit int) ([]*session.Memory, error) {
	if m.err != nil {
		return nil, m.err
	}
	if limit < len(m.memories) {
		return m.memories[:limit], nil
	}
	return m.memories, nil
}

func (m *mockMemoryReader) GetScoredMemories(_ string, limit int) ([]*session.Memory, error) {
	return m.GetRecentMemories(limit)
}

func (m *mockMemoryReader) TouchMemory(_ []string) error { return nil }

func TestBuildMemoryContext_WithMemories(t *testing.T) {
	eng := &Engine{
		memoryStore: &mockMemoryReader{
			memories: []*session.Memory{
				{
					ID:        "m1",
					Type:      "fact",
					Content:   "User prefers Go for backend",
					Tags:      "go,backend",
					CreatedAt: time.Date(2025, 6, 15, 0, 0, 0, 0, time.UTC),
				},
				{
					ID:        "m2",
					Type:      "decision",
					Content:   "Use SQLite for storage",
					Tags:      "",
					CreatedAt: time.Date(2025, 7, 1, 0, 0, 0, 0, time.UTC),
				},
			},
		},
	}

	result := eng.buildMemoryContext()

	if result == "" {
		t.Fatal("expected non-empty memory context")
	}
	if !containsSubstring(result, "<long-term-memory>") {
		t.Error("expected <long-term-memory> tag")
	}
	if !containsSubstring(result, "</long-term-memory>") {
		t.Error("expected closing </long-term-memory> tag")
	}
	if !containsSubstring(result, "User prefers Go for backend") {
		t.Error("expected memory content in output")
	}
	if !containsSubstring(result, "[go,backend]") {
		t.Error("expected tags in output")
	}
	if !containsSubstring(result, "(fact)") {
		t.Error("expected memory type in output")
	}
	if !containsSubstring(result, "(decision)") {
		t.Error("expected decision type in output")
	}
	if !containsSubstring(result, "2025-06-15") {
		t.Error("expected date in output")
	}
	// Second memory has no tags — shouldn't have empty brackets
	if containsSubstring(result, "Use SQLite for storage []") {
		t.Error("should not show empty brackets for tagless memory")
	}
}

func TestBuildMemoryContext_EmptyMemories(t *testing.T) {
	eng := &Engine{
		memoryStore: &mockMemoryReader{memories: nil},
	}

	result := eng.buildMemoryContext()
	if result != "" {
		t.Errorf("expected empty string for no memories, got: %q", result)
	}
}

func TestBuildMemoryContext_ErrorFromStore(t *testing.T) {
	eng := &Engine{
		memoryStore: &mockMemoryReader{
			err: fmt.Errorf("db connection lost"),
		},
	}

	result := eng.buildMemoryContext()
	if result != "" {
		t.Errorf("expected empty string on error, got: %q", result)
	}
}

// ---------------------------------------------------------------------------
// NeedsCompaction
// ---------------------------------------------------------------------------

func TestNeedsCompaction_BelowThreshold(t *testing.T) {
	cm := NewContextManager(noopBroadcaster{}, newMemoryCompactionStore(), "summarize", "")

	// Small messages — well under 80% of 128k
	msgs := []provider.Message{
		{Role: "system", Content: "You are helpful."},
		{Role: "user", Content: "Hello"},
		{Role: roleAssistant, Content: "Hi!"},
	}

	if cm.NeedsCompaction(msgs, 128_000) {
		t.Error("should NOT need compaction for small messages")
	}
}

func TestNeedsCompaction_AboveThreshold(t *testing.T) {
	cm := NewContextManager(noopBroadcaster{}, newMemoryCompactionStore(), "summarize", "")

	// Create a large message that exceeds 90% of a small context limit.
	// With charsPerToken=4, we need > 0.90 * 1000 = 900 tokens = 3600 chars.
	bigContent := make([]byte, 4000)
	for i := range bigContent {
		bigContent[i] = 'x'
	}
	msgs := []provider.Message{
		{Role: "user", Content: string(bigContent)},
	}

	if !cm.NeedsCompaction(msgs, 1000) {
		t.Error("should need compaction when exceeding 90% of context limit")
	}
}

func TestNeedsCompaction_ExactThreshold(t *testing.T) {
	cm := NewContextManager(noopBroadcaster{}, newMemoryCompactionStore(), "summarize", "")

	// Context limit = 100, threshold = 90 tokens.
	// charsPerToken=4, so 90 tokens = 360 chars + role overhead (4 tokens).
	// One message: need Content to produce >90 tokens total.
	// With 1 message: content_tokens + 4 > 90 → content_tokens > 86 → 86*4=344 chars.
	content := make([]byte, 348) // 348/4 = 87 tokens + 4 = 91 > 90
	for i := range content {
		content[i] = 'a'
	}
	msgs := []provider.Message{
		{Role: "user", Content: string(content)},
	}

	if !cm.NeedsCompaction(msgs, 100) {
		t.Error("should need compaction at just above threshold")
	}
}

// ---------------------------------------------------------------------------
// EstimateTokens edge cases
// ---------------------------------------------------------------------------

func TestEstimateTokens_WithToolCalls(t *testing.T) {
	msgs := []provider.Message{
		{
			Role: roleAssistant,
			ToolCalls: []provider.ToolCall{
				{
					ID: "tc1",
					Function: provider.FunctionCall{
						Name:      "bash",
						Arguments: `{"command": "ls -la"}`,
					},
				},
			},
		},
	}

	tokens := EstimateTokens(msgs)
	// Should include: role overhead (4) + tool name chars/4 + args chars/4 + tool overhead (10)
	if tokens < 12 {
		t.Errorf("expected at least 12 tokens for tool call message, got %d", tokens)
	}
}

func TestEstimateTokens_WithContentParts(t *testing.T) {
	msgs := []provider.Message{
		{
			Role: "user",
			ContentParts: []provider.ContentPart{
				{Type: "text", Text: "Look at this image"},
				{Type: "image_url", ImageURL: &provider.ImageURL{URL: "data:image/png;base64,abc"}},
			},
		},
	}

	tokens := EstimateTokens(msgs)
	// Should include: role (4) + text tokens + image (765)
	if tokens < 770 {
		t.Errorf("expected at least 770 tokens for message with image, got %d", tokens)
	}
}

func TestEstimateTokens_EmptyMessages(t *testing.T) {
	tokens := EstimateTokens(nil)
	if tokens != 0 {
		t.Errorf("expected 0 tokens for nil messages, got %d", tokens)
	}

	tokens = EstimateTokens([]provider.Message{})
	if tokens != 0 {
		t.Errorf("expected 0 tokens for empty messages, got %d", tokens)
	}
}

// ---------------------------------------------------------------------------
// GetContextLimit edge cases
// ---------------------------------------------------------------------------

func TestGetContextLimit_PrefersPromptOverContext(t *testing.T) {
	models := []provider.Model{
		{
			ID: "model-with-prompt-limit",
			Limit: &provider.ModelLimit{
				Context: 200_000,
				Prompt:  150_000,
			},
		},
	}

	limit := GetContextLimit(models, "model-with-prompt-limit")
	if limit != 150_000 {
		t.Errorf("expected 150000 (prompt limit), got %d", limit)
	}
}

func TestGetContextLimit_FallsBackToContext(t *testing.T) {
	models := []provider.Model{
		{
			ID: "model-context-only",
			Limit: &provider.ModelLimit{
				Context: 200_000,
				Prompt:  0,
			},
		},
	}

	limit := GetContextLimit(models, "model-context-only")
	if limit != 200_000 {
		t.Errorf("expected 200000 (context limit), got %d", limit)
	}
}

// ---------------------------------------------------------------------------
// truncateStr
// ---------------------------------------------------------------------------

func TestTruncateStr(t *testing.T) {
	tests := []struct {
		name     string
		input    string
		max      int
		expected string
	}{
		{"short string", "hello", 10, "hello"},
		{"exact length", "hello", 5, "hello"},
		{"needs truncation", "hello world", 5, "...world"},
		{"empty string", "", 5, ""},
		{"single char", "a", 1, "a"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			result := truncateStr(tt.input, tt.max)
			if result != tt.expected {
				t.Errorf("truncateStr(%q, %d) = %q, want %q", tt.input, tt.max, result, tt.expected)
			}
		})
	}
}

// ---------------------------------------------------------------------------
// isImageExt / mimeFromExt
// ---------------------------------------------------------------------------

func TestIsImageExt(t *testing.T) {
	tests := []struct {
		ext    string
		expect bool
	}{
		{".png", true},
		{".jpg", true},
		{".jpeg", true},
		{".gif", true},
		{".webp", true},
		{".bmp", true},
		{".ico", true},
		{".svg", false}, // svg is not in imageExts
		{".go", false},
		{".txt", false},
		{"", false},
	}

	for _, tt := range tests {
		if got := isImageExt(tt.ext); got != tt.expect {
			t.Errorf("isImageExt(%q) = %v, want %v", tt.ext, got, tt.expect)
		}
	}
}

func TestMimeFromExt(t *testing.T) {
	tests := []struct {
		ext      string
		expected string
	}{
		{".png", "image/png"},
		{".jpg", "image/jpeg"},
		{".jpeg", "image/jpeg"},
		{".gif", "image/gif"},
		{".webp", "image/webp"},
		{".svg", "image/svg+xml"},
		{".unknown", "application/octet-stream"},
	}

	for _, tt := range tests {
		if got := mimeFromExt(tt.ext); got != tt.expected {
			t.Errorf("mimeFromExt(%q) = %q, want %q", tt.ext, got, tt.expected)
		}
	}
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

func containsSubstring(s, sub string) bool {
	return len(s) >= len(sub) && (s == sub || len(s) > 0 && contains(s, sub))
}

func contains(s, sub string) bool {
	for i := 0; i <= len(s)-len(sub); i++ {
		if s[i:i+len(sub)] == sub {
			return true
		}
	}
	return false
}

package provider

import (
	"testing"
)

// ---------------------------------------------------------------------------
// sanitizeToolResultPairs — defensive last-resort filter for Anthropic
// ---------------------------------------------------------------------------

func TestSanitize_OrphanedToolResult_AtStart(t *testing.T) {
	// Tool result at the very beginning with no preceding assistant.
	msgs := []Message{
		{Role: "tool", ToolCallID: "tc1", Name: "bash", Content: "orphan"},
		{Role: "user", Content: "hello"},
		{Role: "assistant", Content: "hi there"},
	}

	result := sanitizeToolResultPairs(msgs)

	if len(result) != 2 {
		t.Fatalf("expected 2 messages (orphan dropped), got %d", len(result))
	}
	if result[0].Role != "user" {
		t.Errorf("first message should be user, got %s", result[0].Role)
	}
}

func TestSanitize_OrphanedToolResult_AfterUser(t *testing.T) {
	// Tool result after a user message — no longer adjacent to the assistant.
	msgs := []Message{
		{Role: "assistant", ToolCalls: []ToolCall{{ID: "tc1", Type: "function", Function: FunctionCall{Name: "bash", Arguments: "{}"}}}},
		{Role: "tool", ToolCallID: "tc1", Name: "bash", Content: "ok"},
		{Role: "user", Content: "thanks"},
		{Role: "tool", ToolCallID: "tc2", Name: "read", Content: "orphan after user"},
	}

	result := sanitizeToolResultPairs(msgs)

	if len(result) != 3 {
		t.Fatalf("expected 3 messages (orphan tc2 dropped), got %d", len(result))
	}
	for _, m := range result {
		if m.Role == "tool" && m.ToolCallID == "tc2" {
			t.Error("orphan tc2 should have been dropped")
		}
	}
}

func TestSanitize_ValidPairsPreserved(t *testing.T) {
	// All tool results match their preceding assistant — nothing dropped.
	msgs := []Message{
		{Role: "user", Content: "do stuff"},
		{Role: "assistant", ToolCalls: []ToolCall{
			{ID: "tc1", Type: "function", Function: FunctionCall{Name: "bash", Arguments: "{}"}},
			{ID: "tc2", Type: "function", Function: FunctionCall{Name: "read", Arguments: "{}"}},
		}},
		{Role: "tool", ToolCallID: "tc1", Name: "bash", Content: "ok"},
		{Role: "tool", ToolCallID: "tc2", Name: "read", Content: "contents"},
		{Role: "user", Content: "next"},
		{Role: "assistant", ToolCalls: []ToolCall{
			{ID: "tc3", Type: "function", Function: FunctionCall{Name: "write", Arguments: "{}"}},
		}},
		{Role: "tool", ToolCallID: "tc3", Name: "write", Content: "done"},
	}

	result := sanitizeToolResultPairs(msgs)

	if len(result) != len(msgs) {
		t.Fatalf("expected all %d messages preserved, got %d", len(msgs), len(result))
	}
}

func TestSanitize_MismatchedToolID(t *testing.T) {
	// Tool result with an ID not in the preceding assistant's tool_calls.
	msgs := []Message{
		{Role: "assistant", ToolCalls: []ToolCall{
			{ID: "tc1", Type: "function", Function: FunctionCall{Name: "bash", Arguments: "{}"}},
		}},
		{Role: "tool", ToolCallID: "tc1", Name: "bash", Content: "ok"},
		{Role: "tool", ToolCallID: "tc-wrong", Name: "read", Content: "orphan"},
	}

	result := sanitizeToolResultPairs(msgs)

	if len(result) != 2 {
		t.Fatalf("expected 2 messages (orphan dropped), got %d", len(result))
	}
	for _, m := range result {
		if m.ToolCallID == "tc-wrong" {
			t.Error("tc-wrong should have been dropped")
		}
	}
}

func TestSanitize_AssistantWithoutToolCalls_ResetsContext(t *testing.T) {
	// A plain assistant message (no tool_calls) should reset context,
	// causing any subsequent tool results to be dropped.
	msgs := []Message{
		{Role: "assistant", ToolCalls: []ToolCall{
			{ID: "tc1", Type: "function", Function: FunctionCall{Name: "bash", Arguments: "{}"}},
		}},
		{Role: "tool", ToolCallID: "tc1", Name: "bash", Content: "ok"},
		{Role: "assistant", Content: "all done"}, // no tool_calls
		{Role: "tool", ToolCallID: "tc1", Name: "bash", Content: "orphan after plain assistant"},
	}

	result := sanitizeToolResultPairs(msgs)

	if len(result) != 3 {
		t.Fatalf("expected 3 messages, got %d", len(result))
	}
	// Last message should be the plain assistant, not a tool result.
	if result[2].Role != "assistant" {
		t.Errorf("expected last message to be assistant, got %s", result[2].Role)
	}
}

func TestSanitize_MultipleOrphans_LongConversation(t *testing.T) {
	// Simulates the exact bug scenario: message index 62 in a long conversation
	// has an orphaned tool_result whose assistant was lost to compaction.
	msgs := make([]Message, 0, 70)

	// Build a long conversation with valid pairs
	for i := 0; i < 30; i++ {
		tcID := "tc-" + string(rune('A'+i))
		msgs = append(msgs,
			Message{Role: "user", Content: "question"},
			Message{Role: "assistant", ToolCalls: []ToolCall{
				{ID: tcID, Type: "function", Function: FunctionCall{Name: "bash", Arguments: "{}"}},
			}},
			Message{Role: "tool", ToolCallID: tcID, Name: "bash", Content: "result"},
		)
	}

	// Inject an orphaned tool_result at roughly message index 62
	// (its assistant was compacted away but the tool_result survived)
	orphanIdx := 62
	if orphanIdx >= len(msgs) {
		orphanIdx = len(msgs) - 1
	}
	msgs = append(msgs[:orphanIdx+1], append([]Message{
		{Role: "tool", ToolCallID: "toolu_01SknAWXZLXe9ZxzdQjqnAg5", Name: "bash", Content: "orphan from compacted assistant"},
	}, msgs[orphanIdx+1:]...)...)

	originalLen := len(msgs)
	result := sanitizeToolResultPairs(msgs)

	if len(result) != originalLen-1 {
		t.Fatalf("expected exactly 1 message dropped, got %d dropped (original=%d, result=%d)",
			originalLen-len(result), originalLen, len(result))
	}

	// Verify the orphan is gone
	for _, m := range result {
		if m.ToolCallID == "toolu_01SknAWXZLXe9ZxzdQjqnAg5" {
			t.Error("orphaned tool_result should have been removed")
		}
	}
}

func TestSanitize_SystemMessagesPassThrough(t *testing.T) {
	msgs := []Message{
		{Role: "system", Content: "you are helpful"},
		{Role: "user", Content: "hi"},
		{Role: "assistant", Content: "hello"},
	}

	result := sanitizeToolResultPairs(msgs)

	if len(result) != 3 {
		t.Fatalf("expected 3 messages, got %d", len(result))
	}
	if result[0].Role != "system" {
		t.Error("system message should pass through")
	}
}

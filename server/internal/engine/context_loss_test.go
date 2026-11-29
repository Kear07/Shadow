package engine

import (
	"context"
	"fmt"
	"path/filepath"
	"strings"
	"testing"

	"github.com/kear07/ghost-server/internal/provider"
	"github.com/kear07/ghost-server/internal/session"
	"github.com/kear07/ghost-server/internal/tool"
)

// messageAdder is a minimal interface for test helpers that need to add messages.
type messageAdder interface {
	AddMessage(m *session.Message) error
}

// mustAddMessage is a test helper that adds a message and fails the test on error.
func mustAddMessage(t *testing.T, store messageAdder, msg *session.Message) {
	t.Helper()
	if err := store.AddMessage(msg); err != nil {
		t.Fatal(err)
	}
}

// newTestEngineWithStore creates an engine with a real SQLite store for integration tests.
func newTestEngineWithStore(t *testing.T) (*Engine, session.Store) {
	t.Helper()

	dir := t.TempDir()
	dbPath := filepath.Join(dir, "test.db")
	store, err := session.NewSQLiteStore(dbPath)
	if err != nil {
		t.Fatalf("NewSQLiteStore: %v", err)
	}
	t.Cleanup(func() { store.Close() })

	registry := provider.NewRegistry()
	tools := tool.NewRegistry(dir)

	eng := New(store, noopBroadcaster{}, registry, tools, dir)
	return eng, store
}

// ---------------------------------------------------------------------------
// Bug 1: Missing tool result should NOT drop existing results
// Simulates: 5 parallel reads, 1 fails to persist → the other 4 must survive.
// ---------------------------------------------------------------------------

func TestBuildMessages_MissingToolResult_PreservesExisting(t *testing.T) {
	eng, store := newTestEngineWithStore(t)

	sessID := "test-missing-result"
	store.CreateSession(&session.Session{ID: sessID, Title: "test"})

	// 1. User message
	mustAddMessage(t, store, &session.Message{ID: "m1", SessionID: sessID, Role: "user"})
	store.AddPart(&session.Part{ID: "p1", MessageID: "m1", SessionID: sessID, Type: "text", Text: "read 3 files"})

	// 2. Assistant with 3 tool calls
	mustAddMessage(t, store, &session.Message{ID: "m2", SessionID: sessID, Role: roleAssistant})
	store.AddPart(&session.Part{
		ID: "p2a", MessageID: "m2", SessionID: sessID,
		Type: "tool", ToolName: "read", ToolCallID: "tc1",
		ToolInput: `{"path":"a.go"}`, ToolStatus: "completed",
	})
	store.AddPart(&session.Part{
		ID: "p2b", MessageID: "m2", SessionID: sessID,
		Type: "tool", ToolName: "read", ToolCallID: "tc2",
		ToolInput: `{"path":"b.go"}`, ToolStatus: "completed",
	})
	store.AddPart(&session.Part{
		ID: "p2c", MessageID: "m2", SessionID: sessID,
		Type: "tool", ToolName: "read", ToolCallID: "tc3",
		ToolInput: `{"path":"c.go"}`, ToolStatus: "completed",
	})

	// 3. Tool results — tc1 and tc2 persisted, tc3 MISSING (simulates persist failure)
	mustAddMessage(t, store, &session.Message{ID: "m3", SessionID: sessID, Role: "tool"})
	store.AddPart(&session.Part{
		ID: "p3a", MessageID: "m3", SessionID: sessID,
		Type: "tool-result", ToolCallID: "tc1", ToolName: "read",
		Text: "contents of a.go",
	})

	mustAddMessage(t, store, &session.Message{ID: "m4", SessionID: sessID, Role: "tool"})
	store.AddPart(&session.Part{
		ID: "p4a", MessageID: "m4", SessionID: sessID,
		Type: "tool-result", ToolCallID: "tc2", ToolName: "read",
		Text: "contents of b.go",
	})
	// tc3 tool-result message NOT persisted — simulates crash

	// 4. Subsequent user message
	mustAddMessage(t, store, &session.Message{ID: "m5", SessionID: sessID, Role: "user"})
	store.AddPart(&session.Part{ID: "p5", MessageID: "m5", SessionID: sessID, Type: "text", Text: "now analyze them"})

	// Build messages
	msgs := eng.buildMessages(sessID, "")

	// Verify: tc1 and tc2 results should be preserved
	tc1Found := false
	tc2Found := false
	tc3Dummy := false
	for _, m := range msgs {
		if m.Role == "tool" {
			switch m.ToolCallID {
			case "tc1":
				tc1Found = true
				if m.Content != "contents of a.go" {
					t.Errorf("tc1 content should be preserved, got: %q", m.Content)
				}
			case "tc2":
				tc2Found = true
				if m.Content != "contents of b.go" {
					t.Errorf("tc2 content should be preserved, got: %q", m.Content)
				}
			case "tc3":
				tc3Dummy = true
				if !strings.Contains(m.Content, "lost") {
					t.Errorf("tc3 should be a dummy result mentioning 'lost', got: %q", m.Content)
				}
			}
		}
	}

	if !tc1Found {
		t.Error("tc1 tool result was lost — should have been preserved")
	}
	if !tc2Found {
		t.Error("tc2 tool result was lost — should have been preserved")
	}
	if !tc3Dummy {
		t.Error("tc3 should have a dummy result injected by validateToolCallPairs")
	}

	// The assistant message should still have ToolCalls (not flattened to text)
	for _, m := range msgs {
		if m.Role == roleAssistant && len(m.ToolCalls) > 0 {
			if len(m.ToolCalls) != 3 {
				t.Errorf("assistant should keep all 3 ToolCalls, got %d", len(m.ToolCalls))
			}
			return // found it
		}
	}
	t.Error("assistant message with ToolCalls not found in output")
}

// ---------------------------------------------------------------------------
// Bug 2: Orphaned tool result from earlier assistant should not be discarded
// Simulates: assistant1 → tool results → assistant2 → tool results
// where a tool result for assistant1 appears after assistant2's results.
// ---------------------------------------------------------------------------

func TestBuildMessages_OrphanedToolResult_SearchesAllAssistants(t *testing.T) {
	eng, store := newTestEngineWithStore(t)

	sessID := "test-orphan-search"
	store.CreateSession(&session.Session{ID: sessID, Title: "test"})

	// User
	mustAddMessage(t, store, &session.Message{ID: "m1", SessionID: sessID, Role: "user"})
	store.AddPart(&session.Part{ID: "p1", MessageID: "m1", SessionID: sessID, Type: "text", Text: "hi"})

	// Assistant 1 with tool call tc-old
	mustAddMessage(t, store, &session.Message{ID: "m2", SessionID: sessID, Role: roleAssistant})
	store.AddPart(&session.Part{
		ID: "p2", MessageID: "m2", SessionID: sessID,
		Type: "tool", ToolName: "bash", ToolCallID: "tc-old",
		ToolInput: `{"cmd":"ls"}`, ToolStatus: "completed",
	})

	// Tool result for tc-old
	mustAddMessage(t, store, &session.Message{ID: "m3", SessionID: sessID, Role: "tool"})
	store.AddPart(&session.Part{
		ID: "p3", MessageID: "m3", SessionID: sessID,
		Type: "tool-result", ToolCallID: "tc-old", ToolName: "bash",
		Text: "file1.go file2.go",
	})

	// Assistant 2 with different tool call
	mustAddMessage(t, store, &session.Message{ID: "m4", SessionID: sessID, Role: roleAssistant})
	store.AddPart(&session.Part{
		ID: "p4", MessageID: "m4", SessionID: sessID,
		Type: "tool", ToolName: "read", ToolCallID: "tc-new",
		ToolInput: `{"path":"file1.go"}`, ToolStatus: "completed",
	})

	// Tool result for tc-new
	mustAddMessage(t, store, &session.Message{ID: "m5", SessionID: sessID, Role: "tool"})
	store.AddPart(&session.Part{
		ID: "p5", MessageID: "m5", SessionID: sessID,
		Type: "tool-result", ToolCallID: "tc-new", ToolName: "read",
		Text: "package main",
	})

	msgs := eng.buildMessages(sessID, "")

	// Both tool results should be present
	toolResults := map[string]bool{}
	for _, m := range msgs {
		if m.Role == "tool" {
			toolResults[m.ToolCallID] = true
		}
	}

	if !toolResults["tc-old"] {
		t.Error("tc-old tool result was dropped — orphan check was too aggressive")
	}
	if !toolResults["tc-new"] {
		t.Error("tc-new tool result was dropped")
	}
}

// ---------------------------------------------------------------------------
// Bug 3: Compaction sliding window should not create gaps
// Simulates: large message surrounded by small ones. The large one should be
// truncated (not silently dropped).
// ---------------------------------------------------------------------------

func TestApplyCompactionWindow_TruncatesLargeMessages(t *testing.T) {
	// Create messages where one is huge (exceeds budget alone)
	smallMsg := provider.Message{Role: "user", Content: "hello"} // ~5 tokens
	hugeContent := strings.Repeat("x", 300_000)                  // ~100k tokens
	hugeMsg := provider.Message{Role: roleAssistant, Content: hugeContent}
	followupMsg := provider.Message{Role: "user", Content: testFollowupContent} // ~8 tokens

	msgs := []provider.Message{smallMsg, hugeMsg, followupMsg}

	// Budget: 1000 tokens. The huge message alone is ~100k tokens.
	result, omitted := applyCompactionWindow(msgs, 1000)

	// The huge message should NOT be silently dropped — it should be truncated
	// and still present in the compacted context window.
	//
	// Expected behavior:
	//   - followupMsg (testFollowupContent) is kept as the most recent message;
	//   - hugeMsg is kept but its Content is truncated to fit within the window
	//     (shorter than original 300k chars);
	//   - smallMsg ("hello") may be omitted depending on remaining budget.
	//
	// The key assertion: the huge message is present and actually truncated,
	// not simply discarded.

	if len(result) == 0 {
		t.Fatal("applyCompactionWindow returned empty result — should keep at least recent messages")
	}

	// The follow-up should always be present (it's recent and small).
	lastMsg := result[len(result)-1]
	if lastMsg.Content != testFollowupContent {
		t.Errorf("most recent message should be kept, got: %q", lastMsg.Content)
	}

	// The huge message should be present in the result, but truncated.
	foundTruncatedHuge := false
	for _, msg := range result {
		if msg.Content == "hello" || msg.Content == testFollowupContent {
			continue
		}
		// The truncated huge message should be shorter than the original
		// and contain the truncation marker.
		if len(msg.Content) < len(hugeMsg.Content) && strings.Contains(msg.Content, "[...truncated for compaction]") {
			foundTruncatedHuge = true
			break
		}
	}
	if !foundTruncatedHuge {
		t.Errorf("expected truncated huge message to be kept in result, but did not find it (result has %d messages)", len(result))
	}

	// Result should NOT contain both smallMsg and followupMsg without hugeMsg
	// between them (that would be a gap).
	if len(result) >= 2 {
		for i := 1; i < len(result); i++ {
			if result[i-1].Content == "hello" && result[i].Content == testFollowupContent {
				t.Error("sliding window created a gap — kept messages on both sides of the huge message but dropped the huge one")
			}
		}
	}

	if omitted > 2 {
		t.Errorf("expected at most 2 omitted messages, got %d", omitted)
	}
}

// ---------------------------------------------------------------------------
// Integration: compaction window preserves chronological order
// ---------------------------------------------------------------------------

func TestApplyCompactionWindow_MaintainsChronologicalOrder(t *testing.T) {
	msgs := []provider.Message{
		{Role: "user", Content: strings.Repeat("a", 400)},      // ~104 tokens with charsPerToken=4
		{Role: roleAssistant, Content: strings.Repeat("b", 400)},  // ~104 tokens
		{Role: "user", Content: strings.Repeat("c", 400)},      // ~104 tokens
		{Role: roleAssistant, Content: strings.Repeat("d", 400)},  // ~104 tokens
		{Role: "user", Content: strings.Repeat("e", 400)},      // ~104 tokens
	}

	// Budget: 220 tokens. Should keep the 2 most recent messages (~208 tokens).
	result, omitted := applyCompactionWindow(msgs, 220)

	if omitted != 3 {
		t.Errorf("expected 3 omitted, got %d", omitted)
	}
	if len(result) != 2 {
		t.Fatalf("expected 2 kept messages, got %d", len(result))
	}

	// Must be in chronological order (d before e)
	if !strings.HasPrefix(result[0].Content, "ddd") {
		t.Errorf("first kept should be 'd' message, got prefix: %q", result[0].Content[:3])
	}
	if !strings.HasPrefix(result[1].Content, "eee") {
		t.Errorf("second kept should be 'e' message, got prefix: %q", result[1].Content[:3])
	}
}

// ---------------------------------------------------------------------------
// Integration: full round-trip with compacted session
// ---------------------------------------------------------------------------

func TestBuildMessages_AfterCompaction_SkipsOldMessages(t *testing.T) {
	eng, store := newTestEngineWithStore(t)

	sessID := "test-compaction-skip"
	store.CreateSession(&session.Session{ID: sessID, Title: "test"})

	// Old messages (marked as compacted)
	mustAddMessage(t, store, &session.Message{ID: "old1", SessionID: sessID, Role: "user", IsSummary: true})
	store.AddPart(&session.Part{ID: "op1", MessageID: "old1", SessionID: sessID, Type: "text", Text: "old question"})

	mustAddMessage(t, store, &session.Message{ID: "old2", SessionID: sessID, Role: roleAssistant, IsSummary: true})
	store.AddPart(&session.Part{ID: "op2", MessageID: "old2", SessionID: sessID, Type: "text", Text: "old answer"})

	// Compaction summary
	mustAddMessage(t, store, &session.Message{ID: "summary1", SessionID: sessID, Role: "user", Agent: "compaction"})
	store.AddPart(&session.Part{ID: "sp1", MessageID: "summary1", SessionID: sessID, Type: "text", Text: "Summary: we discussed X and Y", Synthetic: true})

	// New messages after compaction
	mustAddMessage(t, store, &session.Message{ID: "new1", SessionID: sessID, Role: "user"})
	store.AddPart(&session.Part{ID: "np1", MessageID: "new1", SessionID: sessID, Type: "text", Text: "new question"})

	mustAddMessage(t, store, &session.Message{ID: "new2", SessionID: sessID, Role: roleAssistant})
	store.AddPart(&session.Part{ID: "np2", MessageID: "new2", SessionID: sessID, Type: "text", Text: "new answer"})

	msgs := eng.buildMessages(sessID, "")

	// Should contain: system + summary + new question + new answer = 4 messages
	if len(msgs) != 4 {
		t.Fatalf("expected 4 messages (sys + summary + 2 new), got %d", len(msgs))
	}

	// Old messages should NOT be present
	for _, m := range msgs {
		if m.Content == "old question" || m.Content == "old answer" {
			t.Errorf("old message should be skipped, found: %q", m.Content)
		}
	}

	// Summary should be present
	found := false
	for _, m := range msgs {
		if strings.Contains(m.Content, "Summary: we discussed") {
			found = true
		}
	}
	if !found {
		t.Error("compaction summary not found in messages")
	}
}

// ---------------------------------------------------------------------------
// Edge case: empty assistant message (cancelled prompt) should be skipped
// ---------------------------------------------------------------------------

func TestBuildMessages_EmptyAssistant_Skipped(t *testing.T) {
	eng, store := newTestEngineWithStore(t)

	sessID := "test-empty-assistant"
	store.CreateSession(&session.Session{ID: sessID, Title: "test"})

	// User message
	mustAddMessage(t, store, &session.Message{ID: "m1", SessionID: sessID, Role: "user"})
	store.AddPart(&session.Part{ID: "p1", MessageID: "m1", SessionID: sessID, Type: "text", Text: "hello"})

	// Empty assistant (connection dropped mid-stream)
	mustAddMessage(t, store, &session.Message{ID: "m2", SessionID: sessID, Role: roleAssistant})
	// No parts at all — or only step-start/step-finish
	store.AddPart(&session.Part{ID: "p2", MessageID: "m2", SessionID: sessID, Type: "step-start"})

	// Next user message
	mustAddMessage(t, store, &session.Message{ID: "m3", SessionID: sessID, Role: "user"})
	store.AddPart(&session.Part{ID: "p3", MessageID: "m3", SessionID: sessID, Type: "text", Text: "try again"})

	// Good assistant response
	mustAddMessage(t, store, &session.Message{ID: "m4", SessionID: sessID, Role: roleAssistant})
	store.AddPart(&session.Part{ID: "p4", MessageID: "m4", SessionID: sessID, Type: "text", Text: "here you go"})

	msgs := eng.buildMessages(sessID, "")

	// The empty assistant should be skipped
	assistantCount := 0
	for _, m := range msgs {
		if m.Role == roleAssistant {
			assistantCount++
			if m.Content == "" && len(m.ToolCalls) == 0 {
				t.Error("empty assistant message should have been skipped")
			}
		}
	}
	if assistantCount != 1 {
		t.Errorf("expected 1 assistant message (empty one skipped), got %d", assistantCount)
	}
}

// ---------------------------------------------------------------------------
// Bug 4: Orphaned tool result at start of messages array
// Simulates: tool result appears before any assistant with tool_calls.
// This can happen after compaction or session corruption.
// ---------------------------------------------------------------------------

func TestValidateToolCallPairs_OrphanedToolResultAtStart(t *testing.T) {
	msgs := []provider.Message{
		{Role: roleSystem, Content: "system prompt"},
		{Role: "user", Content: "hello"},
		{Role: "tool", ToolCallID: testToolCallOrphan, Name: "bash", Content: "orphan result"},
		{Role: roleAssistant, Content: "hi"},
	}

	result := validateToolCallPairs(msgs)

	// The orphaned tool result should be dropped.
	for _, m := range result {
		if m.Role == "tool" && m.ToolCallID == testToolCallOrphan {
			t.Error("orphaned tool result at start should have been dropped")
		}
	}
	// Should have system + user + assistant = 3
	if len(result) != 3 {
		t.Errorf("expected 3 messages, got %d", len(result))
	}
}

// ---------------------------------------------------------------------------
// Bug 5: Tool result separated from its assistant by a user message
// Simulates: assistant → tool_result → user → tool_result (orphan from
// different assistant that was compacted).
// ---------------------------------------------------------------------------

func TestValidateToolCallPairs_OrphanedToolResultAfterUser(t *testing.T) {
	msgs := []provider.Message{
		{Role: roleSystem, Content: "system prompt"},
		{Role: "user", Content: "first"},
		{Role: roleAssistant, ToolCalls: []provider.ToolCall{
			{ID: "tc1", Type: "function", Function: provider.FunctionCall{Name: "bash", Arguments: "{}"}},
		}},
		{Role: "tool", ToolCallID: "tc1", Name: "bash", Content: "ok"},
		{Role: "user", Content: "thanks"},
		// This tool result references an ID that doesn't belong to any
		// assistant in the array — it's an orphan.
		{Role: "tool", ToolCallID: testToolCallOrphan, Name: "read", Content: "orphan"},
		{Role: roleAssistant, Content: "done"},
	}

	result := validateToolCallPairs(msgs)

	for _, m := range result {
		if m.ToolCallID == testToolCallOrphan {
			t.Error("orphaned tool result after user should have been dropped")
		}
	}
}

// ---------------------------------------------------------------------------
// Bug 6: The exact error scenario — messages.62 has orphaned tool_use_id
// Simulates a long conversation where compaction removed an assistant but
// the tool result persisted in the store.
// ---------------------------------------------------------------------------

func TestValidateToolCallPairs_LongConversation_OrphanedResult(t *testing.T) {
	var msgs []provider.Message
	msgs = append(msgs, provider.Message{Role: roleSystem, Content: "sys"})

	// Build 20 valid assistant→tool result pairs
	for i := 0; i < 20; i++ {
		tcID := "tc-" + strings.Repeat(string(rune('a'+i%26)), 3)
		msgs = append(msgs,
			provider.Message{Role: "user", Content: "q"},
			provider.Message{Role: roleAssistant, ToolCalls: []provider.ToolCall{
				{ID: tcID, Type: "function", Function: provider.FunctionCall{Name: "bash", Arguments: "{}"}},
			}},
			provider.Message{Role: "tool", ToolCallID: tcID, Name: "bash", Content: "r"},
		)
	}

	// Add a final user message + orphaned tool result (simulates the bug)
	msgs = append(msgs,
		provider.Message{Role: "user", Content: "continue"},
		provider.Message{Role: "tool", ToolCallID: "toolu_01SknAWXZLXe9ZxzdQjqnAg5", Name: "bash", Content: "orphan"},
	)

	result := validateToolCallPairs(msgs)

	for _, m := range result {
		if m.ToolCallID == "toolu_01SknAWXZLXe9ZxzdQjqnAg5" {
			t.Error("orphaned tool result should have been removed by validateToolCallPairs")
		}
	}
}

// ---------------------------------------------------------------------------
// NITRO-198: findAnchorUserMessage — deterministic first user message
// ---------------------------------------------------------------------------

func TestFindAnchorUserMessage_FindsLastUserMessage(t *testing.T) {
	msgs := []provider.Message{
		{Role: roleSystem, Content: "sys"},
		{Role: "user", Content: "implement the login feature"},
		{Role: roleAssistant, Content: "I'll start implementing..."},
		{Role: "user", Content: "also add tests"},
		{Role: roleAssistant, Content: "Adding tests now..."},
	}

	anchor := findAnchorUserMessage(msgs)

	if anchor != "also add tests" {
		t.Errorf("anchor should be the LAST user message, got: %q", anchor)
	}
}

func TestFindAnchorUserMessage_NoUserMessage(t *testing.T) {
	msgs := []provider.Message{
		{Role: roleSystem, Content: "sys"},
		{Role: roleAssistant, Content: "hello"},
	}

	anchor := findAnchorUserMessage(msgs)

	if anchor != "" {
		t.Errorf("anchor should be empty when no user messages exist, got: %q", anchor)
	}
}

func TestFindAnchorUserMessage_SkipsSystemMessages(t *testing.T) {
	msgs := []provider.Message{
		{Role: roleSystem, Content: "you are helpful"},
		{Role: "user", Content: "the real request"},
	}

	anchor := findAnchorUserMessage(msgs)
	if anchor != "the real request" {
		t.Errorf("anchor should skip system, got: %q", anchor)
	}
}

func TestFindAnchorUserMessage_IsDeterministic(t *testing.T) {
	msgs := []provider.Message{
		{Role: roleSystem, Content: "sys"},
		{Role: "user", Content: "original goal"},
		{Role: roleAssistant, Content: "ok"},
		{Role: "user", Content: "follow up 1"},
		{Role: "user", Content: "follow up 2"},
		{Role: "user", Content: "final intent"},
	}

	// Call multiple times — must always return the same thing (last user msg).
	for i := 0; i < 5; i++ {
		anchor := findAnchorUserMessage(msgs)
		if anchor != "final intent" {
			t.Errorf("iteration %d: anchor should always be 'final intent', got: %q", i, anchor)
		}
	}
}

func TestFindAnchorUserMessage_ExtractsFromRecompaction(t *testing.T) {
	// Simulate re-compaction: the first user message IS a previous summary
	// with the anchor marker, but there's a new user message after it.
	previousSummary := anchorPrefix + "implement login feature\n\nGoal: implement login\nDone: created entity"
	msgs := []provider.Message{
		{Role: roleSystem, Content: "sys"},
		{Role: "user", Content: previousSummary},
		{Role: roleAssistant, Content: "continuing..."},
		{Role: "user", Content: "now add tests for it"},
	}

	anchor := findAnchorUserMessage(msgs)

	// Should pick the LAST real user message, not the summary.
	if anchor != "now add tests for it" {
		t.Errorf("should pick last real user message over summary anchor, got: %q", anchor)
	}
}

func TestFindAnchorUserMessage_ExtractsFromSummaryWhenNoNewUserMsg(t *testing.T) {
	// Re-compaction where no new user message exists after the summary.
	// Should extract the anchor from the summary.
	previousSummary := anchorPrefix + "implement login feature\n\nGoal: implement login\nDone: created entity"
	msgs := []provider.Message{
		{Role: roleSystem, Content: "sys"},
		{Role: "user", Content: previousSummary},
		{Role: roleAssistant, Content: "continuing..."},
	}

	anchor := findAnchorUserMessage(msgs)

	if anchor != "implement login feature" {
		t.Errorf("should extract anchor from summary when no new user msg, got: %q", anchor)
	}
}

func TestFindAnchorUserMessage_NoNestingOnTripleCompaction(t *testing.T) {
	// 1st compaction: anchor = "build the dashboard"
	// 2nd compaction: user sent "now add charts" → anchor = "now add charts"  
	// 3rd compaction: no new user msg → should extract "now add charts" from summary
	second := anchorPrefix + "now add charts\n\nGoal: continued building"

	msgs := []provider.Message{
		{Role: roleSystem, Content: "sys"},
		{Role: "user", Content: second},
		{Role: roleAssistant, Content: "adding charts..."},
	}

	anchor := findAnchorUserMessage(msgs)
	if anchor != "now add charts" {
		t.Errorf("triple compaction should extract current anchor, got: %q", anchor)
	}
}

func TestFindAnchorUserMessage_IntentChangesUpdateAnchor(t *testing.T) {
	// User changes intent mid-conversation — anchor should track.
	previousSummary := anchorPrefix + "read all files\n\nGoal: reading files"
	msgs := []provider.Message{
		{Role: roleSystem, Content: "sys"},
		{Role: "user", Content: previousSummary},
		{Role: roleAssistant, Content: "done reading"},
		{Role: "user", Content: "now rewrite them all in Rust"},
	}

	anchor := findAnchorUserMessage(msgs)
	if anchor != "now rewrite them all in Rust" {
		t.Errorf("anchor should track intent change, got: %q", anchor)
	}
}

func TestFindAnchorUserMessage_AnchorWithoutDoubleNewline(t *testing.T) {
	// Edge case: anchor prefix present but no \n\n after it
	msg := anchorPrefix + "just the request"
	msgs := []provider.Message{
		{Role: "user", Content: msg},
	}

	anchor := findAnchorUserMessage(msgs)
	if anchor != "just the request" {
		t.Errorf("should handle missing double-newline, got: %q", anchor)
	}
}

// ---------------------------------------------------------------------------
// NITRO-198: findRecentMessages
// ---------------------------------------------------------------------------

func TestFindRecentMessages_PreservesChronologicalOrder(t *testing.T) {
	msgs := []provider.Message{
		{Role: roleSystem, Content: "sys"},
		{Role: "user", Content: "first request"},
		{Role: roleAssistant, Content: "response 1"},
		{Role: "user", Content: "second request"},
		{Role: roleAssistant, Content: "response 2"},
		{Role: "user", Content: "third request"},
		{Role: roleAssistant, Content: "response 3"},
	}

	recent := findRecentMessages(msgs, 6)

	if len(recent) == 0 {
		t.Fatal("should have recent messages")
	}
	// Check chronological order
	if len(recent) >= 2 && recent[0].Content == "response 3" && recent[1].Content == "third request" {
		t.Error("messages should be in chronological order, not reversed")
	}
}

func TestFindRecentMessages_LimitsCount(t *testing.T) {
	msgs := []provider.Message{
		{Role: roleSystem, Content: "sys"},
	}
	for i := 0; i < 20; i++ {
		msgs = append(msgs,
			provider.Message{Role: "user", Content: fmt.Sprintf("question %d", i)},
			provider.Message{Role: roleAssistant, Content: fmt.Sprintf("answer %d", i)},
		)
	}

	recent := findRecentMessages(msgs, 6)

	if len(recent) > recentMessagesToPreserve {
		t.Errorf("recent should be limited to %d messages, got %d", recentMessagesToPreserve, len(recent))
	}
}

func TestFindRecentMessages_ExcludesSystem(t *testing.T) {
	msgs := []provider.Message{
		{Role: roleSystem, Content: "sys"},
		{Role: "user", Content: "hello"},
		{Role: roleAssistant, Content: "hi"},
	}

	recent := findRecentMessages(msgs, 6)
	for _, m := range recent {
		if m.Role == roleSystem {
			t.Error("recent should not include system messages")
		}
	}
}

// ---------------------------------------------------------------------------
// NITRO-198: removeOrphanedToolResults
// ---------------------------------------------------------------------------

func TestRemoveOrphanedToolResults_KeepsValidPairs(t *testing.T) {
	msgs := []provider.Message{
		{Role: roleAssistant, ToolCalls: []provider.ToolCall{
			{ID: "tc1", Function: provider.FunctionCall{Name: "bash", Arguments: "{}"}},
		}},
		{Role: "tool", ToolCallID: "tc1", Name: "bash", Content: "output"},
		{Role: "user", Content: "ok"},
	}

	result := removeOrphanedToolResults(msgs)

	if len(result) != 3 {
		t.Fatalf("expected 3 messages (valid pair + user), got %d", len(result))
	}
}

func TestRemoveOrphanedToolResults_DropsOrphans(t *testing.T) {
	msgs := []provider.Message{
		{Role: "tool", ToolCallID: testToolCallOrphan, Name: "bash", Content: "orphan output"},
		{Role: "user", Content: "hello"},
		{Role: roleAssistant, Content: "hi there"},
	}

	result := removeOrphanedToolResults(msgs)

	for _, m := range result {
		if m.ToolCallID == testToolCallOrphan {
			t.Error("orphaned tool result should have been removed")
		}
	}
	if len(result) != 2 {
		t.Errorf("expected 2 messages after orphan removal, got %d", len(result))
	}
}

func TestRemoveOrphanedToolResults_MixedValidAndOrphan(t *testing.T) {
	msgs := []provider.Message{
		{Role: roleAssistant, ToolCalls: []provider.ToolCall{
			{ID: "tc-valid", Function: provider.FunctionCall{Name: "read", Arguments: "{}"}},
		}},
		{Role: "tool", ToolCallID: "tc-valid", Name: "read", Content: "file contents"},
		{Role: "tool", ToolCallID: testToolCallOrphan, Name: "bash", Content: "orphan"},
	}

	result := removeOrphanedToolResults(msgs)

	if len(result) != 2 {
		t.Errorf("expected 2 messages (assistant + valid tool), got %d", len(result))
	}
	for _, m := range result {
		if m.ToolCallID == testToolCallOrphan {
			t.Error("orphaned tool result should have been removed")
		}
	}
}

// ---------------------------------------------------------------------------
// NITRO-198: Compaction threshold calibration
// ---------------------------------------------------------------------------

func TestCompactionThreshold_IsNinety(t *testing.T) {
	if compactionThreshold != 0.90 {
		t.Errorf("compactionThreshold should be 0.90, got %f", compactionThreshold)
	}
}

func TestCharsPerToken_IsFour(t *testing.T) {
	if charsPerToken != 4 {
		t.Errorf("charsPerToken should be 4, got %d", charsPerToken)
	}
}

func TestNeedsCompaction_DoesNotTriggerAt85Percent(t *testing.T) {
	cm := NewContextManager(noopBroadcaster{}, newMemoryCompactionStore(), "summarize", "")

	// Context limit = 1000, threshold = 90%.
	// With charsPerToken=4, 85% of 1000 = 850 tokens = 3400 chars.
	// 3400 chars should NOT trigger compaction (below 90%).
	content := make([]byte, 3400)
	for i := range content {
		content[i] = 'x'
	}
	msgs := []provider.Message{
		{Role: "user", Content: string(content)},
	}

	if cm.NeedsCompaction(msgs, 1000) {
		t.Error("should NOT need compaction at 85% — threshold is 90%")
	}
}

// ---------------------------------------------------------------------------
// NITRO-198: trimRecentToBudget — prevents bloated compaction results
// ---------------------------------------------------------------------------

func TestTrimRecentToBudget_FitsWithinBudget(t *testing.T) {
	msgs := []provider.Message{
		{Role: "user", Content: "hello"},
		{Role: roleAssistant, Content: "hi there"},
	}
	// Budget is large enough — nothing trimmed.
	result := trimRecentToBudget(msgs, 10000)
	if len(result) != 2 {
		t.Errorf("expected 2 messages (under budget), got %d", len(result))
	}
}

func TestTrimRecentToBudget_TrimsOldestFirst(t *testing.T) {
	msgs := []provider.Message{
		{Role: "user", Content: strings.Repeat("a", 4000)},      // ~1004 tokens
		{Role: roleAssistant, Content: strings.Repeat("b", 4000)},  // ~1004 tokens
		{Role: "user", Content: "recent question"},                // ~8 tokens
		{Role: roleAssistant, Content: "recent answer"},             // ~8 tokens
	}
	// Budget: 100 tokens — only the two small recent messages should survive.
	result := trimRecentToBudget(msgs, 100)

	if len(result) != 2 {
		t.Fatalf("expected 2 messages after trim, got %d", len(result))
	}
	if result[0].Content != "recent question" {
		t.Errorf("first kept should be 'recent question', got: %q", result[0].Content)
	}
	if result[1].Content != "recent answer" {
		t.Errorf("second kept should be 'recent answer', got: %q", result[1].Content)
	}
}

func TestTrimRecentToBudget_DropsOrphanedToolResults(t *testing.T) {
	msgs := []provider.Message{
		{Role: roleAssistant, ToolCalls: []provider.ToolCall{
			{ID: "tc1", Function: provider.FunctionCall{Name: "read", Arguments: `{"path":"huge.go"}`}},
		}},
		{Role: "tool", ToolCallID: "tc1", Name: "read", Content: strings.Repeat("x", 40000)}, // huge
		{Role: "user", Content: "ok, now edit it"},
	}
	// Budget: 100 tokens — the huge tool result won't fit.
	// The assistant with tool_calls also gets dropped → tool result becomes orphan.
	result := trimRecentToBudget(msgs, 100)

	for _, m := range result {
		if m.Role == "tool" {
			t.Error("orphaned tool result should have been cleaned up after trim")
		}
	}
}

func TestTrimRecentToBudget_EmptyInput(t *testing.T) {
	result := trimRecentToBudget(nil, 1000)
	if len(result) != 0 {
		t.Errorf("expected empty result for nil input, got %d", len(result))
	}
}

func TestTrimRecentToBudget_AllTooLarge(t *testing.T) {
	msgs := []provider.Message{
		{Role: "user", Content: strings.Repeat("x", 40000)},
	}
	// Budget: 10 tokens — nothing fits.
	result := trimRecentToBudget(msgs, 10)
	if len(result) != 0 {
		t.Errorf("expected 0 messages when everything exceeds budget, got %d", len(result))
	}
}

// ---------------------------------------------------------------------------
// NITRO-198: Compact() integration test with mock provider
// ---------------------------------------------------------------------------

func TestCompact_PreservesAnchorAndRecentMessages(t *testing.T) {
	store := newMemoryCompactionStore()
	cm := NewContextManager(noopBroadcaster{}, store, "Summarize the conversation. Format:\nGoal: ...\nDone: ...\nNext step: ...", "")

	sessID := "test-compact-anchor"

	// Build input messages as Compact() would receive them from buildMessages().
	messages := []provider.Message{
		{Role: roleSystem, Content: "You are helpful."},
		{Role: "user", Content: "implement login feature"},
		{Role: roleAssistant, Content: "I'll create the login endpoint."},
		{Role: "user", Content: "also add password validation"},
		{Role: roleAssistant, Content: "Adding bcrypt validation now."},
	}

	// Persist messages in store so Compact can mark them as compacted.
	mustAddMessage(t, store, &session.Message{ID: "m1", SessionID: sessID, Role: "user"})
	mustAddMessage(t, store, &session.Message{ID: "m2", SessionID: sessID, Role: roleAssistant})
	mustAddMessage(t, store, &session.Message{ID: "m3", SessionID: sessID, Role: "user"})
	mustAddMessage(t, store, &session.Message{ID: "m4", SessionID: sessID, Role: roleAssistant})

	// Mock provider that returns a fake summary.
	prov := &mockProvider{
		id:       testProviderID,
		models:   []provider.Model{{ID: testModelID, Limit: &provider.ModelLimit{Context: 128000}}},
		response: "Goal: implement login with password validation\nDone: created endpoint\nNext step: add bcrypt",
	}

	result, err := cm.Compact(
		context.Background(), prov, testModelID, sessID, "", messages,
	)
	if err != nil {
		t.Fatalf("Compact() error: %v", err)
	}

	// Result should have: system + summary(with anchor) + recent messages
	if len(result) < 2 {
		t.Fatalf("expected at least 2 messages (system + summary), got %d", len(result))
	}

	// First message should be system.
	if result[0].Role != roleSystem {
		t.Errorf("first message should be system, got %q", result[0].Role)
	}

	// Second message (summary) should contain the anchor prefix.
	summary := result[1]
	if summary.Role != "user" {
		t.Errorf("summary should be user role, got %q", summary.Role)
	}
	if !strings.Contains(summary.Content, anchorPrefix) {
		t.Errorf("summary should contain anchor prefix %q, got: %s", anchorPrefix, summary.Content[:min(200, len(summary.Content))])
	}

	// Anchor should be the LAST user message ("also add password validation").
	if !strings.Contains(summary.Content, "also add password validation") {
		t.Errorf("anchor should be the last user message, got: %s", summary.Content[:min(200, len(summary.Content))])
	}

	// Verify summary is persisted in store WITH anchor.
	storedMsgs, _ := store.GetMessages(sessID)
	var foundSummaryWithAnchor bool
	for _, m := range storedMsgs {
		if m.Agent == "compaction" && !m.IsSummary {
			parts := store.GetParts(m.ID)
			for _, p := range parts {
				if strings.Contains(p.Text, anchorPrefix) {
					foundSummaryWithAnchor = true
				}
			}
		}
	}
	if !foundSummaryWithAnchor {
		t.Error("summary should be persisted in store WITH anchor prefix")
	}
}

func TestCompact_AnchorTruncatesLongMessages(t *testing.T) {
	store := newMemoryCompactionStore()
	cm := NewContextManager(noopBroadcaster{}, store, "Summarize. Format:\nGoal: ...\nDone: ...", "")

	sessID := "test-compact-truncate"

	// User message longer than 500 chars.
	longMsg := strings.Repeat("read this very long instruction ", 30) // ~900 chars
	messages := []provider.Message{
		{Role: roleSystem, Content: "You are helpful."},
		{Role: "user", Content: longMsg},
		{Role: roleAssistant, Content: "ok"},
	}

	mustAddMessage(t, store, &session.Message{ID: "m1", SessionID: sessID, Role: "user"})
	mustAddMessage(t, store, &session.Message{ID: "m2", SessionID: sessID, Role: roleAssistant})

	prov := &mockProvider{
		id:       testProviderID,
		models:   []provider.Model{{ID: testModelID, Limit: &provider.ModelLimit{Context: 128000}}},
		response: "Goal: process long instruction\nDone: nothing yet",
	}

	result, err := cm.Compact(
		context.Background(), prov, testModelID, sessID, "", messages,
	)
	if err != nil {
		t.Fatalf("Compact() error: %v", err)
	}

	// The anchor in the summary should be truncated to ~503 chars (500 + "...").
	summary := result[1].Content
	anchorStart := strings.Index(summary, anchorPrefix)
	if anchorStart < 0 {
		t.Fatal("summary should contain anchor prefix")
	}
	anchorEnd := strings.Index(summary[anchorStart:], "\n\n")
	if anchorEnd < 0 {
		t.Fatal("summary should have \\n\\n after anchor")
	}
	anchorContent := summary[anchorStart+len(anchorPrefix) : anchorStart+anchorEnd]
	if len(anchorContent) > 504 { // 500 + "..."
		t.Errorf("anchor should be truncated to ~503 chars, got %d", len(anchorContent))
	}
	if !strings.HasSuffix(anchorContent, "...") {
		t.Errorf("truncated anchor should end with '...', got: %q", anchorContent[len(anchorContent)-10:])
	}
}

func TestCompact_RecompactionExtractsAnchorFromSummary(t *testing.T) {
	store := newMemoryCompactionStore()
	cm := NewContextManager(noopBroadcaster{}, store, "Summarize. Format:\nGoal: ...\nDone: ...", "")

	sessID := "test-recompact"

	// Simulate a previous compaction: first user message IS a summary with anchor.
	previousSummary := anchorPrefix + "original user request\n\nGoal: do something\nDone: step 1"
	messages := []provider.Message{
		{Role: roleSystem, Content: "You are helpful."},
		{Role: "user", Content: previousSummary},
		{Role: roleAssistant, Content: "continuing..."},
		{Role: "user", Content: "new intent: rewrite everything in Rust"},
		{Role: roleAssistant, Content: "ok, rewriting..."},
	}

	mustAddMessage(t, store, &session.Message{ID: "m1", SessionID: sessID, Role: "user", Agent: "compaction"})
	mustAddMessage(t, store, &session.Message{ID: "m2", SessionID: sessID, Role: roleAssistant})
	mustAddMessage(t, store, &session.Message{ID: "m3", SessionID: sessID, Role: "user"})
	mustAddMessage(t, store, &session.Message{ID: "m4", SessionID: sessID, Role: roleAssistant})

	prov := &mockProvider{
		id:       testProviderID,
		models:   []provider.Model{{ID: testModelID, Limit: &provider.ModelLimit{Context: 128000}}},
		response: "Goal: rewrite in Rust\nDone: started rewrite",
	}

	result, err := cm.Compact(
		context.Background(), prov, testModelID, sessID, "", messages,
	)
	if err != nil {
		t.Fatalf("Compact() error: %v", err)
	}

	summary := result[1].Content
	// Anchor should be the NEW intent, not the old one from the summary.
	if !strings.Contains(summary, "rewrite everything in Rust") {
		t.Errorf("anchor should be the new intent, got: %s", summary[:min(300, len(summary))])
	}
	// Should NOT contain nested anchor prefix.
	count := strings.Count(summary, anchorPrefix)
	if count != 1 {
		t.Errorf("should have exactly 1 anchor prefix, got %d", count)
	}
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}

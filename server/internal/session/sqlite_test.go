package session

import (
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	_ "modernc.org/sqlite"
)


const (
	testAgentCriativo = "criativo"
	testLifecycleAgent = "lifecycle-agent"
	testModelGPT4o = "gpt-4o"
	testPageSession = "page-sess"
	testProviderAnthropic = "anthropic"
	testProviderOpenAI = "openai"
	testRoleAssistant = "assistant"
	testSessionCascade = "sess-cascade"
	testSessionPID = "sess-pid"
	testSessionSP = "sess-sp"
	testToolCallID = "toolu_bdrk_01WWz6Jz77hoKhp8wJMV9mr3"
)
// newTestStore creates a temporary SQLite store for testing.
func newTestStore(t *testing.T) Store {
	t.Helper()
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "test.db")
	store, err := NewSQLiteStore(dbPath)
	if err != nil {
		t.Fatalf("NewSQLiteStore: %v", err)
	}
	t.Cleanup(func() { store.Close() })
	return store
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

func TestCreateAndGetSession(t *testing.T) {
	store := newTestStore(t)

	s := &Session{
		ID:    "sess-1",
		Title: "Test Session",
	}
	if err := store.CreateSession(s); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	got, err := store.GetSession("sess-1")
	if err != nil {
		t.Fatalf("GetSession: %v", err)
	}
	if got.ID != "sess-1" {
		t.Errorf("ID = %q, want %q", got.ID, "sess-1")
	}
	if got.Title != "Test Session" {
		t.Errorf("Title = %q, want %q", got.Title, "Test Session")
	}
	if got.CreatedAt.IsZero() {
		t.Error("CreatedAt should not be zero")
	}
}

func TestSessionToolCallIDPersistence(t *testing.T) {
	store := newTestStore(t)

	// Create a child session with ToolCallID (simulates invoke sub-agent)
	s := &Session{
		ID:         "child-1",
		Title:      "Invoked Agent",
		ParentID:   "parent-1",
		ToolCallID: testToolCallID,
	}
	if err := store.CreateSession(s); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	// GetSession should return ToolCallID
	got, err := store.GetSession("child-1")
	if err != nil {
		t.Fatalf("GetSession: %v", err)
	}
	if got.ToolCallID != testToolCallID {
		t.Errorf("GetSession ToolCallID = %q, want %q", got.ToolCallID, testToolCallID)
	}

	// ListSessions should also return ToolCallID
	all, err := store.ListSessions()
	if err != nil {
		t.Fatalf("ListSessions: %v", err)
	}
	if len(all) != 1 {
		t.Fatalf("ListSessions returned %d, want 1", len(all))
	}
	if all[0].ToolCallID != testToolCallID {
		t.Errorf("ListSessions ToolCallID = %q, want %q", all[0].ToolCallID, testToolCallID)
	}

	// Session without ToolCallID should have empty string
	s2 := &Session{ID: "child-2", Title: "Task"}
	if err := store.CreateSession(s2); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}
	got2, err := store.GetSession("child-2")
	if err != nil {
		t.Fatalf("GetSession: %v", err)
	}
	if got2.ToolCallID != "" {
		t.Errorf("GetSession ToolCallID = %q, want empty", got2.ToolCallID)
	}
}

func TestListSessions(t *testing.T) {
	store := newTestStore(t)

	for i := 0; i < 3; i++ {
		s := &Session{ID: "sess-" + string(rune('a'+i)), Title: "Session"}
		if err := store.CreateSession(s); err != nil {
			t.Fatalf("CreateSession[%d]: %v", i, err)
		}
	}

	sessions, err := store.ListSessions()
	if err != nil {
		t.Fatalf("ListSessions: %v", err)
	}
	if len(sessions) != 3 {
		t.Errorf("len(sessions) = %d, want 3", len(sessions))
	}
}

func TestListSessionsOrderedByUpdatedAt(t *testing.T) {
	store := newTestStore(t)

	now := time.Now().UTC()

	// Create 3 sessions with explicit timestamps to control ordering
	s1 := &Session{ID: "sess-old", Title: "Old", CreatedAt: now.Add(-3 * time.Minute), UpdatedAt: now.Add(-3 * time.Minute)}
	s2 := &Session{ID: "sess-mid", Title: "Mid", CreatedAt: now.Add(-2 * time.Minute), UpdatedAt: now.Add(-2 * time.Minute)}
	s3 := &Session{ID: "sess-new", Title: "New", CreatedAt: now.Add(-1 * time.Minute), UpdatedAt: now.Add(-1 * time.Minute)}

	if err := store.CreateSession(s1); err != nil {
		t.Fatalf("CreateSession(s1): %v", err)
	}
	if err := store.CreateSession(s2); err != nil {
		t.Fatalf("CreateSession(s2): %v", err)
	}
	if err := store.CreateSession(s3); err != nil {
		t.Fatalf("CreateSession(s3): %v", err)
	}

	// Add a message to the oldest session — should bump it to the top
	if err := store.AddMessage(&Message{ID: "msg-bump", SessionID: "sess-old", Role: "user"}); err != nil {
		t.Fatalf("AddMessage: %v", err)
	}

	sessions, err := store.ListSessions()
	if err != nil {
		t.Fatalf("ListSessions: %v", err)
	}
	if len(sessions) != 3 {
		t.Fatalf("len = %d, want 3", len(sessions))
	}
	// sess-old should be first because its updated_at was bumped by AddMessage
	if sessions[0].ID != "sess-old" {
		t.Errorf("sessions[0].ID = %q, want %q", sessions[0].ID, "sess-old")
	}
}

func TestUpdateSession(t *testing.T) {
	store := newTestStore(t)

	s := &Session{ID: "sess-u", Title: "Old Title"}
	store.CreateSession(s)

	if err := store.UpdateSession("sess-u", "New Title"); err != nil {
		t.Fatalf("UpdateSession: %v", err)
	}

	got, _ := store.GetSession("sess-u")
	if got.Title != "New Title" {
		t.Errorf("Title = %q, want %q", got.Title, "New Title")
	}
}

func TestUpdateSessionNotFound(t *testing.T) {
	store := newTestStore(t)
	err := store.UpdateSession("nonexistent", "Title")
	if err == nil {
		t.Error("expected error for nonexistent session")
	}
}

func TestDeleteSession(t *testing.T) {
	store := newTestStore(t)

	s := &Session{ID: "sess-d", Title: "To Delete"}
	store.CreateSession(s)

	if err := store.DeleteSession("sess-d"); err != nil {
		t.Fatalf("DeleteSession: %v", err)
	}

	_, err := store.GetSession("sess-d")
	if err == nil {
		t.Error("expected error after deleting session")
	}
}

func TestDeleteSessionNotFound(t *testing.T) {
	store := newTestStore(t)
	err := store.DeleteSession("nonexistent")
	if err == nil {
		t.Error("expected error for nonexistent session")
	}
}

func TestDeleteSessionCascadesMessages(t *testing.T) {
	store := newTestStore(t)

	s := &Session{ID: testSessionCascade, Title: "Cascade"}
	store.CreateSession(s)

	m := &Message{ID: "msg-1", SessionID: testSessionCascade, Role: "user"}
	store.AddMessage(m)

	p := &Part{ID: "part-1", MessageID: "msg-1", SessionID: testSessionCascade, Type: "text", Text: "hello"}
	store.AddPart(p)

	if err := store.DeleteSession(testSessionCascade); err != nil {
		t.Fatal(err)
	}

	msgs, err := store.GetMessages(testSessionCascade)
	if err != nil {
		t.Fatalf("GetMessages: %v", err)
	}
	if len(msgs) != 0 {
		t.Errorf("expected 0 messages after cascade delete, got %d", len(msgs))
	}
}

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------

func TestAddAndGetMessages(t *testing.T) {
	store := newTestStore(t)

	s := &Session{ID: "sess-m", Title: "Messages"}
	store.CreateSession(s)

	m1 := &Message{ID: "msg-1", SessionID: "sess-m", Role: "user", CreatedAt: time.Now().UTC()}
	m2 := &Message{ID: "msg-2", SessionID: "sess-m", Role: testRoleAssistant, CreatedAt: time.Now().UTC().Add(time.Second)}
	store.AddMessage(m1)
	store.AddMessage(m2)

	msgs, err := store.GetMessages("sess-m")
	if err != nil {
		t.Fatalf("GetMessages: %v", err)
	}
	if len(msgs) != 2 {
		t.Fatalf("len(msgs) = %d, want 2", len(msgs))
	}
	if msgs[0].Role != "user" {
		t.Errorf("msgs[0].Role = %q, want %q", msgs[0].Role, "user")
	}
	if msgs[1].Role != testRoleAssistant {
		t.Errorf("msgs[1].Role = %q, want %q", msgs[1].Role, testRoleAssistant)
	}
}

func TestAddMessageTouchesSessionUpdatedAt(t *testing.T) {
	store := newTestStore(t)

	past := time.Now().UTC().Add(-5 * time.Minute)
	s := &Session{ID: "sess-touch", Title: "Touch", CreatedAt: past, UpdatedAt: past}
	if err := store.CreateSession(s); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	got, err := store.GetSession("sess-touch")
	if err != nil {
		t.Fatalf("GetSession: %v", err)
	}
	origUpdated := got.UpdatedAt

	m := &Message{ID: "msg-t1", SessionID: "sess-touch", Role: "user"}
	if err := store.AddMessage(m); err != nil {
		t.Fatalf("AddMessage: %v", err)
	}

	got, err = store.GetSession("sess-touch")
	if err != nil {
		t.Fatalf("GetSession after: %v", err)
	}
	if !got.UpdatedAt.After(origUpdated) {
		t.Errorf("UpdatedAt should have advanced: orig=%v, now=%v", origUpdated, got.UpdatedAt)
	}
}

func TestUpdateMessage(t *testing.T) {
	store := newTestStore(t)

	s := &Session{ID: "sess-mu", Title: "MsgUpdate"}
	store.CreateSession(s)

	m := &Message{ID: "msg-u", SessionID: "sess-mu", Role: testRoleAssistant}
	store.AddMessage(m)

	m.Finish = "stop"
	m.TokensInput = 100
	m.TokensOutput = 50
	if err := store.UpdateMessage(m); err != nil {
		t.Fatalf("UpdateMessage: %v", err)
	}

	msgs, _ := store.GetMessages("sess-mu")
	if len(msgs) != 1 {
		t.Fatalf("expected 1 message, got %d", len(msgs))
	}
	if msgs[0].Finish != "stop" {
		t.Errorf("Finish = %q, want %q", msgs[0].Finish, "stop")
	}
	if msgs[0].TokensInput != 100 {
		t.Errorf("TokensInput = %d, want 100", msgs[0].TokensInput)
	}
}

// ---------------------------------------------------------------------------
// Parts
// ---------------------------------------------------------------------------

func TestAddAndGetParts(t *testing.T) {
	store := newTestStore(t)

	s := &Session{ID: "sess-p", Title: "Parts"}
	store.CreateSession(s)
	m := &Message{ID: "msg-p", SessionID: "sess-p", Role: testRoleAssistant}
	store.AddMessage(m)

	p1 := &Part{ID: "part-1", MessageID: "msg-p", SessionID: "sess-p", Type: "text", Text: "Hello", SortOrder: 0}
	p2 := &Part{ID: "part-2", MessageID: "msg-p", SessionID: "sess-p", Type: "tool", ToolName: "bash", ToolStatus: "running", ToolInput: `{"command":"ls"}`, SortOrder: 1}
	store.AddPart(p1)
	store.AddPart(p2)

	parts, err := store.GetParts("msg-p")
	if err != nil {
		t.Fatalf("GetParts: %v", err)
	}
	if len(parts) != 2 {
		t.Fatalf("len(parts) = %d, want 2", len(parts))
	}
	if parts[0].Type != "text" {
		t.Errorf("parts[0].Type = %q, want %q", parts[0].Type, "text")
	}
	if parts[1].ToolName != "bash" {
		t.Errorf("parts[1].ToolName = %q, want %q", parts[1].ToolName, "bash")
	}
}

func TestGetSessionParts(t *testing.T) {
	store := newTestStore(t)

	s := &Session{ID: testSessionSP, Title: "SessionParts"}
	store.CreateSession(s)
	m1 := &Message{ID: "msg-sp1", SessionID: testSessionSP, Role: "user"}
	m2 := &Message{ID: "msg-sp2", SessionID: testSessionSP, Role: testRoleAssistant}
	store.AddMessage(m1)
	store.AddMessage(m2)

	if err := store.AddPart(&Part{ID: "p1", MessageID: "msg-sp1", SessionID: testSessionSP, Type: "text", Text: "hi"}); err != nil {
		t.Fatal(err)
	}
	if err := store.AddPart(&Part{ID: "p2", MessageID: "msg-sp2", SessionID: testSessionSP, Type: "text", Text: "hello"}); err != nil {
		t.Fatal(err)
	}

	parts, err := store.GetSessionParts(testSessionSP)
	if err != nil {
		t.Fatalf("GetSessionParts: %v", err)
	}
	if len(parts) != 2 {
		t.Errorf("len(parts) = %d, want 2", len(parts))
	}
}

func TestUpdatePart(t *testing.T) {
	store := newTestStore(t)

	s := &Session{ID: "sess-pu", Title: "PartUpdate"}
	store.CreateSession(s)
	m := &Message{ID: "msg-pu", SessionID: "sess-pu", Role: testRoleAssistant}
	store.AddMessage(m)

	p := &Part{ID: "part-u", MessageID: "msg-pu", SessionID: "sess-pu", Type: "tool", ToolName: "bash", ToolStatus: "running"}
	store.AddPart(p)

	p.ToolStatus = "completed"
	p.ToolOutput = "file1.txt\nfile2.txt"
	if err := store.UpdatePart(p); err != nil {
		t.Fatalf("UpdatePart: %v", err)
	}

	parts, _ := store.GetParts("msg-pu")
	if parts[0].ToolStatus != "completed" {
		t.Errorf("ToolStatus = %q, want %q", parts[0].ToolStatus, "completed")
	}
	if parts[0].ToolOutput != "file1.txt\nfile2.txt" {
		t.Errorf("ToolOutput mismatch")
	}
}

// ---------------------------------------------------------------------------
// Todos
// ---------------------------------------------------------------------------

func TestSetAndGetTodos(t *testing.T) {
	store := newTestStore(t)

	s := &Session{ID: "sess-t", Title: "Todos"}
	store.CreateSession(s)

	todos := []*Todo{
		{ID: "todo-1", Content: "First task", Status: "pending", Priority: "high"},
		{ID: "todo-2", Content: "Second task", Status: "in_progress", Priority: "medium"},
	}

	if err := store.SetTodos("sess-t", todos); err != nil {
		t.Fatalf("SetTodos: %v", err)
	}

	got, err := store.GetTodos("sess-t")
	if err != nil {
		t.Fatalf("GetTodos: %v", err)
	}
	if len(got) != 2 {
		t.Fatalf("len(todos) = %d, want 2", len(got))
	}
	if got[0].Content != "First task" {
		t.Errorf("todos[0].Content = %q, want %q", got[0].Content, "First task")
	}
	if got[1].Status != "in_progress" {
		t.Errorf("todos[1].Status = %q, want %q", got[1].Status, "in_progress")
	}
}

func TestSetTodosReplacesExisting(t *testing.T) {
	store := newTestStore(t)

	s := &Session{ID: "sess-tr", Title: "TodoReplace"}
	store.CreateSession(s)

	store.SetTodos("sess-tr", []*Todo{
		{ID: "old-1", Content: "Old task", Status: "pending", Priority: "low"},
	})

	store.SetTodos("sess-tr", []*Todo{
		{ID: "new-1", Content: "New task", Status: "completed", Priority: "high"},
	})

	got, _ := store.GetTodos("sess-tr")
	if len(got) != 1 {
		t.Fatalf("len(todos) = %d, want 1", len(got))
	}
	if got[0].ID != "new-1" {
		t.Errorf("todo ID = %q, want %q", got[0].ID, "new-1")
	}
}

func TestSetTodosCrossSessionSameID(t *testing.T) {
	store := newTestStore(t)

	store.CreateSession(&Session{ID: "sess-a", Title: "Session A"})
	store.CreateSession(&Session{ID: "sess-b", Title: "Session B"})

	// Session A inserts todo with id "1"
	if err := store.SetTodos("sess-a", []*Todo{
		{ID: "1", Content: "Task from A", Status: "pending", Priority: "high"},
	}); err != nil {
		t.Fatalf("SetTodos sess-a: %v", err)
	}

	// Session B inserts todo with same id "1" — must not collide
	if err := store.SetTodos("sess-b", []*Todo{
		{ID: "1", Content: "Task from B", Status: "in_progress", Priority: "medium"},
	}); err != nil {
		t.Fatalf("SetTodos sess-b should not fail: %v", err)
	}

	gotA, _ := store.GetTodos("sess-a")
	gotB, _ := store.GetTodos("sess-b")

	if len(gotA) != 1 || gotA[0].Content != "Task from A" {
		t.Errorf("sess-a: got %+v, want 1 todo 'Task from A'", gotA)
	}
	if len(gotB) != 1 || gotB[0].Content != "Task from B" {
		t.Errorf("sess-b: got %+v, want 1 todo 'Task from B'", gotB)
	}
}

// ---------------------------------------------------------------------------
// Store opening
// ---------------------------------------------------------------------------

func TestNewSQLiteStoreCreatesFile(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "new.db")

	store, err := NewSQLiteStore(dbPath)
	if err != nil {
		t.Fatalf("NewSQLiteStore: %v", err)
	}
	defer store.Close()

	if _, err := os.Stat(dbPath); os.IsNotExist(err) {
		t.Error("database file should have been created")
	}
}

// ---------------------------------------------------------------------------
// Pagination: GetMessagesPage, CountMessages, GetPartsForMessages
// ---------------------------------------------------------------------------

// seedPaginationData creates a session with N messages, each having a part,
// with sequential timestamps spaced 1 second apart.
func seedPaginationData(t *testing.T, store Store, sessionID string, count int) []*Message {
	t.Helper()
	s := &Session{ID: sessionID, Title: "Pagination Test"}
	if err := store.CreateSession(s); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}
	base := time.Date(2025, 6, 1, 12, 0, 0, 0, time.UTC)
	msgs := make([]*Message, count)
	for i := 0; i < count; i++ {
		role := "user"
		if i%2 == 1 {
			role = testRoleAssistant
		}
		iStr := fmt.Sprintf("%d", i)
		m := &Message{
			ID:        sessionID + "-msg-" + iStr,
			SessionID: sessionID,
			Role:      role,
			CreatedAt: base.Add(time.Duration(i) * time.Second),
		}
		if err := store.AddMessage(m); err != nil {
			t.Fatalf("AddMessage[%d]: %v", i, err)
		}
		p := &Part{
			ID:        sessionID + "-part-" + iStr,
			MessageID: m.ID,
			SessionID: sessionID,
			Type:      "text",
			Text:      "Message " + iStr,
			SortOrder: 0,
		}
		if err := store.AddPart(p); err != nil {
			t.Fatalf("AddPart[%d]: %v", i, err)
		}
		msgs[i] = m
	}
	return msgs
}

func TestCountMessages(t *testing.T) {
	store := newTestStore(t)

	t.Run("sessão vazia retorna zero", func(t *testing.T) {
		s := &Session{ID: "empty", Title: "Empty"}
		if err := store.CreateSession(s); err != nil {
			t.Fatalf("CreateSession: %v", err)
		}
		count, err := store.CountMessages("empty")
		if err != nil {
			t.Fatalf("CountMessages: %v", err)
		}
		if count != 0 {
			t.Errorf("count = %d, want 0", count)
		}
	})

	t.Run("conta mensagens corretamente", func(t *testing.T) {
		seedPaginationData(t, store, "count-5", 5)
		count, err := store.CountMessages("count-5")
		if err != nil {
			t.Fatalf("CountMessages: %v", err)
		}
		if count != 5 {
			t.Errorf("count = %d, want 5", count)
		}
	})

	t.Run("sessão inexistente retorna zero", func(t *testing.T) {
		count, err := store.CountMessages("nonexistent")
		if err != nil {
			t.Fatalf("CountMessages: %v", err)
		}
		if count != 0 {
			t.Errorf("count = %d, want 0", count)
		}
	})
}

func TestGetMessagesPage(t *testing.T) {
	store := newTestStore(t)
	msgs := seedPaginationData(t, store, testPageSession, 10)
	// msgs[0] é a mais antiga, msgs[9] a mais recente

	t.Run("primeira página sem cursor retorna as mais recentes", func(t *testing.T) {
		page, err := store.GetMessagesPage(MessagePageRequest{
			SessionID: testPageSession,
			Limit:     5,
		})
		if err != nil {
			t.Fatalf("GetMessagesPage: %v", err)
		}
		if len(page.Messages) != 5 {
			t.Fatalf("len = %d, want 5", len(page.Messages))
		}
		// Deve retornar msgs[5..9] em ordem cronológica (ASC)
		if page.Messages[0].ID != msgs[5].ID {
			t.Errorf("first msg = %q, want %q", page.Messages[0].ID, msgs[5].ID)
		}
		if page.Messages[4].ID != msgs[9].ID {
			t.Errorf("last msg = %q, want %q", page.Messages[4].ID, msgs[9].ID)
		}
		if !page.HasMore {
			t.Error("HasMore should be true (10 msgs, limit 5)")
		}
		if page.NextCursor == "" {
			t.Error("NextCursor should not be empty when HasMore is true")
		}
		if page.Total != 10 {
			t.Errorf("Total = %d, want 10", page.Total)
		}
	})

	t.Run("segunda página via cursor retorna as mais antigas", func(t *testing.T) {
		// Primeira página
		firstPage, _ := store.GetMessagesPage(MessagePageRequest{
			SessionID: testPageSession,
			Limit:     5,
		})

		// Parsear o cursor
		cursor := firstPage.NextCursor
		cursorTime, cursorID := parseCursor(t, cursor)

		secondPage, err := store.GetMessagesPage(MessagePageRequest{
			SessionID:  testPageSession,
			Limit:      5,
			BeforeTime: &cursorTime,
			BeforeID:   cursorID,
		})
		if err != nil {
			t.Fatalf("GetMessagesPage (page 2): %v", err)
		}
		if len(secondPage.Messages) != 5 {
			t.Fatalf("len = %d, want 5", len(secondPage.Messages))
		}
		// Deve retornar msgs[0..4]
		if secondPage.Messages[0].ID != msgs[0].ID {
			t.Errorf("first msg = %q, want %q", secondPage.Messages[0].ID, msgs[0].ID)
		}
		if secondPage.Messages[4].ID != msgs[4].ID {
			t.Errorf("last msg = %q, want %q", secondPage.Messages[4].ID, msgs[4].ID)
		}
		if secondPage.HasMore {
			t.Error("HasMore should be false (no more messages)")
		}
		if secondPage.NextCursor != "" {
			t.Errorf("NextCursor should be empty, got %q", secondPage.NextCursor)
		}
	})

	t.Run("limit maior que total retorna tudo", func(t *testing.T) {
		page, err := store.GetMessagesPage(MessagePageRequest{
			SessionID: testPageSession,
			Limit:     100,
		})
		if err != nil {
			t.Fatalf("GetMessagesPage: %v", err)
		}
		if len(page.Messages) != 10 {
			t.Fatalf("len = %d, want 10", len(page.Messages))
		}
		if page.HasMore {
			t.Error("HasMore should be false")
		}
		// Verify chronological order (ASC)
		for i := 1; i < len(page.Messages); i++ {
			if page.Messages[i].CreatedAt.Before(page.Messages[i-1].CreatedAt) {
				t.Errorf("messages not in chronological order at index %d", i)
			}
		}
	})

	t.Run("limite default quando limit é zero", func(t *testing.T) {
		page, err := store.GetMessagesPage(MessagePageRequest{
			SessionID: testPageSession,
			Limit:     0,
		})
		if err != nil {
			t.Fatalf("GetMessagesPage: %v", err)
		}
		// Default limit is 50, and we only have 10 messages
		if len(page.Messages) != 10 {
			t.Fatalf("len = %d, want 10", len(page.Messages))
		}
	})

	t.Run("sessão sem mensagens", func(t *testing.T) {
		emptyS := &Session{ID: "empty-page", Title: "Empty"}
		if err := store.CreateSession(emptyS); err != nil {
			t.Fatalf("CreateSession: %v", err)
		}

		page, err := store.GetMessagesPage(MessagePageRequest{
			SessionID: "empty-page",
			Limit:     10,
		})
		if err != nil {
			t.Fatalf("GetMessagesPage: %v", err)
		}
		if len(page.Messages) != 0 {
			t.Errorf("len = %d, want 0", len(page.Messages))
		}
		if page.HasMore {
			t.Error("HasMore should be false")
		}
		if page.Total != 0 {
			t.Errorf("Total = %d, want 0", page.Total)
		}
	})

	t.Run("limit 1 retorna apenas a mensagem mais recente", func(t *testing.T) {
		page, err := store.GetMessagesPage(MessagePageRequest{
			SessionID: testPageSession,
			Limit:     1,
		})
		if err != nil {
			t.Fatalf("GetMessagesPage: %v", err)
		}
		if len(page.Messages) != 1 {
			t.Fatalf("len = %d, want 1", len(page.Messages))
		}
		if page.Messages[0].ID != msgs[9].ID {
			t.Errorf("msg = %q, want %q (most recent)", page.Messages[0].ID, msgs[9].ID)
		}
		if !page.HasMore {
			t.Error("HasMore should be true")
		}
	})

	t.Run("percorre todas as páginas sem perder mensagens", func(t *testing.T) {
		var allIDs []string
		var req = MessagePageRequest{SessionID: testPageSession, Limit: 3}

		for {
			page, err := store.GetMessagesPage(req)
			if err != nil {
				t.Fatalf("GetMessagesPage: %v", err)
			}
			for _, m := range page.Messages {
				allIDs = append(allIDs, m.ID)
			}
			if !page.HasMore {
				break
			}
			cursorTime, cursorID := parseCursor(t, page.NextCursor)
			req.BeforeTime = &cursorTime
			req.BeforeID = cursorID
		}

		if len(allIDs) != 10 {
			t.Fatalf("total IDs collected = %d, want 10", len(allIDs))
		}

		// Check each original message is present exactly once
		seen := make(map[string]int)
		for _, id := range allIDs {
			seen[id]++
		}
		for _, m := range msgs {
			if seen[m.ID] != 1 {
				t.Errorf("message %q appeared %d times, want 1", m.ID, seen[m.ID])
			}
		}
	})
}

func TestGetMessagesPageTimestampCollision(t *testing.T) {
	store := newTestStore(t)

	s := &Session{ID: "ts-collision", Title: "Collision"}
	if err := store.CreateSession(s); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	// Create 5 messages with the SAME timestamp but different IDs
	sameTime := time.Date(2025, 6, 1, 12, 0, 0, 0, time.UTC)
	for i := 0; i < 5; i++ {
		m := &Message{
			ID:        "col-msg-" + string(rune('a'+i)),
			SessionID: "ts-collision",
			Role:      "user",
			CreatedAt: sameTime,
		}
		if err := store.AddMessage(m); err != nil {
			t.Fatalf("AddMessage[%d]: %v", i, err)
		}
	}

	// Fetch page of 3 — should get 3 messages
	page, err := store.GetMessagesPage(MessagePageRequest{
		SessionID: "ts-collision",
		Limit:     3,
	})
	if err != nil {
		t.Fatalf("GetMessagesPage: %v", err)
	}
	if len(page.Messages) != 3 {
		t.Fatalf("len = %d, want 3", len(page.Messages))
	}
	if !page.HasMore {
		t.Error("HasMore should be true")
	}

	// Second page using cursor
	cursorTime, cursorID := parseCursor(t, page.NextCursor)
	page2, err := store.GetMessagesPage(MessagePageRequest{
		SessionID:  "ts-collision",
		Limit:      3,
		BeforeTime: &cursorTime,
		BeforeID:   cursorID,
	})
	if err != nil {
		t.Fatalf("GetMessagesPage page 2: %v", err)
	}
	if len(page2.Messages) != 2 {
		t.Fatalf("len page2 = %d, want 2", len(page2.Messages))
	}
	if page2.HasMore {
		t.Error("HasMore should be false")
	}

	// Ensure no duplicates across pages
	seen := make(map[string]bool)
	for _, m := range page.Messages {
		if seen[m.ID] {
			t.Errorf("duplicate ID %q in page 1", m.ID)
		}
		seen[m.ID] = true
	}
	for _, m := range page2.Messages {
		if seen[m.ID] {
			t.Errorf("duplicate ID %q in page 2", m.ID)
		}
		seen[m.ID] = true
	}
	if len(seen) != 5 {
		t.Errorf("total unique messages = %d, want 5", len(seen))
	}
}

func TestGetPartsForMessages(t *testing.T) {
	store := newTestStore(t)
	seedPaginationData(t, store, "parts-sess", 5)

	t.Run("retorna parts apenas das mensagens solicitadas", func(t *testing.T) {
		// Request parts for messages 0 and 2 only
		parts, err := store.GetPartsForMessages([]string{
			"parts-sess-msg-0",
			"parts-sess-msg-2",
		})
		if err != nil {
			t.Fatalf("GetPartsForMessages: %v", err)
		}
		if len(parts) != 2 {
			t.Fatalf("len = %d, want 2", len(parts))
		}
	})

	t.Run("lista vazia retorna nil", func(t *testing.T) {
		parts, err := store.GetPartsForMessages([]string{})
		if err != nil {
			t.Fatalf("GetPartsForMessages: %v", err)
		}
		if parts != nil {
			t.Errorf("expected nil, got %d parts", len(parts))
		}
	})

	t.Run("IDs inexistentes retornam vazio", func(t *testing.T) {
		parts, err := store.GetPartsForMessages([]string{"nonexistent-1", "nonexistent-2"})
		if err != nil {
			t.Fatalf("GetPartsForMessages: %v", err)
		}
		if len(parts) != 0 {
			t.Errorf("len = %d, want 0", len(parts))
		}
	})

	t.Run("retorna todas as parts de uma mensagem com múltiplas parts", func(t *testing.T) {
		// Add extra parts to an existing message
		if err := store.AddPart(&Part{
			ID:        "extra-part-1",
			MessageID: "parts-sess-msg-0",
			SessionID: "parts-sess",
			Type:      "tool",
			ToolName:  "bash",
			SortOrder: 1,
		}); err != nil {
			t.Fatal(err)
		}
		if err := store.AddPart(&Part{
			ID:        "extra-part-2",
			MessageID: "parts-sess-msg-0",
			SessionID: "parts-sess",
			Type:      "tool",
			ToolName:  "read",
			SortOrder: 2,
		}); err != nil {
			t.Fatal(err)
		}

		parts, err := store.GetPartsForMessages([]string{"parts-sess-msg-0"})
		if err != nil {
			t.Fatalf("GetPartsForMessages: %v", err)
		}
		if len(parts) != 3 { // 1 original + 2 extras
			t.Fatalf("len = %d, want 3", len(parts))
		}
		// Verify sort order
		for i := 1; i < len(parts); i++ {
			if parts[i].SortOrder < parts[i-1].SortOrder {
				t.Errorf("parts not sorted by sort_order at index %d", i)
			}
		}
	})
}

// ---------------------------------------------------------------------------
// Message ProviderID persistence
// ---------------------------------------------------------------------------

func TestMessageProviderID(t *testing.T) {
	store := newTestStore(t)

	s := &Session{ID: testSessionPID, Title: "ProviderID Test"}
	if err := store.CreateSession(s); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	t.Run("AddMessage persists ProviderID and ModelID", func(t *testing.T) {
		m := &Message{
			ID:         "msg-pid-1",
			SessionID:  testSessionPID,
			Role:       testRoleAssistant,
			ProviderID: testProviderAnthropic,
			ModelID:    "claude-sonnet-4-20250514",
			CreatedAt:  time.Now().UTC(),
		}
		if err := store.AddMessage(m); err != nil {
			t.Fatalf("AddMessage: %v", err)
		}

		msgs, err := store.GetMessages(testSessionPID)
		if err != nil {
			t.Fatalf("GetMessages: %v", err)
		}
		if len(msgs) != 1 {
			t.Fatalf("expected 1 message, got %d", len(msgs))
		}
		if msgs[0].ProviderID != testProviderAnthropic {
			t.Errorf("ProviderID = %q, want %q", msgs[0].ProviderID, testProviderAnthropic)
		}
		if msgs[0].ModelID != "claude-sonnet-4-20250514" {
			t.Errorf("ModelID = %q, want %q", msgs[0].ModelID, "claude-sonnet-4-20250514")
		}
	})

	t.Run("UpdateMessage preserves and changes ProviderID", func(t *testing.T) {
		// First verify the original ProviderID
		msgs, _ := store.GetMessages(testSessionPID)
		if msgs[0].ProviderID != testProviderAnthropic {
			t.Fatalf("precondition: ProviderID = %q, want %q", msgs[0].ProviderID, testProviderAnthropic)
		}

		// Update message with a different ProviderID
		msgs[0].ProviderID = testProviderOpenAI
		msgs[0].ModelID = testModelGPT4o
		msgs[0].Finish = "stop"
		msgs[0].TokensInput = 200
		msgs[0].TokensOutput = 100
		if err := store.UpdateMessage(msgs[0]); err != nil {
			t.Fatalf("UpdateMessage: %v", err)
		}

		// Retrieve and verify
		updated, err := store.GetMessages(testSessionPID)
		if err != nil {
			t.Fatalf("GetMessages: %v", err)
		}
		if updated[0].ProviderID != testProviderOpenAI {
			t.Errorf("ProviderID after update = %q, want %q", updated[0].ProviderID, testProviderOpenAI)
		}
		if updated[0].ModelID != testModelGPT4o {
			t.Errorf("ModelID after update = %q, want %q", updated[0].ModelID, testModelGPT4o)
		}
		if updated[0].Finish != "stop" {
			t.Errorf("Finish = %q, want %q", updated[0].Finish, "stop")
		}
	})

	t.Run("GetMessagesPage returns ProviderID", func(t *testing.T) {
		// Add a second message with a different provider
		m2 := &Message{
			ID:         "msg-pid-2",
			SessionID:  testSessionPID,
			Role:       testRoleAssistant,
			ProviderID: "github-copilot",
			ModelID:    "gpt-4.1",
			CreatedAt:  time.Now().UTC().Add(time.Second),
		}
		if err := store.AddMessage(m2); err != nil {
			t.Fatalf("AddMessage: %v", err)
		}

		page, err := store.GetMessagesPage(MessagePageRequest{
			SessionID: testSessionPID,
			Limit:     10,
		})
		if err != nil {
			t.Fatalf("GetMessagesPage: %v", err)
		}
		if len(page.Messages) != 2 {
			t.Fatalf("expected 2 messages, got %d", len(page.Messages))
		}

		// Messages should be in chronological order (ASC)
		// First: msg-pid-1 (updated to openai)
		if page.Messages[0].ProviderID != testProviderOpenAI {
			t.Errorf("page msg[0].ProviderID = %q, want %q", page.Messages[0].ProviderID, testProviderOpenAI)
		}
		if page.Messages[0].ModelID != testModelGPT4o {
			t.Errorf("page msg[0].ModelID = %q, want %q", page.Messages[0].ModelID, testModelGPT4o)
		}
		// Second: msg-pid-2 (github-copilot)
		if page.Messages[1].ProviderID != "github-copilot" {
			t.Errorf("page msg[1].ProviderID = %q, want %q", page.Messages[1].ProviderID, "github-copilot")
		}
		if page.Messages[1].ModelID != "gpt-4.1" {
			t.Errorf("page msg[1].ModelID = %q, want %q", page.Messages[1].ModelID, "gpt-4.1")
		}
	})

	t.Run("empty ProviderID is valid", func(t *testing.T) {
		m := &Message{
			ID:        "msg-pid-empty",
			SessionID: testSessionPID,
			Role:      "user",
			CreatedAt: time.Now().UTC().Add(2 * time.Second),
		}
		if err := store.AddMessage(m); err != nil {
			t.Fatalf("AddMessage: %v", err)
		}

		msgs, _ := store.GetMessages(testSessionPID)
		var found *Message
		for _, msg := range msgs {
			if msg.ID == "msg-pid-empty" {
				found = msg
				break
			}
		}
		if found == nil {
			t.Fatal("msg-pid-empty not found")
		}
		if found.ProviderID != "" {
			t.Errorf("ProviderID = %q, want empty", found.ProviderID)
		}
		if found.ModelID != "" {
			t.Errorf("ModelID = %q, want empty", found.ModelID)
		}
	})
}

// parseCursor splits a "time|id" cursor into its components.
func parseCursor(t *testing.T, cursor string) (time.Time, string) {
	t.Helper()
	parts := splitCursor(cursor)
	if len(parts) != 2 {
		t.Fatalf("invalid cursor format: %q (expected 'time|id')", cursor)
	}
	ct, err := time.Parse(time.RFC3339Nano, parts[0])
	if err != nil {
		t.Fatalf("invalid cursor time: %v", err)
	}
	return ct, parts[1]
}

// splitCursor splits cursor on the first "|".
func splitCursor(cursor string) []string {
	idx := 0
	for i, c := range cursor {
		if c == '|' {
			return []string{cursor[:i], cursor[i+1:]}
		}
		idx = i
	}
	_ = idx
	return []string{cursor}
}

// ---------------------------------------------------------------------------
// Agents
// ---------------------------------------------------------------------------

func TestCreateAndGetAgent(t *testing.T) {
	store := newTestStore(t)

	a := &Agent{
		ID:         "agent-1",
		Name:       "Code Reviewer",
		Role:       "Senior Engineer",
		Emoji:      "🔍",
		Tone:       "tecnico",
		Behavior:   "Review code carefully",
		SkillSlugs: []string{"code-review", "testing"},
	}
	if err := store.CreateAgent(a); err != nil {
		t.Fatalf("CreateAgent: %v", err)
	}

	got, err := store.GetAgent("agent-1")
	if err != nil {
		t.Fatalf("GetAgent: %v", err)
	}
	if got.Name != "Code Reviewer" {
		t.Errorf("Name = %q, want %q", got.Name, "Code Reviewer")
	}
	if got.Role != "Senior Engineer" {
		t.Errorf("Role = %q, want %q", got.Role, "Senior Engineer")
	}
	if got.Emoji != "🔍" {
		t.Errorf("Emoji = %q, want %q", got.Emoji, "🔍")
	}
	if got.Tone != "tecnico" {
		t.Errorf("Tone = %q, want %q", got.Tone, "tecnico")
	}
	if len(got.SkillSlugs) != 2 || got.SkillSlugs[0] != "code-review" || got.SkillSlugs[1] != "testing" {
		t.Errorf("SkillSlugs = %v, want [code-review testing]", got.SkillSlugs)
	}
	if got.MemoryPolicy != "full" {
		t.Errorf("MemoryPolicy = %q, want %q", got.MemoryPolicy, "full")
	}
	if got.Archived {
		t.Error("Archived should be false")
	}
}

func TestGetAgentNotFound(t *testing.T) {
	store := newTestStore(t)

	_, err := store.GetAgent("nonexistent")
	if err == nil {
		t.Fatal("expected error for nonexistent agent")
	}
}

func TestListAgents(t *testing.T) {
	store := newTestStore(t)

	agents := []*Agent{
		{ID: "a1", Name: "Agent 1"},
		{ID: "a2", Name: "Agent 2"},
		{ID: "a3", Name: "Agent 3"},
	}
	for _, a := range agents {
		if err := store.CreateAgent(a); err != nil {
			t.Fatalf("CreateAgent %s: %v", a.ID, err)
		}
	}

	// Archive one
	if err := store.DeleteAgent("a2"); err != nil {
		t.Fatalf("DeleteAgent: %v", err)
	}

	t.Run("exclude archived", func(t *testing.T) {
		list, err := store.ListAgents(false)
		if err != nil {
			t.Fatalf("ListAgents: %v", err)
		}
		if len(list) != 2 {
			t.Fatalf("len = %d, want 2", len(list))
		}
		for _, a := range list {
			if a.ID == "a2" {
				t.Error("archived agent a2 should not appear")
			}
		}
	})

	t.Run("include archived flag does not resurrect deleted", func(t *testing.T) {
		// After hard-delete, even includeArchived=true should not return the deleted agent.
		list, err := store.ListAgents(true)
		if err != nil {
			t.Fatalf("ListAgents: %v", err)
		}
		if len(list) != 2 {
			t.Fatalf("len = %d, want 2", len(list))
		}
	})
}

func TestUpdateAgent(t *testing.T) {
	store := newTestStore(t)

	a := &Agent{ID: "agent-u", Name: "Original", Role: "Dev", Tone: "equilibrado"}
	if err := store.CreateAgent(a); err != nil {
		t.Fatalf("CreateAgent: %v", err)
	}

	// Partial update: only name and tone
	if err := store.UpdateAgent("agent-u", map[string]interface{}{
		"name": "Updated Name",
		"tone": testAgentCriativo,
	}); err != nil {
		t.Fatalf("UpdateAgent: %v", err)
	}

	got, err := store.GetAgent("agent-u")
	if err != nil {
		t.Fatalf("GetAgent: %v", err)
	}
	if got.Name != "Updated Name" {
		t.Errorf("Name = %q, want %q", got.Name, "Updated Name")
	}
	if got.Tone != testAgentCriativo {
		t.Errorf("Tone = %q, want %q", got.Tone, testAgentCriativo)
	}
	// Role should be unchanged
	if got.Role != "Dev" {
		t.Errorf("Role = %q, want %q (unchanged)", got.Role, "Dev")
	}
}

func TestUpdateAgentNotFound(t *testing.T) {
	store := newTestStore(t)

	err := store.UpdateAgent("nonexistent", map[string]interface{}{"name": "X"})
	if err == nil {
		t.Fatal("expected error for nonexistent agent")
	}
}

func TestDeleteAgent(t *testing.T) {
	store := newTestStore(t)

	a := &Agent{ID: "agent-del", Name: "To Delete"}
	if err := store.CreateAgent(a); err != nil {
		t.Fatalf("CreateAgent: %v", err)
	}

	if err := store.DeleteAgent("agent-del"); err != nil {
		t.Fatalf("DeleteAgent: %v", err)
	}

	// GetAgent should now return not-found error (hard delete).
	if _, err := store.GetAgent("agent-del"); err == nil {
		t.Error("GetAgent should fail after DeleteAgent")
	}
}

func TestDeleteAgentNotFound(t *testing.T) {
	store := newTestStore(t)

	err := store.DeleteAgent("nonexistent")
	if err == nil {
		t.Fatal("expected error for nonexistent agent")
	}
}

// ---------------------------------------------------------------------------
// Session-Agent Pivot
// ---------------------------------------------------------------------------

func TestAddAndGetSessionAgents(t *testing.T) {
	store := newTestStore(t)

	// Create prerequisite session and agent
	if err := store.CreateSession(&Session{ID: "sess-sa1", Title: "SA Test"}); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}
	if err := store.CreateAgent(&Agent{ID: "agent-sa1", Name: "SA Agent"}); err != nil {
		t.Fatalf("CreateAgent: %v", err)
	}

	if err := store.AddAgentToSession("sess-sa1", "agent-sa1", "primary"); err != nil {
		t.Fatalf("AddAgentToSession: %v", err)
	}

	agents, err := store.GetSessionAgents("sess-sa1")
	if err != nil {
		t.Fatalf("GetSessionAgents: %v", err)
	}
	if len(agents) != 1 {
		t.Fatalf("len = %d, want 1", len(agents))
	}
	if agents[0].AgentID != "agent-sa1" {
		t.Errorf("AgentID = %q, want %q", agents[0].AgentID, "agent-sa1")
	}
	if agents[0].Role != "primary" {
		t.Errorf("Role = %q, want %q", agents[0].Role, "primary")
	}
}

func TestAddMultipleAgentsToSession(t *testing.T) {
	// Wave 1 allows this at DB level (app-level enforcement is Wave 3)
	store := newTestStore(t)

	if err := store.CreateSession(&Session{ID: "sess-multi", Title: "Multi"}); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}
	if err := store.CreateAgent(&Agent{ID: "ag1", Name: "Agent 1"}); err != nil {
		t.Fatalf("CreateAgent: %v", err)
	}
	if err := store.CreateAgent(&Agent{ID: "ag2", Name: "Agent 2"}); err != nil {
		t.Fatalf("CreateAgent: %v", err)
	}

	if err := store.AddAgentToSession("sess-multi", "ag1", "primary"); err != nil {
		t.Fatalf("AddAgentToSession ag1: %v", err)
	}
	if err := store.AddAgentToSession("sess-multi", "ag2", "secondary"); err != nil {
		t.Fatalf("AddAgentToSession ag2: %v", err)
	}

	agents, err := store.GetSessionAgents("sess-multi")
	if err != nil {
		t.Fatalf("GetSessionAgents: %v", err)
	}
	if len(agents) != 2 {
		t.Fatalf("len = %d, want 2", len(agents))
	}
}

func TestRemoveAgentFromSession(t *testing.T) {
	store := newTestStore(t)

	if err := store.CreateSession(&Session{ID: "sess-rm", Title: "Remove"}); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}
	if err := store.CreateAgent(&Agent{ID: "ag-rm", Name: "To Remove"}); err != nil {
		t.Fatalf("CreateAgent: %v", err)
	}
	if err := store.AddAgentToSession("sess-rm", "ag-rm", "primary"); err != nil {
		t.Fatalf("AddAgentToSession: %v", err)
	}

	if err := store.RemoveAgentFromSession("sess-rm", "ag-rm"); err != nil {
		t.Fatalf("RemoveAgentFromSession: %v", err)
	}

	agents, err := store.GetSessionAgents("sess-rm")
	if err != nil {
		t.Fatalf("GetSessionAgents: %v", err)
	}
	if len(agents) != 0 {
		t.Fatalf("len = %d, want 0 after remove", len(agents))
	}
}

func TestGetSessionAgentsEmpty(t *testing.T) {
	store := newTestStore(t)

	if err := store.CreateSession(&Session{ID: "sess-empty", Title: "Empty"}); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	agents, err := store.GetSessionAgents("sess-empty")
	if err != nil {
		t.Fatalf("GetSessionAgents: %v", err)
	}
	if len(agents) != 0 {
		t.Fatalf("len = %d, want 0", len(agents))
	}
}

// ---------------------------------------------------------------------------
// Message AgentID
// ---------------------------------------------------------------------------

func TestMessageAgentID(t *testing.T) {
	store := newTestStore(t)

	if err := store.CreateSession(&Session{ID: "sess-agid", Title: "AgentID Test"}); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	// Message with agent_id
	m1 := &Message{
		ID:        "msg-1",
		SessionID: "sess-agid",
		Role:      testRoleAssistant,
		Agent:     "build",
		AgentID:   "agent-123",
	}
	if err := store.AddMessage(m1); err != nil {
		t.Fatalf("AddMessage: %v", err)
	}

	// Message without agent_id
	m2 := &Message{
		ID:        "msg-2",
		SessionID: "sess-agid",
		Role:      "user",
	}
	if err := store.AddMessage(m2); err != nil {
		t.Fatalf("AddMessage: %v", err)
	}

	msgs, err := store.GetMessages("sess-agid")
	if err != nil {
		t.Fatalf("GetMessages: %v", err)
	}
	if len(msgs) != 2 {
		t.Fatalf("len = %d, want 2", len(msgs))
	}

	if msgs[0].AgentID != "agent-123" {
		t.Errorf("msg[0].AgentID = %q, want %q", msgs[0].AgentID, "agent-123")
	}
	if msgs[0].Agent != "build" {
		t.Errorf("msg[0].Agent = %q, want %q (mode flag preserved)", msgs[0].Agent, "build")
	}
	if msgs[1].AgentID != "" {
		t.Errorf("msg[1].AgentID = %q, want empty", msgs[1].AgentID)
	}
}

func TestMessageAgentIDInPagedQuery(t *testing.T) {
	store := newTestStore(t)

	if err := store.CreateSession(&Session{ID: "sess-page-agid", Title: "Paged AgentID"}); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	for i := 0; i < 3; i++ {
		m := &Message{
			ID:        fmt.Sprintf("pmsg-%d", i),
			SessionID: "sess-page-agid",
			Role:      testRoleAssistant,
			AgentID:   "agent-paged",
			CreatedAt: time.Now().UTC().Add(time.Duration(i) * time.Second),
		}
		if err := store.AddMessage(m); err != nil {
			t.Fatalf("AddMessage %d: %v", i, err)
		}
	}

	page, err := store.GetMessagesPage(MessagePageRequest{
		SessionID: "sess-page-agid",
		Limit:     10,
	})
	if err != nil {
		t.Fatalf("GetMessagesPage: %v", err)
	}
	if len(page.Messages) != 3 {
		t.Fatalf("len = %d, want 3", len(page.Messages))
	}
	for i, m := range page.Messages {
		if m.AgentID != "agent-paged" {
			t.Errorf("msg[%d].AgentID = %q, want %q", i, m.AgentID, "agent-paged")
		}
	}
}

// ---------------------------------------------------------------------------
// Agent Full Lifecycle
// ---------------------------------------------------------------------------

func TestAgentFullLifecycle(t *testing.T) {
	store := newTestStore(t)

	// Create
	a := &Agent{
		ID:         testLifecycleAgent,
		Name:       "Lifecycle",
		Role:       "Tester",
		Emoji:      "🧪",
		Tone:       "equilibrado",
		Behavior:   "Test everything",
		SkillSlugs: []string{"testing"},
	}
	if err := store.CreateAgent(a); err != nil {
		t.Fatalf("CreateAgent: %v", err)
	}

	// Get
	got, err := store.GetAgent(testLifecycleAgent)
	if err != nil {
		t.Fatalf("GetAgent: %v", err)
	}
	if got.Name != "Lifecycle" {
		t.Fatalf("Name = %q, want %q", got.Name, "Lifecycle")
	}

	// Update
	if err := store.UpdateAgent(testLifecycleAgent, map[string]interface{}{
		"name":     "Updated Lifecycle",
		"behavior": "Test everything twice",
	}); err != nil {
		t.Fatalf("UpdateAgent: %v", err)
	}

	got, err = store.GetAgent(testLifecycleAgent)
	if err != nil {
		t.Fatalf("GetAgent after update: %v", err)
	}
	if got.Name != "Updated Lifecycle" {
		t.Errorf("Name = %q, want %q", got.Name, "Updated Lifecycle")
	}
	if got.Behavior != "Test everything twice" {
		t.Errorf("Behavior = %q, want %q", got.Behavior, "Test everything twice")
	}
	if got.Role != "Tester" {
		t.Errorf("Role = %q, should be unchanged", got.Role)
	}

	// Archive
	if err := store.DeleteAgent(testLifecycleAgent); err != nil {
		t.Fatalf("DeleteAgent: %v", err)
	}

	// After hard delete, the agent should be gone.
	if _, err := store.GetAgent(testLifecycleAgent); err == nil {
		t.Error("GetAgent should fail after DeleteAgent")
	}

	// List should not include the deleted agent.
	list, err := store.ListAgents(false)
	if err != nil {
		t.Fatalf("ListAgents: %v", err)
	}
	for _, item := range list {
		if item.ID == testLifecycleAgent {
			t.Error("deleted agent should not appear in ListAgents")
		}
	}
}

func TestUpdateAgentSkillSlugs(t *testing.T) {
	store := newTestStore(t)

	a := &Agent{ID: "agent-slugs", Name: "Slugs Test", SkillSlugs: []string{"a"}}
	if err := store.CreateAgent(a); err != nil {
		t.Fatalf("CreateAgent: %v", err)
	}

	if err := store.UpdateAgent("agent-slugs", map[string]interface{}{
		"skillSlugs": []interface{}{"x", "y", "z"},
	}); err != nil {
		t.Fatalf("UpdateAgent: %v", err)
	}

	got, err := store.GetAgent("agent-slugs")
	if err != nil {
		t.Fatalf("GetAgent: %v", err)
	}
	if len(got.SkillSlugs) != 3 || got.SkillSlugs[0] != "x" || got.SkillSlugs[2] != "z" {
		t.Errorf("SkillSlugs = %v, want [x y z]", got.SkillSlugs)
	}
}

func TestCreateAgentUpsert(t *testing.T) {
	store := newTestStore(t)

	a := &Agent{ID: "agent-upsert", Name: "Original", Tone: "equilibrado"}
	if err := store.CreateAgent(a); err != nil {
		t.Fatalf("CreateAgent: %v", err)
	}

	// Upsert with same ID but different data
	a2 := &Agent{ID: "agent-upsert", Name: "Updated via Upsert", Tone: testAgentCriativo}
	if err := store.CreateAgent(a2); err != nil {
		t.Fatalf("CreateAgent (upsert): %v", err)
	}

	got, err := store.GetAgent("agent-upsert")
	if err != nil {
		t.Fatalf("GetAgent: %v", err)
	}
	if got.Name != "Updated via Upsert" {
		t.Errorf("Name = %q, want %q", got.Name, "Updated via Upsert")
	}
	if got.Tone != testAgentCriativo {
		t.Errorf("Tone = %q, want %q", got.Tone, testAgentCriativo)
	}

	// Should still be only 1 agent
	list, err := store.ListAgents(true)
	if err != nil {
		t.Fatalf("ListAgents: %v", err)
	}
	if len(list) != 1 {
		t.Errorf("len = %d, want 1 (upsert should not duplicate)", len(list))
	}
}

func TestBulkUpsertAgents(t *testing.T) {
	store := newTestStore(t)

	// Pre-create one agent
	if err := store.CreateAgent(&Agent{ID: "bulk-1", Name: "Existing"}); err != nil {
		t.Fatalf("CreateAgent: %v", err)
	}

	// Bulk upsert: 1 existing (update) + 2 new (create)
	agents := []*Agent{
		{ID: "bulk-1", Name: "Updated Existing", Tone: "tecnico"},
		{ID: "bulk-2", Name: "New Agent 2"},
		{ID: "bulk-3", Name: "New Agent 3", SkillSlugs: []string{"s1", "s2"}},
	}
	created, updated, err := store.BulkUpsertAgents(agents)
	if err != nil {
		t.Fatalf("BulkUpsertAgents: %v", err)
	}
	if created != 2 {
		t.Errorf("created = %d, want 2", created)
	}
	if updated != 1 {
		t.Errorf("updated = %d, want 1", updated)
	}

	// Verify the update
	got, err := store.GetAgent("bulk-1")
	if err != nil {
		t.Fatalf("GetAgent bulk-1: %v", err)
	}
	if got.Name != "Updated Existing" {
		t.Errorf("Name = %q, want %q", got.Name, "Updated Existing")
	}

	// Verify new agents
	got3, err := store.GetAgent("bulk-3")
	if err != nil {
		t.Fatalf("GetAgent bulk-3: %v", err)
	}
	if len(got3.SkillSlugs) != 2 {
		t.Errorf("SkillSlugs = %v, want [s1 s2]", got3.SkillSlugs)
	}

	// Total should be 3
	list, err := store.ListAgents(true)
	if err != nil {
		t.Fatalf("ListAgents: %v", err)
	}
	if len(list) != 3 {
		t.Errorf("len = %d, want 3", len(list))
	}
}

func TestBulkUpsertAgentsEmpty(t *testing.T) {
	store := newTestStore(t)

	created, updated, err := store.BulkUpsertAgents(nil)
	if err != nil {
		t.Fatalf("BulkUpsertAgents: %v", err)
	}
	if created != 0 || updated != 0 {
		t.Errorf("expected 0/0, got %d/%d", created, updated)
	}
}

func TestBulkUpsertAgentsIdempotent(t *testing.T) {
	store := newTestStore(t)

	agents := []*Agent{
		{ID: "idem-1", Name: "Agent 1"},
		{ID: "idem-2", Name: "Agent 2"},
	}

	// First run: both created
	c1, u1, err := store.BulkUpsertAgents(agents)
	if err != nil {
		t.Fatalf("BulkUpsertAgents run 1: %v", err)
	}
	if c1 != 2 || u1 != 0 {
		t.Errorf("run 1: created=%d updated=%d, want 2/0", c1, u1)
	}

	// Second run: both updated (idempotent)
	c2, u2, err := store.BulkUpsertAgents(agents)
	if err != nil {
		t.Fatalf("BulkUpsertAgents run 2: %v", err)
	}
	if c2 != 0 || u2 != 2 {
		t.Errorf("run 2: created=%d updated=%d, want 0/2", c2, u2)
	}

	// Still only 2 agents
	list, err := store.ListAgents(true)
	if err != nil {
		t.Fatalf("ListAgents: %v", err)
	}
	if len(list) != 2 {
		t.Errorf("len = %d, want 2", len(list))
	}
}

// ---------------------------------------------------------------------------
// Migration: todos PK from (id) to (session_id, id)
// ---------------------------------------------------------------------------

// TestMigrateTodosPKFromOldSchema creates a DB with the legacy schema
// (id TEXT PRIMARY KEY on todos), inserts cross-session rows that share
// the same todo id, then reopens via NewSQLiteStore which triggers the
// migration. Verifies data survives and the composite PK works.
func TestMigrateTodosPKFromOldSchema(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "migrate.db")

	// ── Step 1: bootstrap a DB with the OLD schema ──────────────────
	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		t.Fatalf("sql.Open: %v", err)
	}
	db.SetMaxOpenConns(1)
	for _, pragma := range []string{
		"PRAGMA journal_mode=WAL",
		"PRAGMA foreign_keys=ON",
	} {
		if _, err := db.Exec(pragma); err != nil {
			t.Fatalf("pragma: %v", err)
		}
	}

	// Minimal tables: sessions + OLD todos (id TEXT PRIMARY KEY).
	const legacyDDL = `
CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL DEFAULT '',
    parent_id TEXT DEFAULT '',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE todos (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    content TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    priority TEXT NOT NULL DEFAULT 'medium',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_todos_session ON todos(session_id);
`
	if _, err := db.Exec(legacyDDL); err != nil {
		t.Fatalf("legacy DDL: %v", err)
	}

	// Insert two sessions and a todo in session A.
	if _, err := db.Exec(`INSERT INTO sessions(id, title) VALUES ('sa','Session A'),('sb','Session B')`); err != nil {
		t.Fatalf("insert sessions: %v", err)
	}
	if _, err := db.Exec(`INSERT INTO todos(id, session_id, content, status, priority) VALUES ('1','sa','Task A','pending','high')`); err != nil {
		t.Fatalf("insert todo sa: %v", err)
	}
	// With the old PK, inserting the same id for session B would fail.
	// We skip that insert here; the migration must handle the constraint change
	// so that AFTER migration, the composite PK allows it.

	db.Close()

	// ── Step 2: reopen via NewSQLiteStore (triggers migrate + migrateTodosPK) ─
	store, err := NewSQLiteStore(dbPath)
	if err != nil {
		t.Fatalf("NewSQLiteStore after legacy schema: %v", err)
	}
	defer store.Close()

	// ── Step 3: verify data survived the migration ──────────────────
	todosA, err := store.GetTodos("sa")
	if err != nil {
		t.Fatalf("GetTodos sa: %v", err)
	}
	if len(todosA) != 1 || todosA[0].Content != "Task A" {
		t.Errorf("sa todos = %+v, want 1 todo 'Task A'", todosA)
	}

	// ── Step 4: the composite PK now allows same id in different sessions ─
	if err := store.SetTodos("sb", []*Todo{
		{ID: "1", Content: "Task B", Status: "in_progress", Priority: "medium"},
	}); err != nil {
		t.Fatalf("SetTodos sb with same id '1': %v", err)
	}

	todosB, err := store.GetTodos("sb")
	if err != nil {
		t.Fatalf("GetTodos sb: %v", err)
	}
	if len(todosB) != 1 || todosB[0].Content != "Task B" {
		t.Errorf("sb todos = %+v, want 1 todo 'Task B'", todosB)
	}

	// ── Step 5: original session A data untouched ───────────────────
	todosA2, err := store.GetTodos("sa")
	if err != nil {
		t.Fatalf("GetTodos sa (recheck): %v", err)
	}
	if len(todosA2) != 1 || todosA2[0].Content != "Task A" {
		t.Errorf("sa todos after sb insert = %+v, want 1 todo 'Task A'", todosA2)
	}
}

// TestMigrateTodosPKIdempotent verifies that migrateTodosPK is a no-op
// when the schema already has the composite PK (fresh DB).
func TestMigrateTodosPKIdempotent(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "idempotent.db")

	// First open creates fresh schema with composite PK.
	store1, err := NewSQLiteStore(dbPath)
	if err != nil {
		t.Fatalf("NewSQLiteStore (1st): %v", err)
	}

	s := &Session{ID: "s1", Title: "Test"}
	store1.CreateSession(s)
	store1.SetTodos("s1", []*Todo{
		{ID: "t1", Content: "Survive", Status: "pending", Priority: "high"},
	})
	store1.Close()

	// Second open must not corrupt data (migration is a no-op).
	store2, err := NewSQLiteStore(dbPath)
	if err != nil {
		t.Fatalf("NewSQLiteStore (2nd): %v", err)
	}
	defer store2.Close()

	todos, err := store2.GetTodos("s1")
	if err != nil {
		t.Fatalf("GetTodos: %v", err)
	}
	if len(todos) != 1 || todos[0].Content != "Survive" {
		t.Errorf("todos = %+v, want 1 todo 'Survive'", todos)
	}
}

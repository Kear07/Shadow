package tool

import (
	"context"
	"encoding/json"
	"sync"
	"testing"

	"github.com/kear07/ghost-server/internal/session"
)

// ---------------------------------------------------------------------------
// Mock TodoStore
// ---------------------------------------------------------------------------

type mockTodoStore struct {
	mu    sync.Mutex
	todos map[string][]*session.Todo
}

func newMockTodoStore() *mockTodoStore {
	return &mockTodoStore{todos: make(map[string][]*session.Todo)}
}

func (m *mockTodoStore) SetTodos(sessionID string, todos []*session.Todo) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.todos[sessionID] = todos
	return nil
}

func (m *mockTodoStore) GetTodos(sessionID string) ([]*session.Todo, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.todos[sessionID], nil
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

func TestTodoToolName(t *testing.T) {
	tool := NewTodoTool(newMockTodoStore(), &mockBroadcaster{})
	if got := tool.Name(); got != "todowrite" {
		t.Errorf("Name() = %q, want %q", got, "todowrite")
	}
}

func TestTodoToolExecute(t *testing.T) {
	store := newMockTodoStore()
	bc := &mockBroadcaster{}
	tool := NewTodoTool(store, bc)

	ctx := context.Background()
	ctx = context.WithValue(ctx, SessionIDKey, "sess-1")
	ctx = context.WithValue(ctx, DirectoryKey, "/test/dir")

	params, _ := json.Marshal(map[string]any{
		"todos": []map[string]any{
			{"id": "1", "content": "Fazer deploy", "status": "pending", "priority": "high"},
			{"id": "2", "content": "Escrever testes", "status": "in_progress", "priority": "medium"},
			{"id": "3", "content": "Code review", "status": "completed", "priority": "low"},
		},
	})

	result, err := tool.Execute(ctx, params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	if result.Output == "" {
		t.Error("expected non-empty output")
	}

	// Verify todos were persisted
	saved, _ := store.GetTodos("sess-1")
	if len(saved) != 3 {
		t.Fatalf("len(saved) = %d, want 3", len(saved))
	}
	if saved[0].Content != "Fazer deploy" {
		t.Errorf("saved[0].Content = %q, want %q", saved[0].Content, "Fazer deploy")
	}
	if saved[1].Status != "in_progress" {
		t.Errorf("saved[1].Status = %q, want %q", saved[1].Status, "in_progress")
	}
	if saved[2].Priority != "low" {
		t.Errorf("saved[2].Priority = %q, want %q", saved[2].Priority, "low")
	}
}

func TestTodoToolBroadcastsSSE(t *testing.T) {
	store := newMockTodoStore()
	bc := &mockBroadcaster{}
	tool := NewTodoTool(store, bc)

	ctx := context.Background()
	ctx = context.WithValue(ctx, SessionIDKey, "sess-42")
	ctx = context.WithValue(ctx, DirectoryKey, "/project")

	params, _ := json.Marshal(map[string]any{
		"todos": []map[string]any{
			{"id": "a", "content": "Task A", "status": "pending", "priority": "high"},
			{"id": "b", "content": "Task B", "status": "completed", "priority": "low"},
		},
	})

	_, err := tool.Execute(ctx, params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}

	// Verify SSE event was broadcasted
	if len(bc.events) == 0 {
		t.Fatal("expected SSE event to be broadcasted")
	}
	evt := bc.events[len(bc.events)-1]
	if evt["type"] != "todo.updated" {
		t.Errorf("event type = %q, want %q", evt["type"], "todo.updated")
	}

	props, ok := evt["properties"].(map[string]any)
	if !ok {
		t.Fatal("expected properties map")
	}
	sessionID, ok := props["sessionID"].(string)
	if !ok {
		t.Fatalf("sessionID type = %T, want string", props["sessionID"])
	}
	if sessionID != "sess-42" {
		t.Errorf("sessionID = %q, want %q", sessionID, "sess-42")
	}

	// Use JSON round-trip to match production behavior (BroadcastRaw serializes via JSON)
	rawTodos, ok := props["todos"]
	if !ok {
		t.Fatalf("properties missing todos: %#v", props)
	}
	todosJSON, err := json.Marshal(rawTodos)
	if err != nil {
		t.Fatalf("failed to marshal todos: %v", err)
	}
	var todos []map[string]any
	if err := json.Unmarshal(todosJSON, &todos); err != nil {
		t.Fatalf("failed to unmarshal todos: %v", err)
	}
	if len(todos) != 2 {
		t.Fatalf("len(todos) = %d, want 2", len(todos))
	}
	if todos[0]["content"] != "Task A" {
		t.Errorf("todos[0].content = %v, want %q", todos[0]["content"], "Task A")
	}
	if todos[1]["status"] != "completed" {
		t.Errorf("todos[1].status = %v, want %q", todos[1]["status"], "completed")
	}
}

func TestTodoToolNoSessionID(t *testing.T) {
	store := newMockTodoStore()
	bc := &mockBroadcaster{}
	tool := NewTodoTool(store, bc)

	// Context without session ID
	ctx := context.Background()
	params, _ := json.Marshal(map[string]any{
		"todos": []map[string]any{
			{"id": "1", "content": "Test", "status": "pending"},
		},
	})

	result, err := tool.Execute(ctx, params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error == "" {
		t.Error("expected error when no session ID")
	}

	// Should NOT broadcast
	if len(bc.events) > 0 {
		t.Error("should not broadcast without session ID")
	}
}

func TestTodoToolInvalidParams(t *testing.T) {
	store := newMockTodoStore()
	bc := &mockBroadcaster{}
	tool := NewTodoTool(store, bc)

	ctx := context.WithValue(context.Background(), SessionIDKey, "s1")

	_, err := tool.Execute(ctx, json.RawMessage(`{invalid`))
	if err == nil {
		t.Error("expected error for invalid JSON")
	}
}

func TestTodoToolEmptyList(t *testing.T) {
	store := newMockTodoStore()
	bc := &mockBroadcaster{}
	tool := NewTodoTool(store, bc)

	ctx := context.Background()
	ctx = context.WithValue(ctx, SessionIDKey, "sess-empty")
	ctx = context.WithValue(ctx, DirectoryKey, "/dir")

	params, _ := json.Marshal(map[string]any{
		"todos": []map[string]any{},
	})

	result, err := tool.Execute(ctx, params)
	if err != nil {
		t.Fatalf("Execute: %v", err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}

	// Should still broadcast (empty list clears todos)
	if len(bc.events) == 0 {
		t.Fatal("expected SSE event even for empty list")
	}
	evt := bc.events[len(bc.events)-1]
	props, ok := evt["properties"].(map[string]any)
	if !ok {
		t.Fatal("expected properties map")
	}
	rawTodos, ok := props["todos"]
	if !ok {
		t.Fatalf("properties missing todos: %#v", props)
	}
	todosJSON, err := json.Marshal(rawTodos)
	if err != nil {
		t.Fatalf("failed to marshal todos: %v", err)
	}
	var todos []map[string]any
	if err := json.Unmarshal(todosJSON, &todos); err != nil {
		t.Fatalf("failed to unmarshal todos: %v", err)
	}
	if len(todos) != 0 {
		t.Errorf("expected empty todos, got %d", len(todos))
	}
}

func TestTodoToolReplacesExisting(t *testing.T) {
	store := newMockTodoStore()
	bc := &mockBroadcaster{}
	tool := NewTodoTool(store, bc)

	ctx := context.Background()
	ctx = context.WithValue(ctx, SessionIDKey, "sess-replace")
	ctx = context.WithValue(ctx, DirectoryKey, "/dir")

	// First call
	params1, _ := json.Marshal(map[string]any{
		"todos": []map[string]any{
			{"id": "1", "content": "Old task", "status": "pending"},
		},
	})
	tool.Execute(ctx, params1)

	// Second call replaces
	params2, _ := json.Marshal(map[string]any{
		"todos": []map[string]any{
			{"id": "1", "content": "Updated task", "status": "completed"},
			{"id": "2", "content": "New task", "status": "pending"},
		},
	})
	tool.Execute(ctx, params2)

	saved, _ := store.GetTodos("sess-replace")
	if len(saved) != 2 {
		t.Fatalf("len(saved) = %d, want 2", len(saved))
	}
	if saved[0].Content != "Updated task" {
		t.Errorf("saved[0].Content = %q, want %q", saved[0].Content, "Updated task")
	}

	// Should have broadcasted twice
	if len(bc.events) != 2 {
		t.Errorf("expected 2 broadcast events, got %d", len(bc.events))
	}
}

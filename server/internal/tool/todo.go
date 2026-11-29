package tool

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/kear07/ghost-server/internal/session"
)

// TodoStore defines the interface for persisting todos.
type TodoStore interface {
	SetTodos(sessionID string, todos []*session.Todo) error
	GetTodos(sessionID string) ([]*session.Todo, error)
}

type todoInput struct {
	ID       string `json:"id"`
	Content  string `json:"content"`
	Status   string `json:"status"`
	Priority string `json:"priority"`
}

type todoParams struct {
	Todos []todoInput `json:"todos"`
}

// TodoTool manages a session-scoped todo list.
type TodoTool struct {
	store       TodoStore
	broadcaster SSEBroadcaster
}

func NewTodoTool(store TodoStore, broadcaster SSEBroadcaster) *TodoTool {
	return &TodoTool{store: store, broadcaster: broadcaster}
}

func (t *TodoTool) Name() string { return "todowrite" }

func (t *TodoTool) Description() string {
	return "Manages a todo list for tracking tasks. Receives the full todo list and replaces the current one.\n\nUsage notes:\n- Provide the COMPLETE list of todos each time (this replaces the current list)\n- Update the status field as tasks progress: pending → in_progress → completed\n- When completing a task, set its status to \"completed\" in the same call\n- The UI shows a progress widget based on completed/total ratio"
}

func (t *TodoTool) Parameters() json.RawMessage {
	return json.RawMessage(`{
  "type": "object",
  "properties": {
    "todos": {
      "type": "array",
      "description": "The complete list of todos (replaces the current list)",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "string",
            "description": "Unique identifier for the todo"
          },
          "content": {
            "type": "string",
            "description": "The todo item description"
          },
          "status": {
            "type": "string",
            "description": "Status of the todo",
            "enum": ["pending", "in_progress", "completed"]
          },
          "priority": {
            "type": "string",
            "description": "Priority level",
            "enum": ["low", "medium", "high"]
          }
        },
        "required": ["id", "content", "status"],
        "additionalProperties": false
      }
    }
  },
  "required": ["todos"],
  "additionalProperties": false
}`)
}

func (t *TodoTool) Execute(ctx context.Context, params json.RawMessage) (*Result, error) {
	var p todoParams
	if err := json.Unmarshal(params, &p); err != nil {
		return nil, fmt.Errorf("invalid parameters: %w", err)
	}

	sessionID := SessionIDFromContext(ctx)
	if sessionID == "" {
		return &Result{Error: "no session ID in context"}, nil
	}

	todos := make([]*session.Todo, len(p.Todos))
	for i, item := range p.Todos {
		todos[i] = &session.Todo{
			ID:        item.ID,
			SessionID: sessionID,
			Content:   item.Content,
			Status:    item.Status,
			Priority:  item.Priority,
		}
	}

	if err := t.store.SetTodos(sessionID, todos); err != nil {
		return &Result{Error: fmt.Sprintf("failed to save todos: %s", err)}, nil
	}

	// Broadcast todo.updated SSE event so the frontend can show the TodoList widget
	directory := DirectoryFromContext(ctx)
	todoItems := make([]map[string]any, len(todos))
	for i, td := range todos {
		todoItems[i] = map[string]any{
			"id":       td.ID,
			"content":  td.Content,
			"status":   td.Status,
			"priority": td.Priority,
		}
	}
	t.broadcaster.BroadcastRaw(directory, map[string]any{
		"type": "todo.updated",
		"properties": map[string]any{
			"sessionID": sessionID,
			"todos":     todoItems,
		},
	})

	return &Result{Output: fmt.Sprintf("Updated %d todos for session %s", len(todos), sessionID)}, nil
}

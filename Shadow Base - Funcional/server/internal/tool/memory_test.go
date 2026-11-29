package tool

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/kear07/ghost-server/internal/session"
)

const memTypeObservation = "observation"

// mockMemoryStore implements MemoryStore for testing.
type mockMemoryStore struct {
	memories []*session.Memory
	saveErr  error
}

func (m *mockMemoryStore) SaveMemory(mem *session.Memory) error {
	if m.saveErr != nil {
		return m.saveErr
	}
	m.memories = append(m.memories, mem)
	return nil
}

func (m *mockMemoryStore) SearchMemories(query, memType string, limit int) ([]*session.Memory, error) {
	return m.filterMemories(memType, limit), nil
}

func (m *mockMemoryStore) ListMemories(memType string, limit int) ([]*session.Memory, error) {
	return m.filterMemories(memType, limit), nil
}

func (m *mockMemoryStore) DeleteMemory(id string) error { return nil }

func (m *mockMemoryStore) FindSimilarMemory(_, _ string) (*session.Memory, error) { return nil, nil }
func (m *mockMemoryStore) SaveEmbedding(_ string, _ []byte) error                  { return nil }

func (m *mockMemoryStore) filterMemories(memType string, limit int) []*session.Memory {
	var out []*session.Memory
	for _, mem := range m.memories {
		if memType != "" && mem.Type != memType {
			continue
		}
		out = append(out, mem)
		if len(out) >= limit {
			break
		}
	}
	return out
}

// ---------------------------------------------------------------------------
// formatMemories — exercised via MemoryListTool.Execute
// ---------------------------------------------------------------------------

func TestFormatMemories_ViaList(t *testing.T) {
	now := time.Date(2026, 1, 15, 10, 30, 0, 0, time.UTC)
	store := &mockMemoryStore{
		memories: []*session.Memory{
			{ID: "mem_1", Type: "fact", Content: "Go is awesome", Tags: "go,lang", CreatedAt: now},
			{ID: "mem_2", Type: "decision", Content: "Use Zustand", Tags: "", CreatedAt: now},
		},
	}

	tool := NewMemoryListTool(store)
	params, _ := json.Marshal(map[string]any{"limit": 10})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatal(err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}

	// Verify header
	if !strings.Contains(result.Output, "Found 2 memories:") {
		t.Errorf("expected header 'Found 2 memories:', got:\n%s", result.Output)
	}

	// Verify memory formatting with tags
	if !strings.Contains(result.Output, "**mem_1** (fact) [go,lang]: Go is awesome") {
		t.Errorf("expected mem_1 formatted with tags, got:\n%s", result.Output)
	}

	// Verify memory formatting without tags
	if !strings.Contains(result.Output, "**mem_2** (decision): Use Zustand") {
		t.Errorf("expected mem_2 formatted without tags, got:\n%s", result.Output)
	}

	// Verify date formatting
	if !strings.Contains(result.Output, "_saved: 2026-01-15 10:30_") {
		t.Errorf("expected date line, got:\n%s", result.Output)
	}
}

func TestFormatMemories_ViaSearch(t *testing.T) {
	now := time.Date(2026, 3, 1, 0, 0, 0, 0, time.UTC)
	store := &mockMemoryStore{
		memories: []*session.Memory{
			{ID: "mem_x", Type: memTypeObservation, Content: "Pattern found", Tags: "perf", CreatedAt: now},
		},
	}

	tool := NewMemorySearchTool(store)
	params, _ := json.Marshal(map[string]any{"query": "pattern"})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatal(err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}

	if !strings.Contains(result.Output, "Found 1 memories:") {
		t.Errorf("expected header, got:\n%s", result.Output)
	}
	if !strings.Contains(result.Output, "[perf]") {
		t.Errorf("expected tags in output, got:\n%s", result.Output)
	}
}

func TestMemoryList_Empty(t *testing.T) {
	store := &mockMemoryStore{}
	tool := NewMemoryListTool(store)
	params, _ := json.Marshal(map[string]any{})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatal(err)
	}
	if result.Output != "No memories found." {
		t.Errorf("expected 'No memories found.', got %q", result.Output)
	}
}

func TestMemorySave_Success(t *testing.T) {
	store := &mockMemoryStore{}
	tool := NewMemorySaveTool(store)
	ctx := context.WithValue(context.Background(), SessionIDKey, "sess-1")
	params, _ := json.Marshal(map[string]any{
		"content": "test memory",
		"type":    "fact",
		"tags":    "test,save",
	})

	result, err := tool.Execute(ctx, params)
	if err != nil {
		t.Fatal(err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	if !strings.Contains(result.Output, "Memory saved") {
		t.Errorf("expected 'Memory saved' in output, got %q", result.Output)
	}
	if len(store.memories) != 1 {
		t.Fatalf("expected 1 saved memory, got %d", len(store.memories))
	}
	if store.memories[0].SessionID != "sess-1" {
		t.Errorf("expected sessionID=sess-1, got %q", store.memories[0].SessionID)
	}
}

func TestMemorySave_EmptyContent(t *testing.T) {
	store := &mockMemoryStore{}
	tool := NewMemorySaveTool(store)
	params, _ := json.Marshal(map[string]any{"content": "  "})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatal(err)
	}
	if result.Error == "" {
		t.Error("expected error for empty content")
	}
}

func TestMemorySave_InvalidType(t *testing.T) {
	store := &mockMemoryStore{}
	tool := NewMemorySaveTool(store)
	params, _ := json.Marshal(map[string]any{"content": "hello", "type": "bogus"})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(result.Error, "invalid type") {
		t.Errorf("expected 'invalid type' error, got %q", result.Error)
	}
}

func TestMemorySave_DefaultType(t *testing.T) {
	store := &mockMemoryStore{}
	tool := NewMemorySaveTool(store)
	params, _ := json.Marshal(map[string]any{"content": "hello"})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatal(err)
	}
	if result.Error != "" {
		t.Fatalf("unexpected error: %s", result.Error)
	}
	if store.memories[0].Type != memTypeObservation {
		t.Errorf("expected default type 'observation', got %q", store.memories[0].Type)
	}
}

func TestMemorySave_StoreError(t *testing.T) {
	store := &mockMemoryStore{saveErr: fmt.Errorf("disk full")}
	tool := NewMemorySaveTool(store)
	params, _ := json.Marshal(map[string]any{"content": "hello"})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(result.Error, "disk full") {
		t.Errorf("expected store error in result, got %q", result.Error)
	}
}

func TestMemorySearch_EmptyQuery(t *testing.T) {
	store := &mockMemoryStore{}
	tool := NewMemorySearchTool(store)
	params, _ := json.Marshal(map[string]any{"query": "  "})
	result, err := tool.Execute(context.Background(), params)
	if err != nil {
		t.Fatal(err)
	}
	if result.Error == "" {
		t.Error("expected error for empty query")
	}
}

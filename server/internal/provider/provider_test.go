package provider

import (
	"context"
	"testing"
)

// ---------------------------------------------------------------------------
// Mock provider for registry tests
// ---------------------------------------------------------------------------

type mockProvider struct {
	id     string
	name   string
	models []Model
}

func (p *mockProvider) ID() string   { return p.id }
func (p *mockProvider) Name() string { return p.name }
func (p *mockProvider) Models() []Model {
	return p.models
}
func (p *mockProvider) Complete(ctx context.Context, req CompletionRequest) (*CompletionStream, error) {
	ch := make(chan StreamEvent, 1)
	ch <- StreamEvent{Type: EventTextDelta, Text: "mock response"}
	close(ch)
	return &CompletionStream{Events: ch}, nil
}

// ---------------------------------------------------------------------------
// Registry tests
// ---------------------------------------------------------------------------

func TestRegistryRegisterAndGet(t *testing.T) {
	reg := NewRegistry()

	prov := &mockProvider{
		id:   "test-provider",
		name: "Test Provider",
		models: []Model{
			{ID: "model-1", Name: "Model 1", Status: "active"},
		},
	}

	reg.Register(prov)

	got, ok := reg.Get("test-provider")
	if !ok {
		t.Fatal("expected to find provider")
	}
	if got.ID() != "test-provider" {
		t.Errorf("ID = %q, want %q", got.ID(), "test-provider")
	}
}

func TestRegistryGetMissing(t *testing.T) {
	reg := NewRegistry()
	_, ok := reg.Get("nonexistent")
	if ok {
		t.Error("should not find nonexistent provider")
	}
}

func TestRegistryDefaultAutoSet(t *testing.T) {
	reg := NewRegistry()

	prov := &mockProvider{
		id:     "auto-default",
		name:   "Auto",
		models: []Model{{ID: "m1", Name: "M1"}},
	}
	reg.Register(prov)

	def := reg.Default()
	if def == nil {
		t.Fatal("expected default provider")
	}
	if def.ID() != "auto-default" {
		t.Errorf("default ID = %q, want %q", def.ID(), "auto-default")
	}

	if reg.DefaultModel() != "m1" {
		t.Errorf("default model = %q, want %q", reg.DefaultModel(), "m1")
	}
}

func TestRegistrySetDefault(t *testing.T) {
	reg := NewRegistry()

	reg.Register(&mockProvider{id: "p1", name: "P1", models: []Model{{ID: "m1"}}})
	reg.Register(&mockProvider{id: "p2", name: "P2", models: []Model{{ID: "m2"}}})

	reg.SetDefault("p2", "m2")

	def := reg.Default()
	if def.ID() != "p2" {
		t.Errorf("default = %q, want %q", def.ID(), "p2")
	}
	if reg.DefaultModel() != "m2" {
		t.Errorf("model = %q, want %q", reg.DefaultModel(), "m2")
	}
}

func TestRegistryAllModels(t *testing.T) {
	reg := NewRegistry()

	reg.Register(&mockProvider{
		id:   "p1",
		name: "P1",
		models: []Model{
			{ID: "m1", Name: "M1"},
			{ID: "m2", Name: "M2"},
		},
	})
	reg.Register(&mockProvider{
		id:   "p2",
		name: "P2",
		models: []Model{
			{ID: "m3", Name: "M3"},
		},
	})

	all := reg.AllModels()
	if len(all) != 2 {
		t.Fatalf("len = %d, want 2", len(all))
	}
	if len(all["p1"]) != 2 {
		t.Errorf("p1 models = %d, want 2", len(all["p1"]))
	}
	if len(all["p2"]) != 1 {
		t.Errorf("p2 models = %d, want 1", len(all["p2"]))
	}
}

func TestRegistryDefaultNilWhenEmpty(t *testing.T) {
	reg := NewRegistry()
	if reg.Default() != nil {
		t.Error("expected nil default when no providers registered")
	}
}

// ---------------------------------------------------------------------------
// Types tests
// ---------------------------------------------------------------------------

func TestStreamEventTypes(t *testing.T) {
	// Just verify the constants are defined correctly
	types := []StreamEventType{
		EventTextDelta,
		EventToolCallStart,
		EventToolCallDelta,
		EventToolCallDone,
		EventFinish,
		EventError,
		EventReasoning,
	}

	if len(types) != 7 {
		t.Errorf("expected 7 event types, got %d", len(types))
	}
}

func TestMockProviderComplete(t *testing.T) {
	prov := &mockProvider{id: "test", name: "Test"}

	stream, err := prov.Complete(context.Background(), CompletionRequest{
		Messages: []Message{{Role: "user", Content: "hi"}},
		Model:    "test-model",
	})
	if err != nil {
		t.Fatalf("Complete: %v", err)
	}

	var text string
	for event := range stream.Events {
		if event.Type == EventTextDelta {
			text += event.Text
		}
	}

	if text != "mock response" {
		t.Errorf("text = %q, want %q", text, "mock response")
	}
}

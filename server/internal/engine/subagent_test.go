package engine

import (
	"context"
	"testing"
	"time"

	"github.com/kear07/ghost-server/internal/api"
	"github.com/kear07/ghost-server/internal/provider"
	"github.com/kear07/ghost-server/internal/session"
)

// ---------------------------------------------------------------------------
// RunSubAgent — with agent persona propagation
// ---------------------------------------------------------------------------

func TestRunSubAgent_WithAgentPersona(t *testing.T) {
	prov := &mockProviderOneShot{
		id:       "test-prov",
		models:   []provider.Model{{ID: "test-model", Name: "Test"}},
		response: "sub-agent done",
	}
	eng, hub, store := newTestEngine(t, prov)

	// Create parent session
	parentSession := &session.Session{
		ID:        "parent-1",
		Title:     "Parent",
		CreatedAt: time.Now().UTC(),
		UpdatedAt: time.Now().UTC(),
	}
	if err := store.CreateSession(parentSession); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	// Create an agent persona
	agent := &session.Agent{
		ID:       "agent-code",
		Name:     "Code Master",
		Emoji:    "🧑‍💻",
		Avatar:   "https://example.com/avatar.png",
		Role:     "developer",
		Behavior: "Write clean code",
	}
	if err := store.CreateAgent(agent); err != nil {
		t.Fatalf("CreateAgent: %v", err)
	}

	dir := t.TempDir()
	ch := make(chan api.SSEEvent, 50)
	hub.Register(dir, ch)
	defer hub.Unregister(dir, ch)

	ctx := context.Background()
	result, _, err := eng.RunSubAgent(ctx,
		"write a test", // prompt
		"parent-1",     // parentSessionID
		dir,            // directory
		"test-model",   // modelID
		"test-prov",    // providerID
		"Write tests",  // description
		"agent-code",   // agentID
		"toolu_abc",    // toolCallID
	)
	if err != nil {
		t.Fatalf("RunSubAgent: %v", err)
	}
	if result != "sub-agent done" {
		t.Errorf("result = %q, want %q", result, "sub-agent done")
	}

	// Drenar eventos SSE (já foram emitidos durante RunSubAgent síncrono).
	// Usa deadline curto — os eventos já estão no channel buffer.
	var events []api.SSEEvent
drain:
	for {
		select {
		case evt := <-ch:
			events = append(events, evt)
		default:
			break drain
		}
	}

	// Find session.created event and verify agent info
	var sessionCreatedFound bool
	for _, evt := range events {
		if evt.Type == testEventSessionCreated {
			sessionCreatedFound = true
			info, ok := evt.Properties.(map[string]any)["info"].(map[string]any)
			if !ok {
				t.Fatal("session.created info is not a map")
			}
			if info["parentID"] != "parent-1" {
				t.Errorf("parentID = %v, want %q", info["parentID"], "parent-1")
			}
			agentMap, ok2 := info["agent"].(map[string]any)
			if !ok2 {
				t.Fatal("info.agent is not a map")
			}
			if agentMap["id"] != "agent-code" {
				t.Errorf("agent.id = %v, want %q", agentMap["id"], "agent-code")
			}
			if agentMap["name"] != "Code Master" {
				t.Errorf("agent.name = %v, want %q", agentMap["name"], "Code Master")
			}
			if agentMap["emoji"] != "🧑‍💻" {
				t.Errorf("agent.emoji = %v, want %q", agentMap["emoji"], "🧑‍💻")
			}
			if agentMap["avatar"] != "https://example.com/avatar.png" {
				t.Errorf("agent.avatar = %v, want %q", agentMap["avatar"], "https://example.com/avatar.png")
			}
			if info["toolCallId"] != "toolu_abc" {
				t.Errorf("toolCallId = %v, want %q", info["toolCallId"], "toolu_abc")
			}
			break
		}
	}
	if !sessionCreatedFound {
		t.Error("session.created event not found in SSE events")
	}

	// Verify agent was linked to session via pivot table
	// Find the child session ID from the event
	for _, evt := range events {
		if evt.Type == testEventSessionCreated {
			info := evt.Properties.(map[string]any)["info"].(map[string]any)
			childID := info["id"].(string)

			agents, err := store.GetSessionAgents(childID)
			if err != nil {
				t.Fatalf("GetSessionAgents: %v", err)
			}
			if len(agents) != 1 {
				t.Fatalf("expected 1 session agent, got %d", len(agents))
			}
			if agents[0].AgentID != "agent-code" {
				t.Errorf("pivot agentID = %q, want %q", agents[0].AgentID, "agent-code")
			}
			if agents[0].Role != "primary" {
				t.Errorf("pivot role = %q, want %q", agents[0].Role, "primary")
			}
			break
		}
	}
}

func TestRunSubAgent_WithoutAgentID(t *testing.T) {
	prov := &mockProviderOneShot{
		id:       "test-prov",
		models:   []provider.Model{{ID: "test-model", Name: "Test"}},
		response: "done",
	}
	eng, hub, store := newTestEngine(t, prov)

	parentSession := &session.Session{
		ID:        "parent-2",
		Title:     "Parent",
		CreatedAt: time.Now().UTC(),
		UpdatedAt: time.Now().UTC(),
	}
	if err := store.CreateSession(parentSession); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	dir := t.TempDir()
	ch := make(chan api.SSEEvent, 50)
	hub.Register(dir, ch)
	defer hub.Unregister(dir, ch)

	ctx := context.Background()
	result, _, err := eng.RunSubAgent(ctx,
		"do stuff", // prompt
		"parent-2", // parentSessionID
		dir,        // directory
		"test-model",
		"test-prov",
		"Task", // description
		"",     // agentID — empty
		"",     // toolCallID — empty
	)
	if err != nil {
		t.Fatalf("RunSubAgent: %v", err)
	}
	if result != "done" {
		t.Errorf("result = %q, want %q", result, "done")
	}

	// Find session.created and verify NO agent info
	// RunSubAgent is synchronous — events are already in the channel buffer.
	found := false
	for {
		select {
		case evt := <-ch:
			if evt.Type == testEventSessionCreated {
				info := evt.Properties.(map[string]any)["info"].(map[string]any)
				if _, exists := info["agentId"]; exists {
					t.Error("agentId should not be present when agentID is empty")
				}
				if _, exists := info["toolCallId"]; exists {
					t.Error("toolCallId should not be present when toolCallID is empty")
				}
				found = true
			}
		default:
			if !found {
				t.Fatal("session.created event not found in channel buffer")
			}
			return
		}
	}
}

func TestRunSubAgent_AgentNotFound(t *testing.T) {
	prov := &mockProviderOneShot{
		id:       "test-prov",
		models:   []provider.Model{{ID: "test-model", Name: "Test"}},
		response: "fallback",
	}
	eng, hub, store := newTestEngine(t, prov)

	parentSession := &session.Session{
		ID:        "parent-3",
		Title:     "Parent",
		CreatedAt: time.Now().UTC(),
		UpdatedAt: time.Now().UTC(),
	}
	if err := store.CreateSession(parentSession); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	dir := t.TempDir()
	ch := make(chan api.SSEEvent, 50)
	hub.Register(dir, ch)
	defer hub.Unregister(dir, ch)

	ctx := context.Background()
	// Use an agent ID that doesn't exist in the store
	result, _, err := eng.RunSubAgent(ctx,
		"do stuff",
		"parent-3",
		dir,
		"test-model",
		"test-prov",
		"Task",
		"nonexistent-agent", // agent that doesn't exist
		"call-123",
	)
	if err != nil {
		t.Fatalf("RunSubAgent should not fail, got: %v", err)
	}
	if result != "fallback" {
		t.Errorf("result = %q, want %q", result, "fallback")
	}

	// session.created should be emitted with the agent ID but without resolved name/emoji
	// RunSubAgent is synchronous — events are already in the channel buffer.
	for {
		select {
		case evt := <-ch:
			if evt.Type == testEventSessionCreated {
				return
			}
		default:
			t.Fatal("session.created event not found in channel buffer")
		}
	}
}

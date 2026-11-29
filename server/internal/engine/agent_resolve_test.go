package engine

import (
	"path/filepath"
	"testing"
	"time"

	"github.com/kear07/ghost-server/internal/api"
	"github.com/kear07/ghost-server/internal/session"
)

// newAgentTestEngine creates an Engine with a real SQLite store for agent resolution tests.
func newAgentTestEngine(t *testing.T) (*Engine, session.Store) {
	t.Helper()
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "test.db")
	store, err := session.NewSQLiteStore(dbPath)
	if err != nil {
		t.Fatalf("NewSQLiteStore: %v", err)
	}
	t.Cleanup(func() { store.Close() })

	hub := api.NewSSEHub()
	eng := New(store, hub, nil, nil, t.TempDir())
	return eng, store
}

// ---------------------------------------------------------------------------
// resolveSessionAgent — 3-path fallback
// ---------------------------------------------------------------------------

func TestResolveSessionAgent_Path1_Pivot(t *testing.T) {
	eng, store := newAgentTestEngine(t)

	// Create agent entity.
	agent := &session.Agent{
		ID:       "agent-1",
		Name:     "Code Reviewer",
		Role:     "reviewer",
		Emoji:    "🔍",
		Tone:     "profissional",
		Behavior: "Review code carefully.",
	}
	if err := store.CreateAgent(agent); err != nil {
		t.Fatalf("CreateAgent: %v", err)
	}

	// Create session + pivot.
	sess := &session.Session{
		ID:        "sess-1",
		Title:     "Test",
		CreatedAt: time.Now().UTC(),
		UpdatedAt: time.Now().UTC(),
	}
	if err := store.CreateSession(sess); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}
	if err := store.AddAgentToSession("sess-1", "agent-1", "primary"); err != nil {
		t.Fatalf("AddAgentToSession: %v", err)
	}

	resolved := eng.resolveSessionAgent("sess-1")

	if resolved == nil {
		t.Fatal("expected resolved agent, got nil")
	}
	if resolved.resolvedPath != "pivot" {
		t.Errorf("path = %q, want %q", resolved.resolvedPath, "pivot")
	}
	if resolved.Name != "Code Reviewer" {
		t.Errorf("name = %q, want %q", resolved.Name, "Code Reviewer")
	}
	if resolved.ID != "agent-1" {
		t.Errorf("id = %q, want %q", resolved.ID, "agent-1")
	}
}

func TestResolveSessionAgent_Path2_LegacyJSON(t *testing.T) {
	eng, store := newAgentTestEngine(t)

	// Create session with legacy agentConfig JSON (no pivot).
	sess := &session.Session{
		ID:          "sess-legacy",
		Title:       "Legacy",
		AgentConfig: `{"id":"old-1","name":"Old Agent","role":"helper","emoji":"🤖","tone":"casual","behavior":"Be helpful.","skillSlugs":["git-workflow"]}`,
		CreatedAt:   time.Now().UTC(),
		UpdatedAt:   time.Now().UTC(),
	}
	if err := store.CreateSession(sess); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	resolved := eng.resolveSessionAgent("sess-legacy")

	if resolved == nil {
		t.Fatal("expected resolved agent, got nil")
	}
	if resolved.resolvedPath != "legacy" {
		t.Errorf("path = %q, want %q", resolved.resolvedPath, "legacy")
	}
	if resolved.Name != "Old Agent" {
		t.Errorf("name = %q, want %q", resolved.Name, "Old Agent")
	}
	if resolved.Tone != "casual" {
		t.Errorf("tone = %q, want %q", resolved.Tone, "casual")
	}
	if len(resolved.SkillSlugs) != 1 || resolved.SkillSlugs[0] != "git-workflow" {
		t.Errorf("skillSlugs = %v, want [git-workflow]", resolved.SkillSlugs)
	}
}

func TestResolveSessionAgent_Path0_DefaultShadow(t *testing.T) {
	eng, store := newAgentTestEngine(t)

	// Create session without agent config or pivot.
	sess := &session.Session{
		ID:        "sess-default",
		Title:     "Default",
		CreatedAt: time.Now().UTC(),
		UpdatedAt: time.Now().UTC(),
	}
	if err := store.CreateSession(sess); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	resolved := eng.resolveSessionAgent("sess-default")

	if resolved != nil {
		t.Errorf("expected nil (Shadow default), got agent %q via path %q", resolved.Name, resolved.resolvedPath)
	}
}

func TestResolveSessionAgent_PivotOverridesLegacy(t *testing.T) {
	eng, store := newAgentTestEngine(t)

	// Create agent entity.
	agent := &session.Agent{
		ID:   "agent-live",
		Name: "Live Agent",
	}
	if err := store.CreateAgent(agent); err != nil {
		t.Fatalf("CreateAgent: %v", err)
	}

	// Create session with BOTH legacy JSON and pivot.
	sess := &session.Session{
		ID:          "sess-both",
		Title:       "Both",
		AgentConfig: `{"name":"Legacy Agent","emoji":"👴"}`,
		CreatedAt:   time.Now().UTC(),
		UpdatedAt:   time.Now().UTC(),
	}
	if err := store.CreateSession(sess); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}
	if err := store.AddAgentToSession("sess-both", "agent-live", "primary"); err != nil {
		t.Fatalf("AddAgentToSession: %v", err)
	}

	resolved := eng.resolveSessionAgent("sess-both")

	if resolved == nil {
		t.Fatal("expected resolved agent")
	}
	if resolved.resolvedPath != "pivot" {
		t.Errorf("path = %q, want %q (pivot should take priority over legacy)", resolved.resolvedPath, "pivot")
	}
	if resolved.Name != "Live Agent" {
		t.Errorf("name = %q, want %q (should use live entity, not legacy JSON)", resolved.Name, "Live Agent")
	}
}

func TestResolveSessionAgent_PivotWithDeletedAgent(t *testing.T) {
	eng, store := newAgentTestEngine(t)

	// Create session with pivot pointing to non-existent agent.
	sess := &session.Session{
		ID:          "sess-orphan",
		Title:       "Orphan",
		AgentConfig: `{"name":"Fallback Agent","emoji":"🔄"}`,
		CreatedAt:   time.Now().UTC(),
		UpdatedAt:   time.Now().UTC(),
	}
	if err := store.CreateSession(sess); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}
	if err := store.AddAgentToSession("sess-orphan", "deleted-agent", "primary"); err != nil {
		t.Fatalf("AddAgentToSession: %v", err)
	}

	resolved := eng.resolveSessionAgent("sess-orphan")

	// Should fall through to Path 2 (legacy JSON) since pivot agent doesn't exist.
	if resolved == nil {
		t.Fatal("expected legacy fallback, got nil")
	}
	if resolved.resolvedPath != "legacy" {
		t.Errorf("path = %q, want %q (should fallback to legacy when pivot agent missing)", resolved.resolvedPath, "legacy")
	}
	if resolved.Name != "Fallback Agent" {
		t.Errorf("name = %q, want %q", resolved.Name, "Fallback Agent")
	}
}

func TestResolveSessionAgent_NonexistentSession(t *testing.T) {
	eng, _ := newAgentTestEngine(t)

	resolved := eng.resolveSessionAgent("nonexistent")
	if resolved != nil {
		t.Error("expected nil for nonexistent session")
	}
}

// ---------------------------------------------------------------------------
// parseMetadataSliders
// ---------------------------------------------------------------------------

func TestParseMetadataSliders_Empty(t *testing.T) {
	if got := parseMetadataSliders(""); got != nil {
		t.Errorf("expected nil for empty metadata, got %v", got)
	}
}

func TestParseMetadataSliders_NoSliders(t *testing.T) {
	if got := parseMetadataSliders(`{"summary":"just a summary"}`); got != nil {
		t.Errorf("expected nil when no sliders key, got %v", got)
	}
}

func TestParseMetadataSliders_EmptySliders(t *testing.T) {
	if got := parseMetadataSliders(`{"sliders":{}}`); got != nil {
		t.Errorf("expected nil for empty sliders map, got %v", got)
	}
}

func TestParseMetadataSliders_MalformedJSON(t *testing.T) {
	if got := parseMetadataSliders(`{not json}`); got != nil {
		t.Errorf("expected nil for malformed JSON, got %v", got)
	}
}

func TestParseMetadataSliders_ValidSliders(t *testing.T) {
	meta := `{"summary":"test","sliders":{"critical_rigor":5,"frankness":1}}`
	got := parseMetadataSliders(meta)
	if got == nil {
		t.Fatal("expected non-nil sliders")
	}
	if got["critical_rigor"] != 5 {
		t.Errorf("critical_rigor: want 5, got %d", got["critical_rigor"])
	}
	if got["frankness"] != 1 {
		t.Errorf("frankness: want 1, got %d", got["frankness"])
	}
	if len(got) != 2 {
		t.Errorf("expected 2 sliders, got %d", len(got))
	}
}

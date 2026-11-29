package api

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/kear07/ghost-server/internal/auth"
	"github.com/kear07/ghost-server/internal/config"
	"github.com/kear07/ghost-server/internal/mcp"
	"github.com/kear07/ghost-server/internal/provider"
	"github.com/kear07/ghost-server/internal/session"
	"github.com/kear07/ghost-server/internal/testutil"
)

// ---------------------------------------------------------------------------
// Mocks / helpers
// ---------------------------------------------------------------------------

// mockStore is a minimal in-memory implementation of SessionStore + AgentStore for testing.
type mockStore struct {
	sessions      map[string]*session.Session
	messages      map[string][]*session.Message // sessionID -> messages
	parts         map[string][]*session.Part    // messageID -> parts (also sessionID->parts)
	todos         map[string][]*session.Todo
	agents        map[string]*session.Agent
	sessionAgents map[string][]session.SessionAgent // sessionID -> []SessionAgent
}

func newMockStore() *mockStore {
	return &mockStore{
		sessions:      make(map[string]*session.Session),
		messages:      make(map[string][]*session.Message),
		parts:         make(map[string][]*session.Part),
		todos:         make(map[string][]*session.Todo),
		agents:        make(map[string]*session.Agent),
		sessionAgents: make(map[string][]session.SessionAgent),
	}
}

func (m *mockStore) CreateSession(s *session.Session) error {
	now := time.Now().UTC()
	if s.CreatedAt.IsZero() {
		s.CreatedAt = now
	}
	if s.UpdatedAt.IsZero() {
		s.UpdatedAt = now
	}
	m.sessions[s.ID] = s
	return nil
}

func (m *mockStore) GetSession(id string) (*session.Session, error) {
	s, ok := m.sessions[id]
	if !ok {
		return nil, fmt.Errorf("session %q not found", id)
	}
	return s, nil
}

func (m *mockStore) ListSessions() ([]*session.Session, error) {
	out := make([]*session.Session, 0, len(m.sessions))
	for _, s := range m.sessions {
		out = append(out, s)
	}
	return out, nil
}

func (m *mockStore) UpdateSession(id string, title string) error {
	s, ok := m.sessions[id]
	if !ok {
		return fmt.Errorf("session %q not found", id)
	}
	s.Title = title
	s.UpdatedAt = time.Now().UTC()
	return nil
}

func (m *mockStore) UpdateSessionModel(id string, providerID, modelID, variant string) error {
	s, ok := m.sessions[id]
	if !ok {
		return fmt.Errorf("session %q not found", id)
	}
	s.ProviderID = providerID
	s.ModelID = modelID
	s.Variant = variant
	s.UpdatedAt = time.Now().UTC()
	return nil
}

func (m *mockStore) DeleteSession(id string) error {
	if _, ok := m.sessions[id]; !ok {
		return fmt.Errorf("session %q not found", id)
	}
	delete(m.sessions, id)
	return nil
}

func (m *mockStore) DeleteMessage(messageID string) error {
	// Remove parts for this message
	delete(m.parts, messageID)
	// Remove from all session message lists
	for sid, msgs := range m.messages {
		for i, msg := range msgs {
			if msg.ID == messageID {
				m.messages[sid] = append(msgs[:i], msgs[i+1:]...)
				return nil
			}
		}
	}
	return nil
}

func (m *mockStore) GetMessages(sessionID string) ([]*session.Message, error) {
	return m.messages[sessionID], nil
}

func (m *mockStore) GetMessagesPage(req session.MessagePageRequest) (*session.MessagesPage, error) {
	all := m.messages[req.SessionID]
	limit := req.Limit
	if limit <= 0 {
		limit = 50
	}

	// Filter by cursor if provided.
	var filtered []*session.Message
	if req.BeforeTime != nil {
		for _, msg := range all {
			if msg.CreatedAt.Before(*req.BeforeTime) || (msg.CreatedAt.Equal(*req.BeforeTime) && msg.ID < req.BeforeID) {
				filtered = append(filtered, msg)
			}
		}
	} else {
		filtered = all
	}

	// Get the last `limit` messages (most recent).
	hasMore := len(filtered) > limit
	start := 0
	if hasMore {
		start = len(filtered) - limit
	}
	page := filtered[start:]

	var nextCursor string
	if hasMore && len(page) > 0 {
		oldest := page[0]
		nextCursor = oldest.CreatedAt.UTC().Format("2006-01-02T15:04:05.999999999Z07:00") + "|" + oldest.ID
	}

	return &session.MessagesPage{
		Messages:   page,
		HasMore:    hasMore,
		NextCursor: nextCursor,
		Total:      len(all),
	}, nil
}

func (m *mockStore) CountMessages(sessionID string) (int, error) {
	return len(m.messages[sessionID]), nil
}

func (m *mockStore) GetSessionParts(sessionID string) ([]*session.Part, error) {
	return m.parts["session:"+sessionID], nil
}

func (m *mockStore) GetPartsForMessages(messageIDs []string) ([]*session.Part, error) {
	idSet := make(map[string]bool, len(messageIDs))
	for _, id := range messageIDs {
		idSet[id] = true
	}
	var out []*session.Part
	for _, parts := range m.parts {
		for _, p := range parts {
			if idSet[p.MessageID] {
				out = append(out, p)
			}
		}
	}
	return out, nil
}

func (m *mockStore) GetTodos(sessionID string) ([]*session.Todo, error) {
	return m.todos[sessionID], nil
}

// ── AgentStore methods ──────────────────────────────────────────────────────

func (m *mockStore) CreateAgent(a *session.Agent) error {
	now := time.Now().UTC()
	if a.CreatedAt.IsZero() {
		a.CreatedAt = now
	}
	if a.UpdatedAt.IsZero() {
		a.UpdatedAt = now
	}
	m.agents[a.ID] = a
	return nil
}

func (m *mockStore) GetAgent(id string) (*session.Agent, error) {
	a, ok := m.agents[id]
	if !ok {
		return nil, fmt.Errorf("agent %q not found", id)
	}
	return a, nil
}

func (m *mockStore) ListAgents(includeArchived bool) ([]*session.Agent, error) {
	out := make([]*session.Agent, 0, len(m.agents))
	for _, a := range m.agents {
		if !includeArchived && a.Archived {
			continue
		}
		out = append(out, a)
	}
	return out, nil
}

func (m *mockStore) UpdateAgent(id string, updates map[string]interface{}) error {
	a, ok := m.agents[id]
	if !ok {
		return fmt.Errorf("agent %q not found", id)
	}
	if v, ok := updates["name"].(string); ok {
		a.Name = v
	}
	if v, ok := updates["role"].(string); ok {
		a.Role = v
	}
	if v, ok := updates["emoji"].(string); ok {
		a.Emoji = v
	}
	if v, ok := updates["tone"].(string); ok {
		a.Tone = v
	}
	if v, ok := updates["behavior"].(string); ok {
		a.Behavior = v
	}
	a.UpdatedAt = time.Now().UTC()
	return nil
}

func (m *mockStore) DeleteAgent(id string) error {
	if _, ok := m.agents[id]; !ok {
		return fmt.Errorf("agent %q not found", id)
	}
	delete(m.agents, id)
	return nil
}

func (m *mockStore) BulkUpsertAgents(agents []*session.Agent) (int, int, error) {
	created, updated := 0, 0
	for _, a := range agents {
		if _, exists := m.agents[a.ID]; exists {
			updated++
		} else {
			created++
		}
		now := time.Now().UTC()
		if a.CreatedAt.IsZero() {
			a.CreatedAt = now
		}
		a.UpdatedAt = now
		m.agents[a.ID] = a
	}
	return created, updated, nil
}

func (m *mockStore) AddAgentToSession(sessionID, agentID, role string) error {
	sa := session.SessionAgent{
		SessionID: sessionID,
		AgentID:   agentID,
		Role:      role,
		JoinedAt:  time.Now().UTC(),
	}
	m.sessionAgents[sessionID] = append(m.sessionAgents[sessionID], sa)
	return nil
}

func (m *mockStore) CreateAgentSession(sess *session.Session, agentID, role string) error {
	if err := m.CreateSession(sess); err != nil {
		return err
	}
	return m.AddAgentToSession(sess.ID, agentID, role)
}

func (m *mockStore) GetSessionAgents(sessionID string) ([]session.SessionAgent, error) {
	return m.sessionAgents[sessionID], nil
}

func (m *mockStore) ListAllSessionAgents() (map[string][]session.SessionAgent, error) {
	return m.sessionAgents, nil
}

func (m *mockStore) RemoveAgentFromSession(sessionID, agentID string) error {
	agents := m.sessionAgents[sessionID]
	for i, sa := range agents {
		if sa.AgentID == agentID {
			m.sessionAgents[sessionID] = append(agents[:i], agents[i+1:]...)
			return nil
		}
	}
	return fmt.Errorf("agent %q not in session %q", agentID, sessionID)
}

// mockEngine implements EngineInterface for testing.
type mockEngine struct {
	promptCalled bool
	abortCalled  bool
	generateText func(ctx context.Context, systemPrompt, userPrompt, providerID, modelID string) (string, error)
}

func (e *mockEngine) PromptRaw(_ context.Context, sessionID, directory string, body json.RawMessage) error {
	e.promptCalled = true
	return nil
}

func (e *mockEngine) Abort(sessionID string) {
	e.abortCalled = true
}

func (e *mockEngine) CompactSession(_ context.Context, sessionID, directory, providerID, modelID string) error {
	return nil
}

func (e *mockEngine) GenerateText(ctx context.Context, systemPrompt, userPrompt, providerID, modelID string) (string, error) {
	if e.generateText != nil {
		return e.generateText(ctx, systemPrompt, userPrompt, providerID, modelID)
	}
	return `{"name":"Mock Agent","role":"Assistente Geral","emoji":"🤖","avatar":"","summary":"","behavior":"","tone":"equilibrado"}`, nil
}

func (e *mockEngine) ActiveSessionIDs() []string { return nil }

// mockRegistry implements ProviderRegistry for testing.
type mockRegistry struct{}

func (r *mockRegistry) AllModels() map[string][]provider.Model {
	return map[string][]provider.Model{
		"github-copilot": {
			{ID: "claude-opus-4.6", Name: "Claude Opus 4.6", Status: "active"},
			{ID: "gpt-4o", Name: "GPT-4o", Status: "active"},
		},
	}
}

// newTestRouter creates a router with mocked dependencies for testing.
func newTestRouter(t *testing.T) (http.Handler, *mockStore) {
	t.Helper()
	store := newMockStore()
	hub := NewSSEHub()
	questions := NewQuestionManager()
	authMgr := auth.NewManager(t.TempDir())
mcpMgr := mcp.NewManager(map[string]config.MCPConfig{}, t.TempDir())
	t.Cleanup(mcpMgr.CloseAll)

	deps := &Dependencies{
		Store:     store,
		Agents:    store,
		Hub:       hub,
		Engine:    &stubEngine{},
		Registry:  &mockRegistry{},
		Config:    &config.Config{},
		Questions: questions,
		Auth:      authMgr,
		MCP:       mcpMgr,
	}

	return NewRouter(deps), store
}

// stubEngine is a simple stub for EngineInterface.
type stubEngine struct{}

func (e *stubEngine) PromptRaw(_ context.Context, sessionID, directory string, body json.RawMessage) error {
	return nil
}
func (e *stubEngine) Abort(sessionID string) {}
func (e *stubEngine) CompactSession(_ context.Context, sessionID, directory, providerID, modelID string) error {
	return nil
}
func (e *stubEngine) GenerateText(_ context.Context, systemPrompt, userPrompt, providerID, modelID string) (string, error) {
	return `{"name":"Test Agent","role":"Assistente Geral","emoji":"🤖","avatar":"/images/agents/16-general-assistant.png","summary":"Test","behavior":"Test","tone":"equilibrado"}`, nil
}

func (e *stubEngine) ActiveSessionIDs() []string { return nil }

// doJSON is a test helper that makes a JSON request and returns the response.
func doJSON(t *testing.T, handler http.Handler, method, path string, body any) *httptest.ResponseRecorder {
	t.Helper()
	var bodyReader io.Reader
	if body != nil {
		data, _ := json.Marshal(body)
		bodyReader = bytes.NewReader(data)
	}
	req := httptest.NewRequest(method, path, bodyReader)
	req.Header.Set("Content-Type", contentTypeJSON)
	req.Header.Set("x-opencode-directory", "/tmp/test")
	req.Host = testHostAddr
	rr := httptest.NewRecorder()
	handler.ServeHTTP(rr, req)
	return rr
}

// ---------------------------------------------------------------------------
// Health
// ---------------------------------------------------------------------------

func TestHealthEndpoint(t *testing.T) {
	handler, _ := newTestRouter(t)
	rr := doJSON(t, handler, "GET", "/healthz", nil)

	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
	}

	var resp map[string]string
	json.Unmarshal(rr.Body.Bytes(), &resp)
	if resp["status"] != "ok" {
		t.Errorf("status = %q, want %q", resp["status"], "ok")
	}
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

func TestCreateSession(t *testing.T) {
	handler, store := newTestRouter(t)

	rr := doJSON(t, handler, "POST", "/session", map[string]string{"title": "My Session"})

	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d. Body: %s", rr.Code, http.StatusOK, rr.Body.String())
	}

	var resp map[string]any
	json.Unmarshal(rr.Body.Bytes(), &resp)
	if resp["id"] == nil || resp["id"] == "" {
		t.Error("expected non-empty session id")
	}

	// Verify it was stored
	if len(store.sessions) != 1 {
		t.Errorf("store has %d sessions, want 1", len(store.sessions))
	}
}

func TestListSessions(t *testing.T) {
	handler, store := newTestRouter(t)

	// Create two sessions
	store.CreateSession(&session.Session{ID: "s1", Title: "First"})
	store.CreateSession(&session.Session{ID: "s2", Title: "Second"})

	rr := doJSON(t, handler, "GET", "/session", nil)

	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
	}

	var sessions []map[string]any
	json.Unmarshal(rr.Body.Bytes(), &sessions)
	if len(sessions) != 2 {
		t.Errorf("got %d sessions, want 2", len(sessions))
	}
}

func TestListSessionsEmpty(t *testing.T) {
	handler, _ := newTestRouter(t)

	rr := doJSON(t, handler, "GET", "/session", nil)
	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
	}

	var sessions []map[string]any
	json.Unmarshal(rr.Body.Bytes(), &sessions)
	if len(sessions) != 0 {
		t.Errorf("got %d sessions, want 0", len(sessions))
	}
}

func TestDeleteSession(t *testing.T) {
	handler, store := newTestRouter(t)
	store.CreateSession(&session.Session{ID: "del-1", Title: "Delete me"})

	rr := doJSON(t, handler, "DELETE", "/session/del-1", nil)
	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
	}

	if len(store.sessions) != 0 {
		t.Error("session should have been deleted")
	}
}

func TestDeleteSessionNotFound(t *testing.T) {
	handler, _ := newTestRouter(t)

	rr := doJSON(t, handler, "DELETE", "/session/nonexistent", nil)
	if rr.Code != http.StatusInternalServerError {
		t.Fatalf("status = %d, want %d", rr.Code, http.StatusInternalServerError)
	}
}

func TestUpdateSession(t *testing.T) {
	handler, store := newTestRouter(t)
	store.CreateSession(&session.Session{ID: "upd-1", Title: "Old"})

	rr := doJSON(t, handler, "PATCH", "/session/upd-1", map[string]string{"title": "New"})
	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d. Body: %s", rr.Code, http.StatusOK, rr.Body.String())
	}

	s := store.sessions["upd-1"]
	if s.Title != "New" {
		t.Errorf("title = %q, want %q", s.Title, "New")
	}
}

// ---------------------------------------------------------------------------
// GET /session/{id} — handleGetSession with agent enrichment
// ---------------------------------------------------------------------------

func TestGetSession_WithAgents(t *testing.T) {
	handler, store := newTestRouter(t)

	store.sessions["s1"] = &session.Session{
		ID:    "s1",
		Title: "Test Session",
	}
	store.sessionAgents["s1"] = []session.SessionAgent{
		{SessionID: "s1", AgentID: "agent-1", Role: "primary"},
	}

	rr := doJSON(t, handler, "GET", "/session/s1", nil)
	if rr.Code != 200 {
		t.Fatalf("status = %d, want 200; body: %s", rr.Code, rr.Body.String())
	}

	var resp map[string]any
	if err := json.Unmarshal(rr.Body.Bytes(), &resp); err != nil {
		t.Fatalf("json unmarshal: %v", err)
	}
	agents, ok := resp["agents"].([]any)
	if !ok || len(agents) == 0 {
		t.Fatalf("expected agents array with 1 item, got %v", resp["agents"])
	}
	first := agents[0].(map[string]any)
	if first["agentId"] != "agent-1" {
		t.Errorf("agentId = %v, want %q", first["agentId"], "agent-1")
	}
	if first["role"] != "primary" {
		t.Errorf("role = %v, want %q", first["role"], "primary")
	}
}

func TestGetSession_NotFound(t *testing.T) {
	handler, _ := newTestRouter(t)

	rr := doJSON(t, handler, "GET", "/session/nonexistent", nil)
	if rr.Code != 404 {
		t.Fatalf("status = %d, want 404", rr.Code)
	}
}

func TestGetSession_NoAgents(t *testing.T) {
	handler, store := newTestRouter(t)

	store.sessions["s2"] = &session.Session{
		ID:    "s2",
		Title: "Session Without Agents",
	}

	rr := doJSON(t, handler, "GET", "/session/s2", nil)
	if rr.Code != 200 {
		t.Fatalf("status = %d, want 200", rr.Code)
	}

	var resp map[string]any
	if err := json.Unmarshal(rr.Body.Bytes(), &resp); err != nil {
		t.Fatalf("json unmarshal: %v", err)
	}
	// agents should be null/absent when none linked
	if agents, ok := resp["agents"]; ok && agents != nil {
		arr, isArr := agents.([]any)
		if isArr && len(arr) > 0 {
			t.Errorf("expected empty agents, got %v", agents)
		}
	}
}

func TestGetSessionMessages(t *testing.T) {
	handler, store := newTestRouter(t)
	store.CreateSession(&session.Session{ID: "msg-s", Title: "Msgs"})
	store.messages["msg-s"] = []*session.Message{
		{ID: "m1", SessionID: "msg-s", Role: "user"},
	}
	store.parts["session:msg-s"] = []*session.Part{
		{ID: "p1", MessageID: "m1", SessionID: "msg-s", Type: "text", Text: "hello"},
	}

	rr := doJSON(t, handler, "GET", "/session/msg-s/message", nil)
	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
	}

	var msgs []map[string]any
	json.Unmarshal(rr.Body.Bytes(), &msgs)
	if len(msgs) != 1 {
		t.Errorf("got %d messages, want 1", len(msgs))
	}
}

// ---------------------------------------------------------------------------
// Paginated Messages
// ---------------------------------------------------------------------------

func TestGetSessionMessagesPaginated(t *testing.T) {
	t.Run("retorna_primeira_página_com_limit", func(t *testing.T) {
		handler, store := newTestRouter(t)
		store.CreateSession(&session.Session{ID: "pag-s", Title: "Paginated"})

		now := time.Now().UTC()
		msgs := make([]*session.Message, 5)
		for i := range msgs {
			msgs[i] = &session.Message{
				ID:        fmt.Sprintf("m-%d", i),
				SessionID: "pag-s",
				Role:      "user",
				CreatedAt: now.Add(time.Duration(i) * time.Second),
			}
		}
		store.messages["pag-s"] = msgs
		for _, m := range msgs {
			store.parts["msg:"+m.ID] = []*session.Part{
				{ID: "p-" + m.ID, MessageID: m.ID, SessionID: "pag-s", Type: "text", Text: "hi"},
			}
		}

		rr := doJSON(t, handler, "GET", "/session/pag-s/message?limit=3", nil)
		if rr.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d. Body: %s", rr.Code, http.StatusOK, rr.Body.String())
		}

		var resp paginatedMessagesResponse
		if err := json.Unmarshal(rr.Body.Bytes(), &resp); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}

		if len(resp.Messages) != 3 {
			t.Errorf("got %d messages, want 3", len(resp.Messages))
		}
		if resp.Total != 5 {
			t.Errorf("total = %d, want 5", resp.Total)
		}
		if !resp.HasMore {
			t.Error("expected hasMore = true")
		}
		if resp.NextCursor == "" {
			t.Error("expected non-empty nextCursor")
		}
	})

	t.Run("segunda_página_via_cursor", func(t *testing.T) {
		handler, store := newTestRouter(t)
		store.CreateSession(&session.Session{ID: "pag2-s", Title: "Paginated2"})

		now := time.Now().UTC()
		msgs := make([]*session.Message, 5)
		for i := range msgs {
			msgs[i] = &session.Message{
				ID:        fmt.Sprintf("m-%d", i),
				SessionID: "pag2-s",
				Role:      "user",
				CreatedAt: now.Add(time.Duration(i) * time.Second),
			}
		}
		store.messages["pag2-s"] = msgs
		for _, m := range msgs {
			store.parts["msg:"+m.ID] = []*session.Part{
				{ID: "p-" + m.ID, MessageID: m.ID, SessionID: "pag2-s", Type: "text", Text: "hi"},
			}
		}

		// First page
		rr1 := doJSON(t, handler, "GET", "/session/pag2-s/message?limit=3", nil)
		var first paginatedMessagesResponse
		json.Unmarshal(rr1.Body.Bytes(), &first)

		// Second page
		rr2 := doJSON(t, handler, "GET", "/session/pag2-s/message?limit=3&before="+first.NextCursor, nil)
		if rr2.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d. Body: %s", rr2.Code, http.StatusOK, rr2.Body.String())
		}

		var second paginatedMessagesResponse
		json.Unmarshal(rr2.Body.Bytes(), &second)

		if len(second.Messages) != 2 {
			t.Errorf("got %d messages on second page, want 2", len(second.Messages))
		}
		if second.HasMore {
			t.Error("expected hasMore = false on last page")
		}
	})

	t.Run("sem_params_retorna_legacy_array", func(t *testing.T) {
		handler, store := newTestRouter(t)
		store.CreateSession(&session.Session{ID: "legacy-s", Title: "Legacy"})
		store.messages["legacy-s"] = []*session.Message{
			{ID: "m1", SessionID: "legacy-s", Role: "user"},
		}
		store.parts["session:legacy-s"] = []*session.Part{
			{ID: "p1", MessageID: "m1", SessionID: "legacy-s", Type: "text", Text: "hello"},
		}

		rr := doJSON(t, handler, "GET", "/session/legacy-s/message", nil)
		if rr.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
		}

		// Legacy returns a raw JSON array, not the paginated envelope.
		var msgs []map[string]any
		if err := json.Unmarshal(rr.Body.Bytes(), &msgs); err != nil {
			t.Fatalf("legacy response should be a JSON array: %v", err)
		}
		if len(msgs) != 1 {
			t.Errorf("got %d messages, want 1", len(msgs))
		}
	})

	t.Run("sessão_vazia_retorna_lista_vazia", func(t *testing.T) {
		handler, store := newTestRouter(t)
		store.CreateSession(&session.Session{ID: "empty-s", Title: "Empty"})

		rr := doJSON(t, handler, "GET", "/session/empty-s/message?limit=10", nil)
		if rr.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
		}

		var resp paginatedMessagesResponse
		json.Unmarshal(rr.Body.Bytes(), &resp)

		if len(resp.Messages) != 0 {
			t.Errorf("got %d messages, want 0", len(resp.Messages))
		}
		if resp.Total != 0 {
			t.Errorf("total = %d, want 0", resp.Total)
		}
		if resp.HasMore {
			t.Error("expected hasMore = false")
		}
	})

	t.Run("cursor_inválido_retorna_400", func(t *testing.T) {
		handler, store := newTestRouter(t)
		store.CreateSession(&session.Session{ID: "bad-s", Title: "Bad"})

		rr := doJSON(t, handler, "GET", "/session/bad-s/message?limit=10&before=invalid", nil)
		if rr.Code != http.StatusBadRequest {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusBadRequest)
		}
	})

	t.Run("cursor_com_timestamp_inválido_retorna_400", func(t *testing.T) {
		handler, store := newTestRouter(t)
		store.CreateSession(&session.Session{ID: "bad2-s", Title: "Bad2"})

		rr := doJSON(t, handler, "GET", "/session/bad2-s/message?limit=10&before=not-a-time|some-id", nil)
		if rr.Code != http.StatusBadRequest {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusBadRequest)
		}
	})

	t.Run("mensagens_incluem_parts_corretas", func(t *testing.T) {
		handler, store := newTestRouter(t)
		store.CreateSession(&session.Session{ID: "parts-s", Title: "Parts"})

		now := time.Now().UTC()
		store.messages["parts-s"] = []*session.Message{
			{ID: "m1", SessionID: "parts-s", Role: "user", CreatedAt: now},
			{ID: "m2", SessionID: "parts-s", Role: "assistant", CreatedAt: now.Add(time.Second)},
		}
		store.parts["msg:m1"] = []*session.Part{
			{ID: "p1", MessageID: "m1", SessionID: "parts-s", Type: "text", Text: "question"},
		}
		store.parts["msg:m2"] = []*session.Part{
			{ID: "p2", MessageID: "m2", SessionID: "parts-s", Type: "text", Text: "answer"},
			{ID: "p3", MessageID: "m2", SessionID: "parts-s", Type: "tool", ToolName: "bash", ToolStatus: "completed"},
		}

		rr := doJSON(t, handler, "GET", "/session/parts-s/message?limit=10", nil)
		if rr.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
		}

		var resp paginatedMessagesResponse
		json.Unmarshal(rr.Body.Bytes(), &resp)

		if len(resp.Messages) != 2 {
			t.Fatalf("got %d messages, want 2", len(resp.Messages))
		}

		// Find the assistant message (m2) — should have 2 parts.
		for _, msg := range resp.Messages {
			if msg.Info.ID == "m2" {
				if len(msg.Parts) != 2 {
					t.Errorf("m2 has %d parts, want 2", len(msg.Parts))
				}
			}
			if msg.Info.ID == "m1" {
				if len(msg.Parts) != 1 {
					t.Errorf("m1 has %d parts, want 1", len(msg.Parts))
				}
			}
		}
	})
}

func TestGetSessionTodos(t *testing.T) {
	handler, store := newTestRouter(t)
	store.CreateSession(&session.Session{ID: "todo-s", Title: "Todos"})
	store.todos["todo-s"] = []*session.Todo{
		{ID: "t1", SessionID: "todo-s", Content: "Do something", Status: "pending", Priority: "high"},
	}

	rr := doJSON(t, handler, "GET", "/session/todo-s/todo", nil)
	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
	}

	var todos []map[string]any
	json.Unmarshal(rr.Body.Bytes(), &todos)
	if len(todos) != 1 {
		t.Errorf("got %d todos, want 1", len(todos))
	}
}

// ---------------------------------------------------------------------------
// Prompt / Abort
// ---------------------------------------------------------------------------

func TestPromptReturns202(t *testing.T) {
	handler, store := newTestRouter(t)
	store.CreateSession(&session.Session{ID: "prompt-s", Title: "Prompt"})

	body := map[string]any{
		"parts": []map[string]any{
			{"type": "text", "text": "Hello!"},
		},
		"model": map[string]string{
			"providerID": "github-copilot",
			"modelID":    "claude-opus-4.6",
		},
	}
	rr := doJSON(t, handler, "POST", "/session/prompt-s/prompt_async", body)
	if rr.Code != http.StatusNoContent {
		t.Fatalf("status = %d, want %d. Body: %s", rr.Code, http.StatusNoContent, rr.Body.String())
	}
}

func TestAbortReturns200(t *testing.T) {
	handler, store := newTestRouter(t)
	store.CreateSession(&session.Session{ID: "abort-s", Title: "Abort"})

	rr := doJSON(t, handler, "POST", "/session/abort-s/abort", nil)
	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
	}
}

// ---------------------------------------------------------------------------
// Providers
// ---------------------------------------------------------------------------

func TestListProviders(t *testing.T) {
	handler, _ := newTestRouter(t)

	rr := doJSON(t, handler, "GET", "/config/providers", nil)
	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
	}

	var resp map[string]any
	json.Unmarshal(rr.Body.Bytes(), &resp)
	providers, ok := resp["providers"].([]any)
	if !ok {
		t.Fatal("expected providers array")
	}
	if len(providers) != 1 {
		t.Errorf("got %d providers, want 1", len(providers))
	}
}

func TestListProviderStatus(t *testing.T) {
	handler, _ := newTestRouter(t)

	rr := doJSON(t, handler, "GET", "/provider", nil)
	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
	}

	var statuses []map[string]any
	json.Unmarshal(rr.Body.Bytes(), &statuses)
	if len(statuses) != 1 {
		t.Errorf("got %d statuses, want 1", len(statuses))
	}
}

// ---------------------------------------------------------------------------
// MCP
// ---------------------------------------------------------------------------

func TestListMCP(t *testing.T) {
	handler, _ := newTestRouter(t)

	rr := doJSON(t, handler, "GET", "/mcp", nil)
	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
	}
}

// ---------------------------------------------------------------------------
// Questions
// ---------------------------------------------------------------------------

func TestQuestionReplyNotFound(t *testing.T) {
	handler, _ := newTestRouter(t)

	rr := doJSON(t, handler, "POST", "/question/nonexistent/reply", map[string]any{
		"answers": []string{"yes"},
	})
	if rr.Code != http.StatusNotFound {
		t.Fatalf("status = %d, want %d", rr.Code, http.StatusNotFound)
	}
}

func TestQuestionRejectNotFound(t *testing.T) {
	handler, _ := newTestRouter(t)

	rr := doJSON(t, handler, "POST", "/question/nonexistent/reject", nil)
	if rr.Code != http.StatusNotFound {
		t.Fatalf("status = %d, want %d", rr.Code, http.StatusNotFound)
	}
}

// ---------------------------------------------------------------------------
// CORS
// ---------------------------------------------------------------------------

func TestCORSOptions(t *testing.T) {
	handler, _ := newTestRouter(t)

	req := httptest.NewRequest("OPTIONS", "/session", nil)
	req.Host = testHostAddr
	req.Header.Set("Origin", "http://localhost:3201")
	rr := httptest.NewRecorder()
	handler.ServeHTTP(rr, req)

	if rr.Code != http.StatusNoContent {
		t.Fatalf("status = %d, want %d", rr.Code, http.StatusNoContent)
	}

	if got := rr.Header().Get("Access-Control-Allow-Origin"); got != "http://localhost:3201" {
		t.Errorf("expected CORS Allow-Origin to echo localhost origin, got %q", got)
	}
}

// ---------------------------------------------------------------------------
// QuestionManager unit tests
// ---------------------------------------------------------------------------

func TestQuestionManagerAskReply(t *testing.T) {
	qm := NewQuestionManager()

	ch := qm.Ask("q1")

	// Channel is buffered (cap 1), so Reply does not block.
	qm.Reply("q1", []any{"answer1"})

	reply := testutil.WaitRecv(t, ch, "timeout waiting for reply")
	if reply.Rejected {
		t.Error("expected non-rejected reply")
	}
	if len(reply.Answers) != 1 {
		t.Errorf("expected 1 answer, got %d", len(reply.Answers))
	}
}

func TestQuestionManagerAskReject(t *testing.T) {
	qm := NewQuestionManager()

	ch := qm.Ask("q2")

	// Channel is buffered (cap 1), so Reject does not block.
	qm.Reject("q2")

	reply := testutil.WaitRecv(t, ch, "timeout waiting for rejection")
	if !reply.Rejected {
		t.Error("expected rejected reply")
	}
}

func TestQuestionManagerReplyNotFound(t *testing.T) {
	qm := NewQuestionManager()
	err := qm.Reply("nonexistent", nil)
	if err == nil {
		t.Error("expected error for nonexistent question")
	}
}

func TestQuestionManagerCancel(t *testing.T) {
	qm := NewQuestionManager()

	// Ask creates a pending entry
	qm.Ask("q-cancel")

	// Cancel should remove the entry without blocking
	qm.Cancel("q-cancel")

	// Reply after cancel should return error (entry was cleaned up)
	err := qm.Reply("q-cancel", []any{"late"})
	if err == nil {
		t.Error("expected error for cancelled question — pending map should be cleaned up")
	}
}

func TestQuestionManagerCancelNonexistent(t *testing.T) {
	qm := NewQuestionManager()
	// Cancel on nonexistent should not panic
	qm.Cancel("does-not-exist")
}

// mockBroadcaster records BroadcastRaw calls for testing.
// Thread-safe: uses a channel to signal calls (avoids data races with goroutines).
type mockBroadcaster struct {
	mu    sync.Mutex
	calls []struct {
		directory string
		event     any
	}
	called chan struct{} // signaled on each BroadcastRaw call
}

func newMockBroadcaster() *mockBroadcaster {
	return &mockBroadcaster{called: make(chan struct{}, 10)}
}

func (m *mockBroadcaster) BroadcastRaw(directory string, event any) {
	m.mu.Lock()
	m.calls = append(m.calls, struct {
		directory string
		event     any
	}{directory, event})
	m.mu.Unlock()
	m.called <- struct{}{}
}

func (m *mockBroadcaster) waitForCall(t *testing.T) {
	t.Helper()
	testutil.WaitSignal(t, m.called, "timeout waiting for broadcast call")
}

func (m *mockBroadcaster) getCalls() []struct {
	directory string
	event     any
} {
	m.mu.Lock()
	defer m.mu.Unlock()
	cp := make([]struct {
		directory string
		event     any
	}, len(m.calls))
	copy(cp, m.calls)
	return cp
}

func TestQuestionManagerReplyEmitsSSE(t *testing.T) {
	qm := NewQuestionManager()
	mb := newMockBroadcaster()
	qm.SetBroadcaster(mb)

	ch := qm.Ask("q-sse")
	go func() {
		qm.Reply("q-sse", []any{"answer"})
	}()

	testutil.WaitRecv(t, ch, "timeout waiting for reply")

	// Wait for the broadcast call (non-flaky channel-based sync)
	mb.waitForCall(t)

	calls := mb.getCalls()
	if len(calls) != 1 {
		t.Fatalf("expected 1 broadcast call, got %d", len(calls))
	}
	evt := calls[0].event.(map[string]any)
	if evt["type"] != "question.replied" {
		t.Errorf("expected type=question.replied, got %v", evt["type"])
	}
	props := evt["properties"].(map[string]any)
	if props["requestID"] != "q-sse" {
		t.Errorf("expected requestID=q-sse, got %v", props["requestID"])
	}
}

func TestQuestionManagerRejectEmitsSSE(t *testing.T) {
	qm := NewQuestionManager()
	mb := newMockBroadcaster()
	qm.SetBroadcaster(mb)

	ch := qm.Ask("q-sse-reject")
	go func() {
		qm.Reject("q-sse-reject")
	}()

	testutil.WaitRecv(t, ch, "timeout waiting for reject")

	mb.waitForCall(t)

	calls := mb.getCalls()
	if len(calls) != 1 {
		t.Fatalf("expected 1 broadcast call, got %d", len(calls))
	}
	evt := calls[0].event.(map[string]any)
	if evt["type"] != "question.rejected" {
		t.Errorf("expected type=question.rejected, got %v", evt["type"])
	}
}

// ---------------------------------------------------------------------------
// SSEHub unit tests
// ---------------------------------------------------------------------------

func TestSSEHubBroadcast(t *testing.T) {
	hub := NewSSEHub()

	ch := make(chan SSEEvent, 16)
	hub.Register("/test", ch)

	event := SSEEvent{Type: "test.event", Properties: "hello"}
	hub.Broadcast("/test", event)

	got := testutil.WaitRecv(t, ch, "timeout waiting for broadcast")
	if got.Type != "test.event" {
		t.Errorf("Type = %q, want %q", got.Type, "test.event")
	}

	hub.Unregister("/test", ch)
}

func TestSSEHubBroadcastWrongDirectory(t *testing.T) {
	hub := NewSSEHub()

	ch := make(chan SSEEvent, 16)
	hub.Register("/dir-a", ch)

	// Broadcasting to /dir-b should not reach /dir-a
	hub.Broadcast("/dir-b", SSEEvent{Type: "missed"})

	testutil.RequireNoRecv(t, ch, "should not have received event for different directory")

	hub.Unregister("/dir-a", ch)
}

func TestSSEHubClientCount_Atomic(t *testing.T) {
	hub := NewSSEHub()

	if got := hub.ClientCount(); got != 0 {
		t.Fatalf("ClientCount() = %d, want 0", got)
	}

	ch1 := make(chan SSEEvent, 1)
	ch2 := make(chan SSEEvent, 1)
	ch3 := make(chan SSEEvent, 1)

	hub.Register("/a", ch1)
	hub.Register("/a", ch2)
	hub.Register("/b", ch3)

	if got := hub.ClientCount(); got != 3 {
		t.Fatalf("ClientCount() = %d, want 3", got)
	}

	hub.Unregister("/a", ch1)
	if got := hub.ClientCount(); got != 2 {
		t.Fatalf("ClientCount() after unregister = %d, want 2", got)
	}

	hub.Unregister("/a", ch2)
	hub.Unregister("/b", ch3)
	if got := hub.ClientCount(); got != 0 {
		t.Fatalf("ClientCount() after all unregistered = %d, want 0", got)
	}
}

func TestSSEHubKeepalive_SkipsWhenNoClients(t *testing.T) {
	hub := NewSSEHub()

	// broadcastKeepalive with 0 clients should not panic
	hub.broadcastKeepalive(time.Now())

	// Register a client, send keepalive, verify it arrives
	ch := make(chan SSEEvent, 16)
	hub.Register("/test", ch)

	hub.broadcastKeepalive(time.Now())

	got := testutil.WaitRecv(t, ch, "timeout waiting for keepalive")
	if got.Type != "heartbeat" {
		t.Errorf("Type = %q, want %q", got.Type, "heartbeat")
	}

	hub.Unregister("/test", ch)

	// After unregister, keepalive should be a no-op again (no panic, no blocking)
	hub.broadcastKeepalive(time.Now())
}

// NITRO-253: heartbeat deve ter ID sequencial pra não envenenar lastEventId do frontend.
// Sem ID, o campo "id: 0" faz o cliente reconectar com Last-Event-ID:0 → replay de 512 eventos.
func TestSSEHubKeepalive_AssignsSequentialID(t *testing.T) {
	hub := NewSSEHub()

	// Broadcast normal pra avançar o eventSeq
	ch := make(chan SSEEvent, 16)
	hub.Register("/test", ch)

	hub.Broadcast("/test", SSEEvent{Type: "dummy"})
	ev1 := <-ch
	if ev1.ID == 0 {
		t.Fatal("Broadcast should assign non-zero ID")
	}

	// Heartbeat deve continuar a sequência, não resetar pra 0
	hub.broadcastKeepalive(time.Now())

	got := testutil.WaitRecv(t, ch, "timeout waiting for heartbeat")
	if got.ID == 0 {
		t.Fatal("heartbeat ID must not be 0 — causes Last-Event-ID:0 replay loop on reconnect")
	}
	if got.ID <= ev1.ID {
		t.Errorf("heartbeat ID (%d) should be greater than previous event ID (%d)", got.ID, ev1.ID)
	}

	// Segundo heartbeat deve continuar incrementando
	hub.broadcastKeepalive(time.Now())

	got2 := testutil.WaitRecv(t, ch, "timeout waiting for second heartbeat")
	if got2.ID == 0 {
		t.Fatal("second heartbeat ID must not be 0")
	}

	hub.Unregister("/test", ch)
}

func TestSSEHubBroadcast_FallbackEmptyDirectory(t *testing.T) {
	hub := NewSSEHub()

	// Register client with empty directory (web UI default)
	ch := make(chan SSEEvent, 16)
	hub.Register("", ch)

	// Broadcast to "/some-dir" — no clients there, should fall back to ""
	hub.Broadcast("/some-dir", SSEEvent{Type: "fallback.test", Properties: "ok"})

	got := testutil.WaitRecv(t, ch, "event did not reach empty-directory client")
	if got.Type != "fallback.test" {
		t.Errorf("Type = %q, want %q", got.Type, "fallback.test")
	}

	hub.Unregister("", ch)
}

func TestSSEHubUnregister_CounterStability(t *testing.T) {
	hub := NewSSEHub()

	ch := make(chan SSEEvent, 1)
	hub.Register("/x", ch)

	if got := hub.ClientCount(); got != 1 {
		t.Fatalf("ClientCount() = %d, want 1", got)
	}

	hub.Unregister("/x", ch)

	if got := hub.ClientCount(); got != 0 {
		t.Fatalf("ClientCount() after unregister = %d, want 0", got)
	}

	// Unregister do mesmo canal de novo (diretório já removido) — não deve
	// entrar em pânico nem levar o contador para valores negativos.
	hub.Unregister("/x", ch)

	if got := hub.ClientCount(); got != 0 {
		t.Fatalf("ClientCount() should stay 0 after double unregister, got %d", got)
	}
}

func TestSSEHubRegister_DuplicateChannel(t *testing.T) {
	hub := NewSSEHub()

	ch := make(chan SSEEvent, 1)

	// Registrar o mesmo canal duas vezes — o contador deve incrementar apenas 1x.
	hub.Register("/x", ch)
	hub.Register("/x", ch)

	if got := hub.ClientCount(); got != 1 {
		t.Fatalf("ClientCount() after duplicate register = %d, want 1", got)
	}

	// Unregister uma vez deve zerar.
	hub.Unregister("/x", ch)

	if got := hub.ClientCount(); got != 0 {
		t.Fatalf("ClientCount() after unregister = %d, want 0", got)
	}
}

// ---------------------------------------------------------------------------
// Sessões Ativas
// ---------------------------------------------------------------------------

func TestGetActiveSessions_Empty(t *testing.T) {
	handler, _ := newTestRouter(t)

	req := httptest.NewRequest("GET", "/session/active", nil)
	req.Host = testHostAddr
	resp := httptest.NewRecorder()
	handler.ServeHTTP(resp, req)

	if resp.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", resp.Code)
	}

	var result map[string][]string
	if err := json.Unmarshal(resp.Body.Bytes(), &result); err != nil {
		t.Fatal(err)
	}

	if len(result["sessionIds"]) != 0 {
		t.Fatalf("expected empty sessionIds, got %v", result["sessionIds"])
	}
}

func TestSSEHubOnConnect(t *testing.T) {
	hub := NewSSEHub()

	// Configura callback OnConnect
	hub.OnConnect = func() *SSEEvent {
		return &SSEEvent{
			Type: "active.sessions",
			Properties: map[string]any{
				"sessionIds": []string{"sess-1", "sess-2"},
			},
		}
	}

	// Verifica que o callback retorna o evento esperado
	evt := hub.OnConnect()
	if evt == nil {
		t.Fatal("OnConnect returned nil")
	}
	if evt.Type != "active.sessions" {
		t.Fatalf("event type = %q, want active.sessions", evt.Type)
	}

	props, ok := evt.Properties.(map[string]any)
	if !ok {
		t.Fatalf("expected map[string]any properties, got %T", evt.Properties)
	}
	ids, ok := props["sessionIds"].([]string)
	if !ok || len(ids) != 2 {
		t.Fatalf("expected 2 session IDs, got %v", props["sessionIds"])
	}
}

func TestSSEHubOnConnect_NilCallback(t *testing.T) {
	hub := NewSSEHub()

	// OnConnect é nil por padrão — não deve dar panic
	if hub.OnConnect != nil {
		t.Fatal("expected OnConnect to be nil by default")
	}
}

func TestSSEHubServeHTTP_OnConnect(t *testing.T) {
	hub := NewSSEHub()

	// Configura callback OnConnect que retorna sessões ativas
	hub.OnConnect = func() *SSEEvent {
		return &SSEEvent{
			Type: "active.sessions",
			Properties: map[string]any{
				"sessionIds": []string{"sess-abc"},
			},
		}
	}

	// Cria request com contexto cancelável pra sair do loop do ServeHTTP
	ctx, cancel := context.WithCancel(context.Background())
	req := httptest.NewRequest("GET", "/event", nil).WithContext(ctx)
	rec := httptest.NewRecorder()

	// Executa ServeHTTP em goroutine separada (bloqueia até contexto cancelar)
	done := make(chan struct{})
	go func() {
		hub.ServeHTTP(rec, req)
		close(done)
	}()

	// The OnConnect event is written synchronously before the handler enters
	// the select loop. We broadcast a throwaway event so the handler processes
	// at least one iteration, then cancel. This is deterministic without sleep.
	hub.Broadcast("test-dir", SSEEvent{Type: "test.ping"})
	cancel()
	testutil.WaitSignal(t, done, "handler did not exit after cancel")

	body := rec.Body.String()
	if !strings.Contains(body, "active.sessions") {
		t.Fatalf("body should contain active.sessions event, got: %s", body)
	}
	if !strings.Contains(body, "sess-abc") {
		t.Fatalf("body should contain session ID, got: %s", body)
	}

	// Verifica que o Content-Type é SSE
	ct := rec.Header().Get("Content-Type")
	if ct != "text/event-stream" {
		t.Fatalf("Content-Type = %q, want text/event-stream", ct)
	}
}

// ---------------------------------------------------------------------------
// Agents
// ---------------------------------------------------------------------------

func TestCreateAgent(t *testing.T) {
	handler, store := newTestRouter(t)

	body := map[string]any{
		"name":     "Code Reviewer",
		"role":     "reviewer",
		"emoji":    "🔍",
		"tone":     "profissional",
		"behavior": "Review code carefully",
	}
	rr := doJSON(t, handler, "POST", "/agent", body)
	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d. Body: %s", rr.Code, http.StatusOK, rr.Body.String())
	}

	var resp agentResponse
	json.Unmarshal(rr.Body.Bytes(), &resp)

	if resp.ID == "" {
		t.Error("expected non-empty agent ID")
	}
	if resp.Name != "Code Reviewer" {
		t.Errorf("name = %q, want %q", resp.Name, "Code Reviewer")
	}
	if resp.Role != "reviewer" {
		t.Errorf("role = %q, want %q", resp.Role, "reviewer")
	}
	if len(store.agents) != 1 {
		t.Errorf("store has %d agents, want 1", len(store.agents))
	}
}

func TestCreateAgentWithExplicitID(t *testing.T) {
	handler, _ := newTestRouter(t)

	body := map[string]any{
		"id":   "custom-id-123",
		"name": "My Agent",
	}
	rr := doJSON(t, handler, "POST", "/agent", body)
	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d. Body: %s", rr.Code, http.StatusOK, rr.Body.String())
	}

	var resp agentResponse
	json.Unmarshal(rr.Body.Bytes(), &resp)

	if resp.ID != "custom-id-123" {
		t.Errorf("id = %q, want %q", resp.ID, "custom-id-123")
	}
}

func TestCreateAgentMissingName(t *testing.T) {
	handler, _ := newTestRouter(t)

	rr := doJSON(t, handler, "POST", "/agent", map[string]any{"role": "tester"})
	if rr.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want %d", rr.Code, http.StatusBadRequest)
	}
}

func TestCreateAgentUpsert(t *testing.T) {
	handler, store := newTestRouter(t)

	body := map[string]any{"id": "upsert-1", "name": "Original"}
	doJSON(t, handler, "POST", "/agent", body)

	body["name"] = testNameUpdated
	rr := doJSON(t, handler, "POST", "/agent", body)
	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d. Body: %s", rr.Code, http.StatusOK, rr.Body.String())
	}

	var resp agentResponse
	json.Unmarshal(rr.Body.Bytes(), &resp)

	if resp.Name != testNameUpdated {
		t.Errorf("name = %q, want %q", resp.Name, testNameUpdated)
	}
	if len(store.agents) != 1 {
		t.Errorf("store has %d agents, want 1 (upsert should not duplicate)", len(store.agents))
	}
}

func TestListAgents(t *testing.T) {
	handler, store := newTestRouter(t)

	store.CreateAgent(&session.Agent{ID: "a1", Name: "Agent 1"})
	store.CreateAgent(&session.Agent{ID: "a2", Name: "Agent 2"})
	store.CreateAgent(&session.Agent{ID: "a3", Name: "Archived", Archived: true})

	t.Run("excludes_archived_by_default", func(t *testing.T) {
		rr := doJSON(t, handler, "GET", "/agent", nil)
		if rr.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
		}

		var agents []agentResponse
		json.Unmarshal(rr.Body.Bytes(), &agents)
		if len(agents) != 2 {
			t.Errorf("got %d agents, want 2", len(agents))
		}
	})

	t.Run("includes_archived_when_requested", func(t *testing.T) {
		rr := doJSON(t, handler, "GET", "/agent?archived=true", nil)
		if rr.Code != http.StatusOK {
			t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
		}

		var agents []agentResponse
		json.Unmarshal(rr.Body.Bytes(), &agents)
		if len(agents) != 3 {
			t.Errorf("got %d agents, want 3", len(agents))
		}
	})
}

func TestListAgentsEmpty(t *testing.T) {
	handler, _ := newTestRouter(t)

	rr := doJSON(t, handler, "GET", "/agent", nil)
	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
	}

	var agents []agentResponse
	json.Unmarshal(rr.Body.Bytes(), &agents)
	if len(agents) != 0 {
		t.Errorf("got %d agents, want 0", len(agents))
	}
}

func TestGetAgent(t *testing.T) {
	handler, store := newTestRouter(t)
	store.CreateAgent(&session.Agent{ID: "get-1", Name: "Getter", Emoji: "🐱"})

	rr := doJSON(t, handler, "GET", "/agent/get-1", nil)
	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
	}

	var resp agentResponse
	json.Unmarshal(rr.Body.Bytes(), &resp)

	if resp.ID != "get-1" {
		t.Errorf("id = %q, want %q", resp.ID, "get-1")
	}
	if resp.Name != "Getter" {
		t.Errorf("name = %q, want %q", resp.Name, "Getter")
	}
}

func TestGetAgentNotFound(t *testing.T) {
	handler, _ := newTestRouter(t)

	rr := doJSON(t, handler, "GET", "/agent/nonexistent", nil)
	if rr.Code != http.StatusNotFound {
		t.Fatalf("status = %d, want %d", rr.Code, http.StatusNotFound)
	}
}

func TestUpdateAgent(t *testing.T) {
	handler, store := newTestRouter(t)
	store.CreateAgent(&session.Agent{ID: "upd-a1", Name: "Old Name", Emoji: "🐶"})

	rr := doJSON(t, handler, "PATCH", "/agent/upd-a1", map[string]any{
		"name":  "New Name",
		"emoji": "🐱",
	})
	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d. Body: %s", rr.Code, http.StatusOK, rr.Body.String())
	}

	var resp agentResponse
	json.Unmarshal(rr.Body.Bytes(), &resp)

	if resp.Name != "New Name" {
		t.Errorf("name = %q, want %q", resp.Name, "New Name")
	}
}

func TestUpdateAgentNotFound(t *testing.T) {
	handler, _ := newTestRouter(t)

	rr := doJSON(t, handler, "PATCH", "/agent/nonexistent", map[string]any{"name": "X"})
	if rr.Code != http.StatusNotFound {
		t.Fatalf("status = %d, want %d", rr.Code, http.StatusNotFound)
	}
}

func TestDeleteAgent(t *testing.T) {
	handler, store := newTestRouter(t)
	store.CreateAgent(&session.Agent{ID: "del-a1", Name: "Delete Me"})

	rr := doJSON(t, handler, "DELETE", "/agent/del-a1", nil)
	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
	}

	// Hard delete: agent should be gone from the store.
	if _, ok := store.agents["del-a1"]; ok {
		t.Error("agent should be removed from store")
	}
}

func TestDeleteAgentNotFound(t *testing.T) {
	handler, _ := newTestRouter(t)

	rr := doJSON(t, handler, "DELETE", "/agent/nonexistent", nil)
	if rr.Code != http.StatusNotFound {
		t.Fatalf("status = %d, want %d", rr.Code, http.StatusNotFound)
	}
}

func TestMigrateAgents(t *testing.T) {
	handler, store := newTestRouter(t)

	agents := []map[string]any{
		{"id": "mig-1", "name": "Agent One", "role": "coder"},
		{"id": "mig-2", "name": "Agent Two", "emoji": "🤖"},
		{"name": ""}, // should be skipped (no name)
	}

	rr := doJSON(t, handler, "POST", "/agent/migrate", agents)
	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d. Body: %s", rr.Code, http.StatusOK, rr.Body.String())
	}

	var resp migrateAgentsResponse
	json.Unmarshal(rr.Body.Bytes(), &resp)

	if resp.Created != 2 {
		t.Errorf("created = %d, want 2", resp.Created)
	}
	if resp.Updated != 0 {
		t.Errorf("updated = %d, want 0", resp.Updated)
	}
	if len(store.agents) != 2 {
		t.Errorf("store has %d agents, want 2", len(store.agents))
	}
}

func TestMigrateAgentsIdempotent(t *testing.T) {
	handler, _ := newTestRouter(t)

	agents := []map[string]any{
		{"id": "idem-1", "name": "Agent One"},
	}

	// First call
	doJSON(t, handler, "POST", "/agent/migrate", agents)

	// Second call (same data — should count as update)
	rr := doJSON(t, handler, "POST", "/agent/migrate", agents)
	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
	}

	var resp migrateAgentsResponse
	json.Unmarshal(rr.Body.Bytes(), &resp)

	if resp.Updated != 1 {
		t.Errorf("updated = %d, want 1", resp.Updated)
	}
	if resp.Created != 0 {
		t.Errorf("created = %d, want 0", resp.Created)
	}
}

func TestMigrateAgentsEmptyArray(t *testing.T) {
	handler, _ := newTestRouter(t)

	rr := doJSON(t, handler, "POST", "/agent/migrate", []map[string]any{})
	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
	}

	var resp migrateAgentsResponse
	json.Unmarshal(rr.Body.Bytes(), &resp)

	if resp.Created != 0 || resp.Updated != 0 {
		t.Errorf("expected 0/0, got %d/%d", resp.Created, resp.Updated)
	}
}

func TestMigrateAgentsInvalidBody(t *testing.T) {
	handler, _ := newTestRouter(t)

	// Send an object instead of array
	rr := doJSON(t, handler, "POST", "/agent/migrate", map[string]any{"name": "oops"})
	if rr.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want %d", rr.Code, http.StatusBadRequest)
	}
}

func TestCreateAgentSession(t *testing.T) {
	handler, store := newTestRouter(t)
	store.CreateAgent(&session.Agent{ID: "sess-agent", Name: "Session Agent", Emoji: "🎯"})

	rr := doJSON(t, handler, "POST", "/agent/sess-agent/session", map[string]any{
		"title": "Test Session",
	})
	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d. Body: %s", rr.Code, http.StatusOK, rr.Body.String())
	}

	var resp agentSessionResponse
	json.Unmarshal(rr.Body.Bytes(), &resp)

	if resp.ID == "" {
		t.Error("expected non-empty session ID")
	}
	if resp.Title != "Test Session" {
		t.Errorf("title = %q, want %q", resp.Title, "Test Session")
	}
	if len(resp.Agents) != 1 {
		t.Fatalf("got %d agents, want 1", len(resp.Agents))
	}
	if resp.Agents[0].AgentID != "sess-agent" {
		t.Errorf("agentId = %q, want %q", resp.Agents[0].AgentID, "sess-agent")
	}
	if resp.Agents[0].Role != "primary" {
		t.Errorf("role = %q, want %q", resp.Agents[0].Role, "primary")
	}

	// Session should exist in store.
	if len(store.sessions) != 1 {
		t.Errorf("store has %d sessions, want 1", len(store.sessions))
	}
	// Pivot entry should exist.
	if len(store.sessionAgents[resp.ID]) != 1 {
		t.Errorf("session has %d agents, want 1", len(store.sessionAgents[resp.ID]))
	}
}

func TestCreateAgentSessionDefaultTitle(t *testing.T) {
	handler, store := newTestRouter(t)
	store.CreateAgent(&session.Agent{ID: "title-agent", Name: "Auto Title"})

	rr := doJSON(t, handler, "POST", "/agent/title-agent/session", nil)
	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d. Body: %s", rr.Code, http.StatusOK, rr.Body.String())
	}

	var resp agentSessionResponse
	json.Unmarshal(rr.Body.Bytes(), &resp)

	if resp.Title != "Auto Title" {
		t.Errorf("title = %q, want %q (should default to agent name)", resp.Title, "Auto Title")
	}
}

func TestCreateAgentSessionNotFound(t *testing.T) {
	handler, _ := newTestRouter(t)

	rr := doJSON(t, handler, "POST", "/agent/nonexistent/session", nil)
	if rr.Code != http.StatusNotFound {
		t.Fatalf("status = %d, want %d", rr.Code, http.StatusNotFound)
	}
}

// ─── handleGenerateAgent tests ──────────────────────────────────────────────

func TestGenerateAgentSuccess(t *testing.T) {
	handler, _ := newTestRouter(t)

	rr := doJSON(t, handler, "POST", "/agent/generate", map[string]string{
		"description": "An SRE agent that monitors production",
	})

	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200. Body: %s", rr.Code, rr.Body.String())
	}

	var resp map[string]interface{}
	if err := json.Unmarshal(rr.Body.Bytes(), &resp); err != nil {
		t.Fatalf("invalid JSON response: %v", err)
	}
	if resp["name"] == nil || resp["name"] == "" {
		t.Error("expected non-empty name in response")
	}
}

func TestGenerateAgentMissingDescription(t *testing.T) {
	handler, _ := newTestRouter(t)

	rr := doJSON(t, handler, "POST", "/agent/generate", map[string]string{
		"description": "",
	})

	if rr.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400", rr.Code)
	}

	body := rr.Body.String()
	if !strings.Contains(body, "description is required") {
		t.Errorf("expected 'description is required' in body, got: %s", body)
	}
}

func TestGenerateAgentInvalidBody(t *testing.T) {
	handler, _ := newTestRouter(t)

	req := httptest.NewRequest("POST", "/agent/generate", strings.NewReader("not json"))
	req.Header.Set("Content-Type", contentTypeJSON)
	req.Host = testHostAddr
	rr := httptest.NewRecorder()
	handler.ServeHTTP(rr, req)

	if rr.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want 400", rr.Code)
	}
}

func TestGenerateAgentPassesProviderAndModel(t *testing.T) {
	var capturedProvider, capturedModel string
	eng := &mockEngine{
		generateText: func(_ context.Context, _, _, providerID, modelID string) (string, error) {
			capturedProvider = providerID
			capturedModel = modelID
			return `{"name":"Custom","role":"Dev","emoji":"🔧","avatar":"","summary":"s","behavior":"b","tone":"equilibrado"}`, nil
		},
	}

	store := newMockStore()
	hub := NewSSEHub()
	questions := NewQuestionManager()
	authMgr := auth.NewManager(t.TempDir())
mcpMgr := mcp.NewManager(map[string]config.MCPConfig{}, t.TempDir())
	t.Cleanup(mcpMgr.CloseAll)

	deps := &Dependencies{
		Store:     store,
		Agents:    store,
		Hub:       hub,
		Engine:    eng,
		Registry:  &mockRegistry{},
		Config:    &config.Config{},
		Questions: questions,
		Auth:      authMgr,
		MCP:       mcpMgr,
	}

	handler := NewRouter(deps)

	rr := doJSON(t, handler, "POST", "/agent/generate", map[string]interface{}{
		"description": "A frontend dev",
		"providerID":  "anthropic",
		"modelID":     "claude-sonnet-4-20250514",
	})

	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200. Body: %s", rr.Code, rr.Body.String())
	}
	if capturedProvider != "anthropic" {
		t.Errorf("providerID = %q, want %q", capturedProvider, "anthropic")
	}
	if capturedModel != "claude-sonnet-4-20250514" {
		t.Errorf("modelID = %q, want %q", capturedModel, "claude-sonnet-4-20250514")
	}
}

func TestGenerateAgentEngineError(t *testing.T) {
	eng := &mockEngine{
		generateText: func(_ context.Context, _, _, _, _ string) (string, error) {
			return "", fmt.Errorf("provider timeout")
		},
	}

	store := newMockStore()
	hub := NewSSEHub()
	questions := NewQuestionManager()
	authMgr := auth.NewManager(t.TempDir())
mcpMgr := mcp.NewManager(map[string]config.MCPConfig{}, t.TempDir())
	t.Cleanup(mcpMgr.CloseAll)

	deps := &Dependencies{
		Store:     store,
		Agents:    store,
		Hub:       hub,
		Engine:    eng,
		Registry:  &mockRegistry{},
		Config:    &config.Config{},
		Questions: questions,
		Auth:      authMgr,
		MCP:       mcpMgr,
	}

	handler := NewRouter(deps)

	rr := doJSON(t, handler, "POST", "/agent/generate", map[string]string{
		"description": "An agent",
	})

	if rr.Code != http.StatusInternalServerError {
		t.Fatalf("status = %d, want 500", rr.Code)
	}

	body := rr.Body.String()
	if !strings.Contains(body, "provider timeout") {
		t.Errorf("expected error message in body, got: %s", body)
	}
}

func TestGenerateAgentUnparseableLLMResponse(t *testing.T) {
	eng := &mockEngine{
		generateText: func(_ context.Context, _, _, _, _ string) (string, error) {
			return "Sure! Here is the agent config you asked for:", nil
		},
	}

	store := newMockStore()
	hub := NewSSEHub()
	questions := NewQuestionManager()
	authMgr := auth.NewManager(t.TempDir())
mcpMgr := mcp.NewManager(map[string]config.MCPConfig{}, t.TempDir())
	t.Cleanup(mcpMgr.CloseAll)

	deps := &Dependencies{
		Store:     store,
		Agents:    store,
		Hub:       hub,
		Engine:    eng,
		Registry:  &mockRegistry{},
		Config:    &config.Config{},
		Questions: questions,
		Auth:      authMgr,
		MCP:       mcpMgr,
	}

	handler := NewRouter(deps)

	rr := doJSON(t, handler, "POST", "/agent/generate", map[string]string{
		"description": "An agent",
	})

	// Handler returns 200 with raw + error fields for frontend fallback
	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rr.Code)
	}

	var resp map[string]string
	if err := json.Unmarshal(rr.Body.Bytes(), &resp); err != nil {
		t.Fatalf("invalid JSON: %v", err)
	}
	if resp["raw"] == "" {
		t.Error("expected non-empty 'raw' field in fallback response")
	}
	if resp["error"] == "" {
		t.Error("expected non-empty 'error' field in fallback response")
	}
}

func TestGenerateAgentMarkdownFences(t *testing.T) {
	eng := &mockEngine{
		generateText: func(_ context.Context, _, _, _, _ string) (string, error) {
			return "```json\n{\"name\":\"Fenced\",\"role\":\"Dev\",\"emoji\":\"🔧\",\"avatar\":\"\",\"summary\":\"s\",\"behavior\":\"b\",\"tone\":\"equilibrado\"}\n```", nil
		},
	}

	store := newMockStore()
	hub := NewSSEHub()
	questions := NewQuestionManager()
	authMgr := auth.NewManager(t.TempDir())
mcpMgr := mcp.NewManager(map[string]config.MCPConfig{}, t.TempDir())
	t.Cleanup(mcpMgr.CloseAll)

	deps := &Dependencies{
		Store:     store,
		Agents:    store,
		Hub:       hub,
		Engine:    eng,
		Registry:  &mockRegistry{},
		Config:    &config.Config{},
		Questions: questions,
		Auth:      authMgr,
		MCP:       mcpMgr,
	}

	handler := NewRouter(deps)

	rr := doJSON(t, handler, "POST", "/agent/generate", map[string]string{
		"description": "A dev agent",
	})

	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200. Body: %s", rr.Code, rr.Body.String())
	}

	var resp map[string]interface{}
	json.Unmarshal(rr.Body.Bytes(), &resp)
	if resp["name"] != "Fenced" {
		t.Errorf("name = %q, want %q (markdown fences should be stripped)", resp["name"], "Fenced")
	}
}


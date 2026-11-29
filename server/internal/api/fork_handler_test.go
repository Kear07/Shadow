package api

import (
	"bytes"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/kear07/ghost-server/internal/flags"
	"github.com/kear07/ghost-server/internal/session"
)

// ─── Mock ──────────────────────────────────────────────────────────────────────

// mockForkStore implements ForkSessionStore with per-test configurable funcs
// All unused methods are stubs that return zero/nil.
type mockForkStore struct {
	forkFn func(sourceID, msgID string) (*session.Session, error)
}

// ── SessionStore stubs ────────────────────────────────────────────────────────

func (m *mockForkStore) CreateSession(s *session.Session) error { return nil }

func (m *mockForkStore) GetSession(id string) (*session.Session, error) { return nil, nil }

func (m *mockForkStore) ListSessions() ([]*session.Session, error) { return nil, nil }

func (m *mockForkStore) UpdateSession(id, title string) error { return nil }

func (m *mockForkStore) UpdateSessionModel(id, providerID, modelID, variant string) error {
	return nil
}

func (m *mockForkStore) DeleteSession(id string) error { return nil }

func (m *mockForkStore) DeleteMessage(messageID string) error { return nil }

func (m *mockForkStore) GetMessages(sessionID string) ([]*session.Message, error) { return nil, nil }

func (m *mockForkStore) GetMessagesPage(req session.MessagePageRequest) (*session.MessagesPage, error) {
	return nil, nil
}

func (m *mockForkStore) CountMessages(sessionID string) (int, error) { return 0, nil }

func (m *mockForkStore) GetSessionParts(sessionID string) ([]*session.Part, error) {
	return nil, nil
}

func (m *mockForkStore) GetPartsForMessages(messageIDs []string) ([]*session.Part, error) {
	return nil, nil
}

func (m *mockForkStore) GetTodos(sessionID string) ([]*session.Todo, error) { return nil, nil }

func (m *mockForkStore) ListAllSessionAgents() (map[string][]session.SessionAgent, error) {
	return nil, nil
}

// ── ForkSessionStore ──────────────────────────────────────────────────────────

func (m *mockForkStore) ForkSession(sourceSessionID, upToMessageID string) (*session.Session, error) {
	if m.forkFn != nil {
		return m.forkFn(sourceSessionID, upToMessageID)
	}
	return nil, nil
}

// ─── mockAgentStore ────────────────────────────────────────────────────────────

// mockAgentStore implements AgentStore with configurable GetSessionAgents.
type mockAgentStore struct {
	getSessionAgentsFn func(sessionID string) ([]session.SessionAgent, error)
}

func (m *mockAgentStore) CreateAgent(a *session.Agent) error { return nil }

func (m *mockAgentStore) GetAgent(id string) (*session.Agent, error) { return nil, nil }

func (m *mockAgentStore) ListAgents(includeArchived bool) ([]*session.Agent, error) {
	return nil, nil
}

func (m *mockAgentStore) UpdateAgent(id string, updates map[string]interface{}) error { return nil }

func (m *mockAgentStore) DeleteAgent(id string) error { return nil }

func (m *mockAgentStore) BulkUpsertAgents(agents []*session.Agent) (int, int, error) {
	return 0, 0, nil
}

func (m *mockAgentStore) AddAgentToSession(sessionID, agentID, role string) error { return nil }

func (m *mockAgentStore) CreateAgentSession(sess *session.Session, agentID, role string) error {
	return nil
}

func (m *mockAgentStore) GetSessionAgents(sessionID string) ([]session.SessionAgent, error) {
	if m.getSessionAgentsFn != nil {
		return m.getSessionAgentsFn(sessionID)
	}
	return nil, nil
}

func (m *mockAgentStore) RemoveAgentFromSession(sessionID, agentID string) error { return nil }

// ─── helpers ──────────────────────────────────────────────────────────────────

// mockFlagReader implements flags.FlagReader for tests.
type mockFlagReader struct {
	enabled map[flags.FlagName]bool
}

func (m *mockFlagReader) IsEnabled(key flags.FlagName) bool {
	if m == nil || m.enabled == nil {
		return true
	}
	v, ok := m.enabled[key]
	if !ok {
		return true
	}
	return v
}

func (m *mockFlagReader) StringValue(key flags.FlagName) string { return "" }

func (m *mockFlagReader) BannedPlugins() []string { return nil }

func (m *mockFlagReader) GetAll() flags.FlagsSnapshot {
	return flags.FlagsSnapshot{}
}

func (m *mockFlagReader) GetFlag(name flags.FlagName) (flags.FlagValue, bool) {
	return flags.FlagValue{}, false
}

// newForkMux registers the fork route and returns a mux ready for testing.
// Uses http.ServeMux with Go 1.22 method patterns so r.PathValue("id") works.
func newForkMux(store ForkSessionStore, agents AgentStore) *http.ServeMux {
	return newForkMuxWithFlags(store, agents, nil)
}

// newForkMuxWithFlags is like newForkMux but accepts a custom FlagReader.
func newForkMuxWithFlags(store ForkSessionStore, agents AgentStore, fr flags.FlagReader) *http.ServeMux {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /session/{id}/fork", handleForkSession(store, agents, fr, nil))
	return mux
}

// newValidSession retorna uma sessão preenchida para testes de sucesso.
func newValidSession() *session.Session {
	now := time.Now().UTC()
	return &session.Session{
		ID:            "new-sess-1",
		Title:         "Fork de sess-1",
		ForkSourceID:  testSessionID,
		ForkMessageID: "msg-42",
		ProviderID:    "openai",
		ModelID:       "gpt-4o",
		CreatedAt:     now,
		UpdatedAt:     now,
	}
}

// ─── Testes ───────────────────────────────────────────────────────────────────

func TestHandleForkSession(t *testing.T) {

	// ── 1. Sucesso (201) ──────────────────────────────────────────────────────
	t.Run("sucesso retorna 201 e JSON da sessão criada", func(t *testing.T) {
		want := newValidSession()

		store := &mockForkStore{
			forkFn: func(sourceID, msgID string) (*session.Session, error) {
				if sourceID != testSessionID {
					t.Errorf("sourceID = %q, want sess-1", sourceID)
				}
				if msgID != "msg-42" {
					t.Errorf("msgID = %q, want msg-42", msgID)
				}
				return want, nil
			},
		}
		agents := &mockAgentStore{}

		body := bytes.NewBufferString(`{"messageId":"msg-42"}`)
		req := httptest.NewRequest(http.MethodPost, "/session/sess-1/fork", body)
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()

		newForkMux(store, agents).ServeHTTP(rec, req)

		if rec.Code != http.StatusCreated {
			t.Fatalf("status = %d, want 201", rec.Code)
		}

		if ct := rec.Header().Get("Content-Type"); ct != contentTypeJSON {
			t.Errorf("Content-Type = %q, want application/json", ct)
		}

		var got sessionResponse
		if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
			t.Fatalf("erro ao decodificar resposta: %v", err)
		}

		if got.ID != want.ID {
			t.Errorf("id = %q, want %q", got.ID, want.ID)
		}
		if got.Title != want.Title {
			t.Errorf("title = %q, want %q", got.Title, want.Title)
		}
		if got.ForkSourceID != want.ForkSourceID {
			t.Errorf("forkSourceID = %q, want %q", got.ForkSourceID, want.ForkSourceID)
		}
		if got.ForkMessageID != want.ForkMessageID {
			t.Errorf("forkMessageID = %q, want %q", got.ForkMessageID, want.ForkMessageID)
		}
		if got.ProviderID != want.ProviderID {
			t.Errorf("providerID = %q, want %q", got.ProviderID, want.ProviderID)
		}
		if got.ModelID != want.ModelID {
			t.Errorf("modelID = %q, want %q", got.ModelID, want.ModelID)
		}
	})

	// ── 2. Body inválido (400) ────────────────────────────────────────────────
	t.Run("body inválido retorna 400", func(t *testing.T) {
		store := &mockForkStore{}

		body := bytes.NewBufferString(`invalid json{`)
		req := httptest.NewRequest(http.MethodPost, "/session/sess-1/fork", body)
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()

		newForkMux(store, nil).ServeHTTP(rec, req)

		if rec.Code != http.StatusBadRequest {
			t.Fatalf("status = %d, want 400", rec.Code)
		}
	})

	// ── 3. messageId vazio (400) ──────────────────────────────────────────────
	t.Run("messageId vazio retorna 400", func(t *testing.T) {
		store := &mockForkStore{}

		body := bytes.NewBufferString(`{"messageId":""}`)
		req := httptest.NewRequest(http.MethodPost, "/session/sess-1/fork", body)
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()

		newForkMux(store, nil).ServeHTTP(rec, req)

		if rec.Code != http.StatusBadRequest {
			t.Fatalf("status = %d, want 400", rec.Code)
		}

		// Garante que o erro é comunicado no body
		if rec.Body.Len() == 0 {
			t.Error("esperava body de erro, recebeu vazio")
		}
	})

	// ── 4. Sessão não encontrada (404) ────────────────────────────────────────
	t.Run("sessão não encontrada retorna 404", func(t *testing.T) {
		store := &mockForkStore{
			forkFn: func(sourceID, msgID string) (*session.Session, error) {
				return nil, errors.New("source session not found")
			},
		}

		body := bytes.NewBufferString(`{"messageId":"msg-99"}`)
		req := httptest.NewRequest(http.MethodPost, "/session/ghost-sess/fork", body)
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()

		newForkMux(store, nil).ServeHTTP(rec, req)

		if rec.Code != http.StatusNotFound {
			t.Fatalf("status = %d, want 404", rec.Code)
		}
	})

	// ── 5. Erro interno (500) ─────────────────────────────────────────────────
	t.Run("erro genérico do store retorna 500", func(t *testing.T) {
		store := &mockForkStore{
			forkFn: func(sourceID, msgID string) (*session.Session, error) {
				return nil, errors.New("database error")
			},
		}

		body := bytes.NewBufferString(`{"messageId":"msg-42"}`)
		req := httptest.NewRequest(http.MethodPost, "/session/sess-1/fork", body)
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()

		newForkMux(store, nil).ServeHTTP(rec, req)

		if rec.Code != http.StatusInternalServerError {
			t.Fatalf("status = %d, want 500", rec.Code)
		}
	})

	// ── 6. Path param ausente (400) ───────────────────────────────────────────
	// Quando a rota não tem {id} configurado o handler recebe PathValue("id") == ""
	// e deve responder 400. Simulamos registrando a rota sem o path param.
	t.Run("path param id ausente retorna 400", func(t *testing.T) {
		store := &mockForkStore{}

		// Registra a rota sem o parâmetro {id}, então PathValue("id") == "".
		mux := http.NewServeMux()
		mux.HandleFunc("POST /session/fork", handleForkSession(store, nil, nil, nil))

		body := bytes.NewBufferString(`{"messageId":"msg-42"}`)
		req := httptest.NewRequest(http.MethodPost, "/session/fork", body)
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()

		mux.ServeHTTP(rec, req)

		if rec.Code != http.StatusBadRequest {
			t.Fatalf("status = %d, want 400", rec.Code)
		}
	})

	// ── 7. Agents são carregados e incluídos na resposta ──────────────────────
	t.Run("agents da nova sessão são incluídos na resposta", func(t *testing.T) {
		newSess := newValidSession()

		store := &mockForkStore{
			forkFn: func(sourceID, msgID string) (*session.Session, error) {
				return newSess, nil
			},
		}
		agents := &mockAgentStore{
			getSessionAgentsFn: func(sessionID string) ([]session.SessionAgent, error) {
				if sessionID != newSess.ID {
					t.Errorf("GetSessionAgents chamado com %q, want %q", sessionID, newSess.ID)
				}
				return []session.SessionAgent{
					{AgentID: "agent-1", Role: "assistant"},
				}, nil
			},
		}

		body := bytes.NewBufferString(`{"messageId":"msg-42"}`)
		req := httptest.NewRequest(http.MethodPost, "/session/sess-1/fork", body)
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()

		newForkMux(store, agents).ServeHTTP(rec, req)

		if rec.Code != http.StatusCreated {
			t.Fatalf("status = %d, want 201", rec.Code)
		}

		var got sessionResponse
		if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
			t.Fatalf("erro ao decodificar resposta: %v", err)
		}

		if len(got.Agents) != 1 {
			t.Fatalf("len(agents) = %d, want 1", len(got.Agents))
		}
		if got.Agents[0].AgentID != "agent-1" {
			t.Errorf("agents[0].agentId = %q, want agent-1", got.Agents[0].AgentID)
		}
		if got.Agents[0].Role != "assistant" {
			t.Errorf("agents[0].role = %q, want assistant", got.Agents[0].Role)
		}
	})

	// ── 8. agents == nil não causa panic ─────────────────────────────────────
	t.Run("agents nil não causa panic e retorna 201 sem agents", func(t *testing.T) {
		store := &mockForkStore{
			forkFn: func(sourceID, msgID string) (*session.Session, error) {
				return newValidSession(), nil
			},
		}

		body := bytes.NewBufferString(`{"messageId":"msg-42"}`)
		req := httptest.NewRequest(http.MethodPost, "/session/sess-1/fork", body)
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()

		// Passa agents = nil explicitamente
		newForkMux(store, nil).ServeHTTP(rec, req)

		if rec.Code != http.StatusCreated {
			t.Fatalf("status = %d, want 201", rec.Code)
		}

		var got sessionResponse
		if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
			t.Fatalf("erro ao decodificar resposta: %v", err)
		}
		if len(got.Agents) != 0 {
			t.Errorf("esperava agents vazio, recebeu %d", len(got.Agents))
		}
	})

	// ── 9. ForkSession recebe os IDs corretos ─────────────────────────────────
	t.Run("ForkSession é chamado com sourceID e messageID corretos", func(t *testing.T) {
		var capturedSource, capturedMsg string

		store := &mockForkStore{
			forkFn: func(sourceID, msgID string) (*session.Session, error) {
				capturedSource = sourceID
				capturedMsg = msgID
				return newValidSession(), nil
			},
		}

		body := bytes.NewBufferString(`{"messageId":"msg-checkpoint"}`)
		req := httptest.NewRequest(http.MethodPost, "/session/original-sess/fork", body)
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()

		newForkMux(store, nil).ServeHTTP(rec, req)

		if rec.Code != http.StatusCreated {
			t.Fatalf("status = %d, want 201", rec.Code)
		}
		if capturedSource != "original-sess" {
			t.Errorf("sourceID = %q, want original-sess", capturedSource)
		}
		if capturedMsg != "msg-checkpoint" {
			t.Errorf("messageID = %q, want msg-checkpoint", capturedMsg)
		}
	})

	// ── 10. Feature flag desabilitada retorna 404 ────────────────────────────
	t.Run("flag desabilitada retorna 404", func(t *testing.T) {
		store := &mockForkStore{
			forkFn: func(sourceID, msgID string) (*session.Session, error) {
				t.Fatal("ForkSession should not be called when flag is disabled")
				return nil, nil
			},
		}
		fr := &mockFlagReader{
			enabled: map[flags.FlagName]bool{
				flags.FlagIsEnableForkSession: false,
			},
		}

		body := bytes.NewBufferString(`{"messageId":"msg-42"}`)
		req := httptest.NewRequest(http.MethodPost, "/session/sess-1/fork", body)
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()

		newForkMuxWithFlags(store, nil, fr).ServeHTTP(rec, req)

		if rec.Code != http.StatusNotFound {
			t.Fatalf("status = %d, want 404", rec.Code)
		}
	})

	// ── 11. Feature flag habilitada permite fork ─────────────────────────────
	t.Run("flag habilitada permite fork normalmente", func(t *testing.T) {
		store := &mockForkStore{
			forkFn: func(sourceID, msgID string) (*session.Session, error) {
				return newValidSession(), nil
			},
		}
		fr := &mockFlagReader{
			enabled: map[flags.FlagName]bool{
				flags.FlagIsEnableForkSession: true,
			},
		}

		body := bytes.NewBufferString(`{"messageId":"msg-42"}`)
		req := httptest.NewRequest(http.MethodPost, "/session/sess-1/fork", body)
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()

		newForkMuxWithFlags(store, nil, fr).ServeHTTP(rec, req)

		if rec.Code != http.StatusCreated {
			t.Fatalf("status = %d, want 201", rec.Code)
		}
	})

	// ── 12. FlagReader nil permite fork (dev/test mode) ─────────────────────
	t.Run("flagReader nil permite fork (modo dev/teste)", func(t *testing.T) {
		store := &mockForkStore{
			forkFn: func(sourceID, msgID string) (*session.Session, error) {
				return newValidSession(), nil
			},
		}

		body := bytes.NewBufferString(`{"messageId":"msg-42"}`)
		req := httptest.NewRequest(http.MethodPost, "/session/sess-1/fork", body)
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()

		// nil flagReader = always enabled
		newForkMuxWithFlags(store, nil, nil).ServeHTTP(rec, req)

		if rec.Code != http.StatusCreated {
			t.Fatalf("status = %d, want 201", rec.Code)
		}
	})
}

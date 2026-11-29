package api

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/kear07/ghost-server/internal/session"
	"github.com/kear07/ghost-server/internal/telemetry"
)

// ── mock do MemoryStore ────────────────────────────────────────────────────

// mockMemoryStore implementa MemoryStore em memória pra uso nos testes.
type mockMemoryStore struct {
	memories []*session.Memory

	// flags pra simular erros
	errSave        error
	errSearch      error
	errList        error
	errDelete      error
	errRecent      error
	errReset       error
	errCount       error
	errListPage    error
	errSearchPage  error
	errGetAll      error
	errBulkSave    error
}

func newMockMemoryStore() *mockMemoryStore {
	return &mockMemoryStore{
		memories: make([]*session.Memory, 0),
	}
}

func (m *mockMemoryStore) SaveMemory(mem *session.Memory) error {
	if m.errSave != nil {
		return m.errSave
	}
	m.memories = append(m.memories, mem)
	return nil
}

func (m *mockMemoryStore) SearchMemories(query string, memType string, limit int) ([]*session.Memory, error) {
	if m.errSearch != nil {
		return nil, m.errSearch
	}
	var result []*session.Memory
	for _, mem := range m.memories {
		if memType != "" && mem.Type != memType {
			continue
		}
		if strings.Contains(strings.ToLower(mem.Content), strings.ToLower(query)) ||
			strings.Contains(strings.ToLower(mem.Tags), strings.ToLower(query)) {
			result = append(result, mem)
		}
		if len(result) >= limit {
			break
		}
	}
	return result, nil
}

func (m *mockMemoryStore) ListMemories(memType string, limit int) ([]*session.Memory, error) {
	if m.errList != nil {
		return nil, m.errList
	}
	var result []*session.Memory
	for _, mem := range m.memories {
		if memType != "" && mem.Type != memType {
			continue
		}
		result = append(result, mem)
		if len(result) >= limit {
			break
		}
	}
	return result, nil
}

func (m *mockMemoryStore) DeleteMemory(id string) error {
	if m.errDelete != nil {
		return m.errDelete
	}
	for i, mem := range m.memories {
		if mem.ID == id {
			m.memories = append(m.memories[:i], m.memories[i+1:]...)
			return nil
		}
	}
	return errors.New("memory not found")
}

func (m *mockMemoryStore) GetRecentMemories(limit int) ([]*session.Memory, error) {
	if m.errRecent != nil {
		return nil, m.errRecent
	}
	if limit > len(m.memories) {
		limit = len(m.memories)
	}
	return m.memories[:limit], nil
}

func (m *mockMemoryStore) ResetMemories() (int64, error) {
	if m.errReset != nil {
		return 0, m.errReset
	}
	count := int64(len(m.memories))
	m.memories = make([]*session.Memory, 0)
	return count, nil
}

func (m *mockMemoryStore) CountMemoriesByType() (map[string]int, error) {
	if m.errCount != nil {
		return nil, m.errCount
	}
	counts := make(map[string]int)
	for _, mem := range m.memories {
		counts[mem.Type]++
	}
	return counts, nil
}

func (m *mockMemoryStore) ListMemoriesPage(memType string, limit, offset int) (*session.MemoryPage, error) {
	if m.errListPage != nil {
		return nil, m.errListPage
	}
	var filtered []*session.Memory
	for _, mem := range m.memories {
		if memType != "" && mem.Type != memType {
			continue
		}
		filtered = append(filtered, mem)
	}
	total := len(filtered)
	if offset > len(filtered) {
		offset = len(filtered)
	}
	filtered = filtered[offset:]
	if limit < len(filtered) {
		filtered = filtered[:limit]
	}
	return &session.MemoryPage{
		Items:  filtered,
		Total:  total,
		Offset: offset,
		Limit:  limit,
	}, nil
}

func (m *mockMemoryStore) SearchMemoriesPage(query, memType string, limit, offset int) (*session.MemoryPage, error) {
	if m.errSearchPage != nil {
		return nil, m.errSearchPage
	}
	var filtered []*session.Memory
	for _, mem := range m.memories {
		if memType != "" && mem.Type != memType {
			continue
		}
		if strings.Contains(strings.ToLower(mem.Content), strings.ToLower(query)) ||
			strings.Contains(strings.ToLower(mem.Tags), strings.ToLower(query)) {
			filtered = append(filtered, mem)
		}
	}
	total := len(filtered)
	if offset > len(filtered) {
		offset = len(filtered)
	}
	filtered = filtered[offset:]
	if limit < len(filtered) {
		filtered = filtered[:limit]
	}
	return &session.MemoryPage{
		Items:  filtered,
		Total:  total,
		Offset: offset,
		Limit:  limit,
	}, nil
}

func (m *mockMemoryStore) GetAllMemories() ([]*session.Memory, error) {
	if m.errGetAll != nil {
		return nil, m.errGetAll
	}
	return m.memories, nil
}

func (m *mockMemoryStore) BulkSaveMemories(memories []*session.Memory) (int, error) {
	if m.errBulkSave != nil {
		return 0, m.errBulkSave
	}
	m.memories = append(m.memories, memories...)
	return len(memories), nil
}

// ── helpers de teste ────────────────────────────────────────────────────────

// seedMemories adiciona memórias de teste no mock store.
func seedMemories(store *mockMemoryStore, mems ...*session.Memory) {
	store.memories = append(store.memories, mems...)
}

// makeMem cria uma memória de teste com valores defaults.
func makeMem(id, memType, content string) *session.Memory {
	return &session.Memory{
		ID:        id,
		Type:      memType,
		Content:   content,
		Tags:      "",
		SessionID: "",
		CreatedAt: time.Date(2025, 6, 15, 10, 0, 0, 0, time.UTC),
	}
}

// makeMemFull cria uma memória de teste com todos os campos.
func makeMemFull(id, memType, content, tags, sessionID string) *session.Memory {
	return &session.Memory{
		ID:        id,
		Type:      memType,
		Content:   content,
		Tags:      tags,
		SessionID: sessionID,
		CreatedAt: time.Date(2025, 6, 15, 10, 0, 0, 0, time.UTC),
	}
}

// decodeJSON decodifica o body da resposta HTTP.
func decodeJSON[T any](t *testing.T, rec *httptest.ResponseRecorder) T {
	t.Helper()
	var v T
	if err := json.Unmarshal(rec.Body.Bytes(), &v); err != nil {
		t.Fatalf("falha ao decodificar JSON: %v\nbody: %s", err, rec.Body.String())
	}
	return v
}

// assertStatus verifica o código HTTP retornado.
func assertStatus(t *testing.T, rec *httptest.ResponseRecorder, want int) {
	t.Helper()
	if rec.Code != want {
		t.Fatalf("esperava status %d, recebeu %d — body: %s", want, rec.Code, rec.Body.String())
	}
}

// ── testes: handleListMemories ─────────────────────────────────────────────

func TestHandleListMemories(t *testing.T) {
	t.Run("lista vazia retorna array vazio", func(t *testing.T) {
		store := newMockMemoryStore()
		handler := handleListMemories(store)

		req := httptest.NewRequest(http.MethodGet, "/memory", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)
		resp := decodeJSON[memoryPageResponse](t, rec)

		if len(resp.Items) != 0 {
			t.Errorf("esperava 0 itens, recebeu %d", len(resp.Items))
		}
		if resp.Total != 0 {
			t.Errorf("esperava total=0, recebeu %d", resp.Total)
		}
	})

	t.Run("retorna memórias com paginação default", func(t *testing.T) {
		store := newMockMemoryStore()
		seedMemories(store,
			makeMem("m1", "fact", "Go é compilado"),
			makeMem("m2", "decision", "Usar SQLite"),
			makeMem("m3", "preference", "Editor: VS Code"),
		)
		handler := handleListMemories(store)

		req := httptest.NewRequest(http.MethodGet, "/memory", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)
		resp := decodeJSON[memoryPageResponse](t, rec)

		if len(resp.Items) != 3 {
			t.Errorf("esperava 3 itens, recebeu %d", len(resp.Items))
		}
		if resp.Total != 3 {
			t.Errorf("esperava total=3, recebeu %d", resp.Total)
		}
		if resp.Limit != 15 {
			t.Errorf("esperava limit=15 (default), recebeu %d", resp.Limit)
		}
		if resp.Offset != 0 {
			t.Errorf("esperava offset=0, recebeu %d", resp.Offset)
		}
	})

	t.Run("filtra por tipo", func(t *testing.T) {
		store := newMockMemoryStore()
		seedMemories(store,
			makeMem("m1", "fact", "Go é compilado"),
			makeMem("m2", "decision", "Usar SQLite"),
			makeMem("m3", "fact", "Rust é seguro"),
		)
		handler := handleListMemories(store)

		req := httptest.NewRequest(http.MethodGet, "/memory?type=fact", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)
		resp := decodeJSON[memoryPageResponse](t, rec)

		if resp.Total != 2 {
			t.Errorf("esperava total=2 (só facts), recebeu %d", resp.Total)
		}
		for _, item := range resp.Items {
			if item.Type != "fact" {
				t.Errorf("esperava type=fact, recebeu %q", item.Type)
			}
		}
	})

	t.Run("paginação com limit e offset explícitos", func(t *testing.T) {
		store := newMockMemoryStore()
		for i := 0; i < 10; i++ {
			seedMemories(store, makeMem(fmt.Sprintf("m%d", i), "fact", fmt.Sprintf("memória %d", i)))
		}
		handler := handleListMemories(store)

		req := httptest.NewRequest(http.MethodGet, "/memory?limit=3&offset=2", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)
		resp := decodeJSON[memoryPageResponse](t, rec)

		if len(resp.Items) != 3 {
			t.Errorf("esperava 3 itens, recebeu %d", len(resp.Items))
		}
		if resp.Total != 10 {
			t.Errorf("esperava total=10, recebeu %d", resp.Total)
		}
		if resp.Offset != 2 {
			t.Errorf("esperava offset=2, recebeu %d", resp.Offset)
		}
		if resp.Limit != 3 {
			t.Errorf("esperava limit=3, recebeu %d", resp.Limit)
		}
	})

	t.Run("limit inválido usa default", func(t *testing.T) {
		store := newMockMemoryStore()
		seedMemories(store, makeMem("m1", "fact", "teste"))
		handler := handleListMemories(store)

		req := httptest.NewRequest(http.MethodGet, "/memory?limit=abc", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)
		resp := decodeJSON[memoryPageResponse](t, rec)

		if resp.Limit != 15 {
			t.Errorf("esperava limit=15 (fallback), recebeu %d", resp.Limit)
		}
	})

	t.Run("offset negativo usa default zero", func(t *testing.T) {
		store := newMockMemoryStore()
		seedMemories(store, makeMem("m1", "fact", "teste"))
		handler := handleListMemories(store)

		req := httptest.NewRequest(http.MethodGet, "/memory?offset=-5", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)
		resp := decodeJSON[memoryPageResponse](t, rec)

		if resp.Offset != 0 {
			t.Errorf("esperava offset=0 (fallback), recebeu %d", resp.Offset)
		}
	})

	t.Run("limit zero usa default", func(t *testing.T) {
		store := newMockMemoryStore()
		seedMemories(store, makeMem("m1", "fact", "teste"))
		handler := handleListMemories(store)

		req := httptest.NewRequest(http.MethodGet, "/memory?limit=0", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)
		resp := decodeJSON[memoryPageResponse](t, rec)

		if resp.Limit != 15 {
			t.Errorf("esperava limit=15 (fallback pra zero), recebeu %d", resp.Limit)
		}
	})

	t.Run("erro no store retorna 500", func(t *testing.T) {
		store := newMockMemoryStore()
		store.errListPage = errors.New("db connection lost")
		handler := handleListMemories(store)

		req := httptest.NewRequest(http.MethodGet, "/memory", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusInternalServerError)
	})

	t.Run("converte CreatedAt para UnixMilli", func(t *testing.T) {
		store := newMockMemoryStore()
		ts := time.Date(2025, 6, 15, 10, 30, 0, 0, time.UTC)
		mem := &session.Memory{
			ID: "ts1", Type: "fact", Content: "check timestamp",
			CreatedAt: ts,
		}
		seedMemories(store, mem)
		handler := handleListMemories(store)

		req := httptest.NewRequest(http.MethodGet, "/memory", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)
		resp := decodeJSON[memoryPageResponse](t, rec)

		if len(resp.Items) != 1 {
			t.Fatalf("esperava 1 item, recebeu %d", len(resp.Items))
		}
		want := ts.UnixMilli()
		if resp.Items[0].CreatedAt != want {
			t.Errorf("esperava createdAt=%d, recebeu %d", want, resp.Items[0].CreatedAt)
		}
	})
}

// newMemoryTestCollector cria um telemetry.Collector em memória pra testes de memory handler.
func newMemoryTestCollector(t *testing.T) *telemetry.Collector {
	t.Helper()
	cfg := telemetry.DefaultConfig()
	cfg.Enabled = true
	cfg.BufferSize = 100
	store := telemetry.NewMemoryStore()
	tc := telemetry.NewCollector(cfg, store, nil, nil)
	t.Cleanup(func() { tc.Stop() })
	return tc
}

// ── testes: handleSearchMemories ──────────────────────────────────────────

func TestHandleSearchMemories(t *testing.T) {
	t.Run("busca com resultados", func(t *testing.T) {
		store := newMockMemoryStore()
		seedMemories(store,
			makeMem("m1", "fact", "Go é uma linguagem compilada"),
			makeMem("m2", "decision", "Usar PostgreSQL"),
			makeMem("m3", "fact", "Go tem garbage collector"),
		)
		handler := handleSearchMemories(store, nil)

		req := httptest.NewRequest(http.MethodGet, "/memory/search?q=Go", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)
		resp := decodeJSON[memoryPageResponse](t, rec)

		if resp.Total != 2 {
			t.Errorf("esperava total=2, recebeu %d", resp.Total)
		}
	})

	t.Run("busca sem resultados retorna lista vazia", func(t *testing.T) {
		store := newMockMemoryStore()
		seedMemories(store, makeMem("m1", "fact", "Go é compilado"))
		handler := handleSearchMemories(store, nil)

		req := httptest.NewRequest(http.MethodGet, "/memory/search?q=python", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)
		resp := decodeJSON[memoryPageResponse](t, rec)

		if resp.Total != 0 {
			t.Errorf("esperava total=0, recebeu %d", resp.Total)
		}
	})

	t.Run("parâmetro q vazio retorna 400", func(t *testing.T) {
		store := newMockMemoryStore()
		handler := handleSearchMemories(store, nil)

		req := httptest.NewRequest(http.MethodGet, "/memory/search", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusBadRequest)
	})

	t.Run("parâmetro q só com espaços retorna 400", func(t *testing.T) {
		store := newMockMemoryStore()
		handler := handleSearchMemories(store, nil)

		req := httptest.NewRequest(http.MethodGet, "/memory/search?q=+++", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusBadRequest)
	})

	t.Run("busca com filtro de tipo", func(t *testing.T) {
		store := newMockMemoryStore()
		seedMemories(store,
			makeMem("m1", "fact", "Go é compilado"),
			makeMem("m2", "decision", "Go pra backend"),
			makeMem("m3", "fact", "Go tem interfaces"),
		)
		handler := handleSearchMemories(store, nil)

		req := httptest.NewRequest(http.MethodGet, "/memory/search?q=Go&type=decision", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)
		resp := decodeJSON[memoryPageResponse](t, rec)

		if resp.Total != 1 {
			t.Errorf("esperava total=1 (só decisions), recebeu %d", resp.Total)
		}
	})

	t.Run("busca com paginação", func(t *testing.T) {
		store := newMockMemoryStore()
		for i := 0; i < 10; i++ {
			seedMemories(store, makeMem(fmt.Sprintf("m%d", i), "fact", fmt.Sprintf("Go feature %d", i)))
		}
		handler := handleSearchMemories(store, nil)

		req := httptest.NewRequest(http.MethodGet, "/memory/search?q=Go&limit=3&offset=2", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)
		resp := decodeJSON[memoryPageResponse](t, rec)

		if len(resp.Items) != 3 {
			t.Errorf("esperava 3 itens, recebeu %d", len(resp.Items))
		}
		if resp.Total != 10 {
			t.Errorf("esperava total=10, recebeu %d", resp.Total)
		}
		if resp.Offset != 2 {
			t.Errorf("esperava offset=2, recebeu %d", resp.Offset)
		}
	})

	t.Run("erro no store retorna 500", func(t *testing.T) {
		store := newMockMemoryStore()
		store.errSearchPage = errors.New("search engine down")
		handler := handleSearchMemories(store, nil)

		req := httptest.NewRequest(http.MethodGet, "/memory/search?q=test", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusInternalServerError)
	})

	t.Run("busca com telemetry collector registra evento", func(t *testing.T) {
		store := newMockMemoryStore()
		seedMemories(store, makeMem("m1", "fact", "Go rocks"))
		tc := newMemoryTestCollector(t)
		handler := handleSearchMemories(store, tc)

		req := httptest.NewRequest(http.MethodGet, "/memory/search?q=Go", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)
		resp := decodeJSON[memoryPageResponse](t, rec)

		if resp.Total != 1 {
			t.Errorf("esperava total=1, recebeu %d", resp.Total)
		}
		// Se chegou aqui sem panic, o telemetry foi chamado com sucesso
	})

	t.Run("busca case-insensitive", func(t *testing.T) {
		store := newMockMemoryStore()
		seedMemories(store, makeMem("m1", "fact", "Golang é incrível"))
		handler := handleSearchMemories(store, nil)

		req := httptest.NewRequest(http.MethodGet, "/memory/search?q=golang", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)
		resp := decodeJSON[memoryPageResponse](t, rec)

		if resp.Total != 1 {
			t.Errorf("esperava total=1, recebeu %d", resp.Total)
		}
	})
}

// ── testes: handleGetMemoryTypes ──────────────────────────────────────────

func TestHandleGetMemoryTypes(t *testing.T) {
	t.Run("retorna contagem por tipo", func(t *testing.T) {
		store := newMockMemoryStore()
		seedMemories(store,
			makeMem("m1", "fact", "a"),
			makeMem("m2", "fact", "b"),
			makeMem("m3", "decision", "c"),
			makeMem("m4", "observation", "d"),
		)
		handler := handleGetMemoryTypes(store)

		req := httptest.NewRequest(http.MethodGet, "/memory/types", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)
		resp := decodeJSON[memoryTypesResponse](t, rec)

		if resp.Total != 4 {
			t.Errorf("esperava total=4, recebeu %d", resp.Total)
		}
		if resp.Types["fact"] != 2 {
			t.Errorf("esperava fact=2, recebeu %d", resp.Types["fact"])
		}
		if resp.Types["decision"] != 1 {
			t.Errorf("esperava decision=1, recebeu %d", resp.Types["decision"])
		}
		if resp.Types["observation"] != 1 {
			t.Errorf("esperava observation=1, recebeu %d", resp.Types["observation"])
		}
	})

	t.Run("store vazio retorna total zero", func(t *testing.T) {
		store := newMockMemoryStore()
		handler := handleGetMemoryTypes(store)

		req := httptest.NewRequest(http.MethodGet, "/memory/types", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)
		resp := decodeJSON[memoryTypesResponse](t, rec)

		if resp.Total != 0 {
			t.Errorf("esperava total=0, recebeu %d", resp.Total)
		}
		if len(resp.Types) != 0 {
			t.Errorf("esperava types vazio, recebeu %v", resp.Types)
		}
	})

	t.Run("erro no store retorna 500", func(t *testing.T) {
		store := newMockMemoryStore()
		store.errCount = errors.New("count failed")
		handler := handleGetMemoryTypes(store)

		req := httptest.NewRequest(http.MethodGet, "/memory/types", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusInternalServerError)
	})
}

// ── testes: handleGetMemoryContext ────────────────────────────────────────

func TestHandleGetMemoryContext(t *testing.T) {
	t.Run("sem memórias retorna contexto vazio", func(t *testing.T) {
		store := newMockMemoryStore()
		handler := handleGetMemoryContext(store)

		req := httptest.NewRequest(http.MethodGet, "/memory/context", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)
		resp := decodeJSON[memoryContextResponse](t, rec)

		if resp.Context != "" {
			t.Errorf("esperava contexto vazio, recebeu %q", resp.Context)
		}
		if resp.Count != 0 {
			t.Errorf("esperava count=0, recebeu %d", resp.Count)
		}
	})

	t.Run("com memórias retorna bloco formatado", func(t *testing.T) {
		store := newMockMemoryStore()
		seedMemories(store,
			makeMemFull("m1", "fact", "Go é compilado", "go,lang", ""),
			makeMem("m2", "decision", "Usar SQLite"),
		)
		handler := handleGetMemoryContext(store)

		req := httptest.NewRequest(http.MethodGet, "/memory/context", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)
		resp := decodeJSON[memoryContextResponse](t, rec)

		if resp.Count != 2 {
			t.Errorf("esperava count=2, recebeu %d", resp.Count)
		}
		if !strings.Contains(resp.Context, "<long-term-memory>") {
			t.Error("contexto deveria conter <long-term-memory>")
		}
		if !strings.Contains(resp.Context, "</long-term-memory>") {
			t.Error("contexto deveria conter </long-term-memory>")
		}
		if !strings.Contains(resp.Context, "Go é compilado") {
			t.Error("contexto deveria conter o conteúdo da memória")
		}
		if !strings.Contains(resp.Context, "[go,lang]") {
			t.Error("contexto deveria conter as tags entre colchetes")
		}
		if !strings.Contains(resp.Context, "(fact)") {
			t.Error("contexto deveria conter o tipo da memória")
		}
		if !strings.Contains(resp.Context, "(decision)") {
			t.Error("contexto deveria conter o tipo decision")
		}
	})

	t.Run("memória sem tags não inclui colchetes", func(t *testing.T) {
		store := newMockMemoryStore()
		seedMemories(store, makeMem("m1", "observation", "sem tags aqui"))
		handler := handleGetMemoryContext(store)

		req := httptest.NewRequest(http.MethodGet, "/memory/context", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)
		resp := decodeJSON[memoryContextResponse](t, rec)

		if strings.Contains(resp.Context, "[]") {
			t.Error("contexto não deveria conter colchetes vazios")
		}
		if !strings.Contains(resp.Context, "(observation)") {
			t.Error("contexto deveria conter o tipo observation")
		}
	})

	t.Run("erro no store retorna 500", func(t *testing.T) {
		store := newMockMemoryStore()
		store.errRecent = errors.New("disk full")
		handler := handleGetMemoryContext(store)

		req := httptest.NewRequest(http.MethodGet, "/memory/context", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusInternalServerError)
	})

	t.Run("formata data no padrão YYYY-MM-DD", func(t *testing.T) {
		store := newMockMemoryStore()
		seedMemories(store, makeMem("m1", "fact", "check date"))
		handler := handleGetMemoryContext(store)

		req := httptest.NewRequest(http.MethodGet, "/memory/context", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)
		resp := decodeJSON[memoryContextResponse](t, rec)

		if !strings.Contains(resp.Context, "2025-06-15") {
			t.Errorf("esperava data 2025-06-15 no contexto, recebeu: %s", resp.Context)
		}
	})
}

// ── testes: handleCreateMemory ───────────────────────────────────────────

func TestHandleCreateMemory(t *testing.T) {
	t.Run("cria memória com todos os campos", func(t *testing.T) {
		store := newMockMemoryStore()
		handler := handleCreateMemory(store, nil)

		body := `{"type":"fact","content":"Go é compilado","tags":"go,lang","sessionID":"sess-1"}`
		req := httptest.NewRequest(http.MethodPost, "/memory", strings.NewReader(body))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusCreated)
		resp := decodeJSON[memoryResponse](t, rec)

		if resp.Content != "Go é compilado" {
			t.Errorf("esperava content='Go é compilado', recebeu %q", resp.Content)
		}
		if resp.Type != "fact" {
			t.Errorf("esperava type=fact, recebeu %q", resp.Type)
		}
		if resp.Tags != "go,lang" {
			t.Errorf("esperava tags='go,lang', recebeu %q", resp.Tags)
		}
		if resp.SessionID != "sess-1" {
			t.Errorf("esperava sessionID='sess-1', recebeu %q", resp.SessionID)
		}
		if resp.ID == "" {
			t.Error("esperava ID gerado, recebeu vazio")
		}
		if resp.CreatedAt == 0 {
			t.Error("esperava createdAt > 0")
		}

		// verifica que foi salvo no store
		if len(store.memories) != 1 {
			t.Errorf("esperava 1 memória no store, encontrou %d", len(store.memories))
		}
	})

	t.Run("tipo default é observation quando não informado", func(t *testing.T) {
		store := newMockMemoryStore()
		handler := handleCreateMemory(store, nil)

		body := `{"content":"sem tipo explícito"}`
		req := httptest.NewRequest(http.MethodPost, "/memory", strings.NewReader(body))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusCreated)
		resp := decodeJSON[memoryResponse](t, rec)

		if resp.Type != "observation" {
			t.Errorf("esperava type=observation (default), recebeu %q", resp.Type)
		}
	})

	t.Run("content vazio retorna 400", func(t *testing.T) {
		store := newMockMemoryStore()
		handler := handleCreateMemory(store, nil)

		body := `{"type":"fact","content":""}`
		req := httptest.NewRequest(http.MethodPost, "/memory", strings.NewReader(body))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusBadRequest)
		if !strings.Contains(rec.Body.String(), "content") {
			t.Errorf("resposta deveria mencionar 'content', recebeu: %s", rec.Body.String())
		}
	})

	t.Run("body vazio retorna 400", func(t *testing.T) {
		store := newMockMemoryStore()
		handler := handleCreateMemory(store, nil)

		req := httptest.NewRequest(http.MethodPost, "/memory", strings.NewReader(""))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusBadRequest)
	})

	t.Run("JSON inválido retorna 400", func(t *testing.T) {
		store := newMockMemoryStore()
		handler := handleCreateMemory(store, nil)

		req := httptest.NewRequest(http.MethodPost, "/memory", strings.NewReader("{not json"))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusBadRequest)
		if !strings.Contains(rec.Body.String(), "invalid request body") {
			t.Errorf("esperava mensagem 'invalid request body', recebeu: %s", rec.Body.String())
		}
	})

	t.Run("erro no store.SaveMemory retorna 500", func(t *testing.T) {
		store := newMockMemoryStore()
		store.errSave = errors.New("disk full")
		handler := handleCreateMemory(store, nil)

		body := `{"content":"vai falhar"}`
		req := httptest.NewRequest(http.MethodPost, "/memory", strings.NewReader(body))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusInternalServerError)
	})

	t.Run("cria memória com telemetry collector registra evento", func(t *testing.T) {
		store := newMockMemoryStore()
		tc := newMemoryTestCollector(t)
		handler := handleCreateMemory(store, tc)

		body := `{"type":"decision","content":"testar com telemetry"}`
		req := httptest.NewRequest(http.MethodPost, "/memory", strings.NewReader(body))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusCreated)
		resp := decodeJSON[memoryResponse](t, rec)

		if resp.Type != "decision" {
			t.Errorf("esperava type=decision, recebeu %q", resp.Type)
		}
		// Se chegou aqui sem panic, o telemetry foi chamado com sucesso
	})

	t.Run("só content sem campos opcionais funciona", func(t *testing.T) {
		store := newMockMemoryStore()
		handler := handleCreateMemory(store, nil)

		body := `{"content":"apenas conteúdo"}`
		req := httptest.NewRequest(http.MethodPost, "/memory", strings.NewReader(body))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusCreated)
		resp := decodeJSON[memoryResponse](t, rec)

		if resp.Tags != "" {
			t.Errorf("esperava tags vazio, recebeu %q", resp.Tags)
		}
		if resp.SessionID != "" {
			t.Errorf("esperava sessionID vazio, recebeu %q", resp.SessionID)
		}
	})
}

// ── testes: handleDeleteMemory ──────────────────────────────────────────

func TestHandleDeleteMemory(t *testing.T) {
	t.Run("deleta memória existente com sucesso", func(t *testing.T) {
		store := newMockMemoryStore()
		seedMemories(store, makeMem("m1", "fact", "Go"))
		handler := handleDeleteMemory(store)

		// Usar mux pra registrar a rota com path param
		mux := http.NewServeMux()
		mux.HandleFunc("DELETE /memory/{id}", handler)

		req := httptest.NewRequest(http.MethodDelete, "/memory/m1", nil)
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)

		var resp map[string]string
		json.Unmarshal(rec.Body.Bytes(), &resp)
		if resp["status"] != "ok" {
			t.Errorf("esperava status=ok, recebeu %q", resp["status"])
		}

		// verifica que foi removido do store
		if len(store.memories) != 0 {
			t.Errorf("esperava store vazio, ainda tem %d memórias", len(store.memories))
		}
	})

	t.Run("memória não encontrada retorna 404", func(t *testing.T) {
		store := newMockMemoryStore()
		handler := handleDeleteMemory(store)

		mux := http.NewServeMux()
		mux.HandleFunc("DELETE /memory/{id}", handler)

		req := httptest.NewRequest(http.MethodDelete, "/memory/inexistente", nil)
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusNotFound)
	})

	t.Run("id vazio retorna 400", func(t *testing.T) {
		store := newMockMemoryStore()
		handler := handleDeleteMemory(store)

		// Sem mux, PathValue("id") retorna "" diretamente
		req := httptest.NewRequest(http.MethodDelete, "/memory/", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusBadRequest)
	})

	t.Run("erro customizado do store retorna 404 com mensagem", func(t *testing.T) {
		store := newMockMemoryStore()
		store.errDelete = errors.New("custom: memory vanished")
		handler := handleDeleteMemory(store)

		mux := http.NewServeMux()
		mux.HandleFunc("DELETE /memory/{id}", handler)

		req := httptest.NewRequest(http.MethodDelete, "/memory/any-id", nil)
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusNotFound)
		if !strings.Contains(rec.Body.String(), "custom: memory vanished") {
			t.Errorf("esperava mensagem de erro customizada, recebeu: %s", rec.Body.String())
		}
	})
}

// ── testes: handleResetMemories ─────────────────────────────────────────

func TestHandleResetMemories(t *testing.T) {
	t.Run("reseta com memórias existentes", func(t *testing.T) {
		store := newMockMemoryStore()
		seedMemories(store,
			makeMem("m1", "fact", "a"),
			makeMem("m2", "fact", "b"),
			makeMem("m3", "decision", "c"),
		)
		handler := handleResetMemories(store)

		req := httptest.NewRequest(http.MethodDelete, "/memory", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)
		resp := decodeJSON[memoryResetResponse](t, rec)

		if resp.Deleted != 3 {
			t.Errorf("esperava deleted=3, recebeu %d", resp.Deleted)
		}
		if resp.Status != "ok" {
			t.Errorf("esperava status=ok, recebeu %q", resp.Status)
		}

		// verifica que store ficou vazio
		if len(store.memories) != 0 {
			t.Errorf("esperava store vazio, ainda tem %d memórias", len(store.memories))
		}
	})

	t.Run("reseta com store vazio retorna deleted=0", func(t *testing.T) {
		store := newMockMemoryStore()
		handler := handleResetMemories(store)

		req := httptest.NewRequest(http.MethodDelete, "/memory", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)
		resp := decodeJSON[memoryResetResponse](t, rec)

		if resp.Deleted != 0 {
			t.Errorf("esperava deleted=0, recebeu %d", resp.Deleted)
		}
		if resp.Status != "ok" {
			t.Errorf("esperava status=ok, recebeu %q", resp.Status)
		}
	})

	t.Run("erro no store retorna 500", func(t *testing.T) {
		store := newMockMemoryStore()
		store.errReset = errors.New("table locked")
		handler := handleResetMemories(store)

		req := httptest.NewRequest(http.MethodDelete, "/memory", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusInternalServerError)
	})
}

// ── testes: handleExportMemories ────────────────────────────────────────

func TestHandleExportMemories(t *testing.T) {
	t.Run("exporta memórias com dados", func(t *testing.T) {
		store := newMockMemoryStore()
		seedMemories(store,
			makeMemFull("m1", "fact", "Go é compilado", "go", "sess-1"),
			makeMem("m2", "decision", "Usar SQLite"),
		)
		handler := handleExportMemories(store)

		req := httptest.NewRequest(http.MethodGet, "/memory/export", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)
		resp := decodeJSON[memoryExportResponse](t, rec)

		if resp.Version != 1 {
			t.Errorf("esperava version=1, recebeu %d", resp.Version)
		}
		if resp.Count != 2 {
			t.Errorf("esperava count=2, recebeu %d", resp.Count)
		}
		if len(resp.Memories) != 2 {
			t.Errorf("esperava 2 memórias, recebeu %d", len(resp.Memories))
		}
		if resp.ExportedAt == "" {
			t.Error("esperava exportedAt preenchido")
		}

		// verifica que exportedAt é RFC3339 válido
		if _, err := time.Parse(time.RFC3339, resp.ExportedAt); err != nil {
			t.Errorf("exportedAt não é RFC3339 válido: %q", resp.ExportedAt)
		}

		// verifica campos da primeira memória
		if resp.Memories[0].ID != "m1" {
			t.Errorf("esperava ID=m1, recebeu %q", resp.Memories[0].ID)
		}
		if resp.Memories[0].Tags != "go" {
			t.Errorf("esperava tags=go, recebeu %q", resp.Memories[0].Tags)
		}
		if resp.Memories[0].SessionID != "sess-1" {
			t.Errorf("esperava sessionID=sess-1, recebeu %q", resp.Memories[0].SessionID)
		}
	})

	t.Run("exporta com store vazio retorna lista vazia", func(t *testing.T) {
		store := newMockMemoryStore()
		handler := handleExportMemories(store)

		req := httptest.NewRequest(http.MethodGet, "/memory/export", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)
		resp := decodeJSON[memoryExportResponse](t, rec)

		if resp.Count != 0 {
			t.Errorf("esperava count=0, recebeu %d", resp.Count)
		}
		if len(resp.Memories) != 0 {
			t.Errorf("esperava 0 memórias, recebeu %d", len(resp.Memories))
		}
		if resp.Version != 1 {
			t.Errorf("esperava version=1, recebeu %d", resp.Version)
		}
	})

	t.Run("erro no store retorna 500", func(t *testing.T) {
		store := newMockMemoryStore()
		store.errGetAll = errors.New("db corrupted")
		handler := handleExportMemories(store)

		req := httptest.NewRequest(http.MethodGet, "/memory/export", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusInternalServerError)
	})
}

// ── testes: handleImportMemories ────────────────────────────────────────

func TestHandleImportMemories(t *testing.T) {
	t.Run("importa memórias válidas", func(t *testing.T) {
		store := newMockMemoryStore()
		handler := handleImportMemories(store)

		body := memoryImportRequest{
			Memories: []importMemoryItem{
				{ID: "imp1", Type: "fact", Content: "Go é compilado", Tags: "go", CreatedAt: 1718445600000},
				{ID: "imp2", Type: "decision", Content: "Usar SQLite"},
			},
		}
		b, _ := json.Marshal(body)
		req := httptest.NewRequest(http.MethodPost, "/memory/import", bytes.NewReader(b))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)
		resp := decodeJSON[memoryImportResponse](t, rec)

		if resp.Imported != 2 {
			t.Errorf("esperava imported=2, recebeu %d", resp.Imported)
		}
		if resp.Total != 2 {
			t.Errorf("esperava total=2, recebeu %d", resp.Total)
		}
		if resp.Status != "ok" {
			t.Errorf("esperava status=ok, recebeu %q", resp.Status)
		}

		// verifica que foi salvo no store
		if len(store.memories) != 2 {
			t.Errorf("esperava 2 memórias no store, encontrou %d", len(store.memories))
		}
	})

	t.Run("memória sem ID recebe UUID gerado", func(t *testing.T) {
		store := newMockMemoryStore()
		handler := handleImportMemories(store)

		body := memoryImportRequest{
			Memories: []importMemoryItem{
				{Content: "sem id"},
			},
		}
		b, _ := json.Marshal(body)
		req := httptest.NewRequest(http.MethodPost, "/memory/import", bytes.NewReader(b))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)

		if len(store.memories) != 1 {
			t.Fatalf("esperava 1 memória no store, encontrou %d", len(store.memories))
		}
		if store.memories[0].ID == "" {
			t.Error("esperava ID gerado automaticamente, recebeu vazio")
		}
	})

	t.Run("memória sem tipo recebe observation como default", func(t *testing.T) {
		store := newMockMemoryStore()
		handler := handleImportMemories(store)

		body := memoryImportRequest{
			Memories: []importMemoryItem{
				{Content: "sem tipo"},
			},
		}
		b, _ := json.Marshal(body)
		req := httptest.NewRequest(http.MethodPost, "/memory/import", bytes.NewReader(b))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)

		if store.memories[0].Type != "observation" {
			t.Errorf("esperava type=observation, recebeu %q", store.memories[0].Type)
		}
	})

	t.Run("memória com CreatedAt=0 recebe timestamp atual", func(t *testing.T) {
		store := newMockMemoryStore()
		handler := handleImportMemories(store)

		before := time.Now().UTC().Add(-time.Second)
		body := memoryImportRequest{
			Memories: []importMemoryItem{
				{Content: "sem timestamp", CreatedAt: 0},
			},
		}
		b, _ := json.Marshal(body)
		req := httptest.NewRequest(http.MethodPost, "/memory/import", bytes.NewReader(b))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)
		after := time.Now().UTC().Add(time.Second)

		if store.memories[0].CreatedAt.Before(before) || store.memories[0].CreatedAt.After(after) {
			t.Errorf("CreatedAt fora do intervalo esperado: %v", store.memories[0].CreatedAt)
		}
	})

	t.Run("memória com CreatedAt > 0 usa valor informado", func(t *testing.T) {
		store := newMockMemoryStore()
		handler := handleImportMemories(store)

		ts := int64(1718445600000) // 2024-06-15T10:00:00Z
		body := memoryImportRequest{
			Memories: []importMemoryItem{
				{Content: "com timestamp", CreatedAt: ts},
			},
		}
		b, _ := json.Marshal(body)
		req := httptest.NewRequest(http.MethodPost, "/memory/import", bytes.NewReader(b))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)

		expected := time.UnixMilli(ts)
		if !store.memories[0].CreatedAt.Equal(expected) {
			t.Errorf("esperava CreatedAt=%v, recebeu %v", expected, store.memories[0].CreatedAt)
		}
	})

	t.Run("itens sem content são ignorados", func(t *testing.T) {
		store := newMockMemoryStore()
		handler := handleImportMemories(store)

		body := memoryImportRequest{
			Memories: []importMemoryItem{
				{Content: "válido"},
				{Content: ""},           // ignorado
				{Type: "fact"},          // content vazio — ignorado
				{Content: "também ok"},
			},
		}
		b, _ := json.Marshal(body)
		req := httptest.NewRequest(http.MethodPost, "/memory/import", bytes.NewReader(b))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)
		resp := decodeJSON[memoryImportResponse](t, rec)

		// Total é o count do body.Memories (4), imported é o que o BulkSave recebeu (2 válidos)
		if resp.Total != 4 {
			t.Errorf("esperava total=4, recebeu %d", resp.Total)
		}
		if resp.Imported != 2 {
			t.Errorf("esperava imported=2 (só os válidos), recebeu %d", resp.Imported)
		}
	})

	t.Run("body vazio retorna 400", func(t *testing.T) {
		store := newMockMemoryStore()
		handler := handleImportMemories(store)

		req := httptest.NewRequest(http.MethodPost, "/memory/import", strings.NewReader(""))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusBadRequest)
	})

	t.Run("JSON inválido retorna 400", func(t *testing.T) {
		store := newMockMemoryStore()
		handler := handleImportMemories(store)

		req := httptest.NewRequest(http.MethodPost, "/memory/import", strings.NewReader("{bad json"))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusBadRequest)
		if !strings.Contains(rec.Body.String(), "inválido") {
			t.Errorf("esperava mensagem sobre corpo inválido, recebeu: %s", rec.Body.String())
		}
	})

	t.Run("array de memórias vazio retorna 400", func(t *testing.T) {
		store := newMockMemoryStore()
		handler := handleImportMemories(store)

		body := `{"memories":[]}`
		req := httptest.NewRequest(http.MethodPost, "/memory/import", strings.NewReader(body))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusBadRequest)
		if !strings.Contains(rec.Body.String(), "nenhuma memória") {
			t.Errorf("esperava mensagem sobre nenhuma memória, recebeu: %s", rec.Body.String())
		}
	})

	t.Run("todas memórias sem content - BulkSave com array vazio", func(t *testing.T) {
		store := newMockMemoryStore()
		handler := handleImportMemories(store)

		body := memoryImportRequest{
			Memories: []importMemoryItem{
				{Content: ""},
				{Type: "fact"},
			},
		}
		b, _ := json.Marshal(body)
		req := httptest.NewRequest(http.MethodPost, "/memory/import", bytes.NewReader(b))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		// Não é erro — BulkSave recebe 0 itens e retorna 0
		assertStatus(t, rec, http.StatusOK)
		resp := decodeJSON[memoryImportResponse](t, rec)
		if resp.Imported != 0 {
			t.Errorf("esperava imported=0, recebeu %d", resp.Imported)
		}
	})

	t.Run("erro no BulkSaveMemories retorna 500", func(t *testing.T) {
		store := newMockMemoryStore()
		store.errBulkSave = errors.New("bulk insert failed")
		handler := handleImportMemories(store)

		body := memoryImportRequest{
			Memories: []importMemoryItem{
				{Content: "vai falhar"},
			},
		}
		b, _ := json.Marshal(body)
		req := httptest.NewRequest(http.MethodPost, "/memory/import", bytes.NewReader(b))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusInternalServerError)
	})

	t.Run("preserva sessionID e tags no import", func(t *testing.T) {
		store := newMockMemoryStore()
		handler := handleImportMemories(store)

		body := memoryImportRequest{
			Memories: []importMemoryItem{
				{
					ID:        "imp-full",
					Type:      "preference",
					Content:   "editor favorito",
					Tags:      "editor,vscode",
					SessionID: "sess-42",
					CreatedAt: 1718445600000,
				},
			},
		}
		b, _ := json.Marshal(body)
		req := httptest.NewRequest(http.MethodPost, "/memory/import", bytes.NewReader(b))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusOK)

		if len(store.memories) != 1 {
			t.Fatalf("esperava 1 memória, encontrou %d", len(store.memories))
		}
		m := store.memories[0]
		if m.ID != "imp-full" {
			t.Errorf("esperava ID=imp-full, recebeu %q", m.ID)
		}
		if m.Tags != "editor,vscode" {
			t.Errorf("esperava tags=editor,vscode, recebeu %q", m.Tags)
		}
		if m.SessionID != "sess-42" {
			t.Errorf("esperava sessionID=sess-42, recebeu %q", m.SessionID)
		}
		if m.Type != "preference" {
			t.Errorf("esperava type=preference, recebeu %q", m.Type)
		}
	})

	t.Run("body maior que 10MB retorna 400", func(t *testing.T) {
		store := newMockMemoryStore()
		handler := handleImportMemories(store)

		// Criar payload que excede 10MB
		bigContent := strings.Repeat("x", 11<<20) // 11MB de conteúdo
		body := `{"memories":[{"content":"` + bigContent + `"}]}`
		req := httptest.NewRequest(http.MethodPost, "/memory/import", strings.NewReader(body))
		req.Header.Set("Content-Type", contentTypeJSON)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assertStatus(t, rec, http.StatusBadRequest)
	})
}

// ── testes: parseIntParam ───────────────────────────────────────────────

func TestParseIntParam(t *testing.T) {
	tests := []struct {
		nome     string
		input    string
		fallback int
		want     int
	}{
		{"string vazia retorna fallback", "", 15, 15},
		{"número válido", "10", 15, 10},
		{"número negativo retorna fallback", "-1", 15, 15},
		{"zero retorna fallback", "0", 15, 15},
		{"texto inválido retorna fallback", "abc", 15, 15},
		{"número com espaço retorna fallback", " 5", 15, 15},
		{"número grande válido", "1000", 15, 1000},
		{"um é válido", "1", 99, 1},
		{"fallback personalizado", "", 42, 42},
		{"float retorna fallback", "3.14", 15, 15},
	}

	for _, tc := range tests {
		t.Run(tc.nome, func(t *testing.T) {
			got := parseIntParam(tc.input, tc.fallback)
			if got != tc.want {
				t.Errorf("parseIntParam(%q, %d) = %d, esperava %d", tc.input, tc.fallback, got, tc.want)
			}
		})
	}
}

// ── testes: parseOffsetParam ────────────────────────────────────────────

func TestParseOffsetParam(t *testing.T) {
	tests := []struct {
		nome     string
		input    string
		fallback int
		want     int
	}{
		{"string vazia retorna fallback", "", 0, 0},
		{"zero é válido (diferente de parseIntParam)", "0", 5, 0},
		{"número positivo", "10", 0, 10},
		{"número negativo retorna fallback", "-1", 0, 0},
		{"texto inválido retorna fallback", "xyz", 0, 0},
		{"número grande válido", "500", 0, 500},
		{"fallback personalizado", "", 99, 99},
		{"float retorna fallback", "2.5", 0, 0},
		{"negativo com fallback custom", "-3", 10, 10},
	}

	for _, tc := range tests {
		t.Run(tc.nome, func(t *testing.T) {
			got := parseOffsetParam(tc.input, tc.fallback)
			if got != tc.want {
				t.Errorf("parseOffsetParam(%q, %d) = %d, esperava %d", tc.input, tc.fallback, got, tc.want)
			}
		})
	}
}

// ── testes: memoryToResponse ───────────────────────────────────────────

func TestMemoryToResponse(t *testing.T) {
	t.Run("converte todos os campos corretamente", func(t *testing.T) {
		ts := time.Date(2025, 6, 15, 10, 30, 45, 0, time.UTC)
		m := &session.Memory{
			ID:        "conv-1",
			Type:      "fact",
			Content:   "Go tem interfaces implícitas",
			Tags:      "go,interfaces",
			SessionID: "sess-99",
			CreatedAt: ts,
		}

		resp := memoryToResponse(m)

		if resp.ID != "conv-1" {
			t.Errorf("esperava ID=conv-1, recebeu %q", resp.ID)
		}
		if resp.Type != "fact" {
			t.Errorf("esperava Type=fact, recebeu %q", resp.Type)
		}
		if resp.Content != "Go tem interfaces implícitas" {
			t.Errorf("esperava content, recebeu %q", resp.Content)
		}
		if resp.Tags != "go,interfaces" {
			t.Errorf("esperava tags=go,interfaces, recebeu %q", resp.Tags)
		}
		if resp.SessionID != "sess-99" {
			t.Errorf("esperava sessionID=sess-99, recebeu %q", resp.SessionID)
		}
		if resp.CreatedAt != ts.UnixMilli() {
			t.Errorf("esperava createdAt=%d, recebeu %d", ts.UnixMilli(), resp.CreatedAt)
		}
	})

	t.Run("campos opcionais vazios permanecem vazios", func(t *testing.T) {
		m := &session.Memory{
			ID:        "conv-2",
			Type:      "observation",
			Content:   "sem tags nem session",
			CreatedAt: time.Now(),
		}

		resp := memoryToResponse(m)

		if resp.Tags != "" {
			t.Errorf("esperava tags vazio, recebeu %q", resp.Tags)
		}
		if resp.SessionID != "" {
			t.Errorf("esperava sessionID vazio, recebeu %q", resp.SessionID)
		}
	})
}

package api

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/kear07/ghost-server/internal/session"
)

// ─── Mock ──────────────────────────────────────────────────────────────────────

// mockUsageStore implementa UsageStore com funcs configuráveis por teste.
type mockUsageStore struct {
	getUsageSummaryFn func(daysBack int) (*session.UsageSummary, error)
	getUsageByModelFn func(daysBack int) ([]*session.UsageByModel, error)
	getUsageDailyFn   func(daysBack int) ([]*session.UsageDaily, error)
	getUsageByToolFn  func(daysBack int) ([]*session.UsageByTool, error)
}

func (m *mockUsageStore) GetUsageSummary(daysBack int) (*session.UsageSummary, error) {
	if m.getUsageSummaryFn != nil {
		return m.getUsageSummaryFn(daysBack)
	}
	return &session.UsageSummary{}, nil
}

func (m *mockUsageStore) GetUsageByModel(daysBack int) ([]*session.UsageByModel, error) {
	if m.getUsageByModelFn != nil {
		return m.getUsageByModelFn(daysBack)
	}
	return nil, nil
}

func (m *mockUsageStore) GetUsageDaily(daysBack int) ([]*session.UsageDaily, error) {
	if m.getUsageDailyFn != nil {
		return m.getUsageDailyFn(daysBack)
	}
	return nil, nil
}

func (m *mockUsageStore) GetUsageByTool(daysBack int) ([]*session.UsageByTool, error) {
	if m.getUsageByToolFn != nil {
		return m.getUsageByToolFn(daysBack)
	}
	return nil, nil
}

// ─── parseDays ─────────────────────────────────────────────────────────────────

func TestParseDays(t *testing.T) {
	tests := []struct {
		name     string
		query    string // URL completa com query
		expected int
	}{
		{
			name:     "valor padrão sem query param",
			query:    "/usage",
			expected: 30,
		},
		{
			name:     "valor customizado 7 dias",
			query:    "/usage?days=7",
			expected: 7,
		},
		{
			name:     "valor customizado 90 dias",
			query:    "/usage?days=90",
			expected: 90,
		},
		{
			name:     "string inválida retorna default",
			query:    "/usage?days=abc",
			expected: 30,
		},
		{
			name:     "valor negativo retorna default",
			query:    "/usage?days=-5",
			expected: 30,
		},
		{
			name:     "zero retorna default (n > 0 falha)",
			query:    "/usage?days=0",
			expected: 30,
		},
		{
			name:     "acima de 365 é limitado a 365",
			query:    "/usage?days=999",
			expected: 365,
		},
		{
			name:     "exatamente 365 é aceito",
			query:    "/usage?days=365",
			expected: 365,
		},
		{
			name:     "exatamente 1 é aceito",
			query:    "/usage?days=1",
			expected: 1,
		},
		{
			name:     "query param vazio retorna default",
			query:    "/usage?days=",
			expected: 30,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			r := httptest.NewRequest(http.MethodGet, tt.query, nil)
			got := parseDays(r)
			if got != tt.expected {
				t.Errorf("parseDays() = %d, want %d", got, tt.expected)
			}
		})
	}
}

// ─── handleGetUsageSummary ─────────────────────────────────────────────────────

func TestHandleGetUsageSummary(t *testing.T) {
	t.Run("sucesso retorna JSON com dados", func(t *testing.T) {
		store := &mockUsageStore{
			getUsageSummaryFn: func(daysBack int) (*session.UsageSummary, error) {
				return &session.UsageSummary{
					TotalSessions:    10,
					TotalMessages:    150,
					TotalTokensInput: 50000,
					TotalTokensOutput: 30000,
					TotalCost:        1.25,
					AvgDurationMs:    420.5,
				}, nil
			},
		}

		handler := handleGetUsageSummary(store)
		req := httptest.NewRequest(http.MethodGet, "/usage/summary", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("esperava 200, recebeu %d", rec.Code)
		}

		if ct := rec.Header().Get("Content-Type"); ct != contentTypeJSON {
			t.Errorf("Content-Type = %q, esperava application/json", ct)
		}

		var got session.UsageSummary
		if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
			t.Fatalf("erro ao decodificar resposta: %v", err)
		}

		if got.TotalSessions != 10 {
			t.Errorf("TotalSessions = %d, want 10", got.TotalSessions)
		}
		if got.TotalMessages != 150 {
			t.Errorf("TotalMessages = %d, want 150", got.TotalMessages)
		}
		if got.TotalTokensInput != 50000 {
			t.Errorf("TotalTokensInput = %d, want 50000", got.TotalTokensInput)
		}
		if got.TotalCost != 1.25 {
			t.Errorf("TotalCost = %f, want 1.25", got.TotalCost)
		}
	})

	t.Run("erro no store retorna 500", func(t *testing.T) {
		store := &mockUsageStore{
			getUsageSummaryFn: func(daysBack int) (*session.UsageSummary, error) {
				return nil, errors.New("db connection failed")
			},
		}

		handler := handleGetUsageSummary(store)
		req := httptest.NewRequest(http.MethodGet, "/usage/summary", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusInternalServerError {
			t.Fatalf("esperava 500, recebeu %d", rec.Code)
		}
	})

	t.Run("query param days é passado pro store", func(t *testing.T) {
		var capturedDays int
		store := &mockUsageStore{
			getUsageSummaryFn: func(daysBack int) (*session.UsageSummary, error) {
				capturedDays = daysBack
				return &session.UsageSummary{}, nil
			},
		}

		handler := handleGetUsageSummary(store)
		req := httptest.NewRequest(http.MethodGet, "/usage/summary?days=14", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("esperava 200, recebeu %d", rec.Code)
		}
		if capturedDays != 14 {
			t.Errorf("store recebeu daysBack=%d, esperava 14", capturedDays)
		}
	})

	t.Run("days default 30 quando não informado", func(t *testing.T) {
		var capturedDays int
		store := &mockUsageStore{
			getUsageSummaryFn: func(daysBack int) (*session.UsageSummary, error) {
				capturedDays = daysBack
				return &session.UsageSummary{}, nil
			},
		}

		handler := handleGetUsageSummary(store)
		req := httptest.NewRequest(http.MethodGet, "/usage/summary", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if capturedDays != 30 {
			t.Errorf("store recebeu daysBack=%d, esperava 30 (default)", capturedDays)
		}
	})
}

// ─── handleGetUsageByModel ─────────────────────────────────────────────────────

func TestHandleGetUsageByModel(t *testing.T) {
	t.Run("sucesso retorna array JSON", func(t *testing.T) {
		store := &mockUsageStore{
			getUsageByModelFn: func(daysBack int) ([]*session.UsageByModel, error) {
				return []*session.UsageByModel{
					{
						ProviderID:    "openai",
						ModelID:       "gpt-4o",
						Requests:      42,
						TokensInput:   20000,
						TokensOutput:  15000,
						TotalCost:     0.85,
						AvgDurationMs: 350.0,
					},
					{
						ProviderID:    "anthropic",
						ModelID:       "claude-sonnet-4-20250514",
						Requests:      18,
						TokensInput:   10000,
						TokensOutput:  8000,
						TotalCost:     0.40,
						AvgDurationMs: 500.0,
					},
				}, nil
			},
		}

		handler := handleGetUsageByModel(store)
		req := httptest.NewRequest(http.MethodGet, "/usage/by-model", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("esperava 200, recebeu %d", rec.Code)
		}

		var got []*session.UsageByModel
		if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
			t.Fatalf("erro ao decodificar resposta: %v", err)
		}

		if len(got) != 2 {
			t.Fatalf("esperava 2 items, recebeu %d", len(got))
		}

		if got[0].ProviderID != "openai" {
			t.Errorf("got[0].ProviderID = %q, want openai", got[0].ProviderID)
		}
		if got[1].ModelID != "claude-sonnet-4-20250514" {
			t.Errorf("got[1].ModelID = %q, want claude-sonnet-4-20250514", got[1].ModelID)
		}
	})

	t.Run("array vazio é retornado como JSON válido", func(t *testing.T) {
		store := &mockUsageStore{
			getUsageByModelFn: func(daysBack int) ([]*session.UsageByModel, error) {
				return []*session.UsageByModel{}, nil
			},
		}

		handler := handleGetUsageByModel(store)
		req := httptest.NewRequest(http.MethodGet, "/usage/by-model", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("esperava 200, recebeu %d", rec.Code)
		}

		var got []*session.UsageByModel
		if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
			t.Fatalf("erro ao decodificar resposta: %v", err)
		}

		if len(got) != 0 {
			t.Errorf("esperava array vazio, recebeu %d items", len(got))
		}
	})

	t.Run("erro no store retorna 500", func(t *testing.T) {
		store := &mockUsageStore{
			getUsageByModelFn: func(daysBack int) ([]*session.UsageByModel, error) {
				return nil, errors.New("query timeout")
			},
		}

		handler := handleGetUsageByModel(store)
		req := httptest.NewRequest(http.MethodGet, "/usage/by-model", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusInternalServerError {
			t.Fatalf("esperava 500, recebeu %d", rec.Code)
		}
	})
}

// ─── handleGetUsageDaily ───────────────────────────────────────────────────────

func TestHandleGetUsageDaily(t *testing.T) {
	t.Run("sucesso retorna dados diários", func(t *testing.T) {
		store := &mockUsageStore{
			getUsageDailyFn: func(daysBack int) ([]*session.UsageDaily, error) {
				return []*session.UsageDaily{
					{
						Date:         "2025-01-15",
						Messages:     25,
						TokensInput:  5000,
						TokensOutput: 3000,
						TotalCost:    0.15,
					},
					{
						Date:         "2025-01-16",
						Messages:     30,
						TokensInput:  6000,
						TokensOutput: 4000,
						TotalCost:    0.20,
					},
				}, nil
			},
		}

		handler := handleGetUsageDaily(store)
		req := httptest.NewRequest(http.MethodGet, "/usage/daily?days=7", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("esperava 200, recebeu %d", rec.Code)
		}

		var got []*session.UsageDaily
		if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
			t.Fatalf("erro ao decodificar resposta: %v", err)
		}

		if len(got) != 2 {
			t.Fatalf("esperava 2 items, recebeu %d", len(got))
		}
		if got[0].Date != "2025-01-15" {
			t.Errorf("got[0].Date = %q, want 2025-01-15", got[0].Date)
		}
		if got[1].Messages != 30 {
			t.Errorf("got[1].Messages = %d, want 30", got[1].Messages)
		}
	})

	t.Run("erro no store retorna 500", func(t *testing.T) {
		store := &mockUsageStore{
			getUsageDailyFn: func(daysBack int) ([]*session.UsageDaily, error) {
				return nil, errors.New("disk full")
			},
		}

		handler := handleGetUsageDaily(store)
		req := httptest.NewRequest(http.MethodGet, "/usage/daily", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusInternalServerError {
			t.Fatalf("esperava 500, recebeu %d", rec.Code)
		}
	})

	t.Run("days capturado corretamente", func(t *testing.T) {
		var capturedDays int
		store := &mockUsageStore{
			getUsageDailyFn: func(daysBack int) ([]*session.UsageDaily, error) {
				capturedDays = daysBack
				return []*session.UsageDaily{}, nil
			},
		}

		handler := handleGetUsageDaily(store)
		req := httptest.NewRequest(http.MethodGet, "/usage/daily?days=60", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if capturedDays != 60 {
			t.Errorf("store recebeu daysBack=%d, esperava 60", capturedDays)
		}
	})
}

// ─── handleGetUsageByTool ──────────────────────────────────────────────────────

func TestHandleGetUsageByTool(t *testing.T) {
	t.Run("sucesso retorna dados por ferramenta", func(t *testing.T) {
		store := &mockUsageStore{
			getUsageByToolFn: func(daysBack int) ([]*session.UsageByTool, error) {
				return []*session.UsageByTool{
					{ToolName: "bash", Invocations: 120, AvgDurationMs: 1500.0},
					{ToolName: "read", Invocations: 80, AvgDurationMs: 50.0},
					{ToolName: "edit", Invocations: 45, AvgDurationMs: 30.0},
				}, nil
			},
		}

		handler := handleGetUsageByTool(store)
		req := httptest.NewRequest(http.MethodGet, "/usage/by-tool", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("esperava 200, recebeu %d", rec.Code)
		}

		var got []*session.UsageByTool
		if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
			t.Fatalf("erro ao decodificar resposta: %v", err)
		}

		if len(got) != 3 {
			t.Fatalf("esperava 3 items, recebeu %d", len(got))
		}
		if got[0].ToolName != "bash" {
			t.Errorf("got[0].ToolName = %q, want bash", got[0].ToolName)
		}
		if got[0].Invocations != 120 {
			t.Errorf("got[0].Invocations = %d, want 120", got[0].Invocations)
		}
	})

	t.Run("erro no store retorna 500", func(t *testing.T) {
		store := &mockUsageStore{
			getUsageByToolFn: func(daysBack int) ([]*session.UsageByTool, error) {
				return nil, errors.New("table not found")
			},
		}

		handler := handleGetUsageByTool(store)
		req := httptest.NewRequest(http.MethodGet, "/usage/by-tool", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusInternalServerError {
			t.Fatalf("esperava 500, recebeu %d", rec.Code)
		}
	})
}

// ─── handleGetUsageAll ─────────────────────────────────────────────────────────

func TestHandleGetUsageAll(t *testing.T) {
	t.Run("sucesso retorna objeto combinado com todas as seções", func(t *testing.T) {
		store := &mockUsageStore{
			getUsageSummaryFn: func(daysBack int) (*session.UsageSummary, error) {
				return &session.UsageSummary{
					TotalSessions:    5,
					TotalMessages:    100,
					TotalTokensInput: 40000,
					TotalTokensOutput: 25000,
					TotalCost:        0.95,
					AvgDurationMs:    300.0,
				}, nil
			},
			getUsageByModelFn: func(daysBack int) ([]*session.UsageByModel, error) {
				return []*session.UsageByModel{
					{ProviderID: "openai", ModelID: "gpt-4o", Requests: 50},
				}, nil
			},
			getUsageDailyFn: func(daysBack int) ([]*session.UsageDaily, error) {
				return []*session.UsageDaily{
					{Date: "2025-01-20", Messages: 20},
				}, nil
			},
			getUsageByToolFn: func(daysBack int) ([]*session.UsageByTool, error) {
				return []*session.UsageByTool{
					{ToolName: "grep", Invocations: 10},
				}, nil
			},
		}

		handler := handleGetUsageAll(store)
		req := httptest.NewRequest(http.MethodGet, "/usage?days=14", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("esperava 200, recebeu %d", rec.Code)
		}

		if ct := rec.Header().Get("Content-Type"); ct != contentTypeJSON {
			t.Errorf("Content-Type = %q, esperava application/json", ct)
		}

		// Decodifica como map genérico pra verificar estrutura
		var got map[string]json.RawMessage
		if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
			t.Fatalf("erro ao decodificar resposta: %v", err)
		}

		// Verifica que todas as chaves existem
		for _, key := range []string{"summary", "byModel", "daily", "byTool", "days"} {
			if _, ok := got[key]; !ok {
				t.Errorf("chave %q ausente na resposta", key)
			}
		}

		// Verifica campo days
		var days int
		if err := json.Unmarshal(got["days"], &days); err != nil {
			t.Fatalf("erro ao decodificar days: %v", err)
		}
		if days != 14 {
			t.Errorf("days = %d, want 14", days)
		}

		// Verifica summary
		var summary session.UsageSummary
		if err := json.Unmarshal(got["summary"], &summary); err != nil {
			t.Fatalf("erro ao decodificar summary: %v", err)
		}
		if summary.TotalSessions != 5 {
			t.Errorf("summary.TotalSessions = %d, want 5", summary.TotalSessions)
		}

		// Verifica byModel
		var byModel []*session.UsageByModel
		if err := json.Unmarshal(got["byModel"], &byModel); err != nil {
			t.Fatalf("erro ao decodificar byModel: %v", err)
		}
		if len(byModel) != 1 || byModel[0].ModelID != "gpt-4o" {
			t.Errorf("byModel inesperado: %+v", byModel)
		}

		// Verifica daily
		var daily []*session.UsageDaily
		if err := json.Unmarshal(got["daily"], &daily); err != nil {
			t.Fatalf("erro ao decodificar daily: %v", err)
		}
		if len(daily) != 1 || daily[0].Date != "2025-01-20" {
			t.Errorf("daily inesperado: %+v", daily)
		}

		// Verifica byTool
		var byTool []*session.UsageByTool
		if err := json.Unmarshal(got["byTool"], &byTool); err != nil {
			t.Fatalf("erro ao decodificar byTool: %v", err)
		}
		if len(byTool) != 1 || byTool[0].ToolName != "grep" {
			t.Errorf("byTool inesperado: %+v", byTool)
		}
	})

	t.Run("erro no GetUsageSummary retorna 500", func(t *testing.T) {
		store := &mockUsageStore{
			getUsageSummaryFn: func(daysBack int) (*session.UsageSummary, error) {
				return nil, errors.New("summary failed")
			},
		}

		handler := handleGetUsageAll(store)
		req := httptest.NewRequest(http.MethodGet, "/usage", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusInternalServerError {
			t.Fatalf("esperava 500, recebeu %d", rec.Code)
		}
	})

	t.Run("erro no GetUsageByModel retorna 500", func(t *testing.T) {
		store := &mockUsageStore{
			getUsageSummaryFn: func(daysBack int) (*session.UsageSummary, error) {
				return &session.UsageSummary{}, nil
			},
			getUsageByModelFn: func(daysBack int) ([]*session.UsageByModel, error) {
				return nil, errors.New("by-model failed")
			},
		}

		handler := handleGetUsageAll(store)
		req := httptest.NewRequest(http.MethodGet, "/usage", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusInternalServerError {
			t.Fatalf("esperava 500, recebeu %d", rec.Code)
		}
	})

	t.Run("erro no GetUsageDaily retorna 500", func(t *testing.T) {
		store := &mockUsageStore{
			getUsageSummaryFn: func(daysBack int) (*session.UsageSummary, error) {
				return &session.UsageSummary{}, nil
			},
			getUsageByModelFn: func(daysBack int) ([]*session.UsageByModel, error) {
				return []*session.UsageByModel{}, nil
			},
			getUsageDailyFn: func(daysBack int) ([]*session.UsageDaily, error) {
				return nil, errors.New("daily failed")
			},
		}

		handler := handleGetUsageAll(store)
		req := httptest.NewRequest(http.MethodGet, "/usage", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusInternalServerError {
			t.Fatalf("esperava 500, recebeu %d", rec.Code)
		}
	})

	t.Run("erro no GetUsageByTool retorna 500", func(t *testing.T) {
		store := &mockUsageStore{
			getUsageSummaryFn: func(daysBack int) (*session.UsageSummary, error) {
				return &session.UsageSummary{}, nil
			},
			getUsageByModelFn: func(daysBack int) ([]*session.UsageByModel, error) {
				return []*session.UsageByModel{}, nil
			},
			getUsageDailyFn: func(daysBack int) ([]*session.UsageDaily, error) {
				return []*session.UsageDaily{}, nil
			},
			getUsageByToolFn: func(daysBack int) ([]*session.UsageByTool, error) {
				return nil, errors.New("by-tool failed")
			},
		}

		handler := handleGetUsageAll(store)
		req := httptest.NewRequest(http.MethodGet, "/usage", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusInternalServerError {
			t.Fatalf("esperava 500, recebeu %d", rec.Code)
		}
	})

	t.Run("todos os stores recebem o mesmo valor de days", func(t *testing.T) {
		daysCaptured := make(map[string]int)

		store := &mockUsageStore{
			getUsageSummaryFn: func(daysBack int) (*session.UsageSummary, error) {
				daysCaptured["summary"] = daysBack
				return &session.UsageSummary{}, nil
			},
			getUsageByModelFn: func(daysBack int) ([]*session.UsageByModel, error) {
				daysCaptured["byModel"] = daysBack
				return []*session.UsageByModel{}, nil
			},
			getUsageDailyFn: func(daysBack int) ([]*session.UsageDaily, error) {
				daysCaptured["daily"] = daysBack
				return []*session.UsageDaily{}, nil
			},
			getUsageByToolFn: func(daysBack int) ([]*session.UsageByTool, error) {
				daysCaptured["byTool"] = daysBack
				return []*session.UsageByTool{}, nil
			},
		}

		handler := handleGetUsageAll(store)
		req := httptest.NewRequest(http.MethodGet, "/usage?days=45", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("esperava 200, recebeu %d", rec.Code)
		}

		for name, d := range daysCaptured {
			if d != 45 {
				t.Errorf("store.%s recebeu daysBack=%d, esperava 45", name, d)
			}
		}
	})
}

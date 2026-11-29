package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/kear07/ghost-server/internal/auth"
	"github.com/kear07/ghost-server/internal/provider"
)

// multiProviderRegistry returns models for multiple providers.
type multiProviderRegistry struct {
	models map[string][]provider.Model
}

func (r *multiProviderRegistry) AllModels() map[string][]provider.Model {
	return r.models
}

// callProviderStatus invokes the handler and returns the decoded status list.
func callProviderStatus(t *testing.T, registry *multiProviderRegistry, authMgr *auth.Manager) []providerStatus {
	t.Helper()
	handler := handleListProviderStatus(registry, authMgr)
	req := httptest.NewRequest(http.MethodGet, "/provider", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status = %d, want 200", rec.Code)
	}

	var statuses []providerStatus
	if err := json.NewDecoder(rec.Body).Decode(&statuses); err != nil {
		t.Fatalf("decode: %v", err)
	}
	return statuses
}

// statusMapFromList builds a map[providerID]→status string.
func statusMapFromList(statuses []providerStatus) map[string]string {
	m := make(map[string]string, len(statuses))
	for _, s := range statuses {
		m[s.ID] = s.Status
	}
	return m
}

func TestHandleListProviderStatus(t *testing.T) {
	registry := &multiProviderRegistry{
		models: map[string][]provider.Model{
			"anthropic": {{ID: "claude-sonnet-4-5", Name: "Claude Sonnet 4.5", Status: "active"}},
			"openai":    {{ID: "gpt-4o", Name: "GPT-4o", Status: "active"}},
		},
	}

	t.Run("all disconnected when no auth", func(t *testing.T) {
		authMgr := auth.NewManager(t.TempDir())
		statuses := callProviderStatus(t, registry, authMgr)

		if len(statuses) != 2 {
			t.Fatalf("expected 2 providers, got %d", len(statuses))
		}

		for _, s := range statuses {
			if s.Status != "disconnected" {
				t.Errorf("provider %q: expected status=disconnected, got %q", s.ID, s.Status)
			}
		}

		nameMap := make(map[string]string, len(statuses))
		for _, s := range statuses {
			nameMap[s.ID] = s.Name
		}
		if nameMap["anthropic"] != "Anthropic" {
			t.Errorf("expected name 'Anthropic', got %q", nameMap["anthropic"])
		}
		if nameMap["openai"] != "OpenAI" {
			t.Errorf("expected name 'OpenAI', got %q", nameMap["openai"])
		}
	})

	t.Run("anthropic connected when key exists", func(t *testing.T) {
		authMgr := auth.NewManager(t.TempDir())
		_ = authMgr.SaveAnthropicKey("sk-ant-test", "")

		sm := statusMapFromList(callProviderStatus(t, registry, authMgr))

		if sm["anthropic"] != statusConnected {
			t.Errorf("anthropic: expected connected, got %q", sm["anthropic"])
		}
		if sm["openai"] != "disconnected" {
			t.Errorf("openai: expected disconnected, got %q", sm["openai"])
		}
	})

	t.Run("openai connected when key exists", func(t *testing.T) {
		authMgr := auth.NewManager(t.TempDir())
		_ = authMgr.SaveOpenAIKey("sk-openai-test")

		sm := statusMapFromList(callProviderStatus(t, registry, authMgr))

		if sm["openai"] != statusConnected {
			t.Errorf("openai: expected connected, got %q", sm["openai"])
		}
	})
}

package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/kear07/ghost-server/internal/auth"
	"github.com/kear07/ghost-server/internal/config"
	"github.com/kear07/ghost-server/internal/mcp"
)

// newTestRouterWithConfig creates a router that includes ConfigManager endpoints.
func newTestRouterWithConfig(t *testing.T) (http.Handler, *ConfigManager) {
	t.Helper()
	store := newMockStore()
	hub := NewSSEHub()
	questions := NewQuestionManager()
	authMgr := auth.NewManager(t.TempDir())
mcpMgr := mcp.NewManager(map[string]config.MCPConfig{}, t.TempDir())
	t.Cleanup(mcpMgr.CloseAll)

	dir := t.TempDir()
	cfg := &config.Config{
		Provider: "github-copilot",
		Model:    testModelGPT4o,
	}
	cm := NewConfigManager(dir, cfg)

	deps := &Dependencies{
		Store:         store,
		Hub:           hub,
		Engine:        &stubEngine{},
		Registry:      &mockRegistry{},
		Config:        cfg,
		ConfigManager: cm,
		Questions:     questions,
		Auth:          authMgr,
		MCP:           mcpMgr,
	}

	return NewRouter(deps), cm
}

// ---------------------------------------------------------------------------
// ConfigManager unit tests
// ---------------------------------------------------------------------------

func TestConfigManager_Get(t *testing.T) {
	dir := t.TempDir()
	cfg := &config.Config{Provider: testProviderOpenAI, Model: testModelGPT4o}
	cm := NewConfigManager(dir, cfg)

	got := cm.Get()
	if got.Provider != testProviderOpenAI {
		t.Errorf("Provider = %q, want %q", got.Provider, testProviderOpenAI)
	}
	if got.Model != testModelGPT4o {
		t.Errorf("Model = %q, want %q", got.Model, testModelGPT4o)
	}
}

func TestConfigManager_Replace(t *testing.T) {
	dir := t.TempDir()
	cfg := &config.Config{Provider: testProviderOpenAI, Model: testModelGPT4o}
	cm := NewConfigManager(dir, cfg)

	newCfg := &config.Config{Provider: providerAnthropic, Model: "claude-sonnet-4"}
	if err := cm.Replace(newCfg); err != nil {
		t.Fatalf("Replace: %v", err)
	}

	got := cm.Get()
	if got.Provider != providerAnthropic {
		t.Errorf("Provider = %q, want %q", got.Provider, providerAnthropic)
	}
	if got.Model != "claude-sonnet-4" {
		t.Errorf("Model = %q, want %q", got.Model, "claude-sonnet-4")
	}
}

func TestConfigManager_Merge(t *testing.T) {
	dir := t.TempDir()
	cfg := &config.Config{Provider: testProviderOpenAI, Model: testModelGPT4o}
	cm := NewConfigManager(dir, cfg)

	patch := json.RawMessage(`{"model": "gpt-4.1"}`)
	merged, err := cm.Merge(patch)
	if err != nil {
		t.Fatalf("Merge: %v", err)
	}

	if merged.Provider != testProviderOpenAI {
		t.Errorf("Provider = %q, want %q (should be preserved)", merged.Provider, testProviderOpenAI)
	}
	if merged.Model != testModelGPT41 {
		t.Errorf("Model = %q, want %q", merged.Model, testModelGPT41)
	}

	// Also verify Get returns the merged config
	got := cm.Get()
	if got.Model != testModelGPT41 {
		t.Errorf("Get().Model = %q, want %q", got.Model, testModelGPT41)
	}
}

func TestConfigManager_OnChange(t *testing.T) {
	dir := t.TempDir()
	cfg := &config.Config{Provider: testProviderOpenAI, Model: testModelGPT4o}
	cm := NewConfigManager(dir, cfg)

	var callCount int
	var lastProvider string
	cm.OnChange(func(c *config.Config) {
		callCount++
		lastProvider = c.Provider
	})

	// Replace should trigger callback
	newCfg := &config.Config{Provider: providerAnthropic, Model: "claude-sonnet-4"}
	if err := cm.Replace(newCfg); err != nil {
		t.Fatalf("Replace: %v", err)
	}

	if callCount != 1 {
		t.Errorf("callCount = %d, want 1", callCount)
	}
	if lastProvider != providerAnthropic {
		t.Errorf("lastProvider = %q, want %q", lastProvider, providerAnthropic)
	}

	// Merge should also trigger callback
	patch := json.RawMessage(`{"provider": "openai"}`)
	if _, err := cm.Merge(patch); err != nil {
		t.Fatalf("Merge: %v", err)
	}

	if callCount != 2 {
		t.Errorf("callCount = %d, want 2", callCount)
	}
	if lastProvider != testProviderOpenAI {
		t.Errorf("lastProvider = %q, want %q", lastProvider, testProviderOpenAI)
	}
}

func TestConfigManager_MultipleCallbacks(t *testing.T) {
	dir := t.TempDir()
	cfg := &config.Config{Provider: testProviderOpenAI, Model: testModelGPT4o}
	cm := NewConfigManager(dir, cfg)

	var cb1, cb2 int
	cm.OnChange(func(c *config.Config) { cb1++ })
	cm.OnChange(func(c *config.Config) { cb2++ })

	_ = cm.Replace(&config.Config{Provider: "test"})

	if cb1 != 1 || cb2 != 1 {
		t.Errorf("cb1=%d cb2=%d, want both 1", cb1, cb2)
	}
}

func TestConfigManager_CallbackPanicRecovery(t *testing.T) {
	dir := t.TempDir()
	cfg := &config.Config{Provider: testProviderOpenAI}
	cm := NewConfigManager(dir, cfg)

	var secondCalled bool
	cm.OnChange(func(c *config.Config) { panic("boom") })
	cm.OnChange(func(c *config.Config) { secondCalled = true })

	// Should not panic — internal recovery
	_ = cm.Replace(&config.Config{Provider: "test"})

	if !secondCalled {
		t.Error("second callback should have been called even after first panicked")
	}
}

// ---------------------------------------------------------------------------
// mergeMap tests
// ---------------------------------------------------------------------------

func TestMergeMap_Basic(t *testing.T) {
	dst := map[string]any{"a": "1", "b": "2"}
	src := map[string]any{"b": "3", "c": "4"}
	mergeMap(dst, src)

	if dst["a"] != "1" {
		t.Errorf("a = %v, want 1", dst["a"])
	}
	if dst["b"] != "3" {
		t.Errorf("b = %v, want 3", dst["b"])
	}
	if dst["c"] != "4" {
		t.Errorf("c = %v, want 4", dst["c"])
	}
}

func TestMergeMap_NilDeletesKey(t *testing.T) {
	dst := map[string]any{"a": "1", "b": "2"}
	src := map[string]any{"b": nil}
	mergeMap(dst, src)

	if _, ok := dst["b"]; ok {
		t.Error("key 'b' should have been deleted")
	}
	if dst["a"] != "1" {
		t.Errorf("a = %v, want 1", dst["a"])
	}
}

func TestMergeMap_NestedMerge(t *testing.T) {
	dst := map[string]any{
		"agent": map[string]any{
			"compaction": map[string]any{
				"prompt": "old prompt",
			},
		},
	}
	src := map[string]any{
		"agent": map[string]any{
			"compaction": map[string]any{
				"prompt": "new prompt",
			},
		},
	}
	mergeMap(dst, src)

	agent := dst["agent"].(map[string]any)
	compaction := agent["compaction"].(map[string]any)
	if compaction["prompt"] != "new prompt" {
		t.Errorf("prompt = %v, want 'new prompt'", compaction["prompt"])
	}
}

// ---------------------------------------------------------------------------
// HTTP handler tests
// ---------------------------------------------------------------------------

func TestHTTP_GetConfig(t *testing.T) {
	handler, _ := newTestRouterWithConfig(t)

	rr := doJSON(t, handler, "GET", "/config", nil)
	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d. Body: %s", rr.Code, http.StatusOK, rr.Body.String())
	}

	var cfg config.Config
	if err := json.Unmarshal(rr.Body.Bytes(), &cfg); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if cfg.Provider != "github-copilot" {
		t.Errorf("Provider = %q, want %q", cfg.Provider, "github-copilot")
	}
	if cfg.Model != testModelGPT4o {
		t.Errorf("Model = %q, want %q", cfg.Model, testModelGPT4o)
	}
}

func TestHTTP_PutConfig(t *testing.T) {
	handler, cm := newTestRouterWithConfig(t)

	newCfg := config.Config{Provider: providerAnthropic, Model: "claude-sonnet-4"}
	rr := doJSON(t, handler, "PUT", "/config", newCfg)
	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d. Body: %s", rr.Code, http.StatusOK, rr.Body.String())
	}

	var resp config.Config
	if err := json.Unmarshal(rr.Body.Bytes(), &resp); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if resp.Provider != providerAnthropic {
		t.Errorf("Provider = %q, want %q", resp.Provider, providerAnthropic)
	}

	// Verify ConfigManager has the new config
	got := cm.Get()
	if got.Provider != providerAnthropic {
		t.Errorf("cm.Get().Provider = %q, want %q", got.Provider, providerAnthropic)
	}
}

func TestHTTP_PatchConfig(t *testing.T) {
	handler, cm := newTestRouterWithConfig(t)

	// Patch only the model
	rr := doJSON(t, handler, "PATCH", "/config", map[string]string{"model": testModelGPT41})
	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d. Body: %s", rr.Code, http.StatusOK, rr.Body.String())
	}

	var resp config.Config
	if err := json.Unmarshal(rr.Body.Bytes(), &resp); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	// Provider should be preserved
	if resp.Provider != "github-copilot" {
		t.Errorf("Provider = %q, want %q (should be preserved)", resp.Provider, "github-copilot")
	}
	if resp.Model != testModelGPT41 {
		t.Errorf("Model = %q, want %q", resp.Model, testModelGPT41)
	}

	// ConfigManager should reflect the change
	got := cm.Get()
	if got.Model != testModelGPT41 {
		t.Errorf("cm.Get().Model = %q, want %q", got.Model, testModelGPT41)
	}
}

func TestHTTP_PutConfigInvalidJSON(t *testing.T) {
	handler, _ := newTestRouterWithConfig(t)

	req := httptest.NewRequest("PUT", "/config", nil)
	req.Header.Set("Content-Type", contentTypeJSON)
	req.Host = testHostAddr
	rr := httptest.NewRecorder()
	handler.ServeHTTP(rr, req)

	if rr.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want %d", rr.Code, http.StatusBadRequest)
	}
}

func TestHTTP_PatchConfigInvalidJSON(t *testing.T) {
	handler, _ := newTestRouterWithConfig(t)

	req := httptest.NewRequest("PATCH", "/config", jsonReader("this is not json"))
	req.Header.Set("Content-Type", contentTypeJSON)
	req.Host = testHostAddr
	rr := httptest.NewRecorder()
	handler.ServeHTTP(rr, req)

	if rr.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want %d", rr.Code, http.StatusBadRequest)
	}
}

func TestHTTP_PatchConfigTriggersOnChange(t *testing.T) {
	handler, cm := newTestRouterWithConfig(t)

	var called bool
	cm.OnChange(func(c *config.Config) { called = true })

	rr := doJSON(t, handler, "PATCH", "/config", map[string]string{"model": "o3"})
	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
	}

	if !called {
		t.Error("OnChange callback should have been called")
	}
}

func TestHTTP_PutConfigTriggersOnChange(t *testing.T) {
	handler, cm := newTestRouterWithConfig(t)

	var called bool
	cm.OnChange(func(c *config.Config) { called = true })

	rr := doJSON(t, handler, "PUT", "/config", config.Config{Provider: "test"})
	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d", rr.Code, http.StatusOK)
	}

	if !called {
		t.Error("OnChange callback should have been called")
	}
}

// ---------------------------------------------------------------------------
// Config handler direct tests — telemetry parameter
// ---------------------------------------------------------------------------

func TestHandlePutConfig_NilTelemetry(t *testing.T) {
	dir := t.TempDir()
	cfg := &config.Config{Provider: testProviderOpenAI, Model: testModelGPT4o}
	cm := NewConfigManager(dir, cfg)

	handler := handlePutConfig(cm, nil) // nil telemetry

	body, _ := json.Marshal(config.Config{Provider: providerAnthropic, Model: "claude-sonnet-4"})
	req := httptest.NewRequest("PUT", "/config", strings.NewReader(string(body)))
	req.Header.Set("Content-Type", contentTypeJSON)
	rr := httptest.NewRecorder()
	handler.ServeHTTP(rr, req)

	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d. Body: %s", rr.Code, http.StatusOK, rr.Body.String())
	}

	got := cm.Get()
	if got.Provider != providerAnthropic {
		t.Errorf("Provider = %q, want %q", got.Provider, providerAnthropic)
	}
}

func TestHandlePatchConfig_NilTelemetry(t *testing.T) {
	dir := t.TempDir()
	cfg := &config.Config{Provider: testProviderOpenAI, Model: testModelGPT4o}
	cm := NewConfigManager(dir, cfg)

	handler := handlePatchConfig(cm, nil) // nil telemetry

	body, _ := json.Marshal(map[string]string{"model": testModelGPT41})
	req := httptest.NewRequest("PATCH", "/config", strings.NewReader(string(body)))
	req.Header.Set("Content-Type", contentTypeJSON)
	rr := httptest.NewRecorder()
	handler.ServeHTTP(rr, req)

	if rr.Code != http.StatusOK {
		t.Fatalf("status = %d, want %d. Body: %s", rr.Code, http.StatusOK, rr.Body.String())
	}

	got := cm.Get()
	if got.Provider != testProviderOpenAI {
		t.Errorf("Provider = %q, want %q (should be preserved)", got.Provider, testProviderOpenAI)
	}
	if got.Model != testModelGPT41 {
		t.Errorf("Model = %q, want %q", got.Model, testModelGPT41)
	}
}


// jsonReader is a small helper for raw string body tests.
func jsonReader(s string) *strings.Reader {
	return strings.NewReader(s)
}

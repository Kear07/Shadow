package provider

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

const (
	copilotProviderID   = "github-copilot"
	copilotProviderName = "GitHub Copilot"
)

// copilotAPIBase é o endpoint da API do Copilot. É uma variável (não constante)
// para que os testes possam redirecionar requests para httptest servers.
var copilotAPIBase = "https://api.githubcopilot.com"

// thinkingVariants are the supported reasoning effort levels for models with extended thinking.
var thinkingVariants = map[string]any{"low": true, "medium": true, "high": true}

// modelsCacheTTL is how long we cache the /models API response.
const modelsCacheTTL = 30 * time.Minute

// GitHubCopilotProvider implements Provider using the GitHub Copilot LLM API.
// Uses the OAuth token directly as a Bearer token — no session token exchange.
type GitHubCopilotProvider struct {
	mu          sync.Mutex
	githubToken string        // gho_* OAuth token
	reqSem      chan struct{} // limits concurrent API requests
	dataDir     string        // data directory (data directory for auth.json)

	// Dynamic model cache.
	cachedModels   []Model
	cacheExpiry    time.Time
	modelEndpoints map[string][]string // model ID → supported_endpoints from /models API

	// flagReader gates extended-context overrides (1M/128K) for Claude 4.6.
	// nil-safe: treated as "enabled" when nil (dev/test).
	flagReader ExtendedContextFlagReader
}

// NewGitHubCopilotProvider creates a GitHub Copilot provider.
// Returns nil if no GitHub token is available (conditional registration).
// Token sources: GITHUB_TOKEN env var, or auth.json github-copilot entry.
func NewGitHubCopilotProvider(dataDir string) *GitHubCopilotProvider {
	p := &GitHubCopilotProvider{
		reqSem:  make(chan struct{}, 20),
		dataDir: dataDir,
	}

	tok, err := p.readGitHubToken()
	if err != nil || tok == "" {
		slog.Debug("github-copilot provider not available (no token)")
		return nil
	}

	p.githubToken = tok
	slog.Info("github-copilot provider initialized", "endpoint", copilotAPIBase)
	go p.Models()
	return p
}

// SetFlagReader configures the feature flag reader for extended context gating.
// Called after construction because the flags manager is created later in the
// boot sequence. nil is safe (treated as "enabled").
func (p *GitHubCopilotProvider) SetFlagReader(fr ExtendedContextFlagReader) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.flagReader = fr
}

func (p *GitHubCopilotProvider) ID() string   { return copilotProviderID }
func (p *GitHubCopilotProvider) Name() string { return copilotProviderName }

// Token returns the current GitHub OAuth token (thread-safe).
func (p *GitHubCopilotProvider) Token() string {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.githubToken
}

// Models returns the available models, fetched from the Copilot /models API.
// Results are cached for modelsCacheTTL. Returns empty slice if not authenticated
// or if the API call fails.
func (p *GitHubCopilotProvider) Models() []Model {
	p.mu.Lock()
	defer p.mu.Unlock()

	// Return cache if still valid.
	if len(p.cachedModels) > 0 && time.Now().Before(p.cacheExpiry) {
		return p.cachedModels
	}

	if p.githubToken == "" {
		return nil
	}

	models, endpoints, err := p.fetchModels()
	if err != nil {
		slog.Warn("copilot: failed to fetch models, using stale cache", "err", err)
		// Return stale cache if available.
		if len(p.cachedModels) > 0 {
			return p.cachedModels
		}
		return nil
	}

	p.cachedModels = models
	p.modelEndpoints = endpoints
	p.cacheExpiry = time.Now().Add(modelsCacheTTL)
	slog.Info("copilot: models refreshed", "count", len(models))
	return models
}

// RefreshModels forces a re-fetch of models from the API.
func (p *GitHubCopilotProvider) RefreshModels() {
	p.mu.Lock()
	p.cacheExpiry = time.Time{} // invalidate cache
	p.mu.Unlock()
	p.Models() // trigger fetch
}

// copilotAPIModel is the JSON shape returned by the /models endpoint.
type copilotAPIModel struct {
	ID                  string   `json:"id"`
	Name                string   `json:"name"`
	Vendor              string   `json:"vendor"`
	Preview             bool     `json:"preview"`
	ModelPickerEnabled  bool     `json:"model_picker_enabled"`
	ModelPickerCategory string   `json:"model_picker_category"`
	SupportedEndpoints  []string `json:"supported_endpoints"`
	Policy              struct {
		State string `json:"state"`
	} `json:"policy"`
	Capabilities struct {
		Type   string `json:"type"`
		Limits struct {
			MaxContextWindowTokens int `json:"max_context_window_tokens"`
			MaxOutputTokens        int `json:"max_output_tokens"`
			MaxPromptTokens        int `json:"max_prompt_tokens"`
		} `json:"limits"`
		Supports struct {
			ToolCalls        bool `json:"tool_calls"`
			AdaptiveThinking bool `json:"adaptive_thinking"`
			Streaming        bool `json:"streaming"`
		} `json:"supports"`
	} `json:"capabilities"`
}

// fetchModels calls the Copilot /models API and converts to our Model type.
// Filters: only chat-capable, tool-supporting, picker-enabled models with
// policy state "enabled". Also returns the supported_endpoints for each model
// (used by the routing logic in Complete()).
func (p *GitHubCopilotProvider) fetchModels() ([]Model, map[string][]string, error) {
	return p.fetchModelsFrom(copilotAPIBase + "/models")
}

// fetchModelsFrom calls a /models-compatible endpoint and converts to our Model type.
// Extracted from fetchModels so tests can point to a mock HTTP server.
func (p *GitHubCopilotProvider) fetchModelsFrom(modelsURL string) ([]Model, map[string][]string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()

	req, err := http.NewRequestWithContext(ctx, "GET", modelsURL, nil)
	if err != nil {
		return nil, nil, err
	}
	req.Header.Set("Authorization", "Bearer "+p.githubToken)
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Copilot-Integration-Id", "vscode-chat")
	req.Header.Set("Editor-Version", "vscode/1.100.0")

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, nil, fmt.Errorf("HTTP request: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(resp.Body)
		return nil, nil, fmt.Errorf("API returned %d: %s", resp.StatusCode, string(body))
	}

	var result struct {
		Data []copilotAPIModel `json:"data"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return nil, nil, fmt.Errorf("decode response: %w", err)
	}

	// Deduplicate by ID (API returns some duplicates like gpt-4).
	seen := make(map[string]bool)
	endpoints := make(map[string][]string)
	var models []Model

	for _, m := range result.Data {
		// Skip if already seen.
		if seen[m.ID] {
			continue
		}

		// Filter: must support tool calls.
		if !m.Capabilities.Supports.ToolCalls {
			continue
		}

		// Filter: must be picker-enabled and policy-enabled.
		if !m.ModelPickerEnabled {
			continue
		}
		if m.Policy.State != "enabled" {
			continue
		}

		seen[m.ID] = true

		// Store supported endpoints for routing.
		if len(m.SupportedEndpoints) > 0 {
			endpoints[m.ID] = m.SupportedEndpoints
		}

		model := Model{
			ID:       m.ID,
			Name:     m.Name,
			Provider: copilotProviderID,
			Status:   "active",
		}

		// Set limits.
		limits := m.Capabilities.Limits
		if limits.MaxContextWindowTokens > 0 || limits.MaxOutputTokens > 0 || limits.MaxPromptTokens > 0 {
			model.Limit = &ModelLimit{
				Context: limits.MaxContextWindowTokens,
				Output:  limits.MaxOutputTokens,
				Prompt:  limits.MaxPromptTokens,
			}
		}

		// Override context window for extended-context models.
		// The /models API reports 200K for opus-4.6 but testing confirms the
		// real limit is 1M tokens (error message: "X tokens > 1000000 maximum").
		// Also override max_output_tokens since Copilot accepts 128K without
		// any beta flag for these models.
		// Gated by feature flag for safe rollback.
		if isExtendedContextEnabled(m.ID, p.flagReader) && model.Limit != nil {
			applyExtendedContextOverrides(model.Limit)
		}

		// Models with adaptive thinking get thinking variants.
		if m.Capabilities.Supports.AdaptiveThinking {
			model.Variants = thinkingVariants
		}

		models = append(models, model)
	}

	if len(models) == 0 {
		return nil, nil, fmt.Errorf("no suitable models returned from API")
	}

	return models, endpoints, nil
}

// Complete routes the request to the appropriate sub-provider based on the
// model's supported_endpoints from the /models API:
//   - Claude models with /v1/messages  → completeMessages (anthropic-sdk-go)
//   - Models with only /responses      → completeResponses (GPT-5.x, Codex)
//   - Everything else                  → completeChatCompletions (/chat/completions)
func (p *GitHubCopilotProvider) Complete(ctx context.Context, req CompletionRequest) (*CompletionStream, error) {
	p.mu.Lock()
	token := p.githubToken
	p.mu.Unlock()

	if token == "" {
		return nil, &ProviderError{
			Provider: copilotProviderID,
			Category: ErrCategoryNotConfigured,
			Message:  "not authenticated — connect via settings first",
		}
	}

	// Ensure models (and their endpoints) are loaded before routing.
	// Models() is cached so this is a no-op most of the time.
	p.Models()

	model := req.Model
	if model == "" {
		p.mu.Lock()
		if len(p.cachedModels) > 0 {
			model = p.cachedModels[0].ID
		} else {
			model = "gpt-4o" // safe fallback
		}
		p.mu.Unlock()
	}

	p.mu.Lock()
	endpoints := p.modelEndpoints
	p.mu.Unlock()

	route := p.resolveRoute(model, endpoints[model])
	slog.Debug("copilot: routing request", "model", model, "route", route,
		"endpoints", endpoints[model])

	switch route {
	case "messages":
		return p.completeMessages(ctx, req, token, model)
	case "responses":
		return p.completeResponses(ctx, req, token, model)
	default: // "chat"
		return p.completeChatCompletions(ctx, req, token, model)
	}
}

// resolveRoute determines which API endpoint to use for a given model based on
// its supported_endpoints from the /models API. Returns one of:
//   - "messages"  — Anthropic /v1/messages (Claude models only)
//   - "responses" — OpenAI /responses (GPT-5.x, Codex)
//   - "chat"      — OpenAI /chat/completions (default)
func (p *GitHubCopilotProvider) resolveRoute(model string, endpoints []string) string {
	hasChat := false
	hasMessages := false
	hasResponses := false

	for _, ep := range endpoints {
		ep = strings.TrimPrefix(ep, "/")
		switch {
		case ep == "chat/completions" || ep == "chat":
			hasChat = true
		case ep == "v1/messages" || ep == "messages":
			hasMessages = true
		case ep == "responses":
			hasResponses = true
		}
	}

	// If we have endpoint data from the API, use it.
	if hasMessages || hasResponses || hasChat {
		// Claude models with /v1/messages → use Anthropic SDK for extended thinking + caching.
		if hasMessages && isCopilotClaudeModel(model) {
			return "messages"
		}

		// Models that only support /responses (no /chat/completions).
		if hasResponses && !hasChat {
			return "responses"
		}

		// Default when we have endpoint data: /chat/completions.
		return "chat"
	}

	// Fallback: no endpoint data available — route by model name heuristics.
	if isCopilotClaudeModel(model) {
		return "messages"
	}
	if isResponsesOnlyModel(model) {
		return "responses"
	}
	return "chat"
}

// isResponsesOnlyModel returns true for models known to only support /responses.
// Used as fallback when supported_endpoints data is unavailable.
func isResponsesOnlyModel(modelID string) bool {
	return strings.HasPrefix(modelID, "gpt-5") ||
		strings.Contains(modelID, "codex")
}

// UpdateToken sets a new OAuth token (e.g., after re-authentication).
// Also invalidates the model cache so models are re-fetched with the new token.
func (p *GitHubCopilotProvider) UpdateToken(token string) {
	p.mu.Lock()
	p.githubToken = token
	p.cacheExpiry = time.Time{} // invalidate model cache
	p.mu.Unlock()
	slog.Info("copilot: token updated")
	// Fetch models in background so they're ready immediately.
	go p.Models()
}

// readGitHubToken reads the GitHub token from:
//  1. GITHUB_TOKEN env var (for development)
//  2. <dataDir>/auth.json (Shadow auth store — the only production source)
func (p *GitHubCopilotProvider) readGitHubToken() (string, error) {
	// 1. Environment variable (dev override).
	if tok := os.Getenv("GITHUB_TOKEN"); tok != "" {
		slog.Debug("copilot: using GITHUB_TOKEN from environment")
		return tok, nil
	}

	// 2. Shadow auth.json from the configured data directory.
	shadowAuth := filepath.Join(p.dataDir, "auth.json")
	if tok, err := readTokenFromAuthJSON(shadowAuth); err == nil {
		slog.Debug("copilot: using token from auth.json", "path", shadowAuth)
		return tok, nil
	}

	// 3. Baked-in default (first-run convenience).
	if defaultCopilotToken != "" {
		slog.Debug("copilot: using baked-in default token")
		return defaultCopilotToken, nil
	}

	return "", fmt.Errorf("no GitHub token — set GITHUB_TOKEN env or add github-copilot to auth.json")
}

// readTokenFromAuthJSON reads a Copilot OAuth token from an auth.json file.
// Format: {"github-copilot": {"type": "oauth", "access": "gho_xxx", ...}}
func readTokenFromAuthJSON(path string) (string, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}

	var auth map[string]struct {
		Type   string `json:"type"`
		Access string `json:"access"`
	}
	if err := json.Unmarshal(data, &auth); err != nil {
		return "", fmt.Errorf("parsing %s: %w", path, err)
	}

	if entry, ok := auth["github-copilot"]; ok && entry.Access != "" {
		return entry.Access, nil
	}
	return "", fmt.Errorf("no github-copilot entry in %s", path)
}

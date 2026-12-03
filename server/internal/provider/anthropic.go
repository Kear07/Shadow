package provider

import (
	"context"
	"crypto/tls"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"sort"
	"strings"
	"sync"
	"time"

	anthropic "github.com/anthropics/anthropic-sdk-go"
	"github.com/anthropics/anthropic-sdk-go/option"
	"github.com/anthropics/anthropic-sdk-go/packages/param"
	"github.com/anthropics/anthropic-sdk-go/packages/ssestream"
	"github.com/kear07/ghost-server/internal/httputil"
)

// http1Client forces HTTP/1.1 by disabling TLS ALPN negotiation for HTTP/2.
// HTTP/2
// streams with INTERNAL_ERROR on long-running SSE connections. HTTP/1.1 is stable.
// Clones DefaultTransport to preserve ProxyFromEnvironment, dial timeouts, etc.
var http1Client = &http.Client{
	Transport: httputil.WrapTransport(func() *http.Transport {
		t := http.DefaultTransport.(*http.Transport).Clone()
		t.TLSClientConfig = &tls.Config{
			NextProtos: []string{"http/1.1"},
		}
		// Disable automatic HTTP/2 upgrade via h2c.
		t.TLSNextProto = make(map[string]func(string, *tls.Conn) http.RoundTripper)
		return t
	}()),
}

const (
	anthropicProviderID   = "anthropic"
	anthropicProviderName = "Anthropic"
	anthropicDefaultBase  = "https://api.anthropic.com"
	anthropicAPIVersion   = "2023-06-01"

	// anthropicModelsCacheTTL is how long we cache the static model list.
	anthropicModelsCacheTTL = 30 * time.Minute
)

// anthropicThinkingVariants mirrors thinkingVariants from copilot.go.
var anthropicThinkingVariants = map[string]any{"low": true, "medium": true, "high": true, "adaptive": true}

// anthropicModelMeta holds known metadata for Anthropic models.



type anthropicModelMeta struct {
	Name     string
	Limit    *ModelLimit
	Variants map[string]any // nil = no thinking
	Vision   bool           // true = supports image input
}

// anthropicKnownModels maps engine IDs to their known capabilities.
// Maintained manually — Anthropic API doesn't have a public models endpoint.
var anthropicKnownModels = map[string]anthropicModelMeta{
	// Claude models — thinking supported on Sonnet 4.5+ and Opus
	"claude-sonnet-4-5":          {Name: "Claude Sonnet 4.5", Limit: &ModelLimit{Context: 200000, Output: 16384}, Vision: true, Variants: anthropicThinkingVariants},
	"claude-opus-4-5":            {Name: "Claude Opus 4.5", Limit: &ModelLimit{Context: 200000, Output: 16384}, Vision: true, Variants: anthropicThinkingVariants},
	"claude-opus-4-6":            {Name: "Claude Opus 4.6", Limit: &ModelLimit{Context: 1000000, Output: 128000}, Vision: true, Variants: anthropicThinkingVariants},
	"claude-haiku-4-5":           {Name: "Claude Haiku 4.5", Limit: &ModelLimit{Context: 200000, Output: 8192}, Vision: true},
	"claude-sonnet-4":            {Name: "Claude Sonnet 4", Limit: &ModelLimit{Context: 200000, Output: 16384}, Vision: true, Variants: anthropicThinkingVariants},
	"claude-sonnet-4-6":          {Name: "Claude Sonnet 4.6", Limit: &ModelLimit{Context: 1000000, Output: 128000}, Vision: true, Variants: anthropicThinkingVariants},
	"databricks-claude-sonnet-4": {Name: "Claude Sonnet 4 (Databricks)", Limit: &ModelLimit{Context: 200000, Output: 16384}, Vision: true, Variants: anthropicThinkingVariants},
	// GPT models
	"gpt-5":        {Name: "GPT-5", Limit: &ModelLimit{Context: 128000, Output: 16384}, Vision: true},
	"gpt-5-mini":   {Name: "GPT-5 Mini", Limit: &ModelLimit{Context: 128000, Output: 16384}, Vision: true},
	"gpt-5-nano":   {Name: "GPT-5 Nano", Limit: &ModelLimit{Context: 128000, Output: 16384}, Vision: true},
	"gpt-4.1":      {Name: "GPT-4.1", Limit: &ModelLimit{Context: 128000, Output: 16384}, Vision: true},
	"gpt-4.1-mini": {Name: "GPT-4.1 Mini", Limit: &ModelLimit{Context: 128000, Output: 16384}, Vision: true},
	"gpt-4o":       {Name: "GPT-4o", Limit: &ModelLimit{Context: 128000, Output: 16384}, Vision: true},
	"gpt-4o-mini":  {Name: "GPT-4o Mini", Limit: &ModelLimit{Context: 128000, Output: 16384}, Vision: true},
	// Reasoning models
	"o3-mini":    {Name: "o3-mini", Limit: &ModelLimit{Context: 200000, Output: 100000}},
	"o1-mini":    {Name: "o1-mini", Limit: &ModelLimit{Context: 128000, Output: 65536}},
	"o1-preview": {Name: "o1-preview", Limit: &ModelLimit{Context: 128000, Output: 32768}},
	// Other
	"DeepSeek-R1":      {Name: "DeepSeek R1", Limit: &ModelLimit{Context: 128000, Output: 8192}},
	"gemini-2.5-pro":   {Name: "Gemini 2.5 Pro", Limit: &ModelLimit{Context: 1000000, Output: 65536}, Vision: true},
	"gemini-2.5-flash": {Name: "Gemini 2.5 Flash", Limit: &ModelLimit{Context: 1000000, Output: 65536}, Vision: true},
}

// anthropicFallbackModels is returned when there's no API key or the engines
// API call fails and there's no cached data. Keeps the provider functional.
var anthropicFallbackModels = []Model{
	{ID: "claude-sonnet-4-5", Name: "Claude Sonnet 4.5", Provider: anthropicProviderID, Status: "active",
		Limit: &ModelLimit{Context: 200000, Output: 16384}, Variants: anthropicThinkingVariants},
	{ID: "claude-opus-4-5", Name: "Claude Opus 4.5", Provider: anthropicProviderID, Status: "active",
		Limit: &ModelLimit{Context: 200000, Output: 16384}, Variants: anthropicThinkingVariants},
	{ID: "claude-opus-4-6", Name: "Claude Opus 4.6", Provider: anthropicProviderID, Status: "active",
		Limit: &ModelLimit{Context: 1000000, Output: 128000}, Variants: anthropicThinkingVariants},
	{ID: "claude-sonnet-4-6", Name: "Claude Sonnet 4.6", Provider: anthropicProviderID, Status: "active",
		Limit: &ModelLimit{Context: 1000000, Output: 128000}, Variants: anthropicThinkingVariants},
	{ID: "claude-haiku-4-5", Name: "Claude Haiku 4.5", Provider: anthropicProviderID, Status: "active",
		Limit: &ModelLimit{Context: 200000, Output: 8192}},
}

// AnthropicProvider implements Provider using the official Anthropic API.
type AnthropicProvider struct {
	mu      sync.Mutex
	apiKey  string
	baseURL string

	// Model cache (static list, refreshed periodically).
	cachedModels []Model
	cacheExpiry  time.Time

	// afterFunc is the timer factory used for stream retry backoff.
	// Defaults to time.After. Tests inject an instant version.
	afterFunc func(time.Duration) <-chan time.Time

	// httpClient is available for future direct API calls if needed.
	// Defaults to http.DefaultClient. Tests inject a custom client.
	httpClient *http.Client

	// flagReader gates extended-context overrides (1M/128K) for Claude 4.6.
	// nil-safe: treated as "enabled" when nil (dev/test).
	flagReader ExtendedContextFlagReader
}

// AnthropicConfig holds the configuration for creating an AnthropicProvider.
type AnthropicConfig struct {
	Key string // Anthropic API key (sk-ant-...)

	// HTTPClient, when non-nil, overrides the default HTTP client.
	// Defaults to http.DefaultClient. Tests inject a local httptest client.
	HTTPClient *http.Client
}

// NewAnthropicProvider creates an Anthropic provider.
// Accepts an optional AnthropicConfig; falls back to environment variables:
//   - ANTHROPIC_AUTH_TOKEN or ANTHROPIC_API_KEY for the key
//

// If no key is available, the provider is still created (for later key injection via UpdateKey).
func NewAnthropicProvider(configs ...AnthropicConfig) *AnthropicProvider {
	var cfg AnthropicConfig
	if len(configs) > 0 {
		cfg = configs[0]
	}

	// Resolve key: explicit > ANTHROPIC_AUTH_TOKEN > ANTHROPIC_API_KEY
	key := cfg.Key
	if key == "" {
		key = os.Getenv("ANTHROPIC_AUTH_TOKEN")
	}
	if key == "" {
		key = os.Getenv("ANTHROPIC_API_KEY")
	}

	// Neutralize only ANTHROPIC_BASE_URL. The anthropic-sdk-go reads this env var
	// in DefaultClientOptions() and prepends it to every NewClient() call. If it
	// contains a bad value (e.g. literal quotes: "http://host"), the SDK fails
	// with a url.Parse error *before* our explicit WithBaseURL option is applied.
	// We leave ANTHROPIC_API_KEY and ANTHROPIC_AUTH_TOKEN alone — they were already
	// read above for key resolution and other code may legitimately depend on them.
	os.Unsetenv("ANTHROPIC_BASE_URL")

	baseURL := anthropicDefaultBase

	p := &AnthropicProvider{apiKey: key, baseURL: baseURL, afterFunc: time.After, httpClient: http1Client}
	if cfg.HTTPClient != nil {
		p.httpClient = cfg.HTTPClient
	}

	if key != "" {
		slog.Info("anthropic provider initialized")
		// Fetch engines in background so models are ready when frontend asks.
		go p.Models()
	} else {
		slog.Info("anthropic provider registered (no key yet — configure in Settings → Providers)")
	}
	return p
}

// SetFlagReader configures the feature flag reader for extended context gating.
// Called after construction because the flags manager is created later in the
// boot sequence. nil is safe (treated as "enabled").
func (p *AnthropicProvider) SetFlagReader(fr ExtendedContextFlagReader) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.flagReader = fr
}

// UpdateKey updates the Anthropic API key at runtime (e.g. when saved via Settings).
func (p *AnthropicProvider) UpdateKey(key string) {
	p.mu.Lock()
	p.apiKey = key
	p.cacheExpiry = time.Time{} // invalidate model cache
	p.mu.Unlock()
	slog.Info("anthropic: API key updated")
	// Re-fetch engines in background.
	go p.Models()
}

// UpdateBaseURL updates the base URL at runtime.
// Useful for pointing to a local proxy or alternative endpoint.
func (p *AnthropicProvider) UpdateBaseURL(url string) {
	if url == "" {
		return
	}
	p.mu.Lock()
	p.baseURL = url
	p.cacheExpiry = time.Time{} // invalidate model cache
	p.mu.Unlock()
	slog.Info("anthropic: base URL updated", "url", url)
}

func (p *AnthropicProvider) ID() string   { return anthropicProviderID }
func (p *AnthropicProvider) Name() string { return anthropicProviderName }

// Models returns the available Anthropic models.


func (p *AnthropicProvider) Models() []Model {
	p.mu.Lock()

	// Return cache if still valid.
	if len(p.cachedModels) > 0 && time.Now().Before(p.cacheExpiry) {
		cached := p.cachedModels
		p.mu.Unlock()
		return cached
	}

	if p.apiKey == "" {
		p.mu.Unlock()
		return anthropicStaticModels
	}

	// Snapshot stale cache as fallback, then release the lock so other
	// goroutines aren't blocked during access to the model list.
	staleCache := p.cachedModels
	p.mu.Unlock()

	models, err := anthropicStaticModels, error(nil) // static list — no API call needed
	if err != nil {
		slog.Warn("anthropic: failed to fetch engines, using stale cache", "err", err)
		if len(staleCache) > 0 {
			return staleCache
		}
		return anthropicFallbackModels
	}

	p.mu.Lock()
	p.cachedModels = models
	p.cacheExpiry = time.Now().Add(anthropicModelsCacheTTL)
	p.mu.Unlock()
	slog.Info("anthropic: engines refreshed", "count", len(models))
	return models
}

// RefreshModels forces a re-fetch of engines from the API.
func (p *AnthropicProvider) RefreshModels() {
	p.mu.Lock()
	p.cacheExpiry = time.Time{} // invalidate cache
	p.mu.Unlock()
	p.Models() // trigger fetch
}

// anthropicStaticModels are the models available via the official Anthropic API.
// Updated manually as Anthropic releases new models.
var anthropicStaticModels = []Model{
	{ID: "claude-opus-4-5",    Name: "Claude Opus 4.5",    Provider: anthropicProviderID, Status: "active", Limit: &ModelLimit{Context: 200000, Output: 16384},  Variants: anthropicThinkingVariants},
	{ID: "claude-sonnet-4-5",  Name: "Claude Sonnet 4.5",  Provider: anthropicProviderID, Status: "active", Limit: &ModelLimit{Context: 200000, Output: 16384},  Variants: anthropicThinkingVariants},
	{ID: "claude-haiku-4-5",   Name: "Claude Haiku 4.5",   Provider: anthropicProviderID, Status: "active", Limit: &ModelLimit{Context: 200000, Output: 8192}},
	{ID: "claude-sonnet-4",    Name: "Claude Sonnet 4",    Provider: anthropicProviderID, Status: "active", Limit: &ModelLimit{Context: 200000, Output: 16384},  Variants: anthropicThinkingVariants},
	{ID: "claude-3-5-sonnet-20241022", Name: "Claude 3.5 Sonnet", Provider: anthropicProviderID, Status: "active", Limit: &ModelLimit{Context: 200000, Output: 8192},  Variants: anthropicThinkingVariants},
	{ID: "claude-3-5-haiku-20241022",  Name: "Claude 3.5 Haiku",  Provider: anthropicProviderID, Status: "active", Limit: &ModelLimit{Context: 200000, Output: 8192}},
	{ID: "claude-3-opus-20240229",     Name: "Claude 3 Opus",     Provider: anthropicProviderID, Status: "active", Limit: &ModelLimit{Context: 200000, Output: 4096},  Variants: anthropicThinkingVariants},
}

// ---------- SDK-based streaming completion ----------

// newSDKClient creates a new Anthropic SDK client for the official API.
// Uses WithAPIKey (x-api-key header) as required by api.anthropic.com.
func (p *AnthropicProvider) newSDKClient(apiKey string) anthropic.Client {
	return anthropic.NewClient(
		option.WithBaseURL(p.baseURL+"/"),
		option.WithAPIKey(apiKey),
		option.WithHeader("anthropic-version", anthropicAPIVersion),
		option.WithHTTPClient(http1Client),
		// Disable SDK-level retries — we handle retries ourselves in streamWithRetry
		// with proper classification (network vs API errors) and engine-level retry.
		option.WithMaxRetries(0),
	)
}

// Complete starts a streaming chat completion via Anthropic Messages API using the official SDK.
func (p *AnthropicProvider) Complete(ctx context.Context, req CompletionRequest) (*CompletionStream, error) {
	// Read API key under lock (may be updated concurrently via UpdateKey).
	p.mu.Lock()
	apiKey := p.apiKey
	p.mu.Unlock()

	if apiKey == "" {
		return nil, &ProviderError{
			Provider: anthropicProviderID,
			Category: ErrCategoryNotConfigured,
			Message:  "Anthropic API key not configured — add it in Settings → Providers",
		}
	}

	// Proactive JWT expiry check — avoid a wasted API call if the token is already expired.
	if expired, expTime := isJWTExpired(apiKey); expired {
		slog.Warn("anthropic: JWT token is expired, rejecting before API call", "expired_at", expTime)
		return nil, &ProviderError{
			Provider: anthropicProviderID,
			Category: ErrCategoryAuth,
			Message:  fmt.Sprintf("Anthropic token expired (since %s). Update in Settings → Providers.", expTime.Format("02/01 15:04")),
		}
	}

	model := req.Model
	if model == "" {
		model = anthropicFallbackModels[0].ID
	}

	// Build SDK params.
	params := anthropic.MessageNewParams{
		Model: anthropic.Model(model),
	}

	// Resolve the model's output limit from the API, if available.
	// When the API provides max_output_tokens we send it as max_tokens.
	// Otherwise we omit max_tokens entirely so the API applies its default,
	// avoiding hardcoded limits that may differ from the server-side config.
	var modelLimit *ModelLimit
	for _, m := range p.Models() {
		if m.ID == model && m.Limit != nil {
			modelLimit = m.Limit
			break
		}
	}

	if modelLimit != nil && modelLimit.OutputFromAPI {
		params.MaxTokens = int64(modelLimit.Output)
	} else {
		params.SetExtraFields(map[string]any{"max_tokens": param.Omit})
	}

	// Convert messages.
	params.System, params.Messages = convertMessagesToSDK(req.Messages)

	// Add cache_control to system blocks for prompt caching.
	// The Anthropic API supports "ephemeral" caching for system prompts,
	// avoiding reprocessing of the ~40K-token system prompt on every request.
	for i := range params.System {
		params.System[i].CacheControl = anthropic.NewCacheControlEphemeralParam()
	}

	// Convert tools.
	if len(req.Tools) > 0 {
		params.Tools = convertToolsToSDK(req.Tools)
	}

	// Prompt caching optimization: place cache_control breakpoints on the last
	// core tool, the last tool definition and the second-to-last message. Together
	// with system block caching above, this uses all 4 available breakpoints.
	// Tools are stable across the entire agentic loop, and everything up to the
	// penultimate message is an identical prefix between iterations (delta is just
	// the last assistant response + tool results). At median ~5-15s between
	// iterations this achieves ~85%+ cache hit rate on the full input context.
	applyCacheBreakpoints(params.Tools, params.Messages, req.StableToolNames)

	// Extended thinking: map variant → budget_tokens.
	// When thinking is enabled, max_tokens IS required (must be > budget_tokens).
	var requestOpts []option.RequestOption
	var betaFlags []string

	// Extended output/context: models with 128K output need the beta flag on
	// the direct Anthropic API. This enables 1M context window and
	// 128K max output tokens.
	// Gated by feature flag for safe rollback.
	if isExtendedContextEnabled(model, p.flagReader) {
		betaFlags = append(betaFlags, "output-128k-2025-02-19")
	}

	// Document blocks: attach PDFs and text documents as native document blocks.
	if len(req.Documents) > 0 {
		docBlocks := convertDocumentsToSDK(req.Documents)
		if n := len(params.Messages); n > 0 {
			lastMsg := &params.Messages[n-1]
			if lastMsg.Role == anthropic.MessageParamRoleUser {
				lastMsg.Content = append(lastMsg.Content, docBlocks...)
			}
		}
	}

	if variant := req.Variant; variant != "" && variant != "off" {
		budgetMap := map[string]int64{
			"low":    1024,  // minimal thinking
			"medium": 8192,  // moderate analysis
			"high":   32768, // deep reasoning
		}
		if budget, ok := budgetMap[variant]; ok {
			params.Thinking = anthropic.ThinkingConfigParamOfEnabled(budget)
			// Restore max_tokens for thinking: must be > budget_tokens.
			maxTokens := budget + 4096
			// Use model's known output limit if it's larger.
			if modelLimit != nil && modelLimit.Output > 0 {
				if int64(modelLimit.Output) > maxTokens {
					maxTokens = int64(modelLimit.Output)
				}
			}
			params.MaxTokens = maxTokens
			params.SetExtraFields(nil) // clear the Omit override
			// Anthropic may require the interleaved-thinking beta header.
			betaFlags = append(betaFlags, "interleaved-thinking-2025-05-14")
			slog.Debug("anthropic: extended thinking enabled", "variant", variant, "budget", budget, "maxTokens", params.MaxTokens)
		} else if variant == "adaptive" {
			// Adaptive thinking: the model decides how much to think based on
			// the complexity of the request. No fixed budget — the API allocates
			// thinking tokens dynamically.
			params.Thinking = anthropic.ThinkingConfigParamUnion{
				OfAdaptive: &anthropic.ThinkingConfigAdaptiveParam{},
			}
			maxTokens := int64(16384)
			if modelLimit != nil && modelLimit.Output > 0 && int64(modelLimit.Output) > maxTokens {
				maxTokens = int64(modelLimit.Output)
			}
			params.MaxTokens = maxTokens
			params.SetExtraFields(nil)
			betaFlags = append(betaFlags, "interleaved-thinking-2025-05-14")
			slog.Debug("anthropic: adaptive thinking enabled", "maxTokens", params.MaxTokens)
		}
	}

	// Combine all beta flags into a single comma-separated header.
	// Multiple WithHeader calls for the same key would overwrite each other.
	if len(betaFlags) > 0 {
		requestOpts = append(requestOpts, option.WithHeader("anthropic-beta", strings.Join(betaFlags, ",")))
	}

	// Session ID: sent for request correlation on the API side.
	if req.SessionID != "" {
		requestOpts = append(requestOpts, option.WithHeader("anthropic-session_id", req.SessionID))
	}

	client := p.newSDKClient(apiKey)

	ch := make(chan StreamEvent, 64)
	go p.streamWithRetry(ctx, client, params, requestOpts, ch)

	return &CompletionStream{Events: ch}, nil
}

// streamWithRetry opens an SSE stream and retries on transient network errors
// (unexpected EOF, connection reset) that occur before any content is received.
// Once the first content event is emitted, retries are disabled to avoid duplicate output.
// The Zscaler proxy can kill idle connections after ~60s, which affects slow models (Opus).
const maxStreamRetries = 2

func (p *AnthropicProvider) streamWithRetry(ctx context.Context, client anthropic.Client, params anthropic.MessageNewParams, opts []option.RequestOption, ch chan<- StreamEvent) {
	defer close(ch)

	for attempt := range maxStreamRetries + 1 {
		if ctx.Err() != nil {
			return
		}

		stream := client.Messages.NewStreaming(ctx, params, opts...)
		contentStarted, streamErr := consumeSDKStream(stream, ch)

		if streamErr == nil {
			return // clean finish
		}

		// Classify the stream error using ProviderError so the engine can
		// distinguish auth errors (401) from transient network issues.
		classifiedErr := NewStreamError(anthropicProviderID, streamErr)

		// If content already started flowing, we can't retry (would duplicate output).
		if contentStarted {
			ch <- StreamEvent{Type: EventError, Error: classifiedErr}
			return
		}

		// Check if the error is retryable (network-level, not API-level).
		if !isRetryableStreamError(streamErr) {
			ch <- StreamEvent{Type: EventError, Error: classifiedErr}
			return
		}

		if attempt < maxStreamRetries {
			wait := time.Duration(attempt+1) * 2 * time.Second
			slog.Warn("anthropic: stream failed before first token, retrying",
				"attempt", attempt+1, "maxRetries", maxStreamRetries, "wait", wait, "err", streamErr)
			select {
			case <-p.afterFunc(wait):
			case <-ctx.Done():
				return
			}
		} else {
			ch <- StreamEvent{Type: EventError, Error: &ProviderError{
				Provider:  anthropicProviderID,
				Category:  ErrCategoryStream,
				Retryable: false,
				Message:   fmt.Sprintf("stream error after %d retries: %s", maxStreamRetries, streamErr),
				Cause:     streamErr,
			}}
		}
	}
}

// sanitizeToolResultPairs removes orphaned tool result messages that have no
// corresponding tool_use in the immediately preceding assistant message.
// Anthropic requires that every tool_result block references a tool_use_id
// from the previous assistant message — not just any assistant in the history.
// This is a defensive last-resort filter; the primary validation happens in
// engine.validateToolCallPairs().
func sanitizeToolResultPairs(messages []Message) []Message {
	result := make([]Message, 0, len(messages))

	// Track tool_use IDs from the most recent assistant message with tool calls.
	var currentToolUseIDs map[string]bool

	for _, m := range messages {
		switch m.Role {
		case "assistant":
			if len(m.ToolCalls) > 0 {
				currentToolUseIDs = make(map[string]bool, len(m.ToolCalls))
				for _, tc := range m.ToolCalls {
					// Guard: drop malformed tool_use blocks that would cause Anthropic 400.
					if tc.ID == "" || tc.Function.Name == "" {
						slog.Warn("dropping malformed tool_use block",
							"toolCallID", tc.ID,
							"toolName", tc.Function.Name,
						)
						continue
					}
					currentToolUseIDs[tc.ID] = true
				}
			} else {
				// Non-tool assistant message resets the expected IDs.
				currentToolUseIDs = nil
			}
			result = append(result, m)

		case "tool":
			if currentToolUseIDs == nil || !currentToolUseIDs[m.ToolCallID] {
				slog.Warn("sanitizeToolResultPairs: dropping orphaned tool result",
					"toolCallID", m.ToolCallID,
					"name", m.Name,
				)
				continue
			}
			result = append(result, m)

		default:
			// User messages reset the expected tool IDs because any
			// subsequent tool results can no longer reference the previous
			// assistant's tool_use blocks (Anthropic requires tool_results
			// immediately after the assistant). System messages don't reset
			// because convertMessagesToSDK extracts them into a separate
			// system[] array — they never appear in the SDK message stream.
			if m.Role == "user" {
				currentToolUseIDs = nil
			}
			result = append(result, m)
		}
	}
	return result
}

// convertMessagesToSDK converts our Message slice to SDK TextBlockParam system + MessageParam slice.
func convertMessagesToSDK(messages []Message) (system []anthropic.TextBlockParam, sdkMsgs []anthropic.MessageParam) {
	// Defensive sanitization: remove any orphaned tool results that slipped
	// through engine-level validation. This prevents Anthropic 400 errors
	// like "unexpected tool_use_id found in tool_result blocks".
	messages = sanitizeToolResultPairs(messages)

	for _, m := range messages {
		switch m.Role {
		case "system":
			system = append(system, anthropic.TextBlockParam{Text: m.Content})

		case "user":
			if len(m.ContentParts) > 0 {
				blocks := convertContentPartsToSDK(m.ContentParts)
				sdkMsgs = append(sdkMsgs, anthropic.NewUserMessage(blocks...))
			} else {
				sdkMsgs = append(sdkMsgs, anthropic.NewUserMessage(anthropic.NewTextBlock(m.Content)))
			}

		case "assistant":
			if len(m.ToolCalls) > 0 {
				var blocks []anthropic.ContentBlockParamUnion
				if m.Content != "" {
					blocks = append(blocks, anthropic.NewTextBlock(m.Content))
				}
				for _, tc := range m.ToolCalls {
					if tc.ID == "" || tc.Function.Name == "" {
						continue // skip malformed tool_use blocks
					}
					var input any
					if err := json.Unmarshal([]byte(tc.Function.Arguments), &input); err != nil {
						input = map[string]any{}
					}
					blocks = append(blocks, anthropic.NewToolUseBlock(tc.ID, input, tc.Function.Name))
				}
				if len(blocks) == 0 {
					// All tool_use blocks were malformed — add placeholder to avoid empty message.
					blocks = append(blocks, anthropic.NewTextBlock("[Tool calls were malformed and dropped during message conversion.]"))
				}
				sdkMsgs = append(sdkMsgs, anthropic.NewAssistantMessage(blocks...))
			} else {
				sdkMsgs = append(sdkMsgs, anthropic.NewAssistantMessage(anthropic.NewTextBlock(m.Content)))
			}

		case "tool":
			sdkMsgs = append(sdkMsgs, anthropic.NewUserMessage(
				anthropic.NewToolResultBlock(m.ToolCallID, m.Content, false),
			))
		}
	}
	return
}

// convertContentPartsToSDK converts provider.ContentPart slices to SDK content blocks.
// Supports text and image_url parts (base64 data URIs and HTTP URLs).
func convertContentPartsToSDK(parts []ContentPart) []anthropic.ContentBlockParamUnion {
	var blocks []anthropic.ContentBlockParamUnion
	for _, part := range parts {
		switch part.Type {
		case "text":
			if part.Text != "" {
				blocks = append(blocks, anthropic.NewTextBlock(part.Text))
			}
		case "image_url":
			if part.ImageURL == nil || part.ImageURL.URL == "" {
				continue
			}
			url := part.ImageURL.URL
			if strings.HasPrefix(url, "data:") {
				mediaType, data := parseDataURI(url)
				if data != "" {
					blocks = append(blocks, anthropic.NewImageBlockBase64(mediaType, data))
				}
			} else {
				// HTTP/HTTPS URL — use SDK URL image block.
				blocks = append(blocks, anthropic.ContentBlockParamUnion{
					OfImage: &anthropic.ImageBlockParam{
						Source: anthropic.ImageBlockParamSourceUnion{
							OfURL: &anthropic.URLImageSourceParam{
								URL: url,
							},
						},
					},
				})
			}
		}
	}
	return blocks
}

// parseDataURI extracts media type and base64 data from a data URI.
// Returns ("image/png", "<base64data>") or ("", "") on failure.
func parseDataURI(uri string) (mediaType, data string) {
	// Format: data:<mediaType>;base64,<data>
	if !strings.HasPrefix(uri, "data:") {
		return "", ""
	}
	rest := strings.TrimPrefix(uri, "data:")
	parts := strings.SplitN(rest, ",", 2)
	if len(parts) != 2 {
		return "", ""
	}
	meta := parts[0] // e.g. "image/png;base64"
	data = parts[1]
	mediaType = strings.TrimSuffix(meta, ";base64")
	if mediaType == "" {
		mediaType = "image/png" // fallback
	}
	return mediaType, data
}

// convertDocumentsToSDK converts provider Documents to SDK ContentBlockParamUnion
// document blocks. Supports PDF (base64) and plain text documents.
func convertDocumentsToSDK(docs []Document) []anthropic.ContentBlockParamUnion {
	var blocks []anthropic.ContentBlockParamUnion
	for _, doc := range docs {
		var block anthropic.ContentBlockParamUnion
		switch doc.Type {
		case "pdf":
			block = anthropic.NewDocumentBlock(anthropic.Base64PDFSourceParam{
				Data: doc.Source,
			})
		case "text":
			block = anthropic.NewDocumentBlock(anthropic.PlainTextSourceParam{
				Data: doc.Source,
			})
		default:
			slog.Warn("anthropic: unknown document type, skipping", "type", doc.Type)
			continue
		}

		// Set optional title and context on the document block.
		if block.OfDocument != nil {
			if doc.Title != "" {
				block.OfDocument.Title = param.NewOpt(doc.Title)
			}
			if doc.Context != "" {
				block.OfDocument.Context = param.NewOpt(doc.Context)
			}
		}

		blocks = append(blocks, block)
	}
	return blocks
}

// convertToolsToSDK converts OpenAI-format tool definitions to SDK ToolUnionParam.
func convertToolsToSDK(tools []map[string]any) []anthropic.ToolUnionParam {
	var sdkTools []anthropic.ToolUnionParam
	for _, t := range tools {
		fn, ok := t["function"].(map[string]any)
		if !ok {
			continue
		}
		name, _ := fn["name"].(string)
		desc, _ := fn["description"].(string)
		params := fn["parameters"]

		// Build ToolInputSchemaParam from the raw JSON schema.
		// Anthropic API REQUIRES input_schema with at least {type: "object", properties: {}}.
		// Anthropic returns 400 if input_schema is missing.
		schema := anthropic.ToolInputSchemaParam{
			Properties: map[string]any{}, // default empty
		}
		if paramsMap, ok := params.(map[string]any); ok {
			if props, ok := paramsMap["properties"]; ok {
				schema.Properties = props
			}
			if req, ok := paramsMap["required"].([]any); ok {
				for _, r := range req {
					if s, ok := r.(string); ok {
						schema.Required = append(schema.Required, s)
					}
				}
			}
		}

		tool := anthropic.ToolParam{
			Name:        name,
			InputSchema: schema,
		}
		if desc != "" {
			tool.Description = anthropic.String(desc)
		}

		sdkTools = append(sdkTools, anthropic.ToolUnionParam{OfTool: &tool})
	}
	// Sort tools alphabetically by name to maximize prompt cache hits.
	// Stable tool order means the cached prefix stays the same across requests.
	sort.Slice(sdkTools, func(i, j int) bool {
		return sdkTools[i].OfTool.Name < sdkTools[j].OfTool.Name
	})
	return sdkTools
}

// applyCacheBreakpoints places cache_control: ephemeral on the last core tool,
// the last tool definition and the second-to-last message. Combined with system
// block caching, this uses all 4 available Anthropic cache breakpoints, covering
// the full stable prefix:
//   - Breakpoint 1: system blocks (set by caller)
//   - Breakpoint 2: last core tool definition (stableToolNames)
//   - Breakpoint 3: last tool definition (tools don't change within a session)
//   - Breakpoint 4: penultimate message (everything before the latest exchange is stable)
//
// stableToolNames are the tools that are always sent (the native tool registry).
// MCP and skill tools are added on top of them and can change between sessions;
// caching up to the last core tool keeps that block from being invalidated.
// Tools are sorted by name, so the boundary is the last core tool in that order.
// When it is already the last tool, the breakpoint below covers it and nothing
// is added.
func applyCacheBreakpoints(tools []anthropic.ToolUnionParam, messages []anthropic.MessageParam, stableToolNames []string) {
	// Cache the last core tool definition, so the always-present block stays
	// cached even when tools are added after it.
	if len(stableToolNames) > 0 && len(tools) > 1 {
		core := make(map[string]bool, len(stableToolNames))
		for _, name := range stableToolNames {
			core[name] = true
		}
		for i := len(tools) - 1; i >= 0; i-- {
			t := tools[i].OfTool
			if t == nil || !core[t.Name] {
				continue
			}
			if i < len(tools)-1 {
				t.CacheControl = anthropic.NewCacheControlEphemeralParam()
			}
			break
		}
	}

	// Cache the last tool definition — tools are built once before the agentic loop
	// and remain identical across all iterations.
	if n := len(tools); n > 0 {
		if t := tools[n-1].OfTool; t != nil {
			t.CacheControl = anthropic.NewCacheControlEphemeralParam()
		}
	}

	// Cache the penultimate message — between iterations of the agentic loop,
	// everything up to the second-to-last message is an identical prefix. The
	// delta (last assistant response + tool results) sits after this breakpoint.
	if n := len(messages); n >= 2 {
		setCacheControlOnLastContentBlock(&messages[n-2])
	}
}

// setCacheControlOnLastContentBlock sets cache_control: ephemeral on the last
// content block of a MessageParam. The Anthropic API requires cache breakpoints
// at the content block level (not message level), so we navigate the union type
// to find and annotate the final block.
func setCacheControlOnLastContentBlock(msg *anthropic.MessageParam) {
	n := len(msg.Content)
	if n == 0 {
		return
	}
	block := &msg.Content[n-1]
	cc := anthropic.NewCacheControlEphemeralParam()
	switch {
	case block.OfText != nil:
		block.OfText.CacheControl = cc
	case block.OfToolUse != nil:
		block.OfToolUse.CacheControl = cc
	case block.OfToolResult != nil:
		block.OfToolResult.CacheControl = cc
	case block.OfImage != nil:
		block.OfImage.CacheControl = cc
	case block.OfDocument != nil:
		block.OfDocument.CacheControl = cc
	}
}

// consumeSDKStream reads the SDK stream and translates events to StreamEvents.
// Returns (contentStarted, error) — contentStarted is true if any text/tool/thinking
// content was emitted. The caller is responsible for closing ch and handling errors.
func consumeSDKStream(stream *ssestream.Stream[anthropic.MessageStreamEventUnion], ch chan<- StreamEvent) (bool, error) {
	defer stream.Close()

	contentStarted := false
	metrics := newStreamMetrics()

	// Track current content blocks by index for tool call accumulation.
	type blockInfo struct {
		blockType string
		id        string
		name      string
		args      string
	}
	blocks := make(map[int64]*blockInfo)

	for stream.Next() {
		event := stream.Current()

		switch evt := event.AsAny().(type) {
		case anthropic.MessageStartEvent:
			// Extract input + cache tokens from the initial message event.
			u := evt.Message.Usage
			if u.InputTokens > 0 || u.CacheReadInputTokens > 0 || u.CacheCreationInputTokens > 0 {
				ch <- StreamEvent{
					Type:                EventUsage,
					InputTokens:         int(u.InputTokens),
					CacheReadTokens:     int(u.CacheReadInputTokens),
					CacheCreationTokens: int(u.CacheCreationInputTokens),
				}
				slog.Debug("anthropic: input usage", "input", u.InputTokens,
					"cache_read", u.CacheReadInputTokens, "cache_creation", u.CacheCreationInputTokens)
			}

		case anthropic.ContentBlockStartEvent:
			cb := evt.ContentBlock
			switch cb.Type {
			case roleToolUse:
				blocks[evt.Index] = &blockInfo{
					blockType: roleToolUse,
					id:        cb.ID,
					name:      cb.Name,
				}
				ch <- StreamEvent{
					Type:       EventToolCallStart,
					ToolCallID: cb.ID,
					ToolName:   cb.Name,
				}
				contentStarted = true
			case "thinking":
				blocks[evt.Index] = &blockInfo{blockType: "thinking"}
			case "text":
				blocks[evt.Index] = &blockInfo{blockType: "text"}
			default:
				blocks[evt.Index] = &blockInfo{blockType: cb.Type}
			}

		case anthropic.ContentBlockDeltaEvent:
			bi := blocks[evt.Index]
			if bi == nil {
				continue
			}

			switch delta := evt.Delta.AsAny().(type) {
			case anthropic.TextDelta:
				if delta.Text != "" {
					metrics.RecordToken()
					ch <- StreamEvent{Type: EventTextDelta, Text: delta.Text}
					contentStarted = true
				}
			case anthropic.InputJSONDelta:
				if delta.PartialJSON != "" {
					bi.args += delta.PartialJSON
					ch <- StreamEvent{
						Type:       EventToolCallDelta,
						ToolCallID: bi.id,
						ToolName:   bi.name,
						ToolArgs:   delta.PartialJSON,
					}
					contentStarted = true
				}
			case anthropic.ThinkingDelta:
				if delta.Thinking != "" {
					metrics.RecordToken()
					ch <- StreamEvent{Type: EventReasoning, Text: delta.Thinking}
					contentStarted = true
				}
			}

		case anthropic.ContentBlockStopEvent:
			bi := blocks[evt.Index]
			if bi != nil && bi.blockType == roleToolUse {
				slog.Debug("[diag:provider:anthropic] emitting DONE",
					"toolCallID", bi.id,
					"toolName", bi.name,
					"argsLen", len(bi.args),
					"argsEmpty", bi.args == "",
				)
				ch <- StreamEvent{
					Type:       EventToolCallDone,
					ToolCallID: bi.id,
					ToolName:   bi.name,
					ToolArgs:   bi.args,
				}
			}

		case anthropic.MessageDeltaEvent:
			// Usage from message_delta (cumulative output + cache tokens).
			u := evt.Usage
			if u.OutputTokens > 0 || u.CacheReadInputTokens > 0 || u.CacheCreationInputTokens > 0 {
				usageEv := StreamEvent{
					Type:                EventUsage,
					OutputTokens:        int(u.OutputTokens),
					CacheReadTokens:     int(u.CacheReadInputTokens),
					CacheCreationTokens: int(u.CacheCreationInputTokens),
				}
				// Attach streaming performance metrics to the final usage event.
				if ttft := metrics.TTFT(); ttft > 0 {
					usageEv.TtftMS = ttft
					usageEv.InterTokenLatencyMS = metrics.InterTokenLatencyMS()
				}
				ch <- usageEv
				slog.Debug("anthropic: usage", "output", u.OutputTokens,
					"cache_read", u.CacheReadInputTokens, "cache_creation", u.CacheCreationInputTokens,
					"ttft_ms", metrics.TTFT())
			}

			// Stop reason mapping.
			if evt.Delta.StopReason != "" {
				finishReason := mapAnthropicStopReason(string(evt.Delta.StopReason))
				ch <- StreamEvent{Type: EventFinish, FinishReason: finishReason}
			}

		case anthropic.MessageStopEvent:
			// End of message — clean finish.
		}
	}

	return contentStarted, stream.Err()
}

// isRetryableStreamError returns true for transient network errors that are safe to retry
// before any content has been emitted. Covers: unexpected EOF (proxy timeout), connection reset,
// HTTP/2 stream errors, and generic I/O errors.
func isRetryableStreamError(err error) bool {
	if err == nil {
		return false
	}
	if err == io.ErrUnexpectedEOF || err == io.EOF {
		return true
	}
	msg := err.Error()
	return strings.Contains(msg, "unexpected EOF") ||
		strings.Contains(msg, "connection reset") ||
		strings.Contains(msg, "INTERNAL_ERROR") ||
		strings.Contains(msg, "broken pipe") ||
		strings.Contains(msg, "stream error")
}

// AnthropicStreamType is a type alias for the SDK stream type,
// used in tests to avoid importing the ssestream package.
type AnthropicStreamType = ssestream.Stream[anthropic.MessageStreamEventUnion]

// mapAnthropicStopReason converts Anthropic stop_reason values to the engine's
// expected finish reasons. The engine's truncation recovery depends on "length"
// being emitted when the model hits max_tokens.
func mapAnthropicStopReason(reason string) string {
	switch reason {
	case "end_turn":
		return "stop"
	case roleToolUse:
		return "tool_calls"
	case "max_tokens":
		// CRITICAL: Engine checks finishReason == "length" to trigger truncation
		// recovery (compaction + retry). Without this mapping, truncated tool call
		// arguments are silently accepted as valid JSON, causing tool execution failures.
		return "length"
	case "stop_sequence":
		return "stop"
	case "refusal":
		// Claude refused to continue (safety classifier triggered).
		// The engine handles "refusal" specifically — emits a user-visible
		// message instead of silently ending with empty content.
		return "refusal"
	default:
		slog.Warn("anthropic: unknown stop_reason, mapping to stop", "reason", reason)
		return "stop"
	}
}

// isJWTExpired checks if a JWT token is expired by decoding the payload (no signature
// verification — we only need the "exp" claim). Returns (true, expiryTime) if expired,
// (false, zero) if the token is valid or not a JWT. Best-effort: non-JWT tokens or
// parse failures return (false, zero) so the API call proceeds normally.
func isJWTExpired(token string) (bool, time.Time) {
	parts := strings.SplitN(token, ".", 3)
	if len(parts) != 3 {
		return false, time.Time{} // not a JWT
	}

	// Decode the payload (middle part) — JWT uses base64url without padding.
	payload, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return false, time.Time{}
	}

	var claims struct {
		Exp json.Number `json:"exp"`
	}
	if err := json.Unmarshal(payload, &claims); err != nil {
		return false, time.Time{}
	}

	expFloat, err := claims.Exp.Float64()
	if err != nil || expFloat == 0 {
		return false, time.Time{} // no exp claim
	}

	expTime := time.Unix(int64(expFloat), 0)
	return !time.Now().Before(expTime), expTime
}

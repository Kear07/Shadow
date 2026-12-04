package provider

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"
)

const (
	ollamaProviderID      = "ollama"
	ollamaProviderName    = "Ollama (Local)"
	ollamaDefaultBaseURL  = "http://localhost:11434"
	ollamaModelsCacheTTL  = 2 * time.Minute
)

// OllamaProvider implements Provider for local Ollama instance.
type OllamaProvider struct {
	mu           sync.Mutex
	baseURL      string
	cachedModels []Model
	cacheExpiry  time.Time
}

// NewOllamaProvider creates an Ollama provider.
// Defaults to http://localhost:11434 if no URL given.
func NewOllamaProvider(baseURL ...string) *OllamaProvider {
	url := ollamaDefaultBaseURL
	if len(baseURL) > 0 && baseURL[0] != "" {
		url = baseURL[0]
	}
	slog.Info("ollama provider registered", "url", url)
	return &OllamaProvider{baseURL: url}
}

// UpdateBaseURL updates the Ollama server URL at runtime.
func (p *OllamaProvider) UpdateBaseURL(url string) {
	if url == "" {
		return
	}
	p.mu.Lock()
	p.baseURL = url
	p.cachedModels = nil
	p.cacheExpiry = time.Time{}
	p.mu.Unlock()
	slog.Info("ollama: base URL updated", "url", url)
}

// UpdateKey is a no-op — Ollama doesn't use API keys.
func (p *OllamaProvider) UpdateKey(_ string) {}

func (p *OllamaProvider) ID() string   { return ollamaProviderID }
func (p *OllamaProvider) Name() string { return ollamaProviderName }

// Models returns the list of locally available Ollama models.
func (p *OllamaProvider) Models() []Model {
	p.mu.Lock()
	if len(p.cachedModels) > 0 && time.Now().Before(p.cacheExpiry) {
		cached := p.cachedModels
		p.mu.Unlock()
		return cached
	}
	baseURL := p.baseURL
	p.mu.Unlock()

	models, err := fetchOllamaModels(baseURL)
	if err != nil {
		slog.Debug("ollama: failed to fetch models", "err", err)
		return nil // Ollama may not be running — return empty, not an error
	}

	p.mu.Lock()
	p.cachedModels = models
	p.cacheExpiry = time.Now().Add(ollamaModelsCacheTTL)
	p.mu.Unlock()

	slog.Info("ollama: models refreshed", "count", len(models))
	return models
}

// ollamaTagsResponse is the JSON from GET /api/tags.
type ollamaTagsResponse struct {
	Models []struct {
		Name       string `json:"name"`
		ModifiedAt string `json:"modified_at"`
		Size       int64  `json:"size"`
		Details    struct {
			ParameterSize string `json:"parameter_size"`
		} `json:"details"`
	} `json:"models"`
}

// fetchOllamaModels calls GET /api/tags and returns the available models.
func fetchOllamaModels(baseURL string) ([]Model, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	req, err := http.NewRequestWithContext(ctx, "GET", baseURL+"/api/tags", nil)
	if err != nil {
		return nil, err
	}

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("ollama /api/tags returned %d", resp.StatusCode)
	}

	var result ollamaTagsResponse
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return nil, err
	}

	var models []Model
	for _, m := range result.Models {
		model := Model{
			ID:       m.Name,
			Name:     m.Name,
			Provider: ollamaProviderID,
			Status:   "active",
			Limit:    &ModelLimit{Context: 8192, Output: 4096}, // conservative defaults
		}
		models = append(models, model)
	}
	return models, nil
}

// ── Ollama Chat API types ─────────────────────────────────────────────────

// ollamaToolCall is one tool invocation. Ollama follows the OpenAI shape but
// sends `arguments` as a JSON object, not as a string, so it is kept raw and
// converted to a string only when it goes to the engine.
type ollamaToolCall struct {
	Function ollamaToolFunction `json:"function"`
}

type ollamaToolFunction struct {
	Name      string          `json:"name"`
	Arguments json.RawMessage `json:"arguments,omitempty"`
}

type ollamaMessage struct {
	Role      string           `json:"role"`
	Content   string           `json:"content"`
	ToolCalls []ollamaToolCall `json:"tool_calls,omitempty"`
	ToolName  string           `json:"tool_name,omitempty"`
}

type ollamaChatRequest struct {
	Model    string           `json:"model"`
	Messages []ollamaMessage  `json:"messages"`
	Stream   bool             `json:"stream"`
	Tools    []map[string]any `json:"tools,omitempty"`
	Options  map[string]any   `json:"options,omitempty"`
}

type ollamaChatChunk struct {
	Message struct {
		Role      string           `json:"role"`
		Content   string           `json:"content"`
		ToolCalls []ollamaToolCall `json:"tool_calls"`
	} `json:"message"`
	Done            bool   `json:"done"`
	DoneReason      string `json:"done_reason"`
	PromptEvalCount int    `json:"prompt_eval_count"`
	EvalCount       int    `json:"eval_count"`
}

// toOllamaMessages converts the engine's messages to the wire format, keeping
// tool calls, tool results and multipart content intact.
func toOllamaMessages(msgs []Message) []ollamaMessage {
	out := make([]ollamaMessage, 0, len(msgs))
	for _, m := range msgs {
		switch m.Role {
		case "system", "user", "assistant":
			text := m.Content
			for _, cp := range m.ContentParts {
				if cp.Type == "text" {
					text += cp.Text
				}
			}
			om := ollamaMessage{Role: m.Role, Content: text}
			if m.Role == "assistant" && len(m.ToolCalls) > 0 {
				om.ToolCalls = make([]ollamaToolCall, 0, len(m.ToolCalls))
				for _, tc := range m.ToolCalls {
					args := json.RawMessage(tc.Function.Arguments)
					if len(args) == 0 || !json.Valid(args) {
						args = json.RawMessage("{}")
					}
					om.ToolCalls = append(om.ToolCalls, ollamaToolCall{
						Function: ollamaToolFunction{Name: tc.Function.Name, Arguments: args},
					})
				}
			}
			if text != "" || len(om.ToolCalls) > 0 {
				out = append(out, om)
			}
		case "tool":
			out = append(out, ollamaMessage{Role: "tool", Content: m.Content, ToolName: m.Name})
		}
	}
	return out
}

// postChat sends one chat completion request and returns the raw response.
func (p *OllamaProvider) postChat(ctx context.Context, baseURL string, payload ollamaChatRequest) (*http.Response, error) {
	body, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}

	httpReq, err := http.NewRequestWithContext(ctx, "POST", baseURL+"/api/chat", bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	httpReq.Header.Set("Content-Type", "application/json")

	return http.DefaultClient.Do(httpReq)
}

// Complete starts a streaming chat completion via Ollama /api/chat.
func (p *OllamaProvider) Complete(ctx context.Context, req CompletionRequest) (*CompletionStream, error) {
	p.mu.Lock()
	baseURL := p.baseURL
	p.mu.Unlock()

	model := req.Model
	if model == "" {
		// Use first available model.
		models := p.Models()
		if len(models) == 0 {
			return nil, &ProviderError{
				Provider: ollamaProviderID,
				Category: ErrCategoryNotConfigured,
				Message:  "No Ollama models available — make sure Ollama is running and has models installed",
			}
		}
		model = models[0].ID
	}

	payload := ollamaChatRequest{
		Model:    model,
		Messages: toOllamaMessages(req.Messages),
		Stream:   true,
		Tools:    req.Tools,
	}

	resp, err := p.postChat(ctx, baseURL, payload)
	if err != nil {
		return nil, &ProviderError{
			Provider: ollamaProviderID,
			Category: ErrCategoryNetwork,
			Message:  fmt.Sprintf("Cannot connect to Ollama at %s — is it running?", baseURL),
		}
	}

	if resp.StatusCode != http.StatusOK {
		bodyBytes, _ := io.ReadAll(io.LimitReader(resp.Body, 2048))
		resp.Body.Close()
		msg := strings.TrimSpace(string(bodyBytes))

		// Older Ollama builds and models without tool support answer 400 for
		// a request carrying `tools`. Retry once without them so the
		// conversation still works instead of failing the whole turn.
		retryable := len(payload.Tools) > 0 &&
			resp.StatusCode == http.StatusBadRequest &&
			strings.Contains(strings.ToLower(msg), "tool")

		if !retryable {
			return nil, &ProviderError{
				Provider: ollamaProviderID,
				Category: ErrCategoryAPI,
				Message:  fmt.Sprintf("Ollama error %d: %s", resp.StatusCode, msg),
			}
		}

		slog.Warn("ollama: model refused tools, retrying without them",
			"model", model, "status", resp.StatusCode)

		payload.Tools = nil

		resp, err = p.postChat(ctx, baseURL, payload)
		if err != nil {
			return nil, &ProviderError{
				Provider: ollamaProviderID,
				Category: ErrCategoryNetwork,
				Message:  fmt.Sprintf("Cannot connect to Ollama at %s — is it running?", baseURL),
			}
		}
		if resp.StatusCode != http.StatusOK {
			bodyBytes, _ = io.ReadAll(io.LimitReader(resp.Body, 2048))
			resp.Body.Close()
			return nil, &ProviderError{
				Provider: ollamaProviderID,
				Category: ErrCategoryAPI,
				Message:  fmt.Sprintf("Ollama error %d: %s", resp.StatusCode, strings.TrimSpace(string(bodyBytes))),
			}
		}
	}

	ch := make(chan StreamEvent, 64)
	go consumeOllamaStream(resp.Body, ch, model, time.Now())
	return &CompletionStream{Events: ch}, nil
}

// emitOllamaToolCall turns one complete tool call from Ollama into the three
// events the engine expects. Ollama sends the whole call at once, with
// `arguments` as an object, so the JSON string is built here.
func emitOllamaToolCall(ch chan<- StreamEvent, tc ollamaToolCall, index int, model string, startTime time.Time) {
	name := tc.Function.Name
	if name == "" {
		return
	}

	args := "{}"
	if len(tc.Function.Arguments) > 0 && json.Valid(tc.Function.Arguments) {
		args = string(tc.Function.Arguments)
	}

	id := fmt.Sprintf("call_%d_%d", startTime.UnixNano(), index)

	ch <- StreamEvent{Type: EventToolCallStart, ToolCallID: id, ToolName: name, ModelUsed: model}
	ch <- StreamEvent{Type: EventToolCallDelta, ToolCallID: id, ToolArgs: args, ModelUsed: model}
	ch <- StreamEvent{Type: EventToolCallDone, ToolCallID: id, ToolName: name, ToolArgs: args, ModelUsed: model}
}

// consumeOllamaStream reads Ollama NDJSON stream and sends StreamEvents.
func consumeOllamaStream(body io.ReadCloser, ch chan<- StreamEvent, model string, startTime time.Time) {
	defer close(ch)
	defer body.Close()

	var ttft time.Duration
	scanner := bufio.NewScanner(body)
	scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)

	for scanner.Scan() {
		var chunk ollamaChatChunk
		if err := json.Unmarshal(scanner.Bytes(), &chunk); err != nil {
			continue
		}

		if chunk.Message.Content != "" {
			if ttft == 0 {
				ttft = time.Since(startTime)
			}
			ch <- StreamEvent{
				Type:      EventTextDelta,
				Text:      chunk.Message.Content,
				ModelUsed: model,
				TtftMS:    float64(ttft.Milliseconds()),
			}
		}

		for i, tc := range chunk.Message.ToolCalls {
			emitOllamaToolCall(ch, tc, i, model, startTime)
		}

		if chunk.Done {
			if chunk.PromptEvalCount > 0 || chunk.EvalCount > 0 {
				ch <- StreamEvent{
					Type:         EventUsage,
					InputTokens:  chunk.PromptEvalCount,
					OutputTokens: chunk.EvalCount,
					Cost:         0,
					DurationMS:   float64(time.Since(startTime).Milliseconds()),
					ModelUsed:    model,
				}
			}

			finish := chunk.DoneReason
			if finish == "" {
				finish = "stop"
			}
			if len(chunk.Message.ToolCalls) > 0 && finish == "stop" {
				finish = "tool_calls"
			}

			ch <- StreamEvent{
				Type:         EventFinish,
				FinishReason: finish,
				DurationMS:   float64(time.Since(startTime).Milliseconds()),
				ModelUsed:    model,
			}
			break
		}
	}
}

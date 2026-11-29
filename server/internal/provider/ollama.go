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

type ollamaMessage struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

type ollamaChatRequest struct {
	Model    string          `json:"model"`
	Messages []ollamaMessage `json:"messages"`
	Stream   bool            `json:"stream"`
	Options  map[string]any  `json:"options,omitempty"`
}

type ollamaChatChunk struct {
	Message struct {
		Role    string `json:"role"`
		Content string `json:"content"`
	} `json:"message"`
	Done bool `json:"done"`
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

	var messages []ollamaMessage
	for _, msg := range req.Messages {
		switch msg.Role {
		case "system", "user", "assistant":
			text := msg.Content
			for _, cp := range msg.ContentParts {
				if cp.Type == "text" {
					text += cp.Text
				}
			}
			if text != "" {
				messages = append(messages, ollamaMessage{Role: msg.Role, Content: text})
			}
		}
	}

	body, err := json.Marshal(ollamaChatRequest{
		Model:    model,
		Messages: messages,
		Stream:   true,
	})
	if err != nil {
		return nil, err
	}

	httpReq, err := http.NewRequestWithContext(ctx, "POST", baseURL+"/api/chat", bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	httpReq.Header.Set("Content-Type", "application/json")

	resp, err := http.DefaultClient.Do(httpReq)
	if err != nil {
		return nil, &ProviderError{
			Provider: ollamaProviderID,
			Category: ErrCategoryNetwork,
			Message:  fmt.Sprintf("Cannot connect to Ollama at %s — is it running?", baseURL),
		}
	}

	if resp.StatusCode != http.StatusOK {
		bodyBytes, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		return nil, &ProviderError{
			Provider: ollamaProviderID,
			Category: ErrCategoryAPI,
			Message:  fmt.Sprintf("Ollama error %d: %s", resp.StatusCode, string(bodyBytes)),
		}
	}

	ch := make(chan StreamEvent, 64)
	go consumeOllamaStream(resp.Body, ch)
	return &CompletionStream{Events: ch}, nil
}

// consumeOllamaStream reads Ollama NDJSON stream and sends StreamEvents.
func consumeOllamaStream(body io.ReadCloser, ch chan<- StreamEvent) {
	defer close(ch)
	defer body.Close()

	scanner := bufio.NewScanner(body)
	for scanner.Scan() {
		var chunk ollamaChatChunk
		if err := json.Unmarshal(scanner.Bytes(), &chunk); err != nil {
			continue
		}

		if chunk.Message.Content != "" {
			ch <- StreamEvent{Type: EventTextDelta, Text: chunk.Message.Content}
		}

		if chunk.Done {
			ch <- StreamEvent{Type: EventFinish, FinishReason: "stop"}
			break
		}
	}
}

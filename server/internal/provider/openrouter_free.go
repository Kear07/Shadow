package provider

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"
)

const (
	openRouterFreeProviderID   = "openrouter_free"
	openRouterFreeProviderName = "OpenRouter (Free Tier)"
	openRouterBaseURL          = "https://openrouter.ai/api/v1"
	openRouterModelsURL        = "https://openrouter.ai/api/v1/models"
	openRouterCacheTTL         = 10 * time.Minute
)

// OpenRouterFreeProvider implements Provider strictly for `:free` models on OpenRouter.
type OpenRouterFreeProvider struct {
	mu           sync.RWMutex
	apiKey       string
	httpClient   *http.Client
	cachedModels []Model
	cacheExpiry  time.Time
}

// NewOpenRouterFreeProvider creates an OpenRouter free-only provider.
func NewOpenRouterFreeProvider(apiKey string) *OpenRouterFreeProvider {
	return &OpenRouterFreeProvider{
		apiKey: strings.TrimSpace(apiKey),
		httpClient: &http.Client{
			Timeout: 90 * time.Second,
		},
	}
}

// UpdateKey updates the OpenRouter API key at runtime and clears the model cache.
func (p *OpenRouterFreeProvider) UpdateKey(key string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.apiKey = strings.TrimSpace(key)
	p.cachedModels = nil
	p.cacheExpiry = time.Time{}
}

func (p *OpenRouterFreeProvider) ID() string   { return openRouterFreeProviderID }
func (p *OpenRouterFreeProvider) Name() string { return openRouterFreeProviderName }

type openRouterModelsResponse struct {
	Data []struct {
		ID            string `json:"id"`
		Name          string `json:"name"`
		ContextLength int    `json:"context_length"`
		Pricing       struct {
			Prompt     string `json:"prompt"`
			Completion string `json:"completion"`
		} `json:"pricing"`
		TopProvider struct {
			MaxCompletionTokens int `json:"max_completion_tokens"`
		} `json:"top_provider"`
	} `json:"data"`
}

func isFreeOpenRouterModel(id, promptPrice, completionPrice string) bool {
	if strings.HasSuffix(id, ":free") {
		return true
	}
	return (promptPrice == "0" || promptPrice == "0.0") && (completionPrice == "0" || completionPrice == "0.0")
}

// Models returns only verified zero-cost (`:free`) models available on OpenRouter.
func (p *OpenRouterFreeProvider) Models() []Model {
	p.mu.RLock()
	if len(p.cachedModels) > 0 && time.Now().Before(p.cacheExpiry) {
		cached := p.cachedModels
		p.mu.RUnlock()
		return cached
	}
	apiKey := p.apiKey
	p.mu.RUnlock()

	ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
	defer cancel()

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, openRouterModelsURL, nil)
	if err != nil {
		return nil
	}
	if apiKey != "" {
		req.Header.Set("Authorization", "Bearer "+apiKey)
	}

	resp, err := p.httpClient.Do(req)
	if err != nil {
		slog.Debug("openrouter_free: failed to fetch models", "err", err)
		return nil
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		slog.Debug("openrouter_free: non-200 models response", "status", resp.StatusCode)
		return nil
	}

	var parsed openRouterModelsResponse
	if err := json.NewDecoder(resp.Body).Decode(&parsed); err != nil {
		slog.Debug("openrouter_free: failed to decode models", "err", err)
		return nil
	}

	models := make([]Model, 0, len(parsed.Data))
	for _, item := range parsed.Data {
		if !isFreeOpenRouterModel(item.ID, item.Pricing.Prompt, item.Pricing.Completion) {
			continue
		}
		ctxLen := item.ContextLength
		if ctxLen <= 0 {
			ctxLen = 32768
		}
		outLen := item.TopProvider.MaxCompletionTokens
		if outLen <= 0 {
			outLen = 4096
		}
		name := item.Name
		if name == "" {
			name = item.ID
		}
		models = append(models, Model{
			ID:       item.ID,
			Name:     name + " [FREE]",
			Provider: openRouterFreeProviderID,
			Status:   "active",
			Limit: &ModelLimit{
				Context: ctxLen,
				Output:  outLen,
			},
		})
	}

	p.mu.Lock()
	p.cachedModels = models
	p.cacheExpiry = time.Now().Add(openRouterCacheTTL)
	p.mu.Unlock()

	slog.Info("openrouter_free: models refreshed", "freeCount", len(models))
	return models
}

type openRouterChatRequest struct {
	Model       string    `json:"model"`
	Messages    []Message `json:"messages"`
	Stream      bool      `json:"stream"`
	Temperature *float64  `json:"temperature,omitempty"`
}

type openRouterStreamChunk struct {
	Choices []struct {
		Delta struct {
			Content   string `json:"content"`
			Reasoning string `json:"reasoning"`
		} `json:"delta"`
		FinishReason *string `json:"finish_reason"`
	} `json:"choices"`
	Usage *struct {
		PromptTokens     int `json:"prompt_tokens"`
		CompletionTokens int `json:"completion_tokens"`
		TotalTokens      int `json:"total_tokens"`
	} `json:"usage,omitempty"`
}

// Complete streams a completion strictly for `:free` models so no paid tokens can ever be spent.
func (p *OpenRouterFreeProvider) Complete(ctx context.Context, req CompletionRequest) (*CompletionStream, error) {
	p.mu.RLock()
	apiKey := p.apiKey
	p.mu.RUnlock()

	if apiKey == "" {
		return nil, errors.New("openrouter_free: API key not configured")
	}

	modelID := strings.TrimSpace(req.Model)
	if modelID == "" {
		return nil, errors.New("openrouter_free: model is required")
	}
	if !strings.HasSuffix(modelID, ":free") {
		return nil, fmt.Errorf("openrouter_free: blocked non-free model %q (only :free models are allowed)", modelID)
	}

	var temp *float64
	switch strings.ToLower(strings.TrimSpace(req.Variant)) {
	case "low":
		v := 0.2
		temp = &v
	case "high":
		v := 0.85
		temp = &v
	}

	payload := openRouterChatRequest{
		Model:       modelID,
		Messages:    req.Messages,
		Stream:      true,
		Temperature: temp,
	}

	bodyBytes, err := json.Marshal(payload)
	if err != nil {
		return nil, err
	}

	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, openRouterBaseURL+"/chat/completions", bytes.NewReader(bodyBytes))
	if err != nil {
		return nil, err
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("Authorization", "Bearer "+apiKey)
	httpReq.Header.Set("HTTP-Referer", "https://github.com/Kear07/shadow")
	httpReq.Header.Set("X-Title", "Shadow Godmode")

	ch := make(chan StreamEvent, 32)
	startTime := time.Now()

	go func() {
		defer close(ch)

		resp, err := p.httpClient.Do(httpReq)
		if err != nil {
			ch <- StreamEvent{Type: EventError, Error: err, ModelUsed: modelID}
			return
		}
		defer resp.Body.Close()

		if resp.StatusCode < 200 || resp.StatusCode >= 300 {
			errBody, _ := io.ReadAll(io.LimitReader(resp.Body, 2048))
			ch <- StreamEvent{
				Type:      EventError,
				Error:     fmt.Errorf("openrouter_free: HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(errBody))),
				ModelUsed: modelID,
			}
			return
		}

		var ttft time.Duration
		scanner := bufio.NewScanner(resp.Body)
		scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)

		for scanner.Scan() {
			line := strings.TrimSpace(scanner.Text())
			if line == "" || !strings.HasPrefix(line, "data:") {
				continue
			}
			data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
			if data == "[DONE]" {
				break
			}

			var chunk openRouterStreamChunk
			if err := json.Unmarshal([]byte(data), &chunk); err != nil {
				continue
			}

			for _, choice := range chunk.Choices {
				if choice.Delta.Reasoning != "" {
					if ttft == 0 {
						ttft = time.Since(startTime)
					}
					ch <- StreamEvent{
						Type:      EventReasoning,
						Text:      choice.Delta.Reasoning,
						ModelUsed: modelID,
					}
				}
				if choice.Delta.Content != "" {
					if ttft == 0 {
						ttft = time.Since(startTime)
					}
					ch <- StreamEvent{
						Type:      EventTextDelta,
						Text:      choice.Delta.Content,
						ModelUsed: modelID,
						TtftMS:    float64(ttft.Milliseconds()),
					}
				}
				if choice.FinishReason != nil && *choice.FinishReason != "" {
					ch <- StreamEvent{
						Type:         EventFinish,
						FinishReason: *choice.FinishReason,
						DurationMS:   float64(time.Since(startTime).Milliseconds()),
						ModelUsed:    modelID,
					}
				}
			}

			if chunk.Usage != nil {
				ch <- StreamEvent{
					Type:         EventUsage,
					InputTokens:  chunk.Usage.PromptTokens,
					OutputTokens: chunk.Usage.CompletionTokens,
					Cost:         0,
					DurationMS:   float64(time.Since(startTime).Milliseconds()),
					ModelUsed:    modelID,
				}
			}
		}

		if err := scanner.Err(); err != nil && ctx.Err() == nil {
			ch <- StreamEvent{Type: EventError, Error: err, ModelUsed: modelID}
		}
	}()

	return &CompletionStream{Events: ch}, nil
}
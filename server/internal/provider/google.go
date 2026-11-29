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
	"os"
	"sync"
)

const (
	googleProviderID   = "google"
	googleProviderName = "Google Gemini"
	googleAPIBase      = "https://generativelanguage.googleapis.com/v1beta"
)

var googleThinkingVariants = map[string]any{"low": true, "medium": true, "high": true}

var googleModels = []Model{
	{ID: "gemini-2.5-pro-preview-05-06", Name: "Gemini 2.5 Pro", Provider: googleProviderID, Status: "active",
		Limit: &ModelLimit{Context: 1048576, Output: 65536}, Variants: googleThinkingVariants},
	{ID: "gemini-2.5-flash-preview-04-17", Name: "Gemini 2.5 Flash", Provider: googleProviderID, Status: "active",
		Limit: &ModelLimit{Context: 1048576, Output: 65536}, Variants: googleThinkingVariants},
	{ID: "gemini-2.0-flash", Name: "Gemini 2.0 Flash", Provider: googleProviderID, Status: "active",
		Limit: &ModelLimit{Context: 1048576, Output: 8192}},
	{ID: "gemini-2.0-flash-lite", Name: "Gemini 2.0 Flash Lite", Provider: googleProviderID, Status: "active",
		Limit: &ModelLimit{Context: 1048576, Output: 8192}},
	{ID: "gemini-1.5-pro", Name: "Gemini 1.5 Pro", Provider: googleProviderID, Status: "active",
		Limit: &ModelLimit{Context: 2097152, Output: 8192}},
	{ID: "gemini-1.5-flash", Name: "Gemini 1.5 Flash", Provider: googleProviderID, Status: "active",
		Limit: &ModelLimit{Context: 1048576, Output: 8192}},
}

// GoogleProvider implements Provider for the Google Gemini API.
type GoogleProvider struct {
	mu     sync.Mutex
	apiKey string
}

// NewGoogleProvider creates a Google Gemini provider.
// Reads the API key from GOOGLE_API_KEY or GEMINI_API_KEY environment variable.
func NewGoogleProvider(key ...string) *GoogleProvider {
	apiKey := os.Getenv("GOOGLE_API_KEY")
	if apiKey == "" {
		apiKey = os.Getenv("GEMINI_API_KEY")
	}
	if len(key) > 0 && key[0] != "" {
		apiKey = key[0]
	}
	if apiKey != "" {
		slog.Info("google provider initialized")
	} else {
		slog.Info("google provider registered (no key yet — configure in Settings → Providers)")
	}
	return &GoogleProvider{apiKey: apiKey}
}

// UpdateKey updates the Google API key at runtime.
func (p *GoogleProvider) UpdateKey(key string) {
	p.mu.Lock()
	p.apiKey = key
	p.mu.Unlock()
	slog.Info("google: API key updated")
}

func (p *GoogleProvider) ID() string      { return googleProviderID }
func (p *GoogleProvider) Name() string    { return googleProviderName }
func (p *GoogleProvider) Models() []Model { return googleModels }

// ── Gemini REST API types ─────────────────────────────────────────────────

type geminiRequest struct {
	Contents         []geminiContent        `json:"contents"`
	SystemInstruction *geminiContent        `json:"systemInstruction,omitempty"`
	GenerationConfig  *geminiGenerationConfig `json:"generationConfig,omitempty"`
	Tools            []geminiTool           `json:"tools,omitempty"`
}

type geminiContent struct {
	Role  string       `json:"role,omitempty"`
	Parts []geminiPart `json:"parts"`
}

type geminiPart struct {
	Text         string        `json:"text,omitempty"`
	FunctionCall *geminiFnCall `json:"functionCall,omitempty"`
	FunctionResponse *geminiFnResp `json:"functionResponse,omitempty"`
}

type geminiFnCall struct {
	Name string         `json:"name"`
	Args map[string]any `json:"args,omitempty"`
}

type geminiFnResp struct {
	Name     string         `json:"name"`
	Response map[string]any `json:"response"`
}

type geminiGenerationConfig struct {
	MaxOutputTokens int     `json:"maxOutputTokens,omitempty"`
	Temperature     float64 `json:"temperature,omitempty"`
	ThinkingConfig  *geminiThinkingConfig `json:"thinkingConfig,omitempty"`
}

type geminiThinkingConfig struct {
	ThinkingBudget int `json:"thinkingBudget,omitempty"`
}

type geminiTool struct {
	FunctionDeclarations []geminiFunctionDeclaration `json:"functionDeclarations"`
}

type geminiFunctionDeclaration struct {
	Name        string         `json:"name"`
	Description string         `json:"description"`
	Parameters  map[string]any `json:"parameters,omitempty"`
}

// Gemini SSE stream event types.
type geminiStreamEvent struct {
	Candidates []geminiCandidate `json:"candidates"`
	UsageMetadata *geminiUsage   `json:"usageMetadata,omitempty"`
}

type geminiCandidate struct {
	Content      *geminiContent `json:"content"`
	FinishReason string         `json:"finishReason"`
}

type geminiUsage struct {
	PromptTokenCount     int `json:"promptTokenCount"`
	CandidatesTokenCount int `json:"candidatesTokenCount"`
	TotalTokenCount      int `json:"totalTokenCount"`
}

// stripUnsupportedKeys removes fields that Gemini doesn't support in tool
// parameter schemas (e.g. "additionalProperties"). Operates recursively on
// nested "properties" objects.
func stripUnsupportedKeys(schema map[string]any) map[string]any {
	out := make(map[string]any, len(schema))
	for k, v := range schema {
		if k == "additionalProperties" {
			continue
		}
		if k == "properties" {
			if props, ok := v.(map[string]any); ok {
				cleaned := make(map[string]any, len(props))
				for pk, pv := range props {
					if pm, ok := pv.(map[string]any); ok {
						cleaned[pk] = stripUnsupportedKeys(pm)
					} else {
						cleaned[pk] = pv
					}
				}
				out[k] = cleaned
				continue
			}
		}
		if k == "items" {
			if items, ok := v.(map[string]any); ok {
				out[k] = stripUnsupportedKeys(items)
				continue
			}
		}
		out[k] = v
	}
	return out
}

// Complete starts a streaming chat completion via Google Gemini API.
func (p *GoogleProvider) Complete(ctx context.Context, req CompletionRequest) (*CompletionStream, error) {
	p.mu.Lock()
	apiKey := p.apiKey
	p.mu.Unlock()

	if apiKey == "" {
		return nil, &ProviderError{
			Provider: googleProviderID,
			Category: ErrCategoryNotConfigured,
			Message:  "Google API key not configured — add it in Settings → Providers",
		}
	}

	model := req.Model
	if model == "" {
		model = googleModels[0].ID
	}

	// Build Gemini request.
	gemReq := geminiRequest{}

	// Build contents from messages
	// System messages → systemInstruction, others → contents
	for _, msg := range req.Messages {
		switch msg.Role {
		case "system":
			if gemReq.SystemInstruction == nil {
				gemReq.SystemInstruction = &geminiContent{}
			}
			gemReq.SystemInstruction.Parts = append(gemReq.SystemInstruction.Parts, geminiPart{Text: msg.Content})
		case "user", "assistant":
			role := "user"
			if msg.Role == "assistant" {
				role = "model"
			}
			gcontent := geminiContent{Role: role}
			if msg.Content != "" {
				gcontent.Parts = append(gcontent.Parts, geminiPart{Text: msg.Content})
			}
			for _, cp := range msg.ContentParts {
				if cp.Type == "text" {
					gcontent.Parts = append(gcontent.Parts, geminiPart{Text: cp.Text})
				}
			}
			if len(gcontent.Parts) > 0 {
				gemReq.Contents = append(gemReq.Contents, gcontent)
			}
		}
	}

	// Tools (OpenAI function format: {"type":"function","function":{...}})
	if len(req.Tools) > 0 {
		var fns []geminiFunctionDeclaration
		for _, t := range req.Tools {
			fnMap, _ := t["function"].(map[string]any)
			if fnMap == nil {
				continue
			}
			fn := geminiFunctionDeclaration{
				Name:        fmt.Sprint(fnMap["name"]),
				Description: fmt.Sprint(fnMap["description"]),
			}
			if params, ok := fnMap["parameters"].(map[string]any); ok {
			fn.Parameters = stripUnsupportedKeys(params)
			}
			fns = append(fns, fn)
		}
		if len(fns) > 0 {
			gemReq.Tools = []geminiTool{{FunctionDeclarations: fns}}
		}
	}

	// Generation config
	gemReq.GenerationConfig = &geminiGenerationConfig{}

	body, err := json.Marshal(gemReq)
	if err != nil {
		return nil, fmt.Errorf("marshal request: %w", err)
	}

	url := fmt.Sprintf("%s/models/%s:streamGenerateContent?key=%s&alt=sse",
		googleAPIBase, model, apiKey)

	httpReq, err := http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	httpReq.Header.Set("Content-Type", "application/json")

	resp, err := http.DefaultClient.Do(httpReq)
	if err != nil {
		return nil, fmt.Errorf("HTTP request: %w", err)
	}

	if resp.StatusCode != http.StatusOK {
		bodyBytes, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		category, retryable := ClassifyHTTPStatus(resp.StatusCode)
		if category == ErrCategoryUnknown {
			category = ErrCategoryAPI
		}
		return nil, &ProviderError{
			Provider:   googleProviderID,
			Category:   category,
			StatusCode: resp.StatusCode,
			Retryable:  retryable,
			Message:    fmt.Sprintf("Gemini API error %d: %s", resp.StatusCode, string(bodyBytes)),
		}
	}

	ch := make(chan StreamEvent, 64)
	go consumeGeminiStream(resp.Body, ch)
	return &CompletionStream{Events: ch}, nil
}

// consumeGeminiStream reads Gemini SSE events and sends StreamEvents.
func consumeGeminiStream(body io.ReadCloser, ch chan<- StreamEvent) {
	defer close(ch)
	defer body.Close()

	scanner := bufio.NewScanner(body)
	for scanner.Scan() {
		line := scanner.Text()
		if !bytes.HasPrefix([]byte(line), []byte("data: ")) {
			continue
		}
		data := line[6:]
		if data == "[DONE]" {
			break
		}

		var event geminiStreamEvent
		if err := json.Unmarshal([]byte(data), &event); err != nil {
			continue
		}

		for _, candidate := range event.Candidates {
			if candidate.Content == nil {
				continue
			}
			for _, part := range candidate.Content.Parts {
				if part.Text != "" {
					ch <- StreamEvent{Type: EventTextDelta, Text: part.Text}
				}
				if part.FunctionCall != nil {
					argsJSON, _ := json.Marshal(part.FunctionCall.Args)
					ch <- StreamEvent{
						Type:       EventToolCallStart,
						ToolCallID: part.FunctionCall.Name,
						ToolName:   part.FunctionCall.Name,
						ToolArgs:   string(argsJSON),
					}
					ch <- StreamEvent{
						Type:         EventToolCallDone,
						ToolCallID:   part.FunctionCall.Name,
						FinishReason: "tool_calls",
					}
				}
			}
			if candidate.FinishReason == "STOP" {
				ch <- StreamEvent{Type: EventFinish, FinishReason: "stop"}
			}
		}

		if event.UsageMetadata != nil {
			ch <- StreamEvent{
				Type:         EventUsage,
				InputTokens:  event.UsageMetadata.PromptTokenCount,
				OutputTokens: event.UsageMetadata.CandidatesTokenCount,
			}
		}
	}
}

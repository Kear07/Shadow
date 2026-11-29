package provider

import (
	"context"
	"encoding/json"
	"log/slog"
	"os"
	"sync"

	"github.com/openai/openai-go"
	"github.com/openai/openai-go/option"
	"github.com/openai/openai-go/packages/ssestream"
	"github.com/openai/openai-go/shared"
)

const (
	openaiProviderID   = "openai"
	openaiProviderName = "OpenAI"
	openaiAPIBase      = "https://api.openai.com/v1"
)

var openaiModels = []Model{
	{ID: modelGPT4o, Name: "GPT-4o", Provider: openaiProviderID, Status: "active",
		Limit: &ModelLimit{Context: 128000, Output: 16384}},
	{ID: "gpt-4o-mini", Name: "GPT-4o Mini", Provider: openaiProviderID, Status: "active",
		Limit: &ModelLimit{Context: 128000, Output: 16384}},
	{ID: "gpt-4.1", Name: "GPT-4.1", Provider: openaiProviderID, Status: "active",
		Limit: &ModelLimit{Context: 128000, Output: 32768}},
	{ID: "gpt-4.1-mini", Name: "GPT-4.1 Mini", Provider: openaiProviderID, Status: "active",
		Limit: &ModelLimit{Context: 128000, Output: 32768}},
	{ID: "o3", Name: "o3", Provider: openaiProviderID, Status: "active",
		Limit: &ModelLimit{Context: 200000, Output: 100000}},
	{ID: "o3-mini", Name: "o3 Mini", Provider: openaiProviderID, Status: "active",
		Limit: &ModelLimit{Context: 200000, Output: 100000}},
	{ID: "o4-mini", Name: "o4 Mini", Provider: openaiProviderID, Status: "active",
		Limit: &ModelLimit{Context: 200000, Output: 100000}},
}

// OpenAIProvider implements Provider for direct OpenAI API access.
type OpenAIProvider struct {
	mu     sync.Mutex
	apiKey string
}

// NewOpenAIProvider creates an OpenAI provider.
// Reads the API key from OPENAI_API_KEY environment variable.
// Creates the provider even without a key — configure via Settings → Providers.
func NewOpenAIProvider(key ...string) *OpenAIProvider {
	apiKey := os.Getenv("OPENAI_API_KEY")
	if len(key) > 0 && key[0] != "" {
		apiKey = key[0]
	}
	if apiKey != "" {
		slog.Info("openai provider initialized")
	} else {
		slog.Info("openai provider registered (no key yet — configure in Settings → Providers)")
	}
	return &OpenAIProvider{apiKey: apiKey}
}

// UpdateKey updates the OpenAI API key at runtime (e.g. when saved via Settings).
func (p *OpenAIProvider) UpdateKey(key string) {
	p.mu.Lock()
	p.apiKey = key
	p.mu.Unlock()
	slog.Info("openai: API key updated")
}

func (p *OpenAIProvider) ID() string      { return openaiProviderID }
func (p *OpenAIProvider) Name() string    { return openaiProviderName }
func (p *OpenAIProvider) Models() []Model { return openaiModels }

// Complete starts a streaming chat completion via OpenAI API.
func (p *OpenAIProvider) Complete(ctx context.Context, req CompletionRequest) (*CompletionStream, error) {
	p.mu.Lock()
	apiKey := p.apiKey
	p.mu.Unlock()
	if apiKey == "" {
		return nil, &ProviderError{
			Provider: openaiProviderID,
			Category: ErrCategoryNotConfigured,
			Message:  "OpenAI API key not configured — add it in Settings → Providers",
		}
	}
	_ = apiKey // used below via p.apiKey (already locked)

	client := openai.NewClient(
		option.WithBaseURL(openaiAPIBase),
		option.WithAPIKey(p.apiKey),
	)

	model := req.Model
	if model == "" {
		model = modelGPT4o
	}

	params := openai.ChatCompletionNewParams{
		Model:    model,
		Messages: buildMessages(req.Messages),
		StreamOptions: openai.ChatCompletionStreamOptionsParam{
			IncludeUsage: openai.Bool(true),
		},
	}

	if len(req.Tools) > 0 {
		params.Tools = buildTools(req.Tools)
	}

	stream := client.Chat.Completions.NewStreaming(ctx, params)

	ch := make(chan StreamEvent, 64)
	go consumeOpenAIStream(stream, ch)

	return &CompletionStream{Events: ch}, nil
}

// consumeOpenAIStream reads the openai-go stream and translates to StreamEvents.
// Same logic as CopilotProvider since they use the same SDK.
func consumeOpenAIStream(stream *ssestream.Stream[openai.ChatCompletionChunk], ch chan<- StreamEvent) {
	defer close(ch)

	type pendingToolCall struct {
		id      string
		name    string
		args    string
		started bool
	}
	pending := make(map[int64]*pendingToolCall)

	for stream.Next() {
		chunk := stream.Current()

		// Extract usage data (sent as a final chunk with include_usage: true).
		if chunk.Usage.TotalTokens > 0 {
			reasoning := int(chunk.Usage.CompletionTokensDetails.ReasoningTokens)
			ch <- StreamEvent{
				Type:            EventUsage,
				InputTokens:     int(chunk.Usage.PromptTokens),
				OutputTokens:    int(chunk.Usage.CompletionTokens),
				ReasoningTokens: reasoning,
			}
		}

		if len(chunk.Choices) == 0 {
			continue
		}
		choice := chunk.Choices[0]

		if choice.Delta.Content != "" {
			ch <- StreamEvent{Type: EventTextDelta, Text: choice.Delta.Content}
		}

		for _, tc := range choice.Delta.ToolCalls {
			idx := tc.Index
			ptc, exists := pending[idx]
			if !exists {
				ptc = &pendingToolCall{}
				pending[idx] = ptc
			}

			if tc.ID != "" {
				ptc.id = tc.ID
			}
			if tc.Function.Name != "" {
				ptc.name += tc.Function.Name
				if !ptc.started {
					ptc.started = true
					ch <- StreamEvent{Type: EventToolCallStart, ToolCallID: ptc.id, ToolName: ptc.name}
				}
			}

			if tc.Function.Arguments != "" {
				ptc.args += tc.Function.Arguments
				ch <- StreamEvent{Type: EventToolCallDelta, ToolCallID: ptc.id, ToolName: ptc.name, ToolArgs: tc.Function.Arguments}
			}
		}

		if choice.FinishReason != "" {
			for _, ptc := range pending {
				slog.Debug("[diag:provider:openai] emitting DONE",
					"toolCallID", ptc.id,
					"toolName", ptc.name,
					"argsLen", len(ptc.args),
					"argsEmpty", ptc.args == "",
				)
				ch <- StreamEvent{Type: EventToolCallDone, ToolCallID: ptc.id, ToolName: ptc.name, ToolArgs: ptc.args}
			}
			ch <- StreamEvent{Type: EventFinish, FinishReason: choice.FinishReason}
		}
	}

	if err := stream.Err(); err != nil {
		ch <- StreamEvent{Type: EventError, Error: NewStreamError(openaiProviderID, err)}
	}
}

// errNoAPIKey creates a formatted error for missing API key.
func errNoAPIKey(envVar string) error {
	return &noAPIKeyError{envVar: envVar}
}

type noAPIKeyError struct {
	envVar string
}

func (e *noAPIKeyError) Error() string {
	return e.envVar + " not set"
}

// jsonRawToMapSafe converts raw JSON to map, used by buildTools.
// Reuses the existing jsonRawToMap from copilot.go.
var _ = json.Unmarshal // ensure json is used

// buildMessages converts our Message slice to the openai-go SDK format.
func buildMessages(msgs []Message) []openai.ChatCompletionMessageParamUnion {
	out := make([]openai.ChatCompletionMessageParamUnion, 0, len(msgs))
	for _, m := range msgs {
		switch m.Role {
		case roleSystem:
			out = append(out, openai.SystemMessage(m.Content))
		case "user":
			out = append(out, openai.UserMessage(m.Content))
		case roleAssistant:
			if len(m.ToolCalls) > 0 {
				toolCalls := make([]openai.ChatCompletionMessageToolCallParam, len(m.ToolCalls))
				for i, tc := range m.ToolCalls {
					toolCalls[i] = openai.ChatCompletionMessageToolCallParam{
						ID: tc.ID,
						Function: openai.ChatCompletionMessageToolCallFunctionParam{
							Name:      tc.Function.Name,
							Arguments: tc.Function.Arguments,
						},
					}
				}
				out = append(out, openai.ChatCompletionMessageParamUnion{
					OfAssistant: &openai.ChatCompletionAssistantMessageParam{
						Content:   openai.ChatCompletionAssistantMessageParamContentUnion{OfString: openai.String(m.Content)},
						ToolCalls: toolCalls,
					},
				})
			} else {
				out = append(out, openai.AssistantMessage(m.Content))
			}
		case "tool":
			out = append(out, openai.ToolMessage(m.Content, m.ToolCallID))
		}
	}
	return out
}

// buildTools converts our generic tool definitions to the openai-go SDK format.
func buildTools(tools []map[string]any) []openai.ChatCompletionToolParam {
	out := make([]openai.ChatCompletionToolParam, 0, len(tools))
	for _, t := range tools {
		fn, ok := t["function"].(map[string]any)
		if !ok {
			continue
		}
		name, _ := fn["name"].(string)
		desc, _ := fn["description"].(string)

		tool := openai.ChatCompletionToolParam{
			Function: shared.FunctionDefinitionParam{
				Name:        name,
				Description: openai.String(desc),
			},
		}

		if params, ok := fn["parameters"]; ok {
			raw, err := json.Marshal(params)
			if err == nil {
				var m map[string]any
				json.Unmarshal(raw, &m)
				tool.Function.Parameters = shared.FunctionParameters(m)
			}
		}

		out = append(out, tool)
	}
	return out
}

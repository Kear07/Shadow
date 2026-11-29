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
	"time"
)

// ---------------------------------------------------------------------------
// OpenAI-compatible request types for the chat completion API.
// ---------------------------------------------------------------------------

// openaiRequest is the JSON body for the chat completion API.
type openaiRequest struct {
	Model           string            `json:"model"`
	Messages        []openaiMessage   `json:"messages"`
	Tools           []openaiTool      `json:"tools,omitempty"`
	Stream          bool              `json:"stream"`
	StreamOptions   *openaiStreamOpts `json:"stream_options,omitempty"`
	ReasoningEffort string            `json:"reasoning_effort,omitempty"` // "low", "medium", "high"
}

type openaiMessage struct {
	Role       string              `json:"role"`
	Content    any                 `json:"content,omitempty"` // string or null
	ToolCalls  []openaiToolCallMsg `json:"tool_calls,omitempty"`
	ToolCallID string              `json:"tool_call_id,omitempty"`
	Name       string              `json:"name,omitempty"` // required for role="tool"
}

type openaiToolCallMsg struct {
	ID       string                    `json:"id"`
	Type     string                    `json:"type"`
	Function openaiToolCallMsgFunction `json:"function"`
}

type openaiToolCallMsgFunction struct {
	Name      string `json:"name"`
	Arguments string `json:"arguments"`
}

type openaiTool struct {
	Type     string         `json:"type"`
	Function openaiFunction `json:"function"`
}

type openaiFunction struct {
	Name        string         `json:"name"`
	Description string         `json:"description,omitempty"`
	Parameters  map[string]any `json:"parameters,omitempty"`
}

type openaiStreamOpts struct {
	IncludeUsage bool `json:"include_usage"`
}

// ---------------------------------------------------------------------------
// SSE chunk types for parsing the streaming response.
// ---------------------------------------------------------------------------

type sseChunk struct {
	Choices []sseChoice `json:"choices"`
	Usage   *sseUsage   `json:"usage,omitempty"`
}

type sseUsage struct {
	PromptTokens            int              `json:"prompt_tokens"`
	CompletionTokens        int              `json:"completion_tokens"`
	TotalTokens             int              `json:"total_tokens"`
	CompletionTokensDetails *sseUsageDetails `json:"completion_tokens_details,omitempty"`
}

type sseUsageDetails struct {
	ReasoningTokens int `json:"reasoning_tokens"`
}

type sseChoice struct {
	Delta        sseDelta `json:"delta"`
	FinishReason string   `json:"finish_reason"`
}

type sseDelta struct {
	Content       string             `json:"content"`
	ReasoningText string             `json:"reasoning_text"` // Copilot API uses reasoning_text (not reasoning_content)
	Refusal       string             `json:"refusal"`
	ToolCalls     []sseToolCallDelta `json:"tool_calls"`
}

type sseToolCallDelta struct {
	Index    int64               `json:"index"`
	ID       string              `json:"id"`
	Function sseToolCallFunction `json:"function"`
}

type sseToolCallFunction struct {
	Name      string `json:"name"`
	Arguments string `json:"arguments"`
}

// ---------------------------------------------------------------------------
// idleTimeoutReader — prevents hanging when the API stops sending data.
// ---------------------------------------------------------------------------

// idleTimeoutReader wraps an io.Reader and returns an error if no data is
// received within the timeout duration. This prevents the SSE stream consumer
// from hanging indefinitely if the Copilot API stops sending data without
// sending [DONE].
type idleTimeoutReader struct {
	r       io.Reader
	timeout time.Duration
}

func (itr *idleTimeoutReader) Read(p []byte) (int, error) {
	type result struct {
		n   int
		err error
	}
	ch := make(chan result, 1)
	go func() {
		n, err := itr.r.Read(p)
		ch <- result{n, err}
	}()

	select {
	case res := <-ch:
		return res.n, res.err
	case <-time.After(itr.timeout):
		return 0, fmt.Errorf("copilot: stream idle timeout (%s without data)", itr.timeout)
	}
}

// ---------------------------------------------------------------------------
// completeChatCompletions — /chat/completions streaming logic.
// ---------------------------------------------------------------------------

// completeChatCompletions builds and sends a streaming chat completion request
// to the Copilot /chat/completions endpoint. Returns a CompletionStream whose
// Events channel emits StreamEvents as they arrive from the SSE response.
func (p *GitHubCopilotProvider) completeChatCompletions(ctx context.Context, req CompletionRequest, token, model string) (*CompletionStream, error) {
	// Build the request body.
	body := openaiRequest{
		Model:           model,
		Stream:          true,
		StreamOptions:   &openaiStreamOpts{IncludeUsage: true},
		ReasoningEffort: req.Variant, // "low", "medium", "high", or "" (omitted)
	}

	// Convert messages.
	for _, m := range req.Messages {
		msg := openaiMessage{
			Role:       m.Role,
			ToolCallID: m.ToolCallID,
			Name:       m.Name,
		}
		// Multipart content (text + images) takes precedence over plain string.
		if len(m.ContentParts) > 0 {
			msg.Content = m.ContentParts // array of {type, text?, image_url?}
		} else if m.Content != "" {
			msg.Content = m.Content
		}
		// For assistant messages with tool_calls but no text content,
		// we must NOT send content at all (omitempty handles this since
		// Content is `any` and nil means omit). But if Content was set
		// to empty string, we need to keep it nil.
		if m.Role == "assistant" && m.Content == "" && len(m.ContentParts) == 0 && len(m.ToolCalls) > 0 {
			msg.Content = nil
		}
		for _, tc := range m.ToolCalls {
			msg.ToolCalls = append(msg.ToolCalls, openaiToolCallMsg{
				ID:   tc.ID,
				Type: "function",
				Function: openaiToolCallMsgFunction{
					Name:      tc.Function.Name,
					Arguments: tc.Function.Arguments,
				},
			})
		}
		body.Messages = append(body.Messages, msg)
	}

	// Convert tools.
	for _, t := range req.Tools {
		fn, ok := t["function"].(map[string]any)
		if !ok {
			continue
		}
		name, _ := fn["name"].(string)
		desc, _ := fn["description"].(string)
		tool := openaiTool{
			Type: "function",
			Function: openaiFunction{
				Name:        name,
				Description: desc,
			},
		}
		if params, ok := fn["parameters"]; ok {
			raw, err := json.Marshal(params)
			if err == nil {
				var m map[string]any
				json.Unmarshal(raw, &m)
				tool.Function.Parameters = m
			}
		}
		body.Tools = append(body.Tools, tool)
	}

	bodyJSON, err := json.Marshal(body)
	if err != nil {
		return nil, fmt.Errorf("copilot: marshal request: %w", err)
	}

	slog.Debug("copilot: request",
		"model", model,
		"messagesCount", len(body.Messages),
		"toolsCount", len(body.Tools),
		"bodyLen", len(bodyJSON),
		"reasoningEffort", body.ReasoningEffort,
	)

	// Acquire semaphore to limit concurrent API streams.
	select {
	case p.reqSem <- struct{}{}:
	case <-ctx.Done():
		return nil, ctx.Err()
	}

	// Build HTTP request.
	httpReq, err := http.NewRequestWithContext(ctx, "POST", copilotAPIBase+"/chat/completions", bytes.NewReader(bodyJSON))
	if err != nil {
		<-p.reqSem // release on build error
		return nil, fmt.Errorf("copilot: build request: %w", err)
	}

	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("Accept", "text/event-stream")
	httpReq.Header.Set("Authorization", "Bearer "+token)
	httpReq.Header.Set("Copilot-Integration-Id", "vscode-chat")
	httpReq.Header.Set("Editor-Version", "vscode/1.100.0")
	httpReq.Header.Set("Editor-Plugin-Version", "copilot-chat/0.25.0")
	httpReq.Header.Set("Openai-Intent", "conversation-edits")

	// Headers de billing por interação — agrupa todas as chamadas do loop
	// agêntico sob um único premium request. Ref: InteractionService do
	// VS Code Copilot Chat.
	if req.InteractionID != "" {
		httpReq.Header.Set("X-Interaction-Id", req.InteractionID)
		if req.IsFirstCall {
			httpReq.Header.Set("X-Initiator", "user")
		} else {
			httpReq.Header.Set("X-Initiator", "agent")
		}
		httpReq.Header.Set("X-Interaction-Type", "conversation-edits")
	}

	resp, err := http.DefaultClient.Do(httpReq)
	if err != nil {
		<-p.reqSem // release on HTTP error
		return nil, fmt.Errorf("copilot: HTTP request failed: %w", err)
	}

	if resp.StatusCode != http.StatusOK {
		<-p.reqSem // release on API error
		defer resp.Body.Close()
		errBody, _ := io.ReadAll(resp.Body)
		slog.Error("copilot: API error response",
			"status", resp.StatusCode,
			"body", string(errBody),
			"model", model,
			"messagesCount", len(body.Messages),
		)
		return nil, fmt.Errorf("copilot: API returned status %d: %s", resp.StatusCode, string(errBody))
	}

	slog.Debug("copilot: streaming response started", "status", resp.StatusCode)

	ch := make(chan StreamEvent, 64)
	go p.consumeSSEStream(ctx, resp.Body, ch, p.reqSem, req.Variant)

	return &CompletionStream{Events: ch}, nil
}

// ---------------------------------------------------------------------------
// consumeSSEStream — reads SSE lines and emits StreamEvents.
// ---------------------------------------------------------------------------

// consumeSSEStream reads raw SSE lines from the response body and emits StreamEvents.
func (p *GitHubCopilotProvider) consumeSSEStream(ctx context.Context, body io.ReadCloser, ch chan<- StreamEvent, sem chan struct{}, variant string) {
	defer close(ch)
	defer body.Close()
	defer func() { <-sem }() // release concurrency semaphore

	slog.Debug("copilot: consumeSSEStream started")

	type pendingToolCall struct {
		id   string
		name string
		args string
	}
	pending := make(map[int64]*pendingToolCall)
	chunkCount := 0

	// Wrap the body in an idle timeout reader to prevent hanging if the API
	// stops sending data without [DONE]. Use a longer timeout for thinking
	// models (variant != "") since they may pause for extended reasoning.
	idleTimeout := 15 * time.Minute
	timedBody := &idleTimeoutReader{r: body, timeout: idleTimeout}
	scanner := bufio.NewScanner(timedBody)
	// SSE lines can be long (especially with large JSON payloads).
	scanner.Buffer(make([]byte, 0, 256*1024), 256*1024)

	for scanner.Scan() {
		// Check context cancellation.
		select {
		case <-ctx.Done():
			ch <- StreamEvent{Type: EventError, Error: ctx.Err()}
			return
		default:
		}

		line := scanner.Text()

		// SSE format: "data: {json}" or "data: [DONE]"
		if !strings.HasPrefix(line, "data: ") {
			continue
		}
		data := strings.TrimPrefix(line, "data: ")

		if data == "[DONE]" {
			slog.Debug("copilot: stream done", "totalChunks", chunkCount)
			break
		}

		var chunk sseChunk
		if err := json.Unmarshal([]byte(data), &chunk); err != nil {
			slog.Warn("copilot: failed to parse SSE chunk", "err", err, "data", data[:min(200, len(data))])
			continue
		}

		chunkCount++

		// Usage chunk (sent with include_usage: true). This is a final chunk
		// with no choices but a top-level "usage" object.
		if chunk.Usage != nil {
			reasoning := 0
			if chunk.Usage.CompletionTokensDetails != nil {
				reasoning = chunk.Usage.CompletionTokensDetails.ReasoningTokens
			}
			ch <- StreamEvent{
				Type:            EventUsage,
				InputTokens:     chunk.Usage.PromptTokens,
				OutputTokens:    chunk.Usage.CompletionTokens,
				ReasoningTokens: reasoning,
			}
			slog.Debug("copilot: usage",
				"input", chunk.Usage.PromptTokens,
				"output", chunk.Usage.CompletionTokens,
				"reasoning", reasoning,
			)
		}

		if len(chunk.Choices) == 0 {
			continue
		}
		choice := chunk.Choices[0]

		// Text content delta.
		if choice.Delta.Content != "" {
			ch <- StreamEvent{
				Type: EventTextDelta,
				Text: choice.Delta.Content,
			}
		}

		// Extended thinking / reasoning content.
		if choice.Delta.ReasoningText != "" {
			ch <- StreamEvent{
				Type: EventReasoning,
				Text: choice.Delta.ReasoningText,
			}
		}

		// Tool call deltas.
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
				ptc.name = tc.Function.Name
				ch <- StreamEvent{
					Type:       EventToolCallStart,
					ToolCallID: ptc.id,
					ToolName:   ptc.name,
				}
			}

			if tc.Function.Arguments != "" {
				ptc.args += tc.Function.Arguments
				ch <- StreamEvent{
					Type:       EventToolCallDelta,
					ToolCallID: ptc.id,
					ToolName:   ptc.name,
					ToolArgs:   tc.Function.Arguments,
				}
			}
		}

		// Finish reason.
		if choice.FinishReason != "" {
			for _, ptc := range pending {
				slog.Debug("[diag:provider:copilot] emitting DONE",
					"toolCallID", ptc.id,
					"toolName", ptc.name,
					"argsLen", len(ptc.args),
					"argsEmpty", ptc.args == "",
				)
				ch <- StreamEvent{
					Type:       EventToolCallDone,
					ToolCallID: ptc.id,
					ToolName:   ptc.name,
					ToolArgs:   ptc.args,
				}
			}

			ch <- StreamEvent{
				Type:         EventFinish,
				FinishReason: choice.FinishReason,
			}
		}
	}

	if err := scanner.Err(); err != nil {
		slog.Error("copilot: SSE scanner error", "err", err)
		ch <- StreamEvent{
			Type:  EventError,
			Error: err,
		}
	}
}

// ---------------------------------------------------------------------------
// FilterToolCalls — public utility.
// ---------------------------------------------------------------------------

// FilterToolCalls filters and returns only tool calls with valid function names.
func FilterToolCalls(toolCalls []ToolCall) []ToolCall {
	var valid []ToolCall
	for _, tc := range toolCalls {
		if tc.Function.Name != "" && tc.ID != "" {
			valid = append(valid, tc)
		}
	}
	return valid
}

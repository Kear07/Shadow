package provider

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/openai/openai-go"
	"github.com/openai/openai-go/option"
	"github.com/openai/openai-go/packages/param"
	"github.com/openai/openai-go/packages/ssestream"
	"github.com/openai/openai-go/responses"
	"github.com/openai/openai-go/shared"
)

// ---------------------------------------------------------------------------
// completeResponses — /responses API via openai-go SDK
// ---------------------------------------------------------------------------

// completeResponses sends a completion request through the OpenAI /responses
// endpoint via Copilot. Uses the openai-go SDK for type-safe request building
// and SSE stream consumption, eliminating hand-rolled JSON serialisation.
func (p *GitHubCopilotProvider) completeResponses(ctx context.Context, req CompletionRequest, token, model string) (*CompletionStream, error) {
	clientOpts := []option.RequestOption{
		option.WithBaseURL(copilotAPIBase),
		option.WithAPIKey(token),
		option.WithHeader("Copilot-Integration-Id", "vscode-chat"),
		option.WithHeader("Editor-Version", "vscode/1.100.0"),
		option.WithHeader("Editor-Plugin-Version", "copilot-chat/0.25.0"),
		option.WithHeader("Openai-Intent", "conversation-edits"),
	}

	// Headers de billing por interação — agrupa todas as chamadas do loop
	// agêntico sob um único premium request. Ref: InteractionService do
	// VS Code Copilot Chat.
	if req.InteractionID != "" {
		clientOpts = append(clientOpts,
			option.WithHeader("X-Interaction-Id", req.InteractionID),
			option.WithHeader("X-Interaction-Type", "conversation-edits"),
		)
		if req.IsFirstCall {
			clientOpts = append(clientOpts, option.WithHeader("X-Initiator", "user"))
		} else {
			clientOpts = append(clientOpts, option.WithHeader("X-Initiator", "agent"))
		}
	}

	client := openai.NewClient(clientOpts...)

	params := responses.ResponseNewParams{
		Model: shared.ResponsesModel(model),
		Input: responses.ResponseNewParamsInputUnion{
			OfInputItemList: convertMessagesToResponsesSDK(req.Messages),
		},
	}

	// Reasoning effort.
	if req.Variant != "" && req.Variant != "off" {
		params.Reasoning = shared.ReasoningParam{
			Effort: shared.ReasoningEffort(req.Variant),
		}
	}

	// Convert tools.
	if len(req.Tools) > 0 {
		params.Tools = convertToolsToResponsesSDK(req.Tools)
	}

	slog.Debug("copilot-responses: request",
		"model", model,
		"inputCount", len(params.Input.OfInputItemList),
		"toolsCount", len(params.Tools),
	)

	// Acquire semaphore to limit concurrent API streams.
	select {
	case p.reqSem <- struct{}{}:
	case <-ctx.Done():
		return nil, ctx.Err()
	}

	ch := make(chan StreamEvent, 64)
	go p.streamResponsesWithRetry(ctx, client, params, ch)
	return &CompletionStream{Events: ch}, nil
}

// ---------------------------------------------------------------------------
// Stream consumption with retry
// ---------------------------------------------------------------------------

// streamResponsesWithRetry opens an SDK SSE stream and retries on transient
// network errors that occur before any content is received.
func (p *GitHubCopilotProvider) streamResponsesWithRetry(ctx context.Context, client openai.Client, params responses.ResponseNewParams, ch chan<- StreamEvent) {
	defer close(ch)
	defer func() { <-p.reqSem }()

	const maxRetries = 2
	for attempt := range maxRetries + 1 {
		if ctx.Err() != nil {
			return
		}

		stream := client.Responses.NewStreaming(ctx, params)
		contentStarted, streamErr := consumeResponsesSDKStream(stream, ch)

		if streamErr == nil {
			return
		}

		if contentStarted {
			ch <- StreamEvent{Type: EventError, Error: fmt.Errorf("copilot-responses stream error: %w", streamErr)}
			return
		}

		if !isRetryableStreamError(streamErr) {
			ch <- StreamEvent{Type: EventError, Error: fmt.Errorf("copilot-responses: %w", streamErr)}
			return
		}

		if attempt < maxRetries {
			wait := time.Duration(attempt+1) * 2 * time.Second
			slog.Warn("copilot-responses: stream failed before first token, retrying",
				"attempt", attempt+1, "maxRetries", maxRetries, "wait", wait, "err", streamErr)
			select {
			case <-time.After(wait):
			case <-ctx.Done():
				return
			}
		} else {
			ch <- StreamEvent{Type: EventError, Error: fmt.Errorf("copilot-responses stream error after %d retries: %w", maxRetries, streamErr)}
		}
	}
}

// consumeResponsesSDKStream reads the openai-go /responses SSE stream and
// translates events into our unified StreamEvent channel.
// Returns (contentStarted, error).
func consumeResponsesSDKStream(stream *ssestream.Stream[responses.ResponseStreamEventUnion], ch chan<- StreamEvent) (bool, error) {
	contentStarted := false

	// Track output items by index for tool call correlation.
	// The done event only has ItemID, not CallID/Name — we need the added event.
	type outputItem struct {
		itemType string // "message" or "function_call"
		callID   string
		name     string
		args     string
	}
	items := make(map[int64]*outputItem)

	for stream.Next() {
		event := stream.Current()

		switch event.Type {

		// ----- Output item tracking -----

		case "response.output_item.added":
			added := event.AsResponseOutputItemAdded()
			item := added.Item
			oi := &outputItem{
				itemType: item.Type,
				callID:   item.CallID,
				name:     item.Name,
			}
			items[added.OutputIndex] = oi

			if item.Type == "function_call" {
				contentStarted = true
				ch <- StreamEvent{
					Type:       EventToolCallStart,
					ToolCallID: item.CallID,
					ToolName:   item.Name,
				}
			}

		// ----- Text content -----

		case "response.output_text.delta":
			delta := event.AsResponseOutputTextDelta()
			if delta.Delta != "" {
				contentStarted = true
				ch <- StreamEvent{Type: EventTextDelta, Text: delta.Delta}
			}

		// ----- Tool call arguments -----

		case "response.function_call_arguments.delta":
			delta := event.AsResponseFunctionCallArgumentsDelta()
			if oi := items[delta.OutputIndex]; oi != nil {
				oi.args += delta.Delta
				contentStarted = true
				ch <- StreamEvent{
					Type:       EventToolCallDelta,
					ToolCallID: oi.callID,
					ToolName:   oi.name,
					ToolArgs:   delta.Delta,
				}
			}

		case "response.function_call_arguments.done":
			done := event.AsResponseFunctionCallArgumentsDone()
			callID := ""
			name := ""
			args := done.Arguments
			if oi := items[done.OutputIndex]; oi != nil {
				callID = oi.callID
				name = oi.name
				if args == "" {
					args = oi.args
				}
			}
			ch <- StreamEvent{
				Type:       EventToolCallDone,
				ToolCallID: callID,
				ToolName:   name,
				ToolArgs:   args,
			}

		// ----- Reasoning / thinking -----

		case "response.reasoning_summary_text.delta":
			delta := event.AsResponseReasoningSummaryTextDelta()
			if delta.Delta != "" {
				contentStarted = true
				ch <- StreamEvent{Type: EventReasoning, Text: delta.Delta}
			}

		// ----- Stream lifecycle -----

		case "response.completed":
			completed := event.AsResponseCompleted()
			resp := completed.Response
			ch <- StreamEvent{
				Type:         EventUsage,
				InputTokens:  int(resp.Usage.InputTokens),
				OutputTokens: int(resp.Usage.OutputTokens),
			}
			// Determine finish reason from output items.
			finishReason := "stop"
			for _, oi := range items {
				if oi.itemType == "function_call" {
					finishReason = "tool_calls"
					break
				}
			}
			ch <- StreamEvent{Type: EventFinish, FinishReason: finishReason}

		case "response.failed":
			failed := event.AsResponseFailed()
			errMsg := "response failed"
			if failed.Response.Error.Message != "" {
				errMsg = failed.Response.Error.Message
			}
			ch <- StreamEvent{
				Type:  EventError,
				Error: fmt.Errorf("copilot-responses: %s", errMsg),
			}

		case "response.incomplete":
			ch <- StreamEvent{Type: EventFinish, FinishReason: "length"}
		}
	}

	return contentStarted, stream.Err()
}

// ---------------------------------------------------------------------------
// Message conversion — our Message type → SDK /responses input items
// ---------------------------------------------------------------------------

// maxCallIDLen is the maximum length for call_id in the /responses API.
// Copilot's /chat/completions returns encrypted tool call IDs that can be
// 400+ chars, but /responses only accepts up to 64. We remap them.
const maxCallIDLen = 64

// convertMessagesToResponsesSDK converts a Message slice to the openai-go SDK
// /responses input format using typed constructors that guarantee correct JSON
// serialisation (no omitempty footguns).
//
// Tool call IDs from /chat/completions can exceed the /responses 64-char limit.
// When that happens, IDs are remapped to short synthetic IDs ("call_0", "call_1",
// etc.) and the same mapping is applied to function_call_output items so they
// still pair correctly.
func convertMessagesToResponsesSDK(messages []Message) responses.ResponseInputParam {
	// Build a remap table for oversized call IDs.
	idRemap := make(map[string]string)
	nextID := 0
	remap := func(original string) string {
		if len(original) <= maxCallIDLen {
			return original
		}
		if short, ok := idRemap[original]; ok {
			return short
		}
		short := fmt.Sprintf("call_%d", nextID)
		nextID++
		idRemap[original] = short
		return short
	}

	var input responses.ResponseInputParam
	for _, m := range messages {
		switch m.Role {
		case "system":
			input = append(input,
				responses.ResponseInputItemParamOfMessage(m.Content, responses.EasyInputMessageRoleSystem))
		case "user":
			input = append(input,
				responses.ResponseInputItemParamOfMessage(m.Content, responses.EasyInputMessageRoleUser))

		case "assistant":
			if len(m.ToolCalls) > 0 {
				// Emit text content first if present.
				if m.Content != "" {
					input = append(input,
						responses.ResponseInputItemParamOfMessage(m.Content, responses.EasyInputMessageRoleAssistant))
				}
				// Each tool call → function_call item.
				// The SDK constructor requires arguments (string, not omitempty),
				// so empty args are impossible — but we default to "{}" for safety.
				for _, tc := range m.ToolCalls {
					args := tc.Function.Arguments
					if args == "" {
						args = "{}"
					}
					input = append(input,
						responses.ResponseInputItemParamOfFunctionCall(args, remap(tc.ID), tc.Function.Name))
				}
			} else {
				input = append(input,
					responses.ResponseInputItemParamOfMessage(m.Content, responses.EasyInputMessageRoleAssistant))
			}

		case "tool":
			input = append(input,
				responses.ResponseInputItemParamOfFunctionCallOutput(remap(m.ToolCallID), m.Content))
		}
	}
	return input
}

// ---------------------------------------------------------------------------
// Tool conversion — generic map → SDK tool params
// ---------------------------------------------------------------------------

// convertToolsToResponsesSDK converts our generic tool definitions to the
// openai-go SDK /responses tool format.
func convertToolsToResponsesSDK(tools []map[string]any) []responses.ToolUnionParam {
	var result []responses.ToolUnionParam
	for _, t := range tools {
		fn, ok := t["function"].(map[string]any)
		if !ok {
			continue
		}
		name, _ := fn["name"].(string)
		desc, _ := fn["description"].(string)

		tool := responses.FunctionToolParam{
			Name: name,
		}
		if desc != "" {
			tool.Description = param.NewOpt(desc)
		}
		if params, ok := fn["parameters"].(map[string]any); ok {
			tool.Parameters = params
		}

		result = append(result, responses.ToolUnionParam{
			OfFunction: &tool,
		})
	}
	return result
}

package provider

import (
	"context"
	"fmt"
	"log/slog"
	"strings"
	"time"

	anthropic "github.com/anthropics/anthropic-sdk-go"
	"github.com/anthropics/anthropic-sdk-go/option"
)

// copilotMessagesBase é o endpoint base da API de Messages (Anthropic) via Copilot.
// É uma variável (não constante) para que os testes possam redirecionar requests.
var copilotMessagesBase = "https://api.githubcopilot.com/"

// completeMessages routes a completion request through the Anthropic /v1/messages
// endpoint via Copilot. This gives us extended thinking + prompt caching for
// Claude models served by GitHub Copilot.
func (p *GitHubCopilotProvider) completeMessages(ctx context.Context, req CompletionRequest, token, model string) (*CompletionStream, error) {
	clientOpts := []option.RequestOption{
		option.WithBaseURL(copilotMessagesBase),
		option.WithAuthToken(token),
		option.WithHeader("anthropic-version", "2023-06-01"),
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

	client := anthropic.NewClient(clientOpts...)

	// Resolve max_tokens from the model definition.
	maxTokens := int64(16384)
	for _, m := range p.Models() {
		if m.ID == model && m.Limit != nil && m.Limit.Output > 0 {
			maxTokens = int64(m.Limit.Output)
			break
		}
	}

	// Override max_tokens for models with 128K output capability.
	// Copilot accepts max_tokens=128000 for opus-4.6 without any beta flag.
	// Gated by feature flag for safe rollback.
	if isExtendedContextEnabled(model, p.flagReader) && maxTokens < 128000 {
		maxTokens = 128000
	}

	// Build SDK params.
	params := anthropic.MessageNewParams{
		Model:     anthropic.Model(model),
		MaxTokens: maxTokens,
	}

	// Convert messages using shared SDK converter.
	params.System, params.Messages = convertMessagesToSDK(req.Messages)

	// Add cache_control to system blocks for prompt caching.
	// Copilot Anthropic API supports "ephemeral" caching for system prompts.
	for i := range params.System {
		params.System[i].CacheControl = anthropic.NewCacheControlEphemeralParam()
	}

	// Convert tools.
	if len(req.Tools) > 0 {
		params.Tools = convertToolsToSDK(req.Tools)
	}

	// Extended thinking: Copilot API only supports adaptive thinking
	// (not "enabled" with fixed budget). Use ThinkingConfigAdaptive.
	var requestOpts []option.RequestOption
	if variant := req.Variant; variant != "" && variant != "off" {
		params.Thinking = anthropic.ThinkingConfigParamUnion{
			OfAdaptive: &anthropic.ThinkingConfigAdaptiveParam{},
		}
		requestOpts = append(requestOpts, option.WithHeader("anthropic-beta", "interleaved-thinking-2025-05-14"))
		slog.Debug("copilot-anthropic: adaptive thinking enabled", "variant", variant, "maxTokens", params.MaxTokens)
	}

	// Acquire semaphore to limit concurrent API streams.
	select {
	case p.reqSem <- struct{}{}:
	case <-ctx.Done():
		return nil, ctx.Err()
	}

	ch := make(chan StreamEvent, 64)
	go p.streamMessagesWithRetry(ctx, client, params, requestOpts, ch)
	return &CompletionStream{Events: ch}, nil
}

// streamMessagesWithRetry opens an Anthropic SDK SSE stream and retries on
// transient network errors that occur before any content is received.
// Releases the semaphore slot when done.
func (p *GitHubCopilotProvider) streamMessagesWithRetry(ctx context.Context, client anthropic.Client, params anthropic.MessageNewParams, opts []option.RequestOption, ch chan<- StreamEvent) {
	defer close(ch)
	defer func() { <-p.reqSem }() // release semaphore

	const maxRetries = 2
	for attempt := range maxRetries + 1 {
		if ctx.Err() != nil {
			return
		}

		stream := client.Messages.NewStreaming(ctx, params, opts...)
		contentStarted, streamErr := consumeSDKStream(stream, ch)

		if streamErr == nil {
			return // clean finish
		}

		// If content already started flowing, we can't retry (would duplicate output).
		if contentStarted {
			ch <- StreamEvent{Type: EventError, Error: fmt.Errorf("copilot-anthropic stream error: %w", streamErr)}
			return
		}

		// Check if the error is retryable (network-level, not API-level).
		if !isRetryableStreamError(streamErr) {
			ch <- StreamEvent{Type: EventError, Error: fmt.Errorf("copilot-anthropic stream error: %w", streamErr)}
			return
		}

		if attempt < maxRetries {
			wait := time.Duration(attempt+1) * 2 * time.Second
			slog.Warn("copilot-anthropic: stream failed before first token, retrying",
				"attempt", attempt+1, "maxRetries", maxRetries, "wait", wait, "err", streamErr)
			select {
			case <-time.After(wait):
			case <-ctx.Done():
				return
			}
		} else {
			ch <- StreamEvent{Type: EventError, Error: fmt.Errorf("copilot-anthropic stream error after %d retries: %w", maxRetries, streamErr)}
		}
	}
}

// isCopilotClaudeModel returns true if the model ID is an Anthropic Claude model.
func isCopilotClaudeModel(modelID string) bool {
	return strings.HasPrefix(modelID, "claude-") ||
		strings.Contains(modelID, "claude")
}

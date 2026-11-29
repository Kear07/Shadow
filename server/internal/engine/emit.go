package engine

import (
	"encoding/json"
	"log/slog"

	"github.com/google/uuid"
	"github.com/kear07/ghost-server/internal/api"
	"github.com/kear07/ghost-server/internal/provider"
	"github.com/kear07/ghost-server/internal/session"
	"github.com/kear07/ghost-server/internal/tool"
)

// ---------------------------------------------------------------------------
// Helpers de emissão SSE
// ---------------------------------------------------------------------------

// emitTextDelta envia um delta de texto em streaming para uma part de mensagem.
func (e *Engine) emitTextDelta(dir, sessionID, msgID, partID, fullText, delta string) {
	e.hub.Broadcast(dir, api.SSEEvent{
		Type: "message.part.updated",
		Properties: map[string]any{
			"part": map[string]any{
				"id":        partID,
				"messageID": msgID,
				"sessionID": sessionID,
				"type":      "text",
				"text":      fullText,
			},
			"delta": delta,
		},
	})
}

// emitReasoningDelta envia um delta de raciocínio em streaming para uma part de mensagem.
func (e *Engine) emitReasoningDelta(dir, sessionID, msgID, partID, fullText, delta string) {
	e.hub.Broadcast(dir, api.SSEEvent{
		Type: "message.part.updated",
		Properties: map[string]any{
			"part": map[string]any{
				"id":        partID,
				"messageID": msgID,
				"sessionID": sessionID,
				"type":      "reasoning",
				"text":      fullText,
			},
			"delta": delta,
		},
	})
}

// emitToolStatus envia mudança de status de execução de uma tool.
func (e *Engine) emitToolStatus(dir, sessionID, msgID, partID string, tc provider.ToolCall, status string, result *tool.Result) {
	outputStr := ""
	if result != nil {
		outputStr = result.Output
		if result.Error != "" && outputStr == "" {
			outputStr = result.Error
		}
	}

	partPayload := map[string]any{
		"id":        partID,
		"messageID": msgID,
		"sessionID": sessionID,
		"type":      "tool",
		"tool":      tc.Function.Name,
		"state": session.ToolState{
			Status: status,
			Input:  json.RawMessage(tc.Function.Arguments),
			Title:  tc.Function.Name + " execution",
			Output: outputStr,
		},
	}
	// Include the LLM's tool_call_id so the frontend can link ToolStep → ChildSession.
	if tc.ID != "" {
		partPayload["toolCallId"] = tc.ID
	}

	e.hub.Broadcast(dir, api.SSEEvent{
		Type:       "message.part.updated",
		Properties: map[string]any{"part": partPayload},
	})
}

// emitMessageUpdated envia evento de mensagem completa/atualizada.
func (e *Engine) emitMessageUpdated(dir string, msg *session.Message, finish string) {
	info := map[string]any{
		"id":               msg.ID,
		"sessionID":        msg.SessionID,
		"role":             msg.Role,
		"finish":           finish,
		"agent":            msg.Agent,
		"summary":          msg.IsSummary,
		"modelId":          msg.ModelID,
		"providerId":       msg.ProviderID,
		"durationMs":       msg.DurationMs,
		"ttftMs":           msg.TtftMs,
		"interTokenLatencyMs": msg.InterTokenLatencyMs,
		"workingDirectory": msg.WorkingDirectory,
		"tokens": map[string]any{
			"input":     msg.TokensInput,
			"output":    msg.TokensOutput,
			"reasoning": msg.TokensReasoning,
			"cache": map[string]any{
				"read":  msg.CacheReadTokens,
				"write": msg.CacheCreationTokens,
			},
		},
		"cost": msg.Cost,
		"time": map[string]any{
			"created": msg.CreatedAt.UnixMilli(),
			"updated": msg.CreatedAt.UnixMilli(),
		},
	}

	// Enrich with agent identity if available (per-message attribution).
	// Note: this calls GetAgent once per emitted message, not per-loop iteration,
	// so the N+1 concern is minimal here — no cache needed.
	if msg.AgentID != "" {
		info["agentId"] = msg.AgentID
		if a, err := e.store.GetAgent(msg.AgentID); err == nil && a != nil {
			info["agentName"] = a.Name
			info["agentEmoji"] = a.Emoji
			if a.Avatar != "" {
				info["agentAvatar"] = a.Avatar
			}
		}
	}

	e.hub.Broadcast(dir, api.SSEEvent{
		Type:       "message.updated",
		Properties: map[string]any{"info": info},
	})
}

// AgentInfo holds optional agent identity fields for SSE events.
// Zero value means no agent association (default Shadow).
type AgentInfo struct {
	ID     string
	Name   string
	Emoji  string
	Avatar string
}

// emitSessionCreated broadcasts that a new session was created (e.g. sub-agent).
// toolCallID links this child session to the originating tool call for UI mapping.
// Agent fields are optional — set when the child session is associated with a
// specific agent persona (handoff or inheritance).
func (e *Engine) emitSessionCreated(dir, sessionID, parentID, title, toolCallID string, agent AgentInfo) {
	info := map[string]any{
		"id":       sessionID,
		"parentID": parentID,
		"title":    title,
	}
	if toolCallID != "" {
		info["toolCallId"] = toolCallID
	}
	if agent.ID != "" {
		info["agent"] = map[string]any{
			"id":     agent.ID,
			"name":   agent.Name,
			"emoji":  agent.Emoji,
			"avatar": agent.Avatar,
		}
	}
	e.hub.Broadcast(dir, api.SSEEvent{
		Type:       "session.created",
		Properties: map[string]any{"info": info},
	})
}

// emitSessionBusy envia broadcast de que a sessão iniciou processamento.
func (e *Engine) emitSessionBusy(dir, sessionID string) {
	e.hub.Broadcast(dir, api.SSEEvent{
		Type: "session.busy",
		Properties: map[string]any{
			"sessionID": sessionID,
		},
	})
}

// emitSessionIdle envia broadcast de que a sessão finalizou o processamento.
func (e *Engine) emitSessionIdle(dir, sessionID string) {
	e.hub.Broadcast(dir, api.SSEEvent{
		Type: "session.idle",
		Properties: map[string]any{
			"sessionID": sessionID,
		},
	})
}

// emitRetrying envia broadcast de que o engine está retentando após um erro recuperável.
// O frontend usa isso pra atualizar o pill de processamento (ex: "Retentando 1/4").
func (e *Engine) emitRetrying(dir, sessionID string, attempt, maxAttempts int, reason string) {
	slog.Info("engine retrying", "sessionID", sessionID, "attempt", attempt, "maxAttempts", maxAttempts, "reason", reason)
	e.hub.Broadcast(dir, api.SSEEvent{
		Type: "session.retrying",
		Properties: map[string]any{
			"sessionID":   sessionID,
			"attempt":     attempt,
			"maxAttempts": maxAttempts,
			"reason":      reason,
		},
	})
}

// emitError envia broadcast de erro para uma sessão.
// O errorCategory opcional classifica o erro pro frontend (ex: "auth", "rate_limit").
func (e *Engine) emitError(dir, sessionID, errMsg string, errorCategory ...string) {
	slog.Error("engine error", "sessionID", sessionID, "error", errMsg)
	// Track error for PromptAndWait consumers
	e.sessionErrors.Store(sessionID, errMsg)
	props := map[string]any{
		"sessionID": sessionID,
		"error":     errMsg,
	}
	if len(errorCategory) > 0 && errorCategory[0] != "" {
		props["errorCategory"] = errorCategory[0]
	}
	e.hub.Broadcast(dir, api.SSEEvent{
		Type:       "session.error",
		Properties: props,
	})
}

// persistErrorOnMessage marca uma mensagem de assistente como erro e persiste uma
// part de texto com o erro, pra que ele sobreviva a reloads do frontend (loadMessages).
// Chame antes de emitError nos pontos de saída de erro terminal onde o shell da
// mensagem do assistente já foi criado e possivelmente marcado IsSummary durante retries.
func (e *Engine) persistErrorOnMessage(msg *session.Message, errText string) {
	if msg == nil {
		return
	}
	msg.IsSummary = false
	msg.Finish = statusError
	if err := e.store.UpdateMessage(msg); err != nil {
		slog.Error("persistErrorOnMessage: update message", "err", err, "msgID", msg.ID)
	}
	errPart := &session.Part{
		ID:        uuid.New().String(),
		MessageID: msg.ID,
		SessionID: msg.SessionID,
		Type:      "text",
		Text:      errText,
	}
	if err := e.store.AddPart(errPart); err != nil {
		slog.Error("persistErrorOnMessage: add error part", "err", err, "msgID", msg.ID)
	}
}

// emitStepStart envia uma parte step-start para o frontend saber que um novo passo do agente começou.
func (e *Engine) emitStepStart(dir, sessionID, msgID, partID string) {
	e.hub.Broadcast(dir, api.SSEEvent{
		Type: "message.part.updated",
		Properties: map[string]any{
			"part": map[string]any{
				"id":        partID,
				"messageID": msgID,
				"sessionID": sessionID,
				"type":      "step-start",
			},
		},
	})
}

// emitStepFinish envia uma parte step-finish com o motivo ("stop" ou "tool_calls").
// O frontend usa step-finish com reason=stop para classificar texto como conteúdo visível
// vs raciocínio interno ao recarregar mensagens da API REST.
func (e *Engine) emitStepFinish(dir, sessionID, msgID, partID, reason string) {
	e.hub.Broadcast(dir, api.SSEEvent{
		Type: "message.part.updated",
		Properties: map[string]any{
			"part": map[string]any{
				"id":        partID,
				"messageID": msgID,
				"sessionID": sessionID,
				"type":      "step-finish",
				"reason":    reason,
			},
		},
	})
}

// emitSDKContextWindow broadcasts real-time context window telemetry from the
// Copilot SDK (session.usage_info event). The frontend ContextIndicator listens
// for "session.context" events and displays accurate token counts.
func (e *Engine) emitSDKContextWindow(dir, sessionID string, ev provider.StreamEvent) {
	e.hub.Broadcast(dir, api.SSEEvent{
		Type: "session.context",
		Properties: map[string]any{
			"sessionID":      sessionID,
			"estimatedTokens": ev.ContextWindowTokens,
			"contextLimit":   0, // SDK doesn't report limit; frontend uses its own default
			"usage":          0, // computed by frontend when contextLimit is known
			"messageCount":   ev.MessagesCount,
			"breakdown": map[string]any{
				"conversation": ev.ConversationTokens,
				"system":       ev.SystemTokens,
				"toolDefs":     ev.ToolDefsTokens,
			},
			"model": ev.ModelUsed,
		},
	})
}

// emitQuotaUpdate broadcasts the latest quota snapshot from the SDK so the
// frontend can display remaining usage (e.g. "85% remaining, resets 2026-02-01").
func (e *Engine) emitQuotaUpdate(dir, sessionID string, ev provider.StreamEvent) {
	e.hub.Broadcast(dir, api.SSEEvent{
		Type: "session.quota",
		Properties: map[string]any{
			"sessionID":      sessionID,
			"usedRequests":   ev.QuotaUsedRequests,
			"remainingPct":   ev.QuotaRemainingPct,
			"resetDate":      ev.QuotaResetDate,
			"isUnlimited":    ev.QuotaIsUnlimited,
		},
	})
}

// emitSessionSummary broadcasts the end-of-session summary from the SDK
// (session.shutdown event). Contains per-model metrics, code changes, total API
// duration, and other aggregated data from the Copilot CLI session.
func (e *Engine) emitSessionSummary(dir, sessionID string, ev provider.StreamEvent) {
	props := map[string]any{
		"sessionID": sessionID,
	}
	// Merge all summary payload fields into the SSE properties.
	for k, v := range ev.SummaryPayload {
		props[k] = v
	}
	e.hub.Broadcast(dir, api.SSEEvent{
		Type:       "session.summary",
		Properties: props,
	})
}

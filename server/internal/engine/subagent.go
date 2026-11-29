package engine

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"sort"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/kear07/ghost-server/internal/api"
	"github.com/kear07/ghost-server/internal/mcp"
	"github.com/kear07/ghost-server/internal/provider"
	"github.com/kear07/ghost-server/internal/session"
	"github.com/kear07/ghost-server/internal/skills"
	"github.com/kear07/ghost-server/internal/telemetry"
	"github.com/kear07/ghost-server/internal/tool"
)

// loopDetector tracks repeated tool call signatures for stuck-loop detection.
type loopDetector struct {
	lastSig string
	count   int
	max     int
}

func newLoopDetector(maxRepeats int) *loopDetector {
	return &loopDetector{max: maxRepeats}
}

// check builds a signature from tool results and returns (isStuck, count).
// If the signature matches the previous iteration, it increments the counter.
func (ld *loopDetector) check(results []*tool.ToolResult, callArgs map[string]string) (stuck bool, count int) {
	var sigParts []string
	for _, r := range results {
		output := r.Result.Output
		if output == "" {
			output = r.Result.Error
		}
		sigParts = append(sigParts, r.Name+":"+callArgs[r.CallID]+":"+truncateStr(normalizeToolOutput(output), 200))
	}
	sort.Strings(sigParts)
	sig := strings.Join(sigParts, "|")
	if sig == ld.lastSig {
		ld.count++
	} else {
		ld.count = 0
		ld.lastSig = sig
	}
	return ld.count >= ld.max, ld.count
}

// signature returns the current (possibly truncated) signature for logging.
func (ld *loopDetector) signature() string {
	return truncateStr(ld.lastSig, 200)
}

type contextKeySubAgentDepth struct{}

// subAgentDepth returns the current sub-agent nesting depth from context (0 = top-level).
func subAgentDepth(ctx context.Context) int {
	if v, ok := ctx.Value(contextKeySubAgentDepth{}).(int); ok {
		return v
	}
	return 0
}

// withIncrementedDepth returns a context with the sub-agent depth incremented by 1.
func withIncrementedDepth(ctx context.Context) context.Context {
	return context.WithValue(ctx, contextKeySubAgentDepth{}, subAgentDepth(ctx)+1)
}

// RunSubAgent implementa tool.SubAgentRunner. Cria uma sessão filha e executa
// um loop agêntico completo de forma síncrona, retornando o texto final do assistente
// e o sessionID da sessão filha.
func (e *Engine) RunSubAgent(ctx context.Context, prompt, parentSessionID, directory, modelID, providerID, description, agentID, toolCallID string) (resultText string, resultSessionID string, resultErr error) {
	// Cria uma sessão filha
	childSessionID := uuid.New().String()

	// Register the sub-agent in the active map so it can be aborted individually
	// via Abort(childSessionID). Uses a derived context so cancel propagates.
	subCtx, subCancel := context.WithCancel(ctx)
	e.mu.Lock()
	e.nextGen++
	subGen := e.nextGen
	e.active[childSessionID] = activeEntry{cancel: subCancel, gen: subGen}
	e.mu.Unlock()
	defer func() {
		e.mu.Lock()
		if entry, ok := e.active[childSessionID]; ok && entry.gen == subGen {
			delete(e.active, childSessionID)
		}
		e.mu.Unlock()
		subCancel()
	}()

	// Use sub-agent context for cancellation
	ctx = subCtx

	title := description
	if title == "" {
		title = "Sub-agent"
	}

	childSession := &session.Session{
		ID:         childSessionID,
		Title:      title,
		ParentID:   parentSessionID,
		ToolCallID: toolCallID,
		CreatedAt:  time.Now().UTC(),
		UpdatedAt:  time.Now().UTC(),
	}
	if err := e.store.CreateSession(childSession); err != nil {
		return "", "", fmt.Errorf("create child session: %w", err)
	}

	// Propagate parent's per-session blocklists to the child so that both
	// prompt building (buildSystemPromptV2 → getSkillsDisabled) and tool
	// filtering (filterMcpTools → getMcpDisabled) use the same lists.
	if parentMcp := e.getMcpDisabled(parentSessionID); len(parentMcp) > 0 {
		e.storeMcpDisabled(childSessionID, parentMcp)
	}
	if parentSkills := e.getSkillsDisabled(parentSessionID); len(parentSkills) > 0 {
		e.storeSkillsDisabled(childSessionID, parentSkills)
	}
	// Cleanup child blocklists when the sub-agent finishes to avoid leaking memory.
	defer func() {
		e.storeMcpDisabled(childSessionID, nil)
		e.storeSkillsDisabled(childSessionID, nil)
	}()

	// Agent info is populated after resolution below and included in session.created.
	var resolvedAgentName, resolvedAgentEmoji, resolvedAgentAvatar string

	// Telemetry: sub-agent started.
	subAgentStart := time.Now()
	e.trackLog(telemetry.EventSubAgentStarted, telemetry.SeverityInfo, parentSessionID, "engine",
		map[string]string{"child_session": childSessionID, "provider": providerID, "model": modelID, "description": title})
	e.trackCount("sub_agent.started", 1, map[string]string{"provider": providerID, "model": modelID})

	// Defer session.idle/error so every return path tells the UI we're done.
	// Note: session.busy is emitted after session.created (below) so the frontend
	// always knows about the session before receiving status updates for it.
	defer func() {
		if resultErr != nil {
			e.hub.Broadcast(directory, api.SSEEvent{
				Type: "session.error",
				Properties: map[string]any{
					"sessionID": childSessionID,
					"error":     resultErr.Error(),
				},
			})
		}
		e.emitSessionIdle(directory, childSessionID)

		// Telemetry: sub-agent completed (always, success or error).
		subAgentDuration := time.Since(subAgentStart)
		status := "success"
		if resultErr != nil {
			status = statusError
			e.trackCount("sub_agent.error", 1, map[string]string{"provider": providerID, "model": modelID})
		}
		e.trackLog(telemetry.EventSubAgentCompleted, telemetry.SeverityInfo, parentSessionID, "engine",
			map[string]string{
				"child_session": childSessionID,
				"provider":      providerID,
				"model":         modelID,
				"status":        status,
				"duration_ms":   fmt.Sprintf("%d", subAgentDuration.Milliseconds()),
			})
		e.trackCount("sub_agent.completed", 1, map[string]string{"provider": providerID, "model": modelID, "status": status})
		e.trackHistogram("sub_agent.duration", []float64{float64(subAgentDuration.Milliseconds())}, map[string]string{"provider": providerID, "model": modelID})
	}()

	// Resolve provider
	prov, ok := e.providers.Get(providerID)
	if !ok {
		return "", childSessionID, fmt.Errorf("unknown provider: %s", providerID)
	}

	// Build initial messages: system prompt + user prompt
	var sysPrompt string
	var resolvedAgentObj *resolvedAgent

	// Resolve agent first (needed for both V1 and V2)
	if agentID != "" {
		if agent, err := e.store.GetAgent(agentID); err == nil && agent != nil {
			resolvedAgentName = agent.Name
			resolvedAgentEmoji = agent.Emoji
			resolvedAgentAvatar = agent.Avatar
			resolvedAgentObj = &resolvedAgent{Agent: *agent, resolvedPath: "sub-agent"}
			// Link child session to agent in the pivot table so it's visible via the REST API.
			if err := e.store.AddAgentToSession(childSessionID, agentID, "primary"); err != nil {
				slog.Warn("sub-agent: failed to link agent to child session", "err", err)
			}
		} else {
			slog.Warn("sub-agent: failed to resolve agent for persona injection",
				"agentID", agentID,
				"err", err,
			)
		}
	}

	sysPrompt = e.buildSystemPromptV2(childSessionID, directory, resolvedAgentObj)

	// Emit session.created now that agent info is resolved, then session.busy
	// so the frontend always learns about the session before receiving status events.
	e.emitSessionCreated(directory, childSessionID, parentSessionID, title, toolCallID, AgentInfo{
		ID:     agentID,
		Name:   resolvedAgentName,
		Emoji:  resolvedAgentEmoji,
		Avatar: resolvedAgentAvatar,
	})
	e.emitSessionBusy(directory, childSessionID)

	messages := []provider.Message{
		{Role: "system", Content: sysPrompt},
		{Role: "user", Content: prompt},
	}

	// Persist user message
	userMsgID := uuid.New().String()
	userMsg := &session.Message{
		ID:        userMsgID,
		SessionID: childSessionID,
		Role:      "user",
		CreatedAt: time.Now().UTC(),
	}
	if err := e.store.AddMessage(userMsg); err != nil {
		slog.Error("sub-agent: failed to persist user message", "err", err)
	}
	if err := e.store.AddPart(&session.Part{
		ID:        uuid.New().String(),
		MessageID: userMsgID,
		SessionID: childSessionID,
		Type:      "text",
		Text:      prompt,
	}); err != nil {
		slog.Error("sub-agent: failed to persist user part", "err", err)
	}

	// Run the agentic loop synchronously
	var lastAssistantText string

	// Sub-agents at depth >= 1 cannot spawn more sub-agents or ask interactive questions.
	// Depth 0 sub-agents (first level) are allowed to delegate further (depth < 2).
	ctx = withIncrementedDepth(ctx)
	depth := subAgentDepth(ctx)
	excludeTools := map[string]bool{"question": true}
	if depth >= 2 {
		excludeTools["task"] = true
		excludeTools["invoke"] = true
		excludeTools["delegate"] = true
	}

	forceCompacted := false           // prevents infinite compaction retry in sub-agent
	const maxSubInvalidRetries = 3    // max consecutive retries when ALL tool args are invalid
	subInvalidRetries := 0            // consecutive invalid JSON retry counter
	loopDet := newLoopDetector(5) // max consecutive iterations with identical tool call signature

	// Sub-agentes recebem seu próprio ID de interação (assim como no VS Code
	// Copilot Chat: subAgentInvocationId → startInteraction separado).
	subInteractionID := uuid.New().String()

	// Build tool list once before the loop.
	allTools := e.tools.OpenAIToolsExcluding(excludeTools)
	if e.mcpMgr != nil {
		mcpTools := filterMcpTools(e.mcpMgr.AllTools(), e.getMcpDisabled(parentSessionID))
		for _, t := range mcpTools {
			allTools = append(allTools, t.OpenAITool())
		}
	}
	if e.skillsMgr != nil {
		for _, st := range e.skillsMgr.GetSkillToolsExcluding(e.getSkillsDisabled(parentSessionID)) {
			allTools = append(allTools, map[string]any{
				"type": "function",
				"function": map[string]any{
					"name":        st.Name(),
					"description": st.Description(),
					"parameters":  st.Parameters(),
				},
			})
		}
	}

	for iteration := 0; iteration < maxIterations; iteration++ {
		select {
		case <-ctx.Done():
			return lastAssistantText, childSessionID, ctx.Err()
		default:
		}

		// Sub-agent compaction: check if context is too large before calling LLM.
		if e.context != nil {
			contextLimit := GetContextLimit(prov.Models(), modelID)
			if e.context.NeedsCompaction(messages, contextLimit) {
				slog.Info("sub-agent: context threshold reached, compacting",
					"estimatedTokens", EstimateTokens(messages),
					"contextLimit", contextLimit,
				)
				compacted, err := e.compactWithTelemetry(ctx, prov, modelID, childSessionID, directory, messages)
				if err != nil {
					slog.Error("sub-agent: compaction failed, continuing", "err", err)
				} else {
					messages = compacted
					slog.Info("sub-agent: compaction successful", "newTokens", EstimateTokens(messages))
				}
			}
		}

		// Call LLM — tool list was built once before the loop.

		// Dump sub-agent request if debug-dump is enabled.
		e.dumpRequest(childSessionID, modelID, "", "sub-agent", iteration, messages, allTools)

		// Create assistant message shell (for persistence + frontend reload).
		assistantMsgID := uuid.New().String()
		assistantMsg := &session.Message{
			ID:               assistantMsgID,
			SessionID:        childSessionID,
			Role:             roleAssistant,
			AgentID:          agentID,
			ModelID:          modelID,
			ProviderID:       providerID,
			WorkingDirectory: directory,
			CreatedAt:        time.Now().UTC(),
		}
		if err := e.store.AddMessage(assistantMsg); err != nil {
			slog.Error("sub-agent: failed to persist assistant message", "err", err)
		}
		e.emitMessageUpdated(directory, assistantMsg, "")

		// Emit step-start so the frontend knows a new agentic step began.
		stepStartID := uuid.New().String()
		stepFinishID := uuid.New().String()
		textPartID := uuid.New().String()
		reasoningPartID := uuid.New().String()
		stepStartPart := &session.Part{
			ID:        stepStartID,
			MessageID: assistantMsgID,
			SessionID: childSessionID,
			Type:      "step-start",
			SortOrder: -2,
		}
		if err := e.store.AddPart(stepStartPart); err != nil {
			slog.Error("sub-agent: failed to persist step-start part", "err", err)
		}
		e.emitStepStart(directory, childSessionID, assistantMsgID, stepStartID)

		stream, err := prov.Complete(ctx, provider.CompletionRequest{
			Messages:      messages,
			Tools:         allTools,
			Model:         modelID,
			InteractionID: subInteractionID,
			IsFirstCall:   iteration == 0,
			IsSubAgent:    true,
		})
		if err != nil {
			// Mark empty message shell so buildMessages skips it on reload.
			assistantMsg.IsSummary = true
			_ = e.store.UpdateMessage(assistantMsg)
			return lastAssistantText, childSessionID, fmt.Errorf("sub-agent LLM error: %w", err)
		}

		// Consume stream — emit SSE deltas for real-time UI.
		var textContent strings.Builder
		var reasoningContent strings.Builder
		var toolCalls []provider.ToolCall
		var finishReason string
		pendingToolCalls := make(map[string]*provider.ToolCall)

		for event := range stream.Events {
			switch event.Type {
			case provider.EventTextDelta:
				textContent.WriteString(event.Text)
				e.emitTextDelta(directory, childSessionID, assistantMsgID, textPartID, textContent.String(), event.Text)
			case provider.EventReasoning:
				reasoningContent.WriteString(event.Text)
				e.emitReasoningDelta(directory, childSessionID, assistantMsgID, reasoningPartID, reasoningContent.String(), event.Text)
			case provider.EventToolCallStart:
				tc := &provider.ToolCall{
					ID:   event.ToolCallID,
					Type: "function",
					Function: provider.FunctionCall{
						Name:      event.ToolName,
						Arguments: "",
					},
				}
				pendingToolCalls[event.ToolCallID] = tc
			case provider.EventToolCallDelta:
				if tc, ok := pendingToolCalls[event.ToolCallID]; ok {
					tc.Function.Arguments += event.ToolArgs
				}
			case provider.EventToolCallDone:
				if tc, ok := pendingToolCalls[event.ToolCallID]; ok {
					if event.ToolArgs != "" {
						tc.Function.Arguments = event.ToolArgs
					}
					toolCalls = append(toolCalls, *tc)
					delete(pendingToolCalls, event.ToolCallID)
				} else {
					toolCalls = append(toolCalls, provider.ToolCall{
						ID:   event.ToolCallID,
						Type: "function",
						Function: provider.FunctionCall{
							Name:      event.ToolName,
							Arguments: event.ToolArgs,
						},
					})
				}
			case provider.EventFinish:
				finishReason = event.FinishReason
			case provider.EventUsage:
				assistantMsg.TokensInput += event.InputTokens
				assistantMsg.TokensOutput += event.OutputTokens
				assistantMsg.TokensReasoning += event.ReasoningTokens
				assistantMsg.CacheReadTokens += event.CacheReadTokens
				assistantMsg.CacheCreationTokens += event.CacheCreationTokens
			case provider.EventError:
				// Clean up orphaned assistant message shell so buildMessages skips it on reload.
				assistantMsg.IsSummary = true
				_ = e.store.UpdateMessage(assistantMsg)
				return lastAssistantText, childSessionID, fmt.Errorf("sub-agent stream error: %w", event.Error)
			}
		}

		// Dump sub-agent response if debug-dump is enabled.
		e.dumpResponse(childSessionID, iteration, textContent.String(), reasoningContent.String(), finishReason, toolCalls)

		// Handle output truncation in sub-agent: if finish_reason is fieldLength
		// and there are tool calls, the arguments are likely truncated.
		if finishReason == fieldLength && len(toolCalls) > 0 {
			slog.Warn("sub-agent: output truncated with pending tool calls, discarding",
				"toolCalls", len(toolCalls),
				"iteration", iteration,
			)
			if !forceCompacted && e.context != nil {
				compacted, compErr := e.compactWithTelemetry(ctx, prov, modelID, childSessionID, directory, messages)
				if compErr != nil {
					slog.Error("sub-agent: compaction after truncation failed", "err", compErr)
				} else {
					messages = compacted
					slog.Info("sub-agent: compaction after truncation successful", "newTokens", EstimateTokens(messages))
				}
				forceCompacted = true
				// Clean up the empty assistant message shell
				assistantMsg.IsSummary = true
				_ = e.store.UpdateMessage(assistantMsg)
				// Retry this iteration with (hopefully) more output space
				continue
			}
			// Already compacted once — can't recover, drop tool calls and stop
			slog.Warn("sub-agent: already compacted, giving up on truncated tool calls")
			toolCalls = nil
			finishReason = "stop"
		}

		// Validate tool call arguments JSON in sub-agent.
		if len(toolCalls) > 0 {
			// Normalize empty arguments to valid JSON "{}".
			for i := range toolCalls {
				args := strings.TrimSpace(toolCalls[i].Function.Arguments)
				if args == "" {
					toolCalls[i].Function.Arguments = "{}"
				}
			}

			var validToolCalls []provider.ToolCall
			for _, tc := range toolCalls {
				if !json.Valid([]byte(tc.Function.Arguments)) {
					argsTail := truncateStr(tc.Function.Arguments, 200)
					slog.Warn("sub-agent: invalid JSON in tool call arguments, skipping",
						"tool", tc.Function.Name,
						"argsLen", len(tc.Function.Arguments),
						"argsTail", argsTail,
					)
					// Emit debug event for frontend debug panel
					e.hub.Broadcast(directory, api.SSEEvent{
						Type: "debug.tool_error",
						Properties: map[string]any{
							"sessionID":  childSessionID,
							"tool":       tc.Function.Name,
							"error":      "sub-agent: invalid JSON in tool call arguments",
							"argsLen":    len(tc.Function.Arguments),
							"argsTail":   argsTail,
							"toolCallID": tc.ID,
						},
					})
				} else {
					validToolCalls = append(validToolCalls, tc)
				}
			}
			if len(validToolCalls) == 0 && len(toolCalls) > 0 {
				subInvalidRetries++
				if subInvalidRetries >= maxSubInvalidRetries {
					slog.Error("sub-agent: all tool call arguments invalid, giving up after max retries",
						"retries", subInvalidRetries)
					return lastAssistantText, childSessionID, fmt.Errorf("sub-agent: AI model repeatedly produced invalid tool call arguments after %d retries", subInvalidRetries)
				}
				slog.Warn("sub-agent: all tool call arguments invalid, retrying iteration",
					"retry", subInvalidRetries, "maxRetries", maxSubInvalidRetries)
				// Clean up the empty assistant message shell
				assistantMsg.IsSummary = true
				_ = e.store.UpdateMessage(assistantMsg)
				continue
			}
			toolCalls = validToolCalls
			// Reset the counter on any successful iteration
			subInvalidRetries = 0
		}

		if textContent.Len() > 0 {
			lastAssistantText = textContent.String()
		}

		// Persist reasoning/text parts (matching run() pattern).
		partOrder := 0
		if reasoningContent.Len() > 0 {
			reasoningPart := &session.Part{
				ID:        reasoningPartID,
				MessageID: assistantMsgID,
				SessionID: childSessionID,
				Type:      "reasoning",
				Text:      reasoningContent.String(),
				SortOrder: partOrder,
			}
			if err := e.store.AddPart(reasoningPart); err != nil {
				slog.Error("sub-agent: failed to persist reasoning part", "err", err)
			}
			partOrder++
		}
		if textContent.Len() > 0 {
			textPart := &session.Part{
				ID:        textPartID,
				MessageID: assistantMsgID,
				SessionID: childSessionID,
				Type:      "text",
				Text:      textContent.String(),
				SortOrder: partOrder,
			}
			if err := e.store.AddPart(textPart); err != nil {
				slog.Error("sub-agent: failed to persist text part", "err", err)
			}
			partOrder++
		}

		// No tool calls → persist step-finish(stop) and done.
		if len(toolCalls) == 0 {
			if finishReason == "" {
				finishReason = "stop"
			}
			stepFinishPart := &session.Part{
				ID:        stepFinishID,
				MessageID: assistantMsgID,
				SessionID: childSessionID,
				Type:      "step-finish",
				Text:      finishReason,
				SortOrder: partOrder,
			}
			if err := e.store.AddPart(stepFinishPart); err != nil {
				slog.Error("sub-agent: failed to persist step-finish part", "err", err)
			}
			e.emitStepFinish(directory, childSessionID, assistantMsgID, stepFinishID, finishReason)

			assistantMsg.Finish = finishReason
			if err := e.store.UpdateMessage(assistantMsg); err != nil {
				slog.Error("sub-agent: failed to update assistant message", "err", err)
			}
			e.emitMessageUpdated(directory, assistantMsg, finishReason)
			return lastAssistantText, childSessionID, nil
		}

		// Has tool calls → persist step-finish(tool_calls) + tool parts.
		stepFinishPart := &session.Part{
			ID:        stepFinishID,
			MessageID: assistantMsgID,
			SessionID: childSessionID,
			Type:      "step-finish",
			Text:      fieldToolCalls,
			SortOrder: partOrder,
		}
		if err := e.store.AddPart(stepFinishPart); err != nil {
			slog.Error("sub-agent: failed to persist step-finish part", "err", err)
		}
		partOrder++
		e.emitStepFinish(directory, childSessionID, assistantMsgID, stepFinishID, fieldToolCalls)

		assistantMsg.Finish = fieldToolCalls
		if err := e.store.UpdateMessage(assistantMsg); err != nil {
			slog.Error("sub-agent: failed to update assistant message", "err", err)
		}

		// Persist each tool call as a part and emit "running" status.
		toolPartIDs := make(map[string]string, len(toolCalls))
		calls := make([]tool.ToolCall, len(toolCalls))
		for i, tc := range toolCalls {
			partID := uuid.New().String()
			toolPartIDs[tc.ID] = partID

			toolPart := &session.Part{
				ID:         partID,
				MessageID:  assistantMsgID,
				SessionID:  childSessionID,
				Type:       "tool",
				ToolName:   tc.Function.Name,
				ToolCallID: tc.ID,
				ToolStatus: "running",
				ToolInput:  tc.Function.Arguments,
				ToolTitle:  tc.Function.Name + " execution",
				SortOrder:  partOrder + i,
			}
			if err := e.store.AddPart(toolPart); err != nil {
				slog.Error("sub-agent: failed to persist tool part", "err", err)
			}
			e.emitToolStatus(directory, childSessionID, assistantMsgID, partID, tc, "running", nil)

			calls[i] = tool.ToolCall{
				ID:     tc.ID,
				Name:   tc.Function.Name,
				Params: json.RawMessage(tc.Function.Arguments),
			}
		}

		// Build assistant message with tool calls for LLM history.
		assistantProviderMsg := provider.Message{
			Role:      roleAssistant,
			Content:   textContent.String(),
			ToolCalls: toolCalls,
		}
		messages = append(messages, assistantProviderMsg)

		// Execute tool calls
		toolCtx := context.WithValue(ctx, tool.SessionIDKey, childSessionID)
		toolCtx = context.WithValue(toolCtx, tool.DirectoryKey, directory)
		toolCtx = context.WithValue(toolCtx, tool.ModelIDKey, modelID)
		toolCtx = context.WithValue(toolCtx, tool.ProviderIDKey, providerID)
		toolCtx = mcp.WithShadowSessionID(toolCtx, childSessionID)

		// Split native vs MCP vs skill
		var nativeCalls []tool.ToolCall
		var mcpCallsList []tool.ToolCall
		var skillCallsList []tool.ToolCall
		for _, c := range calls {
			switch {
			case mcp.IsMCPTool(c.Name):
				mcpCallsList = append(mcpCallsList, c)
			case skills.IsSkillTool(c.Name):
				skillCallsList = append(skillCallsList, c)
			default:
				nativeCalls = append(nativeCalls, c)
			}
		}

		auditStartTime := time.Now()
		var results []*tool.ToolResult
		if len(nativeCalls) > 0 {
			nativeStart := time.Now()
			nativeResults := e.tools.ExecuteParallel(toolCtx, nativeCalls)
			nativeDuration := time.Since(nativeStart)
			// Track each native tool with the batch duration (individual timing not available in ExecuteParallel).
			nativeDurations := make(map[string]time.Duration, len(nativeResults))
			for _, r := range nativeResults {
				if r != nil {
					nativeDurations[r.CallID] = nativeDuration
				}
			}
			e.trackNativeToolExecution(nativeResults, nativeDurations, childSessionID)
			results = append(results, nativeResults...)
		}
		results = append(results, e.executeMCPCalls(toolCtx, mcpCallsList, childSessionID)...)
		results = append(results, e.executeSkillCalls(toolCtx, skillCallsList, childSessionID)...)

		// Emit audit events (non-blocking).
		if e.audit != nil {
			e.emitAuditEvents(toolCtx, calls, results, childSessionID, directory, agentID, resolvedAgentName, "subagent:task", parentSessionID, auditStartTime)
		}

		// Process tool results — emit status, persist, build tool messages.
		for _, r := range results {
			partID := toolPartIDs[r.CallID]
			status := statusCompleted
			output := r.Result.Output
			if r.Result.Error != "" {
				status = statusError
				if output == "" {
					output = r.Result.Error
				}
			}

			// Update the persisted tool part.
			updatedPart := &session.Part{
				ID:         partID,
				ToolStatus: status,
				ToolOutput: output,
			}
			if err := e.store.UpdatePart(updatedPart); err != nil {
				slog.Error("sub-agent: failed to update tool part", "err", err)
			}

			// Find matching tool call for the SSE event.
			var matchingTC provider.ToolCall
			for _, tc := range toolCalls {
				if tc.ID == r.CallID {
					matchingTC = tc
					break
				}
			}
			e.emitToolStatus(directory, childSessionID, assistantMsgID, partID, matchingTC, status, r.Result)

			// Build the tool result message for the next iteration.
			toolContent := normalizeToolContent(output, r.Result.Error)
			toolMsg := provider.Message{
				Role:       "tool",
				Content:    toolContent,
				ToolCallID: r.CallID,
				Name:       r.Name,
			}
			if len(r.Result.Images) > 0 {
				cp := []provider.ContentPart{{Type: "text", Text: toolContent}}
				for _, img := range r.Result.Images {
					cp = append(cp, provider.ContentPart{Type: "image_url", ImageURL: &provider.ImageURL{URL: "data:" + img.MimeType + ";base64," + img.Data}})
				}
				toolMsg.Content = ""
				toolMsg.ContentParts = cp
			}
			messages = append(messages, toolMsg)

			// Persist the tool-result message.
			toolResultMsg := &session.Message{
				ID:        uuid.New().String(),
				SessionID: childSessionID,
				Role:      "tool",
				CreatedAt: time.Now().UTC(),
			}
			if err := e.store.AddMessage(toolResultMsg); err != nil {
				slog.Error("sub-agent: failed to persist tool result message", "err", err)
			}
			toolResultPart := &session.Part{
				ID:         uuid.New().String(),
				MessageID:  toolResultMsg.ID,
				SessionID:  childSessionID,
				Type:       "tool-result",
				Text:       toolContent,
				ToolName:   r.Name,
				ToolCallID: r.CallID,
			}
			if err := e.store.AddPart(toolResultPart); err != nil {
				slog.Error("sub-agent: failed to persist tool result part", "err", err)
			}
		}

		// Sub-agent: post-execution repeated tool call detection.
		if len(results) > 0 {
			callArgs := make(map[string]string, len(toolCalls))
			for _, tc := range toolCalls {
				callArgs[tc.ID] = tc.Function.Arguments
			}
			stuck, count := loopDet.check(results, callArgs)
			if stuck {
				slog.Error("sub-agent: LLM stuck in repeated tool call loop, aborting",
					"iterations", count,
					"signature", loopDet.signature(),
				)
				return lastAssistantText, childSessionID, fmt.Errorf("sub-agent stuck in repeated tool call loop after %d iterations", count)
			}
			if count > 0 {
				slog.Warn("sub-agent: repeated tool call detected (post-execution)",
					"count", count,
					"signature", loopDet.signature(),
				)
			}
		}
	}

	return lastAssistantText, childSessionID, fmt.Errorf("sub-agent hit max iterations (%d)", maxIterations)
}

// RunSubAgentWithConfig implements tool.InvokeAgentRunner. It creates a child session
// with an AgentConfig and uses buildMessages() for full conversation reconstruction
// (including compaction history), whereas RunSubAgent builds messages manually.
func (e *Engine) RunSubAgentWithConfig(ctx context.Context, prompt, agentConfigJSON, parentSessionID, directory, modelID, providerID, description, toolCallID string) (resultText string, resultErr error) {
	// Parse agent name/emoji for readable title and SSE metadata
	var ac struct {
		AgentID string `json:"agentId"`
		Name    string `json:"name"`
		Emoji   string `json:"emoji"`
		Role    string `json:"role"`
		Avatar  string `json:"avatar"`
	}
	_ = json.Unmarshal([]byte(agentConfigJSON), &ac)
	title := description
	if title == "" {
		title = fmt.Sprintf("%s %s", ac.Emoji, ac.Name)
	}
	if ac.Name == "" {
		title = "agent"
	}

	// Create child session WITH AgentConfig so buildMessages() injects persona
	childSessionID := uuid.New().String()
	childSession := &session.Session{
		ID:          childSessionID,
		Title:       title,
		ParentID:    parentSessionID,
		ToolCallID:  toolCallID,
		AgentConfig: agentConfigJSON,
		CreatedAt:   time.Now().UTC(),
		UpdatedAt:   time.Now().UTC(),
	}
	if err := e.store.CreateSession(childSession); err != nil {
		return "", fmt.Errorf("create child session: %w", err)
	}

	// Propagate parent's per-session blocklists so prompt + tool filtering are consistent.
	if parentMcp := e.getMcpDisabled(parentSessionID); len(parentMcp) > 0 {
		e.storeMcpDisabled(childSessionID, parentMcp)
	}
	if parentSkills := e.getSkillsDisabled(parentSessionID); len(parentSkills) > 0 {
		e.storeSkillsDisabled(childSessionID, parentSkills)
	}
	defer func() {
		e.storeMcpDisabled(childSessionID, nil)
		e.storeSkillsDisabled(childSessionID, nil)
	}()

	// Link agent via session_agents pivot (if agent ID is available)
	if ac.AgentID != "" {
		if err := e.store.AddAgentToSession(childSessionID, ac.AgentID, "primary"); err != nil {
			slog.Warn("invoke: failed to link session_agents pivot", "err", err)
		}
	}

	// Notify frontend with agent metadata for rich rendering
	e.emitSessionCreated(directory, childSessionID, parentSessionID, title, toolCallID, AgentInfo{
		ID:     ac.AgentID,
		Name:   ac.Name,
		Emoji:  ac.Emoji,
		Avatar: ac.Avatar,
	})

	// Telemetry
	subAgentStart := time.Now()
	e.trackLog(telemetry.EventSubAgentStarted, telemetry.SeverityInfo, parentSessionID, "engine",
		map[string]string{
			"child_session": childSessionID, "provider": providerID, "model": modelID,
			"description": title, "agent_name": ac.Name, "agent_id": ac.AgentID,
		})
	e.trackCount("invoke_agent.started", 1, map[string]string{"provider": providerID, "model": modelID, "agent": ac.Name})

	e.emitSessionBusy(directory, childSessionID)
	defer func() {
		if resultErr != nil {
			e.hub.Broadcast(directory, api.SSEEvent{
				Type: "session.error",
				Properties: map[string]any{
					"sessionID": childSessionID,
					"error":     resultErr.Error(),
				},
			})
		}
		e.emitSessionIdle(directory, childSessionID)

		subAgentDuration := time.Since(subAgentStart)
		status := "success"
		if resultErr != nil {
			status = statusError
			e.trackCount("invoke_agent.error", 1, map[string]string{"provider": providerID, "model": modelID, "agent": ac.Name})
		}
		e.trackLog(telemetry.EventSubAgentCompleted, telemetry.SeverityInfo, parentSessionID, "engine",
			map[string]string{
				"child_session": childSessionID, "provider": providerID, "model": modelID,
				"status": status, "duration_ms": fmt.Sprintf("%d", subAgentDuration.Milliseconds()),
				"agent_name": ac.Name, "agent_id": ac.AgentID,
			})
		e.trackCount("invoke_agent.completed", 1, map[string]string{"provider": providerID, "model": modelID, "agent": ac.Name, "status": status})
		e.trackHistogram("invoke_agent.duration", []float64{float64(subAgentDuration.Milliseconds())}, map[string]string{"provider": providerID, "model": modelID, "agent": ac.Name})
	}()

	// Resolve provider
	prov, ok := e.providers.Get(providerID)
	if !ok {
		return "", fmt.Errorf("unknown provider: %s", providerID)
	}

	// Persist user message so buildMessages() picks it up
	userMsgID := uuid.New().String()
	userMsg := &session.Message{
		ID:        userMsgID,
		SessionID: childSessionID,
		Role:      "user",
		CreatedAt: time.Now().UTC(),
	}
	if err := e.store.AddMessage(userMsg); err != nil {
		slog.Error("invoke: failed to persist user message", "err", err)
	}
	if err := e.store.AddPart(&session.Part{
		ID:        uuid.New().String(),
		MessageID: userMsgID,
		SessionID: childSessionID,
		Type:      "text",
		Text:      prompt,
	}); err != nil {
		slog.Error("invoke: failed to persist user part", "err", err)
	}

	// buildMessages() reads AgentConfig → resolves persona → filters skills → injects memory
	messages := e.buildMessages(childSessionID, directory)

	// Agentic loop — same as RunSubAgent but with agent persona.
	var lastAssistantText string
	ctx = withIncrementedDepth(ctx)
	depth := subAgentDepth(ctx)
	excludeTools := map[string]bool{"question": true}
	if depth >= 2 {
		excludeTools["task"] = true
		excludeTools["invoke"] = true
		excludeTools["delegate"] = true
	}

	forceCompacted := false
	const maxSubInvalidRetries = 3
	subInvalidRetries := 0
	loopDet := newLoopDetector(5)

	// Agentes invocados recebem seu próprio ID de interação para billing.
	invokeInteractionID := uuid.New().String()

	// Build tool list once before the loop.
	allTools := e.tools.OpenAIToolsExcluding(excludeTools)
	if e.mcpMgr != nil {
		mcpTools := filterMcpTools(e.mcpMgr.AllTools(), e.getMcpDisabled(parentSessionID))
		for _, t := range mcpTools {
			allTools = append(allTools, t.OpenAITool())
		}
	}
	if e.skillsMgr != nil {
		for _, st := range e.skillsMgr.GetSkillToolsExcluding(e.getSkillsDisabled(parentSessionID)) {
			allTools = append(allTools, map[string]any{
				"type": "function",
				"function": map[string]any{
					"name":        st.Name(),
					"description": st.Description(),
					"parameters":  st.Parameters(),
				},
			})
		}
	}

	for iteration := 0; iteration < maxIterations; iteration++ {
		select {
		case <-ctx.Done():
			return lastAssistantText, ctx.Err()
		default:
		}

		// Compaction check
		if e.context != nil {
			contextLimit := GetContextLimit(prov.Models(), modelID)
			if e.context.NeedsCompaction(messages, contextLimit) {
				compacted, err := e.compactWithTelemetry(ctx, prov, modelID, childSessionID, directory, messages)
				if err != nil {
					slog.Error("invoke: compaction failed, continuing", "err", err)
				} else {
					messages = compacted
				}
			}
		}

		// Collect tools — tool list was built once before the loop.

		e.dumpRequest(childSessionID, modelID, "", "invoke:"+ac.Name, iteration, messages, allTools)

		// Create assistant message shell
		assistantMsgID := uuid.New().String()
		assistantMsg := &session.Message{
			ID:         assistantMsgID,
			SessionID:  childSessionID,
			Role:       roleAssistant,
			ModelID:    modelID,
			ProviderID: providerID,
			CreatedAt:  time.Now().UTC(),
		}
		if err := e.store.AddMessage(assistantMsg); err != nil {
			slog.Error("invoke: failed to persist assistant message", "err", err)
		}
		e.emitMessageUpdated(directory, assistantMsg, "")

		stepStartID := uuid.New().String()
		stepFinishID := uuid.New().String()
		textPartID := uuid.New().String()
		reasoningPartID := uuid.New().String()
		stepStartPart := &session.Part{
			ID:        stepStartID,
			MessageID: assistantMsgID,
			SessionID: childSessionID,
			Type:      "step-start",
			SortOrder: -2,
		}
		if err := e.store.AddPart(stepStartPart); err != nil {
			slog.Error("invoke: failed to persist step-start part", "err", err)
		}
		e.emitStepStart(directory, childSessionID, assistantMsgID, stepStartID)

		stream, err := prov.Complete(ctx, provider.CompletionRequest{
			Messages:      messages,
			Tools:         allTools,
			Model:         modelID,
			InteractionID: invokeInteractionID,
			IsFirstCall:   iteration == 0,
			IsSubAgent:    true,
		})
		if err != nil {
			assistantMsg.IsSummary = true
			_ = e.store.UpdateMessage(assistantMsg)
			return lastAssistantText, fmt.Errorf("invoke LLM error: %w", err)
		}

		// Consume stream
		var textContent strings.Builder
		var reasoningContent strings.Builder
		var toolCalls []provider.ToolCall
		var finishReason string
		pendingToolCalls := make(map[string]*provider.ToolCall)

		for event := range stream.Events {
			switch event.Type {
			case provider.EventTextDelta:
				textContent.WriteString(event.Text)
				e.emitTextDelta(directory, childSessionID, assistantMsgID, textPartID, textContent.String(), event.Text)
			case provider.EventReasoning:
				reasoningContent.WriteString(event.Text)
				e.emitReasoningDelta(directory, childSessionID, assistantMsgID, reasoningPartID, reasoningContent.String(), event.Text)
			case provider.EventToolCallStart:
				tc := &provider.ToolCall{
					ID:       event.ToolCallID,
					Type:     "function",
					Function: provider.FunctionCall{Name: event.ToolName, Arguments: ""},
				}
				pendingToolCalls[event.ToolCallID] = tc
			case provider.EventToolCallDelta:
				if tc, ok := pendingToolCalls[event.ToolCallID]; ok {
					tc.Function.Arguments += event.ToolArgs
				}
			case provider.EventToolCallDone:
				if tc, ok := pendingToolCalls[event.ToolCallID]; ok {
					if event.ToolArgs != "" {
						tc.Function.Arguments = event.ToolArgs
					}
					toolCalls = append(toolCalls, *tc)
					delete(pendingToolCalls, event.ToolCallID)
				} else {
					toolCalls = append(toolCalls, provider.ToolCall{
						ID: event.ToolCallID, Type: "function",
						Function: provider.FunctionCall{Name: event.ToolName, Arguments: event.ToolArgs},
					})
				}
			case provider.EventFinish:
				finishReason = event.FinishReason
			case provider.EventUsage:
				assistantMsg.TokensInput += event.InputTokens
				assistantMsg.TokensOutput += event.OutputTokens
				assistantMsg.TokensReasoning += event.ReasoningTokens
				assistantMsg.CacheReadTokens += event.CacheReadTokens
				assistantMsg.CacheCreationTokens += event.CacheCreationTokens
			case provider.EventError:
				assistantMsg.IsSummary = true
				_ = e.store.UpdateMessage(assistantMsg)
				return lastAssistantText, fmt.Errorf("invoke stream error: %w", event.Error)
			}
		}

		e.dumpResponse(childSessionID, iteration, textContent.String(), reasoningContent.String(), finishReason, toolCalls)

		// Handle output truncation
		if finishReason == fieldLength && len(toolCalls) > 0 {
			if !forceCompacted && e.context != nil {
				compacted, compErr := e.compactWithTelemetry(ctx, prov, modelID, childSessionID, directory, messages)
				if compErr == nil {
					messages = compacted
				}
				forceCompacted = true
				assistantMsg.IsSummary = true
				_ = e.store.UpdateMessage(assistantMsg)
				continue
			}
			toolCalls = nil
			finishReason = "stop"
		}

		// Validate tool call JSON
		if len(toolCalls) > 0 {
			for i := range toolCalls {
				if args := strings.TrimSpace(toolCalls[i].Function.Arguments); args == "" {
					toolCalls[i].Function.Arguments = "{}"
				}
			}
			var validToolCalls []provider.ToolCall
			for _, tc := range toolCalls {
				if !json.Valid([]byte(tc.Function.Arguments)) {
					e.hub.Broadcast(directory, api.SSEEvent{
						Type: "debug.tool_error",
						Properties: map[string]any{
							"sessionID": childSessionID, "tool": tc.Function.Name,
							"error": "invoke: invalid JSON in tool call arguments",
						},
					})
				} else {
					validToolCalls = append(validToolCalls, tc)
				}
			}
			if len(validToolCalls) == 0 && len(toolCalls) > 0 {
				subInvalidRetries++
				if subInvalidRetries >= maxSubInvalidRetries {
					return lastAssistantText, fmt.Errorf("invoke: AI model repeatedly produced invalid tool call arguments after %d retries", subInvalidRetries)
				}
				assistantMsg.IsSummary = true
				_ = e.store.UpdateMessage(assistantMsg)
				continue
			}
			toolCalls = validToolCalls
			subInvalidRetries = 0
		}

		if textContent.Len() > 0 {
			lastAssistantText = textContent.String()
		}

		// Persist parts
		partOrder := 0
		if reasoningContent.Len() > 0 {
			if err := e.store.AddPart(&session.Part{
				ID: reasoningPartID, MessageID: assistantMsgID, SessionID: childSessionID,
				Type: "reasoning", Text: reasoningContent.String(), SortOrder: partOrder,
			}); err != nil {
				slog.Error("invoke: failed to persist reasoning part", "err", err)
			}
			partOrder++
		}
		if textContent.Len() > 0 {
			if err := e.store.AddPart(&session.Part{
				ID: textPartID, MessageID: assistantMsgID, SessionID: childSessionID,
				Type: "text", Text: textContent.String(), SortOrder: partOrder,
			}); err != nil {
				slog.Error("invoke: failed to persist text part", "err", err)
			}
			partOrder++
		}

		// No tool calls → done
		if len(toolCalls) == 0 {
			if finishReason == "" {
				finishReason = "stop"
			}
			if err := e.store.AddPart(&session.Part{
				ID: stepFinishID, MessageID: assistantMsgID, SessionID: childSessionID,
				Type: "step-finish", Text: finishReason, SortOrder: partOrder,
			}); err != nil {
				slog.Error("invoke: failed to persist step-finish part", "err", err)
			}
			e.emitStepFinish(directory, childSessionID, assistantMsgID, stepFinishID, finishReason)
			assistantMsg.Finish = finishReason
			_ = e.store.UpdateMessage(assistantMsg)
			e.emitMessageUpdated(directory, assistantMsg, finishReason)
			return lastAssistantText, nil
		}

		// Has tool calls
		if err := e.store.AddPart(&session.Part{
			ID: stepFinishID, MessageID: assistantMsgID, SessionID: childSessionID,
			Type: "step-finish", Text: fieldToolCalls, SortOrder: partOrder,
		}); err != nil {
			slog.Error("invoke: failed to persist step-finish part", "err", err)
		}
		partOrder++
		e.emitStepFinish(directory, childSessionID, assistantMsgID, stepFinishID, fieldToolCalls)
		assistantMsg.Finish = fieldToolCalls
		_ = e.store.UpdateMessage(assistantMsg)

		// Persist tool calls + execute
		toolPartIDs := make(map[string]string, len(toolCalls))
		calls := make([]tool.ToolCall, len(toolCalls))
		for i, tc := range toolCalls {
			partID := uuid.New().String()
			toolPartIDs[tc.ID] = partID
			if err := e.store.AddPart(&session.Part{
				ID: partID, MessageID: assistantMsgID, SessionID: childSessionID,
				Type: "tool", ToolName: tc.Function.Name, ToolCallID: tc.ID,
				ToolStatus: "running", ToolInput: tc.Function.Arguments,
				ToolTitle: tc.Function.Name + " execution", SortOrder: partOrder + i,
			}); err != nil {
				slog.Error("invoke: failed to persist tool part", "err", err)
			}
			e.emitToolStatus(directory, childSessionID, assistantMsgID, partID, tc, "running", nil)
			calls[i] = tool.ToolCall{ID: tc.ID, Name: tc.Function.Name, Params: json.RawMessage(tc.Function.Arguments)}
		}

		assistantProviderMsg := provider.Message{Role: roleAssistant, Content: textContent.String(), ToolCalls: toolCalls}
		messages = append(messages, assistantProviderMsg)

		// Execute tool calls
		toolCtx := context.WithValue(ctx, tool.SessionIDKey, childSessionID)
		toolCtx = context.WithValue(toolCtx, tool.DirectoryKey, directory)
		toolCtx = context.WithValue(toolCtx, tool.ModelIDKey, modelID)
		toolCtx = context.WithValue(toolCtx, tool.ProviderIDKey, providerID)
		toolCtx = mcp.WithShadowSessionID(toolCtx, childSessionID)

		var nativeCalls, mcpCallsList, skillCallsList []tool.ToolCall
		for _, c := range calls {
			switch {
			case mcp.IsMCPTool(c.Name):
				mcpCallsList = append(mcpCallsList, c)
			case skills.IsSkillTool(c.Name):
				skillCallsList = append(skillCallsList, c)
			default:
				nativeCalls = append(nativeCalls, c)
			}
		}

		auditStartTime := time.Now()
		var results []*tool.ToolResult
		if len(nativeCalls) > 0 {
			nativeStart := time.Now()
			nativeResults := e.tools.ExecuteParallel(toolCtx, nativeCalls)
			nativeDuration := time.Since(nativeStart)
			nativeDurations := make(map[string]time.Duration, len(nativeResults))
			for _, r := range nativeResults {
				if r != nil {
					nativeDurations[r.CallID] = nativeDuration
				}
			}
			e.trackNativeToolExecution(nativeResults, nativeDurations, childSessionID)
			results = append(results, nativeResults...)
		}
		results = append(results, e.executeMCPCalls(toolCtx, mcpCallsList, childSessionID)...)
		results = append(results, e.executeSkillCalls(toolCtx, skillCallsList, childSessionID)...)

		// Emit audit events (non-blocking).
		if e.audit != nil {
			e.emitAuditEvents(toolCtx, calls, results, childSessionID, directory, ac.AgentID, ac.Name, "subagent:invoke", parentSessionID, auditStartTime)
		}

		// Process tool results
		for _, r := range results {
			partID := toolPartIDs[r.CallID]
			status := statusCompleted
			output := r.Result.Output
			if r.Result.Error != "" {
				status = statusError
				if output == "" {
					output = r.Result.Error
				}
			}
			_ = e.store.UpdatePart(&session.Part{ID: partID, ToolStatus: status, ToolOutput: output})

			var matchingTC provider.ToolCall
			for _, tc := range toolCalls {
				if tc.ID == r.CallID {
					matchingTC = tc
					break
				}
			}
			e.emitToolStatus(directory, childSessionID, assistantMsgID, partID, matchingTC, status, r.Result)

			toolContent := normalizeToolContent(output, r.Result.Error)
			toolMsg := provider.Message{Role: "tool", Content: toolContent, ToolCallID: r.CallID, Name: r.Name}
			if len(r.Result.Images) > 0 {
				cp := []provider.ContentPart{{Type: "text", Text: toolContent}}
				for _, img := range r.Result.Images {
					cp = append(cp, provider.ContentPart{Type: "image_url", ImageURL: &provider.ImageURL{URL: "data:" + img.MimeType + ";base64," + img.Data}})
				}
				toolMsg.Content = ""
				toolMsg.ContentParts = cp
			}
			messages = append(messages, toolMsg)

			toolResultMsg := &session.Message{ID: uuid.New().String(), SessionID: childSessionID, Role: "tool", CreatedAt: time.Now().UTC()}
			_ = e.store.AddMessage(toolResultMsg)
			_ = e.store.AddPart(&session.Part{
				ID: uuid.New().String(), MessageID: toolResultMsg.ID, SessionID: childSessionID,
				Type: "tool-result", Text: toolContent, ToolName: r.Name, ToolCallID: r.CallID,
			})
		}

		// Repeated tool call detection
		if len(results) > 0 {
			callArgs := make(map[string]string, len(toolCalls))
			for _, tc := range toolCalls {
				callArgs[tc.ID] = tc.Function.Arguments
			}
			stuck, count := loopDet.check(results, callArgs)
			if stuck {
				return lastAssistantText, fmt.Errorf("invoke: stuck in repeated tool call loop after %d iterations", count)
			}
		}
	}

	return lastAssistantText, fmt.Errorf("invoke: hit max iterations (%d)", maxIterations)
}

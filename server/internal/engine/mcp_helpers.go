package engine

import (
	"context"
	"fmt"
	"log/slog"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/kear07/ghost-server/internal/mcp"
	"github.com/kear07/ghost-server/internal/provider"
	"github.com/kear07/ghost-server/internal/session"
	"github.com/kear07/ghost-server/internal/skills"
	"github.com/kear07/ghost-server/internal/telemetry"
	"github.com/kear07/ghost-server/internal/tool"
)

// executeMCPCalls runs MCP tool calls in parallel and returns the results.
// Each call is executed in its own goroutine with panic recovery.
// Emits tool.execution.count, tool.execution.duration, and tool.execution.error metrics.
func (e *Engine) executeMCPCalls(ctx context.Context, calls []tool.ToolCall, sessionID string) []*tool.ToolResult {
	if len(calls) == 0 || e.mcpMgr == nil {
		return nil
	}

	var wg sync.WaitGroup
	results := make([]*tool.ToolResult, len(calls))

	for i, c := range calls {
		wg.Add(1)
		go func(idx int, call tool.ToolCall) {
			defer wg.Done()
			start := time.Now()

			// Extract MCP server name from tool name ("server__toolname" → "server").
			serverName := extractMCPServer(call.Name)

			defer func() {
				if r := recover(); r != nil {
					slog.Error("panic in MCP tool execution", "tool", call.Name, "panic", r)
					results[idx] = &tool.ToolResult{
						CallID: call.ID,
						Name:   call.Name,
						Result: &tool.Result{Error: fmt.Sprintf("MCP tool panicked: %v", r)},
					}
					e.trackToolExecution(call.Name, "mcp", serverName, time.Since(start), true, sessionID)
					// Emit dedicated panic telemetry — panics are bugs that deserve special tracking.
					e.trackLog(telemetry.EventErrorOccurred, telemetry.SeverityError, sessionID, "engine", map[string]string{
						"error_category": "panic",
						"tool_name":      call.Name,
						"tool_type":      "mcp",
						"panic_value":    fmt.Sprintf("%v", r),
					})
				}
			}()

			mcpResult, err := e.mcpMgr.CallTool(ctx, call.Name, call.Params)
			duration := time.Since(start)

			if err != nil {
				results[idx] = &tool.ToolResult{
					CallID: call.ID,
					Name:   call.Name,
					Result: &tool.Result{Error: err.Error()},
				}
				e.trackToolExecution(call.Name, "mcp", serverName, duration, true, sessionID)
				return
			}

			output, images := convertMCPContent(mcpResult)
			res := &tool.Result{Output: output, Images: images}
			isError := mcpResult.IsError
			if isError {
				res.Error = output
				res.Output = ""
			}
			results[idx] = &tool.ToolResult{
				CallID: call.ID,
				Name:   call.Name,
				Result: res,
			}
			e.trackToolExecution(call.Name, "mcp", serverName, duration, isError, sessionID)
		}(i, c)
	}

	wg.Wait()
	return results
}

// convertMCPContent extracts content from an MCP CallToolResult.
// Handles text, image, and resource content types per MCP spec.
// Returns text output and any images found (base64-encoded) so they can be
// forwarded to the LLM as vision content parts.
func convertMCPContent(result *mcp.CallToolResult) (string, []tool.ImageData) {
	var output string
	var images []tool.ImageData
	for _, item := range result.Content {
		var part string
		switch item.Type {
		case "text":
			part = item.Text
		case "image":
			mime := item.MimeType
			if mime == "" {
				mime = "image/png"
			}
			if item.Data != "" {
				images = append(images, tool.ImageData{MimeType: mime, Data: item.Data})
				part = fmt.Sprintf("[image: %s, %d bytes]", mime, len(item.Data))
			}
		case "resource":
			if item.Resource != nil {
				switch {
				case item.Resource.Text != "":
					part = fmt.Sprintf("[resource: %s]\n%s", item.Resource.URI, item.Resource.Text)
				case item.Resource.Blob != "":
					mime := item.Resource.MimeType
					if mime == "" {
						mime = "application/octet-stream"
					}
					part = fmt.Sprintf("[resource: %s, %s, %d bytes base64]", item.Resource.URI, mime, len(item.Resource.Blob))
				default:
					part = fmt.Sprintf("[resource: %s]", item.Resource.URI)
				}
			}
		default:
			// Unknown type — include text if present, otherwise skip
			if item.Text != "" {
				part = item.Text
			}
		}

		if part != "" {
			if output != "" {
				output += "\n"
			}
			output += part
		}
	}
	return output, images
}

// executeSkillCalls runs skill tool calls in parallel and returns the results.
// Each call is executed in its own goroutine with panic recovery.
// Emits tool.execution.count, tool.execution.duration, and tool.execution.error metrics.
func (e *Engine) executeSkillCalls(ctx context.Context, calls []tool.ToolCall, sessionID string) []*tool.ToolResult {
	if len(calls) == 0 || e.skillsMgr == nil {
		return nil
	}

	// Build lookup map
	skillTools := e.skillsMgr.GetSkillTools()
	skillToolMap := make(map[string]*skills.SkillTool, len(skillTools))
	for _, st := range skillTools {
		skillToolMap[st.Name()] = st
	}

	var wg sync.WaitGroup
	results := make([]*tool.ToolResult, len(calls))

	for i, c := range calls {
		wg.Add(1)
		go func(idx int, call tool.ToolCall) {
			defer wg.Done()
			start := time.Now()

			defer func() {
				if r := recover(); r != nil {
					slog.Error("panic in skill tool execution", "skill", call.Name, "panic", r)
					results[idx] = &tool.ToolResult{
						CallID: call.ID,
						Name:   call.Name,
						Result: &tool.Result{Error: fmt.Sprintf("skill tool panicked: %v", r)},
					}
					e.trackToolExecution(call.Name, "skill", "", time.Since(start), true, sessionID)
					// Emit dedicated panic telemetry.
					e.trackLog(telemetry.EventErrorOccurred, telemetry.SeverityError, sessionID, "engine", map[string]string{
						"error_category": "panic",
						"tool_name":      call.Name,
						"tool_type":      "skill",
						"panic_value":    fmt.Sprintf("%v", r),
					})
				}
			}()

			st, ok := skillToolMap[call.Name]
			if !ok {
				results[idx] = &tool.ToolResult{
					CallID: call.ID,
					Name:   call.Name,
					Result: &tool.Result{Error: fmt.Sprintf("skill tool %q not found", call.Name)},
				}
				e.trackToolExecution(call.Name, "skill", "", time.Since(start), true, sessionID)
				return
			}

			res, err := st.Execute(ctx, call.Params)
			duration := time.Since(start)

			if err != nil {
				results[idx] = &tool.ToolResult{
					CallID: call.ID,
					Name:   call.Name,
					Result: &tool.Result{Error: err.Error()},
				}
				e.trackToolExecution(call.Name, "skill", "", duration, true, sessionID)
				return
			}

			isError := res != nil && res.Error != ""
			results[idx] = &tool.ToolResult{
				CallID: call.ID,
				Name:   call.Name,
				Result: res,
			}
			e.trackToolExecution(call.Name, "skill", "", duration, isError, sessionID)
		}(i, c)
	}

	wg.Wait()
	return results
}

// ─── Telemetry Helpers ──────────────────────────────────────────────────

// trackToolExecution emits metrics for a single tool execution.
// This covers native, MCP, and skill tools with unified metric names:
//
//	tool.execution.count     — counter, +1 per call
//	tool.execution.duration  — histogram, ms
//	tool.execution.error     — counter, +1 on failure
//
// Labels: tool_name, tool_type (native/mcp/skill), mcp_server (MCP only).
func (e *Engine) trackToolExecution(toolName, toolType, mcpServer string, duration time.Duration, isError bool, sessionID string) {
	if e.telemetry == nil {
		return
	}

	attrs := map[string]string{
		"tool_name": toolName,
		"tool_type": toolType,
	}
	if mcpServer != "" {
		attrs["mcp_server"] = mcpServer
	}

	e.trackCount("tool.execution.count", 1, attrs)
	e.trackHistogram("tool.execution.duration", []float64{float64(duration.Milliseconds())}, attrs)

	if isError {
		e.trackCount("tool.execution.error", 1, attrs)
	}

	// Log event for structured analytics (complements the metrics above).
	logAttrs := map[string]string{
		"tool_name":   toolName,
		"tool_type":   toolType,
		"duration_ms": strconv.FormatInt(duration.Milliseconds(), 10),
		"status":      "success",
	}
	if mcpServer != "" {
		logAttrs["mcp_server"] = mcpServer
	}
	if isError {
		logAttrs["status"] = "error"
	}
	e.trackLog(telemetry.EventToolExecuted, telemetry.SeverityInfo, sessionID, "engine", logAttrs)
}

// trackNativeToolExecution is called from the main engine loop after native tools finish.
// It accepts the tool results to determine success/failure per tool.
func (e *Engine) trackNativeToolExecution(results []*tool.ToolResult, durations map[string]time.Duration, sessionID string) {
	if e.telemetry == nil {
		return
	}
	for _, r := range results {
		if r == nil {
			continue
		}
		dur := durations[r.CallID]
		isError := r.Result != nil && r.Result.Error != ""
		e.trackToolExecution(r.Name, "native", "", dur, isError, sessionID)
	}
}

// extractMCPServer extracts the MCP server name from a fully-qualified tool name.
// MCP tools use the format "server__toolname" (double underscore separator).
// Returns empty string if no separator found.
func extractMCPServer(toolName string) string {
	if idx := strings.Index(toolName, "__"); idx > 0 {
		return toolName[:idx]
	}
	return ""
}

// trackCompaction emits metrics when a context compaction occurs.
// Emits:
//
//	compaction.count         — counter, +1 per compaction
//	compaction.tokens.before — histogram, tokens before compaction
//	compaction.tokens.after  — histogram, tokens after compaction
//	compaction.ratio         — histogram, compression ratio (after/before)
//	compaction.duration      — histogram, ms
func (e *Engine) trackCompaction(sessionID string, tokensBefore, tokensAfter int, duration time.Duration) {
	if e.telemetry == nil {
		return
	}

	attrs := map[string]string{}

	e.trackCount("compaction.count", 1, attrs)
	e.trackHistogram("compaction.tokens.before", []float64{float64(tokensBefore)}, attrs)
	e.trackHistogram("compaction.tokens.after", []float64{float64(tokensAfter)}, attrs)
	e.trackHistogram("compaction.duration", []float64{float64(duration.Milliseconds())}, attrs)

	if tokensBefore > 0 {
		ratio := float64(tokensAfter) / float64(tokensBefore) * 100.0
		e.trackHistogram("compaction.ratio", []float64{ratio}, attrs)
	}

	e.trackLog(telemetry.EventCompactionTriggered, "INFO", sessionID, "engine", map[string]string{
		"tokens_before": strconv.Itoa(tokensBefore),
		"tokens_after":  strconv.Itoa(tokensAfter),
		"duration_ms":   strconv.FormatInt(duration.Milliseconds(), 10),
	})
}

// compactWithTelemetry wraps ContextManager.Compact with timing and metrics.
// It measures token count before/after, times the operation, and emits
// compaction metrics via trackCompaction. Use this everywhere instead of
// calling e.context.Compact directly.
func (e *Engine) compactWithTelemetry(
	ctx context.Context,
	prov provider.Provider,
	modelID string,
	sessionID string,
	directory string,
	messages []provider.Message,
) ([]provider.Message, error) {
	tokensBefore := EstimateTokens(messages)
	start := time.Now()

	compacted, err := e.context.Compact(ctx, prov, modelID, sessionID, directory, messages)

	duration := time.Since(start)
	if err != nil {
		// Track failed compaction attempt
		e.trackCount("compaction.error", 1, map[string]string{})
		e.trackLog(telemetry.EventCompactionError, "ERROR", sessionID, "engine", map[string]string{
			"error":         err.Error(),
			"tokens_before": strconv.Itoa(tokensBefore),
			"duration_ms":   strconv.FormatInt(duration.Milliseconds(), 10),
		})
		return compacted, err
	}

	tokensAfter := EstimateTokens(compacted)
	e.trackCompaction(sessionID, tokensBefore, tokensAfter, duration)
	return compacted, nil
}

// compactionResult describes the outcome of a reactiveCompact call.
type compactionResult int

const (
	compactionSucceeded     compactionResult = iota // compacted successfully, caller should retry
	compactionNotApplicable                          // already compacted or no context manager
	compactionFailed                                 // compaction failed, error already emitted
)

// reactiveCompact attempts a force-compaction when the context window is exceeded
// during streaming or LLM completion. Encapsulates error persistence, telemetry,
// and assistant message bookkeeping.
func (e *Engine) reactiveCompact(
	ctx context.Context,
	prov provider.Provider,
	assistantMsg *session.Message,
	messages []provider.Message,
	originalErr error,
	category string,
	sessionID, directory, providerID, modelID string,
	forceCompacted bool,
	logPrefix string,
	trackErrorKey string,
) ([]provider.Message, compactionResult) {
	if forceCompacted || e.context == nil {
		return nil, compactionNotApplicable
	}

	log := slog.With("sessionID", sessionID)
	log.Warn(logPrefix+"token limit exceeded, force-compacting and retrying",
		"err", originalErr,
		"estimatedTokens", EstimateTokens(messages),
	)

	compacted, compErr := e.compactWithTelemetry(ctx, prov, modelID, sessionID, directory, messages)
	if compErr != nil {
		log.Error(logPrefix+"force compaction failed", "err", compErr)
		errMsg := fmt.Sprintf("compaction failed: %v (original error: %v)", compErr, originalErr)
		e.persistErrorOnMessage(assistantMsg, errMsg)
		e.emitError(directory, sessionID, errMsg, category)
		e.trackLog(telemetry.EventErrorOccurred, telemetry.SeverityError, sessionID, "engine",
			map[string]string{
				"error":          trackErrorKey,
				"error_detail":   compErr.Error(),
				"error_category": category,
				"provider":       providerID,
				"model":          modelID,
			})
		e.emitSessionIdle(directory, sessionID)
		return nil, compactionFailed
	}

	log.Info(logPrefix+"force compaction successful, retrying", "newTokens", EstimateTokens(compacted))
	assistantMsg.IsSummary = true
	_ = e.store.UpdateMessage(assistantMsg)
	return compacted, compactionSucceeded
}

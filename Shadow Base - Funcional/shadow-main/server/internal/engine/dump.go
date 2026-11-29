package engine

import (
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"sync/atomic"
	"time"

	"github.com/kear07/ghost-server/internal/provider"
)

// debugDump holds configuration for LLM request/response dumping.
type debugDump struct {
	dir     string
	counter atomic.Int64
}

// DumpRequest represents the serialized outgoing LLM request.
type DumpRequest struct {
	Timestamp string             `json:"timestamp"`
	SessionID string             `json:"session_id"`
	Model     string             `json:"model"`
	Variant   string             `json:"variant,omitempty"`
	Agent     string             `json:"agent,omitempty"`
	Iteration int                `json:"iteration"`
	System    string             `json:"system_prompt"`
	Messages  []provider.Message `json:"messages"`
	Tools     []map[string]any   `json:"tools"`
}

// DumpResponse represents the serialized LLM response.
type DumpResponse struct {
	Timestamp    string              `json:"timestamp"`
	SessionID    string              `json:"session_id"`
	Iteration    int                 `json:"iteration"`
	Text         string              `json:"text,omitempty"`
	Reasoning    string              `json:"reasoning,omitempty"`
	FinishReason string              `json:"finish_reason"`
	ToolCalls    []provider.ToolCall `json:"tool_calls,omitempty"`
}

// EnableDebugDump turns on LLM request/response dumping to the given directory.
func (e *Engine) EnableDebugDump(dir string) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		slog.Error("failed to create dump directory", "dir", dir, "err", err)
		return
	}
	e.dump = &debugDump{dir: dir}
	slog.Info("debug dump enabled", "dir", dir)
}

// dumpRequest writes the outgoing LLM request to a JSON file.
func (e *Engine) dumpRequest(sessionID, model, variant, agent string, iteration int, messages []provider.Message, tools []map[string]any) {
	if e.dump == nil {
		return
	}

	// Extract system prompt from messages[0] if present
	systemPrompt := ""
	var otherMessages []provider.Message
	if len(messages) > 0 && messages[0].Role == roleSystem {
		systemPrompt = messages[0].Content
		otherMessages = messages[1:]
	} else {
		otherMessages = messages
	}

	req := DumpRequest{
		Timestamp: time.Now().UTC().Format(time.RFC3339Nano),
		SessionID: sessionID,
		Model:     model,
		Variant:   variant,
		Agent:     agent,
		Iteration: iteration,
		System:    systemPrompt,
		Messages:  otherMessages,
		Tools:     tools,
	}

	n := e.dump.counter.Add(1)
	filename := fmt.Sprintf("%s_%04d_req.json", sessionID[:8], n)
	path := filepath.Join(e.dump.dir, filename)

	data, err := json.MarshalIndent(req, "", "  ")
	if err != nil {
		slog.Error("dump: failed to marshal request", "err", err)
		return
	}
	if err := os.WriteFile(path, data, 0o644); err != nil {
		slog.Error("dump: failed to write request", "path", path, "err", err)
		return
	}
	slog.Debug("dump: request written", "path", path)
}

// dumpResponse writes the LLM response to a JSON file.
func (e *Engine) dumpResponse(sessionID string, iteration int, text, reasoning, finishReason string, toolCalls []provider.ToolCall) {
	if e.dump == nil {
		return
	}

	resp := DumpResponse{
		Timestamp:    time.Now().UTC().Format(time.RFC3339Nano),
		SessionID:    sessionID,
		Iteration:    iteration,
		Text:         text,
		Reasoning:    reasoning,
		FinishReason: finishReason,
		ToolCalls:    toolCalls,
	}

	n := e.dump.counter.Add(1)
	filename := fmt.Sprintf("%s_%04d_resp.json", sessionID[:8], n)
	path := filepath.Join(e.dump.dir, filename)

	data, err := json.MarshalIndent(resp, "", "  ")
	if err != nil {
		slog.Error("dump: failed to marshal response", "err", err)
		return
	}
	if err := os.WriteFile(path, data, 0o644); err != nil {
		slog.Error("dump: failed to write response", "path", path, "err", err)
		return
	}
	slog.Debug("dump: response written", "path", path)
}

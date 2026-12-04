package engine

import (
	"encoding/base64"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/kear07/ghost-server/internal/provider"
	"github.com/kear07/ghost-server/internal/session"
)

// ---------------------------------------------------------------------------
// Message construction
// ---------------------------------------------------------------------------

// createUserMessage builds a session.Message and its parts from the prompt request.
func (e *Engine) createUserMessage(sessionID string, req PromptRequest) (*session.Message, []*session.Part) {
	msgID := uuid.New().String()
	msg := &session.Message{
		ID:        msgID,
		SessionID: sessionID,
		Role:      "user",
		Agent:     req.Agent, // propaga flag de modo (ex: "retry") pro converter poder filtrar
		CreatedAt: time.Now().UTC(),
	}

	parts := make([]*session.Part, 0, len(req.Parts))
	for i, p := range req.Parts {
		part := &session.Part{
			ID:        uuid.New().String(),
			MessageID: msgID,
			SessionID: sessionID,
			Type:      p.Type,
			SortOrder: i,
		}
		switch p.Type {
		case "text":
			part.Text = p.Text
		case "file":
			// Resolve file path: prefer FilePath, fall back to extracting from file:// URL,
			// then fall back to data URI from URL field.
			fp := p.FilePath
			if fp == "" && strings.HasPrefix(p.URL, "file://") {
				fp = strings.TrimPrefix(p.URL, "file://")
			}
			if fp == "" && strings.HasPrefix(p.URL, "data:") {
				// Legacy: data URI sent directly — store as-is for buildMessages
				fp = p.URL
			}
			part.Text = fp // store absolute path (or data URI as fallback)
			part.ToolTitle = p.Filename
			part.ToolInput = p.Mime // store MIME type for API response
		}
		parts = append(parts, part)
	}

	return msg, parts
}

// buildMessages reconstructs the full LLM conversation from persisted state.
// directory is the user's currently selected working directory (from DirectorySelector);
// when non-empty, an instruction is injected into the system prompt telling the LLM
// to prioritise that directory when searching for files or gathering context.
func (e *Engine) buildMessages(sessionID, directory string, agentIDOverride ...string) []provider.Message {
	agent := e.resolveMessageAgent(sessionID, agentIDOverride...)

	// --- System prompt assembly ---
	// Structured XML template with go:embed.
	sysPrompt := e.buildSystemPromptV2(sessionID, directory, agent)

	msgs := []provider.Message{
		{Role: "system", Content: sysPrompt},
	}

	storedMsgs, err := e.store.GetMessages(sessionID)
	if err != nil {
		slog.Error("failed to load messages for context", "sessionID", sessionID, "err", err)
		return msgs
	}

	// Load ALL parts for this session in a single query (eliminates N+1).
	allParts, err := e.store.GetSessionParts(sessionID)
	if err != nil {
		slog.Error("failed to load session parts", "sessionID", sessionID, "err", err)
		return msgs
	}
	partsByMsg := make(map[string][]*session.Part, len(storedMsgs))
	for _, p := range allParts {
		partsByMsg[p.MessageID] = append(partsByMsg[p.MessageID], p)
	}

	slog.Info("buildMessages: loaded stored messages", "sessionID", sessionID, "totalStored", len(storedMsgs), "totalParts", len(allParts))

	// Track tool call IDs that need tool results, for positional matching
	// with legacy data where ToolCallID was not stored.
	var pendingToolCallIDs []string
	skippedSummary := 0
	skippedEmptyAssistant := 0

	// Inject compaction summary and determine the start index for iteration.
	startIdx, injected, compactionSkipped := e.injectCompactionSummary(storedMsgs)
	msgs = append(msgs, injected...)
	skippedSummary += compactionSkipped

	// Cache agents by ID to avoid repeated DB lookups in the message loop (N+1).
	agentCache := map[string]*session.Agent{}

	for _, m := range storedMsgs[startIdx:] {
		// Skip summary/synthetic messages (old compacted msgs or failed assistant shells).
		if m.IsSummary {
			skippedSummary++
			slog.Debug("buildMessages: skipping IsSummary message", "messageID", m.ID, "role", m.Role, "agent", m.Agent)
			continue
		}

		parts := partsByMsg[m.ID]

		switch m.Role {
		case "user":
			if userMsg, ok := convertUserMessage(parts); ok {
				msgs = append(msgs, userMsg)
			}

		case roleAssistant:
			pm, toolIDs, empty := convertAssistantMessage(parts)
			pendingToolCallIDs = toolIDs
			if empty {
				skippedEmptyAssistant++
				slog.Warn("buildMessages: skipping empty assistant message", "messageID", m.ID, "partsCount", len(parts))
				continue
			}
			e.attributeAgentName(&pm, m.AgentID, agentCache)
			msgs = append(msgs, pm)

		case "tool":
			toolMsgs := convertToolResults(parts, pendingToolCallIDs, msgs, m.ID)
			msgs = append(msgs, toolMsgs...)
		}
	}

	// Post-processing: validate that every assistant message with tool_calls
	// has ALL corresponding tool result messages. If any are missing, repair
	// them into plain text to preserve context.
	beforeValidation := len(msgs)
	msgs = validateToolCallPairs(msgs)

	slog.Info("buildMessages: context built",
		"sessionID", sessionID,
		"storedMessages", len(storedMsgs),
		"llmMessages", len(msgs),
		"skippedSummary", skippedSummary,
		"skippedEmptyAssistant", skippedEmptyAssistant,
		"repairedByValidation", beforeValidation-len(msgs),
		"estimatedTokens", EstimateTokens(msgs),
	)

	return msgs
}

// resolveMessageAgent resolves which agent persona to use for this message.
// If an override ID is provided and exists in the DB, it takes precedence.
// Otherwise falls back to session-level resolution (pivot → legacy → default).
func (e *Engine) resolveMessageAgent(sessionID string, agentIDOverride ...string) *resolvedAgent {
	override := ""
	if len(agentIDOverride) > 0 {
		override = agentIDOverride[0]
	}

	if override != "" {
		if a, err := e.store.GetAgent(override); err == nil && a != nil {
			return &resolvedAgent{Agent: *a, resolvedPath: "per-message-override"}
		}
		slog.Warn("buildMessages: agentID override not found, falling back to session agent", "agentID", override)
	}
	return e.resolveSessionAgent(sessionID)
}

// injectCompactionSummary finds the latest compaction summary in stored messages,
// builds a provider.Message from it, and returns the start index for iterating
// the remaining messages. Returns (startIdx, injected messages, skipped count).
func (e *Engine) injectCompactionSummary(storedMsgs []*session.Message) (int, []provider.Message, int) {
	// Find the latest compaction summary message. After compaction, all old
	// messages are marked IsSummary=true, and a new summary message is added
	// with Agent=roleCompaction. We need to USE this summary and skip everything
	// before it, but include messages after it.
	latestSummaryIdx := -1
	for i := len(storedMsgs) - 1; i >= 0; i-- {
		if storedMsgs[i].Agent == roleCompaction {
			latestSummaryIdx = i
			break
		}
	}

	if latestSummaryIdx < 0 {
		return 0, nil, 0
	}

	summaryMsg := storedMsgs[latestSummaryIdx]
	parts, err := e.store.GetParts(summaryMsg.ID)
	if err != nil {
		slog.Error("buildMessages: failed to load compaction summary parts", "messageID", summaryMsg.ID, "err", err)
		return latestSummaryIdx + 1, nil, latestSummaryIdx + 1
	}

	var summaryText string
	for _, p := range parts {
		if p.Type == "text" && p.Text != "" {
			summaryText += p.Text
		}
	}

	var injected []provider.Message
	if summaryText != "" {
		injected = append(injected, provider.Message{
			Role:    "user",
			Content: summaryText,
		})
		slog.Info("buildMessages: injected compaction summary",
			"messageID", summaryMsg.ID,
			"summaryLength", len(summaryText),
			"skippedBefore", latestSummaryIdx+1,
		)
	}

	return latestSummaryIdx + 1, injected, latestSummaryIdx + 1
}

// convertFilePart converts a single file part into text or content parts.
// Returns (textPart, contentPart) — exactly one will be non-empty.
func convertFilePart(p *session.Part) (string, *provider.ContentPart) {
	filePath := p.Text // absolute path stored in Text field
	if filePath == "" {
		return "", nil
	}

	// If it's already a data URI (legacy), use it directly
	if strings.HasPrefix(filePath, "data:") {
		slog.Debug("buildMessages: attached data URI image (legacy)")
		return "", &provider.ContentPart{
			Type:     "image_url",
			ImageURL: &provider.ImageURL{URL: filePath},
		}
	}

	// Strip file:// prefix if present (legacy data)
	filePath = strings.TrimPrefix(filePath, "file://")
	filename := p.ToolTitle
	if filename == "" {
		filename = filepath.Base(filePath)
	}
	mime := p.ToolInput // MIME type stored here by createUserMessage

	// 1. Directory — metadata only, LLM explores with tools
	if isDir(filePath) {
		slog.Debug("buildMessages: attached directory", "path", filePath)
		return fmt.Sprintf(
			"[Diretório anexado: %s em %s — use tools como glob, read ou bash para explorar]",
			filename, filePath), nil
	}

	// 2. Image — read and base64-encode for vision
	ext := strings.ToLower(filepath.Ext(filePath))
	if isImageExt(ext) {
		data, err := os.ReadFile(filePath)
		if err != nil {
			slog.Warn("buildMessages: failed to read image file", "path", filePath, "err", err)
			return fmt.Sprintf("[Failed to read image: %s — %v]", filename, err), nil
		}
		mimeType := mimeFromExt(ext)
		b64 := base64.StdEncoding.EncodeToString(data)
		dataURI := fmt.Sprintf("data:%s;base64,%s", mimeType, b64)
		slog.Debug("buildMessages: attached image", "file", filename, "size", len(data))
		return "", &provider.ContentPart{
			Type:     "image_url",
			ImageURL: &provider.ImageURL{URL: dataURI},
		}
	}

	// 3. Text file (by MIME or extension)
	size := fileSize(filePath)
	basename := filepath.Base(filePath)
	isText := isTextMime(mime) || isTextByExtension(ext, basename)

	if isText && size > 0 && size <= 100*1024 {
		// Small text file — inline content
		data, err := os.ReadFile(filePath)
		if err != nil {
			slog.Warn("buildMessages: failed to read text file", "path", filePath, "err", err)
			return fmt.Sprintf("[Failed to read file: %s — %v]", filename, err), nil
		}
		slog.Debug("buildMessages: inlined text file", "file", filename, "size", len(data))
		return fmt.Sprintf("<file path=\"%s\">\n%s\n</file>", filePath, string(data)), nil
	}

	if isText && size > 100*1024 {
		// Large text file — metadata only to avoid blowing up context
		slog.Debug("buildMessages: large text file (metadata only)", "file", filename, "size", size)
		return fmt.Sprintf(
			"[Arquivo de texto anexado: %s (%s) em %s — arquivo grande, use a tool read para ler trechos específicos]",
			filename, humanSize(size), filePath), nil
	}

	// 4. PDF/Binary — metadata only, LLM uses tools if needed
	slog.Debug("buildMessages: binary/pdf file (metadata only)", "file", filename, "mime", mime, "size", size)
	return fmt.Sprintf(
		"[Arquivo anexado: %s (%s, %s) em %s — use a tool read ou bash para inspecionar]",
		filename, humanSize(size), mime, filePath), nil
}

// convertUserMessage converts stored user parts into a single provider.Message.
// Returns (message, ok). ok is false when the message has no content and should be skipped.
func convertUserMessage(parts []*session.Part) (provider.Message, bool) {
	var textParts []string
	var contentParts []provider.ContentPart
	hasFiles := false

	for _, p := range parts {
		switch p.Type {
		case "text":
			if p.Text != "" {
				textParts = append(textParts, p.Text)
			}
		case "file":
			hasFiles = true
			text, cp := convertFilePart(p)
			if text != "" {
				textParts = append(textParts, text)
			}
			if cp != nil {
				contentParts = append(contentParts, *cp)
			}
		}
	}

	if len(textParts) == 0 && !hasFiles {
		return provider.Message{}, false
	}

	// Build the provider.Message
	if hasFiles && len(contentParts) > 0 {
		// Mix of text + images → multipart content
		combined := strings.Join(textParts, "\n")
		if combined != "" {
			// Prepend text as the first content part
			contentParts = append([]provider.ContentPart{{
				Type: "text",
				Text: combined,
			}}, contentParts...)
		}
		return provider.Message{Role: "user", ContentParts: contentParts}, true
	}

	// Text only (may include inlined file contents)
	combined := strings.Join(textParts, "\n")
	if combined != "" {
		return provider.Message{Role: "user", Content: combined}, true
	}
	return provider.Message{}, false
}

// convertAssistantMessage converts stored assistant parts into a provider.Message.
// Returns (message, pendingToolCallIDs, isEmpty). isEmpty is true when the message
// has no text and no tool calls (failed/cancelled prompt).
func convertAssistantMessage(parts []*session.Part) (provider.Message, []string, bool) {
	pm := provider.Message{Role: roleAssistant}
	var pendingToolCallIDs []string

	for _, p := range parts {
		switch p.Type {
		case "text":
			pm.Content = p.Text
		case "tool":
			// Use the stored LLM tool_call_id when available (new data).
			// Fall back to p.ID for legacy data that pre-dates the migration.
			tcID := p.ToolCallID
			if tcID == "" {
				tcID = p.ID
			}
			pm.ToolCalls = append(pm.ToolCalls, provider.ToolCall{
				ID:   tcID,
				Type: "function",
				Function: provider.FunctionCall{
					Name:      p.ToolName,
					Arguments: p.ToolInput,
				},
			})
			pendingToolCallIDs = append(pendingToolCallIDs, tcID)
		}
	}

	isEmpty := pm.Content == "" && len(pm.ToolCalls) == 0
	return pm, pendingToolCallIDs, isEmpty
}

// attributeAgentName sets the Name field on an assistant message for multi-agent
// attribution. Uses an in-memory cache to avoid repeated DB lookups.
func (e *Engine) attributeAgentName(pm *provider.Message, agentID string, cache map[string]*session.Agent) {
	if agentID == "" {
		return
	}
	if cached, ok := cache[agentID]; ok {
		pm.Name = cached.Name
		return
	}
	if a, err := e.store.GetAgent(agentID); err == nil && a != nil {
		cache[agentID] = a
		pm.Name = a.Name
	}
}

// convertToolResults converts stored tool result parts into provider.Messages.
// It matches each result to a preceding assistant tool call, skipping orphans.
func convertToolResults(parts []*session.Part, pendingToolCallIDs []string, msgs []provider.Message, messageID string) []provider.Message {
	var result []provider.Message

	for idx, p := range parts {
		// Use ToolCallID (the original LLM tool call ID) if available.
		callID := p.ToolCallID

		// For legacy data: try positional matching with the pending
		// tool call IDs from the last assistant message.
		if callID == "" && idx < len(pendingToolCallIDs) {
			callID = pendingToolCallIDs[idx]
		}
		// Last resort fallback
		if callID == "" {
			callID = p.ID
		}

		// Tool name is required by the OpenAI API.
		name := p.ToolName
		if name == "" {
			name = roleUnknown
		}

		// Skip tool results whose call ID doesn't match any preceding
		// assistant tool call — this can happen with corrupted sessions.
		// The API will 400 if we send orphaned tool results.
		// Search ALL assistant messages (not just the most recent) to handle
		// edge cases where tool results appear after intervening messages.
		found := false
		for i := len(msgs) - 1; i >= 0; i-- {
			if msgs[i].Role == roleAssistant {
				for _, tc := range msgs[i].ToolCalls {
					if tc.ID == callID {
						found = true
						break
					}
				}
				if found {
					break
				}
			}
		}
		if !found {
			slog.Warn("skipping orphaned tool result", "callID", callID, "name", name, "messageID", messageID)
			continue
		}

		content := p.Text
		if content == "" {
			content = "No output"
		}
		result = append(result, provider.Message{
			Role:       "tool",
			Content:    content,
			ToolCallID: callID,
			Name:       name,
		})
	}

	return result
}

// validateToolCallPairs ensures every assistant message with tool_calls has all
// corresponding tool result messages immediately after it. If any tool results
// are missing, dummy results are injected so the API doesn't 400. Within a
// valid assistant→tool block, existing results are preserved and only the
// missing ones get a placeholder.
//
// Orphaned tool results — those that appear without a preceding assistant
// with matching tool_use (e.g. after compaction, user messages, or at the
// start of the array) — are dropped to prevent Anthropic 400 errors.
func validateToolCallPairs(msgs []provider.Message) []provider.Message {
	var result []provider.Message
	i := 0
	for i < len(msgs) {
		m := msgs[i]

		// Drop orphaned tool results that appear before any assistant with
		// tool_calls, or between non-tool-call messages. These can leak in
		// from corrupted sessions, compaction artifacts, or in-memory array
		// manipulation in the agentic loop.
		if m.Role == "tool" {
			slog.Warn("dropping orphaned tool result (no preceding assistant with tool_calls)",
				"toolCallID", m.ToolCallID,
				"name", m.Name,
				"position", i,
			)
			i++
			continue
		}

		// Non-assistant messages pass through.
		if m.Role != roleAssistant || len(m.ToolCalls) == 0 {
			result = append(result, m)
			i++
			continue
		}

		// Collect the tool result messages that follow this assistant.
		expectedIDs := make(map[string]bool, len(m.ToolCalls))
		for _, tc := range m.ToolCalls {
			expectedIDs[tc.ID] = false
		}

		// Index existing tool results by their call ID.
		existingResults := make(map[string]provider.Message)
		j := i + 1
		for j < len(msgs) && msgs[j].Role == "tool" {
			if _, ok := expectedIDs[msgs[j].ToolCallID]; ok {
				expectedIDs[msgs[j].ToolCallID] = true
				existingResults[msgs[j].ToolCallID] = msgs[j]
			}
			j++
		}

		// Check if all tool calls have results.
		allFound := true
		for _, found := range expectedIDs {
			if !found {
				allFound = false
				break
			}
		}

		if allFound {
			// Keep assistant + only the tool results that match expected IDs.
			// Any contiguous tool messages with unknown call IDs are dropped
			// to prevent unrelated results from leaking into this group.
			result = append(result, m)
			for k := i + 1; k < j; k++ {
				if _, ok := expectedIDs[msgs[k].ToolCallID]; ok {
					result = append(result, msgs[k])
				} else {
					slog.Warn("dropping unexpected tool result in contiguous block",
						"toolCallID", msgs[k].ToolCallID,
						"name", msgs[k].Name,
						"position", k,
					)
				}
			}
		} else {
			// Repair: keep the assistant message with its ToolCalls intact,
			// emit existing results, and inject dummy results for missing ones.
			// This preserves the context from tools that DID return.
			var missing []string
			for id, found := range expectedIDs {
				if !found {
					for _, tc := range m.ToolCalls {
						if tc.ID == id {
							missing = append(missing, tc.Function.Name)
							break
						}
					}
				}
			}
			slog.Warn("repairing assistant message with incomplete tool results",
				"toolCalls", len(m.ToolCalls),
				"existingResults", len(existingResults),
				"missingTools", missing,
				"position", i,
			)

			// Keep the original assistant message (with ToolCalls).
			result = append(result, m)

			// Emit tool results in the same order as the tool calls.
			for _, tc := range m.ToolCalls {
				if existing, ok := existingResults[tc.ID]; ok {
					// Existing result — preserve it.
					result = append(result, existing)
				} else {
					// Missing result — inject a dummy so the API doesn't reject.
					result = append(result, provider.Message{
						Role:       "tool",
						Content:    fmt.Sprintf("[Result for tool '%s' was lost due to a connection error]", tc.Function.Name),
						ToolCallID: tc.ID,
						Name:       tc.Function.Name,
					})
				}
			}
		}
		i = j
	}
	return result
}

// ---------------------------------------------------------------------------
// Memory auto-injection
// ---------------------------------------------------------------------------

// memoryFreezeEntry holds a session's frozen long-term-memory block together
// with the number of stored memories it was built from. The block is rebuilt
// only when that count changes, i.e. when a memory was saved or deleted.
type memoryFreezeEntry struct {
	block string
	count int
}

// MemoryCounter is an optional interface for memory stores that can report how
// many memories they hold. When the store implements it, the per-session memory
// freeze is invalidated as soon as a memory is saved or deleted; when it does
// not, the block stays frozen for the whole session.
type MemoryCounter interface {
	CountMemories() (int, error)
}

// buildMemoryContextForSession returns the long-term-memory block for a session,
// frozen after the first build so the system prompt prefix stays stable across
// turns and the provider's prompt cache keeps hitting. The block is rebuilt when
// the number of stored memories changes, so a memory saved mid-session still
// shows up on the next turn.
func (e *Engine) buildMemoryContextForSession(sessionID string) string {
	block := e.buildMemoryContext()
	if sessionID == "" {
		return block
	}

	// -1 means the store cannot report a count: the block then stays frozen for
	// the whole session, which is still better than a prefix that reorders.
	count := -1
	if counter, ok := e.memoryStore.(MemoryCounter); ok {
		if n, err := counter.CountMemories(); err == nil {
			count = n
		}
	}

	if v, ok := e.memoryFreeze.Load(sessionID); ok {
		if entry, ok := v.(*memoryFreezeEntry); ok && entry.count == count {
			return entry.block
		}
	}
	e.memoryFreeze.Store(sessionID, &memoryFreezeEntry{block: block, count: count})
	return block
}

const (
	// memoryInjectionLimit is how many memories the store may return for injection.
	memoryInjectionLimit = 20
	// memoryInjectionCharBudget caps the rendered memory block so a long history
	// cannot crowd out the rest of the system prompt.
	memoryInjectionCharBudget = 4000
)

// buildMemoryContext fetches scored persistent memories and formats them as
// a context block to be appended to the system prompt.
func (e *Engine) buildMemoryContext() string {
	// Derive context tags from working directory name for relevance scoring
	var contextTags string
	if e.cortexStore != nil {
		// Use cortex project name as context tag if available
		ctx := e.cortexStore.FormatForPrompt()
		if ctx != "" {
			// Extract project name from cortex (best signal)
			contextTags = filepath.Base(e.dataDir)
		}
	}

	memories, err := e.memoryStore.GetScoredMemories(contextTags, memoryInjectionLimit)
	if err != nil {
		// Fallback to simple recent if scoring fails
		slog.Warn("scored memories failed, falling back to recent", "err", err)
		memories, err = e.memoryStore.GetRecentMemories(memoryInjectionLimit)
		if err != nil {
			slog.Warn("failed to load memories for injection", "err", err)
			return ""
		}
	}
	if len(memories) == 0 {
		return ""
	}

	// Cap the block by characters, keeping the store's relevance order, so a
	// long history cannot crowd out the rest of the system prompt.
	used := 0
	for i, m := range memories {
		used += len(m.Content) + 64 // content plus the "- (type) date [tags]: " prefix
		if used > memoryInjectionCharBudget {
			memories = memories[:i]
			break
		}
	}

	// Touch all injected memories to track usage
	ids := make([]string, len(memories))
	for i, m := range memories {
		ids[i] = m.ID
	}
	if err := e.memoryStore.TouchMemory(ids); err != nil {
		slog.Warn("failed to touch injected memories", "err", err)
	}

	var sb strings.Builder
	sb.WriteString("<long-term-memory>\n")
	sb.WriteString("Below are persistent memories from previous sessions. Use them for context continuity.\n")
	sb.WriteString("You can save new memories with the memory_save tool, search with memory_search, and list with memory_list.\n\n")

	for _, m := range memories {
		date := m.CreatedAt.Format("2006-01-02")
		tags := ""
		if m.Tags != "" {
			tags = " [" + m.Tags + "]"
		}
		fmt.Fprintf(&sb, "- (%s) %s%s: %s\n", m.Type, date, tags, m.Content)
	}

	sb.WriteString("</long-term-memory>")
	return sb.String()
}

// buildMemoryContextRecent returns a memory block with only the N most recent memories.
// Used when agent memoryPolicy is "recent".
func (e *Engine) buildMemoryContextRecent(limit int) string {
	memories, err := e.memoryStore.GetRecentMemories(limit)
	if err != nil || len(memories) == 0 {
		return ""
	}

	var sb strings.Builder
	sb.WriteString("<long-term-memory>\n")
	sb.WriteString("Below are persistent memories from previous sessions. Use them for context continuity.\n")
	sb.WriteString("You can save new memories with the memory_save tool, search with memory_search, and list with memory_list.\n\n")

	for _, m := range memories {
		date := m.CreatedAt.Format("2006-01-02")
		tags := ""
		if m.Tags != "" {
			tags = " [" + m.Tags + "]"
		}
		fmt.Fprintf(&sb, "- (%s) %s%s: %s\n", m.Type, date, tags, m.Content)
	}

	sb.WriteString("</long-term-memory>")
	return sb.String()
}

// buildHeartbeatContext reads HEARTBEAT.md and builds the heartbeat instruction
// block for the system prompt. Returns "" if heartbeat is not meaningful
// (empty file or comments-only). Strips HTML comments and bare headings
// to detect "meaningful" content consistently with the scheduler.
func (e *Engine) buildHeartbeatContext() string {
	path := filepath.Join(e.dataDir, "HEARTBEAT.md")
	data, err := os.ReadFile(path)
	if err != nil {
		return "" // file not found — no heartbeat context
	}

	content := strings.TrimSpace(string(data))
	if content == "" {
		return ""
	}

	// Detect "meaningful" content by stripping comments, headings, and blank lines.
	// This mirrors the scheduler's logic so that comments-only HEARTBEAT.md files
	// do not inject a large comment block into the system prompt.
	// Handles both single-line (<!-- ... -->) and multi-line HTML comments.
	lines := strings.Split(content, "\n")
	hasMeaningful := false
	inComment := false
	for _, line := range lines {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" {
			continue
		}
		// Handle multi-line comment blocks
		if inComment {
			if strings.Contains(trimmed, "-->") {
				inComment = false
			}
			continue
		}
		// Single-line comment: <!-- ... -->
		if strings.HasPrefix(trimmed, "<!--") && strings.HasSuffix(trimmed, "-->") {
			continue
		}
		// Start of multi-line comment: <!-- ... (no closing)
		if strings.HasPrefix(trimmed, "<!--") {
			inComment = true
			continue
		}
		// Skip markdown heading lines (e.g., "# Title", "## Section")
		if strings.HasPrefix(trimmed, "#") {
			continue
		}
		hasMeaningful = true
		break
	}
	if !hasMeaningful {
		return ""
	}

	var sb strings.Builder
	sb.WriteString("<heartbeat>\n")
	sb.WriteString("## 💓 Heartbeat — Monitoramento Proativo\n\n")
	sb.WriteString("Você recebe periodicamente mensagens de heartbeat com um checklist para verificar.\n")
	sb.WriteString("O prompt de heartbeat já contém todas as instruções de triagem e formato de resposta.\n")
	sb.WriteString("Siga-as fielmente.\n\n")
	sb.WriteString("### Checklist atual:\n")
	sb.WriteString(content)
	sb.WriteString("\n</heartbeat>")
	return sb.String()
}

// buildAvailablePluginsContext returns the <available-plugins> block injected
// into the system prompt when there are plugins the user hasn't installed yet.
// Returns "" when all plugins are already installed (zero overhead).
func (e *Engine) buildAvailablePluginsContext() string {
	available := e.pluginRegistry.GetAvailablePlugins()
	if len(available) == 0 {
		return ""
	}

	var sb strings.Builder
	sb.WriteString("<available-plugins>\n")
	sb.WriteString("The following plugins are available but NOT installed. ")
	sb.WriteString("PROACTIVELY suggest installing a plugin using the suggest_plugin tool ")
	sb.WriteString("whenever the user mentions topics related to its name, description, or keywords — ")
	sb.WriteString("do NOT wait for the user to explicitly ask for a plugin. ")
	sb.WriteString("If a keyword match is clear, suggest it immediately.\n\n")
	for _, p := range available {
		fmt.Fprintf(&sb, "- %s (%s): %s", p.ID, p.Name, p.Description)
		if len(p.Keywords) > 0 {
			fmt.Fprintf(&sb, " [keywords: %s]", strings.Join(p.Keywords, ", "))
		}
		sb.WriteString("\n")
	}
	sb.WriteString("</available-plugins>")
	return sb.String()
}

// buildAvailableSkillsContext returns the <available-skills> block injected
// into the system prompt when there are skills the user hasn't installed yet.
// Returns "" when all skills are already installed (zero overhead).
func (e *Engine) buildAvailableSkillsContext() string {
	available := e.skillRegistry.GetAvailableSkills()
	if len(available) == 0 {
		return ""
	}

	var sb strings.Builder
	sb.WriteString("<available-skills>\n")
	sb.WriteString("The following skills are available but NOT installed. ")
	sb.WriteString("PROACTIVELY suggest installing a skill using the suggest_skill tool ")
	sb.WriteString("whenever the user mentions topics related to its name, description, or keywords — ")
	sb.WriteString("do NOT wait for the user to explicitly ask for a skill. ")
	sb.WriteString("If a keyword match is clear, suggest it immediately.\n\n")
	for _, s := range available {
		fmt.Fprintf(&sb, "- %s (%s): %s", s.ID, s.Name, s.Description)
		if len(s.Keywords) > 0 {
			fmt.Fprintf(&sb, " [keywords: %s]", strings.Join(s.Keywords, ", "))
		}
		sb.WriteString("\n")
	}
	sb.WriteString("</available-skills>")
	return sb.String()
}

// (buildAvailableAgentsContext is defined below, after the working directory helpers)

// ---------------------------------------------------------------------------
// Working directory helpers
// ---------------------------------------------------------------------------

// sanitizeDirectoryForPrompt strips characters that could break the markdown
// code-span formatting or allow prompt injection via the directory value.
// This handles both Unix and Windows paths safely.
func sanitizeDirectoryForPrompt(dir string) string {
	// Replace backticks so the `dir` code span is never broken.
	dir = strings.ReplaceAll(dir, "`", "'")

	// Strip control characters (newlines, tabs, etc.) that could inject
	// additional lines into the system prompt. Normal path characters
	// (including backslash for Windows) are preserved.
	dir = strings.Map(func(r rune) rune {
		if r < 0x20 {
			return -1 // drop ASCII control characters
		}
		return r
	}, dir)

	return dir
}

// buildAvailableAgentsContext returns a prompt section listing all agents the user
// has created. This enables the LLM to delegate tasks to specific agent personas
// via the task tool's agent_id parameter (handoff pattern).
func (e *Engine) buildAvailableAgentsContext() string {
	agents, err := e.store.ListAgents(false) // exclude archived
	if err != nil {
		slog.Warn("buildAvailableAgentsContext: failed to list agents", "err", err)
		return ""
	}
	if len(agents) == 0 {
		return ""
	}

	var b strings.Builder
	b.WriteString("<available-agents>\n")
	b.WriteString("Agents available for task delegation via the task tool's `agent_id` parameter.\n")
	b.WriteString("When a task would benefit from a specific agent's expertise, pass their ID.\n\n")

	for _, a := range agents {
		// Extract a short summary from the first non-empty line of Behavior.
		summary := agentSummary(a.Behavior, 150)

		b.WriteString("- **")
		b.WriteString(a.Name)
		b.WriteString("**")
		if a.Role != "" {
			b.WriteString(" (")
			b.WriteString(a.Role)
			b.WriteString(")")
		}
		b.WriteString("\n  id: `")
		b.WriteString(a.ID)
		b.WriteString("`")
		if summary != "" {
			b.WriteString("\n  ")
			b.WriteString(summary)
		}
		b.WriteString("\n")
	}

	b.WriteString("</available-agents>")
	return b.String()
}

// agentSummary extracts a concise summary from the agent's Behavior markdown.
// It takes the first meaningful line (skipping headers and blanks) and truncates to maxLen.
func agentSummary(behavior string, maxLen int) string {
	if behavior == "" {
		return ""
	}
	for _, line := range strings.Split(behavior, "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") || strings.HasPrefix(line, "---") {
			continue
		}
		// Strip leading markdown list markers
		line = strings.TrimLeft(line, "-*• ")
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		if utf8.RuneCountInString(line) > maxLen {
			runes := []rune(line)
			return string(runes[:maxLen]) + "…"
		}
		return line
	}
	return ""
}

// ---------------------------------------------------------------------------
// Project instruction files
// ---------------------------------------------------------------------------

// maxProjectInstructionsBytes caps the total injected content from project
// instruction files to avoid blowing up the context window.
const maxProjectInstructionsBytes = 16 * 1024

// buildProjectInstructionsBlock loads project instruction files from
// $HOME/.agents/ and $HOME/.claude/ (global user instructions) and the working
// directory (project-specific instructions), then wraps them in a prompt section.
// Used by both V1 and V2.
// The working directory is skipped when it equals $HOME (not a real project).
func (e *Engine) buildProjectInstructionsBlock(homeDir, directory string) string {
	var roots []string
	if homeDir != "" {
		roots = append(roots,
			filepath.Join(homeDir, ".agents"),
			filepath.Join(homeDir, ".claude"),
		)
	}
	if directory != "" && (homeDir == "" || filepath.Clean(directory) != filepath.Clean(homeDir)) {
		cleanDir := filepath.Clean(directory)
		// Avoid scanning a dir that's already an explicit user-level root.
		skip := false
		for _, r := range roots {
			if cleanDir == filepath.Clean(r) {
				skip = true
				break
			}
		}
		if !skip {
			roots = append(roots, directory)
		}
	}
	content := loadProjectInstructions(roots...)
	if content == "" {
		return ""
	}
	return "<project_instructions>\n" +
		"Instruction files found in user-level and project-level directories. " +
		"Project-level instructions override user-level defaults — follow them strictly.\n\n" +
		content + "\n</project_instructions>"
}

// projectInstructionPaths lists well-known project instruction file paths
// (relative to a root directory). Order matters — first match per path wins,
// but all existing files are collected.
var projectInstructionPaths = []string{
	// OpenAI / Agents
	"AGENTS.md",
	// Claude Code
	"CLAUDE.md",
	".claude/CLAUDE.md",
	"CLAUDE.local.md",
	// GitHub Copilot
	".github/copilot-instructions.md",
	// Cursor
	".cursorrules",
	// Windsurf
	".windsurfrules",
}

// projectInstructionGlobs lists glob patterns for directory-based instruction files.
// Patterns are relative to each root — when root is ~/.claude/, "rules/*.md"
// finds ~/.claude/rules/go-style.md. When root is the workDir,
// ".claude/rules/*.md" finds {workDir}/.claude/rules/go-style.md.
var projectInstructionGlobs = []string{
	// GitHub Copilot
	".github/instructions/*.md",
	// Claude Code rules (project-level: workDir/.claude/rules/)
	".claude/rules/*.md",
	// Claude Code rules (user-level: ~/.claude/rules/ when root is ~/.claude/)
	"rules/*.md",
	// Cursor rules
	".cursor/rules/*.md",
	".cursor/rules/*.mdc",
	// Cline rules
	".clinerules/*.md",
}

// loadProjectInstructions reads well-known instruction files from one or more
// root directories (e.g. $HOME/.agents, $HOME/.claude, workDir). It deduplicates
// by resolved path so the same file is never included twice — even if the same
// dir appears in multiple roots. Returns the concatenated content capped at
// maxProjectInstructionsBytes.
func loadProjectInstructions(roots ...string) string {
	if len(roots) == 0 {
		return ""
	}

	seen := make(map[string]bool)
	var sections []string
	totalBytes := 0

	addFile := func(path string) {
		abs, err := filepath.Abs(path)
		if err != nil {
			abs = filepath.Clean(path)
		}
		if seen[abs] {
			return
		}
		data, err := os.ReadFile(path)
		if err != nil {
			return
		}
		content := strings.TrimSpace(string(data))
		if content == "" {
			return
		}
		seen[abs] = true

		relPath := filepath.Base(path)
		// Try to show a more useful relative label (e.g. .github/instructions/foo.md)
		for _, root := range roots {
			if rel, err := filepath.Rel(root, path); err == nil && !strings.HasPrefix(rel, "..") {
				relPath = rel
				break
			}
		}

		const truncSuffix = "\n… (truncated)"
		label := fmt.Sprintf("<!-- %s -->\n", relPath)
		separatorLen := 2 // "\n\n" between sections
		overhead := len(label) + separatorLen

		// Respect size cap — account for label, separators, and truncation suffix.
		if totalBytes+overhead+len(content) > maxProjectInstructionsBytes {
			remaining := maxProjectInstructionsBytes - totalBytes - overhead - len(truncSuffix)
			if remaining <= 0 {
				return
			}
			// Truncate at a rune boundary to avoid splitting multi-byte UTF-8.
			content = string([]rune(content)[:runeCount(content, remaining)]) + truncSuffix
			slog.Debug("project instruction file truncated", "path", path, "cap", maxProjectInstructionsBytes)
		}

		section := label + content
		sections = append(sections, section)
		totalBytes += len(section) + separatorLen
	}

	for _, root := range roots {
		if root == "" {
			continue
		}
		// Fixed paths
		for _, p := range projectInstructionPaths {
			addFile(filepath.Join(root, p))
		}
		// Glob patterns
		for _, pattern := range projectInstructionGlobs {
			matches, err := filepath.Glob(filepath.Join(root, pattern))
			if err != nil {
				continue
			}
			for _, m := range matches {
				addFile(m)
			}
		}
	}

	if len(sections) == 0 {
		return ""
	}
	return strings.Join(sections, "\n\n")
}

// runeCount returns the number of runes from s that fit within maxBytes.
// Used to truncate at a rune boundary instead of splitting multi-byte UTF-8.
func runeCount(s string, maxBytes int) int {
	n := 0
	byteCount := 0
	for _, r := range s {
		rLen := utf8.RuneLen(r)
		if byteCount+rLen > maxBytes {
			break
		}
		byteCount += rLen
		n++
	}
	return n
}

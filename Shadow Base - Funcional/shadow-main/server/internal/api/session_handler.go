package api

import (
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/kear07/ghost-server/internal/flags"
	"github.com/kear07/ghost-server/internal/mcp"
	"github.com/kear07/ghost-server/internal/session"
	"github.com/kear07/ghost-server/internal/telemetry"
)

// ── response types (opencode-compatible) ─────────────────────────────────────

type sessionResponse struct {
	ID            string               `json:"id"`
	Title         string               `json:"title"`
	ParentID      string               `json:"parentID,omitempty"`
	ForkSourceID  string               `json:"forkSourceID,omitempty"`
	ForkMessageID string               `json:"forkMessageID,omitempty"`
	ProviderID    string               `json:"providerID,omitempty"`
	ModelID       string               `json:"modelID,omitempty"`
	Variant       string               `json:"variant,omitempty"`
	AgentConfig   string               `json:"agentConfig,omitempty"`
	ToolCallID    string               `json:"toolCallId,omitempty"`
	Agents        []sessionAgentDetail `json:"agents,omitempty"`
	ProjectID     string               `json:"projectID,omitempty"`
	Directory     string               `json:"directory,omitempty"`
	Version       string               `json:"version,omitempty"`
	Time          sessionTime          `json:"time"`
}

// sessionAgentDetail is the API representation of a session-agent pivot entry.
type sessionAgentDetail struct {
	AgentID string `json:"agentId"`
	Role    string `json:"role"`
}

type sessionTime struct {
	Created int64 `json:"created"`
	Updated int64 `json:"updated"`
}

func sessionToResponse(s *session.Session, agents []session.SessionAgent) sessionResponse {
	resp := sessionResponse{
		ID:            s.ID,
		Title:         s.Title,
		ParentID:      s.ParentID,
		ForkSourceID:  s.ForkSourceID,
		ForkMessageID: s.ForkMessageID,
		ProviderID:    s.ProviderID,
		ModelID:       s.ModelID,
		Variant:       s.Variant,
		AgentConfig:   s.AgentConfig,
		ToolCallID:    s.ToolCallID,
		Version:       "1",
		Time: sessionTime{
			Created: s.CreatedAt.UnixMilli(),
			Updated: s.UpdatedAt.UnixMilli(),
		},
	}
	for _, sa := range agents {
		resp.Agents = append(resp.Agents, sessionAgentDetail{
			AgentID: sa.AgentID,
			Role:    sa.Role,
		})
	}
	return resp
}

type messageResponse struct {
	Info  messageInfo    `json:"info"`
	Parts []partResponse `json:"parts"`
}

type messageInfo struct {
	ID               string      `json:"id"`
	SessionID        string      `json:"sessionID"`
	Role             string      `json:"role"`
	Finish           string      `json:"finish"`
	Agent            string      `json:"agent,omitempty"`
	AgentID          string      `json:"agentId,omitempty"`
	AgentName        string      `json:"agentName,omitempty"`
	AgentEmoji       string      `json:"agentEmoji,omitempty"`
	Summary          bool        `json:"summary,omitempty"`
	ModelID          string      `json:"modelId,omitempty"`
	ProviderID       string      `json:"providerId,omitempty"`
	DurationMs       int64       `json:"durationMs,omitempty"`
	WorkingDirectory string      `json:"workingDirectory,omitempty"`
	Tokens           tokenInfo   `json:"tokens"`
	Cost             float64     `json:"cost"`
	Time             messageTime `json:"time"`
}

type messageTime struct {
	Created int64 `json:"created"`
	Updated int64 `json:"updated"`
}

type tokenInfo struct {
	Input     int       `json:"input"`
	Output    int       `json:"output"`
	Reasoning int       `json:"reasoning"`
	Total     int       `json:"total"`
	Cache     cacheInfo `json:"cache"`
}

type cacheInfo struct {
	Read  int `json:"read"`
	Write int `json:"write"`
}

type partResponse struct {
	ID        string `json:"id"`
	MessageID string `json:"messageID"`
	SessionID string `json:"sessionID"`
	Type      string `json:"type"`

	// text / reasoning parts
	Text      string `json:"text,omitempty"`
	Synthetic bool   `json:"synthetic,omitempty"`

	// step-finish parts
	Reason string `json:"reason,omitempty"`

	// tool parts
	Tool       string         `json:"tool,omitempty"`
	ToolCallID string         `json:"toolCallId,omitempty"`
	State      *toolStateResp `json:"state,omitempty"`

	// file parts
	Mime     string `json:"mime,omitempty"`
	Filename string `json:"filename,omitempty"`
	URL      string `json:"url,omitempty"`
}

type toolStateResp struct {
	Status string `json:"status"`
	Input  any    `json:"input,omitempty"`
	Title  string `json:"title,omitempty"`
	Output string `json:"output,omitempty"`
}

// ── handlers ─────────────────────────────────────────────────────────────────

// handleListSessions handles GET /session
// @Summary      List all sessions
// @Description  Returns a list of all chat sessions ordered by creation time.
// @Tags         Sessions
// @Produce      json
// @Success      200  {array}   sessionResponse
// @Failure      500  {object}  object{error=string}
// @Router       /session [get]
func handleListSessions(store SessionStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		sessions, err := store.ListSessions()
		if err != nil {
			http.Error(w, fmt.Sprintf(`{"error":"%s"}`, err.Error()), http.StatusInternalServerError)
			return
		}

		// Batch-load all session-agent pivots in one query.
		agentsBySession, _ := store.ListAllSessionAgents() // graceful: nil on error

		items := make([]sessionResponse, 0, len(sessions))
		for _, s := range sessions {
			var agents []session.SessionAgent
			if agentsBySession != nil {
				agents = agentsBySession[s.ID]
			}
			items = append(items, sessionToResponse(s, agents))
		}

		writeJSON(w, http.StatusOK, items)
	}
}

// handleCreateSession handles POST /session
// @Summary      Create a new session
// @Description  Creates a new chat session. The request body is optional — all fields have sensible defaults.
// @Tags         Sessions
// @Accept       json
// @Produce      json
// @Param        body  body      createSessionRequest  false  "Session creation parameters"
// @Success      200   {object}  sessionResponse
// @Failure      500   {object}  object{error=string}
// @Router       /session [post]
func handleCreateSession(store SessionStore, tc *telemetry.Collector) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Title       string `json:"title"`
			ParentID    string `json:"parentID"`
			ProviderID  string `json:"providerID"`
			ModelID     string `json:"modelID"`
			Variant     string `json:"variant"`
			AgentConfig string `json:"agentConfig"`
		}
		// Body is optional — may be empty for default session creation.
		_ = json.NewDecoder(r.Body).Decode(&body)

		now := time.Now().UTC()
		s := &session.Session{
			ID:          uuid.New().String(),
			Title:       body.Title,
			ParentID:    body.ParentID,
			ProviderID:  body.ProviderID,
			ModelID:     body.ModelID,
			Variant:     body.Variant,
			AgentConfig: body.AgentConfig,
			CreatedAt:   now,
			UpdatedAt:   now,
		}

		if err := store.CreateSession(s); err != nil {
			http.Error(w, fmt.Sprintf(`{"error":"%s"}`, err.Error()), http.StatusInternalServerError)
			return
		}

		// Telemetry: session created.
		if tc != nil {
			attrs := map[string]string{}
			if body.ProviderID != "" {
				attrs["provider"] = body.ProviderID
			}
			if body.ModelID != "" {
				attrs["model"] = body.ModelID
			}
			if body.AgentConfig != "" {
				attrs["has_agent"] = "true"
			}
			tc.TrackLog(telemetry.LogEvent{
				Message:    telemetry.EventSessionCreated,
				Severity:   telemetry.SeverityInfo,
				Module:     "api",
				Attributes: attrs,
			})
			tc.Count("session.created", 1, attrs)
		}

		// Telemetry: agent used.
		if tc != nil && body.AgentConfig != "" {
			agentAttrs := map[string]string{"has_agent": "true"}
			// Try to extract agent name from the JSON config.
			var agentInfo struct {
				Name string `json:"name"`
				Slug string `json:"slug"`
			}
			if json.Unmarshal([]byte(body.AgentConfig), &agentInfo) == nil {
				if agentInfo.Slug != "" {
					agentAttrs["agent_slug"] = agentInfo.Slug
				}
				if agentInfo.Name != "" {
					agentAttrs["agent_name"] = agentInfo.Name
				}
			}
			tc.TrackLog(telemetry.LogEvent{
				Message:    telemetry.EventAgentUsed,
				Severity:   telemetry.SeverityInfo,
				Module:     "api.session",
				Attributes: agentAttrs,
			})
			tc.Count("feature.agent.used", 1, agentAttrs)
		}

		writeJSON(w, http.StatusOK, sessionToResponse(s, nil))
	}
}

// handleGetSession handles GET /session/{id}
// @Summary      Get a session by ID
// @Description  Returns the details of a single chat session.
// @Tags         Sessions
// @Produce      json
// @Param        id   path      string  true  "Session ID"
// @Success      200  {object}  sessionResponse
// @Failure      400  {object}  object{error=string}
// @Failure      404  {object}  object{error=string}
// @Router       /session/{id} [get]
func handleGetSession(store SessionStore, agents AgentStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if id == "" {
			http.Error(w, `{"error":"missing session id"}`, http.StatusBadRequest)
			return
		}

		s, err := store.GetSession(id)
		if err != nil {
			http.Error(w, fmt.Sprintf(`{"error":"%s"}`, err.Error()), http.StatusNotFound)
			return
		}

		sessionAgents, err := agents.GetSessionAgents(id)
		if err != nil {
			slog.Warn("failed to load session agents", "sessionID", id, "err", err)
		}
		writeJSON(w, http.StatusOK, sessionToResponse(s, sessionAgents))
	}
}

// handleGetSessionMessages handles GET /session/{id}/message
// @Summary      Get messages for a session
// @Description  Returns messages and their parts for the given session, ordered chronologically.
//
//	Two modes of operation:
//	  - **Legacy** (no query params): returns a flat JSON array of messages (backward compatible).
//	  - **Paginated** (limit and/or before provided): returns an envelope with `messages`, `hasMore`, `nextCursor`, and `total`.
//	    Default limit in paginated mode is 50.
//
// @Tags         Sessions
// @Produce      json
// @Param        id      path      string  true   "Session ID"
// @Param        limit   query     int     false  "Max messages to return in paginated mode (default: 50)"
// @Param        before  query     string  false  "Cursor for next page (format: RFC3339Nano|messageID)"
// @Success      200  {object}  paginatedMessagesResponse  "Paginated mode — envelope with messages, hasMore, nextCursor, total"
// @Success      200  {array}   messageResponse            "Legacy mode (no query params) — flat array of messages"
// @Failure      400  {object}  object{error=string}
// @Failure      500  {object}  object{error=string}
// @Router       /session/{id}/message [get]
func handleGetSessionMessages(store SessionStore, agents AgentStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		sessionID := r.PathValue("id")
		if sessionID == "" {
			http.Error(w, `{"error":"missing session id"}`, http.StatusBadRequest)
			return
		}

		limitStr := r.URL.Query().Get("limit")
		beforeStr := r.URL.Query().Get("before")

		// If no pagination params, fall back to legacy behavior (all messages).
		if limitStr == "" && beforeStr == "" {
			handleGetSessionMessagesLegacy(w, sessionID, store, agents)
			return
		}

		limit := parseIntParam(limitStr, 50)

		req := session.MessagePageRequest{
			SessionID: sessionID,
			Limit:     limit,
		}

		// Parse composite cursor: "RFC3339Nano|messageID"
		if beforeStr != "" {
			parts := strings.SplitN(beforeStr, "|", 2)
			if len(parts) != 2 {
				http.Error(w, `{"error":"invalid cursor format, expected 'timestamp|id'"}`, http.StatusBadRequest)
				return
			}
			t, err := time.Parse(time.RFC3339Nano, parts[0])
			if err != nil {
				http.Error(w, `{"error":"invalid cursor timestamp"}`, http.StatusBadRequest)
				return
			}
			req.BeforeTime = &t
			req.BeforeID = parts[1]
		}

		page, err := store.GetMessagesPage(req)
		if err != nil {
			http.Error(w, fmt.Sprintf(`{"error":"%s"}`, err.Error()), http.StatusInternalServerError)
			return
		}

		// Collect message IDs for batch part loading.
		messageIDs := make([]string, len(page.Messages))
		for i, m := range page.Messages {
			messageIDs[i] = m.ID
		}

		pageParts, err := store.GetPartsForMessages(messageIDs)
		if err != nil {
			http.Error(w, fmt.Sprintf(`{"error":"%s"}`, err.Error()), http.StatusInternalServerError)
			return
		}

		agentMap := resolveAgentMap(page.Messages, agents)
		partsByMsg := indexPartsByMessage(pageParts)
		items := buildMessageResponses(page.Messages, partsByMsg, agentMap)

		writeJSON(w, http.StatusOK, paginatedMessagesResponse{
			Messages:   items,
			HasMore:    page.HasMore,
			NextCursor: page.NextCursor,
			Total:      page.Total,
		})
	}
}

// paginatedMessagesResponse is the envelope for paginated message queries.
type paginatedMessagesResponse struct {
	Messages   []messageResponse `json:"messages"`
	HasMore    bool              `json:"hasMore"`
	NextCursor string            `json:"nextCursor,omitempty"`
	Total      int               `json:"total"`
}

// handleGetSessionMessagesLegacy is the original unbounded handler, used when
// no pagination query params are provided (backward compatible).
func handleGetSessionMessagesLegacy(w http.ResponseWriter, sessionID string, store SessionStore, agents AgentStore) {
	messages, err := store.GetMessages(sessionID)
	if err != nil {
		http.Error(w, fmt.Sprintf(`{"error":"%s"}`, err.Error()), http.StatusInternalServerError)
		return
	}

	parts, err := store.GetSessionParts(sessionID)
	if err != nil {
		http.Error(w, fmt.Sprintf(`{"error":"%s"}`, err.Error()), http.StatusInternalServerError)
		return
	}

	agentMap := resolveAgentMap(messages, agents)
	partsByMsg := indexPartsByMessage(parts)
	result := buildMessageResponses(messages, partsByMsg, agentMap)
	writeJSON(w, http.StatusOK, result)
}

// indexPartsByMessage groups parts by their message ID.
func indexPartsByMessage(parts []*session.Part) map[string][]*session.Part {
	m := make(map[string][]*session.Part, len(parts))
	for _, p := range parts {
		m[p.MessageID] = append(m[p.MessageID], p)
	}
	return m
}

// resolveAgentMap collects unique agent IDs from messages and batch-fetches
// agent name/emoji for response enrichment. Errors are silently ignored — the
// response simply won't have agent name/emoji (graceful degradation).
func resolveAgentMap(messages []*session.Message, agents AgentStore) map[string]*session.Agent {
	if agents == nil {
		return nil
	}
	seen := make(map[string]struct{})
	for _, m := range messages {
		if m.AgentID != "" {
			seen[m.AgentID] = struct{}{}
		}
	}
	if len(seen) == 0 {
		return nil
	}
	result := make(map[string]*session.Agent, len(seen))
	for id := range seen {
		a, err := agents.GetAgent(id)
		if err == nil && a != nil {
			result[id] = a
		}
	}
	return result
}

// buildMessageResponses converts messages + parts into the API response format.
func buildMessageResponses(messages []*session.Message, partsByMsg map[string][]*session.Part, agentMap map[string]*session.Agent) []messageResponse {
	result := make([]messageResponse, 0, len(messages))
	for _, m := range messages {
		total := m.TokensInput + m.TokensOutput + m.TokensReasoning

		info := messageInfo{
			ID:               m.ID,
			SessionID:        m.SessionID,
			Role:             m.Role,
			Finish:           m.Finish,
			Agent:            m.Agent,
			AgentID:          m.AgentID,
			Summary:          m.IsSummary,
			ModelID:          m.ModelID,
			ProviderID:       m.ProviderID,
			DurationMs:       m.DurationMs,
			WorkingDirectory: m.WorkingDirectory,
			Tokens: tokenInfo{
				Input:     m.TokensInput,
				Output:    m.TokensOutput,
				Reasoning: m.TokensReasoning,
				Total:     total,
				Cache: cacheInfo{
					Read:  m.CacheReadTokens,
					Write: m.CacheCreationTokens,
				},
			},
			Cost: m.Cost,
			Time: messageTime{
				Created: m.CreatedAt.UnixMilli(),
				Updated: m.CreatedAt.UnixMilli(),
			},
		}

		// Enrich with agent name/emoji if available.
		if m.AgentID != "" && agentMap != nil {
			if a, ok := agentMap[m.AgentID]; ok {
				info.AgentName = a.Name
				info.AgentEmoji = a.Emoji
			}
		}

		msgParts := partsByMsg[m.ID]
		respParts := make([]partResponse, 0, len(msgParts))
		for _, p := range msgParts {
			pr := partResponse{
				ID:        p.ID,
				MessageID: p.MessageID,
				SessionID: p.SessionID,
				Type:      p.Type,
				Synthetic: p.Synthetic,
			}
			switch p.Type {
			case "text":
				pr.Text = p.Text
			case "step-finish":
				pr.Reason = p.Text
			case "tool":
				pr.Tool = p.ToolName
				pr.ToolCallID = p.ToolCallID
				var input any
				if p.ToolInput != "" {
					if err := json.Unmarshal([]byte(p.ToolInput), &input); err != nil {
						input = p.ToolInput
					}
				}
				pr.State = &toolStateResp{
					Status: p.ToolStatus,
					Input:  input,
					Title:  p.ToolTitle,
					Output: p.ToolOutput,
				}
			case "file":
				pr.URL = p.Text
				pr.Filename = p.ToolTitle
				pr.Mime = p.ToolInput
			default:
				pr.Text = p.Text
			}
			respParts = append(respParts, pr)
		}

		result = append(result, messageResponse{
			Info:  info,
			Parts: respParts,
		})
	}
	return result
}

// handleDeleteSession handles DELETE /session/{id}
// @Summary      Delete a session
// @Description  Permanently deletes a session and all its associated messages, parts, and todos.
//
//	Also cleans up any per-session MCP clients (e.g. Playwright browser instances).
//
// @Tags         Sessions
// @Produce      json
// @Param        id   path      string  true  "Session ID"
// @Success      200  {object}  object{status=string}
// @Failure      400  {object}  object{error=string}
// @Failure      500  {object}  object{error=string}
// @Router       /session/{id} [delete]
func handleDeleteSession(store SessionStore, mcpMgr *mcp.Manager, dataDir string, onDeleted func(string)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if id == "" {
			http.Error(w, `{"error":"missing session id"}`, http.StatusBadRequest)
			return
		}

		if err := store.DeleteSession(id); err != nil {
			http.Error(w, fmt.Sprintf(`{"error":"%s"}`, err.Error()), http.StatusInternalServerError)
			return
		}

		// Clean up per-session MCP clients (e.g. Playwright browser instances)
		if mcpMgr != nil {
			mcpMgr.CleanupSession(id)
		}

		// Notify providers to clean up session state (e.g. SDK session pool)
		if onDeleted != nil {
			onDeleted(id)
		}

		// Clean up file cache for this session (best-effort, don't fail the request)
		go cleanupSessionFileCache(id, dataDir)

		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	}
}

// cleanupSessionFileCache removes cached files associated with a session.
// Files are named {sessionId}-{timestamp}-{random}{ext} in the file-cache directory.
func cleanupSessionFileCache(sessionID string, dataDir string) {
	prefix := sessionID + "-"
	dirs := []string{
		filepath.Join(dataDir, "file-cache"),
		filepath.Join(dataDir, "image-cache"), // legacy
	}
	for _, dir := range dirs {
		entries, err := os.ReadDir(dir)
		if err != nil {
			continue
		}
		for _, entry := range entries {
			if strings.HasPrefix(entry.Name(), prefix) {
				fp := filepath.Join(dir, entry.Name())
				if err := os.Remove(fp); err == nil {
					slog.Debug("cleanupSessionFileCache: removed", "file", fp)
				}
			}
		}
	}
}

// handleUpdateSession handles PATCH /session/{id}
// @Summary      Update a session
// @Description  Partially updates a session. Only provided fields are changed — title and model can be updated independently.
// @Tags         Sessions
// @Accept       json
// @Produce      json
// @Param        id    path      string                true   "Session ID"
// @Param        body  body      updateSessionRequest  true   "Fields to update"
// @Success      200   {object}  object{status=string}
// @Failure      400   {object}  object{error=string}
// @Failure      500   {object}  object{error=string}
// @Router       /session/{id} [patch]
func handleUpdateSession(store SessionStore, tc *telemetry.Collector) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if id == "" {
			http.Error(w, `{"error":"missing session id"}`, http.StatusBadRequest)
			return
		}

		var body struct {
			Title      string `json:"title"`
			ProviderID string `json:"providerID"`
			ModelID    string `json:"modelID"`
			Variant    string `json:"variant"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			http.Error(w, `{"error":"invalid request body"}`, http.StatusBadRequest)
			return
		}

		// Update title if provided
		if body.Title != "" {
			if err := store.UpdateSession(id, body.Title); err != nil {
				http.Error(w, fmt.Sprintf(`{"error":"%s"}`, err.Error()), http.StatusInternalServerError)
				return
			}
		}

		// Update model if provided
		if body.ModelID != "" {
			if err := store.UpdateSessionModel(id, body.ProviderID, body.ModelID, body.Variant); err != nil {
				http.Error(w, fmt.Sprintf(`{"error":"%s"}`, err.Error()), http.StatusInternalServerError)
				return
			}

			// Telemetry: model changed by user.
			if tc != nil {
				attrs := map[string]string{
					"provider": body.ProviderID,
					"model":    body.ModelID,
				}
				if body.Variant != "" {
					attrs["variant"] = body.Variant
				}
				tc.TrackLog(telemetry.LogEvent{
					Message:    telemetry.EventModelChanged,
					Severity:   telemetry.SeverityInfo,
					SessionID:  id,
					Module:     "api",
					Attributes: attrs,
				})
				tc.Count("model.changed", 1, attrs)
			}
		}

		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	}
}

// handleGetSessionTodos handles GET /session/{id}/todo
// @Summary      Get todos for a session
// @Description  Returns all todo items associated with the given session.
// @Tags         Sessions
// @Produce      json
// @Param        id   path      string  true  "Session ID"
// @Success      200  {array}   session.Todo
// @Failure      400  {object}  object{error=string}
// @Failure      500  {object}  object{error=string}
// @Router       /session/{id}/todo [get]

// handleGetActiveSessions returns the IDs of sessions currently being processed by the engine.
// Used by the frontend on SSE reconnect to reconcile busy/idle states.
//
// @Summary      Retorna IDs de sessões ativas (busy)
// @Tags         Sessions
// @Produce      json
// @Success      200  {object} map[string][]string "sessionIds array"
// @Router       /session/active [get]
func handleGetActiveSessions(engine EngineInterface) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ids := engine.ActiveSessionIDs()
		if ids == nil {
			ids = []string{}
		}
		writeJSON(w, http.StatusOK, map[string][]string{"sessionIds": ids})
	}
}

func handleGetSessionTodos(store SessionStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if id == "" {
			http.Error(w, `{"error":"missing session id"}`, http.StatusBadRequest)
			return
		}

		todos, err := store.GetTodos(id)
		if err != nil {
			http.Error(w, fmt.Sprintf(`{"error":"%s"}`, err.Error()), http.StatusInternalServerError)
			return
		}

		writeJSON(w, http.StatusOK, todos)
	}
}

// handleForkSession handles POST /session/{id}/fork
// Creates a new root session by cloning the source up to the specified message (inclusive).
// Guarded by FlagIsEnableForkSession — returns 404 when the flag is disabled.
func handleForkSession(store ForkSessionStore, agents AgentStore, flagReader flags.FlagReader, tc *telemetry.Collector) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		// Feature flag kill switch — same pattern as SSO handlers.
		if flagReader != nil && !flagReader.IsEnabled(flags.FlagIsEnableForkSession) {
			http.NotFound(w, r)
			return
		}

		sourceSessionID := r.PathValue("id")
		if sourceSessionID == "" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "missing session id"})
			return
		}

		var body struct {
			MessageID string `json:"messageId"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid request body"})
			return
		}
		if body.MessageID == "" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "messageId is required"})
			return
		}

		newSession, err := store.ForkSession(sourceSessionID, body.MessageID)
		if err != nil {
			errMsg := err.Error()
			if strings.Contains(errMsg, "not found") {
				writeJSON(w, http.StatusNotFound, map[string]string{"error": errMsg})
				return
			}
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": errMsg})
			return
		}

		// Telemetry: session forked.
		if tc != nil {
			attrs := map[string]string{
				"source_session_id": sourceSessionID,
				"message_id":        body.MessageID,
			}
			tc.TrackLog(telemetry.LogEvent{
				Message:    telemetry.EventSessionForked,
				Severity:   telemetry.SeverityInfo,
				Module:     "api",
				SessionID:  newSession.ID,
				Attributes: attrs,
			})
			tc.Count("session.forked", 1, attrs)
		}

		var sessionAgents []session.SessionAgent
		if agents != nil {
			var err error
			sessionAgents, err = agents.GetSessionAgents(newSession.ID)
			if err != nil {
				slog.Warn("failed to get session agents after fork", "sessionID", newSession.ID, "err", err)
			}
		}

		writeJSON(w, http.StatusCreated, sessionToResponse(newSession, sessionAgents))
	}
}

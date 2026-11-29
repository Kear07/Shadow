package api

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
)

// ErrorResponse is the standard error response shape.
type ErrorResponse struct {
	Error string `json:"error" example:"something went wrong"`
}

// PromptRequest is the body for POST /session/{id}/prompt.
type PromptRequest struct {
	Parts   []PromptPart `json:"parts"`
	Model   *PromptModel `json:"model,omitempty"`
	Variant string       `json:"variant,omitempty"`
	Agent   string       `json:"agent,omitempty"`
}

// PromptPart is a single part of a prompt (text, file, etc.).
type PromptPart struct {
	Type     string `json:"type"`
	Text     string `json:"text,omitempty"`
	FilePath string `json:"filePath,omitempty"`
	Mime     string `json:"mime,omitempty"`
	URL      string `json:"url,omitempty"`
	Filename string `json:"filename,omitempty"`
	Size     int64  `json:"size,omitempty"`
}

// PromptModel identifies which provider/model to use.
type PromptModel struct {
	ProviderID string `json:"providerID"`
	ModelID    string `json:"modelID"`
}

// EngineInterface is the interface the router uses to talk to the agentic engine.
// It accepts a raw JSON body so the engine can decode it with its own types.
type EngineInterface interface {
	PromptRaw(ctx context.Context, sessionID, directory string, body json.RawMessage) error
	Abort(sessionID string)
	CompactSession(ctx context.Context, sessionID, directory, providerID, modelID string) error
	GenerateText(ctx context.Context, systemPrompt, userPrompt, providerID, modelID string) (string, error)
	ActiveSessionIDs() []string
}

// handlePromptSession handles POST /session/{id}/prompt.
// It fires off the engine in a goroutine and returns 202 Accepted immediately.
// If setup is not complete (profile not saved), returns 423 Locked.
//
// @Summary      Send a prompt to a session (async)
// @Description  Fires off the engine in a background goroutine and returns 204 immediately. Events are streamed via SSE. Returns 423 if setup is not complete.
// @Tags         Sessions
// @Accept       json
// @Produce      json
// @Param        id   path  string        true  "Session ID"
// @Param        body body  PromptRequest true  "Prompt payload"
// @Success      204  "Prompt accepted (fire and forget)"
// @Failure      400  {object} object "Bad request (missing session id or invalid body)"
// @Failure      423  {object} object "Setup not complete"
// @Failure      500  {object} object "Internal server error"
// @Router       /session/{id}/prompt_async [post]
func handlePromptSession(engine EngineInterface, profile ProfileStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {

		sessionID := r.PathValue("id")
		if sessionID == "" {
			http.Error(w, `{"error":"missing session id"}`, http.StatusBadRequest)
			return
		}

		// Read the raw body to forward to the engine.
		var rawBody json.RawMessage
		if err := json.NewDecoder(r.Body).Decode(&rawBody); err != nil {
			http.Error(w, `{"error":"invalid request body"}`, http.StatusBadRequest)
			return
		}

		directory := DirectoryFromRequest(r)

		// Fire and forget — the engine emits SSE events as it processes.
		go func() {
			if err := engine.PromptRaw(context.Background(), sessionID, directory, rawBody); err != nil {
				slog.Error("engine prompt error",
					"sessionID", sessionID,
					"err", err,
				)
			}
		}()

		// SDK expects 204 No Content — fire and forget.
		w.WriteHeader(http.StatusNoContent)
	}
}

// handleAbortSession handles POST /session/{id}/abort.
//
// @Summary      Abort a running session
// @Description  Signals the engine to abort any in-progress work for the given session.
// @Tags         Sessions
// @Produce      json
// @Param        id  path  string  true  "Session ID"
// @Success      200 {boolean} bool "true"
// @Failure      400 {object}  object "Bad request (missing session id)"
// @Router       /session/{id}/abort [post]
func handleAbortSession(engine EngineInterface) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		sessionID := r.PathValue("id")
		if sessionID == "" {
			http.Error(w, `{"error":"missing session id"}`, http.StatusBadRequest)
			return
		}

		engine.Abort(sessionID)

		// SDK expects a boolean response.
		writeJSON(w, http.StatusOK, true)
	}
}

// writeJSON encodes v as JSON and writes it with the given status code.
func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(v); err != nil {
		slog.Error("json encode error", "err", err)
	}
}

// respondError writes a JSON error response.
func respondError(w http.ResponseWriter, status int, msg string) {
	http.Error(w, fmt.Sprintf(`{"error":"%s"}`, msg), status)
}

// handleCompactSession handles POST /session/{id}/compact.
// Forces compaction on a session regardless of current token count.
//
// @Summary      Compact a session's context
// @Description  Forces compaction on a session regardless of the current token count, summarising the conversation to reduce context size.
// @Tags         Sessions
// @Produce      json
// @Param        id  path  string  true  "Session ID"
// @Success      200 {object} map[string]string "{"status":"compacted"}"
// @Failure      400 {object} object "Bad request (missing session id)"
// @Failure      500 {object} object "Compaction failed"
// @Router       /session/{id}/compact [post]
func handleCompactSession(engine EngineInterface) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		sessionID := r.PathValue("id")
		if sessionID == "" {
			http.Error(w, `{"error":"missing session id"}`, http.StatusBadRequest)
			return
		}

		directory := DirectoryFromRequest(r)

		// Read optional model from body (frontend sends providerID/modelID).
		var body struct {
			ProviderID string `json:"providerID"`
			ModelID    string `json:"modelID"`
		}
		_ = json.NewDecoder(r.Body).Decode(&body)

		if err := engine.CompactSession(r.Context(), sessionID, directory, body.ProviderID, body.ModelID); err != nil {
			slog.Error("compact session failed", "sessionID", sessionID, "err", err)
			http.Error(w, fmt.Sprintf(`{"error":"%s"}`, err.Error()), http.StatusInternalServerError)
			return
		}

		writeJSON(w, http.StatusOK, map[string]string{"status": "compacted"})
	}
}

// handleDeleteMessage handles DELETE /session/{id}/message/{msgId}.
// Deletes a specific message and its parts from a session.
//
// @Summary      Delete a message from a session
// @Description  Deletes a specific message and all its parts from a session. Useful for removing problematic messages.
// @Tags         Sessions
// @Produce      json
// @Param        id     path  string  true  "Session ID"
// @Param        msgId  path  string  true  "Message ID"
// @Success      200 {object} map[string]string "{"status":"deleted"}"
// @Failure      400 {object} object "Bad request (missing id)"
// @Failure      500 {object} object "Delete failed"
// @Router       /session/{id}/message/{msgId} [delete]
func handleDeleteMessage(store SessionStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		sessionID := r.PathValue("id")
		msgID := r.PathValue("msgId")
		if sessionID == "" || msgID == "" {
			http.Error(w, `{"error":"missing session or message id"}`, http.StatusBadRequest)
			return
		}

		if err := store.DeleteMessage(msgID); err != nil {
			slog.Error("delete message failed", "sessionID", sessionID, "messageID", msgID, "err", err)
			http.Error(w, fmt.Sprintf(`{"error":"%s"}`, err.Error()), http.StatusInternalServerError)
			return
		}

		slog.Info("message deleted", "sessionID", sessionID, "messageID", msgID)
		writeJSON(w, http.StatusOK, map[string]string{"status": "deleted"})
	}
}

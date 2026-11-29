package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"sync"

	"github.com/kear07/ghost-server/internal/tool"
)

// QuestionReply is the reply payload for a pending question.
type QuestionReply struct {
	Answers  []any `json:"answers"`
	Rejected bool
}

// pendingEntry holds the reply channel and the directory where the question was asked.
// Directory is needed to emit SSE resolution events to the correct clients.
type pendingEntry struct {
	ch        chan QuestionReply
	directory string
}

// QuestionManager manages pending questions waiting for user replies.
type QuestionManager struct {
	mu          sync.RWMutex
	pending     map[string]pendingEntry // requestID -> pending entry
	broadcaster SSEBroadcaster         // optional — emits question.replied/rejected SSE events
}

// SSEBroadcaster is the interface for emitting SSE events.
// Matches the interface used by tools (tool.SSEBroadcaster).
type SSEBroadcaster interface {
	BroadcastRaw(directory string, event any)
}

// NewQuestionManager creates a new QuestionManager.
func NewQuestionManager() *QuestionManager {
	return &QuestionManager{
		pending: make(map[string]pendingEntry),
	}
}

// SetBroadcaster sets the SSE broadcaster for emitting question lifecycle events.
// Must be called before any Reply/Reject if SSE notifications are desired.
func (qm *QuestionManager) SetBroadcaster(b SSEBroadcaster) {
	qm.broadcaster = b
}

// Ask registers a pending question and returns a channel that will receive the reply.
// The caller blocks on the returned channel until the user responds.
func (qm *QuestionManager) Ask(requestID string) <-chan QuestionReply {
	return qm.AskWithDirectory(requestID, "")
}

// AskWithDirectory registers a pending question with a directory for SSE routing.
func (qm *QuestionManager) AskWithDirectory(requestID, directory string) <-chan QuestionReply {
	qm.mu.Lock()
	defer qm.mu.Unlock()

	ch := make(chan QuestionReply, 1)
	qm.pending[requestID] = pendingEntry{ch: ch, directory: directory}
	return ch
}

// AskQuestion implements tool.QuestionAsker. Returns tool.QuestionReply on the channel.
func (qm *QuestionManager) AskQuestion(requestID string, directory string) <-chan tool.QuestionReply {
	internalCh := qm.AskWithDirectory(requestID, directory)
	outCh := make(chan tool.QuestionReply, 1)
	go func() {
		reply := <-internalCh
		outCh <- tool.QuestionReply{
			Answers:  reply.Answers,
			Rejected: reply.Rejected,
		}
		close(outCh)
	}()
	return outCh
}

// Reply sends answers to the waiting channel for the given request ID.
func (qm *QuestionManager) Reply(requestID string, answers []any) error {
	qm.mu.Lock()
	entry, ok := qm.pending[requestID]
	if ok {
		delete(qm.pending, requestID)
	}
	qm.mu.Unlock()

	if !ok {
		return fmt.Errorf("no pending question for id %s", requestID)
	}

	entry.ch <- QuestionReply{Answers: answers}
	close(entry.ch)

	// Emit SSE event so the frontend knows to remove the question from the queue.
	// This is critical for SSE reconnect scenarios: without it, replayed
	// question.asked events re-add resolved questions to the UI.
	qm.broadcastResolution(requestID, "question.replied", entry.directory)
	return nil
}

// Reject sends a rejection to the waiting channel for the given request ID.
func (qm *QuestionManager) Reject(requestID string) error {
	qm.mu.Lock()
	entry, ok := qm.pending[requestID]
	if ok {
		delete(qm.pending, requestID)
	}
	qm.mu.Unlock()

	if !ok {
		return fmt.Errorf("no pending question for id %s", requestID)
	}

	entry.ch <- QuestionReply{Rejected: true}
	close(entry.ch)

	// Emit SSE event so the frontend knows to remove the question from the queue.
	qm.broadcastResolution(requestID, "question.rejected", entry.directory)
	return nil
}

// Cancel removes a pending question from the map without sending a reply.
// Used when the question times out in the tool — the goroutine that was
// listening on the channel has already exited, so we just need to clean up
// the map entry to prevent memory leaks and stale 200s on late replies.
func (qm *QuestionManager) Cancel(requestID string) {
	qm.mu.Lock()
	entry, ok := qm.pending[requestID]
	if ok {
		delete(qm.pending, requestID)
	}
	qm.mu.Unlock()

	if ok {
		// Drain and close the channel to prevent goroutine leaks in AskQuestion.
		// The buffered channel (cap 1) may be empty — select with default handles that.
		select {
		case <-entry.ch:
		default:
		}
		close(entry.ch)
	}
}

// broadcastResolution emits a question.replied or question.rejected SSE event.
func (qm *QuestionManager) broadcastResolution(requestID string, eventType string, directory string) {
	if qm.broadcaster == nil {
		return
	}
	qm.broadcaster.BroadcastRaw(directory, map[string]any{
		"type": eventType,
		"properties": map[string]any{
			"requestID": requestID,
		},
	})
}

// handleReplyQuestion handles POST /question/{id}/reply
//
//	@Summary		Reply to a pending question
//	@Description	Sends answers to a pending question by its request ID.
//	@Tags			Questions
//	@Accept			json
//	@Produce		json
//	@Param			id		path		string					true	"Question request ID"
//	@Param			body	body		questionReplyRequest	true	"Reply answers"
//	@Success		200		{object}	object{status=string}
//	@Failure		400		{object}	object{error=string}
//	@Failure		404		{object}	object{error=string}
//	@Router			/question/{id}/reply [post]
func handleReplyQuestion(qm *QuestionManager) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if id == "" {
			http.Error(w, `{"error":"missing question id"}`, http.StatusBadRequest)
			return
		}

		var body struct {
			Answers []any `json:"answers"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			http.Error(w, `{"error":"invalid request body"}`, http.StatusBadRequest)
			return
		}

		if err := qm.Reply(id, body.Answers); err != nil {
			http.Error(w, fmt.Sprintf(`{"error":"%s"}`, err.Error()), http.StatusNotFound)
			return
		}

		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	}
}

// handleRejectQuestion handles POST /question/{id}/reject
//
//	@Summary		Reject a pending question
//	@Description	Rejects a pending question by its request ID, signaling the agent to stop.
//	@Tags			Questions
//	@Produce		json
//	@Param			id	path		string	true	"Question request ID"
//	@Success		200	{object}	object{status=string}
//	@Failure		400	{object}	object{error=string}
//	@Failure		404	{object}	object{error=string}
//	@Router			/question/{id}/reject [post]
func handleRejectQuestion(qm *QuestionManager) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if id == "" {
			http.Error(w, `{"error":"missing question id"}`, http.StatusBadRequest)
			return
		}

		if err := qm.Reject(id); err != nil {
			http.Error(w, fmt.Sprintf(`{"error":"%s"}`, err.Error()), http.StatusNotFound)
			return
		}

		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	}
}

// handleReplyPermission handles POST /session/{id}/permissions/{reqID}
//
//	@Summary		Reply to a permission request
//	@Description	Sends answers to a pending permission request within a session.
//	@Tags			Permissions
//	@Accept			json
//	@Produce		json
//	@Param			id		path		string					true	"Session ID"
//	@Param			reqID	path		string					true	"Permission request ID"
//	@Param			body	body		permissionReplyRequest	true	"Reply answers"
//	@Success		200		{object}	object{status=string}
//	@Failure		400		{object}	object{error=string}
//	@Failure		404		{object}	object{error=string}
//	@Router			/session/{id}/permissions/{reqID} [post]
func handleReplyPermission(qm *QuestionManager) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		reqID := r.PathValue("reqID")
		if reqID == "" {
			http.Error(w, `{"error":"missing request id"}`, http.StatusBadRequest)
			return
		}

		var body struct {
			Answers []any `json:"answers"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			http.Error(w, `{"error":"invalid request body"}`, http.StatusBadRequest)
			return
		}

		if err := qm.Reply(reqID, body.Answers); err != nil {
			http.Error(w, fmt.Sprintf(`{"error":"%s"}`, err.Error()), http.StatusNotFound)
			return
		}

		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	}
}

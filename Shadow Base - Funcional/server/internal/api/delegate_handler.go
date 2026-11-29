package api

import (
	"fmt"
	"net/http"
	"sync"

	"github.com/kear07/ghost-server/internal/tool"
)

// DelegateAction is the user's chosen action for a delegation proposal.
type DelegateAction string

const (
	DelegateAccept  DelegateAction = "accept"
	DelegateInline  DelegateAction = "inline"
	DelegateDiscard DelegateAction = "discard"
)

// DelegateManager manages pending delegate proposals waiting for user decisions.
// Mirrors QuestionManager but with delegation-specific semantics (accept/inline/discard).
type DelegateManager struct {
	mu      sync.RWMutex
	pending map[string]chan tool.DelegateReply // requestID -> reply channel
}

// NewDelegateManager creates a new DelegateManager.
func NewDelegateManager() *DelegateManager {
	return &DelegateManager{
		pending: make(map[string]chan tool.DelegateReply),
	}
}

// Respond sends the user's action to the waiting channel for the given request ID.
func (dm *DelegateManager) Respond(requestID string, action DelegateAction) error {
	dm.mu.Lock()
	ch, ok := dm.pending[requestID]
	if ok {
		delete(dm.pending, requestID)
	}
	dm.mu.Unlock()

	if !ok {
		return fmt.Errorf("nenhuma proposta de delegação pendente para id %s", requestID)
	}

	ch <- tool.DelegateReply{Action: string(action)}
	close(ch)
	return nil
}

// CancelProposal removes a pending proposal without responding.
// Called when the delegate tool times out or is cancelled, so that
// late user actions return 404 instead of 200-with-no-effect.
func (dm *DelegateManager) CancelProposal(requestID string) {
	dm.mu.Lock()
	ch, ok := dm.pending[requestID]
	if ok {
		delete(dm.pending, requestID)
		close(ch)
	}
	dm.mu.Unlock()
}

// ProposeDelegation implements tool.DelegateAsker.
// Returns the tool.DelegateReply channel directly — no adapter goroutine needed.
func (dm *DelegateManager) ProposeDelegation(requestID string) <-chan tool.DelegateReply {
	dm.mu.Lock()
	defer dm.mu.Unlock()

	ch := make(chan tool.DelegateReply, 1)
	dm.pending[requestID] = ch
	return ch
}

// handleDelegateAction handles POST /delegate/{id}/{action}
// where action is "accept", "inline", or "discard".
//
//	@Summary		Responder a uma proposta de delegação
//	@Description	Envia a decisão do usuário (accept/inline/discard) para uma delegação pendente.
//	@Tags			Delegate
//	@Produce		json
//	@Param			id		path		string	true	"ID da proposta de delegação"
//	@Param			action	path		string	true	"Ação: accept, inline ou discard"
//	@Success		200		{object}	object{status=string}
//	@Failure		400		{object}	object{error=string}
//	@Failure		404		{object}	object{error=string}
//	@Router			/delegate/{id}/{action} [post]
func handleDelegateAction(dm *DelegateManager) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if id == "" {
			respondError(w, http.StatusBadRequest, "id da delegação é obrigatório")
			return
		}

		action := DelegateAction(r.PathValue("action"))
		switch action {
		case DelegateAccept, DelegateInline, DelegateDiscard:
			// válido
		default:
			respondError(w, http.StatusBadRequest, fmt.Sprintf("ação %q inválida, deve ser accept/inline/discard", action))
			return
		}

		if err := dm.Respond(id, action); err != nil {
			respondError(w, http.StatusNotFound, err.Error())
			return
		}

		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	}
}

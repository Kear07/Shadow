package api

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestNewDelegateManager(t *testing.T) {
	dm := NewDelegateManager()
	if dm == nil {
		t.Fatal("NewDelegateManager returned nil")
	}
}

func TestDelegateManager_ProposeAndRespond(t *testing.T) {
	dm := NewDelegateManager()

	ch := dm.ProposeDelegation("req-1")

	// Respond in goroutine
	go func() {
		if err := dm.Respond("req-1", DelegateAccept); err != nil {
			t.Errorf("Respond error: %v", err)
		}
	}()

	reply := <-ch
	if reply.Action != string(DelegateAccept) {
		t.Errorf("Action = %q, want %q", reply.Action, DelegateAccept)
	}
}

func TestDelegateManager_RespondNotFound(t *testing.T) {
	dm := NewDelegateManager()

	err := dm.Respond("nonexistent", DelegateAccept)
	if err == nil {
		t.Fatal("expected error for nonexistent request")
	}
}

func TestDelegateManager_RespondOnlyOnce(t *testing.T) {
	dm := NewDelegateManager()

	ch := dm.ProposeDelegation("req-1")

	go func() { <-ch }() // consume

	if err := dm.Respond("req-1", DelegateInline); err != nil {
		t.Fatalf("first Respond should succeed: %v", err)
	}

	// Second respond should fail (already consumed)
	if err := dm.Respond("req-1", DelegateDiscard); err == nil {
		t.Fatal("second Respond should fail")
	}
}

func TestDelegateManager_AllActions(t *testing.T) {
	actions := []DelegateAction{DelegateAccept, DelegateInline, DelegateDiscard}

	for _, action := range actions {
		t.Run(string(action), func(t *testing.T) {
			dm := NewDelegateManager()
			ch := dm.ProposeDelegation("req-" + string(action))

			go func() {
				dm.Respond("req-"+string(action), action)
			}()

			reply := <-ch
			if reply.Action != string(action) {
				t.Errorf("Action = %q, want %q", reply.Action, action)
			}
		})
	}
}

func TestHandleDelegateAction_Accept(t *testing.T) {
	dm := NewDelegateManager()
	ch := dm.ProposeDelegation("req-1")

	handler := handleDelegateAction(dm)

	mux := http.NewServeMux()
	mux.HandleFunc("POST /delegate/{id}/{action}", handler)

	req := httptest.NewRequest("POST", "/delegate/req-1/accept", nil)
	rec := httptest.NewRecorder()

	mux.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Errorf("status = %d, want %d. Body: %s", rec.Code, http.StatusOK, rec.Body.String())
	}

	reply := <-ch
	if reply.Action != string(DelegateAccept) {
		t.Errorf("Action = %q, want %q", reply.Action, DelegateAccept)
	}
}

func TestHandleDelegateAction_Inline(t *testing.T) {
	dm := NewDelegateManager()
	ch := dm.ProposeDelegation("req-2")

	handler := handleDelegateAction(dm)

	mux := http.NewServeMux()
	mux.HandleFunc("POST /delegate/{id}/{action}", handler)

	req := httptest.NewRequest("POST", "/delegate/req-2/inline", nil)
	rec := httptest.NewRecorder()

	mux.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Errorf("status = %d, want %d", rec.Code, http.StatusOK)
	}

	reply := <-ch
	if reply.Action != string(DelegateInline) {
		t.Errorf("Action = %q, want %q", reply.Action, DelegateInline)
	}
}

func TestHandleDelegateAction_Discard(t *testing.T) {
	dm := NewDelegateManager()
	ch := dm.ProposeDelegation("req-3")

	handler := handleDelegateAction(dm)

	mux := http.NewServeMux()
	mux.HandleFunc("POST /delegate/{id}/{action}", handler)

	req := httptest.NewRequest("POST", "/delegate/req-3/discard", nil)
	rec := httptest.NewRecorder()

	mux.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Errorf("status = %d, want %d", rec.Code, http.StatusOK)
	}

	reply := <-ch
	if reply.Action != string(DelegateDiscard) {
		t.Errorf("Action = %q, want %q", reply.Action, DelegateDiscard)
	}
}

func TestHandleDelegateAction_InvalidAction(t *testing.T) {
	dm := NewDelegateManager()

	handler := handleDelegateAction(dm)

	mux := http.NewServeMux()
	mux.HandleFunc("POST /delegate/{id}/{action}", handler)

	req := httptest.NewRequest("POST", "/delegate/req-1/bogus", nil)
	rec := httptest.NewRecorder()

	mux.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Errorf("status = %d, want %d", rec.Code, http.StatusBadRequest)
	}
}

func TestHandleDelegateAction_NotFound(t *testing.T) {
	dm := NewDelegateManager()

	handler := handleDelegateAction(dm)

	mux := http.NewServeMux()
	mux.HandleFunc("POST /delegate/{id}/{action}", handler)

	req := httptest.NewRequest("POST", "/delegate/nonexistent/accept", nil)
	rec := httptest.NewRecorder()

	mux.ServeHTTP(rec, req)

	if rec.Code != http.StatusNotFound {
		t.Errorf("status = %d, want %d", rec.Code, http.StatusNotFound)
	}
}

func TestDelegateManager_CancelProposal(t *testing.T) {
	dm := NewDelegateManager()

	dm.ProposeDelegation("req-cancel")
	dm.CancelProposal("req-cancel")

	// Respond after cancel should fail (entry removed)
	err := dm.Respond("req-cancel", DelegateAccept)
	if err == nil {
		t.Fatal("Respond after CancelProposal should fail")
	}
}

func TestDelegateManager_CancelProposal_Nonexistent(t *testing.T) {
	dm := NewDelegateManager()

	// Cancel a non-existent proposal should not panic
	dm.CancelProposal("nonexistent")
}

func TestDelegateManager_ProposeDelegation_DirectChannel(t *testing.T) {
	dm := NewDelegateManager()

	ch := dm.ProposeDelegation("req-direct")

	go func() {
		dm.Respond("req-direct", DelegateInline)
	}()

	reply := <-ch
	if reply.Action != "inline" {
		t.Errorf("Action = %q, want 'inline'", reply.Action)
	}
}

// delegate_handler.go:119 — empty id path value (defensive guard)
func TestHandleDelegateAction_EmptyID(t *testing.T) {
	dm := NewDelegateManager()
	handler := handleDelegateAction(dm)

	// Call handler directly (bypassing mux routing) to hit the id=="" guard.
	// In production, Go's ServeMux would never route here with empty id,
	// but this tests the defensive check.
	req := httptest.NewRequest("POST", "/delegate//accept", nil)
	req.SetPathValue("id", "")
	req.SetPathValue("action", "accept")
	rec := httptest.NewRecorder()

	handler(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Errorf("status = %d, want %d", rec.Code, http.StatusBadRequest)
	}
}

func TestHandleDelegateAction_AfterCancel_Returns404(t *testing.T) {
	dm := NewDelegateManager()

	dm.ProposeDelegation("req-cancel-late")
	dm.CancelProposal("req-cancel-late")

	handler := handleDelegateAction(dm)

	mux := http.NewServeMux()
	mux.HandleFunc("POST /delegate/{id}/{action}", handler)

	req := httptest.NewRequest("POST", "/delegate/req-cancel-late/accept", nil)
	rec := httptest.NewRecorder()

	mux.ServeHTTP(rec, req)

	if rec.Code != http.StatusNotFound {
		t.Errorf("status = %d, want %d (proposal was cancelled)", rec.Code, http.StatusNotFound)
	}
}

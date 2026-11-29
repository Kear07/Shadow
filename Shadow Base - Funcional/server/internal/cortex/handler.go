package cortex

import (
	"encoding/json"
	"log/slog"
	"net/http"
)

// Handler provides HTTP endpoints for the Cortex API.
type Handler struct {
	store *Store
}

// NewHandler creates a new Cortex HTTP handler.
func NewHandler(store *Store) *Handler {
	return &Handler{store: store}
}

// writeJSON writes v as JSON with a 200 status. Errors are logged but not
// surfaced to the client (the headers are already committed by the time
// encoding could fail in practice).
func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(v); err != nil {
		slog.Warn("cortex: failed to encode response", "err", err)
	}
}

// HandleGet returns the current cortex state.
// GET /cortex
func (h *Handler) HandleGet(w http.ResponseWriter, _ *http.Request) {
	c, err := h.store.Get()
	if err != nil {
		slog.Error("cortex: failed to load", "err", err)
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	writeJSON(w, c)
}

// HandleUpdate applies a partial update to the cortex.
// PATCH /cortex
func (h *Handler) HandleUpdate(w http.ResponseWriter, r *http.Request) {
	var u Update
	if err := json.NewDecoder(r.Body).Decode(&u); err != nil {
		http.Error(w, "invalid JSON: "+err.Error(), http.StatusBadRequest)
		return
	}
	if u.IsEmpty() {
		http.Error(w, "update has no fields", http.StatusBadRequest)
		return
	}

	c, err := h.store.Apply(u)
	if err != nil {
		slog.Error("cortex: failed to update", "err", err)
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	slog.Info("cortex: updated", "project", c.Project,
		"decisions", len(c.Decisions),
		"patterns", len(c.Patterns),
		"pending", len(c.Pending),
		"keyFiles", len(c.KeyFiles),
		"notes", len(c.Notes),
	)

	writeJSON(w, c)
}

// HandleReplace replaces the entire cortex.
// PUT /cortex
//
// Note: Save() applies MaxListSize caps before persistence — clients cannot
// plant unbounded payloads that would later balloon the system prompt.
func (h *Handler) HandleReplace(w http.ResponseWriter, r *http.Request) {
	var c Cortex
	if err := json.NewDecoder(r.Body).Decode(&c); err != nil {
		http.Error(w, "invalid JSON: "+err.Error(), http.StatusBadRequest)
		return
	}

	if err := h.store.Save(&c); err != nil {
		slog.Error("cortex: failed to save", "err", err)
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	// Re-fetch the persisted (and capped) state so the response reflects what
	// will actually be loaded on the next prompt.
	saved, err := h.store.Get()
	if err != nil {
		slog.Error("cortex: failed to read back after save", "err", err)
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}

	slog.Info("cortex: replaced", "project", saved.Project)
	writeJSON(w, saved)
}

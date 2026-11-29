package api

import (
	"net/http"

	"github.com/kear07/ghost-server/internal/agents"
)

// handleListPresets returns all agent presets.
//
//	@Summary		List agent presets
//	@Description	Returns all agent presets (embedded defaults + disk overrides).
//	@Tags			agents
//	@Produce		json
//	@Success		200	{array}	agents.AgentPreset
//	@Router			/agent/presets [get]
func handleListPresets(store *agents.PresetStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		presets := store.GetAll()
		if presets == nil {
			presets = []agents.AgentPreset{}
		}
		writeJSON(w, http.StatusOK, presets)
	}
}

// handleGetPreset returns a single agent preset by role.
//
//	@Summary		Get agent preset by role
//	@Description	Returns a single agent preset matching the given role.
//	@Tags			agents
//	@Produce		json
//	@Param			role	path		string	true	"Agent role"
//	@Success		200		{object}	agents.AgentPreset
//	@Failure		404		{object}	object{error=string}
//	@Router			/agent/presets/{role} [get]
func handleGetPreset(store *agents.PresetStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		role := r.PathValue("role")
		if role == "" {
			respondError(w, http.StatusBadRequest, "role is required")
			return
		}

		preset := store.GetByRole(role)
		if preset == nil {
			respondError(w, http.StatusNotFound, "preset not found")
			return
		}

		writeJSON(w, http.StatusOK, preset)
	}
}

// handleReloadPresets re-reads presets from disk (embedded are always present).
//
//	@Summary		Reload agent presets
//	@Description	Re-reads preset files from disk, picking up any changes.
//	@Tags			agents
//	@Produce		json
//	@Success		200	{object}	object{status=string}
//	@Router			/agent/presets/reload [post]
func handleReloadPresets(store *agents.PresetStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		store.Reload()
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	}
}

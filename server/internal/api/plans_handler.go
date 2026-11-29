package api

import (
	"fmt"
	"net/http"

	"github.com/kear07/ghost-server/internal/tool"
)

// handleListPlans handles GET /plans — returns metadata for all plans.
//
//	@Summary		List all plans
//	@Description	Returns metadata for all plans (without full content).
//	@Tags			Plans
//	@Produce		json
//	@Success		200	{object}	object{plans=[]tool.PlanMeta}
//	@Failure		500	{object}	object{error=string}
//	@Router			/plans [get]
func handleListPlans(plans *tool.PlansTool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		list, err := plans.ListPlans()
		if err != nil {
			respondError(w, http.StatusInternalServerError, fmt.Sprintf("failed to list plans: %s", err))
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"plans": list})
	}
}

// handleGetPlan handles GET /plans/{id} — returns a plan with full content.
//
//	@Summary		Get a plan
//	@Description	Returns a single plan by ID, including its full content.
//	@Tags			Plans
//	@Produce		json
//	@Param			id	path		string	true	"Plan ID"
//	@Success		200	{object}	tool.Plan
//	@Failure		400	{object}	object{error=string}
//	@Failure		404	{object}	object{error=string}
//	@Router			/plans/{id} [get]
func handleGetPlan(plans *tool.PlansTool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if id == "" {
			respondError(w, http.StatusBadRequest, "missing plan id")
			return
		}

		plan, err := plans.GetPlan(id)
		if err != nil {
			respondError(w, http.StatusNotFound, err.Error())
			return
		}

		writeJSON(w, http.StatusOK, plan)
	}
}

// handleGetPlanRaw handles GET /plans/{id}/raw — returns raw content without frontmatter.
// Sets Content-Type based on the plan's format.
// Adds CSP header for HTML content (sandboxed rendering).
//
//	@Summary		Get plan raw content
//	@Description	Returns the raw plan content (markdown or HTML) without frontmatter metadata.
//	@Tags			Plans
//	@Produce		plain
//	@Param			id	path		string	true	"Plan ID"
//	@Success		200	{string}	string	"Raw plan content (text/markdown or text/html)"
//	@Failure		400	{object}	object{error=string}
//	@Failure		404	{object}	object{error=string}
//	@Router			/plans/{id}/raw [get]
func handleGetPlanRaw(plans *tool.PlansTool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if id == "" {
			respondError(w, http.StatusBadRequest, "missing plan id")
			return
		}

		content, format, err := plans.GetPlanRaw(id)
		if err != nil {
			respondError(w, http.StatusNotFound, err.Error())
			return
		}

		if format == "html" {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: https:;")
		} else {
			w.Header().Set("Content-Type", "text/markdown; charset=utf-8")
		}

		w.WriteHeader(http.StatusOK)
		fmt.Fprint(w, content)
	}
}

// handleDeletePlan handles DELETE /plans/{id} — soft-deletes a plan.
//
//	@Summary		Delete a plan
//	@Description	Soft-deletes a plan by moving it to the trash directory.
//	@Tags			Plans
//	@Produce		json
//	@Param			id	path		string	true	"Plan ID"
//	@Success		200	{object}	object{ok=bool}
//	@Failure		400	{object}	object{error=string}
//	@Failure		404	{object}	object{error=string}
//	@Router			/plans/{id} [delete]
func handleDeletePlan(plans *tool.PlansTool) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if id == "" {
			respondError(w, http.StatusBadRequest, "missing plan id")
			return
		}

		if err := plans.DeletePlan(r.Context(), id); err != nil {
			respondError(w, http.StatusNotFound, err.Error())
			return
		}

		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
	}
}

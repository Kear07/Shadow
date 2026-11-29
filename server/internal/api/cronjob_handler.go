package api

import (
	"database/sql"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"

	cron "github.com/robfig/cron/v3"
	"github.com/kear07/ghost-server/internal/cronjob"
	"github.com/kear07/ghost-server/internal/flags"
)

const (
	errInternal     = "internal error"
	errNotFound     = "cronjob not found"
	headerCType     = "Content-Type"
	mimeJSON        = "application/json"
	defaultTimezone = "America/Sao_Paulo"
	defaultMaxDurS  = 600
)

// cronParser is a shared parser for cron expressions.
var cronParser = cron.NewParser(cron.Minute | cron.Hour | cron.Dom | cron.Month | cron.Dow | cron.Descriptor)

// validCron reports whether expr is a valid cron schedule expression.
// Timezone prefixes are rejected because the scheduler applies CRON_TZ separately.
func validCron(expr string) bool {
	expr = strings.TrimSpace(expr)
	if expr == "" {
		return false
	}

	fields := strings.Fields(expr)
	if len(fields) > 0 {
		first := fields[0]
		if strings.HasPrefix(first, "TZ=") || strings.HasPrefix(first, "CRON_TZ=") {
			return false
		}
	}

	_, err := cronParser.Parse(expr)
	return err == nil
}

// validTimezone reports whether tz is a valid IANA timezone name.
func validTimezone(tz string) bool {
	_, err := time.LoadLocation(tz)
	return err == nil
}

// jsonOK writes a JSON response with 200.
func jsonOK(w http.ResponseWriter, v interface{}) {
	w.Header().Set(headerCType, mimeJSON)
	json.NewEncoder(w).Encode(v) //nolint:errcheck // best-effort response encoding
}

// jsonCreated writes a JSON response with 201.
func jsonCreated(w http.ResponseWriter, v interface{}) {
	w.Header().Set(headerCType, mimeJSON)
	w.WriteHeader(http.StatusCreated)
	json.NewEncoder(w).Encode(v) //nolint:errcheck // best-effort response encoding
}

// cronjobGuard returns a middleware that returns 404 when the cronjobs flag is disabled.
func cronjobGuard(flagReader flags.FlagReader) func(http.HandlerFunc) http.HandlerFunc {
	return func(next http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			if flagReader == nil || !flagReader.IsEnabled(flags.FlagIsEnableCronjobs) {
				http.Error(w, "cronjobs not enabled", http.StatusNotFound)
				return
			}
			next(w, r)
		}
	}
}

// handleListCronjobs returns all cronjobs with optional last run and next run info.
func handleListCronjobs(store *cronjob.Store, scheduler *cronjob.Scheduler, agents AgentStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		jobs, err := store.List()
		if err != nil {
			slog.Error("cronjob: failed to list", "err", err)
			http.Error(w, errInternal, http.StatusInternalServerError)
			return
		}

		statuses := make([]cronjob.Status, 0, len(jobs))
		for _, j := range jobs {
			st := cronjob.Status{Cronjob: *j}

			// Enrich with agent metadata
			if agent, err := agents.GetAgent(j.AgentID); err == nil && agent != nil {
				st.AgentName = agent.Name
				st.AgentEmoji = agent.Emoji
			}

			// Last run
			if lastRun, err := store.LastRun(j.ID); err == nil {
				st.LastRun = lastRun
			}

			// Next scheduled run
			st.NextRun = scheduler.NextRun(j.ID)

			statuses = append(statuses, st)
		}

		jsonOK(w, statuses)
	}
}

// createCronjobRequest is the payload for creating a cronjob.
type createCronjobRequest struct {
	Name         string `json:"name"`
	AgentID      string `json:"agentId"`
	Prompt       string `json:"prompt"`
	Schedule     string `json:"schedule"`
	Timezone     string `json:"timezone"`
	Enabled      *bool  `json:"enabled,omitempty"`
	Model        string `json:"model,omitempty"`
	MaxDurationS int    `json:"maxDurationS,omitempty"`
}

// handleCreateCronjob creates a new cronjob and registers it in the scheduler.
func handleCreateCronjob(store *cronjob.Store, scheduler *cronjob.Scheduler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req createCronjobRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}

		if req.Name == "" || req.AgentID == "" || req.Prompt == "" || req.Schedule == "" {
			http.Error(w, "name, agentId, prompt and schedule are required", http.StatusBadRequest)
			return
		}

		if !validCron(req.Schedule) {
			http.Error(w, "invalid cron schedule expression", http.StatusBadRequest)
			return
		}

		tz := req.Timezone
		if tz == "" {
			tz = defaultTimezone
		}
		if !validTimezone(tz) {
			http.Error(w, "invalid timezone", http.StatusBadRequest)
			return
		}

		job := buildCronjobFromCreate(req, tz)

		if err := store.Create(job); err != nil {
			slog.Error("cronjob: failed to create", "err", err)
			http.Error(w, errInternal, http.StatusInternalServerError)
			return
		}

		if job.Enabled {
			scheduler.AddJob(r.Context(), job)
		}

		jsonCreated(w, job)
	}
}

// buildCronjobFromCreate builds a Cronjob entity from a validated create request.
func buildCronjobFromCreate(req createCronjobRequest, tz string) *cronjob.Cronjob {
	enabled := true
	if req.Enabled != nil {
		enabled = *req.Enabled
	}

	maxDur := defaultMaxDurS
	if req.MaxDurationS > 0 {
		maxDur = req.MaxDurationS
	}

	return &cronjob.Cronjob{
		Name:         req.Name,
		AgentID:      req.AgentID,
		Prompt:       req.Prompt,
		Schedule:     req.Schedule,
		Timezone:     tz,
		Enabled:      enabled,
		Model:        req.Model,
		MaxDurationS: maxDur,
	}
}

// handleGetCronjob returns a single cronjob by ID.
func handleGetCronjob(store *cronjob.Store) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		job, err := store.Get(id)
		if err != nil {
			handleStoreError(w, id, err, "get")
			return
		}

		jsonOK(w, job)
	}
}

// updateCronjobRequest is the typed payload for PATCH updates.
// Pointer fields distinguish "not provided" (nil) from "set to zero value".
type updateCronjobRequest struct {
	Name         *string `json:"name,omitempty"`
	AgentID      *string `json:"agentId,omitempty"`
	Prompt       *string `json:"prompt,omitempty"`
	Schedule     *string `json:"schedule,omitempty"`
	Timezone     *string `json:"timezone,omitempty"`
	Enabled      *bool   `json:"enabled,omitempty"`
	Model        *string `json:"model,omitempty"`
	MaxDurationS *int    `json:"maxDurationS,omitempty"`
}

// validateUpdateRequest checks optional cron/timezone fields and returns an error message or empty string.
func validateUpdateRequest(req updateCronjobRequest) string {
	if req.Schedule != nil && !validCron(*req.Schedule) {
		return "invalid cron schedule expression"
	}
	if req.Timezone != nil && !validTimezone(*req.Timezone) {
		return "invalid timezone"
	}
	if req.MaxDurationS != nil && *req.MaxDurationS < 0 {
		return "maxDurationS must be >= 0"
	}
	return ""
}

// handleStoreError writes the appropriate HTTP error for store operations.
func handleStoreError(w http.ResponseWriter, id string, err error, action string) {
	if errors.Is(err, sql.ErrNoRows) || strings.Contains(err.Error(), "not found") {
		http.Error(w, errNotFound, http.StatusNotFound)
	} else {
		slog.Error("cronjob: failed to "+action, "id", id, "err", err) //nolint:gosec // id comes from URL path param, structured slog field
		http.Error(w, errInternal, http.StatusInternalServerError)
	}
}

// handleUpdateCronjob applies partial updates to a cronjob.
func handleUpdateCronjob(store *cronjob.Store, scheduler *cronjob.Scheduler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")

		var req updateCronjobRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			http.Error(w, "invalid request body", http.StatusBadRequest)
			return
		}

		if msg := validateUpdateRequest(req); msg != "" {
			http.Error(w, msg, http.StatusBadRequest)
			return
		}

		updates := buildUpdatesMap(req)
		if len(updates) == 0 {
			http.Error(w, "no valid fields to update", http.StatusBadRequest)
			return
		}

		if err := store.Update(id, updates); err != nil {
			handleStoreError(w, id, err, "update")
			return
		}

		syncAfterUpdate(w, r, id, store, scheduler)
	}
}

// buildUpdatesMap converts non-nil fields from an update request into a column-keyed map.
func buildUpdatesMap(req updateCronjobRequest) map[string]interface{} {
	updates := make(map[string]interface{})
	if req.Name != nil {
		updates["name"] = *req.Name
	}
	if req.AgentID != nil {
		updates["agent_id"] = *req.AgentID
	}
	if req.Prompt != nil {
		updates["prompt"] = *req.Prompt
	}
	if req.Schedule != nil {
		updates["schedule"] = *req.Schedule
	}
	if req.Timezone != nil {
		updates["timezone"] = *req.Timezone
	}
	if req.Enabled != nil {
		updates["enabled"] = *req.Enabled
	}
	if req.Model != nil {
		updates["model"] = *req.Model
	}
	if req.MaxDurationS != nil {
		updates["max_duration_s"] = *req.MaxDurationS
	}
	return updates
}

// syncAfterUpdate reloads the job from the store and re-syncs the scheduler.
func syncAfterUpdate(w http.ResponseWriter, r *http.Request, id string, store *cronjob.Store, scheduler *cronjob.Scheduler) {
	job, err := store.Get(id)
	if err != nil {
		slog.Error("cronjob: failed to reload after update", "id", id, "err", err) //nolint:gosec // id comes from URL path param
		http.Error(w, errInternal, http.StatusInternalServerError)
		return
	}

	if job.Enabled {
		scheduler.AddJob(r.Context(), job)
	} else {
		scheduler.RemoveJob(id)
	}

	jsonOK(w, job)
}

// handleDeleteCronjob removes a cronjob and its history.
func handleDeleteCronjob(store *cronjob.Store, scheduler *cronjob.Scheduler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		scheduler.RemoveJob(id)

		if err := store.Delete(id); err != nil {
			slog.Error("cronjob: failed to delete", "id", id, "err", err) //nolint:gosec // id comes from URL path param, structured slog field
			http.Error(w, errInternal, http.StatusInternalServerError)
			return
		}

		w.WriteHeader(http.StatusNoContent)
	}
}

// handleRunCronjob triggers an immediate execution.
func handleRunCronjob(scheduler *cronjob.Scheduler) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		run, err := scheduler.RunNow(r.Context(), id)
		if err != nil {
			slog.Error("cronjob: failed to trigger run", "id", id, "err", err) //nolint:gosec // id comes from URL path param, structured slog field
			http.Error(w, errNotFound, http.StatusNotFound)
			return
		}

		jsonOK(w, run)
	}
}

// handleListCronjobRuns returns execution history for a cronjob.
func handleListCronjobRuns(store *cronjob.Store) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		limit := 20
		if l := r.URL.Query().Get("limit"); l != "" {
			if n, err := strconv.Atoi(l); err == nil && n > 0 {
				limit = n
			}
		}
		if limit > 100 {
			limit = 100
		}

		runs, err := store.ListRuns(id, limit)
		if err != nil {
			slog.Error("cronjob: failed to list runs", "id", id, "err", err) //nolint:gosec // id comes from URL path param, structured slog field
			http.Error(w, errInternal, http.StatusInternalServerError)
			return
		}

		if runs == nil {
			runs = make([]*cronjob.Run, 0)
		}

		jsonOK(w, runs)
	}
}

package api

import (
	"encoding/json"
	"net/http"
	"strconv"

	"github.com/kear07/ghost-server/internal/session"
)

// UsageStore is the interface the usage handlers need for analytics queries.
type UsageStore interface {
	GetUsageSummary(daysBack int) (*session.UsageSummary, error)
	GetUsageByModel(daysBack int) ([]*session.UsageByModel, error)
	GetUsageDaily(daysBack int) ([]*session.UsageDaily, error)
	GetUsageByTool(daysBack int) ([]*session.UsageByTool, error)
}

// parseDays extracts the "days" query param (default 30, max 365).
func parseDays(r *http.Request) int {
	days := 30
	if d := r.URL.Query().Get("days"); d != "" {
		if n, err := strconv.Atoi(d); err == nil && n > 0 {
			days = n
		}
	}
	if days > 365 {
		days = 365
	}
	return days
}

// handleGetUsageSummary returns aggregated token/cost/message stats.
//
//	@Summary      Get usage summary
//	@Description  Returns aggregated token, cost, and message stats for the last N days.
//	@Tags         Usage
//	@Produce      json
//	@Param        days  query  int  false  "Number of days to look back"  default(30)
//	@Success      200  {object} session.UsageSummary
//	@Router       /usage/summary [get]
func handleGetUsageSummary(store UsageStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		days := parseDays(r)

		summary, err := store.GetUsageSummary(days)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(summary)
	}
}

// handleGetUsageByModel returns per-model aggregated stats.
//
//	@Summary      Get usage by model
//	@Description  Returns per-model aggregated token/request stats for the last N days.
//	@Tags         Usage
//	@Produce      json
//	@Param        days  query  int  false  "Number of days to look back"  default(30)
//	@Success      200  {array} session.UsageByModel
//	@Router       /usage/by-model [get]
func handleGetUsageByModel(store UsageStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		days := parseDays(r)

		models, err := store.GetUsageByModel(days)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(models)
	}
}

// handleGetUsageDaily returns per-day aggregated stats.
//
//	@Summary      Get daily usage
//	@Description  Returns per-day aggregated stats for the last N days.
//	@Tags         Usage
//	@Produce      json
//	@Param        days  query  int  false  "Number of days to look back"  default(30)
//	@Success      200  {array} session.UsageDaily
//	@Router       /usage/daily [get]
func handleGetUsageDaily(store UsageStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		days := parseDays(r)

		daily, err := store.GetUsageDaily(days)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(daily)
	}
}

// handleGetUsageByTool returns per-tool invocation stats.
//
//	@Summary      Get usage by tool
//	@Description  Returns per-tool invocation counts for the last N days.
//	@Tags         Usage
//	@Produce      json
//	@Param        days  query  int  false  "Number of days to look back"  default(30)
//	@Success      200  {array} session.UsageByTool
//	@Router       /usage/by-tool [get]
func handleGetUsageByTool(store UsageStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		days := parseDays(r)

		tools, err := store.GetUsageByTool(days)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(tools)
	}
}

// handleGetUsageAll returns all usage data in a single response for dashboard rendering.
//
//	@Summary      Get all usage data
//	@Description  Returns summary, by-model, daily, and by-tool data in one call.
//	@Tags         Usage
//	@Produce      json
//	@Param        days  query  int  false  "Number of days to look back"  default(30)
//	@Success      200  {object} map[string]any
//	@Router       /usage [get]
func handleGetUsageAll(store UsageStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		days := parseDays(r)

		summary, err := store.GetUsageSummary(days)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}

		byModel, err := store.GetUsageByModel(days)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}

		daily, err := store.GetUsageDaily(days)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}

		byTool, err := store.GetUsageByTool(days)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}

		result := map[string]any{
			"summary": summary,
			"byModel": byModel,
			"daily":   daily,
			"byTool":  byTool,
			"days":    days,
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(result)
	}
}

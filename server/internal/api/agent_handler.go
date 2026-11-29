package api

import (
	"context"
	_ "embed"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/kear07/ghost-server/internal/session"
)

//go:embed AGENT-CREATOR.md
var agentCreatorPrompt string

// ── response types ──────────────────────────────────────────────────────────

type agentResponse struct {
	ID              string   `json:"id"`
	Name            string   `json:"name"`
	Role            string   `json:"role,omitempty"`
	Emoji           string   `json:"emoji,omitempty"`
	Avatar          string   `json:"avatar,omitempty"`
	Tone            string   `json:"tone,omitempty"`
	Behavior        string   `json:"behavior,omitempty"`
	SkillSlugs      []string `json:"skillSlugs,omitempty"`
	MemoryPolicy    string   `json:"memoryPolicy,omitempty"`
	Metadata        string   `json:"metadata,omitempty"`
	Archived        bool     `json:"archived,omitempty"`
	CreatedAt       int64    `json:"createdAt"`
	UpdatedAt       int64    `json:"updatedAt"`
	LastInteraction int64    `json:"lastInteraction,omitempty"`
}

type agentSessionResponse struct {
	ID     string              `json:"id"`
	Title  string              `json:"title"`
	Agents []sessionAgentEntry `json:"agents"`
	Time   sessionTime         `json:"time"`
}

type sessionAgentEntry struct {
	AgentID  string `json:"agentId"`
	Role     string `json:"role"`
	JoinedAt int64  `json:"joinedAt"`
}

type migrateAgentsResponse struct {
	Created int `json:"created"`
	Updated int `json:"updated"`
}

func agentToResponse(a *session.Agent) agentResponse {
	slugs := a.SkillSlugs
	if slugs == nil {
		slugs = []string{}
	}
	var lastInteraction int64
	if !a.LastInteraction.IsZero() {
		lastInteraction = a.LastInteraction.UnixMilli()
	}
	return agentResponse{
		ID:              a.ID,
		Name:            a.Name,
		Role:            a.Role,
		Emoji:           a.Emoji,
		Avatar:          a.Avatar,
		Tone:            a.Tone,
		Behavior:        a.Behavior,
		SkillSlugs:      slugs,
		MemoryPolicy:    a.MemoryPolicy,
		Metadata:        a.Metadata,
		Archived:        a.Archived,
		CreatedAt:       a.CreatedAt.UnixMilli(),
		UpdatedAt:       a.UpdatedAt.UnixMilli(),
		LastInteraction: lastInteraction,
	}
}

// ── handlers ────────────────────────────────────────────────────────────────

// handleCreateAgent handles POST /agent
// @Summary      Create or upsert an agent
// @Description  Creates a new agent. If an agent with the same ID already exists, it is updated (upsert).
// @Tags         Agents
// @Accept       json
// @Produce      json
// @Success      200  {object}  agentResponse
// @Failure      400  {object}  object{error=string}
// @Failure      500  {object}  object{error=string}
// @Router       /agent [post]
func handleCreateAgent(store AgentStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			ID           string   `json:"id"`
			Name         string   `json:"name"`
			Role         string   `json:"role"`
			Emoji        string   `json:"emoji"`
			Avatar       string   `json:"avatar"`
			Tone         string   `json:"tone"`
			Behavior     string   `json:"behavior"`
			SkillSlugs   []string `json:"skillSlugs"`
			MemoryPolicy string   `json:"memoryPolicy"`
			Metadata     string   `json:"metadata"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			http.Error(w, `{"error":"invalid request body"}`, http.StatusBadRequest)
			return
		}
		if body.Name == "" {
			http.Error(w, `{"error":"name is required"}`, http.StatusBadRequest)
			return
		}

		id := body.ID
		if id == "" {
			id = uuid.New().String()
		}

		a := &session.Agent{
			ID:           id,
			Name:         body.Name,
			Role:         body.Role,
			Emoji:        body.Emoji,
			Avatar:       body.Avatar,
			Tone:         body.Tone,
			Behavior:     body.Behavior,
			SkillSlugs:   body.SkillSlugs,
			MemoryPolicy: body.MemoryPolicy,
			Metadata:     body.Metadata,
		}

		if err := store.CreateAgent(a); err != nil {
			http.Error(w, fmt.Sprintf(`{"error":"%s"}`, err.Error()), http.StatusInternalServerError)
			return
		}

		// Re-read to get the full record with timestamps.
		saved, err := store.GetAgent(id)
		if err != nil {
			http.Error(w, fmt.Sprintf(`{"error":"%s"}`, err.Error()), http.StatusInternalServerError)
			return
		}

		writeJSON(w, http.StatusOK, agentToResponse(saved))
	}
}

// handleListAgents handles GET /agent
// @Summary      List agents
// @Description  Returns all agents. Use ?archived=true to include archived agents.
// @Tags         Agents
// @Produce      json
// @Param        archived  query     string  false  "Include archived agents"
// @Success      200       {array}   agentResponse
// @Failure      500       {object}  object{error=string}
// @Router       /agent [get]
func handleListAgents(store AgentStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		includeArchived := r.URL.Query().Get("archived") == "true"

		agents, err := store.ListAgents(includeArchived)
		if err != nil {
			http.Error(w, fmt.Sprintf(`{"error":"%s"}`, err.Error()), http.StatusInternalServerError)
			return
		}

		items := make([]agentResponse, 0, len(agents))
		for _, a := range agents {
			items = append(items, agentToResponse(a))
		}

		writeJSON(w, http.StatusOK, items)
	}
}

// handleGetAgent handles GET /agent/{id}
// @Summary      Get an agent by ID
// @Description  Returns a single agent. Archived agents are also returned.
// @Tags         Agents
// @Produce      json
// @Param        id   path      string  true  "Agent ID"
// @Success      200  {object}  agentResponse
// @Failure      400  {object}  object{error=string}
// @Failure      404  {object}  object{error=string}
// @Router       /agent/{id} [get]
func handleGetAgent(store AgentStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if id == "" {
			http.Error(w, `{"error":"missing agent id"}`, http.StatusBadRequest)
			return
		}

		a, err := store.GetAgent(id)
		if err != nil {
			http.Error(w, `{"error":"agent not found"}`, http.StatusNotFound)
			return
		}

		writeJSON(w, http.StatusOK, agentToResponse(a))
	}
}

// handleUpdateAgent handles PATCH /agent/{id}
// @Summary      Partially update an agent
// @Description  Updates one or more fields of an agent. Only provided fields are changed.
// @Tags         Agents
// @Accept       json
// @Produce      json
// @Param        id    path      string  true  "Agent ID"
// @Param        body  body      object  true  "Fields to update"
// @Success      200   {object}  agentResponse
// @Failure      400   {object}  object{error=string}
// @Failure      404   {object}  object{error=string}
// @Failure      500   {object}  object{error=string}
// @Router       /agent/{id} [patch]
func handleUpdateAgent(store AgentStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if id == "" {
			http.Error(w, `{"error":"missing agent id"}`, http.StatusBadRequest)
			return
		}

		var updates map[string]interface{}
		if err := json.NewDecoder(r.Body).Decode(&updates); err != nil {
			http.Error(w, `{"error":"invalid request body"}`, http.StatusBadRequest)
			return
		}

		if err := store.UpdateAgent(id, updates); err != nil {
			if isNotFound(err) {
				http.Error(w, `{"error":"agent not found"}`, http.StatusNotFound)
			} else {
				http.Error(w, fmt.Sprintf(`{"error":"%s"}`, err.Error()), http.StatusInternalServerError)
			}
			return
		}

		a, err := store.GetAgent(id)
		if err != nil {
			http.Error(w, fmt.Sprintf(`{"error":"%s"}`, err.Error()), http.StatusInternalServerError)
			return
		}

		writeJSON(w, http.StatusOK, agentToResponse(a))
	}
}

// handleDeleteAgent handles DELETE /agent/{id}
// @Summary      Delete an agent (permanent)
// @Description  Permanently deletes an agent and removes its session links.
// @Tags         Agents
// @Param        id   path      string  true  "Agent ID"
// @Success      200  {object}  object{status=string}
// @Failure      400  {object}  object{error=string}
// @Failure      404  {object}  object{error=string}
// @Router       /agent/{id} [delete]
func handleDeleteAgent(store AgentStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		if id == "" {
			http.Error(w, `{"error":"missing agent id"}`, http.StatusBadRequest)
			return
		}

		if err := store.DeleteAgent(id); err != nil {
			if isNotFound(err) {
				http.Error(w, `{"error":"agent not found"}`, http.StatusNotFound)
			} else {
				http.Error(w, fmt.Sprintf(`{"error":"%s"}`, err.Error()), http.StatusInternalServerError)
			}
			return
		}

		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	}
}

// handleCreateAgentSession handles POST /agent/{id}/session
// @Summary      Create a session for an agent
// @Description  Creates a new session and links it to the agent via session_agents pivot table.
// @Tags         Agents
// @Accept       json
// @Produce      json
// @Param        id    path      string  true   "Agent ID"
// @Param        body  body      object  false  "Optional: {title}"
// @Success      200   {object}  agentSessionResponse
// @Failure      400   {object}  object{error=string}
// @Failure      404   {object}  object{error=string}
// @Failure      500   {object}  object{error=string}
// @Router       /agent/{id}/session [post]
func handleCreateAgentSession(store AgentStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		agentID := r.PathValue("id")
		if agentID == "" {
			http.Error(w, `{"error":"missing agent id"}`, http.StatusBadRequest)
			return
		}

		// Verify agent exists.
		agent, err := store.GetAgent(agentID)
		if err != nil {
			http.Error(w, `{"error":"agent not found"}`, http.StatusNotFound)
			return
		}

		var body struct {
			Title string `json:"title"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil && err.Error() != "EOF" {
			http.Error(w, `{"error":"invalid request body"}`, http.StatusBadRequest)
			return
		}

		if body.Title == "" {
			body.Title = agent.Name
		}

		// Build agentConfig JSON for backward compatibility (Path 2 fallback).
		agentConfig := buildLegacyAgentConfig(agent)

		now := time.Now().UTC()
		sess := &session.Session{
			ID:          uuid.New().String(),
			Title:       body.Title,
			AgentConfig: agentConfig,
			CreatedAt:   now,
			UpdatedAt:   now,
		}

		if err := store.CreateAgentSession(sess, agentID, "primary"); err != nil {
			http.Error(w, fmt.Sprintf(`{"error":"%s"}`, err.Error()), http.StatusInternalServerError)
			return
		}

		writeJSON(w, http.StatusOK, agentSessionResponse{
			ID:    sess.ID,
			Title: sess.Title,
			Agents: []sessionAgentEntry{
				{AgentID: agentID, Role: "primary", JoinedAt: now.UnixMilli()},
			},
			Time: sessionTime{
				Created: now.UnixMilli(),
				Updated: now.UnixMilli(),
			},
		})
	}
}

// handleMigrateAgents handles POST /agent/migrate
// @Summary      Bulk upsert agents (migration from localStorage)
// @Description  Accepts an array of agents and upserts them all. Idempotent — safe to re-run.
// @Tags         Agents
// @Accept       json
// @Produce      json
// @Success      200  {object}  migrateAgentsResponse
// @Failure      400  {object}  object{error=string}
// @Failure      500  {object}  object{error=string}
// @Router       /agent/migrate [post]
func handleMigrateAgents(store AgentStore) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var agents []struct {
			ID           string   `json:"id"`
			Name         string   `json:"name"`
			Role         string   `json:"role"`
			Emoji        string   `json:"emoji"`
			Avatar       string   `json:"avatar"`
			Tone         string   `json:"tone"`
			Behavior     string   `json:"behavior"`
			SkillSlugs   []string `json:"skillSlugs"`
			MemoryPolicy string   `json:"memoryPolicy"`
			Metadata     string   `json:"metadata"`
		}

		if err := json.NewDecoder(r.Body).Decode(&agents); err != nil {
			http.Error(w, `{"error":"invalid request body — expected JSON array of agents"}`, http.StatusBadRequest)
			return
		}

		if len(agents) == 0 {
			writeJSON(w, http.StatusOK, migrateAgentsResponse{Created: 0, Updated: 0})
			return
		}

		toUpsert := make([]*session.Agent, 0, len(agents))
		for _, a := range agents {
			if a.Name == "" {
				continue // skip invalid entries
			}
			id := a.ID
			if id == "" {
				id = uuid.New().String()
			}
			toUpsert = append(toUpsert, &session.Agent{
				ID:           id,
				Name:         a.Name,
				Role:         a.Role,
				Emoji:        a.Emoji,
				Avatar:       a.Avatar,
				Tone:         a.Tone,
				Behavior:     a.Behavior,
				SkillSlugs:   a.SkillSlugs,
				MemoryPolicy: a.MemoryPolicy,
				Metadata:     a.Metadata,
			})
		}

		created, updated, err := store.BulkUpsertAgents(toUpsert)
		if err != nil {
			http.Error(w, fmt.Sprintf(`{"error":"%s"}`, err.Error()), http.StatusInternalServerError)
			return
		}

		writeJSON(w, http.StatusOK, migrateAgentsResponse{Created: created, Updated: updated})
	}
}

// ── generate handler ───────────────────────────────────────────────────────

// generateAgentResponse is the response from the AI agent generator.
type generateAgentResponse struct {
	Name     string         `json:"name"`
	Role     string         `json:"role"`
	Emoji    string         `json:"emoji"`
	Avatar   string         `json:"avatar"`
	Summary  string         `json:"summary"`
	Behavior string         `json:"behavior"`
	Tone     string         `json:"tone"`
	Sliders  map[string]int `json:"sliders,omitempty"`
}

// handleGenerateAgent handles POST /agent/generate
// @Summary      Generate agent configuration from a description
// @Description  Uses the LLM to convert a free-form description into a structured agent config.
// @Tags         Agents
// @Accept       json
// @Produce      json
// @Param        body  body      object{description=string,providerID=string,modelID=string}  true  "Free-form description + optional model override"
// @Success      200   {object}  generateAgentResponse
// @Failure      400   {object}  object{error=string}
// @Failure      500   {object}  object{error=string}
// @Router       /agent/generate [post]
func handleGenerateAgent(engine EngineInterface) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Description string `json:"description"`
			ProviderID  string `json:"providerID,omitempty"`
			ModelID     string `json:"modelID,omitempty"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			http.Error(w, `{"error":"invalid request body"}`, http.StatusBadRequest)
			return
		}
		if body.Description == "" {
			http.Error(w, `{"error":"description is required"}`, http.StatusBadRequest)
			return
		}

		ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
		defer cancel()

		raw, err := engine.GenerateText(ctx, agentCreatorPrompt, body.Description, body.ProviderID, body.ModelID)
		if err != nil {
			http.Error(w, fmt.Sprintf(`{"error":"LLM generation failed: %s"}`, err.Error()), http.StatusInternalServerError)
			return
		}

		// The LLM should return pure JSON, but might wrap it in markdown fences.
		cleaned := cleanJSONResponse(raw)

		var result generateAgentResponse
		if err := json.Unmarshal([]byte(cleaned), &result); err != nil {
			// Return the raw text so the frontend can attempt its own parsing.
			writeJSON(w, http.StatusOK, map[string]string{
				"raw":   raw,
				"error": "failed to parse LLM response as JSON",
			})
			return
		}

		writeJSON(w, http.StatusOK, result)
	}
}

// cleanJSONResponse strips markdown code fences and leading/trailing whitespace
// from an LLM response that should contain JSON.
func cleanJSONResponse(s string) string {
	s = strings.TrimSpace(s)

	// Remove ```json ... ``` or ``` ... ```
	if strings.HasPrefix(s, "```") {
		// Find the end of the first line (after ```json or ```)
		if idx := strings.Index(s, "\n"); idx != -1 {
			s = s[idx+1:]
		}
		// Remove trailing ```
		if idx := strings.LastIndex(s, "```"); idx != -1 {
			s = s[:idx]
		}
	}

	return strings.TrimSpace(s)
}

// ── helpers ─────────────────────────────────────────────────────────────────

// isNotFound checks if an error message indicates a "not found" condition.
func isNotFound(err error) bool {
	return err != nil && strings.Contains(err.Error(), "not found")
}

// buildLegacyAgentConfig creates the JSON blob that was previously stored in
// session.AgentConfig for backward compatibility with Path 2 fallback.
func buildLegacyAgentConfig(a *session.Agent) string {
	cfg := map[string]interface{}{
		"id":       a.ID,
		"name":     a.Name,
		"role":     a.Role,
		"emoji":    a.Emoji,
		"tone":     a.Tone,
		"behavior": a.Behavior,
	}
	if len(a.SkillSlugs) > 0 {
		cfg["skillSlugs"] = a.SkillSlugs
	}
	b, _ := json.Marshal(cfg)
	return string(b)
}

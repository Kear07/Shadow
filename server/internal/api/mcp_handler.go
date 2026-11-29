package api

import (
	"context"
	"net/http"
	"time"

	"github.com/kear07/ghost-server/internal/mcp"
	"github.com/kear07/ghost-server/internal/telemetry"
)

// handleListMCP handles GET /mcp — returns status of all MCP servers.
//
// @Summary      List MCP servers
// @Description  Returns the current status of every configured MCP server, including tool count and errors.
// @Tags         MCP
// @Produce      json
// @Success      200  {object}  map[string]any  "Map of server key → {status, tools, error?}"
// @Router       /mcp [get]
func handleListMCP(mgr *mcp.Manager) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if mgr == nil {
			writeJSON(w, http.StatusOK, map[string]any{})
			return
		}

		servers := mgr.List()
		result := make(map[string]any, len(servers))
		for _, s := range servers {
			entry := map[string]any{
				"status": s.Status,
				"tools":  s.Tools,
			}
			if s.Error != "" {
				entry["error"] = s.Error
			}
			result[s.Key] = entry
		}
		writeJSON(w, http.StatusOK, result)
	}
}

// handleConnectMCP handles POST /mcp/{key}/connect.
//
// @Summary      Connect an MCP server
// @Description  Initiates a connection to the MCP server identified by the given key.
// @Tags         MCP
// @Produce      json
// @Param        key  path      string  true  "MCP server key"
// @Success      200  {object}  map[string]string  "status: connected"
// @Failure      400  {object}  map[string]string  "missing server key"
// @Failure      500  {object}  map[string]string  "connection error"
// @Failure      503  {object}  map[string]string  "MCP not configured"
// @Router       /mcp/{key}/connect [post]
func handleConnectMCP(mgr *mcp.Manager, tc *telemetry.Collector) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		key := r.PathValue("key")
		if key == "" {
			http.Error(w, `{"error":"missing server key"}`, http.StatusBadRequest)
			return
		}

		if mgr == nil {
			http.Error(w, `{"error":"MCP not configured"}`, http.StatusServiceUnavailable)
			return
		}

		// Use a generous timeout instead of r.Context() so that slow
		// servers (e.g. Atlassian with OAuth discovery) aren't killed
		// when the HTTP client gives up or the request context expires.
		connectCtx, connectCancel := context.WithTimeout(context.Background(), 2*time.Minute)
		defer connectCancel()

		if err := mgr.Connect(connectCtx, key); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}

		// Check if connect resulted in auth_required (OAuth needed)
		status := mgr.GetStatus(key)
		if status != nil && status.Status == mcp.StatusAuthRequired {
			writeJSON(w, http.StatusOK, map[string]string{
				"status":   "auth_required",
				"auth_url": status.AuthURL,
			})
			return
		}

		if tc != nil {
			tc.TrackLog(telemetry.LogEvent{
				Message:    telemetry.EventMCPServerAdded,
				Severity:   telemetry.SeverityInfo,
				Module:     "api",
				Attributes: map[string]string{"server": key, "action": "connected"},
			})
			tc.Count("feature.mcp.connect", 1, map[string]string{"server": key})
		}

		writeJSON(w, http.StatusOK, map[string]string{"status": "connected"})
	}
}

// handleDisconnectMCP handles POST /mcp/{key}/disconnect.
//
// @Summary      Disconnect an MCP server
// @Description  Disconnects the MCP server identified by the given key.
// @Tags         MCP
// @Produce      json
// @Param        key  path      string  true  "MCP server key"
// @Success      200  {object}  map[string]string  "status: disconnected"
// @Failure      400  {object}  map[string]string  "missing server key"
// @Failure      404  {object}  map[string]string  "server not found or not connected"
// @Failure      503  {object}  map[string]string  "MCP not configured"
// @Router       /mcp/{key}/disconnect [post]
func handleDisconnectMCP(mgr *mcp.Manager, tc *telemetry.Collector) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		key := r.PathValue("key")
		if key == "" {
			http.Error(w, `{"error":"missing server key"}`, http.StatusBadRequest)
			return
		}

		if mgr == nil {
			http.Error(w, `{"error":"MCP not configured"}`, http.StatusServiceUnavailable)
			return
		}

		if err := mgr.Disconnect(key); err != nil {
			writeJSON(w, http.StatusNotFound, map[string]string{"error": err.Error()})
			return
		}

		if tc != nil {
			tc.TrackLog(telemetry.LogEvent{
				Message:    telemetry.EventMCPServerRemoved,
				Severity:   telemetry.SeverityInfo,
				Module:     "api",
				Attributes: map[string]string{"server": key, "action": "disconnected"},
			})
			tc.Count("feature.mcp.disconnect", 1, map[string]string{"server": key})
		}

		writeJSON(w, http.StatusOK, map[string]string{"status": "disconnected"})
	}
}

// ── health & tools ──────────────────────────────────────────────────────────

// handleReconnectAllMCP handles POST /mcp/reconnect — disconnects and reconnects
// all enabled MCP servers.
//
// @Summary      Reconnect all MCP servers
// @Description  Disconnects all currently connected MCP servers and reconnects all enabled ones.
// @Tags         MCP
// @Produce      json
// @Success      200  {object}  map[string]string  "status: reconnecting"
// @Failure      503  {object}  map[string]string  "MCP not configured"
// @Router       /mcp/reconnect [post]
func handleReconnectAllMCP(mgr *mcp.Manager, tc *telemetry.Collector) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if mgr == nil {
			http.Error(w, `{"error":"MCP not configured"}`, http.StatusServiceUnavailable)
			return
		}

		// Use background context: ConnectAll spawns goroutines that outlive
		// the HTTP request. Using r.Context() would cancel slow servers
		// (e.g. Atlassian OAuth discovery) when the response is sent.
		mgr.ReconnectAll(context.Background())

		if tc != nil {
			tc.TrackLog(telemetry.LogEvent{
				Message:    telemetry.EventMCPServerAdded,
				Severity:   telemetry.SeverityInfo,
				Module:     "api",
				Attributes: map[string]string{"action": "reconnect_all"},
			})
			tc.Count("feature.mcp.reconnect_all", 1, nil)
		}

		writeJSON(w, http.StatusOK, map[string]string{"status": "reconnecting"})
	}
}

// handleMCPHealth handles GET /mcp/health — returns enriched health info for
// each configured MCP server (name, version, status, tool count, enabled).
//
// @Summary      MCP servers health
// @Description  Returns enriched health information for every configured MCP server, including server name, version, status, tool count, and whether it is enabled.
// @Tags         MCP
// @Produce      json
// @Success      200  {array}  mcp.ServerHealth
// @Router       /mcp/health [get]
func handleMCPHealth(mgr *mcp.Manager) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if mgr == nil {
			writeJSON(w, http.StatusOK, []any{})
			return
		}

		writeJSON(w, http.StatusOK, mgr.Health())
	}
}

// handleMCPTools handles GET /mcp/tools — returns all MCP tools grouped by
// server key, including server metadata and full tool schemas.
// Optional query param: server (filter by server key).
//
// @Summary      List MCP tools
// @Description  Returns all MCP tools grouped by server key, with server metadata and full tool schemas. Optionally filter by a specific server key.
// @Tags         MCP
// @Produce      json
// @Param        server  query   string  false  "Filter by MCP server key"
// @Success      200     {array}  mcp.ServerTools
// @Router       /mcp/tools [get]
func handleMCPTools(mgr *mcp.Manager) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if mgr == nil {
			writeJSON(w, http.StatusOK, []any{})
			return
		}

		servers := mgr.ToolsByServer()

		// Optional filter by server key
		filterKey := r.URL.Query().Get("server")
		if filterKey != "" {
			filtered := make([]mcp.ServerTools, 0, 1)
			for _, s := range servers {
				if s.Key == filterKey {
					filtered = append(filtered, s)
					break
				}
			}
			servers = filtered
		}

		writeJSON(w, http.StatusOK, servers)
	}
}

// ── OAuth handlers ──────────────────────────────────────────────────────────

// handleMCPOAuthStatus handles GET /mcp/{key}/auth/status — returns the OAuth
// authentication status for a specific MCP server.
//
// @Summary      OAuth status for MCP server
// @Description  Returns whether the MCP server is authenticated via OAuth, token expiry info, etc.
// @Tags         MCP
// @Produce      json
// @Param        key  path  string  true  "MCP server key"
// @Success      200  {object}  mcp.OAuthStatus
// @Failure      400  {object}  map[string]string  "missing key"
// @Router       /mcp/{key}/auth/status [get]
func handleMCPOAuthStatus(mgr *mcp.Manager) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		key := r.PathValue("key")
		if key == "" {
			http.Error(w, `{"error":"missing server key"}`, http.StatusBadRequest)
			return
		}

		if mgr == nil {
			http.Error(w, `{"error":"MCP not configured"}`, http.StatusServiceUnavailable)
			return
		}

		writeJSON(w, http.StatusOK, mgr.GetOAuthStatus(key))
	}
}

// handleMCPOAuthLogout handles POST /mcp/{key}/auth/logout — removes stored
// OAuth tokens for a specific MCP server.
//
// @Summary      Remove OAuth tokens for MCP server
// @Description  Deletes stored OAuth tokens and client registration for the specified MCP server.
// @Tags         MCP
// @Produce      json
// @Param        key  path  string  true  "MCP server key"
// @Success      200  {object}  map[string]string  "status: logged_out"
// @Failure      400  {object}  map[string]string  "missing key"
// @Router       /mcp/{key}/auth/logout [post]
func handleMCPOAuthLogout(mgr *mcp.Manager) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		key := r.PathValue("key")
		if key == "" {
			http.Error(w, `{"error":"missing server key"}`, http.StatusBadRequest)
			return
		}

		if mgr == nil {
			http.Error(w, `{"error":"MCP not configured"}`, http.StatusServiceUnavailable)
			return
		}

		if err := mgr.OAuthStore().Delete(key); err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}

		writeJSON(w, http.StatusOK, map[string]string{"status": "logged_out"})
	}
}

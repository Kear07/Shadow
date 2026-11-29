package api

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"os/exec"
	"strings"
	"time"

	"github.com/kear07/ghost-server/internal/auth"
	"github.com/kear07/ghost-server/internal/ollamactl"
)

const errTabIDRequired = "tabId is required"


// providerResponse matches the opencode /config/providers response shape.
type providerResponse struct {
	Providers []providerEntry `json:"providers"`
}

type providerEntry struct {
	ID     string                   `json:"id"`
	Models map[string]providerModel `json:"models"`
}

type providerModel struct {
	Name     string         `json:"name"`
	Status   string         `json:"status"`
	Variants map[string]any `json:"variants"`
	Limit    *modelLimit    `json:"limit,omitempty"`
}

type modelLimit struct {
	Context int `json:"context"`
	Output  int `json:"output"`
	Prompt  int `json:"prompt,omitempty"`
}

// handleListProviders handles GET /config/providers
//
// @Summary      List available providers and their models
// @Description  Returns all registered providers with their models, status, variants and limits.
// @Tags         Config
// @Produce      json
// @Success      200  {object}  providerResponse
// @Router       /config/providers [get]
func handleListProviders(registry ProviderRegistry) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		allModels := registry.AllModels()

		var providers []providerEntry
		for providerID, models := range allModels {
			entry := providerEntry{
				ID:     providerID,
				Models: make(map[string]providerModel, len(models)),
			}
			for _, m := range models {
				pm := providerModel{
					Name:     m.Name,
					Status:   m.Status,
					Variants: m.Variants,
				}
				if pm.Variants == nil {
					pm.Variants = make(map[string]any)
				}
				if m.Limit != nil {
					pm.Limit = &modelLimit{
						Context: m.Limit.Context,
						Output:  m.Limit.Output,
						Prompt:  m.Limit.Prompt,
					}
				}
				entry.Models[m.ID] = pm
			}
			providers = append(providers, entry)
		}

		writeJSON(w, http.StatusOK, providerResponse{Providers: providers})
	}
}

// providerStatus is a single entry in the GET /provider response.
type providerStatus struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Status string `json:"status"`
}

// handleListProviderStatus handles GET /provider
//
// @Summary      List provider connection statuses
// @Description  Returns the connection status (connected/disconnected) for each registered provider.
// @Tags         Providers
// @Produce      json
// @Success      200  {array}  providerStatus
// @Router       /provider [get]
func handleListProviderStatus(registry ProviderRegistry, authMgr *auth.Manager) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		allModels := registry.AllModels()

		anthropicKey := false
		if key, _, err := authMgr.LoadAnthropicKey(); err == nil && key != "" {
			anthropicKey = true
		}
		openaiKey := false
		if key, err := authMgr.LoadOpenAIKey(); err == nil && key != "" {
			openaiKey = true
		}
		googleKey := false
		if key, err := authMgr.LoadGoogleKey(); err == nil && key != "" {
			googleKey = true
		}

		providerNames := map[string]string{
			providerAnthropic: "Anthropic",
			"openai":          "OpenAI",
			"google":          "Google Gemini",
			"ollama":          "Ollama (Local)",
			"github-copilot":  "GitHub Copilot",
		}

		var statuses []providerStatus
		for id := range allModels {
			status := "disconnected"
			switch id {
			case providerAnthropic:
				if anthropicKey {
					status = statusConnected
				}
			case "openai":
				if openaiKey {
					status = statusConnected
				}
			case "google":
				if googleKey {
					status = statusConnected
				}
			case "ollama":
				status = statusConnected
			}
			name := providerNames[id]
			if name == "" {
				name = id
			}
			statuses = append(statuses, providerStatus{
				ID:     id,
				Name:   name,
				Status: status,
			})
		}

		writeJSON(w, http.StatusOK, statuses)
	}
}

// handleGetProviderAuth handles GET /provider/auth
// Returns the current auth status for each provider.
//
// @Summary      Get authentication status for all providers
// @Description  Returns a map of provider IDs to their authentication type and status.
// @Tags         Providers
// @Produce      json
// @Success      200  {object}  map[string]any
// @Router       /provider/auth [get]
func handleGetProviderAuth(authMgr *auth.Manager, registry ProviderRegistry) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		result := make(map[string]any)

		// Anthropic
		if key, _, err := authMgr.LoadAnthropicKey(); err == nil && key != "" {
			result[providerAnthropic] = map[string]any{"type": "api-key", "authenticated": true}
		} else {
			result[providerAnthropic] = map[string]any{"type": "api-key", "authenticated": false}
		}

		// OpenAI
		if key, err := authMgr.LoadOpenAIKey(); err == nil && key != "" {
			result["openai"] = map[string]any{"type": "api-key", "authenticated": true}
		} else {
			result["openai"] = map[string]any{"type": "api-key", "authenticated": false}
		}

		// Google
		if key, err := authMgr.LoadGoogleKey(); err == nil && key != "" {
			result["google"] = map[string]any{"type": "api-key", "authenticated": true}
		} else {
			result["google"] = map[string]any{"type": "api-key", "authenticated": false}
		}

		// Ollama — check if installed and running
		ollamaInstalled := false
		if _, err := exec.LookPath("ollama"); err == nil {
			ollamaInstalled = true
		}
		ollamaRunning := false
		ollamaAuth := false
		ollamaClient := &http.Client{Timeout: 2 * time.Second}
		if resp, err := ollamaClient.Get("http://localhost:11434/api/tags"); err == nil {
			defer resp.Body.Close()
			ollamaRunning = true
			if resp.StatusCode == http.StatusOK {
				var tags struct {
					Models []struct{ Name string `json:"name"` } `json:"models"`
				}
				if json.NewDecoder(resp.Body).Decode(&tags) == nil && len(tags.Models) > 0 {
					ollamaAuth = true
				}
			}
		}
		result["ollama"] = map[string]any{"type": "local", "authenticated": ollamaAuth, "installed": ollamaInstalled, "running": ollamaRunning}

		// GitHub Copilot — token from GITHUB_TOKEN env, auth.json, or baked-in default.
		// If the provider registered successfully (has models), the token is valid.
		copilotAuth := false
		if os.Getenv("GITHUB_TOKEN") != "" {
			copilotAuth = true
		} else if authMgr != nil {
			// Check auth.json for github-copilot entry
			if raw, err := authMgr.RawEntry("github-copilot"); err == nil && raw != "" {
				copilotAuth = true
			}
		}
		if !copilotAuth && registry != nil {
			// Check if the copilot provider registered with the baked-in token
			if models, ok := registry.AllModels()["github-copilot"]; ok && len(models) > 0 {
				copilotAuth = true
			}
		}
		result["github-copilot"] = map[string]any{"type": "oauth", "authenticated": copilotAuth}

		writeJSON(w, http.StatusOK, result)
	}
}

// handleStartOAuth handles POST /provider/{id}/oauth/authorize
// Initiates the GitHub Device Flow and returns the verification URI + user code.
//
// @Summary      Start OAuth device flow
// @Description  Initiates the GitHub Device Flow for the given provider and returns the verification URI, user code and device code.
// @Tags         Providers
// @Accept       json
// @Produce      json
// @Param        id   path      string  true  "Provider ID"  example(github-copilot)
// @Success      200  {object}  oauthAuthorizeResponse
// @Failure      400  {object}  map[string]string
// @Failure      500  {object}  map[string]string
// @Router       /provider/{id}/oauth/authorize [post]
func handleSetAuth(authMgr *auth.Manager, _ TokenUpdater, onAnthropicKey AnthropicKeyUpdater, onOpenAI OpenAIKeyUpdater, onGoogle GoogleKeyUpdater) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		providerID := r.PathValue("id")

		var body struct {
			Token   string `json:"token"`
			BaseURL string `json:"base_url,omitempty"`
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid request body"})
			return
		}

		if body.Token == "" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "token is required"})
			return
		}

		if err := saveAuthForProvider(providerID, body.Token, body.BaseURL, authMgr, onAnthropicKey, onOpenAI, onGoogle); err != nil {
			if isUnsupportedProviderErr(err) {
				writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			} else {
				respondError(w, http.StatusInternalServerError, err.Error())
			}
			return
		}

		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	}
}

// saveAuthForProvider persists an API key for the given provider.
func saveAuthForProvider(providerID, token, baseURL string, authMgr *auth.Manager, onAnthropic AnthropicKeyUpdater, onOpenAI OpenAIKeyUpdater, onGoogle GoogleKeyUpdater) error {
	switch providerID {
	case providerAnthropic:
		if err := authMgr.SaveAnthropicKey(token, baseURL); err != nil {
			return err
		}
		if onAnthropic != nil {
			onAnthropic(token, baseURL)
		}
	case "openai":
		if err := authMgr.SaveOpenAIKey(token); err != nil {
			return err
		}
		if onOpenAI != nil {
			onOpenAI(token)
		}
	case "google":
		if err := authMgr.SaveGoogleKey(token); err != nil {
			return err
		}
		if onGoogle != nil {
			onGoogle(token)
		}
	default:
		return fmt.Errorf("unsupported provider: %s", providerID)
	}
	return nil
}

// handleDeleteAuth handles DELETE /auth/{id}
func handleDeleteAuth(authMgr *auth.Manager, _ TokenUpdater, onAnthropicKey AnthropicKeyUpdater, onOpenAI OpenAIKeyUpdater, onGoogle GoogleKeyUpdater) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		providerID := r.PathValue("id")

		if err := deleteAuthForProvider(providerID, authMgr, onAnthropicKey, onOpenAI, onGoogle); err != nil {
			if isUnsupportedProviderErr(err) {
				writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			} else {
				respondError(w, http.StatusInternalServerError, err.Error())
			}
			return
		}

		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	}
}

// deleteAuthForProvider removes stored auth credentials.
func deleteAuthForProvider(providerID string, authMgr *auth.Manager, onAnthropic AnthropicKeyUpdater, onOpenAI OpenAIKeyUpdater, onGoogle GoogleKeyUpdater) error {
	switch providerID {
	case providerAnthropic:
		if err := authMgr.DeleteAnthropicKey(); err != nil {
			return err
		}
		if onAnthropic != nil {
			onAnthropic("", "")
		}
	case "openai":
		if err := authMgr.SaveOpenAIKey(""); err != nil {
			return err
		}
		if onOpenAI != nil {
			onOpenAI("")
		}
	case "google":
		if err := authMgr.SaveGoogleKey(""); err != nil {
			return err
		}
		if onGoogle != nil {
			onGoogle("")
		}
	default:
		return fmt.Errorf("unsupported provider: %s", providerID)
	}
	return nil
}

// handleStartOllama starts `ollama serve` via the shared controller.
func handleStartOllama(ctl *ollamactl.Controller) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		status, err := ctl.Start()
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{"status": status})
	}
}

// handleStopOllama stops the Ollama process.
func handleStopOllama(ctl *ollamactl.Controller) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var err error
		if ctl.WeStarted() {
			err = ctl.Stop()
		} else {
			err = ctl.StopExternal()
		}
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{"status": "stopped"})
	}
}
// Starts a standalone Keycloak PKCE login flow (independent of Google SSO).
// Returns the authorize URL for the browser to open.
// Auth chain disabled in Shadow.

// isUnsupportedProviderErr returns true if the error is an "unsupported provider" error.
func isUnsupportedProviderErr(err error) bool {
	return err != nil && strings.HasPrefix(err.Error(), "unsupported provider:")
}

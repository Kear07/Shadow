package api

import (
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"sync"

	"github.com/kear07/ghost-server/internal/config"
	"github.com/kear07/ghost-server/internal/telemetry"
)

// maxConfigBodyBytes limita o corpo aceito em PUT e PATCH /config.
// Um config JSON legítimo tem poucos KB; 1 MiB dá folga e impede que um corpo
// sem fim consuma a memória do processo.
const maxConfigBodyBytes = 1 << 20

// ConfigManager holds the live config and applies runtime updates when it changes.
type ConfigManager struct {
	mu        sync.RWMutex
	cfg       *config.Config
	dir       string
	callbacks []func(*config.Config)
}

// NewConfigManager creates a ConfigManager that persists to dir/opencode.json.
func NewConfigManager(dir string, cfg *config.Config) *ConfigManager {
	return &ConfigManager{
		cfg: cfg,
		dir: dir,
	}
}

// OnChange registers a callback that fires after every config update.
// Callbacks receive the new config. They run synchronously in order.
func (cm *ConfigManager) OnChange(fn func(*config.Config)) {
	cm.mu.Lock()
	defer cm.mu.Unlock()
	cm.callbacks = append(cm.callbacks, fn)
}

// Get returns a snapshot of the current config.
func (cm *ConfigManager) Get() *config.Config {
	cm.mu.RLock()
	defer cm.mu.RUnlock()
	return cm.cfg
}

// Replace overwrites the config entirely, saves to disk, and fires callbacks.
func (cm *ConfigManager) Replace(cfg *config.Config) error {
	cm.mu.Lock()
	defer cm.mu.Unlock()

	if err := config.Save(cm.dir, cfg); err != nil {
		return err
	}
	cm.cfg = cfg
	cm.fireCallbacksLocked(cfg)
	return nil
}

// Merge applies a partial JSON merge patch to the current config, saves, and fires callbacks.
func (cm *ConfigManager) Merge(patch json.RawMessage) (*config.Config, error) {
	cm.mu.Lock()
	defer cm.mu.Unlock()

	// Marshal current config to JSON
	current, err := json.Marshal(cm.cfg)
	if err != nil {
		return nil, err
	}

	// Apply JSON merge patch: unmarshal current into a map, unmarshal patch
	// on top, then re-marshal and unmarshal into Config struct.
	var base map[string]any
	if err := json.Unmarshal(current, &base); err != nil {
		return nil, err
	}
	var overlay map[string]any
	if err := json.Unmarshal(patch, &overlay); err != nil {
		return nil, err
	}
	mergeMap(base, overlay)

	merged, err := json.Marshal(base)
	if err != nil {
		return nil, err
	}

	var cfg config.Config
	if err := json.Unmarshal(merged, &cfg); err != nil {
		return nil, err
	}

	if err := config.Save(cm.dir, &cfg); err != nil {
		return nil, err
	}
	cm.cfg = &cfg
	cm.fireCallbacksLocked(&cfg)
	return &cfg, nil
}

// fireCallbacksLocked runs all registered callbacks. Must be called with mu held.
func (cm *ConfigManager) fireCallbacksLocked(cfg *config.Config) {
	for _, fn := range cm.callbacks {
		func() {
			defer func() {
				if r := recover(); r != nil {
					slog.Error("config callback panic", "err", r)
				}
			}()
			fn(cfg)
		}()
	}
}

// mergeMap recursively merges src into dst (JSON merge patch semantics).
func mergeMap(dst, src map[string]any) {
	for k, v := range src {
		if v == nil {
			delete(dst, k)
			continue
		}
		if srcMap, ok := v.(map[string]any); ok {
			if dstMap, ok := dst[k].(map[string]any); ok {
				mergeMap(dstMap, srcMap)
				continue
			}
		}
		dst[k] = v
	}
}

// ── HTTP handlers ───────────────────────────────────────────────────────────

// handleGetConfig handles GET /config — returns the current configuration.
//
// @Summary      Get current configuration
// @Description  Returns the full current server configuration.
// @Tags         Config
// @Produce      json
// @Success      200  {object}  config.Config
// @Router       /config [get]
func handleGetConfig(cm *ConfigManager) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, cm.Get())
	}
}

// handlePutConfig handles PUT /config — replaces the entire configuration.
//
// @Summary      Replace configuration
// @Description  Replaces the entire server configuration with the provided object.
// @Tags         Config
// @Accept       json
// @Produce      json
// @Param        config  body      config.Config  true  "Full configuration object"
// @Success      200     {object}  config.Config
// @Failure      400     {object}  ErrorResponse  "Invalid JSON body"
// @Failure      500     {object}  ErrorResponse  "Failed to save config"
// @Router       /config [put]
func handlePutConfig(cm *ConfigManager, tc *telemetry.Collector) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		r.Body = http.MaxBytesReader(w, r.Body, maxConfigBodyBytes)

		var cfg config.Config
		if err := json.NewDecoder(r.Body).Decode(&cfg); err != nil {
			var maxErr *http.MaxBytesError
			if errors.As(err, &maxErr) {
				respondError(w, http.StatusRequestEntityTooLarge, "config body too large: limit is 1 MiB")
				return
			}
			respondError(w, http.StatusBadRequest, "invalid JSON: "+err.Error())
			return
		}

		if err := cm.Replace(&cfg); err != nil {
			respondError(w, http.StatusInternalServerError, "failed to save config: "+err.Error())
			return
		}

		if tc != nil {
			tc.TrackLog(telemetry.LogEvent{
				Message:  telemetry.EventSettingsChanged,
				Severity: telemetry.SeverityInfo,
				Module:   "api.config",
				Attributes: map[string]string{"method": "PUT"},
			})
			tc.Count("feature.settings.changed", 1, map[string]string{"method": "PUT"})
		}

		writeJSON(w, http.StatusOK, cm.Get())
	}
}

// handlePatchConfig handles PATCH /config — applies a JSON merge patch.
//
// @Summary      Patch configuration
// @Description  Applies a JSON merge patch (RFC 7396) to the current configuration. Send only the fields you want to change.
// @Tags         Config
// @Accept       json
// @Produce      json
// @Param        patch  body      object  true  "JSON merge patch object with fields to update"
// @Success      200    {object}  config.Config
// @Failure      400    {object}  ErrorResponse  "Invalid JSON body"
// @Failure      500    {object}  ErrorResponse  "Failed to apply config"
// @Router       /config [patch]
func handlePatchConfig(cm *ConfigManager, tc *telemetry.Collector) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxConfigBodyBytes))
		if err != nil {
			var maxErr *http.MaxBytesError
			if errors.As(err, &maxErr) {
				respondError(w, http.StatusRequestEntityTooLarge, "config patch too large: limit is 1 MiB")
				return
			}
			respondError(w, http.StatusBadRequest, "failed to read body")
			return
		}

		// Validate it's valid JSON
		if !json.Valid(body) {
			respondError(w, http.StatusBadRequest, "invalid JSON")
			return
		}

		cfg, err := cm.Merge(body)
		if err != nil {
			respondError(w, http.StatusInternalServerError, "failed to apply config: "+err.Error())
			return
		}

		if tc != nil {
			tc.TrackLog(telemetry.LogEvent{
				Message:  telemetry.EventSettingsChanged,
				Severity: telemetry.SeverityInfo,
				Module:   "api.config",
				Attributes: map[string]string{"method": "PATCH"},
			})
			tc.Count("feature.settings.changed", 1, map[string]string{"method": "PATCH"})
		}

		writeJSON(w, http.StatusOK, cfg)
	}
}

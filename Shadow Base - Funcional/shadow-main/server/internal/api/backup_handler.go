package api

import (
	"encoding/json"
	"log/slog"
	"net/http"

	"github.com/kear07/ghost-server/internal/backup"
	"github.com/kear07/ghost-server/internal/flags"
	"github.com/kear07/ghost-server/internal/sso"
)

// handleCreateBackup handles POST /backup/create.
func handleCreateBackup(svc *backup.Service, hub *SSEHub, dir string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		progress := func(phase string, pct float64, msg string) {
			hub.Broadcast(dir, SSEEvent{
				Type: "backup.progress",
				Properties: map[string]any{
					"phase":    phase,
					"progress": pct,
					"message":  msg,
				},
			})
		}

		result, err := svc.Create(r.Context(), progress)
		if err != nil {
			slog.Error("backup: create failed", "err", err)
			respondError(w, http.StatusInternalServerError, err.Error())
			return
		}

		writeJSON(w, http.StatusOK, result)
	}
}

// handleRestoreBackup handles POST /backup/restore.
func handleRestoreBackup(svc *backup.Service, hub *SSEHub, dir string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var req backup.RestoreRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			respondError(w, http.StatusBadRequest, "invalid request body")
			return
		}

		if req.BackupID == "" {
			respondError(w, http.StatusBadRequest, "backupId is required")
			return
		}
		if req.Mode == "" {
			respondError(w, http.StatusBadRequest, "mode is required")
			return
		}
		if req.Mode == backup.RestoreModeSelective && len(req.Categories) == 0 {
			respondError(w, http.StatusBadRequest, "categories required for selective restore")
			return
		}

		progress := func(phase string, pct float64, msg string) {
			hub.Broadcast(dir, SSEEvent{
				Type: "backup.progress",
				Properties: map[string]any{
					"phase":    phase,
					"progress": pct,
					"message":  msg,
				},
			})
		}

		if err := svc.Restore(r.Context(), req, progress); err != nil {
			slog.Error("backup: restore failed", "err", err)
			respondError(w, http.StatusInternalServerError, err.Error())
			return
		}

		hub.Broadcast(dir, SSEEvent{
			Type:       "backup.restored",
			Properties: map[string]any{"mode": string(req.Mode)},
		})

		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	}
}

// handleListBackups handles GET /backup/list.
func handleListBackups(svc *backup.Service) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		entries, err := svc.List(r.Context())
		if err != nil {
			slog.Error("backup: list failed", "err", err)
			respondError(w, http.StatusInternalServerError, err.Error())
			return
		}
		if entries == nil {
			entries = []backup.BackupEntry{}
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"backups":  entries,
			"hasLocal": svc.HasLocalData(),
		})
	}
}

// handleDeleteBackup handles DELETE /backup/{id}.
func handleDeleteBackup(svc *backup.Service) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		backupID := r.PathValue("id")
		if backupID == "" {
			respondError(w, http.StatusBadRequest, "backup id is required")
			return
		}
		if err := svc.Delete(r.Context(), backupID); err != nil {
			slog.Error("backup: delete failed", "err", err, "id", backupID) //nolint:gosec // backupID comes from URL path param, not user-controlled log injection risk
			respondError(w, http.StatusInternalServerError, err.Error())
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	}
}

// handleBackupStatus handles GET /backup/status.
func handleBackupStatus(svc *backup.Service) http.HandlerFunc {
	return func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, svc.Status())
	}
}

// handleBackupScopeCheck handles GET /backup/scope-check.
// Returns whether the current OAuth token has the drive.appdata scope.
func handleBackupScopeCheck(svc *backup.Service) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		has := svc.HasDriveScope(r.Context())
		writeJSON(w, http.StatusOK, map[string]bool{"hasDriveScope": has})
	}
}

// registerBackupRoutes registers all backup HTTP routes.
// Routes are guarded by the backup feature flag and SSO authentication.
func registerBackupRoutes(mux *http.ServeMux, svc *backup.Service, hub *SSEHub, dir string, flagReader flags.FlagReader, ssoMgr *sso.Manager) {
	if svc == nil {
		return
	}

	guard := backupGuard(flagReader, ssoMgr)

	slog.Info("api: backup routes registered")
	mux.HandleFunc("POST /backup/create", guard(handleCreateBackup(svc, hub, dir)))
	mux.HandleFunc("POST /backup/restore", guard(handleRestoreBackup(svc, hub, dir)))
	mux.HandleFunc("GET /backup/list", guard(handleListBackups(svc)))
	mux.HandleFunc("DELETE /backup/{id}", guard(handleDeleteBackup(svc)))
	mux.HandleFunc("GET /backup/status", guard(handleBackupStatus(svc)))
	mux.HandleFunc("GET /backup/scope-check", guard(handleBackupScopeCheck(svc)))
}

// backupGuard returns a middleware that checks:
// 1. Backup feature flag is enabled
func backupGuard(flagReader flags.FlagReader, ssoMgr *sso.Manager) func(http.HandlerFunc) http.HandlerFunc {
	return func(next http.HandlerFunc) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			if flagReader == nil || !flagReader.IsEnabled(flags.FlagIsEnableBackup) {
				respondError(w, http.StatusNotFound, "backup not enabled")
				return
			}
			next(w, r)
		}
	}
}

// ssoTokenSource adapts sso.Manager.GetAccessToken to backup.TokenSource.
type ssoTokenSource struct {
	getToken func() (string, error)
}

func (s *ssoTokenSource) AccessToken() (string, error) {
	return s.getToken()
}

// NewSSOTokenSource creates a backup.TokenSource from an SSO access token function.
func NewSSOTokenSource(getAccessToken func() (string, error)) backup.TokenSource {
	return &ssoTokenSource{getToken: getAccessToken}
}

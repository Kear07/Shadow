package api

import (
	"context"
	"encoding/json"
	"net/http"

	"github.com/kear07/ghost-server/internal/backup"
	"github.com/kear07/ghost-server/internal/flags"
)

// ─── Mocks ────────────────────────────────────────────────────────────────

type stubBackupService struct {
	createResp  *backup.CreateResponse
	createErr   error
	restoreErr  error
	listEntries []backup.BackupEntry
	listErr     error
	deleteErr   error
	status      backup.BackupStatus
	hasLocal    bool
	hasScope    bool
}

func (s *stubBackupService) Create(_ context.Context, progress backup.ProgressCallback) (*backup.CreateResponse, error) {
	if progress != nil {
		progress("exporting", 0.5, "testing")
	}
	return s.createResp, s.createErr
}

func (s *stubBackupService) Restore(_ context.Context, _ backup.RestoreRequest, progress backup.ProgressCallback) error {
	if progress != nil {
		progress("restoring", 0.5, "testing")
	}
	return s.restoreErr
}

func (s *stubBackupService) List(_ context.Context) ([]backup.BackupEntry, error) {
	return s.listEntries, s.listErr
}

func (s *stubBackupService) Delete(_ context.Context, _ string) error {
	return s.deleteErr
}

func (s *stubBackupService) Status() backup.BackupStatus {
	return s.status
}

func (s *stubBackupService) HasLocalData() bool {
	return s.hasLocal
}

func (s *stubBackupService) HasDriveScope(_ context.Context) bool {
	return s.hasScope
}

type backupFlagReader struct {
	enabled map[flags.FlagName]bool
}

func (f *backupFlagReader) IsEnabled(name flags.FlagName) bool {
	return f.enabled[name]
}

func (f *backupFlagReader) StringValue(_ flags.FlagName) string   { return "" }
func (f *backupFlagReader) BannedPlugins() []string               { return nil }
func (f *backupFlagReader) GetAll() flags.FlagsSnapshot           { return flags.FlagsSnapshot{} }
func (f *backupFlagReader) GetFlag(_ flags.FlagName) (flags.FlagValue, bool) {
	return flags.FlagValue{}, false
}

// ─── Stub handler wrappers ────────────────────────────────────────────────
// These mirror the real handlers but accept our interface instead of *backup.Service.

type backupServiceIface interface {
	Create(ctx context.Context, progress backup.ProgressCallback) (*backup.CreateResponse, error)
	Restore(ctx context.Context, req backup.RestoreRequest, progress backup.ProgressCallback) error
	List(ctx context.Context) ([]backup.BackupEntry, error)
	Delete(ctx context.Context, backupID string) error
	Status() backup.BackupStatus
	HasLocalData() bool
	HasDriveScope(ctx context.Context) bool
}

func handleCreateBackupStub(svc backupServiceIface, hub *SSEHub, dir string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		progress := func(phase string, pct float64, msg string) {
			hub.Broadcast(dir, SSEEvent{
				Type: "backup.progress",
				Properties: map[string]any{
					"phase": phase, "progress": pct, "message": msg,
				},
			})
		}
		result, err := svc.Create(r.Context(), progress)
		if err != nil {
			respondError(w, http.StatusInternalServerError, err.Error())
			return
		}
		writeJSON(w, http.StatusOK, result)
	}
}

func handleRestoreBackupStub(svc backupServiceIface, hub *SSEHub, dir string) http.HandlerFunc {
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
					"phase": phase, "progress": pct, "message": msg,
				},
			})
		}
		if err := svc.Restore(r.Context(), req, progress); err != nil {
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

func handleListBackupsStub(svc backupServiceIface) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		entries, err := svc.List(r.Context())
		if err != nil {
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

func handleDeleteBackupStub(svc backupServiceIface) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		backupID := r.PathValue("id")
		if backupID == "" {
			respondError(w, http.StatusBadRequest, "backup id is required")
			return
		}
		if err := svc.Delete(r.Context(), backupID); err != nil {
			respondError(w, http.StatusInternalServerError, err.Error())
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	}
}

func handleBackupStatusStub(svc backupServiceIface) http.HandlerFunc {
	return func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, svc.Status())
	}
}

func handleBackupScopeCheckStub(svc backupServiceIface) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		has := svc.HasDriveScope(r.Context())
		writeJSON(w, http.StatusOK, map[string]bool{"hasDriveScope": has})
	}
}

// ─── Guard Tests ──────────────────────────────────────────────────────────


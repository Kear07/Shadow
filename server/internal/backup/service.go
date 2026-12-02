package backup

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"strconv"
	"sync"
	"time"

	"github.com/kear07/ghost-server/internal/telemetry"
)

// Service orchestrates backup and restore operations.
// All dependencies are injected as interfaces — zero coupling to concrete implementations.
type Service struct {
	mu        sync.Mutex
	operating bool // true while Create or Restore is running
	storage   CloudStorage
	exporter  DataExporter
	merger    DataMerger
	archiver  Archiver
	dataDir   string
	status    BackupStatus
	tc        *telemetry.Collector // telemetry collector — may be nil

	// Auto-backup
	autoCancel context.CancelFunc // cancels the auto-backup goroutine
	autoCheck  func() bool        // returns true if auto-backup should run (token + flag)
}

// AutoBackupInterval is the default interval between automatic backups.
const AutoBackupInterval = 1 * time.Hour

const (
	fileShadowDB          = "shadow.db"
	fileFlagOverrides   = "flag-overrides.json"
	fileOpencodeJSON    = "opencode.json"
	fileWorkflowDB      = "workflow.db"
)

// NewService creates a new backup service with injected dependencies.
func NewService(storage CloudStorage, exporter DataExporter, merger DataMerger, archiver Archiver, dataDir string, tc ...*telemetry.Collector) *Service {
	s := &Service{
		storage:  storage,
		exporter: exporter,
		merger:   merger,
		archiver: archiver,
		dataDir:  dataDir,
		status:   BackupStatus{Phase: "idle"},
	}
	if len(tc) > 0 {
		s.tc = tc[0]
	}
	return s
}

// Status returns the current operation status.
func (s *Service) Status() BackupStatus {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.status
}

// HasLocalData delegates to the exporter to check if the database has data.
func (s *Service) HasLocalData() bool {
	return s.exporter.HasData()
}

// HasDriveScope checks whether the current OAuth token includes the
// drive.appdata scope by performing a lightweight Drive API probe.
func (s *Service) HasDriveScope(ctx context.Context) bool {
	return s.storage.HasScope(ctx)
}

func (s *Service) setStatus(phase string, progress float64, message string) {
	s.mu.Lock()
	s.status = BackupStatus{Phase: phase, Progress: progress, Message: message}
	s.mu.Unlock()
}

func (s *Service) setError(err error) {
	s.mu.Lock()
	s.status = BackupStatus{Phase: "error", Error: err.Error()}
	s.mu.Unlock()
}

func (s *Service) report(progress ProgressCallback, phase string, pct float64, msg string) {
	s.setStatus(phase, pct, msg)
	if progress != nil {
		progress(phase, pct, msg)
	}
}

// ─── Create ────────────────────────────────────────────────────────────────

// Create builds a backup archive and uploads it to cloud storage.
func (s *Service) Create(ctx context.Context, progress ProgressCallback) (*CreateResponse, error) {
	s.mu.Lock()
	if s.operating {
		s.mu.Unlock()
		return nil, fmt.Errorf("backup: another operation is already in progress")
	}
	s.operating = true
	s.mu.Unlock()
	defer func() { s.mu.Lock(); s.operating = false; s.mu.Unlock() }()

	start := time.Now()
	s.trackLog(telemetry.LogEvent{
		Message:  telemetry.EventBackupStarted,
		Severity: telemetry.SeverityInfo,
		Module:   "backup",
	})
	s.trackCount("backup.started", 1, nil)

	tmpDir, err := os.MkdirTemp("", "shadow-backup-*")
	if err != nil {
		s.setError(err)
		s.trackBackupFailed(err, time.Since(start))
		return nil, fmt.Errorf("backup: temp dir: %w", err)
	}
	defer os.RemoveAll(tmpDir) //nolint:errcheck // best-effort cleanup

	// 1. Export database snapshot.
	s.report(progress, "exporting", 0.1, "Exportando banco de dados...")
	dbCopyPath := filepath.Join(tmpDir, fileShadowDB)
	if err := s.exporter.ExportDB(ctx, dbCopyPath); err != nil {
		s.setError(err)
		return nil, fmt.Errorf("backup: export db: %w", err)
	}

	// 2. Collect stats from the live database.
	s.report(progress, "exporting", 0.25, "Coletando estatísticas...")
	stats, err := s.exporter.CollectStats(ctx)
	if err != nil {
		slog.Warn("backup: stats collection failed, continuing", "err", err)
		stats = &ManifestStats{}
	}

	// 3. Copy config files.
	s.report(progress, "exporting", 0.3, "Copiando configurações...")
	for _, name := range []string{fileOpencodeJSON, fileFlagOverrides} {
		CopyFileIfExists(filepath.Join(s.dataDir, name), filepath.Join(tmpDir, name))
	}

	// 4. Copy plans/, skills/, and plugins/.
	s.report(progress, "exporting", 0.4, "Copiando planos, skills e plugins...")
	stats.Plans = CopyDirIfExists(filepath.Join(s.dataDir, "plans"), filepath.Join(tmpDir, "plans"))
	stats.Skills = CountDirs(filepath.Join(s.dataDir, "skills"))
	CopyDirIfExists(filepath.Join(s.dataDir, "skills"), filepath.Join(tmpDir, "skills"))
	stats.Plugins = CountDirs(filepath.Join(s.dataDir, "plugins"))
	CopyDirIfExists(filepath.Join(s.dataDir, "plugins"), filepath.Join(tmpDir, "plugins"))

	// 5. Copy workflow.db (separate VACUUM INTO — independent database).
	workflowSrc := filepath.Join(s.dataDir, fileWorkflowDB)
	if _, statErr := os.Stat(workflowSrc); statErr == nil {
		CopyFileIfExists(workflowSrc, filepath.Join(tmpDir, fileWorkflowDB))
		stats.Workflows = 1
	}

	// 6. Build and write manifest.
	s.report(progress, "compressing", 0.5, "Criando manifesto...")
	manifest, err := s.archiver.BuildManifest(tmpDir, stats)
	if err != nil {
		s.setError(err)
		return nil, fmt.Errorf("backup: build manifest: %w", err)
	}
	if err := WriteManifest(tmpDir, manifest); err != nil {
		s.setError(err)
		return nil, fmt.Errorf("backup: write manifest: %w", err)
	}

	// 6. Create compressed archive.
	s.report(progress, "compressing", 0.6, "Comprimindo arquivo...")
	archivePath := filepath.Join(tmpDir, "backup.tar.gz")
	if err := s.archiver.CreateArchive(tmpDir, archivePath); err != nil {
		s.setError(err)
		return nil, fmt.Errorf("backup: create archive: %w", err)
	}

	// 7. Upload to cloud storage.
	s.report(progress, "uploading", 0.7, "Enviando para o Google Drive...")
	now := time.Now().UTC()
	filename := fmt.Sprintf("shadow-backup-%s.tar.gz", now.Format("2006-01-02T150405Z"))
	day := now.Format(time.DateOnly)

	archiveFile, err := os.Open(archivePath) //nolint:gosec // archivePath is constructed internally
	if err != nil {
		s.setError(err)
		return nil, fmt.Errorf("backup: open archive: %w", err)
	}
	defer func() { _ = archiveFile.Close() }()

	archiveInfo, _ := archiveFile.Stat()

	metadata := map[string]string{
		"day":          day,
		"shadowVersion": FormatVersion,
		"sessions":     strconv.Itoa(stats.Sessions),
		"messages":     strconv.Itoa(stats.Messages),
		"agents":       strconv.Itoa(stats.Agents),
		"memories":     strconv.Itoa(stats.Memories),
	}

	fileID, err := s.storage.Upload(ctx, filename, archiveFile, archiveInfo.Size(), metadata)
	if err != nil {
		s.setError(err)
		return nil, fmt.Errorf("backup: upload: %w", err)
	}

	// 8. Apply retention.
	s.report(progress, "cleaning", 0.9, "Limpando backups antigos...")
	entries, listErr := s.storage.List(ctx)
	cleaned := 0
	if listErr != nil {
		slog.Warn("backup: retention list failed", "err", listErr)
	} else {
		cleaned = ApplyRetention(ctx, s.storage, entries)
	}

	s.report(progress, "done", 1.0, "Backup concluído")

	entry := BackupEntry{
		ID:        fileID,
		Name:      filename,
		Size:      archiveInfo.Size(),
		CreatedAt: now,
		Day:       day,
		Stats:     stats,
	}

	durationMs := float64(time.Since(start).Milliseconds())
	s.trackLog(telemetry.LogEvent{
		Message:  telemetry.EventBackupCompleted,
		Severity: telemetry.SeverityInfo,
		Module:   "backup",
		Attributes: map[string]string{
			"backup_id":  fileID,
			"size_bytes": strconv.FormatInt(archiveInfo.Size(), 10),
			"sessions":   strconv.Itoa(stats.Sessions),
			"agents":     strconv.Itoa(stats.Agents),
			"memories":   strconv.Itoa(stats.Memories),
			"cleaned":    strconv.Itoa(cleaned),
			"duration_ms": strconv.FormatFloat(durationMs, 'f', 0, 64),
		},
	})
	s.trackCount("backup.completed", 1, nil)
	s.trackHistogram("backup.duration_ms", durationMs)
	s.trackHistogram("backup.size_bytes", float64(archiveInfo.Size()))

	return &CreateResponse{Entry: entry, Cleaned: cleaned}, nil
}

// ─── Restore ───────────────────────────────────────────────────────────────

// Restore downloads and applies a backup.
func (s *Service) Restore(ctx context.Context, req RestoreRequest, progress ProgressCallback) error {
	if req.Mode == RestoreModeSkip {
		return nil
	}

	s.mu.Lock()
	if s.operating {
		s.mu.Unlock()
		return fmt.Errorf("backup: another operation is already in progress")
	}
	s.operating = true
	s.mu.Unlock()
	defer func() { s.mu.Lock(); s.operating = false; s.mu.Unlock() }()

	start := time.Now()
	mode := string(req.Mode)
	s.trackLog(telemetry.LogEvent{
		Message:  telemetry.EventRestoreStarted,
		Severity: telemetry.SeverityInfo,
		Module:   "backup",
		Attributes: map[string]string{"mode": mode, "backup_id": req.BackupID},
	})
	s.trackCount("backup.restore.started", 1, map[string]string{"mode": mode})

	// 1. Download.
	s.report(progress, "downloading", 0.1, "Baixando backup do Google Drive...")
	reader, err := s.storage.Download(ctx, req.BackupID)
	if err != nil {
		s.setError(err)
		s.trackRestoreFailed(err, mode, time.Since(start))
		return fmt.Errorf("restore: download: %w", err)
	}
	defer reader.Close()

	tmpDir, err := os.MkdirTemp("", "shadow-restore-*")
	if err != nil {
		s.setError(err)
		return fmt.Errorf("restore: temp dir: %w", err)
	}
	defer os.RemoveAll(tmpDir) //nolint:errcheck // best-effort cleanup

	// 2. Save to temp.
	archivePath := filepath.Join(tmpDir, "backup.tar.gz")
	archiveFile, err := os.OpenFile(archivePath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600) //nolint:gosec // path constructed from os.MkdirTemp
	if err != nil {
		s.setError(err)
		return fmt.Errorf("restore: create temp: %w", err)
	}
	// maxDownloadSize limits archive downloads to 2 GiB to prevent disk exhaustion.
	const maxDownloadSize = 2 << 30
	if _, err := io.Copy(archiveFile, io.LimitReader(reader, maxDownloadSize)); err != nil {
		_ = archiveFile.Close()
		s.setError(err)
		return fmt.Errorf("restore: save download: %w", err)
	}
	_ = archiveFile.Close()

	// 3. Extract.
	s.report(progress, "restoring", 0.3, "Extraindo backup...")
	extractDir := filepath.Join(tmpDir, "extracted")
	if err := s.archiver.ExtractArchive(archivePath, extractDir); err != nil {
		s.setError(err)
		return fmt.Errorf("restore: extract: %w", err)
	}

	// 4. Validate checksums.
	s.report(progress, "restoring", 0.4, "Validando integridade...")
	manifest, err := LoadManifest(extractDir)
	if err != nil {
		s.setError(err)
		return fmt.Errorf("restore: load manifest: %w", err)
	}
	if err := s.archiver.ValidateManifest(extractDir, manifest); err != nil {
		s.setError(err)
		s.trackRestoreFailed(err, mode, time.Since(start))
		return fmt.Errorf("restore: checksum validation: %w", err)
	}

	// 5. Apply.
	switch req.Mode {
	case RestoreModeFull:
		s.report(progress, "restoring", 0.5, "Restaurando todos os dados...")
		if err := s.restoreFull(extractDir); err != nil {
			s.setError(err)
			return fmt.Errorf("restore full: %w", err)
		}
	case RestoreModeSelective:
		s.report(progress, "restoring", 0.5, "Restaurando dados selecionados...")
		if err := s.restoreSelective(ctx, extractDir, req.Categories); err != nil {
			s.setError(err)
			return fmt.Errorf("restore selective: %w", err)
		}
	}

	s.report(progress, "done", 1.0, "Restauração concluída")

	durationMs := float64(time.Since(start).Milliseconds())
	s.trackLog(telemetry.LogEvent{
		Message:  telemetry.EventRestoreCompleted,
		Severity: telemetry.SeverityInfo,
		Module:   "backup",
		Attributes: map[string]string{
			"mode":        mode,
			"backup_id":   req.BackupID,
			"duration_ms": strconv.FormatFloat(durationMs, 'f', 0, 64),
		},
	})
	s.trackCount("backup.restore.completed", 1, map[string]string{"mode": mode})
	s.trackHistogram("backup.restore.duration_ms", durationMs)

	return nil
}

// ─── Full Restore ──────────────────────────────────────────────────────────

func (s *Service) restoreFull(extractDir string) error {
	if err := s.restoreDB(extractDir, fileShadowDB); err != nil {
		return err
	}

	// Replace config files.
	for _, name := range []string{fileOpencodeJSON, fileFlagOverrides} {
		src := filepath.Join(extractDir, name)
		if _, err := os.Stat(src); err == nil {
			if err := CopyFile(src, filepath.Join(s.dataDir, name)); err != nil {
				slog.Warn("restore: config failed", "file", name, "err", err)
			}
		}
	}

	// Replace plans/, skills/, and plugins/.
	for _, dir := range []string{"plans", "skills", "plugins"} {
		src := filepath.Join(extractDir, dir)
		dst := filepath.Join(s.dataDir, dir)
		if _, err := os.Stat(src); err == nil {
			os.RemoveAll(dst) //nolint:errcheck // best-effort cleanup before replace
			if err := CopyDir(src, dst); err != nil {
				slog.Warn("restore: dir failed", "dir", dir, "err", err)
			}
		}
	}

	s.restoreDBBestEffort(extractDir, fileWorkflowDB)
	return nil
}

// restoreDB replaces a database file, cleaning up WAL/SHM first.
func (s *Service) restoreDB(extractDir, dbName string) error {
	backupDB := filepath.Join(extractDir, dbName)
	if _, err := os.Stat(backupDB); err != nil {
		return nil //nolint:nilerr // file not present in backup — skip gracefully
	}
	dst := filepath.Join(s.dataDir, dbName)
	os.Remove(dst + "-wal") //nolint:errcheck // best-effort WAL cleanup
	os.Remove(dst + "-shm") //nolint:errcheck // best-effort SHM cleanup
	if err := CopyFile(backupDB, dst); err != nil {
		return fmt.Errorf("restore %s: %w", dbName, err)
	}
	return nil
}

// restoreDBBestEffort is like restoreDB but logs warnings instead of returning errors.
func (s *Service) restoreDBBestEffort(extractDir, dbName string) {
	if err := s.restoreDB(extractDir, dbName); err != nil {
		slog.Warn("restore: db failed", "db", dbName, "err", err)
	}
}

// ─── Selective Restore ─────────────────────────────────────────────────────

func (s *Service) restoreSelective(ctx context.Context, extractDir string, categories []Category) error {
	if len(categories) == 0 {
		return nil
	}

	categorySet := make(map[Category]bool, len(categories))
	for _, c := range categories {
		categorySet[c] = true
	}

	if err := s.restoreSelectiveSQLite(ctx, extractDir, categorySet); err != nil {
		return err
	}
	s.restoreSelectiveDirs(extractDir, categorySet)
	s.restoreSelectiveWorkflow(extractDir, categorySet)
	s.restoreSelectiveConfig(extractDir, categorySet)

	return nil
}

// restoreSelectiveSQLite merges SQLite categories (agents, sessions, memories).
func (s *Service) restoreSelectiveSQLite(ctx context.Context, extractDir string, categorySet map[Category]bool) error {
	hasSQLite := categorySet[CategoryAgents] || categorySet[CategorySessions] || categorySet[CategoryMemories]
	if !hasSQLite {
		return nil
	}
	backupDB := filepath.Join(extractDir, fileShadowDB)
	if _, err := os.Stat(backupDB); err != nil {
		return nil //nolint:nilerr // shadow.db not in backup — nothing to merge
	}
	if err := s.merger.MergeFrom(ctx, backupDB, categorySet); err != nil {
		return fmt.Errorf("merge sqlite: %w", err)
	}
	return nil
}

// restoreSelectiveDirs merges directory-based categories (plans, skills, plugins).
func (s *Service) restoreSelectiveDirs(extractDir string, categorySet map[Category]bool) {
	dirCategories := []struct {
		cat Category
		dir string
	}{
		{CategoryPlans, "plans"},
		{CategorySkills, "skills"},
		{CategoryPlugins, "plugins"},
	}
	for _, dc := range dirCategories {
		if categorySet[dc.cat] {
			MergeDir(filepath.Join(extractDir, dc.dir), filepath.Join(s.dataDir, dc.dir))
		}
	}
}

// restoreSelectiveWorkflow copies workflow.db if it doesn't exist locally.
func (s *Service) restoreSelectiveWorkflow(extractDir string, categorySet map[Category]bool) {
	if !categorySet[CategoryWorkflows] {
		return
	}
	src := filepath.Join(extractDir, fileWorkflowDB)
	dst := filepath.Join(s.dataDir, fileWorkflowDB)
	if _, err := os.Stat(src); err != nil {
		return
	}
	if _, dstErr := os.Stat(dst); os.IsNotExist(dstErr) {
		if cpErr := CopyFile(src, dst); cpErr != nil {
			slog.Warn("restore: workflow.db failed", "err", cpErr)
		}
	}
}

// restoreSelectiveConfig copies config files from backup.
func (s *Service) restoreSelectiveConfig(extractDir string, categorySet map[Category]bool) {
	if !categorySet[CategoryConfig] {
		return
	}
	for _, name := range []string{fileOpencodeJSON, fileFlagOverrides} {
		src := filepath.Join(extractDir, name)
		dst := filepath.Join(s.dataDir, name)
		if _, err := os.Stat(src); err == nil {
			if err := CopyFile(src, dst); err != nil {
				slog.Warn("restore: config failed", "file", name, "err", err)
			}
		}
	}
}

// ─── List / Delete ─────────────────────────────────────────────────────────

// List returns all available backups.
func (s *Service) List(ctx context.Context) ([]BackupEntry, error) {
	return s.storage.List(ctx)
}

// Delete removes a specific backup.
func (s *Service) Delete(ctx context.Context, backupID string) error {
	return s.storage.Delete(ctx, backupID)
}

// ─── Auto-Backup ───────────────────────────────────────────────────────────

// StartAutoBackup launches a background goroutine that creates a backup
// every AutoBackupInterval (1h). The canRun callback is invoked before each
// attempt — it should return true only when the Drive token is available and the
// backup flag is enabled. Skips silently when canRun returns false or when
// the last backup is less than AutoBackupInterval old.
func (s *Service) StartAutoBackup(canRun func() bool) {
	s.StopAutoBackup()

	s.mu.Lock()
	s.autoCheck = canRun
	s.mu.Unlock()

	ctx, cancel := context.WithCancel(context.Background())

	s.mu.Lock()
	s.autoCancel = cancel
	s.mu.Unlock()

	go s.autoBackupLoop(ctx)
	slog.Info("backup: auto-backup started", "interval", AutoBackupInterval)
}

// StopAutoBackup cancels the auto-backup goroutine.
func (s *Service) StopAutoBackup() {
	s.mu.Lock()
	if s.autoCancel != nil {
		s.autoCancel()
		s.autoCancel = nil
	}
	s.mu.Unlock()
}

func (s *Service) autoBackupLoop(ctx context.Context) {
	ticker := time.NewTicker(AutoBackupInterval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			s.tryAutoBackup(ctx)
		}
	}
}

func (s *Service) tryAutoBackup(ctx context.Context) {
	s.mu.Lock()
	check := s.autoCheck
	s.mu.Unlock()

	if check == nil || !check() {
		slog.Debug("backup: auto-backup skipped (preconditions not met)")
		s.trackCount("backup.auto.skipped", 1, map[string]string{"reason": "preconditions"})
		return
	}

	// Check if last backup is recent enough — avoid duplicate on restart.
	entries, err := s.storage.List(ctx)
	if err != nil {
		slog.Warn("backup: auto-backup list failed", "err", err)
		return
	}

	if len(entries) > 0 && time.Since(entries[0].CreatedAt) < AutoBackupInterval {
		slog.Debug("backup: auto-backup skipped (recent backup exists)",
			"lastBackup", entries[0].CreatedAt.Format(time.RFC3339),
		)
		s.trackCount("backup.auto.skipped", 1, map[string]string{"reason": "recent"})
		return
	}

	slog.Info("backup: auto-backup starting...")
	s.trackLog(telemetry.LogEvent{
		Message:  telemetry.EventBackupStarted,
		Severity: telemetry.SeverityInfo,
		Module:   "backup",
		Attributes: map[string]string{"trigger": "auto"},
	})

	result, err := s.Create(ctx, nil)
	if err != nil {
		slog.Warn("backup: auto-backup failed", "err", err)
		return
	}
	slog.Info("backup: auto-backup completed",
		"id", result.Entry.ID,
		"size", result.Entry.Size,
		"cleaned", result.Cleaned,
	)
}

// ─── Telemetry ─────────────────────────────────────────────────────────────

func (s *Service) trackLog(ev telemetry.LogEvent) {
	if s.tc != nil {
		s.tc.TrackLog(ev)
	}
}

func (s *Service) trackCount(name string, value float64, attrs map[string]string) {
	if s.tc != nil {
		s.tc.Count(name, value, attrs)
	}
}

func (s *Service) trackHistogram(name string, value float64) {
	if s.tc != nil {
		s.tc.Histogram(name, []float64{value}, nil)
	}
}

func (s *Service) trackBackupFailed(err error, duration time.Duration) {
	s.trackLog(telemetry.LogEvent{
		Message:  telemetry.EventBackupFailed,
		Severity: telemetry.SeverityError,
		Module:   "backup",
		Attributes: map[string]string{
			"error":       err.Error(),
			"duration_ms": strconv.FormatInt(duration.Milliseconds(), 10),
		},
	})
	s.trackCount("backup.failed", 1, nil)
}

func (s *Service) trackRestoreFailed(err error, mode string, duration time.Duration) {
	s.trackLog(telemetry.LogEvent{
		Message:  telemetry.EventRestoreFailed,
		Severity: telemetry.SeverityError,
		Module:   "backup",
		Attributes: map[string]string{
			"error":       err.Error(),
			"mode":        mode,
			"duration_ms": strconv.FormatInt(duration.Milliseconds(), 10),
		},
	})
	s.trackCount("backup.restore.failed", 1, map[string]string{"mode": mode})
}



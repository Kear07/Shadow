package backup

import (
	"bytes"
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"
	"testing"
	"time"
)

const (
	testPlanBackupMD     = "plan-backup.md"
	testSkillBackupDir   = "skill-backup"
	testIndexMD          = "index.md"
	errRestoreSelective  = "Restore selective: %v"
	errStatusWantError   = "status: got %q, want 'error'"
	phaseError           = "error"
)

// ─── Mocks ─────────────────────────────────────────────────────────────────

type mockExporter struct {
	exportFn func(ctx context.Context, destPath string) error
	statsVal *ManifestStats
	hasData  bool
}

func (m *mockExporter) ExportDB(ctx context.Context, destPath string) error {
	if m.exportFn != nil {
		return m.exportFn(ctx, destPath)
	}
	// Create a minimal SQLite to avoid errors in CollectStatsFromFile.
	return os.WriteFile(destPath, []byte("not-a-real-db"), 0o644) //nolint:gosec // test file
}

func (m *mockExporter) CollectStats(_ context.Context) (*ManifestStats, error) {
	if m.statsVal != nil {
		return m.statsVal, nil
	}
	return &ManifestStats{}, nil
}

func (m *mockExporter) HasData() bool {
	return m.hasData
}

type mockMerger struct {
	mergedCategories map[Category]bool
	mergeErr         error
}

func (m *mockMerger) MergeFrom(_ context.Context, _ string, categories map[Category]bool) error {
	m.mergedCategories = categories
	return m.mergeErr
}

type mockArchiver struct {
	createErr        error
	extractErr       error
	validateErr      error
	buildManifestErr error
	extractFull      bool
	skipManifest     bool
}

func (m *mockArchiver) CreateArchive(_, destPath string) error {
	if m.createErr != nil {
		return m.createErr
	}
	// Create a fake file to simulate the archive.
	return os.WriteFile(destPath, []byte("fake-archive"), 0o644) //nolint:gosec // test file
}

func (m *mockArchiver) ExtractArchive(_, destDir string) error {
	if m.extractErr != nil {
		return m.extractErr
	}
	if err := os.MkdirAll(destDir, 0o755); err != nil { //nolint:gosec // test file
		return err
	}
	os.WriteFile(filepath.Join(destDir, "shadow.db"), []byte("db-data"), 0o644) //nolint:errcheck,gosec // test file

	if m.extractFull {
		os.WriteFile(filepath.Join(destDir, fileOpencodeJSON), []byte(`{"restored":true}`), 0o644)     //nolint:errcheck,gosec // test file
		os.WriteFile(filepath.Join(destDir, "flag-overrides.json"), []byte(`{}`), 0o644)              //nolint:errcheck,gosec // test file
		os.MkdirAll(filepath.Join(destDir, "plans"), 0o755)                                           //nolint:errcheck,gosec // test file
		os.WriteFile(filepath.Join(destDir, "plans", testPlanBackupMD), []byte("# Backup Plan"), 0o644) //nolint:errcheck,gosec // test file
		os.MkdirAll(filepath.Join(destDir, "skills", testSkillBackupDir), 0o755)                          //nolint:errcheck,gosec // test file
		os.WriteFile(filepath.Join(destDir, "skills", testSkillBackupDir, testIndexMD), []byte("skill"), 0o644) //nolint:errcheck,gosec // test file
	}

	if m.skipManifest {
		return nil
	}

	manifest := &Manifest{
		Version: FormatVersion,
		App:     "shadow",
		Stats:   ManifestStats{Sessions: 1},
	}
	return WriteManifest(destDir, manifest)
}

func (m *mockArchiver) BuildManifest(_ string, stats *ManifestStats) (*Manifest, error) {
	if m.buildManifestErr != nil {
		return nil, m.buildManifestErr
	}
	return &Manifest{
		Version: FormatVersion,
		App:     "shadow",
		Stats:   *stats,
	}, nil
}

func (m *mockArchiver) ValidateManifest(_ string, _ *Manifest) error {
	return m.validateErr
}

type uploadRecord struct {
	filename string
	metadata map[string]string
}

type fullMockStorage struct {
	uploads     []uploadRecord
	entries     []BackupEntry
	listErr     error
	uploadErr   error
	uploadID    string
	downloadErr error
}

func (m *fullMockStorage) Upload(_ context.Context, filename string, _ io.Reader, _ int64, metadata map[string]string) (string, error) {
	if m.uploadErr != nil {
		return "", m.uploadErr
	}
	m.uploads = append(m.uploads, uploadRecord{filename: filename, metadata: metadata})
	id := m.uploadID
	if id == "" {
		id = "uploaded-id"
	}
	return id, nil
}

func (m *fullMockStorage) Download(_ context.Context, _ string) (io.ReadCloser, error) {
	if m.downloadErr != nil {
		return nil, m.downloadErr
	}
	return io.NopCloser(bytes.NewReader([]byte("fake-archive"))), nil
}

func (m *fullMockStorage) List(_ context.Context) ([]BackupEntry, error) {
	return m.entries, m.listErr
}

func (m *fullMockStorage) Delete(_ context.Context, _ string) error {
	return nil
}

func (m *fullMockStorage) HasScope(_ context.Context) bool { return true }

// ─── Service Tests ─────────────────────────────────────────────────────────

func makeSUT(t *testing.T) (*Service, *fullMockStorage, *mockExporter, *mockMerger, *mockArchiver) {
	t.Helper()
	dataDir := t.TempDir()

	// Create local data structure.
	writeTestFile(t, filepath.Join(dataDir, fileOpencodeJSON), `{"key":"value"}`)
	os.MkdirAll(filepath.Join(dataDir, "plans"), 0o755)           //nolint:errcheck,gosec // test setup
	writeTestFile(t, filepath.Join(dataDir, "plans", "plan1.md"), "# Plan 1")
	os.MkdirAll(filepath.Join(dataDir, "skills", "my-skill"), 0o755) //nolint:errcheck,gosec // test setup

	storage := &fullMockStorage{}
	exporter := &mockExporter{
		hasData:  true,
		statsVal: &ManifestStats{Sessions: 5, Messages: 20, Agents: 2, Memories: 10},
		exportFn: func(_ context.Context, destPath string) error {
			return os.WriteFile(destPath, []byte("vacuum-copy"), 0o644) //nolint:gosec // test file
		},
	}
	merger := &mockMerger{}
	archiver := &mockArchiver{}

	svc := NewService(storage, exporter, merger, archiver, dataDir)
	return svc, storage, exporter, merger, archiver
}

func TestService_Create_HappyPath(t *testing.T) {
	svc, storage, _, _, _ := makeSUT(t)

	var phases []string
	progress := func(phase string, _ float64, _ string) {
		phases = append(phases, phase)
	}

	result, err := svc.Create(context.Background(), progress)
	if err != nil {
		t.Fatalf("Create: %v", err)
	}

	// Verify result.
	if result.Entry.ID != "uploaded-id" {
		t.Errorf("entry.ID: got %q, want 'uploaded-id'", result.Entry.ID)
	}
	if result.Entry.Day == "" {
		t.Error("entry.Day vazio")
	}

	// Verify that upload was called.
	if len(storage.uploads) != 1 {
		t.Fatalf("expected 1 upload, got %d", len(storage.uploads))
	}
	upload := storage.uploads[0]
	if upload.metadata["sessions"] != "5" {
		t.Errorf("metadata sessions: got %q, want '5'", upload.metadata["sessions"])
	}

	// Verify progress.
	if len(phases) < 4 {
		t.Errorf("expected at least 4 phases, got %d: %v", len(phases), phases)
	}
	if phases[len(phases)-1] != "done" {
		t.Errorf("last phase should be 'done', got %q", phases[len(phases)-1])
	}

	// Status final.
	status := svc.Status()
	if status.Phase != "done" {
		t.Errorf("status.Phase: got %q, want 'done'", status.Phase)
	}
}

func TestService_Create_ExportError(t *testing.T) {
	svc, _, exporter, _, _ := makeSUT(t)
	exporter.exportFn = func(_ context.Context, _ string) error {
		return errors.New("disk full")
	}

	_, err := svc.Create(context.Background(), nil)
	if err == nil {
		t.Fatal("Create should fail with export error")
	}

	status := svc.Status()
	if status.Phase != phaseError {
		t.Errorf("status.Phase: got %q, want 'error'", status.Phase)
	}
}

func TestService_HasLocalData_Delegates(t *testing.T) {
	svc, _, exporter, _, _ := makeSUT(t)

	if !svc.HasLocalData() {
		t.Error("HasLocalData should be true (mock hasData=true)")
	}

	exporter.hasData = false
	if svc.HasLocalData() {
		t.Error("HasLocalData should be false")
	}
}

func TestService_List_Delegates(t *testing.T) {
	svc, storage, _, _, _ := makeSUT(t)
	storage.entries = []BackupEntry{
		{ID: "1", Name: "backup-1"},
		{ID: "2", Name: "backup-2"},
	}

	entries, err := svc.List(context.Background())
	if err != nil {
		t.Fatalf("List: %v", err)
	}
	if len(entries) != 2 {
		t.Errorf("expected 2 entries, got %d", len(entries))
	}
}

func TestService_Delete_Delegates(t *testing.T) {
	svc, _, _, _, _ := makeSUT(t)

	// Should not return error (mock Delete always returns nil).
	if err := svc.Delete(context.Background(), "some-id"); err != nil {
		t.Fatalf("Delete: %v", err)
	}
}

func TestService_Restore_Skip(t *testing.T) {
	svc, _, _, _, _ := makeSUT(t)

	err := svc.Restore(context.Background(), RestoreRequest{
		BackupID: "id",
		Mode:     RestoreModeSkip,
	}, nil)

	if err != nil {
		t.Fatalf("Restore skip should not fail: %v", err)
	}
}

func TestService_Restore_Selective_DelegatesMerger(t *testing.T) {
	svc, _, _, merger, _ := makeSUT(t)

	categories := []Category{CategoryAgents, CategoryMemories}
	err := svc.Restore(context.Background(), RestoreRequest{
		BackupID:   "id",
		Mode:       RestoreModeSelective,
		Categories: categories,
	}, nil)

	if err != nil {
		t.Fatalf(errRestoreSelective, err)
	}

	if merger.mergedCategories == nil {
		t.Fatal("merger.MergeFrom was not called")
	}
	if !merger.mergedCategories[CategoryAgents] {
		t.Error("CategoryAgents should be in the set")
	}
	if !merger.mergedCategories[CategoryMemories] {
		t.Error("CategoryMemories should be in the set")
	}
	if merger.mergedCategories[CategorySessions] {
		t.Error("CategorySessions should NOT be in the set")
	}
}

func TestService_Restore_Selective_MergeError(t *testing.T) {
	svc, _, _, merger, _ := makeSUT(t)
	merger.mergeErr = errors.New("db locked")

	err := svc.Restore(context.Background(), RestoreRequest{
		BackupID:   "id",
		Mode:       RestoreModeSelective,
		Categories: []Category{CategoryAgents},
	}, nil)

	if err == nil {
		t.Fatal("Restore should fail with merge error")
	}
}

func TestService_Restore_Full_ReplaceFiles(t *testing.T) {
	svc, _, _, _, _ := makeSUT(t)

	err := svc.Restore(context.Background(), RestoreRequest{
		BackupID: "id",
		Mode:     RestoreModeFull,
	}, nil)

	if err != nil {
		t.Fatalf("Restore full: %v", err)
	}

	status := svc.Status()
	if status.Phase != "done" {
		t.Errorf("status: got %q, want 'done'", status.Phase)
	}
}

func TestService_Restore_ValidateError(t *testing.T) {
	svc, _, _, _, archiver := makeSUT(t)
	archiver.validateErr = errors.New("checksum mismatch")

	err := svc.Restore(context.Background(), RestoreRequest{
		BackupID: "id",
		Mode:     RestoreModeFull,
	}, nil)

	if err == nil {
		t.Fatal("Restore should fail with validation error")
	}

	status := svc.Status()
	if status.Phase != phaseError {
		t.Errorf(errStatusWantError, status.Phase)
	}
}

func TestService_StatusInicial(t *testing.T) {
	svc, _, _, _, _ := makeSUT(t)
	status := svc.Status()
	if status.Phase != "idle" {
		t.Errorf("status inicial: got %q, want 'idle'", status.Phase)
	}
}

func TestNewService_NilProgress(t *testing.T) {
	svc, _, _, _, _ := makeSUT(t)

	// Create with nil progress should not panic.
	result, err := svc.Create(context.Background(), nil)
	if err != nil {
		t.Fatalf("Create com nil progress: %v", err)
	}
	if result == nil {
		t.Fatal("result should not be nil")
	}
}

// ─── Restore Full with all files ────────────────────────────────────

func TestService_Restore_Full_ReplacesAllFiles(t *testing.T) {
	svc, _, _, _, archiver := makeSUT(t)
	archiver.extractFull = true

	// Create local data that will be replaced.
	dataDir := svc.dataDir
	writeTestFile(t, filepath.Join(dataDir, fileOpencodeJSON), `{"original":true}`)
	os.MkdirAll(filepath.Join(dataDir, "plans"), 0o755) //nolint:errcheck,gosec // test setup
	writeTestFile(t, filepath.Join(dataDir, "plans", "existing.md"), "# Existing")
	os.MkdirAll(filepath.Join(dataDir, "skills", "local-skill"), 0o755) //nolint:errcheck,gosec // test setup

	err := svc.Restore(context.Background(), RestoreRequest{
		BackupID: "id",
		Mode:     RestoreModeFull,
	}, nil)
	if err != nil {
		t.Fatalf("Restore full: %v", err)
	}

	// shadow.db was replaced.
	assertFileContent(t, filepath.Join(dataDir, "shadow.db"), "db-data")

	// opencode.json was replaced.
	assertFileContent(t, filepath.Join(dataDir, fileOpencodeJSON), `{"restored":true}`)

	// plans/ was replaced (existing.md removed, plan-backup.md present).
	if _, err := os.Stat(filepath.Join(dataDir, "plans", "existing.md")); !os.IsNotExist(err) {
		t.Error("existing.md should have been removed in full restore")
	}
	assertFileContent(t, filepath.Join(dataDir, "plans", testPlanBackupMD), "# Backup Plan")

	// skills/ replaced.
	if _, err := os.Stat(filepath.Join(dataDir, "skills", "local-skill")); !os.IsNotExist(err) {
		t.Error("local-skill should have been removed in full restore")
	}
	assertFileContent(t, filepath.Join(dataDir, "skills", testSkillBackupDir, testIndexMD), "skill")
}

// ─── Restore Selective with plans, skills, config ───────────────────────────

func TestService_Restore_Selective_PlansSkillsConfig(t *testing.T) {
	svc, _, _, _, archiver := makeSUT(t)
	archiver.extractFull = true

	dataDir := svc.dataDir
	// Create local plans data to test that MergeDir doesn't overwrite.
	os.MkdirAll(filepath.Join(dataDir, "plans"), 0o755) //nolint:errcheck,gosec // test setup
	writeTestFile(t, filepath.Join(dataDir, "plans", testPlanBackupMD), "# Local Plan")

	err := svc.Restore(context.Background(), RestoreRequest{
		BackupID:   "id",
		Mode:       RestoreModeSelective,
		Categories: []Category{CategoryPlans, CategorySkills, CategoryConfig},
	}, nil)
	if err != nil {
		t.Fatalf(errRestoreSelective, err)
	}

	// plan-backup.md already existed locally — MergeDir should preserve it.
	assertFileContent(t, filepath.Join(dataDir, "plans", testPlanBackupMD), "# Local Plan")

	// skills/ novo copiado.
	assertFileContent(t, filepath.Join(dataDir, "skills", testSkillBackupDir, testIndexMD), "skill")

	// config restaurado.
	assertFileContent(t, filepath.Join(dataDir, fileOpencodeJSON), `{"restored":true}`)
}

func TestService_Restore_Selective_EmptyCategories(t *testing.T) {
	svc, _, _, _, _ := makeSUT(t)

	// Empty categories → noop.
	err := svc.Restore(context.Background(), RestoreRequest{
		BackupID:   "id",
		Mode:       RestoreModeSelective,
		Categories: []Category{},
	}, nil)
	if err != nil {
		t.Fatalf("Restore com categorias vazias: %v", err)
	}
}

func TestService_Restore_ExtractError(t *testing.T) {
	svc, _, _, _, archiver := makeSUT(t)
	archiver.extractErr = errors.New("corrupted archive")

	err := svc.Restore(context.Background(), RestoreRequest{
		BackupID: "id",
		Mode:     RestoreModeFull,
	}, nil)
	if err == nil {
		t.Fatal("Restore should fail with extract error")
	}
}

func TestService_Create_ArchiveError(t *testing.T) {
	svc, _, _, _, archiver := makeSUT(t)
	archiver.createErr = errors.New("disk full")

	_, err := svc.Create(context.Background(), nil)
	if err == nil {
		t.Fatal("Create should fail with archive error")
	}
	if svc.Status().Phase != phaseError {
		t.Error("status should be 'error'")
	}
}

func TestService_Create_ListErrorForRetention(t *testing.T) {
	svc, storage, _, _, _ := makeSUT(t)
	storage.listErr = errors.New("network error")

	// Should succeed even with list error (retention is best-effort).
	result, err := svc.Create(context.Background(), nil)
	if err != nil {
		t.Fatalf("Create should not fail with list error: %v", err)
	}
	if result.Cleaned != 0 {
		t.Errorf("cleaned: got %d, want 0 (list falhou)", result.Cleaned)
	}
}

func TestService_Restore_Full_WithProgress(t *testing.T) {
	svc, _, _, _, archiver := makeSUT(t)
	archiver.extractFull = true

	var phases []string
	progress := func(phase string, _ float64, _ string) {
		phases = append(phases, phase)
	}

	err := svc.Restore(context.Background(), RestoreRequest{
		BackupID: "id",
		Mode:     RestoreModeFull,
	}, progress)
	if err != nil {
		t.Fatalf("Restore: %v", err)
	}

	if len(phases) < 4 {
		t.Errorf("expected at least 4 phases de progresso, got %d", len(phases))
	}
	if phases[0] != "downloading" {
		t.Errorf("first phase: got %q, want 'downloading'", phases[0])
	}
	if phases[len(phases)-1] != "done" {
		t.Errorf("last phase: got %q, want 'done'", phases[len(phases)-1])
	}
}

func TestService_Restore_DownloadError(t *testing.T) {
	svc, storage, _, _, _ := makeSUT(t)
	storage.downloadErr = errors.New("network timeout")

	err := svc.Restore(context.Background(), RestoreRequest{
		BackupID: "id",
		Mode:     RestoreModeFull,
	}, nil)
	if err == nil {
		t.Fatal("Restore should fail with download error")
	}
	if svc.Status().Phase != phaseError {
		t.Errorf(errStatusWantError, svc.Status().Phase)
	}
}

func TestService_Create_UploadError(t *testing.T) {
	svc, storage, _, _, _ := makeSUT(t)
	storage.uploadErr = errors.New("quota exceeded")

	_, err := svc.Create(context.Background(), nil)
	if err == nil {
		t.Fatal("Create should fail with upload error")
	}
	if svc.Status().Phase != phaseError {
		t.Errorf(errStatusWantError, svc.Status().Phase)
	}
}

func TestService_Create_ManifestError(t *testing.T) {
	svc, _, _, _, archiver := makeSUT(t)

	// Faz BuildManifest retornar erro.
	archiver.buildManifestErr = errors.New("manifest build failed")

	_, err := svc.Create(context.Background(), nil)
	if err == nil {
		t.Fatal("Create should fail with manifest error")
	}
}

func TestService_Restore_LoadManifestError(t *testing.T) {
	svc, _, _, _, archiver := makeSUT(t)
	archiver.skipManifest = true

	err := svc.Restore(context.Background(), RestoreRequest{
		BackupID: "id",
		Mode:     RestoreModeFull,
	}, nil)
	if err == nil {
		t.Fatal("Restore should fail without manifest")
	}
}

func TestService_Restore_Selective_WithProgress(t *testing.T) {
	svc, _, _, _, archiver := makeSUT(t)
	archiver.extractFull = true

	var phases []string
	err := svc.Restore(context.Background(), RestoreRequest{
		BackupID:   "id",
		Mode:       RestoreModeSelective,
		Categories: []Category{CategoryPlans, CategoryConfig},
	}, func(phase string, _ float64, _ string) {
		phases = append(phases, phase)
	})
	if err != nil {
		t.Fatalf(errRestoreSelective, err)
	}
	if phases[len(phases)-1] != "done" {
		t.Errorf("last phase: got %q, want 'done'", phases[len(phases)-1])
	}
}

// ─── Auto-Backup Tests ────────────────────────────────────────────────────

func TestService_StartAutoBackup_StopAutoBackup(t *testing.T) {
	svc, _, _, _, _ := makeSUT(t)

	svc.StartAutoBackup(func() bool { return false })
	// Goroutine starts immediately — StopAutoBackup cancels the context.
	svc.StopAutoBackup()
}

func TestService_StopAutoBackup_Idempotent(t *testing.T) {
	svc, _, _, _, _ := makeSUT(t)
	svc.StopAutoBackup()
	svc.StopAutoBackup()
}

func TestService_StartAutoBackup_ReplacesExisting(t *testing.T) {
	svc, _, _, _, _ := makeSUT(t)
	svc.StartAutoBackup(func() bool { return false })
	svc.StartAutoBackup(func() bool { return false })
	svc.StopAutoBackup()
}

func TestService_TryAutoBackup_SkipsWhenCanRunFalse(t *testing.T) {
	svc, storage, _, _, _ := makeSUT(t)
	svc.mu.Lock()
	svc.autoCheck = func() bool { return false }
	svc.mu.Unlock()

	svc.tryAutoBackup(context.Background())
	if len(storage.uploads) != 0 {
		t.Error("backup should not have been created")
	}
}

func TestService_TryAutoBackup_SkipsWhenRecentBackupExists(t *testing.T) {
	svc, storage, _, _, _ := makeSUT(t)
	storage.entries = []BackupEntry{
		makeEntry("recent", time.Now().Format(time.DateOnly), time.Now().Add(-5*time.Minute)),
	}
	svc.mu.Lock()
	svc.autoCheck = func() bool { return true }
	svc.mu.Unlock()

	svc.tryAutoBackup(context.Background())
	if len(storage.uploads) != 0 {
		t.Error("backup should not have been created (recent backup exists)")
	}
}

func TestService_TryAutoBackup_RunsWhenOldBackup(t *testing.T) {
	svc, storage, _, _, _ := makeSUT(t)
	storage.entries = []BackupEntry{
		makeEntry("old", time.Now().Format(time.DateOnly), time.Now().Add(-2*time.Hour)),
	}
	svc.mu.Lock()
	svc.autoCheck = func() bool { return true }
	svc.mu.Unlock()

	svc.tryAutoBackup(context.Background())
	if len(storage.uploads) != 1 {
		t.Errorf("expected 1 upload, got %d", len(storage.uploads))
	}
}

func TestService_TryAutoBackup_RunsWhenNoBackups(t *testing.T) {
	svc, storage, _, _, _ := makeSUT(t)
	storage.entries = []BackupEntry{}
	svc.mu.Lock()
	svc.autoCheck = func() bool { return true }
	svc.mu.Unlock()

	svc.tryAutoBackup(context.Background())
	if len(storage.uploads) != 1 {
		t.Errorf("expected 1 upload (first backup), got %d", len(storage.uploads))
	}
}

func TestService_TryAutoBackup_ListError(t *testing.T) {
	svc, storage, _, _, _ := makeSUT(t)
	storage.listErr = errors.New("network error")
	svc.mu.Lock()
	svc.autoCheck = func() bool { return true }
	svc.mu.Unlock()

	svc.tryAutoBackup(context.Background())
	if len(storage.uploads) != 0 {
		t.Error("should not upload when list fails")
	}
}

func TestService_TryAutoBackup_NilCheck(t *testing.T) {
	svc, _, _, _, _ := makeSUT(t)
	svc.tryAutoBackup(context.Background())
}

package backup

import (
	"context"
	"io"
)

// ─── Port Interfaces (defined at consumer side, ISP) ───────────────────────

// CloudStorage abstracts remote file storage operations.
// Implemented by DriveStorage (Google Drive) and mocks in tests.
type CloudStorage interface {
	Upload(ctx context.Context, filename string, data io.Reader, size int64, metadata map[string]string) (id string, err error)
	Download(ctx context.Context, fileID string) (io.ReadCloser, error)
	List(ctx context.Context) ([]BackupEntry, error)
	Delete(ctx context.Context, fileID string) error
	// HasScope performs a lightweight check to verify the OAuth token
	// has the required scope (e.g. drive.appdata). Returns false when
	// the API responds with 403/401, true on success.
	HasScope(ctx context.Context) bool
}

// DataExporter exports local data for backup creation.
type DataExporter interface {
	ExportDB(ctx context.Context, destPath string) error
	CollectStats(ctx context.Context) (*ManifestStats, error)
	HasData() bool
}

// DataMerger imports backup data into the local database.
// Uses INSERT OR IGNORE — existing records are never overwritten.
type DataMerger interface {
	MergeFrom(ctx context.Context, backupDBPath string, categories map[Category]bool) error
}

// Archiver creates and extracts compressed archives.
type Archiver interface {
	CreateArchive(sourceDir, destPath string) error
	ExtractArchive(archivePath, destDir string) error
	BuildManifest(dir string, stats *ManifestStats) (*Manifest, error)
	ValidateManifest(dir string, manifest *Manifest) error
}

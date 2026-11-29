// Package backup implements Google Drive backup and restore for Shadow user data.
//
// Architecture (Clean / Ports & Adapters):
//
//   - Service orchestrates backup/restore using injected interfaces
//   - CloudStorage: port for remote file storage (Google Drive adapter)
//   - DataExporter: port for extracting local DB snapshots
//   - DataMerger: port for importing backup data into local DB
//   - Archiver: port for creating/extracting compressed archives
//
// Retention: rolling 4 days — one backup per day, newest wins.
// Restore modes: full replace, selective merge (INSERT OR IGNORE), skip.
package backup

import "time"

// ─── Restore Modes ─────────────────────────────────────────────────────────

// RestoreMode defines how a backup restore should be applied.
type RestoreMode string

const (
	RestoreModeFull      RestoreMode = "full"      // Replace all local data.
	RestoreModeSelective RestoreMode = "selective"  // Merge: INSERT OR IGNORE.
	RestoreModeSkip      RestoreMode = "skip"       // No-op.
)

// ─── Categories ────────────────────────────────────────────────────────────

// Category represents a selectable data category for selective restore.
type Category string

const (
	CategoryAgents   Category = "agents"
	CategorySessions Category = "sessions" // includes messages, parts, todos
	CategoryMemories Category = "memories"
	CategoryPlans     Category = "plans"
	CategorySkills    Category = "skills"
	CategoryConfig    Category = "config"     // opencode.json, flag-overrides.json
	CategoryWorkflows Category = "workflows"  // workflow.db
	CategoryPlugins   Category = "plugins"    // plugins/ directory
)

// AllCategories lists every selectable category.
var AllCategories = []Category{
	CategoryAgents,
	CategorySessions,
	CategoryMemories,
	CategoryPlans,
	CategorySkills,
	CategoryWorkflows,
	CategoryPlugins,
	CategoryConfig,
}

// ─── Manifest ──────────────────────────────────────────────────────────────

// Manifest describes the contents of a backup archive.
// Stored as manifest.json inside the tar.gz.
type Manifest struct {
	Version   string         `json:"version"`
	CreatedAt time.Time      `json:"createdAt"`
	App       string         `json:"app"`
	Files     []ManifestFile `json:"files"`
	Stats     ManifestStats  `json:"stats"`
}

// ManifestFile describes a single file inside the archive.
type ManifestFile struct {
	Path     string `json:"path"`     // relative path (e.g. "shadow.db")
	Size     int64  `json:"size"`     // uncompressed bytes
	Checksum string `json:"checksum"` // SHA-256 hex
}

// ManifestStats holds aggregate counts for the restore UI.
type ManifestStats struct {
	Sessions  int `json:"sessions"`
	Messages  int `json:"messages"`
	Agents    int `json:"agents"`
	Memories  int `json:"memories"`
	Plans     int `json:"plans"`
	Skills    int `json:"skills"`
	Workflows int `json:"workflows"`
	Plugins   int `json:"plugins"`
}

// ─── Backup Entry ──────────────────────────────────────────────────────────

// BackupEntry represents a backup stored in remote CloudStorage.
type BackupEntry struct {
	ID        string         `json:"id"`
	Name      string         `json:"name"`
	Size      int64          `json:"size"`
	CreatedAt time.Time      `json:"createdAt"`
	Day       string         `json:"day"` // YYYY-MM-DD for retention grouping
	Stats     *ManifestStats `json:"stats,omitempty"`
}

// ─── Status ────────────────────────────────────────────────────────────────

// BackupStatus represents the current state of a backup or restore operation.
type BackupStatus struct {
	Phase    string  `json:"phase"`             // idle, exporting, compressing, uploading, downloading, restoring, cleaning, done, error
	Progress float64 `json:"progress"`          // 0.0 – 1.0
	Message  string  `json:"message,omitempty"`
	Error    string  `json:"error,omitempty"`
}

// ─── Request / Response ────────────────────────────────────────────────────

// RestoreRequest is the body for POST /backup/restore.
type RestoreRequest struct {
	BackupID   string      `json:"backupId"`
	Mode       RestoreMode `json:"mode"`
	Categories []Category  `json:"categories,omitempty"` // selective only
}

// CreateResponse is the body returned by POST /backup/create.
type CreateResponse struct {
	Entry   BackupEntry `json:"entry"`
	Cleaned int         `json:"cleaned"` // backups deleted by retention
}

// ─── Callback ──────────────────────────────────────────────────────────────

// ProgressCallback reports progress during long operations.
type ProgressCallback func(phase string, progress float64, message string)

// ─── Constants ─────────────────────────────────────────────────────────────

const (
	// RetentionDays is the number of days to keep (today + 3 previous).
	RetentionDays = 4

	// FormatVersion is the current backup manifest format version.
	FormatVersion = "1"
)

package backup

import (
	"archive/tar"
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// ─── Injection hooks (overridable in tests) ────────────────────────────────

var (
	osOpen     = os.Open
	osCreate   = func(name string) (*os.File, error) { return os.OpenFile(name, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600) } //nolint:gosec // path is constructed internally
	osMkdirAll = os.MkdirAll
	osReadDir   = os.ReadDir
	osReadFile  = os.ReadFile
	osWriteFile = os.WriteFile
	osStat      = os.Stat

	jsonMarshal = json.MarshalIndent
)

// TarGzArchiver implements archive creation, extraction, and manifest operations
// using tar.gz format with SHA-256 checksums.
type TarGzArchiver struct{}

// NewTarGzArchiver returns a new TarGzArchiver.
func NewTarGzArchiver() *TarGzArchiver {
	return &TarGzArchiver{}
}

// ─── Archive Creation ──────────────────────────────────────────────────────

// CreateArchive creates a tar.gz from all files in sourceDir (excluding destPath itself).
func (a *TarGzArchiver) CreateArchive(sourceDir, destPath string) error { //nolint:gocognit // inherent complexity of tar.gz creation
	outFile, err := os.OpenFile(destPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600) //nolint:gosec // destPath is constructed internally
	if err != nil {
		return fmt.Errorf("archiver: create %s: %w", destPath, err)
	}
	defer func() { _ = outFile.Close() }()

	gw := gzip.NewWriter(outFile)
	defer func() { _ = gw.Close() }()

	tw := tar.NewWriter(gw)
	defer func() { _ = tw.Close() }()

	return filepath.Walk(sourceDir, func(path string, info os.FileInfo, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if path == destPath {
			return nil
		}

		relPath, err := filepath.Rel(sourceDir, path)
		if err != nil {
			return err
		}
		if relPath == "." {
			return nil
		}

		header, err := tar.FileInfoHeader(info, "")
		if err != nil {
			return err
		}
		header.Name = relPath

		if err := tw.WriteHeader(header); err != nil {
			return err
		}

		if info.IsDir() {
			return nil
		}

		return addFileToTar(tw, path)
	})
}

// addFileToTar opens a file and copies its contents into the tar writer.
func addFileToTar(tw *tar.Writer, path string) error {
	f, err := os.Open(path) //nolint:gosec // path comes from filepath.Walk on a trusted sourceDir
	if err != nil {
		return err
	}
	defer func() { _ = f.Close() }()

	_, err = io.Copy(tw, f)
	return err
}

// ─── Archive Extraction ────────────────────────────────────────────────────

// ExtractArchive extracts a tar.gz into destDir.
// Validates against path traversal attacks.
func (a *TarGzArchiver) ExtractArchive(archivePath, destDir string) error { //nolint:gocognit // inherent complexity of tar.gz extraction
	f, err := osOpen(archivePath)
	if err != nil {
		return fmt.Errorf("archiver: open %s: %w", archivePath, err)
	}
	defer func() { _ = f.Close() }()

	gr, err := gzip.NewReader(f)
	if err != nil {
		return fmt.Errorf("archiver: gzip reader: %w", err)
	}
	defer func() { _ = gr.Close() }()

	cleanDest := filepath.Clean(destDir) + string(os.PathSeparator)
	tr := tar.NewReader(gr)

	for {
		header, err := tr.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			return fmt.Errorf("archiver: tar next: %w", err)
		}

		target := filepath.Join(destDir, header.Name) //nolint:gosec // path traversal is validated below
		if !strings.HasPrefix(filepath.Clean(target), cleanDest) {
			return fmt.Errorf("archiver: illegal path in archive: %s", header.Name)
		}

		if err := extractEntry(tr, header, target); err != nil {
			return err
		}
	}

	return nil
}

// extractEntry handles extraction of a single tar entry (directory or regular file).
func extractEntry(tr *tar.Reader, header *tar.Header, target string) error {
	switch header.Typeflag {
	case tar.TypeDir:
		if err := osMkdirAll(target, 0o750); err != nil {
			return err
		}
	case tar.TypeReg:
		if err := osMkdirAll(filepath.Dir(target), 0o750); err != nil {
			return err
		}
		if err := extractRegularFile(tr, target); err != nil {
			return err
		}
	}
	return nil
}

// maxExtractSize is the maximum size of a single file during extraction (1 GiB).
// Prevents decompression bombs from exhausting disk space.
const maxExtractSize = 1 << 30

// extractRegularFile writes a tar reader's current entry to a file.
// Limits extracted file size to maxExtractSize to mitigate decompression bombs.
func extractRegularFile(tr *tar.Reader, target string) error {
	out, err := osCreate(target)
	if err != nil {
		return err
	}
	limited := io.LimitReader(tr, maxExtractSize)
	if _, cpErr := io.Copy(out, limited); cpErr != nil {
		_ = out.Close()
		return cpErr
	}
	return out.Close()
}

// ─── Manifest ──────────────────────────────────────────────────────────────

// BuildManifest scans dir and produces a Manifest with SHA-256 checksums.
// Skips files named "backup.tar.gz" (the archive itself).
func (a *TarGzArchiver) BuildManifest(dir string, stats *ManifestStats) (*Manifest, error) {
	m := &Manifest{
		Version:   FormatVersion,
		CreatedAt: time.Now().UTC(),
		App:       "shadow",
		Stats:     *stats,
	}

	err := filepath.Walk(dir, func(path string, info os.FileInfo, walkErr error) error {
		if walkErr != nil || info.IsDir() {
			return walkErr
		}

		relPath, err := filepath.Rel(dir, path)
		if err != nil {
			return err
		}
		if relPath == "backup.tar.gz" {
			return nil
		}

		checksum, err := SHA256File(path)
		if err != nil {
			return fmt.Errorf("archiver: checksum %s: %w", relPath, err)
		}

		m.Files = append(m.Files, ManifestFile{
			Path:     relPath,
			Size:     info.Size(),
			Checksum: checksum,
		})
		return nil
	})

	return m, err
}

// ValidateManifest verifies that every file in the manifest exists in dir
// and its SHA-256 matches.
func (a *TarGzArchiver) ValidateManifest(dir string, manifest *Manifest) error {
	for _, f := range manifest.Files {
		path := filepath.Join(dir, f.Path)
		if _, err := os.Stat(path); os.IsNotExist(err) {
			return fmt.Errorf("archiver: missing file: %s", f.Path)
		}

		checksum, err := SHA256File(path)
		if err != nil {
			return fmt.Errorf("archiver: checksum %s: %w", f.Path, err)
		}
		if checksum != f.Checksum {
			return fmt.Errorf("archiver: checksum mismatch for %s: want %s, got %s", f.Path, f.Checksum, checksum)
		}
	}
	return nil
}

// WriteManifest serializes manifest as JSON and writes it to dir/manifest.json.
func WriteManifest(dir string, m *Manifest) error {
	data, err := jsonMarshal(m, "", "  ")
	if err != nil {
		return fmt.Errorf("archiver: marshal manifest: %w", err)
	}
	return osWriteFile(filepath.Join(dir, "manifest.json"), data, 0o600)
}

// LoadManifest reads and parses manifest.json from dir.
func LoadManifest(dir string) (*Manifest, error) {
	data, err := osReadFile(filepath.Join(dir, "manifest.json"))
	if err != nil {
		return nil, fmt.Errorf("archiver: read manifest: %w", err)
	}
	var m Manifest
	if err := json.Unmarshal(data, &m); err != nil {
		return nil, fmt.Errorf("archiver: parse manifest: %w", err)
	}
	return &m, nil
}

// ─── Checksum ──────────────────────────────────────────────────────────────

// SHA256File computes the SHA-256 hex digest of a file.
func SHA256File(path string) (string, error) {
	f, err := osOpen(path)
	if err != nil {
		return "", err
	}
	defer func() { _ = f.Close() }()

	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

// ─── Filesystem Helpers ────────────────────────────────────────────────────

// CopyFile copies src to dst, creating parent directories as needed.
func CopyFile(src, dst string) error {
	in, err := osOpen(src)
	if err != nil {
		return err
	}
	defer func() { _ = in.Close() }()

	if err := osMkdirAll(filepath.Dir(dst), 0o750); err != nil {
		return err
	}

	out, err := osCreate(dst)
	if err != nil {
		return err
	}
	defer func() { _ = out.Close() }()

	_, err = io.Copy(out, in)
	return err
}

// CopyFileIfExists copies src to dst if src exists. Logs warnings on failure.
func CopyFileIfExists(src, dst string) {
	if _, err := osStat(src); err == nil {
		if err := CopyFile(src, dst); err != nil {
			slog.Warn("archiver: copy file failed", "src", src, "err", err)
		}
	}
}

// CopyDir recursively copies src directory to dst.
func CopyDir(src, dst string) error {
	return filepath.Walk(src, func(path string, info os.FileInfo, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		relPath, err := filepath.Rel(src, path)
		if err != nil {
			return err
		}
		target := filepath.Join(dst, relPath)
		if info.IsDir() {
			return os.MkdirAll(target, 0o750)
		}
		return CopyFile(path, target)
	})
}

// CopyDirIfExists copies src to dst if src exists. Returns file count.
func CopyDirIfExists(src, dst string) int {
	if _, err := os.Stat(src); err != nil {
		return 0
	}
	count := 0
	_ = filepath.Walk(src, func(_ string, info os.FileInfo, err error) error {
		if err != nil || info.IsDir() {
			return err
		}
		count++
		return nil
	})
	if err := CopyDir(src, dst); err != nil {
		slog.Warn("archiver: copy dir failed", "src", src, "err", err)
	}
	return count
}

// CountDirs returns the number of direct subdirectories in path.
func CountDirs(path string) int {
	entries, err := os.ReadDir(path)
	if err != nil {
		return 0
	}
	count := 0
	for _, e := range entries {
		if e.IsDir() {
			count++
		}
	}
	return count
}

// MergeDir copies entries from src to dst, skipping those that already exist in dst.
func MergeDir(src, dst string) {
	if _, err := osStat(src); err != nil {
		return
	}
	entries, err := osReadDir(src)
	if err != nil {
		slog.Warn("archiver: read dir failed", "src", src, "err", err)
		return
	}
	if mkErr := osMkdirAll(dst, 0o750); mkErr != nil {
		slog.Warn("archiver: create dir failed", "dst", dst, "err", mkErr)
		return
	}
	for _, entry := range entries {
		dstPath := filepath.Join(dst, entry.Name())
		if _, err := osStat(dstPath); err == nil {
			continue // already exists locally — skip
		}
		srcPath := filepath.Join(src, entry.Name())
		if entry.IsDir() {
			if err := CopyDir(srcPath, dstPath); err != nil {
				slog.Warn("archiver: merge dir failed", "src", srcPath, "err", err)
			}
		} else {
			if err := CopyFile(srcPath, dstPath); err != nil {
				slog.Warn("archiver: merge file failed", "src", srcPath, "err", err)
			}
		}
	}
}

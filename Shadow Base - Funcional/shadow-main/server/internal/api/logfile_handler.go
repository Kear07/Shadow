package api

import (
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"sync"

	"gopkg.in/natefinch/lumberjack.v2"
)

// LogFileWriter is a switchable io.Writer that persists logs to a rotating
// file via lumberjack. By default, logging to file is ENABLED — the user
// can opt out at runtime via the HTTP API (Settings → Advanced).
//
// When enabled: output goes to both stderr (Electron captures via pipe) and
// the rotating log file on disk.
// When disabled: output goes to stderr only.
//
// Rotation policy (lumberjack defaults applied here):
//   - MaxSize:    10 MB per file (then rotates)
//   - MaxAge:     7 days (old files deleted)
//   - MaxBackups: 10 files kept
//   - Compress:   false (easier to read/debug without gunzip)
//
// Thread-safe — can be toggled from an HTTP handler while slog writes concurrently.
type LogFileWriter struct {
	mu      sync.RWMutex
	lj      *lumberjack.Logger
	multi   io.Writer // stderr + lumberjack
	enabled bool
}

// NewLogFileWriter creates a new writer and immediately enables file logging.
// The log file is created in logDir/logs/ghost-server.log with rotation.
// If the logs directory cannot be created, the writer still works — stderr
// always receives output, and file errors are silently ignored.
func NewLogFileWriter(logDir string) *LogFileWriter {
	logsDir := filepath.Join(logDir, "logs")
	_ = os.MkdirAll(logsDir, 0o755) // best-effort

	logPath := filepath.Join(logsDir, "ghost-server.log")

	lj := &lumberjack.Logger{
		Filename:   logPath,
		MaxSize:    10, // MB
		MaxAge:     7,  // days
		MaxBackups: 10,
		LocalTime:  true,
		Compress:   false,
	}

	w := &LogFileWriter{
		lj:      lj,
		multi:   io.MultiWriter(os.Stderr, &safeFileWriter{lj: lj}),
		enabled: true,
	}

	os.Stderr.WriteString("[logfile] enabled: " + logPath + "\n")
	return w
}

// safeFileWriter wraps lumberjack so that file write errors (permission denied,
// disk full) are silently ignored — stderr output is never lost because of a
// file problem. This keeps the documented "graceful fallback" contract.
type safeFileWriter struct {
	lj *lumberjack.Logger
}

func (s *safeFileWriter) Write(p []byte) (int, error) {
	_, _ = s.lj.Write(p) // best-effort file write
	return len(p), nil   // always report success to io.MultiWriter
}

// Write implements io.Writer. Always writes to stderr. When enabled, also writes to the log file.
func (w *LogFileWriter) Write(p []byte) (n int, err error) {
	w.mu.RLock()
	defer w.mu.RUnlock()

	if w.enabled && w.multi != nil {
		return w.multi.Write(p)
	}
	return os.Stderr.Write(p)
}

// SetEnabled enables or disables the log file at runtime.
// NOTE: Logs about enable/disable are written directly to stderr (not via slog)
// because slog writes through this same LogFileWriter, which would deadlock.
func (w *LogFileWriter) SetEnabled(enabled bool) error {
	w.mu.Lock()
	defer w.mu.Unlock()

	if enabled == w.enabled {
		return nil // no change
	}

	if enabled {
		// Re-enable: lumberjack handles file open/create internally on next Write.
		w.multi = io.MultiWriter(os.Stderr, &safeFileWriter{lj: w.lj})
		w.enabled = true
		os.Stderr.WriteString("[logfile] enabled: " + w.lj.Filename + "\n")
	} else {
		w.multi = nil
		w.enabled = false
		os.Stderr.WriteString("[logfile] disabled\n")
	}
	return nil
}

// Enabled returns whether the log file is currently enabled.
func (w *LogFileWriter) Enabled() bool {
	w.mu.RLock()
	defer w.mu.RUnlock()
	return w.enabled
}

// Path returns the log file path.
func (w *LogFileWriter) Path() string {
	return w.lj.Filename
}

// Close closes the underlying lumberjack logger.
func (w *LogFileWriter) Close() {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.lj.Close()
	w.enabled = false
}

// ─── HTTP Handler ──────────────────────────────────────────────────────

// logFileResponse is the JSON shape for GET/PUT /config/log-file.
type logFileResponse struct {
	Enabled bool   `json:"enabled"`
	Path    string `json:"path"`
}

type logFileRequest struct {
	Enabled bool `json:"enabled"`
}

type errorResponse struct {
	Error string `json:"error"`
}

// handleLogFile handles GET/PUT /config/log-file.
//
//	GET  → {"enabled": bool, "path": string}
//	PUT  → body: {"enabled": bool} → toggles log file on/off
func handleLogFile(w *LogFileWriter) http.HandlerFunc {
	return func(rw http.ResponseWriter, r *http.Request) {
		switch r.Method {
		case http.MethodGet:
			writeJSON(rw, http.StatusOK, logFileResponse{
				Enabled: w.Enabled(),
				Path:    w.Path(),
			})
		case http.MethodPut:
			var body logFileRequest
			if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
				writeJSON(rw, http.StatusBadRequest, errorResponse{Error: "invalid request body"})
				return
			}
			if err := w.SetEnabled(body.Enabled); err != nil {
				writeJSON(rw, http.StatusInternalServerError, errorResponse{Error: err.Error()})
				return
			}
			writeJSON(rw, http.StatusOK, logFileResponse{
				Enabled: w.Enabled(),
				Path:    w.Path(),
			})
		default:
			writeJSON(rw, http.StatusMethodNotAllowed, errorResponse{Error: "method not allowed"})
		}
	}
}

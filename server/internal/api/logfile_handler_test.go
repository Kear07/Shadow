package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestLogFileWriter_StartsEnabled(t *testing.T) {
	w := NewLogFileWriter(t.TempDir())
	defer w.Close()
	if !w.Enabled() {
		t.Error("expected enabled by default")
	}
}

func TestLogFileWriter_WritesToFile(t *testing.T) {
	dir := t.TempDir()
	w := NewLogFileWriter(dir)
	defer w.Close()

	msg := "test log message\n"
	n, err := w.Write([]byte(msg))
	if err != nil || n != len(msg) {
		t.Errorf("Write() = (%d, %v), want (%d, nil)", n, err, len(msg))
	}

	// Check file exists in logs/ subdir and has content
	logPath := filepath.Join(dir, "logs", "ghost-server.log")
	data, err := os.ReadFile(logPath)
	if err != nil {
		t.Fatal("log file not created:", err)
	}
	if !strings.Contains(string(data), "test log message") {
		t.Errorf("log file content = %q, want to contain 'test log message'", data)
	}
}

func TestLogFileWriter_Disable(t *testing.T) {
	dir := t.TempDir()
	w := NewLogFileWriter(dir)
	defer w.Close()

	// Write while enabled
	if _, err := w.Write([]byte("before disable\n")); err != nil {
		t.Fatal("write failed:", err)
	}

	logPath := filepath.Join(dir, "logs", "ghost-server.log")
	dataBefore, err := os.ReadFile(logPath)
	if err != nil {
		t.Fatal("read log before disable:", err)
	}

	// Disable
	if err := w.SetEnabled(false); err != nil {
		t.Fatal("disable failed:", err)
	}
	if w.Enabled() {
		t.Error("expected disabled after SetEnabled(false)")
	}

	// Write after disable — should only go to stderr, not file
	if _, err := w.Write([]byte("after disable\n")); err != nil {
		t.Fatal("write after disable failed:", err)
	}
	dataAfter, err := os.ReadFile(logPath)
	if err != nil {
		t.Fatal("read log after disable:", err)
	}
	if len(dataAfter) > len(dataBefore) {
		t.Error("log file grew after disable — should not write when disabled")
	}

	// Re-enable
	if err := w.SetEnabled(true); err != nil {
		t.Fatal("re-enable failed:", err)
	}
	if !w.Enabled() {
		t.Error("expected enabled after SetEnabled(true)")
	}
	if _, err := w.Write([]byte("after re-enable\n")); err != nil {
		t.Fatal("write after re-enable failed:", err)
	}
	dataRe, err := os.ReadFile(logPath)
	if err != nil {
		t.Fatal("read log after re-enable:", err)
	}
	if !strings.Contains(string(dataRe), "after re-enable") {
		t.Error("expected 'after re-enable' in log after re-enabling")
	}
}

func TestLogFileWriter_DoubleEnable(t *testing.T) {
	w := NewLogFileWriter(t.TempDir())
	defer w.Close()
	// Already enabled by default, second enable should be a no-op
	if err := w.SetEnabled(true); err != nil {
		t.Fatal(err)
	}
	if !w.Enabled() {
		t.Error("expected still enabled")
	}
}

func TestLogFileWriter_Close(t *testing.T) {
	w := NewLogFileWriter(t.TempDir())
	w.Close()
	if w.Enabled() {
		t.Error("expected disabled after Close")
	}
}

func TestLogFileWriter_PathIncludesLogsSubdir(t *testing.T) {
	dir := t.TempDir()
	w := NewLogFileWriter(dir)
	defer w.Close()
	expected := filepath.Join(dir, "logs", "ghost-server.log")
	if w.Path() != expected {
		t.Errorf("Path() = %q, want %q", w.Path(), expected)
	}
}

func TestLogFileWriter_LogsDirCreated(t *testing.T) {
	dir := t.TempDir()
	w := NewLogFileWriter(dir)
	defer w.Close()
	logsDir := filepath.Join(dir, "logs")
	info, err := os.Stat(logsDir)
	if err != nil {
		t.Fatalf("logs dir not created: %v", err)
	}
	if !info.IsDir() {
		t.Error("logs path exists but is not a directory")
	}
}

func TestHandleLogFile_GET(t *testing.T) {
	w := NewLogFileWriter(t.TempDir())
	defer w.Close()

	req := httptest.NewRequest(http.MethodGet, "/config/log-file", nil)
	rec := httptest.NewRecorder()

	handleLogFile(w)(rec, req)

	if rec.Code != 200 {
		t.Errorf("GET status = %d, want 200", rec.Code)
	}

	var body logFileResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Fatal("invalid JSON response:", err)
	}
	if !body.Enabled {
		t.Error("expected enabled=true (default)")
	}
	if body.Path == "" {
		t.Error("expected path in response")
	}

	ct := rec.Header().Get("Content-Type")
	if ct != contentTypeJSON {
		t.Errorf("Content-Type = %q, want application/json", ct)
	}
}

func TestHandleLogFile_PUT_Disable(t *testing.T) {
	w := NewLogFileWriter(t.TempDir())
	defer w.Close()

	req := httptest.NewRequest(http.MethodPut, "/config/log-file",
		strings.NewReader(`{"enabled":false}`))
	req.Header.Set("Content-Type", contentTypeJSON)
	rec := httptest.NewRecorder()

	handleLogFile(w)(rec, req)

	if rec.Code != 200 {
		t.Errorf("PUT status = %d, want 200", rec.Code)
	}

	var body logFileResponse
	json.Unmarshal(rec.Body.Bytes(), &body)
	if body.Enabled {
		t.Error("expected enabled=false after PUT disable")
	}
	if w.Enabled() {
		t.Error("writer should be disabled after PUT")
	}
}

func TestHandleLogFile_PUT_ReEnable(t *testing.T) {
	w := NewLogFileWriter(t.TempDir())
	defer w.Close()
	if err := w.SetEnabled(false); err != nil {
		t.Fatal("disable failed:", err)
	}

	req := httptest.NewRequest(http.MethodPut, "/config/log-file",
		strings.NewReader(`{"enabled":true}`))
	req.Header.Set("Content-Type", contentTypeJSON)
	rec := httptest.NewRecorder()

	handleLogFile(w)(rec, req)

	if rec.Code != 200 {
		t.Errorf("PUT status = %d, want 200", rec.Code)
	}
	if !w.Enabled() {
		t.Error("writer should be enabled after PUT enabled=true")
	}
}

func TestHandleLogFile_InvalidBody(t *testing.T) {
	w := NewLogFileWriter(t.TempDir())
	defer w.Close()

	req := httptest.NewRequest(http.MethodPut, "/config/log-file",
		strings.NewReader(`not json`))
	rec := httptest.NewRecorder()

	handleLogFile(w)(rec, req)

	if rec.Code != 400 {
		t.Errorf("expected 400 for invalid body, got %d", rec.Code)
	}

	var body errorResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Error("expected valid JSON error response, got:", rec.Body.String())
	}
	if body.Error == "" {
		t.Error("expected error message in response")
	}
}

func TestHandleLogFile_MethodNotAllowed(t *testing.T) {
	w := NewLogFileWriter(t.TempDir())
	defer w.Close()

	req := httptest.NewRequest(http.MethodDelete, "/config/log-file", nil)
	rec := httptest.NewRecorder()

	handleLogFile(w)(rec, req)

	if rec.Code != 405 {
		t.Errorf("expected 405 for DELETE, got %d", rec.Code)
	}

	var body errorResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &body); err != nil {
		t.Error("expected valid JSON error response")
	}
}

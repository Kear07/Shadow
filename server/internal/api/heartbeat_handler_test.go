package api

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/kear07/ghost-server/internal/config"
	"github.com/kear07/ghost-server/internal/heartbeat"
)

// --- mock engine and hub for heartbeat handler tests ---

type hbMockEngine struct {
	reply string
	usage *config.HeartbeatUsage
}

func (m *hbMockEngine) IsActive() bool { return false }

func (m *hbMockEngine) HeartbeatPrompt(_ context.Context, _, _, _, _ string) (string, *config.HeartbeatUsage, error) {
	return m.reply, m.usage, nil
}

type hbMockHub struct{}

func (m *hbMockHub) BroadcastRaw(_ string, _ any) {}

// testHeartbeatScheduler creates a Scheduler with a temp dir, config, and optional checklist.
func testHeartbeatScheduler(t *testing.T, enabled bool, checklistContent string) *heartbeat.Scheduler {
	t.Helper()
	dir := t.TempDir()
	if checklistContent != "" {
		path := filepath.Join(dir, "HEARTBEAT.md")
		if err := os.WriteFile(path, []byte(checklistContent), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	cfg := config.HeartbeatConfig{
		Enabled:     enabled,
		Interval:    "30m",
		AckMaxChars: 300,
	}
	eng := &hbMockEngine{reply: "HEARTBEAT_OK", usage: &config.HeartbeatUsage{}}
	hub := &hbMockHub{}
	return heartbeat.New(eng, hub, dir, cfg)
}

// --- Tests ---

func TestHandleGetHeartbeatStatus(t *testing.T) {
	s := testHeartbeatScheduler(t, true, "# Heartbeat Checklist\n\n- Check logs\n- Check CI\n")
	handler := handleGetHeartbeatStatus(s)

	req := httptest.NewRequest(http.MethodGet, "/heartbeat/status", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}

	var status heartbeat.HeartbeatStatus
	if err := json.Unmarshal(rec.Body.Bytes(), &status); err != nil {
		t.Fatalf("failed to decode response: %v", err)
	}

	if !status.Enabled {
		t.Error("expected enabled=true")
	}
	if len(status.Checklist) != 2 {
		t.Errorf("expected 2 checklist items, got %d", len(status.Checklist))
	}
}

func TestHandleGetHeartbeatStatusDisabled(t *testing.T) {
	s := testHeartbeatScheduler(t, false, "")
	handler := handleGetHeartbeatStatus(s)

	req := httptest.NewRequest(http.MethodGet, "/heartbeat/status", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}

	var status heartbeat.HeartbeatStatus
	if err := json.Unmarshal(rec.Body.Bytes(), &status); err != nil {
		t.Fatalf("failed to decode response: %v", err)
	}

	if status.Enabled {
		t.Error("expected enabled=false")
	}
}

func TestHandleRunHeartbeat(t *testing.T) {
	s := testHeartbeatScheduler(t, true, "# Heartbeat Checklist\n\n- Check logs\n")
	handler := handleRunHeartbeat(s)

	req := httptest.NewRequest(http.MethodPost, "/heartbeat/run", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}

	var run heartbeat.HeartbeatRun
	if err := json.Unmarshal(rec.Body.Bytes(), &run); err != nil {
		t.Fatalf("failed to decode response: %v", err)
	}

	// With a mock engine returning "HEARTBEAT_OK", the result should be "ok"
	if run.Result != "ok" {
		t.Errorf("expected result 'ok', got %q", run.Result)
	}
}

func TestHandleRunHeartbeatDisabled(t *testing.T) {
	s := testHeartbeatScheduler(t, false, "")
	handler := handleRunHeartbeat(s)

	req := httptest.NewRequest(http.MethodPost, "/heartbeat/run", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}

	var run heartbeat.HeartbeatRun
	if err := json.Unmarshal(rec.Body.Bytes(), &run); err != nil {
		t.Fatalf("failed to decode response: %v", err)
	}

	if run.Result != "skipped" {
		t.Errorf("expected result 'skipped', got %q", run.Result)
	}
}

func TestHandleGetHeartbeatHistory(t *testing.T) {
	s := testHeartbeatScheduler(t, true, "# Heartbeat Checklist\n\n- Check logs\n")

	// Run a heartbeat to have history
	s.RunNow(context.Background())

	handler := handleGetHeartbeatHistory(s)

	t.Run("default limit", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/heartbeat/history", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d", rec.Code)
		}

		var runs []heartbeat.HeartbeatRun
		if err := json.Unmarshal(rec.Body.Bytes(), &runs); err != nil {
			t.Fatalf("failed to decode response: %v", err)
		}

		if len(runs) != 1 {
			t.Errorf("expected 1 run, got %d", len(runs))
		}
	})

	t.Run("custom limit", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/heartbeat/history?limit=5", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d", rec.Code)
		}

		var runs []heartbeat.HeartbeatRun
		if err := json.Unmarshal(rec.Body.Bytes(), &runs); err != nil {
			t.Fatalf("failed to decode response: %v", err)
		}

		if len(runs) != 1 {
			t.Errorf("expected 1 run, got %d", len(runs))
		}
	})

	t.Run("invalid limit", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/heartbeat/history?limit=abc", nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		if rec.Code != http.StatusOK {
			t.Fatalf("expected 200, got %d (invalid limit should fallback)", rec.Code)
		}
	})
}

func TestHandleGetHeartbeatHistoryEmpty(t *testing.T) {
	s := testHeartbeatScheduler(t, true, "# Heartbeat Checklist\n\n- Check logs\n")
	handler := handleGetHeartbeatHistory(s)

	req := httptest.NewRequest(http.MethodGet, "/heartbeat/history", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}

	var runs []heartbeat.HeartbeatRun
	if err := json.Unmarshal(rec.Body.Bytes(), &runs); err != nil {
		t.Fatalf("failed to decode response: %v", err)
	}

	if len(runs) != 0 {
		t.Errorf("expected 0 runs, got %d", len(runs))
	}
}

func TestHandlePutHeartbeatChecklist(t *testing.T) {
	s := testHeartbeatScheduler(t, true, "# Heartbeat Checklist\n\n- Old item\n")
	handler := handlePutHeartbeatChecklist(s)

	items := []heartbeat.ChecklistItem{
		{Text: "New item 1", Enabled: true},
		{Text: "Disabled item", Enabled: false},
	}
	body, _ := json.Marshal(items)

	req := httptest.NewRequest(http.MethodPut, "/heartbeat/checklist", bytes.NewReader(body))
	req.Header.Set("Content-Type", contentTypeJSON)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", rec.Code, rec.Body.String())
	}

	var status heartbeat.HeartbeatStatus
	if err := json.Unmarshal(rec.Body.Bytes(), &status); err != nil {
		t.Fatalf("failed to decode response: %v", err)
	}

	if len(status.Checklist) != 2 {
		t.Errorf("expected 2 checklist items, got %d", len(status.Checklist))
	}
	if status.Checklist[0].Text != "New item 1" {
		t.Errorf("expected first item text 'New item 1', got %q", status.Checklist[0].Text)
	}
	if !status.Checklist[0].Enabled {
		t.Error("expected first item to be enabled")
	}
	if status.Checklist[1].Enabled {
		t.Error("expected second item to be disabled")
	}
}

func TestHandlePutHeartbeatChecklistInvalidJSON(t *testing.T) {
	s := testHeartbeatScheduler(t, true, "")
	handler := handlePutHeartbeatChecklist(s)

	req := httptest.NewRequest(http.MethodPut, "/heartbeat/checklist", bytes.NewReader([]byte("not json")))
	req.Header.Set("Content-Type", contentTypeJSON)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d", rec.Code)
	}
}

func TestHandlePutHeartbeatChecklistEmptyBody(t *testing.T) {
	s := testHeartbeatScheduler(t, true, "")
	handler := handlePutHeartbeatChecklist(s)

	req := httptest.NewRequest(http.MethodPut, "/heartbeat/checklist", bytes.NewReader([]byte("")))
	req.Header.Set("Content-Type", contentTypeJSON)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	// Empty body is not valid JSON
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d", rec.Code)
	}
}

func TestHandlePutHeartbeatChecklistEmptyArray(t *testing.T) {
	s := testHeartbeatScheduler(t, true, "# Heartbeat Checklist\n\n- Old item\n")
	handler := handlePutHeartbeatChecklist(s)

	body, _ := json.Marshal([]heartbeat.ChecklistItem{})

	req := httptest.NewRequest(http.MethodPut, "/heartbeat/checklist", bytes.NewReader(body))
	req.Header.Set("Content-Type", contentTypeJSON)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d", rec.Code)
	}

	var status heartbeat.HeartbeatStatus
	if err := json.Unmarshal(rec.Body.Bytes(), &status); err != nil {
		t.Fatalf("failed to decode response: %v", err)
	}

	if len(status.Checklist) != 0 {
		t.Errorf("expected 0 items after clearing, got %d", len(status.Checklist))
	}
}

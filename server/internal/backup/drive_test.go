package backup

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

const (
	testApplicationJSON = "application/json"
	testArchiveNameB    = "b.tar.gz"
	testDayDate         = "2026-04-06"
)

// newTestDriveStorage creates a DriveStorage pointing to httptest server URLs.
func newTestDriveStorage(t *testing.T, handler http.Handler) *DriveStorage {
	t.Helper()
	srv := httptest.NewServer(handler)
	t.Cleanup(srv.Close)

	ds := NewDriveStorage(srv.Client(), &staticTokenSource{token: "test-token"})
	ds.filesURL = srv.URL
	ds.uploadURL = srv.URL
	return ds
}

// ─── Upload ────────────────────────────────────────────────────────────────

func TestDriveStorage_Upload_HappyPath(t *testing.T) {
	ds := newTestDriveStorage(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			t.Errorf("esperava POST, got %s", r.Method)
		}
		if !strings.Contains(r.Header.Get("Authorization"), "Bearer test-token") {
			t.Error("esperava Authorization Bearer")
		}
		w.Header().Set(headerContentType, testApplicationJSON)
		json.NewEncoder(w).Encode(driveFile{ID: "up-1", Name: testArchiveNameB}) //nolint:errcheck // test handler
	}))

	id, err := ds.Upload(context.Background(), testArchiveNameB, strings.NewReader("data"), 4, map[string]string{"day": testDayDate})
	if err != nil {
		t.Fatalf("Upload: %v", err)
	}
	if id != "up-1" {
		t.Errorf("id: got %q, want 'up-1'", id)
	}
}

func TestDriveStorage_Upload_HTTPError(t *testing.T) {
	ds := newTestDriveStorage(t, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, "quota exceeded", http.StatusForbidden)
	}))

	_, err := ds.Upload(context.Background(), "f", strings.NewReader("d"), 1, nil)
	if err == nil {
		t.Fatal("Upload deveria falhar com 403")
	}
}

func TestDriveStorage_Upload_ReaderError(t *testing.T) {
	ds := newTestDriveStorage(t, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, "should not reach", http.StatusOK)
	}))

	failReader := &errReader{err: errors.New("read failed")}
	_, err := ds.Upload(context.Background(), "f", failReader, 0, nil)
	if err == nil {
		t.Fatal("Upload deveria falhar com reader error")
	}
}

type errReader struct{ err error }

func (r *errReader) Read(_ []byte) (int, error) { return 0, r.err }

func TestDriveStorage_Upload_TokenError(t *testing.T) {
	ds := NewDriveStorage(http.DefaultClient, &failingTokenSource{})
	_, err := ds.Upload(context.Background(), "f", strings.NewReader(""), 0, nil)
	if err == nil {
		t.Fatal("Upload deveria falhar com token error")
	}
}

// ─── Download ──────────────────────────────────────────────────────────────

func TestDriveStorage_Download_HappyPath(t *testing.T) {
	ds := newTestDriveStorage(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			t.Errorf("esperava GET, got %s", r.Method)
		}
		w.Write([]byte("file-content")) //nolint:errcheck // test handler
	}))

	reader, err := ds.Download(context.Background(), "file-123")
	if err != nil {
		t.Fatalf("Download: %v", err)
	}
	defer reader.Close()

	data, _ := io.ReadAll(reader)
	if string(data) != "file-content" {
		t.Errorf("content: got %q, want 'file-content'", string(data))
	}
}

func TestDriveStorage_Download_NotFound(t *testing.T) {
	ds := newTestDriveStorage(t, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNotFound)
	}))

	_, err := ds.Download(context.Background(), "missing")
	if err == nil {
		t.Fatal("Download deveria falhar com 404")
	}
}

func TestDriveStorage_Download_TokenError(t *testing.T) {
	ds := NewDriveStorage(http.DefaultClient, &failingTokenSource{})
	_, err := ds.Download(context.Background(), "id")
	if err == nil {
		t.Fatal("Download deveria falhar com token error")
	}
}

// ─── List ──────────────────────────────────────────────────────────────────

func TestDriveStorage_List_HappyPath(t *testing.T) {
	ds := newTestDriveStorage(t, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set(headerContentType, testApplicationJSON)
		json.NewEncoder(w).Encode(driveFileList{ //nolint:errcheck // test handler
			Files: []driveFile{
				{ID: "a", Name: "a.tar.gz", Size: "100", CreatedTime: "2026-04-06T10:00:00Z", Properties: map[string]string{"day": testDayDate, "sessions": "5", "messages": "20", "agents": "2", "memories": "10"}},
				{ID: "b", Name: testArchiveNameB, Size: "200", CreatedTime: "2026-04-05T10:00:00Z", Properties: map[string]string{"day": "2026-04-05"}},
			},
		})
	}))

	entries, err := ds.List(context.Background())
	if err != nil {
		t.Fatalf("List: %v", err)
	}
	if len(entries) != 2 {
		t.Fatalf("esperava 2 entries, got %d", len(entries))
	}
	if entries[0].Day != testDayDate {
		t.Errorf("entries[0].Day: got %q", entries[0].Day)
	}
	if entries[0].Stats == nil || entries[0].Stats.Sessions != 5 {
		t.Error("entries[0].Stats.Sessions deveria ser 5")
	}
	if entries[1].Stats != nil {
		t.Error("entries[1].Stats deveria ser nil")
	}
}

func TestDriveStorage_List_Pagination(t *testing.T) {
	page := 0
	ds := newTestDriveStorage(t, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set(headerContentType, testApplicationJSON)
		if page == 0 {
			page++
			json.NewEncoder(w).Encode(driveFileList{ //nolint:errcheck // test handler
				Files:         []driveFile{{ID: "p1", Name: "p1.tar.gz", Size: "10", CreatedTime: "2026-04-06T10:00:00Z"}},
				NextPageToken: "token2",
			})
		} else {
			json.NewEncoder(w).Encode(driveFileList{ //nolint:errcheck // test handler
				Files: []driveFile{{ID: "p2", Name: "p2.tar.gz", Size: "20", CreatedTime: "2026-04-05T10:00:00Z"}},
			})
		}
	}))

	entries, err := ds.List(context.Background())
	if err != nil {
		t.Fatalf("List: %v", err)
	}
	if len(entries) != 2 {
		t.Errorf("esperava 2 entries (paginado), got %d", len(entries))
	}
}

func TestDriveStorage_List_HTTPError(t *testing.T) {
	ds := newTestDriveStorage(t, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
	}))

	_, err := ds.List(context.Background())
	if err == nil {
		t.Fatal("List deveria falhar com 401")
	}
}

func TestDriveStorage_List_TokenError(t *testing.T) {
	ds := NewDriveStorage(http.DefaultClient, &failingTokenSource{})
	_, err := ds.List(context.Background())
	if err == nil {
		t.Fatal("List deveria falhar com token error")
	}
}

// ─── Delete ────────────────────────────────────────────────────────────────

func TestDriveStorage_Delete_NoContent(t *testing.T) {
	ds := newTestDriveStorage(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodDelete {
			t.Errorf("esperava DELETE, got %s", r.Method)
		}
		w.WriteHeader(http.StatusNoContent)
	}))

	if err := ds.Delete(context.Background(), "file-123"); err != nil {
		t.Fatalf("Delete: %v", err)
	}
}

func TestDriveStorage_Delete_AlreadyGone(t *testing.T) {
	ds := newTestDriveStorage(t, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNotFound)
	}))

	if err := ds.Delete(context.Background(), "gone"); err != nil {
		t.Fatalf("Delete idempotente deveria passar: %v", err)
	}
}

func TestDriveStorage_Delete_ServerError(t *testing.T) {
	ds := newTestDriveStorage(t, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
	}))

	if err := ds.Delete(context.Background(), "id"); err == nil {
		t.Fatal("Delete deveria falhar com 500")
	}
}

func TestDriveStorage_Delete_TokenError(t *testing.T) {
	ds := NewDriveStorage(http.DefaultClient, &failingTokenSource{})
	if err := ds.Delete(context.Background(), "id"); err == nil {
		t.Fatal("Delete deveria falhar com token error")
	}
}

// ─── driveFileToEntry ──────────────────────────────────────────────────────

func TestDriveFileToEntry_AllFields(t *testing.T) {
	f := driveFile{
		ID: "x", Name: testArchiveNameB, Size: "2048", CreatedTime: "2026-04-06T15:30:00Z",
		Properties: map[string]string{"day": testDayDate, "sessions": "10", "messages": "50", "agents": "3", "memories": "7"},
	}
	entry := driveFileToEntry(f)

	if entry.Size != 2048 {
		t.Errorf("size: got %d, want 2048", entry.Size)
	}
	if entry.Stats == nil || entry.Stats.Sessions != 10 || entry.Stats.Messages != 50 {
		t.Errorf("stats: %+v", entry.Stats)
	}
}

func TestDriveFileToEntry_NoStats(t *testing.T) {
	f := driveFile{ID: "y", Name: testArchiveNameB, Size: "100", CreatedTime: "bad-time", Properties: map[string]string{"day": testDayDate}}
	entry := driveFileToEntry(f)

	if entry.Stats != nil {
		t.Error("stats deveria ser nil")
	}
	if !entry.CreatedAt.IsZero() {
		t.Error("CreatedAt deveria ser zero com timestamp inválido")
	}
}

// ─── HasScope ──────────────────────────────────────────────────────────────

func TestDriveStorage_HasScope_True(t *testing.T) {
	ds := newTestDriveStorage(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			t.Errorf("expected GET, got %s", r.Method)
		}
		json.NewEncoder(w).Encode(driveFileList{Files: []driveFile{}}) //nolint:errcheck // test handler
	}))

	if !ds.HasScope(context.Background()) {
		t.Error("HasScope should return true on 200")
	}
}

func TestDriveStorage_HasScope_False_Forbidden(t *testing.T) {
	ds := newTestDriveStorage(t, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, "insufficient scope", http.StatusForbidden)
	}))

	if ds.HasScope(context.Background()) {
		t.Error("HasScope should return false on 403")
	}
}

func TestDriveStorage_HasScope_False_TokenError(t *testing.T) {
	srv := httptest.NewServer(http.NotFoundHandler())
	defer srv.Close()

	ds := NewDriveStorage(srv.Client(), &failingTokenSource{})
	ds.filesURL = srv.URL

	if ds.HasScope(context.Background()) {
		t.Error("HasScope should return false when token is unavailable")
	}
}

// ─── helpers ───────────────────────────────────────────────────────────────

type staticTokenSource struct{ token string }

func (s *staticTokenSource) AccessToken() (string, error) { return s.token, nil }

type failingTokenSource struct{}

func (f *failingTokenSource) AccessToken() (string, error) {
	return "", errors.New("token unavailable")
}

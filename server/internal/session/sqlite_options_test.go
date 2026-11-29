package session

import (
	"fmt"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

// newTestStoreWithOpts creates a temporary SQLite store with custom options.
func newTestStoreWithOpts(t *testing.T, opts ...SQLiteOptions) Store {
	t.Helper()
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "test.db")
	store, err := NewSQLiteStore(dbPath, opts...)
	if err != nil {
		t.Fatalf("NewSQLiteStore: %v", err)
	}
	t.Cleanup(func() { store.Close() })
	return store
}

// underlyingDB extracts the *sql.DB from a Store for PRAGMA introspection.
// Only works within the session package (same package tests).
func underlyingDB(t *testing.T, store Store) *sqliteStore {
	t.Helper()
	s, ok := store.(*sqliteStore)
	if !ok {
		t.Fatal("store is not *sqliteStore")
	}
	return s
}

// ---------------------------------------------------------------------------
// 1. No options → backward compatible
// ---------------------------------------------------------------------------

func TestNewSQLiteStore_NoOptions(t *testing.T) {
	store := newTestStoreWithOpts(t)

	// Basic CRUD: create session, add message, read back.
	sess := &Session{ID: "compat-sess", Title: "Backward Compatible"}
	if err := store.CreateSession(sess); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	got, err := store.GetSession("compat-sess")
	if err != nil {
		t.Fatalf("GetSession: %v", err)
	}
	if got.Title != "Backward Compatible" {
		t.Errorf("Title = %q, want %q", got.Title, "Backward Compatible")
	}

	msg := &Message{ID: "compat-msg", SessionID: "compat-sess", Role: "user"}
	if err := store.AddMessage(msg); err != nil {
		t.Fatalf("AddMessage: %v", err)
	}

	msgs, err := store.GetMessages("compat-sess")
	if err != nil {
		t.Fatalf("GetMessages: %v", err)
	}
	if len(msgs) != 1 {
		t.Errorf("len(msgs) = %d, want 1", len(msgs))
	}
}

// ---------------------------------------------------------------------------
// 2. Custom options → store works correctly (full CRUD)
// ---------------------------------------------------------------------------

func TestNewSQLiteStore_CustomOptions_CRUD(t *testing.T) {
	store := newTestStoreWithOpts(t, SQLiteOptions{
		MaxOpenConns:  4,
		MaxIdleConns:  2,
		BusyTimeoutMs: 5000,
	})

	// Session
	sess := &Session{ID: "custom-sess", Title: "Custom Opts"}
	if err := store.CreateSession(sess); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	// Message
	msg := &Message{ID: "custom-msg", SessionID: "custom-sess", Role: "assistant"}
	if err := store.AddMessage(msg); err != nil {
		t.Fatalf("AddMessage: %v", err)
	}

	// Part
	part := &Part{
		ID:        "custom-part",
		MessageID: "custom-msg",
		SessionID: "custom-sess",
		Type:      "text",
		Text:      "hello from custom opts",
	}
	if err := store.AddPart(part); err != nil {
		t.Fatalf("AddPart: %v", err)
	}

	// Read back
	parts, err := store.GetParts("custom-msg")
	if err != nil {
		t.Fatalf("GetParts: %v", err)
	}
	if len(parts) != 1 || parts[0].Text != "hello from custom opts" {
		t.Errorf("parts = %+v, want 1 part with text 'hello from custom opts'", parts)
	}

	// Update session
	if err := store.UpdateSession("custom-sess", "Updated Title"); err != nil {
		t.Fatalf("UpdateSession: %v", err)
	}
	got, _ := store.GetSession("custom-sess")
	if got.Title != "Updated Title" {
		t.Errorf("Title = %q, want %q", got.Title, "Updated Title")
	}

	// Delete session (cascades)
	if err := store.DeleteSession("custom-sess"); err != nil {
		t.Fatalf("DeleteSession: %v", err)
	}
	_, err = store.GetSession("custom-sess")
	if err == nil {
		t.Error("expected error after deleting session")
	}
}

// ---------------------------------------------------------------------------
// 3. MaxOpenConns=1 → works (original single-conn behavior)
// ---------------------------------------------------------------------------

func TestNewSQLiteStore_MaxOpenConns1(t *testing.T) {
	store := newTestStoreWithOpts(t, SQLiteOptions{MaxOpenConns: 1})

	sess := &Session{ID: "single-conn", Title: "Single Connection"}
	if err := store.CreateSession(sess); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	for i := 0; i < 10; i++ {
		msg := &Message{
			ID:        fmt.Sprintf("sc-msg-%d", i),
			SessionID: "single-conn",
			Role:      "user",
		}
		if err := store.AddMessage(msg); err != nil {
			t.Fatalf("AddMessage[%d]: %v", i, err)
		}
	}

	msgs, err := store.GetMessages("single-conn")
	if err != nil {
		t.Fatalf("GetMessages: %v", err)
	}
	if len(msgs) != 10 {
		t.Errorf("len(msgs) = %d, want 10", len(msgs))
	}
}

// ---------------------------------------------------------------------------
// 4. MaxOpenConns=12 → works
// ---------------------------------------------------------------------------

func TestNewSQLiteStore_MaxOpenConns12(t *testing.T) {
	store := newTestStoreWithOpts(t, SQLiteOptions{MaxOpenConns: 12})

	sess := &Session{ID: "multi-conn", Title: "12 Connections"}
	if err := store.CreateSession(sess); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	for i := 0; i < 20; i++ {
		msg := &Message{
			ID:        fmt.Sprintf("mc-msg-%d", i),
			SessionID: "multi-conn",
			Role:      "user",
		}
		if err := store.AddMessage(msg); err != nil {
			t.Fatalf("AddMessage[%d]: %v", i, err)
		}
	}

	msgs, err := store.GetMessages("multi-conn")
	if err != nil {
		t.Fatalf("GetMessages: %v", err)
	}
	if len(msgs) != 20 {
		t.Errorf("len(msgs) = %d, want 20", len(msgs))
	}
}

// ---------------------------------------------------------------------------
// 5. Concurrent writes with MaxOpenConns=12 → no SQLITE_BUSY
// ---------------------------------------------------------------------------

func TestNewSQLiteStore_ConcurrentWrites_NoBusy(t *testing.T) {
	store := newTestStoreWithOpts(t, SQLiteOptions{
		MaxOpenConns:  12,
		BusyTimeoutMs: 10000,
	})

	// Create a shared session for all goroutines.
	sess := &Session{ID: "concurrent-sess", Title: "Concurrent"}
	if err := store.CreateSession(sess); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	const goroutines = 12
	const msgsPerGoroutine = 20
	var wg sync.WaitGroup
	errs := make(chan error, goroutines*msgsPerGoroutine)

	for g := 0; g < goroutines; g++ {
		wg.Add(1)
		go func(gID int) {
			defer wg.Done()
			for i := 0; i < msgsPerGoroutine; i++ {
				msg := &Message{
					ID:        fmt.Sprintf("conc-g%d-m%d", gID, i),
					SessionID: "concurrent-sess",
					Role:      "user",
				}
				if err := store.AddMessage(msg); err != nil {
					errs <- fmt.Errorf("goroutine %d msg %d: %w", gID, i, err)
					return
				}
			}
		}(g)
	}
	wg.Wait()
	close(errs)

	for err := range errs {
		// Any error here likely means SQLITE_BUSY or lock contention.
		if strings.Contains(err.Error(), "SQLITE_BUSY") || strings.Contains(err.Error(), "database is locked") {
			t.Fatalf("SQLITE_BUSY detected: %v", err)
		}
		t.Fatalf("unexpected error: %v", err)
	}

	msgs, err := store.GetMessages("concurrent-sess")
	if err != nil {
		t.Fatalf("GetMessages: %v", err)
	}
	expected := goroutines * msgsPerGoroutine
	if len(msgs) != expected {
		t.Errorf("len(msgs) = %d, want %d", len(msgs), expected)
	}
}

// ---------------------------------------------------------------------------
// 6. WAL mode is active
// ---------------------------------------------------------------------------

func TestNewSQLiteStore_WALMode(t *testing.T) {
	store := newTestStoreWithOpts(t)
	s := underlyingDB(t, store)

	var journalMode string
	if err := s.db.QueryRow("PRAGMA journal_mode").Scan(&journalMode); err != nil {
		t.Fatalf("PRAGMA journal_mode: %v", err)
	}
	if strings.ToLower(journalMode) != "wal" {
		t.Errorf("journal_mode = %q, want %q", journalMode, "wal")
	}
}

// ---------------------------------------------------------------------------
// 7. Foreign keys are enforced (insert orphan part → error)
// ---------------------------------------------------------------------------

func TestNewSQLiteStore_ForeignKeysEnforced(t *testing.T) {
	store := newTestStoreWithOpts(t)

	// First verify FK is ON via PRAGMA.
	s := underlyingDB(t, store)
	var fkEnabled int
	if err := s.db.QueryRow("PRAGMA foreign_keys").Scan(&fkEnabled); err != nil {
		t.Fatalf("PRAGMA foreign_keys: %v", err)
	}
	if fkEnabled != 1 {
		t.Fatalf("foreign_keys = %d, want 1", fkEnabled)
	}

	// Attempt to insert a part referencing a non-existent message.
	// The FOREIGN KEY on parts(message_id) → messages(id) must reject it.
	_, err := s.db.Exec(
		`INSERT INTO parts (id, message_id, session_id, type, text, sort_order)
		 VALUES ('orphan-part', 'nonexistent-msg', 'nonexistent-sess', 'text', 'orphan', 0)`,
	)
	if err == nil {
		t.Fatal("expected foreign key violation error, got nil")
	}
	errLower := strings.ToLower(err.Error())
	if !strings.Contains(errLower, "foreign key") && !strings.Contains(errLower, "constraint") {
		t.Errorf("error = %q, expected foreign key constraint violation", err)
	}
}

// ---------------------------------------------------------------------------
// 8. BusyTimeout is applied (verify via PRAGMA busy_timeout)
// ---------------------------------------------------------------------------

func TestNewSQLiteStore_BusyTimeout_Default(t *testing.T) {
	store := newTestStoreWithOpts(t) // default: 10000ms
	s := underlyingDB(t, store)

	var timeout int
	if err := s.db.QueryRow("PRAGMA busy_timeout").Scan(&timeout); err != nil {
		t.Fatalf("PRAGMA busy_timeout: %v", err)
	}
	if timeout != 10000 {
		t.Errorf("busy_timeout = %d, want 10000", timeout)
	}
}

func TestNewSQLiteStore_BusyTimeout_Custom(t *testing.T) {
	store := newTestStoreWithOpts(t, SQLiteOptions{BusyTimeoutMs: 3000})
	s := underlyingDB(t, store)

	var timeout int
	if err := s.db.QueryRow("PRAGMA busy_timeout").Scan(&timeout); err != nil {
		t.Fatalf("PRAGMA busy_timeout: %v", err)
	}
	if timeout != 3000 {
		t.Errorf("busy_timeout = %d, want 3000", timeout)
	}
}

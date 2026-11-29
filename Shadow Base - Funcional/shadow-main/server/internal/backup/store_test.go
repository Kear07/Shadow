package backup

import (
	"context"
	"database/sql"
	"os"
	"path/filepath"
	"testing"

	_ "modernc.org/sqlite"
)

const (
	errVacuum = "vacuum: %v"
)

// createTestDB creates an in-memory SQLite database with the shadow.db schema
// and returns the *sql.DB + cleanup.
func createTestDB(t *testing.T) *sql.DB {
	t.Helper()

	tmpDir := t.TempDir()
	dbPath := filepath.Join(tmpDir, "test.db")

	db, err := sql.Open("sqlite", dbPath+"?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)&_pragma=foreign_keys(ON)")
	if err != nil {
		t.Fatalf("open db: %v", err)
	}

	ddl := `
CREATE TABLE sessions (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL DEFAULT '',
    parent_id TEXT DEFAULT '',
    fork_source_id TEXT DEFAULT '',
    fork_message_id TEXT DEFAULT '',
    provider_id TEXT DEFAULT '',
    model_id TEXT DEFAULT '',
    variant TEXT DEFAULT '',
    agent_config TEXT DEFAULT '',
    tool_call_id TEXT DEFAULT '',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE messages (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL,
    role TEXT NOT NULL,
    finish TEXT DEFAULT '',
    is_summary INTEGER DEFAULT 0,
    agent TEXT DEFAULT '',
    agent_id TEXT DEFAULT '',
    tokens_input INTEGER DEFAULT 0,
    tokens_output INTEGER DEFAULT 0,
    tokens_reasoning INTEGER DEFAULT 0,
    cache_read_tokens INTEGER DEFAULT 0,
    cache_creation_tokens INTEGER DEFAULT 0,
    model_id TEXT DEFAULT '',
    provider_id TEXT DEFAULT '',
    cost REAL DEFAULT 0,
    duration_ms INTEGER DEFAULT 0,
    ttft_ms REAL DEFAULT 0,
    inter_token_latency_ms REAL DEFAULT 0,
    working_directory TEXT DEFAULT '',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
);
CREATE TABLE parts (
    id TEXT PRIMARY KEY,
    message_id TEXT NOT NULL,
    session_id TEXT NOT NULL,
    type TEXT NOT NULL,
    text TEXT DEFAULT '',
    synthetic INTEGER DEFAULT 0,
    tool_name TEXT DEFAULT '',
    tool_call_id TEXT DEFAULT '',
    tool_status TEXT DEFAULT '',
    tool_input TEXT DEFAULT '',
    tool_title TEXT DEFAULT '',
    tool_output TEXT DEFAULT '',
    sort_order INTEGER DEFAULT 0,
    FOREIGN KEY (message_id) REFERENCES messages(id) ON DELETE CASCADE
);
CREATE TABLE todos (
    id TEXT NOT NULL,
    session_id TEXT NOT NULL,
    content TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    priority TEXT NOT NULL DEFAULT 'medium',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (session_id, id),
    FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
);
CREATE TABLE agents (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    role TEXT DEFAULT '',
    emoji TEXT DEFAULT '',
    avatar TEXT DEFAULT '',
    tone TEXT DEFAULT 'equilibrado',
    behavior TEXT DEFAULT '',
    skill_slugs TEXT DEFAULT '[]',
    memory_policy TEXT DEFAULT 'full',
    metadata TEXT DEFAULT '{}',
    archived INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    last_interaction DATETIME DEFAULT ''
);
CREATE TABLE session_agents (
    session_id TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    role TEXT DEFAULT 'primary',
    joined_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (session_id, agent_id)
);
CREATE TABLE memories (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL DEFAULT 'observation',
    content TEXT NOT NULL,
    tags TEXT DEFAULT '',
    session_id TEXT DEFAULT '',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
`
	if _, err := db.Exec(ddl); err != nil {
		t.Fatalf("migrate: %v", err)
	}

	t.Cleanup(func() { _ = db.Close() })
	return db
}

func seedTestData(t *testing.T, db *sql.DB) {
	t.Helper()
	queries := []string{
		`INSERT INTO agents (id, name, role) VALUES ('ag-1', 'Agent Alpha', 'developer')`,
		`INSERT INTO agents (id, name, role) VALUES ('ag-2', 'Agent Beta', 'reviewer')`,
		`INSERT INTO sessions (id, title) VALUES ('s-1', 'Sessão 1')`,
		`INSERT INTO sessions (id, title) VALUES ('s-2', 'Sessão 2')`,
		`INSERT INTO messages (id, session_id, role) VALUES ('m-1', 's-1', 'user')`,
		`INSERT INTO messages (id, session_id, role) VALUES ('m-2', 's-1', 'assistant')`,
		`INSERT INTO messages (id, session_id, role) VALUES ('m-3', 's-2', 'user')`,
		`INSERT INTO parts (id, message_id, session_id, type, text) VALUES ('p-1', 'm-1', 's-1', 'text', 'olá')`,
		`INSERT INTO todos (id, session_id, content, status) VALUES ('t-1', 's-1', 'fazer algo', 'pending')`,
		`INSERT INTO session_agents (session_id, agent_id) VALUES ('s-1', 'ag-1')`,
		`INSERT INTO memories (id, type, content, tags) VALUES ('mem-1', 'fact', 'Go é legal', 'golang')`,
		`INSERT INTO memories (id, type, content, tags) VALUES ('mem-2', 'decision', 'Usar Clean Arch', 'arch')`,
	}
	for _, q := range queries {
		if _, err := db.Exec(q); err != nil {
			t.Fatalf("seed: %v", err)
		}
	}
}

func TestSQLiteStore_CollectStats(t *testing.T) {
	db := createTestDB(t)
	seedTestData(t, db)

	store := NewSQLiteStore(db)
	stats, err := store.CollectStats(context.Background())
	if err != nil {
		t.Fatalf("CollectStats: %v", err)
	}

	if stats.Sessions != 2 {
		t.Errorf("sessions: got %d, want 2", stats.Sessions)
	}
	if stats.Messages != 3 {
		t.Errorf("messages: got %d, want 3", stats.Messages)
	}
	if stats.Agents != 2 {
		t.Errorf("agents: got %d, want 2", stats.Agents)
	}
	if stats.Memories != 2 {
		t.Errorf("memories: got %d, want 2", stats.Memories)
	}
}

func TestSQLiteStore_HasData(t *testing.T) {
	db := createTestDB(t)
	store := NewSQLiteStore(db)

	if store.HasData() {
		t.Error("HasData should be false with empty DB")
	}

	seedTestData(t, db)

	if !store.HasData() {
		t.Error("HasData should be true with data")
	}
}

func TestSQLiteStore_ExportDB(t *testing.T) {
	db := createTestDB(t)
	seedTestData(t, db)

	store := NewSQLiteStore(db)
	destPath := filepath.Join(t.TempDir(), "export.db")

	if err := store.ExportDB(context.Background(), destPath); err != nil {
		t.Fatalf("ExportDB: %v", err)
	}

	// Verify that the file exists and is readable.
	info, err := os.Stat(destPath)
	if err != nil {
		t.Fatalf("export not found: %v", err)
	}
	if info.Size() == 0 {
		t.Fatal("export is empty")
	}

	// Verify that the data is in the export.
	stats, err := CollectStatsFromFile(destPath)
	if err != nil {
		t.Fatalf("CollectStatsFromFile: %v", err)
	}
	if stats.Sessions != 2 {
		t.Errorf("export sessions: got %d, want 2", stats.Sessions)
	}
}

func TestSQLiteStore_MergeFrom_InsertOrIgnore(t *testing.T) {
	// Local DB with partial data.
	localDB := createTestDB(t)
	execQueries(t, localDB, `INSERT INTO agents (id, name) VALUES ('ag-1', 'Local Agent')`)
	execQueries(t, localDB, `INSERT INTO sessions (id, title) VALUES ('s-1', 'Local Session')`)
	execQueries(t, localDB, `INSERT INTO memories (id, type, content) VALUES ('mem-1', 'fact', 'Local Fact')`)

	// Backup DB com dados sobrepostos + novos.
	backupDB := createTestDB(t)
	execQueries(t, backupDB,
		`INSERT INTO agents (id, name) VALUES ('ag-1', 'Backup Agent')`, // conflict — should ignore
		`INSERT INTO agents (id, name) VALUES ('ag-3', 'Novo Agent')`,   // new — should insert
		`INSERT INTO sessions (id, title) VALUES ('s-1', 'Backup Session')`, // conflito
		`INSERT INTO sessions (id, title) VALUES ('s-3', 'Nova Session')`,   // novo
		`INSERT INTO messages (id, session_id, role) VALUES ('m-10', 's-3', 'user')`,
		`INSERT INTO memories (id, type, content) VALUES ('mem-1', 'fact', 'Backup Fact')`, // conflito
		`INSERT INTO memories (id, type, content) VALUES ('mem-3', 'decision', 'Nova Memory')`,
	)

	// VACUUM INTO pra obter arquivo do backup.
	backupPath := filepath.Join(t.TempDir(), "backup.db")
	if err := execVacuumInto(backupDB, backupPath); err != nil {
		t.Fatalf(errVacuum, err)
	}
	backupDB.Close() //nolint:errcheck // test cleanup

	// Merge.
	store := NewSQLiteStore(localDB)
	categories := map[Category]bool{
		CategoryAgents:   true,
		CategorySessions: true,
		CategoryMemories: true,
	}
	if err := store.MergeFrom(context.Background(), backupPath, categories); err != nil {
		t.Fatalf("MergeFrom: %v", err)
	}

	// Verify: ag-1 keeps local name.
	var agName string
	localDB.QueryRow("SELECT name FROM agents WHERE id = 'ag-1'").Scan(&agName) //nolint:errcheck // test assertion
	if agName != "Local Agent" {
		t.Errorf("ag-1 should keep local name, got %q", agName)
	}

	// ag-3 foi inserido.
	localDB.QueryRow("SELECT name FROM agents WHERE id = 'ag-3'").Scan(&agName) //nolint:errcheck // test assertion
	if agName != "Novo Agent" {
		t.Errorf("ag-3 should be 'Novo Agent', got %q", agName)
	}

	// s-1 keeps local title.
	var sTitle string
	localDB.QueryRow("SELECT title FROM sessions WHERE id = 's-1'").Scan(&sTitle) //nolint:errcheck // test assertion
	if sTitle != "Local Session" {
		t.Errorf("s-1 should keep local title, got %q", sTitle)
	}

	// s-3 e m-10 foram inseridos.
	var count int
	localDB.QueryRow("SELECT COUNT(*) FROM sessions WHERE id = 's-3'").Scan(&count) //nolint:errcheck // test assertion
	if count != 1 {
		t.Error("s-3 should have been inserted")
	}
	localDB.QueryRow("SELECT COUNT(*) FROM messages WHERE id = 'm-10'").Scan(&count) //nolint:errcheck // test assertion
	if count != 1 {
		t.Error("m-10 should have been inserted")
	}

	// mem-1 keeps local content.
	var memContent string
	localDB.QueryRow("SELECT content FROM memories WHERE id = 'mem-1'").Scan(&memContent) //nolint:errcheck // test assertion
	if memContent != "Local Fact" {
		t.Errorf("mem-1 should keep local content, got %q", memContent)
	}

	// mem-3 was inserted.
	localDB.QueryRow("SELECT COUNT(*) FROM memories WHERE id = 'mem-3'").Scan(&count) //nolint:errcheck // test assertion
	if count != 1 {
		t.Error("mem-3 should have been inserted")
	}
}

func TestSQLiteStore_MergeFrom_PartialCategories(t *testing.T) {
	localDB := createTestDB(t)

	backupDB := createTestDB(t)
	execQueries(t, backupDB,
		`INSERT INTO agents (id, name) VALUES ('ag-new', 'New Agent')`,
		`INSERT INTO memories (id, type, content) VALUES ('mem-new', 'fact', 'New Memory')`,
	)

	backupPath := filepath.Join(t.TempDir(), "backup.db")
	if err := execVacuumInto(backupDB, backupPath); err != nil {
		t.Fatalf(errVacuum, err)
	}
	backupDB.Close() //nolint:errcheck // test cleanup

	// Merge ONLY memories, not agents.
	store := NewSQLiteStore(localDB)
	categories := map[Category]bool{
		CategoryMemories: true,
	}
	if err := store.MergeFrom(context.Background(), backupPath, categories); err != nil {
		t.Fatalf("MergeFrom: %v", err)
	}

	// Agent was NOT inserted.
	var count int
	localDB.QueryRow("SELECT COUNT(*) FROM agents WHERE id = 'ag-new'").Scan(&count) //nolint:errcheck // test assertion
	if count != 0 {
		t.Error("ag-new should NOT have been inserted (only memories selected)")
	}

	// Memory WAS inserted.
	localDB.QueryRow("SELECT COUNT(*) FROM memories WHERE id = 'mem-new'").Scan(&count) //nolint:errcheck // test assertion
	if count != 1 {
		t.Error("mem-new should have been inserted")
	}
}

func TestCollectStatsFromFile(t *testing.T) {
	db := createTestDB(t)
	seedTestData(t, db)

	filePath := filepath.Join(t.TempDir(), "stats.db")
	if err := execVacuumInto(db, filePath); err != nil {
		t.Fatalf(errVacuum, err)
	}

	stats, err := CollectStatsFromFile(filePath)
	if err != nil {
		t.Fatalf("CollectStatsFromFile: %v", err)
	}

	if stats.Sessions != 2 || stats.Messages != 3 || stats.Agents != 2 || stats.Memories != 2 {
		t.Errorf("stats inesperadas: %+v", stats)
	}
}

func TestSQLiteStore_MergeFrom_AttachError(t *testing.T) {
	db := createTestDB(t)
	store := NewSQLiteStore(db)

	err := store.MergeFrom(context.Background(), "/nao/existe/backup.db", map[Category]bool{CategoryAgents: true})
	if err == nil {
		t.Fatal("MergeFrom should fail with invalid path")
	}
}

func TestSQLiteStore_MergeFrom_MergeAgentsError(t *testing.T) {
	localDB := createTestDB(t)

	// Create backup DB without agents table (incomplete schema).
	backupDB := createMinimalDB(t)
	backupPath := filepath.Join(t.TempDir(), "bad-agents.db")
	if err := execVacuumInto(backupDB, backupPath); err != nil {
		t.Fatalf(errVacuum, err)
	}
	backupDB.Close() //nolint:errcheck // test cleanup

	store := NewSQLiteStore(localDB)
	err := store.MergeFrom(context.Background(), backupPath, map[Category]bool{CategoryAgents: true})
	if err == nil {
		t.Fatal("MergeFrom should fail without agents table in backup")
	}
}

func TestSQLiteStore_MergeFrom_MergeSessionsError(t *testing.T) {
	localDB := createTestDB(t)

	backupDB := createMinimalDB(t)
	backupPath := filepath.Join(t.TempDir(), "bad-sessions.db")
	if err := execVacuumInto(backupDB, backupPath); err != nil {
		t.Fatalf(errVacuum, err)
	}
	backupDB.Close() //nolint:errcheck // test cleanup

	store := NewSQLiteStore(localDB)
	err := store.MergeFrom(context.Background(), backupPath, map[Category]bool{CategorySessions: true})
	if err == nil {
		t.Fatal("MergeFrom should fail without sessions table in backup")
	}
}

func TestSQLiteStore_MergeFrom_MergeMemoriesError(t *testing.T) {
	localDB := createTestDB(t)

	backupDB := createMinimalDB(t)
	backupPath := filepath.Join(t.TempDir(), "bad-memories.db")
	if err := execVacuumInto(backupDB, backupPath); err != nil {
		t.Fatalf(errVacuum, err)
	}
	backupDB.Close() //nolint:errcheck // test cleanup

	store := NewSQLiteStore(localDB)
	err := store.MergeFrom(context.Background(), backupPath, map[Category]bool{CategoryMemories: true})
	if err == nil {
		t.Fatal("MergeFrom should fail without memories table in backup")
	}
}

func TestSQLiteStore_ExportDB_InvalidPath(t *testing.T) {
	db := createTestDB(t)
	store := NewSQLiteStore(db)

	err := store.ExportDB(context.Background(), "/nao/existe/dir/impossivel/export.db")
	if err == nil {
		t.Fatal("ExportDB should fail with invalid path")
	}
}

// createMinimalDB cria um DB SQLite sem as tabelas esperadas (schema incompleto).
func createMinimalDB(t *testing.T) *sql.DB {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "minimal.db")
	db, err := sql.Open("sqlite", dbPath+"?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)")
	if err != nil {
		t.Fatal(err)
	}
	// Create just a dummy table — no agents, sessions, memories.
	db.Exec("CREATE TABLE dummy (id TEXT PRIMARY KEY)") //nolint:errcheck // test setup
	t.Cleanup(func() { _ = db.Close() })
	return db
}

// ─── helpers ───────────────────────────────────────────────────────────────

func execQueries(t *testing.T, db *sql.DB, queries ...string) {
	t.Helper()
	for _, q := range queries {
		if _, err := db.Exec(q); err != nil {
			t.Fatalf("exec: %v\nquery: %s", err, q)
		}
	}
}

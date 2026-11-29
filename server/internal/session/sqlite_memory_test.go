package session

import (
	"testing"
	"time"
)

// ---------------------------------------------------------------------------
// UpdateSessionModel
// ---------------------------------------------------------------------------

func TestUpdateSessionModel(t *testing.T) {
	store := newTestStore(t)

	sess := &Session{ID: "sess-model", Title: "ModelTest"}
	if err := store.CreateSession(sess); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	if err := store.UpdateSessionModel("sess-model", testProviderOpenAI, testModelGPT4o, "high"); err != nil {
		t.Fatalf("UpdateSessionModel: %v", err)
	}

	got, err := store.GetSession("sess-model")
	if err != nil {
		t.Fatalf("GetSession: %v", err)
	}
	if got.ProviderID != testProviderOpenAI {
		t.Errorf("ProviderID = %q, want %q", got.ProviderID, testProviderOpenAI)
	}
	if got.ModelID != testModelGPT4o {
		t.Errorf("ModelID = %q, want %q", got.ModelID, testModelGPT4o)
	}
	if got.Variant != "high" {
		t.Errorf("Variant = %q, want %q", got.Variant, "high")
	}
}

func TestUpdateSessionModelNotFound(t *testing.T) {
	store := newTestStore(t)
	err := store.UpdateSessionModel("nonexistent", "a", "b", "c")
	if err == nil {
		t.Error("expected error for nonexistent session")
	}
}

func TestUpdateSessionModelOverwrite(t *testing.T) {
	store := newTestStore(t)

	sess := &Session{ID: "sess-ow", Title: "Overwrite", ProviderID: "old-p", ModelID: "old-m", Variant: "low"}
	store.CreateSession(sess)

	store.UpdateSessionModel("sess-ow", "new-p", "new-m", "high")

	got, _ := store.GetSession("sess-ow")
	if got.ProviderID != "new-p" {
		t.Errorf("ProviderID = %q, want %q", got.ProviderID, "new-p")
	}
	if got.ModelID != "new-m" {
		t.Errorf("ModelID = %q, want %q", got.ModelID, "new-m")
	}
	if got.Variant != "high" {
		t.Errorf("Variant = %q, want %q", got.Variant, "high")
	}
}

// ---------------------------------------------------------------------------
// Memories: SaveMemory, SearchMemories, ListMemories, DeleteMemory,
//           GetRecentMemories, ResetMemories, CountMemoriesByType
// ---------------------------------------------------------------------------

func seedMemories(t *testing.T, store Store) {
	t.Helper()
	mems := []*Memory{
		{ID: "m1", Type: "fact", Content: "User prefers dark mode", Tags: "ui,preference", SessionID: "s1"},
		{ID: "m2", Type: "decision", Content: "Use SQLite for storage", Tags: "arch,database", SessionID: "s1"},
		{ID: "m3", Type: "observation", Content: "Go tests run fast", Tags: "go,testing", SessionID: "s2"},
		{ID: "m4", Type: "preference", Content: "User likes Go over Rust", Tags: "language", SessionID: "s2"},
		{ID: "m5", Type: "fact", Content: "Machine has 36GB RAM", Tags: "hardware", SessionID: "s3"},
	}
	for _, m := range mems {
		if err := store.SaveMemory(m); err != nil {
			t.Fatalf("SaveMemory(%s): %v", m.ID, err)
		}
	}
}

func TestSaveMemory(t *testing.T) {
	store := newTestStore(t)

	m := &Memory{
		ID:      "mem-1",
		Type:    "fact",
		Content: "The project uses Go 1.25",
		Tags:    "go,project",
	}
	if err := store.SaveMemory(m); err != nil {
		t.Fatalf("SaveMemory: %v", err)
	}
	if m.CreatedAt.IsZero() {
		t.Error("CreatedAt should have been auto-set")
	}

	// Retrieve via ListMemories to verify persistence.
	mems, err := store.ListMemories("", 10)
	if err != nil {
		t.Fatalf("ListMemories: %v", err)
	}
	if len(mems) != 1 {
		t.Fatalf("expected 1 memory, got %d", len(mems))
	}
	if mems[0].Content != "The project uses Go 1.25" {
		t.Errorf("Content = %q, want %q", mems[0].Content, "The project uses Go 1.25")
	}
}

func TestSaveMemoryUpsert(t *testing.T) {
	store := newTestStore(t)

	m := &Memory{ID: "mem-upsert", Type: "fact", Content: "original"}
	store.SaveMemory(m)

	m2 := &Memory{ID: "mem-upsert", Type: "fact", Content: "updated"}
	if err := store.SaveMemory(m2); err != nil {
		t.Fatalf("SaveMemory upsert: %v", err)
	}

	mems, _ := store.ListMemories("", 10)
	if len(mems) != 1 {
		t.Fatalf("expected 1 memory after upsert, got %d", len(mems))
	}
	if mems[0].Content != "updated" {
		t.Errorf("Content = %q, want %q", mems[0].Content, "updated")
	}
}

func TestSearchMemories(t *testing.T) {
	store := newTestStore(t)
	seedMemories(t, store)

	tests := []struct {
		name    string
		query   string
		memType string
		limit   int
		wantMin int
		wantMax int
	}{
		{"by content word", "SQLite", "", 10, 1, 1},
		{"by tag", "database", "", 10, 1, 1},
		{"by type filter", "Go", "observation", 10, 1, 1},
		{"multi-word AND", "Go tests", "", 10, 1, 1},
		{"no match", "kubernetes", "", 10, 0, 0},
		{"case insensitive", "sqlite", "", 10, 1, 1},
		{"default limit", "m", "", 0, 1, 5}, // limit=0 defaults to 20
		{"limit 2", "", "", 2, 2, 2},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			mems, err := store.SearchMemories(tt.query, tt.memType, tt.limit)
			if err != nil {
				t.Fatalf("SearchMemories: %v", err)
			}
			if len(mems) < tt.wantMin || len(mems) > tt.wantMax {
				t.Errorf("got %d memories, want between %d and %d", len(mems), tt.wantMin, tt.wantMax)
			}
		})
	}
}

func TestSearchMemoriesMultiWordRequiresAll(t *testing.T) {
	store := newTestStore(t)
	seedMemories(t, store)

	// "dark mode" should match m1 (content has both words).
	mems, _ := store.SearchMemories("dark mode", "", 10)
	if len(mems) != 1 {
		t.Errorf("expected 1 match for 'dark mode', got %d", len(mems))
	}

	// "dark kubernetes" — "dark" matches but "kubernetes" doesn't → 0.
	mems, _ = store.SearchMemories("dark kubernetes", "", 10)
	if len(mems) != 0 {
		t.Errorf("expected 0 matches for 'dark kubernetes', got %d", len(mems))
	}
}

func TestListMemories(t *testing.T) {
	store := newTestStore(t)
	seedMemories(t, store)

	tests := []struct {
		name    string
		memType string
		limit   int
		want    int
	}{
		{"all", "", 20, 5},
		{"facts only", "fact", 20, 2},
		{"decisions only", "decision", 20, 1},
		{"observations only", "observation", 20, 1},
		{"preferences only", "preference", 20, 1},
		{"with limit", "", 2, 2},
		{"nonexistent type", "nonexistent", 20, 0},
		{"zero limit defaults to 20", "", 0, 5},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			mems, err := store.ListMemories(tt.memType, tt.limit)
			if err != nil {
				t.Fatalf("ListMemories: %v", err)
			}
			if len(mems) != tt.want {
				t.Errorf("got %d memories, want %d", len(mems), tt.want)
			}
		})
	}
}

func TestListMemoriesOrdering(t *testing.T) {
	store := newTestStore(t)

	// Insert with explicit timestamps to verify DESC ordering.
	now := time.Now().UTC()
	store.SaveMemory(&Memory{ID: "old", Type: "fact", Content: "old", CreatedAt: now.Add(-time.Hour)})
	store.SaveMemory(&Memory{ID: "new", Type: "fact", Content: "new", CreatedAt: now})

	mems, _ := store.ListMemories("", 10)
	if len(mems) != 2 {
		t.Fatalf("expected 2 memories, got %d", len(mems))
	}
	// Most recent first.
	if mems[0].ID != "new" {
		t.Errorf("first memory should be 'new', got %q", mems[0].ID)
	}
	if mems[1].ID != "old" {
		t.Errorf("second memory should be 'old', got %q", mems[1].ID)
	}
}

func TestDeleteMemory(t *testing.T) {
	store := newTestStore(t)
	store.SaveMemory(&Memory{ID: "del-1", Type: "fact", Content: "to delete"})

	if err := store.DeleteMemory("del-1"); err != nil {
		t.Fatalf("DeleteMemory: %v", err)
	}

	mems, _ := store.ListMemories("", 10)
	if len(mems) != 0 {
		t.Errorf("expected 0 memories after delete, got %d", len(mems))
	}
}

func TestDeleteMemoryNotFound(t *testing.T) {
	store := newTestStore(t)
	err := store.DeleteMemory("nonexistent")
	if err == nil {
		t.Error("expected error for nonexistent memory")
	}
}

func TestGetRecentMemories(t *testing.T) {
	store := newTestStore(t)
	seedMemories(t, store)

	tests := []struct {
		name  string
		limit int
		want  int
	}{
		{"default (0 → 30)", 0, 5},
		{"limit 3", 3, 3},
		{"limit 100", 100, 5},
		{"negative defaults", -1, 5},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			mems, err := store.GetRecentMemories(tt.limit)
			if err != nil {
				t.Fatalf("GetRecentMemories: %v", err)
			}
			if len(mems) != tt.want {
				t.Errorf("got %d memories, want %d", len(mems), tt.want)
			}
		})
	}
}

func TestResetMemories(t *testing.T) {
	store := newTestStore(t)
	seedMemories(t, store)

	n, err := store.ResetMemories()
	if err != nil {
		t.Fatalf("ResetMemories: %v", err)
	}
	if n != 5 {
		t.Errorf("ResetMemories returned %d, want 5", n)
	}

	mems, _ := store.ListMemories("", 20)
	if len(mems) != 0 {
		t.Errorf("expected 0 memories after reset, got %d", len(mems))
	}
}

func TestResetMemoriesEmpty(t *testing.T) {
	store := newTestStore(t)

	n, err := store.ResetMemories()
	if err != nil {
		t.Fatalf("ResetMemories: %v", err)
	}
	if n != 0 {
		t.Errorf("ResetMemories returned %d, want 0 for empty store", n)
	}
}

func TestCountMemoriesByType(t *testing.T) {
	store := newTestStore(t)
	seedMemories(t, store)

	counts, err := store.CountMemoriesByType()
	if err != nil {
		t.Fatalf("CountMemoriesByType: %v", err)
	}

	expected := map[string]int{
		"fact":        2,
		"decision":    1,
		"observation": 1,
		"preference":  1,
	}
	for typ, want := range expected {
		if got := counts[typ]; got != want {
			t.Errorf("count[%s] = %d, want %d", typ, got, want)
		}
	}
}

func TestCountMemoriesByTypeEmpty(t *testing.T) {
	store := newTestStore(t)

	counts, err := store.CountMemoriesByType()
	if err != nil {
		t.Fatalf("CountMemoriesByType: %v", err)
	}
	if len(counts) != 0 {
		t.Errorf("expected empty map, got %v", counts)
	}
}

// ---------------------------------------------------------------------------
// ListMemoriesPage, SearchMemoriesPage, GetAllMemories, BulkSaveMemories
// ---------------------------------------------------------------------------

func TestListMemoriesPage(t *testing.T) {
	store := newTestStore(t)
	seedMemories(t, store)

	tests := []struct {
		name       string
		memType    string
		limit      int
		offset     int
		wantItems  int
		wantTotal  int
	}{
		{"primeira página sem filtro", "", 2, 0, 2, 5},
		{"segunda página sem filtro", "", 2, 2, 2, 5},
		{"última página parcial", "", 2, 4, 1, 5},
		{"offset além do total", "", 2, 10, 0, 5},
		{"filtro por tipo com paginação", "fact", 1, 0, 1, 2},
		{"filtro por tipo segunda página", "fact", 1, 1, 1, 2},
		{"filtro por tipo inexistente", "nonexistent", 10, 0, 0, 0},
		{"limit zero usa default (15)", "", 0, 0, 5, 5},
		{"offset negativo usa 0", "", 10, -1, 5, 5},
		{"página inteira", "", 15, 0, 5, 5},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			page, err := store.ListMemoriesPage(tt.memType, tt.limit, tt.offset)
			if err != nil {
				t.Fatalf("ListMemoriesPage: %v", err)
			}
			if len(page.Items) != tt.wantItems {
				t.Errorf("items = %d, want %d", len(page.Items), tt.wantItems)
			}
			if page.Total != tt.wantTotal {
				t.Errorf("total = %d, want %d", page.Total, tt.wantTotal)
			}
		})
	}
}

func TestListMemoriesPageOrdering(t *testing.T) {
	store := newTestStore(t)

	now := time.Now().UTC()
	store.SaveMemory(&Memory{ID: "old", Type: "fact", Content: "old", CreatedAt: now.Add(-2 * time.Hour)})
	store.SaveMemory(&Memory{ID: "mid", Type: "fact", Content: "mid", CreatedAt: now.Add(-1 * time.Hour)})
	store.SaveMemory(&Memory{ID: "new", Type: "fact", Content: "new", CreatedAt: now})

	page, _ := store.ListMemoriesPage("", 2, 0)
	if page.Items[0].ID != "new" {
		t.Errorf("primeiro item deveria ser 'new', got %q", page.Items[0].ID)
	}
	if page.Items[1].ID != "mid" {
		t.Errorf("segundo item deveria ser 'mid', got %q", page.Items[1].ID)
	}

	page2, _ := store.ListMemoriesPage("", 2, 2)
	if len(page2.Items) != 1 {
		t.Fatalf("segunda página deveria ter 1 item, got %d", len(page2.Items))
	}
	if page2.Items[0].ID != "old" {
		t.Errorf("terceiro item deveria ser 'old', got %q", page2.Items[0].ID)
	}
}

func TestSearchMemoriesPage(t *testing.T) {
	store := newTestStore(t)
	seedMemories(t, store)

	tests := []struct {
		name      string
		query     string
		memType   string
		limit     int
		offset    int
		wantItems int
		wantTotal int
	}{
		{"busca com resultado paginado", "User", "", 1, 0, 1, 2},
		{"busca com offset", "User", "", 1, 1, 1, 2},
		{"busca offset além do total", "User", "", 1, 5, 0, 2},
		{"busca com filtro de tipo", "Go", "observation", 10, 0, 1, 1},
		{"busca sem resultado", "kubernetes", "", 10, 0, 0, 0},
		{"busca case insensitive", "sqlite", "", 10, 0, 1, 1},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			page, err := store.SearchMemoriesPage(tt.query, tt.memType, tt.limit, tt.offset)
			if err != nil {
				t.Fatalf("SearchMemoriesPage: %v", err)
			}
			if len(page.Items) != tt.wantItems {
				t.Errorf("items = %d, want %d", len(page.Items), tt.wantItems)
			}
			if page.Total != tt.wantTotal {
				t.Errorf("total = %d, want %d", page.Total, tt.wantTotal)
			}
		})
	}
}

func TestGetAllMemories(t *testing.T) {
	store := newTestStore(t)
	seedMemories(t, store)

	mems, err := store.GetAllMemories()
	if err != nil {
		t.Fatalf("GetAllMemories: %v", err)
	}
	if len(mems) != 5 {
		t.Errorf("expected 5 memories, got %d", len(mems))
	}
	// Verifica ordenação DESC
	if mems[0].CreatedAt.Before(mems[len(mems)-1].CreatedAt) {
		t.Error("memórias deveriam estar ordenadas por created_at DESC")
	}
}

func TestGetAllMemoriesEmpty(t *testing.T) {
	store := newTestStore(t)

	mems, err := store.GetAllMemories()
	if err != nil {
		t.Fatalf("GetAllMemories: %v", err)
	}
	if len(mems) != 0 {
		t.Errorf("expected 0 memories, got %d", len(mems))
	}
}

func TestBulkSaveMemories(t *testing.T) {
	store := newTestStore(t)

	mems := []*Memory{
		{ID: "bulk-1", Type: "fact", Content: "Memória importada 1", Tags: "import"},
		{ID: "bulk-2", Type: "decision", Content: "Memória importada 2", Tags: "import"},
		{ID: "bulk-3", Type: "observation", Content: "Memória importada 3"},
	}

	inserted, err := store.BulkSaveMemories(mems)
	if err != nil {
		t.Fatalf("BulkSaveMemories: %v", err)
	}
	if inserted != 3 {
		t.Errorf("inserted = %d, want 3", inserted)
	}

	// Verificar que todas foram salvas
	all, _ := store.GetAllMemories()
	if len(all) != 3 {
		t.Errorf("expected 3 memories after bulk save, got %d", len(all))
	}
}

func TestBulkSaveMemoriesIgnoreDuplicates(t *testing.T) {
	store := newTestStore(t)

	// Salvar uma memória existente
	store.SaveMemory(&Memory{ID: "existing", Type: "fact", Content: "já existe"})

	// Tentar importar incluindo a duplicata
	mems := []*Memory{
		{ID: "existing", Type: "fact", Content: "conteúdo diferente"},
		{ID: "new-1", Type: "decision", Content: "nova memória"},
	}

	inserted, err := store.BulkSaveMemories(mems)
	if err != nil {
		t.Fatalf("BulkSaveMemories: %v", err)
	}
	// INSERT OR IGNORE: duplicata é ignorada, só a nova é inserida
	if inserted != 1 {
		t.Errorf("inserted = %d, want 1 (duplicata ignorada)", inserted)
	}

	// Verificar que a existente manteve o conteúdo original
	all, _ := store.GetAllMemories()
	if len(all) != 2 {
		t.Fatalf("expected 2 memories total, got %d", len(all))
	}

	for _, m := range all {
		if m.ID == "existing" && m.Content != "já existe" {
			t.Errorf("existing memory content changed: %q", m.Content)
		}
	}
}

func TestBulkSaveMemoriesEmpty(t *testing.T) {
	store := newTestStore(t)

	inserted, err := store.BulkSaveMemories([]*Memory{})
	if err != nil {
		t.Fatalf("BulkSaveMemories: %v", err)
	}
	if inserted != 0 {
		t.Errorf("inserted = %d, want 0 for empty slice", inserted)
	}
}

func TestBulkSaveMemoriesAutoTimestamp(t *testing.T) {
	store := newTestStore(t)

	mems := []*Memory{
		{ID: "auto-ts", Type: "fact", Content: "sem timestamp"},
	}

	_, err := store.BulkSaveMemories(mems)
	if err != nil {
		t.Fatalf("BulkSaveMemories: %v", err)
	}

	all, _ := store.GetAllMemories()
	if len(all) != 1 {
		t.Fatalf("expected 1 memory, got %d", len(all))
	}
	if all[0].CreatedAt.IsZero() {
		t.Error("CreatedAt deveria ter sido preenchido automaticamente")
	}
}

// ---------------------------------------------------------------------------
// Profile: Get, Save, Delete, IsSetupComplete
// ---------------------------------------------------------------------------

func TestGetProfileEmpty(t *testing.T) {
	store := newTestStore(t)

	p, err := store.GetProfile()
	if err != nil {
		t.Fatalf("GetProfile: %v", err)
	}
	if p != nil {
		t.Error("expected nil profile for fresh store")
	}
}

func TestSaveAndGetProfile(t *testing.T) {
	store := newTestStore(t)

	p := &Profile{
		Name:          "Lucas Romano",
		Email:         "lucas@example.com",
		Username:      "lucasromanomr",
		Role:          "developer",
		OS:            "darwin",
		Arch:          "arm64",
		Shell:         "/bin/zsh",
		Machine:       "Apple M3 Pro",
		SetupComplete: true,
	}
	if err := store.SaveProfile(p); err != nil {
		t.Fatalf("SaveProfile: %v", err)
	}

	got, err := store.GetProfile()
	if err != nil {
		t.Fatalf("GetProfile: %v", err)
	}
	if got == nil {
		t.Fatal("expected non-nil profile")
	}
	if got.Name != "Lucas Romano" {
		t.Errorf("Name = %q, want %q", got.Name, "Lucas Romano")
	}
	if got.Email != "lucas@example.com" {
		t.Errorf("Email = %q, want %q", got.Email, "lucas@example.com")
	}
	if got.Username != "lucasromanomr" {
		t.Errorf("Username = %q, want %q", got.Username, "lucasromanomr")
	}
	if got.OS != "darwin" {
		t.Errorf("OS = %q, want %q", got.OS, "darwin")
	}
	if got.Arch != "arm64" {
		t.Errorf("Arch = %q, want %q", got.Arch, "arm64")
	}
	if got.Shell != "/bin/zsh" {
		t.Errorf("Shell = %q, want %q", got.Shell, "/bin/zsh")
	}
	if got.Machine != "Apple M3 Pro" {
		t.Errorf("Machine = %q, want %q", got.Machine, "Apple M3 Pro")
	}
	if !got.SetupComplete {
		t.Error("SetupComplete should be true")
	}
	if got.CreatedAt.IsZero() {
		t.Error("CreatedAt should not be zero")
	}
	if got.UpdatedAt.IsZero() {
		t.Error("UpdatedAt should not be zero")
	}
}

func TestSaveProfileUpsert(t *testing.T) {
	store := newTestStore(t)

	p := &Profile{Name: "Old Name", Email: "old@example.com", SetupComplete: false}
	store.SaveProfile(p)

	p2 := &Profile{Name: "New Name", Email: "new@example.com", SetupComplete: true}
	if err := store.SaveProfile(p2); err != nil {
		t.Fatalf("SaveProfile upsert: %v", err)
	}

	got, _ := store.GetProfile()
	if got.Name != "New Name" {
		t.Errorf("Name = %q, want %q", got.Name, "New Name")
	}
	if got.Email != "new@example.com" {
		t.Errorf("Email = %q, want %q", got.Email, "new@example.com")
	}
	if !got.SetupComplete {
		t.Error("SetupComplete should be true after upsert")
	}
}

func TestDeleteProfile(t *testing.T) {
	store := newTestStore(t)

	store.SaveProfile(&Profile{Name: "To Delete"})

	if err := store.DeleteProfile(); err != nil {
		t.Fatalf("DeleteProfile: %v", err)
	}

	got, _ := store.GetProfile()
	if got != nil {
		t.Error("expected nil profile after delete")
	}
}

func TestDeleteProfileNoop(t *testing.T) {
	store := newTestStore(t)
	// Deleting when nothing exists should not error.
	if err := store.DeleteProfile(); err != nil {
		t.Fatalf("DeleteProfile on empty: %v", err)
	}
}

func TestIsSetupComplete(t *testing.T) {
	store := newTestStore(t)

	tests := []struct {
		name    string
		setup   func()
		want    bool
	}{
		{
			name:  "no profile",
			setup: func() {},
			want:  true, // Shadow has no setup wizard — always complete
		},
		{
			name: "profile with setup_complete=false",
			setup: func() {
				store.SaveProfile(&Profile{Name: "Test", SetupComplete: false})
			},
			want: true, // Shadow has no setup wizard — always complete
		},
		{
			name: "profile with setup_complete=true",
			setup: func() {
				store.SaveProfile(&Profile{Name: "Test", SetupComplete: true})
			},
			want: true,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			// Reset: delete profile and re-setup.
			store.DeleteProfile()
			tt.setup()

			got, err := store.IsSetupComplete()
			if err != nil {
				t.Fatalf("IsSetupComplete: %v", err)
			}
			if got != tt.want {
				t.Errorf("IsSetupComplete = %v, want %v", got, tt.want)
			}
		})
	}
}

// ---------------------------------------------------------------------------
// Cascade: session delete also cascades todos
// ---------------------------------------------------------------------------

func TestDeleteSessionCascadesTodosAndParts(t *testing.T) {
	store := newTestStore(t)

	s := &Session{ID: "sess-cas2", Title: "CascadeTodos"}
	store.CreateSession(s)

	store.SetTodos("sess-cas2", []*Todo{
		{ID: "t1", Content: "task", Status: "pending", Priority: "high"},
	})

	m := &Message{ID: "msg-cas2", SessionID: "sess-cas2", Role: "user"}
	store.AddMessage(m)
	store.AddPart(&Part{ID: "p-cas2", MessageID: "msg-cas2", SessionID: "sess-cas2", Type: "text", Text: "hi"})

	store.DeleteSession("sess-cas2")

	todos, _ := store.GetTodos("sess-cas2")
	if len(todos) != 0 {
		t.Errorf("expected 0 todos after cascade delete, got %d", len(todos))
	}

	parts, _ := store.GetSessionParts("sess-cas2")
	if len(parts) != 0 {
		t.Errorf("expected 0 parts after cascade delete, got %d", len(parts))
	}
}

// ---------------------------------------------------------------------------
// Edge: session with pre-set model fields
// ---------------------------------------------------------------------------

func TestCreateSessionWithModel(t *testing.T) {
	store := newTestStore(t)

	s := &Session{
		ID:         "sess-wm",
		Title:      "WithModel",
		ProviderID: "anthropic",
		ModelID:    "claude-sonnet-4-20250514",
		Variant:    "medium",
	}
	if err := store.CreateSession(s); err != nil {
		t.Fatalf("CreateSession: %v", err)
	}

	got, _ := store.GetSession("sess-wm")
	if got.ProviderID != "anthropic" {
		t.Errorf("ProviderID = %q, want %q", got.ProviderID, "anthropic")
	}
	if got.ModelID != "claude-sonnet-4-20250514" {
		t.Errorf("ModelID = %q, want %q", got.ModelID, "claude-sonnet-4-20250514")
	}
}

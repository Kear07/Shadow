package backup

import (
	"context"
	"io"
	"testing"
	"time"
)

// mockStorage implements CloudStorage for testing.
type mockStorage struct {
	files   map[string]BackupEntry // id → entry
	deleted []string
}

func newMockStorage(entries ...BackupEntry) *mockStorage {
	m := &mockStorage{files: make(map[string]BackupEntry)}
	for _, e := range entries {
		m.files[e.ID] = e
	}
	return m
}

func (m *mockStorage) Upload(_ context.Context, _ string, _ io.Reader, _ int64, _ map[string]string) (string, error) {
	return "new-id", nil
}

func (m *mockStorage) Download(_ context.Context, _ string) (io.ReadCloser, error) {
	return nil, nil
}

func (m *mockStorage) List(_ context.Context) ([]BackupEntry, error) {
	entries := make([]BackupEntry, 0, len(m.files))
	for _, e := range m.files {
		entries = append(entries, e)
	}
	return entries, nil
}

func (m *mockStorage) Delete(_ context.Context, fileID string) error {
	m.deleted = append(m.deleted, fileID)
	delete(m.files, fileID)
	return nil
}

func (m *mockStorage) HasScope(_ context.Context) bool { return true }

func makeEntry(id, day string, createdAt time.Time) BackupEntry {
	return BackupEntry{
		ID:        id,
		Name:      "shadow-backup-" + id + ".tar.gz",
		Size:      1024,
		CreatedAt: createdAt,
		Day:       day,
	}
}

func TestApplyRetention_NaoApagaNadaComUmOuZeroEntries(t *testing.T) {
	tests := []struct {
		name    string
		entries []BackupEntry
	}{
		{"sem entradas", nil},
		{"uma entrada", []BackupEntry{makeEntry("a", "2026-04-06", time.Now())}},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			storage := newMockStorage(tt.entries...)
			deleted := ApplyRetention(context.Background(), storage, tt.entries)
			if deleted != 0 {
				t.Errorf("esperava 0 deletados, got %d", deleted)
			}
		})
	}
}

func TestApplyRetention_MantemUltimoPorDia(t *testing.T) {
	today := time.Now()
	day := today.Format(time.DateOnly)

	older := makeEntry("old", day, today.Add(-2*time.Hour))
	newer := makeEntry("new", day, today.Add(-1*time.Hour))

	storage := newMockStorage(older, newer)
	entries := []BackupEntry{older, newer}

	deleted := ApplyRetention(context.Background(), storage, entries)

	if deleted != 1 {
		t.Fatalf("esperava 1 deletado, got %d", deleted)
	}

	if len(storage.deleted) != 1 || storage.deleted[0] != "old" {
		t.Errorf("esperava deletar 'old', deletou %v", storage.deleted)
	}
}

func TestApplyRetention_DeletaDiasAntigos(t *testing.T) {
	now := time.Now().UTC()

	entries := []BackupEntry{
		makeEntry("today", now.Format(time.DateOnly), now),
		makeEntry("d1", now.AddDate(0, 0, -1).Format(time.DateOnly), now.AddDate(0, 0, -1)),
		makeEntry("d2", now.AddDate(0, 0, -2).Format(time.DateOnly), now.AddDate(0, 0, -2)),
		makeEntry("d3", now.AddDate(0, 0, -3).Format(time.DateOnly), now.AddDate(0, 0, -3)),
		makeEntry("d5", now.AddDate(0, 0, -5).Format(time.DateOnly), now.AddDate(0, 0, -5)),
		makeEntry("d10", now.AddDate(0, 0, -10).Format(time.DateOnly), now.AddDate(0, 0, -10)),
	}

	storage := newMockStorage(entries...)
	deleted := ApplyRetention(context.Background(), storage, entries)

	if deleted != 2 {
		t.Fatalf("esperava 2 deletados (d5 e d10), got %d", deleted)
	}

	// today + d1 + d2 + d3 devem existir
	if _, ok := storage.files["today"]; !ok {
		t.Error("today deveria existir")
	}
	if _, ok := storage.files["d3"]; !ok {
		t.Error("d3 deveria existir")
	}
	// d5 e d10 deletados
	if _, ok := storage.files["d5"]; ok {
		t.Error("d5 deveria ter sido deletado")
	}
	if _, ok := storage.files["d10"]; ok {
		t.Error("d10 deveria ter sido deletado")
	}
}

func TestApplyRetention_MultiplosNoDiaMantemMaisRecente(t *testing.T) {
	now := time.Now()
	day := now.Format(time.DateOnly)

	entries := []BackupEntry{
		makeEntry("a", day, now.Add(-3*time.Hour)),
		makeEntry("b", day, now.Add(-2*time.Hour)),
		makeEntry("c", day, now.Add(-1*time.Hour)),
	}

	storage := newMockStorage(entries...)
	deleted := ApplyRetention(context.Background(), storage, entries)

	if deleted != 2 {
		t.Fatalf("esperava 2 deletados, got %d", deleted)
	}

	if _, ok := storage.files["c"]; !ok {
		t.Error("'c' (mais recente) deveria sobreviver")
	}
	if _, ok := storage.files["a"]; ok {
		t.Error("'a' deveria ter sido deletado")
	}
	if _, ok := storage.files["b"]; ok {
		t.Error("'b' deveria ter sido deletado")
	}
}

func TestApplyRetention_FallbackDayDoCreatedAt(t *testing.T) {
	now := time.Now()
	old := now.AddDate(0, 0, -10)

	// Day vazio — deve usar CreatedAt.Format como fallback.
	entries := []BackupEntry{
		makeEntry("recent", "", now),
		{ID: "ancient", Day: "", CreatedAt: old, Size: 100},
	}

	storage := newMockStorage(entries...)
	deleted := ApplyRetention(context.Background(), storage, entries)

	if deleted != 1 {
		t.Fatalf("esperava 1 deletado (ancient), got %d", deleted)
	}
	if _, ok := storage.files["ancient"]; ok {
		t.Error("'ancient' deveria ter sido deletado")
	}
}

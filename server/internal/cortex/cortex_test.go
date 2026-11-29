package cortex

import (
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

func TestLoadEmpty(t *testing.T) {
	dir := t.TempDir()
	s := NewStore(dir)
	c, err := s.Load()
	if err != nil {
		t.Fatal(err)
	}
	if c.Project != filepath.Base(dir) {
		t.Errorf("project = %q, want %q", c.Project, filepath.Base(dir))
	}
}

func TestSaveAndLoad(t *testing.T) {
	dir := t.TempDir()
	s := NewStore(dir)

	c := &Cortex{
		Project:   "test-project",
		Decisions: []string{"Use Go for backend"},
		Patterns:  []string{"Hexagonal architecture"},
		KeyFiles:  []string{"cmd/main.go"},
	}
	if err := s.Save(c); err != nil {
		t.Fatal(err)
	}

	p := filepath.Join(dir, Dir, File)
	if _, err := os.Stat(p); err != nil {
		t.Fatalf("cortex file not created: %v", err)
	}

	s2 := NewStore(dir)
	c2, err := s2.Load()
	if err != nil {
		t.Fatal(err)
	}
	if c2.Project != "test-project" {
		t.Errorf("project = %q", c2.Project)
	}
	if len(c2.Decisions) != 1 || c2.Decisions[0] != "Use Go for backend" {
		t.Errorf("decisions = %v", c2.Decisions)
	}
	if c2.LastUpdated == "" {
		t.Error("lastUpdated should be set")
	}
}

func TestApplyUpdate(t *testing.T) {
	dir := t.TempDir()
	s := NewStore(dir)

	if err := s.Save(&Cortex{
		Project: "test",
		Pending: []string{"fix bug #1", "add tests"},
	}); err != nil {
		t.Fatal(err)
	}

	c, err := s.Apply(Update{
		Decisions:     []string{"Use PostgreSQL"},
		Pending:       []string{"add monitoring"},
		RemovePending: []string{"fix bug #1"},
	})
	if err != nil {
		t.Fatal(err)
	}

	if len(c.Decisions) != 1 {
		t.Errorf("decisions = %v", c.Decisions)
	}
	if len(c.Pending) != 2 {
		t.Errorf("pending = %v, want 2 items", c.Pending)
	}
	for _, p := range c.Pending {
		if p == "fix bug #1" {
			t.Error("fix bug #1 should have been removed")
		}
	}
}

func TestAppendUnique(t *testing.T) {
	s := appendUnique([]string{"a", "b"}, "b", "c", "")
	if len(s) != 3 {
		t.Errorf("got %v, want [a b c]", s)
	}
}

func TestFormatForPrompt(t *testing.T) {
	c := &Cortex{}
	if c.FormatForPrompt() != "" {
		t.Error("empty cortex should produce empty prompt")
	}

	c.Project = "my-app"
	c.Decisions = []string{"Go backend"}
	c.KeyFiles = []string{"main.go"}
	out := c.FormatForPrompt()
	if out == "" {
		t.Error("non-empty cortex should produce prompt")
	}
	if len(out) < 50 {
		t.Errorf("prompt too short: %q", out)
	}
}

func TestRemoveDecisions(t *testing.T) {
	dir := t.TempDir()
	s := NewStore(dir)
	if err := s.Save(&Cortex{
		Project:   "test",
		Decisions: []string{"use Go", "use Postgres", "use Redis"},
		Notes:     []string{"note1", "note2"},
	}); err != nil {
		t.Fatal(err)
	}

	c, err := s.Apply(Update{
		RemoveDecisions: []string{"use Postgres"},
		RemoveNotes:     []string{"note1"},
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(c.Decisions) != 2 {
		t.Errorf("decisions = %v, want 2", c.Decisions)
	}
	if len(c.Notes) != 1 || c.Notes[0] != "note2" {
		t.Errorf("notes = %v, want [note2]", c.Notes)
	}
}

func TestCapList(t *testing.T) {
	result := capList([]string{"a", "b", "c"}, 2)
	if len(result) != 2 || result[0] != "b" || result[1] != "c" {
		t.Errorf("capList = %v, want [b c]", result)
	}

	result2 := capList([]string{"x"}, 5)
	if len(result2) != 1 {
		t.Errorf("capList should not trim under limit")
	}
}

func TestNotesDedup(t *testing.T) {
	dir := t.TempDir()
	s := NewStore(dir)
	if err := s.Save(&Cortex{Project: "test", Notes: []string{"note1"}}); err != nil {
		t.Fatal(err)
	}

	c, err := s.Apply(Update{Notes: []string{"note1", "note2"}})
	if err != nil {
		t.Fatal(err)
	}
	if len(c.Notes) != 2 {
		t.Errorf("notes = %v, want [note1 note2] (deduped)", c.Notes)
	}
}

// ── Robustness regressions ────────────────────────────────────────────

// TestSaveCapsListsToMaxSize ensures PUT /cortex (Save) cannot plant
// unbounded lists that would later balloon the system prompt.
func TestSaveCapsListsToMaxSize(t *testing.T) {
	dir := t.TempDir()
	s := NewStore(dir)

	// Plant 200 entries — Save should trim to MaxListSize (50).
	huge := make([]string, 200)
	for i := range huge {
		huge[i] = "decision " + string(rune('A'+i%26)) + string(rune('0'+i%10))
	}

	if err := s.Save(&Cortex{Project: "p", Decisions: huge}); err != nil {
		t.Fatal(err)
	}

	c, err := s.Get()
	if err != nil {
		t.Fatal(err)
	}
	if len(c.Decisions) != MaxListSize {
		t.Errorf("Save did not cap list: got %d, want %d", len(c.Decisions), MaxListSize)
	}
	// Should keep the most recent (tail).
	if c.Decisions[0] != huge[200-MaxListSize] {
		t.Errorf("Save should keep tail: first=%q want=%q", c.Decisions[0], huge[200-MaxListSize])
	}
}

// TestGetReturnsClone proves callers cannot mutate the cached cortex.
// This is the regression for the race-on-shared-slice bug.
func TestGetReturnsClone(t *testing.T) {
	dir := t.TempDir()
	s := NewStore(dir)
	if err := s.Save(&Cortex{Project: "p", Decisions: []string{"a", "b"}}); err != nil {
		t.Fatal(err)
	}

	c1, err := s.Get()
	if err != nil {
		t.Fatal(err)
	}
	// Mutate the returned slice.
	c1.Decisions[0] = "MUTATED"
	c1.Decisions = append(c1.Decisions, "extra")

	c2, err := s.Get()
	if err != nil {
		t.Fatal(err)
	}
	if c2.Decisions[0] == "MUTATED" {
		t.Error("Get returned shared pointer — caller mutation leaked into cache")
	}
	if len(c2.Decisions) != 2 {
		t.Errorf("Get returned shared slice — len changed to %d", len(c2.Decisions))
	}
}

// TestConcurrentApplyAndGet stresses the lock to make sure parallel
// Apply/Get does not race or panic. Run with `go test -race` to catch
// data races (CGO required).
func TestConcurrentApplyAndGet(t *testing.T) {
	dir := t.TempDir()
	s := NewStore(dir)
	if err := s.Save(&Cortex{Project: "p", Decisions: []string{"seed"}}); err != nil {
		t.Fatal(err)
	}

	var wg sync.WaitGroup
	for i := 0; i < 20; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			_, _ = s.Apply(Update{Decisions: []string{"d" + string(rune('A'+i%26))}})
		}(i)
	}
	for i := 0; i < 20; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, _ = s.Get()
			_ = s.IsEmpty()
			_ = s.FormatForPrompt()
		}()
	}
	wg.Wait()

	c, err := s.Get()
	if err != nil {
		t.Fatal(err)
	}
	// At least the seed must survive; deduped writes may collapse repeats.
	if len(c.Decisions) < 1 {
		t.Errorf("expected at least seed decision, got %d", len(c.Decisions))
	}
}

// TestApplyUpdateInterface verifies the agent-facing tool contract.
func TestApplyUpdateInterface(t *testing.T) {
	dir := t.TempDir()
	s := NewStore(dir)
	if err := s.Save(&Cortex{
		Project: "p",
		Pending: []string{"open", "resolved"},
	}); err != nil {
		t.Fatal(err)
	}

	if err := s.ApplyUpdate(
		[]string{"new decision"},
		[]string{"new pattern"},
		[]string{"new note"},
		[]string{"resolved"},
	); err != nil {
		t.Fatal(err)
	}

	c, _ := s.Get()
	if len(c.Decisions) != 1 || c.Decisions[0] != "new decision" {
		t.Errorf("decisions = %v", c.Decisions)
	}
	if len(c.Patterns) != 1 || c.Patterns[0] != "new pattern" {
		t.Errorf("patterns = %v", c.Patterns)
	}
	if len(c.Notes) != 1 || c.Notes[0] != "new note" {
		t.Errorf("notes = %v", c.Notes)
	}
	for _, p := range c.Pending {
		if p == "resolved" {
			t.Error("resolved should have been removed")
		}
	}
}

// TestSeedAutoPopulateInterface verifies the engine populator contract.
func TestSeedAutoPopulateInterface(t *testing.T) {
	dir := t.TempDir()
	s := NewStore(dir)
	if !s.IsEmpty() {
		t.Fatal("fresh store should be empty")
	}
	if err := s.SeedAutoPopulate(
		[]string{"go"},
		[]string{"slog"},
		[]string{"Stack: go"},
		[]string{"main.go"},
	); err != nil {
		t.Fatal(err)
	}
	if s.IsEmpty() {
		t.Error("after seed, IsEmpty must be false")
	}
	c, _ := s.Get()
	if len(c.Decisions) != 1 || len(c.Patterns) != 1 || len(c.Notes) != 1 || len(c.KeyFiles) != 1 {
		t.Errorf("seed missed slots: %+v", c)
	}
}

// TestUpdateIsEmpty covers the handler's guard against no-op PATCH.
func TestUpdateIsEmpty(t *testing.T) {
	if !(Update{}).IsEmpty() {
		t.Error("zero Update should be empty")
	}
	if (Update{Decisions: []string{"x"}}).IsEmpty() {
		t.Error("non-zero Update should not be empty")
	}
	if (Update{RemoveNotes: []string{"x"}}).IsEmpty() {
		t.Error("Remove-only Update should not be empty")
	}
}

// TestLoadEnforcesCapsOnDisk handles legacy/corrupted state where the file
// already has more than MaxListSize entries (e.g. from before this guard).
func TestLoadEnforcesCapsOnDisk(t *testing.T) {
	dir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(dir, Dir), 0o755); err != nil {
		t.Fatal(err)
	}
	// Write a JSON with 100 decisions directly (bypassing Save's caps).
	var b strings.Builder
	b.WriteString(`{"project":"p","decisions":[`)
	for i := 0; i < 100; i++ {
		if i > 0 {
			b.WriteByte(',')
		}
		b.WriteString(`"d`)
		b.WriteByte(byte('0' + i%10))
		b.WriteByte(byte('A' + i%26))
		b.WriteByte('"')
	}
	b.WriteString(`]}`)
	if err := os.WriteFile(filepath.Join(dir, Dir, File), []byte(b.String()), 0o644); err != nil {
		t.Fatal(err)
	}

	s := NewStore(dir)
	c, err := s.Load()
	if err != nil {
		t.Fatal(err)
	}
	if len(c.Decisions) != MaxListSize {
		t.Errorf("Load did not cap legacy data: got %d, want %d", len(c.Decisions), MaxListSize)
	}
}
